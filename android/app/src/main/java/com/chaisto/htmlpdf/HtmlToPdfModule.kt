package com.chaisto.htmlpdf

import android.print.PrintAttributes
import android.print.SrhPdfWriter
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.webkit.WebView
import android.webkit.WebViewClient
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import java.io.File

/**
 * Turns the invoice page into a PDF, using the printing stack Android already
 * has rather than a third-party renderer.
 *
 * Written here rather than pulled in: `react-native-html-to-pdf` was rebuilt
 * as a TurboModule extending `BaseReactPackage`, which arrived in React Native
 * 0.74 — this app is on 0.73, where it does not compile. Its 2021 predecessor
 * predates the Android Gradle Plugin 8 namespace requirement. A WebView and a
 * `PrintDocumentAdapter` is the whole job, so it is less code to own than to
 * patch. The writing half lives in `android.print.SrhPdfWriter`, which has to
 * sit in that package; see the note there.
 */
class HtmlToPdfModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName() = NAME

  companion object {
    const val NAME = "HtmlToPdf"
  }

  @ReactMethod
  fun convert(options: ReadableMap, promise: Promise) {
    val html = if (options.hasKey("html")) options.getString("html") else null
    if (html.isNullOrBlank()) {
      promise.reject("no_html", "There was no page to turn into a PDF.")
      return
    }
    val fileName = (if (options.hasKey("fileName")) options.getString("fileName") else null)
        ?.takeIf { it.isNotBlank() } ?: "document"

    // A WebView must be built and driven on the main thread, and so must the
    // print adapter it hands back.
    reactContext.runOnUiQueueThread {
      try {
        load(html, fileName, promise)
      } catch (e: Throwable) {
        promise.reject("render_failed", e.message, e)
      }
    }
  }

  /**
   * A4 at 72dpi, in pixels. The print adapter lays out whatever the WebView
   * has measured itself to be, and a view that was never put on screen has
   * measured itself to nothing.
   */
  private val pageWidth = 595
  private val pageHeight = 842

  private fun load(html: String, fileName: String, promise: Promise) {
    val webView = WebView(reactContext)
    // The page carries no script of its own once `embed=1` strips the toolbar.
    webView.settings.javaScriptEnabled = false
    // The shop's signature is fetched over the network and has to arrive
    // before the page is printed.
    webView.settings.blockNetworkImage = false
    webView.settings.loadsImagesAutomatically = true

    webView.webViewClient = object : WebViewClient() {
      private var settled = false

      override fun onPageFinished(view: WebView, url: String) {
        if (settled) return
        settled = true
        // onPageFinished can land before the last image has painted. A frame
        // of grace is cheap next to a bill printed with a blank signature.
        Log.i(NAME, "page loaded, laying it out")
        view.postDelayed({ write(view, fileName, promise) }, 300)
      }

      override fun onReceivedError(
        view: WebView,
        request: android.webkit.WebResourceRequest?,
        error: android.webkit.WebResourceError?,
      ) {
        // A missing image must not sink the bill; only a failed main document
        // is worth refusing over.
        if (request?.isForMainFrame == true && !settled) {
          settled = true
          Log.w(NAME, "main document failed to load")
          promise.reject("load_failed", "The bill page could not be loaded.")
          detach(view)
        }
      }
    }

    // The adapter will not call back for a view that is not attached to a
    // window: there is no render surface to paginate. It goes into the
    // activity at zero size, behind everything, and comes out again as soon
    // as the PDF is written.
    attach(webView)
    webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
  }

  private fun attach(webView: WebView) {
    val activity = reactContext.currentActivity ?: return
    val root = activity.window?.decorView?.findViewById<ViewGroup>(android.R.id.content) ?: return
    webView.layoutParams = FrameLayout.LayoutParams(pageWidth, pageHeight)
    webView.visibility = View.INVISIBLE
    root.addView(webView, 0)
  }

  private fun detach(webView: WebView) {
    (webView.parent as? ViewGroup)?.removeView(webView)
    webView.destroy()
  }

  private fun write(webView: WebView, fileName: String, promise: Promise) {
    val attributes = PrintAttributes.Builder()
        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
        .setResolution(PrintAttributes.Resolution("pdf", "pdf", 300, 300))
        // The page's own CSS sets the margin it wants; a second one from the
        // print stack would indent the sheet twice.
        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
        .build()

    // The app's own cache: no storage permission at any API level, and the
    // phone clears it when it needs the space. The share hands the file over
    // as a content URI, so nothing else needs to be able to read it.
    val out = File(reactContext.cacheDir, "$fileName.pdf")

    SrhPdfWriter.write(
      webView = webView,
      documentName = fileName,
      out = out,
      attributes = attributes,
      onDone = { pages ->
        Log.i(NAME, "wrote ${out.absolutePath} (${out.length()} bytes, $pages pages)")
        promise.resolve(Arguments.createMap().apply {
          putString("filePath", out.absolutePath)
          putInt("numberOfPages", pages)
        })
        detach(webView)
      },
      onFail = { code, message ->
        Log.w(NAME, "pdf failed: $code $message")
        promise.reject(code, message)
        detach(webView)
      },
    )
  }
}
