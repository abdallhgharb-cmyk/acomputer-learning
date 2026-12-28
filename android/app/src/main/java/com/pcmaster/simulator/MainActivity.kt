package com.pcmaster.simulator

import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    inner class AndroidHostBridge {
        @JavascriptInterface
        fun exitApp() {
            runOnUiThread {
                moveTaskToBack(true)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ScreenRecorderPlugin::class.java)
        registerPlugin(DeviceStoragePlugin::class.java)
        registerPlugin(GharbVmPlugin::class.java)
        super.onCreate(savedInstanceState)

        bridge?.webView?.let { webView ->
            webView.overScrollMode = View.OVER_SCROLL_NEVER
            webView.settings.apply {
                mediaPlaybackRequiresUserGesture = false
                domStorageEnabled = true
                allowFileAccess = true
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                // Permit GHARB's loopback-only QEMU VNC WebSocket from the packaged secure WebView origin.
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            }
            webView.addJavascriptInterface(AndroidHostBridge(), "PCMasterAndroidHost")
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val webView = bridge?.webView
                if (webView != null) {
                    webView.post {
                        webView.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('pcmaster:android-back'));",
                            null
                        )
                    }
                } else {
                    moveTaskToBack(true)
                }
            }
        })
    }
}
