package com.zshell

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Settings bridge for the recents-mask / screenshot trade-off (the mechanism
 * and its OS-level constraint are documented in MainActivity.applyWindowPrivacy)
 * plus a privacy-aware clipboard helper (marks sensitive text on Android 13+).
 */
class PrivacyWindowModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "ZShellPrivacyWindow"

  @ReactMethod
  fun getRecentsMaskEnabled(promise: Promise) {
    promise.resolve(MainActivity.recentsMaskEnabled(reactApplicationContext))
  }

  @ReactMethod
  fun setRecentsMaskEnabled(enabled: Boolean) {
    reactApplicationContext
        .getSharedPreferences(MainActivity.PRIVACY_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putBoolean(MainActivity.KEY_RECENTS_MASK, enabled)
        .apply()
    val activity = reactApplicationContext.currentActivity
    if (activity is MainActivity) {
      activity.runOnUiThread { activity.applyWindowPrivacy() }
    }
  }

  @ReactMethod
  fun setSensitiveContentVisible(sensitive: Boolean) {
    MainActivity.updateSensitiveContentVisible(sensitive)
    val activity = reactApplicationContext.currentActivity
    if (activity is MainActivity) {
      activity.runOnUiThread { activity.setSensitiveContentVisible(sensitive) }
    }
  }

  @ReactMethod
  fun copyToClipboard(text: String, sensitive: Boolean, promise: Promise) {
    try {
      val cm =
          reactApplicationContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      val clip = ClipData.newPlainText("KShell", text)
      if (sensitive && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        clip.description.extras = PersistableBundle().apply {
          putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
        }
      }
      cm.setPrimaryClip(clip)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("CLIPBOARD", e.message ?: "无法写入剪贴板", e)
    }
  }
}
