package io.github.viren070.aiostreams

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

/** c38: tells the page when a screensaver covers the app, which doesn't count as leaving it. */
class Dreams(private val activity: ComponentActivity, private val send: (Boolean) -> Unit) {
    private var over = false
    private var stoppedAt = 0L
    private val watcher = LifecycleEventObserver { _, event ->
        if (event == Lifecycle.Event.ON_STOP) stoppedAt = SystemClock.elapsedRealtime()
    }
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val began = intent.action == Intent.ACTION_DREAMING_STARTED
            // The activity may stop just before this comes.
            if (if (began) !shown() else !over) return
            over = began
            send(began)
        }
    }

    init {
        activity.lifecycle.addObserver(watcher)
        val filter = IntentFilter(Intent.ACTION_DREAMING_STARTED).apply { addAction(Intent.ACTION_DREAMING_STOPPED) }
        ContextCompat.registerReceiver(activity, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    private fun shown() = activity.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) ||
        SystemClock.elapsedRealtime() - stoppedAt < JUST_STOPPED_MS

    fun release() {
        activity.lifecycle.removeObserver(watcher)
        activity.unregisterReceiver(receiver)
    }

    private companion object {
        const val JUST_STOPPED_MS = 3_000L
    }
}
