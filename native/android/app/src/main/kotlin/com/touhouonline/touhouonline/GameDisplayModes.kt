package com.touhouonline.touhouonline

import android.app.Activity
import android.os.Build
import android.provider.Settings
import android.view.Display
import kotlin.math.roundToInt

internal object GameDisplayModes {
    @JvmStatic
    fun highest(display: Display): Display.Mode {
        val current = display.mode
        return display.supportedModes
            .filter { it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight }
            .maxByOrNull { it.refreshRate } ?: current
    }

    // A temporary drop in the active mode (idle, power saving, game FPS cap)
    // does not establish a user limit. Some OEMs do not publish a ceiling.
    fun refreshLimit(activity: Activity): List<Int>? {
        val display = if (Build.VERSION.SDK_INT >= 30) activity.display ?: return null
            else @Suppress("DEPRECATION") activity.windowManager.defaultDisplay
        val peak = try {
            Settings.System.getFloat(activity.contentResolver, "peak_refresh_rate", 0f)
        } catch (_: SecurityException) {
            return null
        }
        val max = highest(display).refreshRate
        if (!peak.isFinite() || peak <= 1f || peak + 1f >= max) return null
        return listOf(peak.roundToInt(), max.roundToInt())
    }
}
