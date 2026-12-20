package com.moh.catatankeuangan

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import android.webkit.WebViewClient

class MainActivity : Activity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Tampilan fullscreen
        window.decorView.systemUiVisibility =
            View.SYSTEM_UI_FLAG_FULLSCREEN or
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY

        // Membuat WebView
        webView = WebView(this)
        setContentView(webView)

        // Mengaktifkan JavaScript
        webView.settings.javaScriptEnabled = true

        // Mengaktifkan penyimpanan website
        webView.settings.domStorageEnabled = true

        // Membuka website dalam aplikasi
        webView.webViewClient = WebViewClient()

        webView.loadUrl(
            "https://catatankeuangan-roan.vercel.app"
        )
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
