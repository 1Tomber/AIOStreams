package io.github.viren070.aiostreams.bridge

import android.content.res.AssetManager
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.IOException

/**
 * c38: the fonts the server's CSS links, from the APK's web bundle, so
 * text is there as soon as the page is. Only these files; one that can't be read
 * comes from the server.
 */
internal class WebFonts(private val assets: AssetManager) {
    /** Called off the main thread. */
    fun answer(request: WebResourceRequest): WebResourceResponse? {
        if (request.method != "GET") return null
        val name = nameOf(request.url) ?: return null
        val font = try {
            assets.open("$FOLDER/$name")
        } catch (_: IOException) {
            return null
        }
        return WebResourceResponse("font/woff2", null, 200, "OK", HEADERS, font)
    }

    private fun nameOf(url: Uri): String? {
        if (url.scheme != "https" || url.host != SERVER || url.port != -1) return null
        return url.path?.removePrefix(PATH)?.takeIf { it in FONTS && url.path == PATH + it }
    }

    private companion object {
        const val SERVER = "aio.c38.net"
        const val PATH = "/static/c38-fonts/"
        const val FOLDER = "web/static/c38-fonts"

        val FONTS = setOf(
            "AtkinsonHyperlegibleNext-Roman-latin.woff2",
            "AtkinsonHyperlegibleNext-Italic-latin.woff2",
            "IBMPlexMono-SemiBold-latin.woff2",
        )

        // A font is always fetched with CORS, and the page has an origin of its own.
        val HEADERS = mapOf(
            "Access-Control-Allow-Origin" to "*",
            "Cache-Control" to "public, max-age=31536000, immutable",
        )
    }
}
