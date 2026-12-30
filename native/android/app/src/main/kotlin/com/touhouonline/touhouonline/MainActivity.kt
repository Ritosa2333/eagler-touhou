package com.touhouonline.touhouonline

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var gameBridge: NativeGameBridge? = null
    private var duplicateLauncher = false
    override fun getDartEntrypointArgs(): List<String>? {
        val args = super.getDartEntrypointArgs()
        return if (packageManager.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN))
            args.orEmpty() + "--eagler-touchscreen" else args
    }

    override fun configureFlutterEngine(engine: FlutterEngine) {
        if (duplicateLauncher) return
        super.configureFlutterEngine(engine)
        val room = MethodChannel(engine.dartExecutor.binaryMessenger, "touhouonline/native-game-room")
        val game = MethodChannel(engine.dartExecutor.binaryMessenger, "touhouonline/native-game")
        gameBridge = NativeGameBridge(this,
            { frame -> room.invokeMethod("frame", frame) },
            { run -> game.invokeMethod("firstFrame", run) },
        )
        room.setMethodCallHandler { call, result ->
            val frame = call.arguments as? String
            if (call.method == "frame" && frame != null) result.success(gameBridge?.sendRoomFrame(frame) == true)
            else result.notImplemented()
        }
        game.setMethodCallHandler { call, result -> gameBridge!!.handle(call, result) }
    }
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        if (gameBridge?.onActivityResult(request, result, data) != true) super.onActivityResult(request, result, data)
    }
    override fun onDestroy() { gameBridge?.dispose(); super.onDestroy() }

    override fun onCreate(savedInstanceState: Bundle?) {
        // A cold deep link and a later home-screen launch have different intents.
        // Keep the game and its original result receiver together in that task.
        duplicateLauncher = intent.action == Intent.ACTION_MAIN &&
            intent.hasCategory(Intent.CATEGORY_LAUNCHER) && !isTaskRoot
        setIntent(intent.withLauncherQuery())
        super.onCreate(savedInstanceState)
        if (duplicateLauncher) finish()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent.withLauncherQuery())
    }

    private fun Intent.withLauncherQuery(): Intent {
        val link = data ?: return this
        if (action != Intent.ACTION_VIEW ||
            link.scheme != "touhouonline" || link.authority != "open" || link.path != "/"
        ) {
            return this
        }

        // Flutter's route observers decode the query before the router can validate it.
        val normalized = Uri.Builder().scheme("touhouonline").authority("open").path("/")
        for (key in listOf("game", "j", "mpRoom", "lobbyAction", "fromLobby")) {
            link.getQueryParameters(key).forEach { normalized.appendQueryParameter(key, it) }
        }
        return Intent(this).setData(normalized.build())
    }
}
