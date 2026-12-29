package com.touhouonline.touhouonline

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.RemoteException
import java.util.concurrent.ArrayBlockingQueue

/** The launcher can recover a room even when the game cannot return an Activity result. */
internal class GameProcessMonitor(
    private val onFrame: (String) -> Unit,
    private val onProcessGone: (Int, Intent?) -> Unit,
) {
    private val handler = Handler(Looper.getMainLooper())
    private var child: Messenger? = null
    private var resultCode = Activity.RESULT_CANCELED
    private var result: Intent? = null
    private var closed = false
    private val death = IBinder.DeathRecipient {
        handler.post {
            if (!closed) onProcessGone(resultCode, result)
        }
    }
    private val endpoint = Messenger(Handler(Looper.getMainLooper()) { message ->
        if (!closed) when (message.what) {
            REGISTER -> if (child == null) {
                val endpoint = message.replyTo
                val binder = endpoint?.binder
                if (binder != null) {
                    child = endpoint
                    try {
                        binder.linkToDeath(death, 0)
                    } catch (_: RemoteException) {
                        handler.post { if (!closed) onProcessGone(resultCode, result) }
                    }
                }
            }
            EXIT, CANCELLED -> if (result == null && child != null && message.replyTo?.binder == child?.binder) {
                if (message.what == CANCELLED) {
                    resultCode = GameActivity.USER_CANCELLED
                    result = Intent().putExtra("gamePid", message.arg1)
                } else {
                    resultCode = Activity.RESULT_OK
                    result = Intent().putExtra("exitCode", message.arg1)
                }
            }
            FRAME -> if (message.replyTo?.binder == child?.binder && child != null) {
                message.data.getString(PAYLOAD)?.takeIf { it.length <= MAX_FRAME }?.let(onFrame)
            }
        }
        true
    })

    fun install(intent: Intent) {
        intent.putExtra(EXTRA, Bundle().apply { putBinder(BINDER, endpoint.binder) })
    }

    fun close() {
        closed = true
        try {
            child?.binder?.unlinkToDeath(death, 0)
        } catch (_: NoSuchElementException) {
            // The process has already died.
        }
        child = null
    }

    fun sendRoomFrame(frame: String): Boolean {
        val destination = child ?: return false
        if (closed || frame.length > MAX_FRAME) return false
        val message = Message.obtain(null, FRAME, 0, 0)
        message.data = Bundle().apply { putString(PAYLOAD, frame) }
        return try {
            destination.send(message)
            true
        } catch (_: RemoteException) {
            false
        }
    }

    class Child internal constructor(private val parent: Messenger) {
        private val inbound = ArrayBlockingQueue<String>(32)
        private val token = Messenger(Handler(Looper.getMainLooper()) { message ->
            if (message.what == FRAME) {
                message.data.getString(PAYLOAD)?.takeIf { it.length <= MAX_FRAME }?.let(inbound::offer)
            }
            true
        })

        private fun send(what: Int, code: Int = 0, payload: String? = null) {
            val message = Message.obtain(null, what, code, 0)
            message.replyTo = token
            if (payload != null) message.data = Bundle().apply { putString(PAYLOAD, payload) }
            try {
                parent.send(message)
            } catch (_: RemoteException) {
                // The game still owns its normal Activity completion path.
            }
        }

        internal fun register() = send(REGISTER)
        fun finished(code: Int) = send(EXIT, code)
        fun cancelled(pid: Int) = send(CANCELLED, pid)
        fun takeRoomFrame(): String? = inbound.poll()
        fun publishRoomFrame(frame: String) {
            if (frame.length <= MAX_FRAME) send(FRAME, payload = frame)
        }
    }

    companion object {
        private const val EXTRA = "eagler.room.game-process"
        private const val BINDER = "binder"
        private const val REGISTER = 1
        private const val EXIT = 2
        private const val FRAME = 3
        private const val CANCELLED = 4
        private const val PAYLOAD = "frame"
        private const val MAX_FRAME = 128 * 1024

        @JvmStatic
        fun connect(intent: Intent): Child? {
            val binder = intent.getBundleExtra(EXTRA)?.getBinder(BINDER) ?: return null
            return Child(Messenger(binder)).also { it.register() }
        }
    }
}
