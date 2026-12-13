package com.touhouonline.touhouonline

import android.app.Activity
import android.app.Presentation
import android.graphics.Canvas
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View

/** A tiny private display can smooth composition on some Android devices.
 * It draws its own content and never mirrors or samples the game surface. */
internal class RefreshRateCompatibility {
    private var sink: ImageReader? = null
    private var display: VirtualDisplay? = null
    private var presentation: Presentation? = null

    fun start(activity: Activity) {
        if (sink != null) return
        try {
            val reader = ImageReader.newInstance(64, 64, PixelFormat.RGBA_8888, 4)
            sink = reader
            reader.setOnImageAvailableListener({
                if (it === sink) it.acquireLatestImage()?.close()
            }, Handler(Looper.getMainLooper()))
            val manager = activity.getSystemService(DisplayManager::class.java)
            display = manager.createVirtualDisplay(
                "TouhouRefreshCompatibility", 64, 64, 160, reader.surface,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION
            )
            val panel = Presentation(activity, checkNotNull(display?.display))
            presentation = panel
            panel.setContentView(object : View(panel.context) {
                private var light = false
                override fun onDraw(canvas: Canvas) {
                    light = !light
                    canvas.drawRGB(0, 0, if (light) 32 else 0)
                    postInvalidateOnAnimation()
                }
            })
            panel.show()
        } catch (error: RuntimeException) {
            Log.w("NativeGame", "Refresh compatibility unavailable", error)
            stop()
        }
    }

    fun stop() {
        presentation?.dismiss()
        presentation = null
        display?.release()
        display = null
        sink?.close()
        sink = null
    }
}
