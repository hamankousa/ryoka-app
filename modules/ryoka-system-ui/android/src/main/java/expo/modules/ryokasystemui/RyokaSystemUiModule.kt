package expo.modules.ryokasystemui

import android.graphics.Color
import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowInsetsController
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Colours the system buttons at the bottom of the screen (back, home, recent apps) to match
 * the app's light or dark theme.
 *
 * React Native sets them once at start-up from the phone's own setting, so they stayed on a
 * white strip when the app was dark (its own setting, or the phone switched while the app was
 * open). expo-navigation-bar was tried first, but its change did not reach the window on
 * Android 14 (checked with dumpsys window); the platform call below does.
 */
class RyokaSystemUiModule : Module() {
  /** The last wish from JavaScript, applied again when the app comes back to the front. */
  private var wantDark: Boolean? = null

  override fun definition() = ModuleDefinition {
    Name("RyokaSystemUi")

    AsyncFunction("setNavigationBarDark") { dark: Boolean ->
      wantDark = dark
      apply()
    }.runOnQueue(Queues.MAIN)

    OnActivityEntersForeground {
      apply()
    }
  }

  private fun apply() {
    val dark = wantDark ?: return
    val window = appContext.currentActivity?.window ?: return
    window.setNavigationBarDark(dark)
  }
}

@Suppress("DEPRECATION")
internal fun Window.setNavigationBarDark(dark: Boolean) {
  when {
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> {
      // light buttons on a dark strip, or dark buttons on a light one; the strip itself is
      // the system's see-through scrim, whose shade follows this
      insetsController?.setSystemBarsAppearance(
        if (dark) 0 else WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      )
    }
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O -> {
      val flags = decorView.systemUiVisibility
      decorView.systemUiVisibility = if (dark) {
        flags and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
      } else {
        flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
      }
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        // before Android 10 there is no automatic scrim: colour the strip ourselves
        navigationBarColor = if (dark) Color.argb(0xe6, 0x1b, 0x1b, 0x1b) else Color.argb(0xe6, 0xff, 0xff, 0xff)
      }
    }
  }
}
