package android.print

import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.webkit.WebView
import java.io.File

/**
 * Drives a WebView's print adapter and writes the result to a file.
 *
 * It sits in `android.print` because it has to: `LayoutResultCallback` and
 * `WriteResultCallback` have package-private constructors, so nothing outside
 * the framework's own package can subclass them. Every HTML-to-PDF library on
 * Android does this same thing for the same reason.
 */
object SrhPdfWriter {

  fun write(
    webView: WebView,
    documentName: String,
    out: File,
    attributes: PrintAttributes,
    onDone: (pages: Int) -> Unit,
    onFail: (code: String, message: String) -> Unit,
  ) {
    val adapter = webView.createPrintDocumentAdapter(documentName)

    adapter.onLayout(null, attributes, CancellationSignal(),
      object : PrintDocumentAdapter.LayoutResultCallback() {
        override fun onLayoutFinished(info: PrintDocumentInfo, changed: Boolean) {
          var fd: ParcelFileDescriptor? = null
          try {
            if (out.exists()) out.delete()
            fd = ParcelFileDescriptor.open(
              out,
              ParcelFileDescriptor.MODE_CREATE or ParcelFileDescriptor.MODE_READ_WRITE,
            )
            val descriptor = fd
            adapter.onWrite(arrayOf(PageRange.ALL_PAGES), descriptor, CancellationSignal(),
              object : PrintDocumentAdapter.WriteResultCallback() {
                override fun onWriteFinished(pages: Array<out PageRange>?) {
                  closeQuietly(descriptor)
                  if (out.length() == 0L) onFail("empty_pdf", "The PDF came out empty.")
                  else onDone(pages?.size ?: 1)
                }

                override fun onWriteFailed(error: CharSequence?) {
                  closeQuietly(descriptor)
                  onFail("write_failed", error?.toString() ?: "Could not write the PDF.")
                }
              })
          } catch (e: Throwable) {
            closeQuietly(fd)
            onFail("write_failed", e.message ?: "Could not write the PDF.")
          }
        }

        override fun onLayoutFailed(error: CharSequence?) {
          onFail("layout_failed", error?.toString() ?: "Could not lay the bill out.")
        }
      }, Bundle())
  }

  private fun closeQuietly(fd: ParcelFileDescriptor?) {
    try { fd?.close() } catch (_: Throwable) {}
  }
}
