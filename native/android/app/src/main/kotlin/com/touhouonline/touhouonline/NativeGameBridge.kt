package com.touhouonline.touhouonline

import android.app.Activity
import android.app.ActivityManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.ResultReceiver
import android.os.SystemClock
import android.provider.Settings
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.AtomicFile
import android.util.Base64
import dalvik.system.BaseDexClassLoader
import io.flutter.FlutterInjector
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/** Platform side of GameLauncher. Only one child session can own the device. */
class NativeGameBridge(
    private val activity: Activity,
    private val roomFrame: (String) -> Unit,
    private val firstFrame: (String) -> Unit,
) {
    private val runtimeCatalog by lazy { AndroidRuntimeCatalog(activity.assets) }
    private val handler = Handler(Looper.getMainLooper())
    private var stateFile: File? = null
    private var pending: MethodChannel.Result? = null
    private var gameProcessMonitor: GameProcessMonitor? = null
    private data class GameRequest(val code: Int, val presentationRun: String?)
    private var activeGameRequest: GameRequest? = null
    @Volatile private var disposed = false

    fun sendRoomFrame(frame: String): Boolean = gameProcessMonitor?.sendRoomFrame(frame) == true

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        if (disposed) { result.error("launcher_closed", "Launcher is closed", null); return }
        if (call.method == "refreshLimit") {
            result.success(GameDisplayModes.refreshLimit(activity))
            return
        }
        if (call.method == "openDisplaySettings") {
            try {
                activity.startActivity(Intent(Settings.ACTION_DISPLAY_SETTINGS))
            } catch (_: ActivityNotFoundException) {
                activity.startActivity(Intent(Settings.ACTION_SETTINGS))
            }
            result.success(null)
            return
        }
        if (call.method == "roomGeneration") {
            result.success(roomGeneration(call.arguments as? String))
            return
        }
        if (call.method !in setOf("launch","recoverPreferences","completePreferences")) { result.notImplemented(); return }
        if (pending != null) { result.error("game_busy", "A game is already running", null); return }
        if (gameRunning()) {
            result.error("game_busy", "Previous game process is still running", null); return
        }
        if (call.method != "launch") {
            pending=result
            io.execute {
                try {
                    if(disposed)return@execute
                    check(!gameRunning()) { "Game process is still running" }
                    val ack = call.arguments as? Map<*, *>
                    val root = touchSessionDirectory(call.arguments as? String ?: ack?.get("game") as? String)
                    if (root == null) {
                        handler.post { if (!disposed) { pending = null; result.success(null) } }
                        return@execute
                    }
                    val file=File(root,"touch-state.json")
                    val saved = read(file)
                    val owner = saved.opt("volumeRun") as? String
                    val snapshot=if(call.method=="completePreferences") {
                        // A delayed acknowledgement may arrive after Activity recreation.
                        if (ack?.get("volumeRun") == owner) AtomicFile(file).delete()
                        emptyMap<String,Int>()
                    } else {
                        val initial = read(File(root, "touch-session.json"))
                        buildMap<String,Any> {
                            if (owner != null) put("volumeRun", owner)
                            if (initial.opt("volumeRun") != owner) return@buildMap
                            put("useGlobalSettings", initial.optBoolean("useGlobalSettings", false))
                            for(key in listOf("bgmVolume","sfxVolume")) {
                                val before=initial.optInt(key,-1);val after=saved.optInt(key,-1)
                                if(before in 0..100 && after in 0..100) {
                                    put(key,after);put("initial_$key",before)
                                }
                            }
                        }
                    }
                    handler.post { if(!disposed){pending=null;result.success(if(call.method=="completePreferences")null else snapshot)} }
                } catch(error:Exception) { handler.post { if(!disposed)finishError(error) } }
            }
            return
        }
        val values = call.arguments as? Map<*, *> ?: run { result.error("invalid_launch", "Missing launch snapshot", null); return }
        pending = result
        io.execute {
            try {
                if(disposed)return@execute
                check(!gameRunning()) { "Game process is still running" }
                val launch = JSONObject(values)
                val game = launch.getString("game")
                val roomStart = launch.optJSONObject("roomStart")
                val runtime = runtimeCatalog.forLaunch(launch)
                if (runtime == null || !hasRuntime(runtime.library())) {
                    handler.post {
                        if (!disposed) {
                            pending = null
                            result.success(mapOf("started" to false))
                        }
                    }
                    return@execute
                }
                val session = checkNotNull(touchSessionDirectory(game))
                launch.put("runtime", runtime.library())
                roomStart?.let { options ->
                    val generation = roomGeneration(game)
                    require(generation != null && options.getJSONObject("room").getString("runtimeGeneration") == generation)
                }
                val data = privateFile(launch.getString("dataPath")); require(data.isFile)
                val saves = privateFile(launch.getString("userDataPath")); saves.mkdirs(); require(saves.isDirectory)
                if (!launch.isNull("replayPath")) require(privateFile(launch.getString("replayPath")).isFile)
                stateFile = null
                val root = File(activity.filesDir, "native-runtime/shared")
                prepareFonts(root)
                val content = when {
                    runtime.launch().optBoolean("pc98Disks") && !launch.isNull("contentPath") ->
                        privateFile(launch.getString("contentPath")).also { require(it.isDirectory) }
                    runtime.launch().optBoolean("resourceComponents") -> prepareGameContent(root, runtime, launch)
                    else -> root
                }
                launch.put("content", content.path)
                if (launch.optJSONObject("roomStart")?.let {
                    it.optString("signal").startsWith("wss://") || it.optString("gameplay").startsWith("wss://")
                } == true)
                    launch.put("caBundle", prepareCaBundle(root).path)
                launch.optJSONObject("touch")?.let { touch ->
                    val language = touch.optInt("locale")
                    touch.put("fontPrefix", File(root, "touch-${if (language == 2) "jp" else "sc"}").path)
                    val preferences = launch.getJSONObject("preferences")
                    touch.put("bgmVolume", preferences.optInt("bgmVolume",100)).put("sfxVolume", preferences.optInt("sfxVolume",100))
                    val uiState = File(session,"touch-state.json")
                    stateFile=uiState
                    val initial = JSONObject().put("bgmVolume", touch.getInt("bgmVolume"))
                        .put("sfxVolume", touch.getInt("sfxVolume"))
                        .put("fireEnabled", touch.optBoolean("fireEnabled", true))
                        .put("volumeRun", touch.opt("volumeRun"))
                    write(uiState, initial.toString().toByteArray())
                    launch.put("uiState",uiState.path)
                    val config = File(session, "touch-session.json")
                    write(config, touch.toString().toByteArray(Charsets.UTF_8))
                    launch.put("touchConfig", config.path)
                    launch.put("locale", if (language == 2) "ja" else if (language == 1) "en" else "zh-CN")
                }
                activity.runOnUiThread {
                    if (disposed || activity.isFinishing || activity.isDestroyed) return@runOnUiThread
                    try {
                        val intent = Intent(activity, GameActivity::class.java).putExtra("launch", launch.toString())
                        val request = nextGameRequest
                        nextGameRequest = if (request == GAME_REQUESTS.last) GAME_REQUESTS.first else request + 1
                        val instance = GameRequest(request, launch.opt("presentationRun") as? String)
                        activeGameRequest = instance
                        instance.presentationRun?.let { run ->
                            intent.putExtra("firstFrame", object : ResultReceiver(handler) {
                                override fun onReceiveResult(resultCode: Int, resultData: Bundle?) {
                                    if (resultCode == Activity.RESULT_OK && !disposed &&
                                        activeGameRequest === instance && pending === result) firstFrame(run)
                                }
                            })
                        }
                        if (launch.optJSONObject("roomStart") != null) {
                            gameProcessMonitor = GameProcessMonitor(roomFrame) { status, data ->
                                onActivityResult(request, status, data)
                            }.also { it.install(intent) }
                        }
                        activity.startActivityForResult(intent, request)
                    }
                    catch (error: Exception) { finishError(error) }
                }
            } catch (error: Exception) { activity.runOnUiThread { finishError(error) } }
        }
    }

    fun onActivityResult(request: Int, result: Int, data: Intent?): Boolean {
        if (request !in GAME_REQUESTS) return false
        val session = activeGameRequest ?: return true
        if (request != session.code) return true
        // Android request codes wrap. A receipt from a retired launch cannot
        // complete a different launch even when their request codes match.
        val run = data?.getStringExtra("presentationRun")
        if (run != null && run != session.presentationRun) return true
        val receiver = pending ?: return true
        // Binder death and Activity completion can both report the same exit.
        activeGameRequest = null
        gameProcessMonitor?.close()
        gameProcessMonitor = null
        val childPid = data?.getIntExtra("gamePid", 0) ?: 0
        val code = data?.getIntExtra("exitCode", -1) ?: -1
        // Activity results can precede onDestroy. Do not allow a new launch to
        // enter the previous process while SDL is still shutting down.
        val deadline = SystemClock.elapsedRealtime() + 2000
        fun complete() {
            if (disposed) return
            val alive=childPid>0 && childPid!=Process.myPid() && gamePid()==childPid
            if (alive && SystemClock.elapsedRealtime() < deadline) { handler.postDelayed({ complete() }, 20); return }
            if (alive) Process.killProcess(childPid)
            if (result == GameActivity.USER_CANCELLED && childPid > 0) {
                // A Back timeout has no committed exit snapshot. Dart will
                // acknowledge only the run it launched, without applying it.
                if (pending !== receiver) return
                pending = null
                receiver.success(mapOf("cancelled" to true))
                return
            }
            io.execute {
                val ui = stateFile?.let { read(it) } ?: JSONObject()
                val snapshot = mutableMapOf<String,Any>("started" to (result == Activity.RESULT_OK && code == 0))
                if (run != null && data.hasExtra("presented")) {
                    snapshot["presentationRun"] = run
                    snapshot["presented"] = data.getBooleanExtra("presented", false)
                }
                for(key in listOf("bgmVolume","sfxVolume")){val value=ui.optInt(key,-1);if(value in 0..100)snapshot[key]=value}
                (ui.opt("fireEnabled") as? Boolean)?.let {snapshot["fireEnabled"]=it}
                (ui.opt("volumeRun") as? String)?.let {snapshot["volumeRun"]=it}
                handler.post {
                    if (disposed || pending !== receiver) return@post
                    pending=null
                    if (snapshot["started"] == true) receiver.success(snapshot)
                    else receiver.error("game_failed", "Game process exited with code $code", snapshot)
                }
            }
        }
        handler.post { complete() }
        return true
    }

    fun dispose() {
        disposed = true
        pending = null
        activeGameRequest = null
        gameProcessMonitor?.close()
        gameProcessMonitor = null
        handler.removeCallbacksAndMessages(null)
    }
    private fun gameRunning():Boolean = gamePid()!=0
    private fun gamePid():Int {
        val manager=activity.getSystemService(Activity.ACTIVITY_SERVICE) as ActivityManager
        return manager.runningAppProcesses?.firstOrNull {it.processName==activity.packageName+":game"}?.pid?:0
    }
    private fun finishError(error: Exception) {
        activeGameRequest = null
        gameProcessMonitor?.close()
        gameProcessMonitor = null
        val result = pending
        pending = null
        result?.error("game_launch_failed", error.message, null)
    }
    private fun hasRuntime(game: String): Boolean =
        (activity.classLoader as? BaseDexClassLoader)?.findLibrary(game) != null
    private fun touchSessionDirectory(game: String?): File? {
        val runtime = runtimeCatalog.find(game, false) ?: runtimeCatalog.find(game, true) ?: return null
        return File(activity.filesDir, "native-runtime/${runtime.touchSession()}")
    }
    private fun roomGeneration(game: String?): String? {
        val runtime = runtimeCatalog.find(game, true)?.library() ?: return null
        if (!hasRuntime(runtime)) return null
        // TH09 embeds a 96-bit build. Other rooms use ReadAndroidRoomRuntime.
        val hexBuild = runtime == "th09"
        val manifest = try {
            val bytes = activity.assets.open("${runtime}-room-runtime.json").use { it.readBytes() }
            if (!hexBuild && bytes.size > 4096) return null
            JSONObject(bytes.toString(Charsets.UTF_8))
        } catch (_: java.io.IOException) {
            return null
        } catch (_: org.json.JSONException) {
            return null
        }
        val generation = manifest.opt("runtimeGeneration") as? String ?: return null
        if (!Regex("[0-9a-f]{64}").matches(generation)) return null
        if (hexBuild) {
            val build = manifest.opt("build") as? String ?: return null
            return generation.takeIf { Regex("[0-9a-f]{24}").matches(build) }
        }
        val words = manifest.optJSONArray("buildWords") ?: return null
        if (words.length() != 4) return null
        for (index in 0 until words.length()) {
            when (val word = words.opt(index)) {
                is Int -> if (word < 0) return null
                is Long -> if (word !in 0L..0xffff_ffffL) return null
                else -> return null
            }
        }
        return generation
    }
    private fun read(file:File):JSONObject = try {
        AtomicFile(file).openRead().use { JSONObject(String(it.readBytes(),Charsets.UTF_8)) }
    } catch(_:java.io.FileNotFoundException) { JSONObject() }
      catch(error:Exception) { android.util.Log.e("NativeGame","Cannot read session preferences",error);JSONObject() }
    private fun privateFile(path: String): File {
        val file = File(path).canonicalFile
        val root = File(activity.applicationInfo.dataDir).canonicalFile
        require(file.path.startsWith(root.path + File.separator)) { "Game paths must belong to this App" }
        return file
    }
    private fun prepareGameContent(shared: File, runtime: AndroidRuntimeCatalog.Runtime, launch: JSONObject): File {
        val game = runtime.game()
        val content = File(shared.parentFile, game).apply { mkdirs() }
        linkContent(content, "fonts", File(shared, "fonts"))
        linkContent(content, "unifont.otf", File(shared, "unifont.otf"))
        if (runtime.launch().optBoolean("nativeTables")) {
            val tables = File(content, "native-tables.bin")
            write(tables, activity.assets.open("native-${game}-tables.bin").use { it.readBytes() })
            linkContent(content, "msgothic.ttc", File(shared, "fonts/msgothic.ttc"))
        }
        for ((entry, key) in listOf("music" to "musicPath", "thcrap" to "languagePath")) {
            val asset = if (launch.isNull(key)) null else privateFile(launch.getString(key))
            require(asset == null || asset.isDirectory) { "Missing $entry resources" }
            linkContent(content, entry, asset)
        }
        return content
    }
    private fun linkContent(content: File, name: String, source: File?) {
        val link = File(content, name).path
        try { Os.remove(link) }
        catch (error: ErrnoException) { if (error.errno != OsConstants.ENOENT) throw error }
        if (source != null) Os.symlink(source.path, link)
    }
    private fun prepareFonts(root: File) {
        val stamp = activity.packageManager.getPackageInfo(activity.packageName, 0).lastUpdateTime.toString()
        val marker = File(root, "fonts-version")
        val cp932 = File(root, "fonts/cp932.bin")
        val codepages = File(root, "fonts/codepages.bin")
        val tableBytes = 65536 * 2
        if (marker.isFile && marker.readText() == stamp &&
            cp932.length() == tableBytes.toLong() && codepages.length() == 2L * tableBytes) return
        for ((asset, target) in listOf("msgothic.ttc" to "fonts/msgothic.ttc", "unifont.otf" to "unifont.otf", "blend.bin" to "fonts/blend.bin")) {
            write(File(root, target), activity.assets.open(asset).use { it.readBytes() })
        }
        // The shared table contains CP932 then CP936. th09 also reads CP932 separately.
        val tables = activity.assets.open("codepages.bin").use { it.readBytes() }
        require(tables.size == 2 * tableBytes) { "Invalid codepages.bin" }
        write(codepages, tables)
        write(cp932, tables.copyOf(tableBytes))
        val loader = FlutterInjector.instance().flutterLoader()
        for (language in listOf("sc", "jp")) for (weight in listOf(600,700)) {
            val key = loader.getLookupKeyForAsset("assets/fonts/touch-$language-$weight.ttf")
            write(File(root, "touch-$language-$weight.ttf"), activity.assets.open(key).use { it.readBytes() })
        }
        write(marker, stamp.toByteArray())
    }
    private fun write(file: File, bytes: ByteArray) {
        file.parentFile?.mkdirs(); val atomic = AtomicFile(file); val stream = atomic.startWrite()
        try { stream.write(bytes); atomic.finishWrite(stream) } catch (error: Exception) { atomic.failWrite(stream); throw error }
    }
    private fun prepareCaBundle(root: File): File {
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(null as KeyStore?)
        val certificates = factory.trustManagers.filterIsInstance<X509TrustManager>()
            .flatMap { it.acceptedIssuers.asList() }
        check(certificates.isNotEmpty()) { "Android trust store is empty" }
        val bundle = certificates.joinToString("\n", postfix = "\n") {
            "-----BEGIN CERTIFICATE-----\n" +
                Base64.encodeToString(it.encoded, Base64.NO_WRAP).chunked(64).joinToString("\n") +
                "\n-----END CERTIFICATE-----"
        }
        return File(root, "android-trusted-roots.pem").also {
            write(it, bundle.toByteArray(Charsets.US_ASCII))
        }
    }
    companion object {
        private val GAME_REQUESTS = 0x4100..0x41ff
        private var nextGameRequest = GAME_REQUESTS.first
        // Activity recreation must not introduce a second AtomicFile writer.
        private val io=Executors.newSingleThreadExecutor()
    }
}
