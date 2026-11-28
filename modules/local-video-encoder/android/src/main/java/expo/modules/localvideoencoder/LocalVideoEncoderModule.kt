package expo.modules.localvideoencoder

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.view.PixelCopy
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class EncoderOptions : Record {
  @Field val outputPath: String = ""
  @Field val width: Int = 1080
  @Field val height: Int = 1920
  @Field val fps: Int = 30
  @Field val bitRate: Int = 10_000_000
}

/**
 * Módulo Expo local: captura cuadros de una vista RN (mapa Mapbox en TextureView
 * + overlays) y los codifica a H.264/MP4 con MediaCodec + MediaMuxer.
 *
 * Flujo desde JS:
 *   start(options) -> N x appendFrameFromView(viewTag) -> finish()  (o cancel())
 *
 * Captura:
 *   1) PixelCopy de la región de la ventana ocupada por la vista: incluye el
 *      contenido GPU del TextureView del mapa y todos los overlays compuestos.
 *   2) Fallback: dibujo manual del árbol de vistas, reemplazando cada
 *      TextureView por su getBitmap() (TextureView no se dibuja en Canvas software).
 */
class LocalVideoEncoderModule : Module() {
  private var encoder: H264FrameEncoder? = null
  private var workerThread: HandlerThread? = null
  private var worker: Handler? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private var captureBitmap: Bitmap? = null

  @Volatile
  private var busy = false

  override fun definition() = ModuleDefinition {
    Name("LocalVideoEncoder")

    Function("isSupported") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
    }

    AsyncFunction("start") { options: EncoderOptions, promise: Promise ->
      startEncoder(options, promise)
    }

    AsyncFunction("appendFrameFromView") { viewTag: Int, promise: Promise ->
      appendFrame(viewTag, promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("finish") { promise: Promise ->
      finishEncoder(promise)
    }

    AsyncFunction("cancel") { promise: Promise ->
      releaseAll(deleteOutput = true)
      promise.resolve(null)
    }

    OnDestroy {
      releaseAll(deleteOutput = true)
    }
  }

  // ---------------------------------------------------------------------------

  private fun startEncoder(options: EncoderOptions, promise: Promise) {
    releaseAll(deleteOutput = true)
    if (options.outputPath.isBlank()) {
      promise.reject("ERR_INVALID_PATH", "outputPath vacío", null)
      return
    }
    val thread = HandlerThread("LocalVideoEncoder").apply { start() }
    val handler = Handler(thread.looper)
    workerThread = thread
    worker = handler
    busy = false

    handler.post {
      try {
        val path = options.outputPath.removePrefix("file://")
        val enc = H264FrameEncoder(path, options.width, options.height, options.fps, options.bitRate)
        encoder = enc
        promise.resolve(mapOf("width" to enc.width, "height" to enc.height, "outputPath" to path))
      } catch (e: Exception) {
        promise.reject("ERR_ENCODER_START", e.message ?: "No se pudo iniciar MediaCodec", e)
      }
    }
  }

  /** Se ejecuta en el hilo principal (Queues.MAIN). */
  private fun appendFrame(viewTag: Int, promise: Promise) {
    val handler = worker
    if (encoder == null || handler == null) {
      promise.reject("ERR_NOT_STARTED", "Llamá a start() antes de appendFrameFromView()", null)
      return
    }
    if (busy) {
      promise.reject("ERR_BUSY", "Ya hay un cuadro en proceso", null)
      return
    }
    val view = appContext.findView<View>(viewTag)
    if (view == null) {
      promise.reject("ERR_VIEW_NOT_FOUND", "No se encontró la vista con tag $viewTag", null)
      return
    }
    if (view.width <= 0 || view.height <= 0) {
      promise.reject("ERR_VIEW_NOT_LAID_OUT", "La vista todavía no tiene tamaño", null)
      return
    }

    busy = true
    val bitmap = obtainCaptureBitmap(view.width, view.height)
    val window = appContext.currentActivity?.window

    if (window == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      captureByDrawing(view, bitmap)
      encodeOnWorker(bitmap, promise)
      return
    }

    val location = IntArray(2)
    view.getLocationInWindow(location)
    val rect = Rect(location[0], location[1], location[0] + view.width, location[1] + view.height)

    try {
      PixelCopy.request(window, rect, bitmap, { result ->
        if (result == PixelCopy.SUCCESS) {
          encodeOnWorker(bitmap, promise)
        } else {
          mainHandler.post {
            captureByDrawing(view, bitmap)
            encodeOnWorker(bitmap, promise)
          }
        }
      }, handler)
    } catch (e: Exception) {
      captureByDrawing(view, bitmap)
      encodeOnWorker(bitmap, promise)
    }
  }

  private fun encodeOnWorker(bitmap: Bitmap, promise: Promise) {
    val handler = worker
    if (handler == null) {
      busy = false
      promise.reject("ERR_NOT_STARTED", "Encoder cancelado", null)
      return
    }
    handler.post {
      try {
        val enc = encoder ?: throw IllegalStateException("Encoder cancelado")
        enc.encodeFrame(bitmap)
        busy = false
        promise.resolve(enc.frameCount.toInt())
      } catch (e: Exception) {
        busy = false
        promise.reject("ERR_ENCODE_FRAME", e.message ?: "Error codificando cuadro", e)
      }
    }
  }

  private fun finishEncoder(promise: Promise) {
    val handler = worker
    val enc = encoder
    if (handler == null || enc == null) {
      promise.reject("ERR_NOT_STARTED", "No hay una codificación en curso", null)
      return
    }
    handler.post {
      try {
        val path = enc.finish()
        encoder = null
        promise.resolve("file://$path")
      } catch (e: Exception) {
        encoder = null
        promise.reject("ERR_ENCODER_FINISH", e.message ?: "No se pudo finalizar el MP4", e)
      } finally {
        shutdownWorker()
      }
    }
  }

  private fun releaseAll(deleteOutput: Boolean) {
    val enc = encoder
    val handler = worker
    encoder = null
    if (enc != null) {
      if (handler != null) {
        handler.post { if (deleteOutput) enc.releaseAndDelete() else enc.release() }
      } else {
        if (deleteOutput) enc.releaseAndDelete() else enc.release()
      }
    }
    shutdownWorker()
    busy = false
  }

  private fun shutdownWorker() {
    workerThread?.quitSafely()
    workerThread = null
    worker = null
  }

  private fun obtainCaptureBitmap(w: Int, h: Int): Bitmap {
    val current = captureBitmap
    if (current != null && !current.isRecycled && current.width == w && current.height == h) return current
    val created = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    captureBitmap = created
    return created
  }

  /** Fallback (hilo principal): TextureViews vía getBitmap() + resto del árbol encima. */
  private fun captureByDrawing(root: View, bitmap: Bitmap) {
    val canvas = Canvas(bitmap)
    canvas.drawColor(Color.BLACK)
    val rootLocation = IntArray(2)
    root.getLocationInWindow(rootLocation)
    drawTextureViews(root, canvas, rootLocation)
    root.draw(canvas)
  }

  private fun drawTextureViews(view: View, canvas: Canvas, rootLocation: IntArray) {
    if (view.visibility != View.VISIBLE) return
    if (view is TextureView) {
      if (!view.isAvailable) return
      val frame = view.bitmap ?: return
      val location = IntArray(2)
      view.getLocationInWindow(location)
      canvas.drawBitmap(
        frame,
        (location[0] - rootLocation[0]).toFloat(),
        (location[1] - rootLocation[1]).toFloat(),
        null
      )
      frame.recycle()
      return
    }
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) drawTextureViews(view.getChildAt(i), canvas, rootLocation)
    }
  }
}
