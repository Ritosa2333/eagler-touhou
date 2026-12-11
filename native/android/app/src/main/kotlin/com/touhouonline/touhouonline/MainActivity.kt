package com.touhouonline.touhouonline

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var gameBridge: NativeGameBridge? = null
    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        val room = MethodChannel(engine.dartExecutor.binaryMessenger, "touhouonline/native-game-room")
        gameBridge = NativeGameBridge(this) { frame -> room.invokeMethod("frame", frame) }
        room.setMethodCallHandler { call, result ->
            val frame = call.arguments as? String
            if (call.method == "frame" && frame != null) result.success(gameBridge?.sendRoomFrame(frame) == true)
            else result.notImplemented()
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "touhouonline/native-game").setMethodCallHandler { call, result -> gameBridge!!.handle(call, result) }
    }
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        if (gameBridge?.onActivityResult(request, result, data) != true) super.onActivityResult(request, result, data)
    }
    override fun onDestroy() { gameBridge?.dispose(); super.onDestroy() }

    override fun onCreate(savedInstanceState: Bundle?) {
        setIntent(intent.withLauncherQuery())
        super.onCreate(savedInstanceState)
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
