package com.touhouonline.touhouonline

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.AtomicFile
import io.flutter.FlutterInjector
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/** Platform side of GameLauncher. Only one child session can own the device. */
class NativeGameBridge(private val activity: Activity) {
    private val handler = Handler(Looper.getMainLooper())
    private var stateFile: File? = null
    private var pending: MethodChannel.Result? = null
    @Volatile private var disposed = false

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        if (disposed) { result.error("launcher_closed", "Launcher is closed", null); return }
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
                    val root=File(activity.filesDir,"native-runtime/shared")
                    val file=File(root,"touch-state.json")
                    val snapshot=if(call.method=="completePreferences") {
                        AtomicFile(file).delete(); emptyMap<String,Int>()
                    } else {
                        val initial=read(File(root,"touch-session.json"));val saved=read(file)
                        buildMap<String,Int> {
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
                require(game in setOf("th10", "th11", "th12", "th15"))
                val data = privateFile(launch.getString("dataPath")); require(data.isFile)
                val saves = privateFile(launch.getString("userDataPath")); saves.mkdirs(); require(saves.isDirectory)
                if (!launch.isNull("replayPath")) require(privateFile(launch.getString("replayPath")).isFile)
                val root = File(activity.filesDir, "native-runtime/shared"); root.mkdirs()
                prepareFonts(root)
                val touch = launch.getJSONObject("touch")
                val language = touch.optInt("locale")
                touch.put("fontPrefix", File(root, "touch-${if (language == 2) "jp" else "sc"}").path)
                val preferences = launch.getJSONObject("preferences")
                touch.put("bgmVolume", preferences.optInt("bgmVolume",100)).put("sfxVolume", preferences.optInt("sfxVolume",100))
                val uiState = File(root,"touch-state.json")
                stateFile=uiState
                write(uiState, JSONObject().put("bgmVolume",touch.getInt("bgmVolume")).put("sfxVolume",touch.getInt("sfxVolume")).put("fireEnabled",touch.optBoolean("fireEnabled",true)).toString().toByteArray())
                launch.put("uiState",uiState.path)
                val config = File(root, "touch-session.json")
                write(config, touch.toString().toByteArray(Charsets.UTF_8))
                val content = if (game != "th10") {
                    prepareGameContent(root, game, launch)
                } else root
                launch.put("content", content.path).put("touchConfig", config.path)
                launch.put("locale", if (language == 2) "ja" else if (language == 1) "en" else "zh-CN")
                activity.runOnUiThread {
                    if (disposed || activity.isFinishing || activity.isDestroyed) return@runOnUiThread
                    try { activity.startActivityForResult(Intent(activity, GameActivity::class.java).putExtra("launch", launch.toString()), REQUEST) }
                    catch (error: Exception) { finishError(error) }
                }
            } catch (error: Exception) { activity.runOnUiThread { finishError(error) } }
        }
    }

    fun onActivityResult(request: Int, result: Int, data: Intent?): Boolean {
        if (request != REQUEST) return false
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
            val receiver = pending
            io.execute {
                val ui = stateFile?.let { read(it) } ?: JSONObject()
                val snapshot = mutableMapOf<String,Any>("started" to (result == Activity.RESULT_OK && code == 0))
                for(key in listOf("bgmVolume","sfxVolume")){val value=ui.optInt(key,-1);if(value in 0..100)snapshot[key]=value}
                (ui.opt("fireEnabled") as? Boolean)?.let {snapshot["fireEnabled"]=it}
                handler.post {
                    if (disposed) return@post
                    pending=null
                    if (snapshot["started"] == true) receiver?.success(snapshot)
                    else receiver?.error("game_failed", "Game process exited with code $code", snapshot)
                }
            }
        }
        handler.post { complete() }
        return true
    }

    fun dispose() { disposed=true; pending=null; handler.removeCallbacksAndMessages(null) }
    private fun gameRunning():Boolean = gamePid()!=0
    private fun gamePid():Int {
        val manager=activity.getSystemService(Activity.ACTIVITY_SERVICE) as ActivityManager
        return manager.runningAppProcesses?.firstOrNull {it.processName==activity.packageName+":game"}?.pid?:0
    }
    private fun finishError(error: Exception) { val result = pending; pending = null; result?.error("game_launch_failed", error.message, null) }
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
    private fun prepareGameContent(shared: File, game: String, launch: JSONObject): File {
        val content = File(shared.parentFile, game).apply { mkdirs() }
        linkContent(content, "fonts", File(shared, "fonts"))
        linkContent(content, "unifont.otf", File(shared, "unifont.otf"))
        if (game == "th12") {
            val tables = File(content, "native-tables.bin")
            write(tables, activity.assets.open("native-th12-tables.bin").use { it.readBytes() })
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
        if (marker.isFile && marker.readText() == stamp && cp932.isFile) return
        for ((asset, target) in listOf("msgothic.ttc" to "fonts/msgothic.ttc", "unifont.otf" to "unifont.otf", "blend.bin" to "fonts/blend.bin", "codepages.bin" to "fonts/codepages.bin")) {
            write(File(root, target), activity.assets.open(asset).use { it.readBytes() })
        }
        write(cp932, activity.assets.open("cp932.bin").use { it.readBytes() })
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
    companion object {
        const val REQUEST = 4101
        // Activity recreation must not introduce a second AtomicFile writer.
        private val io=Executors.newSingleThreadExecutor()
    }
}
