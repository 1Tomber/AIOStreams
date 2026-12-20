package io.github.viren070.aiostreams

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.lifecycle.Lifecycle
import io.github.viren070.aiostreams.logs.AppLog
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import org.tukaani.xz.XZInputStream

/**
 * Updates from the release feeds, as the desktop app's: each channel's newest
 * build sits on one release that every build replaces, with an `update.json`
 * naming the APK for each kind of processor. Installing asks the user.
 *
 * c38: looked for at every start (the page asks), on coming back to the app once
 * the last look is an hour old, and hourly while it is open. Not while something
 * plays, as it may download: then once that has ended.
 */
class Updater(
    private val activity: ComponentActivity,
    private val beforeInstall: (then: () -> Unit) -> Unit,
    private val playing: () -> Boolean,
    private val send: (JsonObject) -> Unit,
) {
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "updates") }
    private val main = Handler(Looper.getMainLooper())
    private val client = OkHttpClient()
    private val folder = File(activity.cacheDir, "updates")
    private val installed = if ("-nightly" in BuildConfig.VERSION_NAME) "nightly" else "stable"
    private var channel = installed
    private var ready: Ready? = null
    /** Waiting on the user to let this app install apps. */
    private var installing = false

    private class Ready(val file: File, val version: String, val code: Long)

    /** On the clock that also counts sleep. Zero for never, or when the last look failed. */
    private var checkedAt = 0L
    private var failed = false
    /** One that came due while something played. */
    private var due = false

    private val recheck = Runnable {
        schedule()
        checkIfOld()
    }

    private fun schedule() {
        main.removeCallbacks(recheck)
        main.postDelayed(recheck, RECHECK_MS)
    }

    private fun checkIfOld() {
        val now = SystemClock.elapsedRealtime()
        // A little early, as the hourly look is timed from the same moment.
        if (checkedAt != 0L && now - checkedAt < RECHECK_MS - SLACK_MS) return
        // In the background it waits for the return.
        if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        due = playing()
        if (!due) check(null)
    }

    /** Playback has changed: a look that waited for its end comes now. */
    fun onPlayback() {
        if (due && !playing()) checkIfOld()
    }

    private val results = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION ->
                    IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                        ?.let { activity.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                // Android ends the app to replace it.
                PackageInstaller.STATUS_SUCCESS -> AppLog.i(TAG, "installed")
                else -> {
                    val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "status $status"
                    AppLog.w(TAG, "install failed: $message")
                    worker.execute {
                        report("error", ready?.version, activity.getString(R.string.update_install_failed, message))
                    }
                }
            }
        }
    }

    init {
        ContextCompat.registerReceiver(
            activity, results, IntentFilter(INSTALLED), ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        worker.execute { folder.deleteRecursively() }
        schedule()
    }

    /** False for a message that isn't about updates. */
    fun handle(type: String, message: JsonObject): Boolean {
        // c38: released with its activity; a late message mustn't crash the app.
        if (worker.isShutdown) return type == "update-check" || type == "update-apply"
        when (type) {
            "update-check" -> check(message["channel"]?.jsonPrimitive?.contentOrNull)
            "update-apply" -> beforeInstall { worker.execute { apply() } }
            else -> return false
        }
        return true
    }

    fun onResume() {
        if (installing && canInstall()) {
            installing = false
            worker.execute { apply() }
        }
        // The page asks for the first one.
        if (checkedAt != 0L || failed) checkIfOld()
    }

    fun release() {
        main.removeCallbacks(recheck)
        activity.unregisterReceiver(results)
        worker.shutdownNow()
    }

    /** `requested` null keeps the channel this copy came from. */
    private fun check(requested: String?) {
        checkedAt = SystemClock.elapsedRealtime()
        failed = false
        due = false
        schedule()
        worker.execute { look(requested) }
    }

    private fun look(requested: String?) {
        // A build the release workflow didn't sign can't take its updates.
        if (BuildConfig.DEBUG) return report("off")
        // c38 has one channel: a stored "nightly" would point at a folder that is not there.
        if (requested == "stable" && requested != channel) {
            channel = requested
            ready = null
        }
        if (ready == null) report("checking")
        try {
            val feed = "${BuildConfig.UPDATE_FEED}/${if (channel == "nightly") "android-nightly" else "android"}"
            val update = Json.parseToJsonElement(fetch("$feed/update.json").use { it.body.string() }).jsonObject
            val version = update["version"]!!.jsonPrimitive.content
            val code = update["versionCode"]!!.jsonPrimitive.long
            AppLog.i(TAG, "feed has $version ($code), this is ${BuildConfig.VERSION_CODE}")
            // Android installs nothing older, so leaving nightlies waits for the next release.
            if (code <= BuildConfig.VERSION_CODE) return report("current")
            ready?.takeIf { code <= it.code }?.let { return report("ready", it.version) }
            val apks = update["apks"]!!.jsonObject
            val abi = Build.SUPPORTED_ABIS.firstOrNull { it in apks }
                ?: return report("error", error = activity.getString(R.string.update_no_build))
            val apk = apks[abi]!!.jsonObject.let { it["packed"]?.jsonObject ?: it }
            val name = apk["name"]!!.jsonPrimitive.content
            report("downloading", version)
            val file = File(folder.apply { mkdirs() }, name.removeSuffix(XZ))
            AppLog.i(TAG, "downloading $name")
            val bytes = fetch("$feed/$name").use { response ->
                val body = response.body.byteStream()
                val stream = if (name.endsWith(XZ)) XZInputStream(body, MAX_UNPACK_KB) else body
                file.outputStream().use { stream.copyTo(it) }
            }
            AppLog.i(TAG, "downloaded $bytes bytes")
            if (sha256(file) != apk["sha256"]!!.jsonPrimitive.content) {
                file.delete()
                return report("error", error = activity.getString(R.string.update_damaged))
            }
            ready?.file?.takeIf { it != file }?.delete()
            ready = Ready(file, version, code)
            AppLog.i(TAG, "$version is ready to install")
            report("ready", version)
        } catch (e: Exception) {
            AppLog.w(TAG, "update check", e)
            // Right after waking there may be no network yet, so the next return looks again.
            main.post {
                failed = true
                checkedAt = 0L
            }
            ready?.let { return report("ready", it.version) }
            report("error", error = e.message ?: e.javaClass.simpleName)
        }
    }

    /** Before Android 8 one setting allows every source, and the installer asks for it itself. */
    private fun canInstall() =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activity.packageManager.canRequestPackageInstalls()

    private fun apply() {
        val update = ready ?: return
        if (!canInstall()) {
            installing = true
            activity.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")),
            )
            return
        }
        try {
            val installer = activity.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(activity.packageName)
                // The default, internal storage only, refuses to update an app on an SD card used as internal storage.
                setInstallLocation(PackageInfo.INSTALL_LOCATION_AUTO)
                // Once this app installed itself, Android lets it update without asking.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
            }
            AppLog.i(TAG, "installing ${update.version}")
            val id = installer.createSession(params)
            UpdatedReceiver.expect(activity, update.version)
            installer.openSession(id).use { session ->
                session.openWrite("update.apk", 0, update.file.length()).use { out ->
                    update.file.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
                val done = PendingIntent.getBroadcast(
                    activity, id, Intent(INSTALLED).setPackage(activity.packageName),
                    PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                )
                session.commit(done.intentSender)
            }
        } catch (e: Exception) {
            AppLog.w(TAG, "install", e)
            report("error", update.version, activity.getString(R.string.update_install_failed, e.message))
        }
    }

    private fun fetch(url: String) = client.newCall(Request.Builder().url(url).build()).execute().also {
        if (!it.isSuccessful) {
            it.close()
            error(activity.getString(R.string.update_feed_answered, it.code))
        }
    }

    private fun report(state: String, version: String? = null, error: String? = null) {
        val message = buildJsonObject {
            put("type", "update-state")
            put("state", state)
            put("channel", channel)
            put("version", version)
            put("error", error)
        }
        main.post { send(message) }
    }

    private companion object {
        const val TAG = "updates"
        const val INSTALLED = "io.github.viren070.aiostreams.UPDATE_INSTALLED"
        const val RECHECK_MS = 60 * 60 * 1000L
        const val SLACK_MS = 10_000L
        const val XZ = ".xz"
        const val MAX_UNPACK_KB = 32 * 1024

        fun sha256(file: File): String {
            val digest = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { input ->
                val buffer = ByteArray(1 shl 16)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    digest.update(buffer, 0, n)
                }
            }
            return digest.digest().joinToString("") { "%02x".format(it) }
        }
    }
}
