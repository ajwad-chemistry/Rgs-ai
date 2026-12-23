package com.jarvis.assistant.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.util.Log

/**
 * Upgrade #18: Immortal 24/7 Background Connectivity Watchdog.
 * Automatically notifies JARVIS when Wi-Fi <-> Mobile Data transitions or recovers.
 */
class NetworkConnectivityWatchdog(
    context: Context,
    private val onInternetRestored: () -> Unit
) {
    private val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private var registered = false

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            Log.i("JarvisNetWatchdog", "Internet network available — triggering live session heal check")
            onInternetRestored()
        }
    }

    fun start() {
        if (registered) return
        try {
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cm.registerNetworkCallback(req, callback)
            registered = true
        } catch (e: Exception) {
            Log.w("JarvisNetWatchdog", "Failed to register network callback: ${e.message}")
        }
    }

    fun stop() {
        if (!registered) return
        try {
            cm.unregisterNetworkCallback(callback)
        } catch (_: Exception) {}
        registered = false
    }
}
