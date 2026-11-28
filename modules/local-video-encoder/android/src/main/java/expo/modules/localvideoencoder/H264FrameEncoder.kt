package expo.modules.localvideoencoder

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.media.Image
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File

/**
 * Codificador H.264 (.mp4) basado únicamente en APIs nativas de Android:
 * MediaCodec (encoder AVC) + MediaMuxer (contenedor MPEG-4).
 *
 * Cada cuadro llega como Bitmap ARGB, se escala (center-crop) a la resolución
 * de salida, se convierte a YUV 4:2:0 y se encola con un presentationTime
 * determinista (frameIndex / fps). Así el video resultante es fluido a `fps`
 * aunque la captura de cada cuadro tarde más que 1/fps.
 *
 * No es thread-safe: usar siempre desde el mismo hilo (HandlerThread del módulo).
 */
class H264FrameEncoder(
  private val outputPath: String,
  requestedWidth: Int,
  requestedHeight: Int,
  private val fps: Int,
  bitRate: Int
) {
  val width: Int
  val height: Int

  private val codec: MediaCodec
  private val muxer: MediaMuxer
  private val bufferInfo = MediaCodec.BufferInfo()
  private var trackIndex = -1
  private var muxerStarted = false
  private var released = false

  var frameCount = 0L
    private set

  private val target: Bitmap
  private val targetCanvas: Canvas
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG)
  private val argb: IntArray
  private val rowBuffer: ByteArray

  init {
    val (codecName, size) = pickEncoder(requestedWidth, requestedHeight)
    width = size.first
    height = size.second

    val format = MediaFormat.createVideoFormat(MIME, width, height).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
      setInteger(MediaFormat.KEY_BIT_RATE, bitRate)
      setInteger(MediaFormat.KEY_FRAME_RATE, fps)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }

    codec = if (codecName != null) MediaCodec.createByCodecName(codecName) else MediaCodec.createEncoderByType(MIME)
    try {
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      codec.start()
    } catch (e: Exception) {
      codec.release()
      throw e
    }

    File(outputPath).parentFile?.mkdirs()
    File(outputPath).delete()
    muxer = MediaMuxer(outputPath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

    target = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    targetCanvas = Canvas(target)
    argb = IntArray(width * height)
    rowBuffer = ByteArray(width)
  }

  /** Escala el bitmap a la salida (center-crop) y lo codifica como un cuadro. */
  fun encodeFrame(source: Bitmap) {
    check(!released) { "Encoder ya liberado" }

    targetCanvas.drawColor(Color.BLACK)
    targetCanvas.drawBitmap(source, centerCropRect(source.width, source.height), Rect(0, 0, width, height), paint)
    target.getPixels(argb, 0, width, 0, 0, width, height)

    var inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
    var attempts = 0
    while (inputIndex < 0) {
      drain(endOfStream = false)
      if (++attempts > MAX_DEQUEUE_ATTEMPTS) throw IllegalStateException("El encoder no entregó buffers de entrada")
      inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
    }

    // La capacidad se lee antes de pedir la Image (pedir la Image invalida el ByteBuffer).
    val capacity = codec.getInputBuffer(inputIndex)?.capacity() ?: (width * height * 3 / 2)
    val image = codec.getInputImage(inputIndex)
      ?: throw IllegalStateException("El encoder no soporta entrada YUV420 flexible")
    writeYuv(image)

    val ptsUs = frameCount * 1_000_000L / fps
    codec.queueInputBuffer(inputIndex, 0, capacity, ptsUs, 0)
    frameCount++

    drain(endOfStream = false)
  }

  /** Cierra el stream, finaliza el MP4 y devuelve la ruta. */
  fun finish(): String {
    check(!released) { "Encoder ya liberado" }
    try {
      var inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
      var attempts = 0
      while (inputIndex < 0) {
        drain(endOfStream = false)
        if (++attempts > MAX_DEQUEUE_ATTEMPTS) throw IllegalStateException("No se pudo cerrar el stream")
        inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
      }
      val ptsUs = frameCount * 1_000_000L / fps
      codec.queueInputBuffer(inputIndex, 0, 0, ptsUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      drain(endOfStream = true)
      if (!muxerStarted) throw IllegalStateException("No se codificó ningún cuadro")
    } finally {
      release()
    }
    return outputPath
  }

  fun release() {
    if (released) return
    released = true
    try { codec.stop() } catch (_: Exception) {}
    try { codec.release() } catch (_: Exception) {}
    try { if (muxerStarted) muxer.stop() } catch (_: Exception) {}
    try { muxer.release() } catch (_: Exception) {}
    target.recycle()
  }

  fun releaseAndDelete() {
    release()
    File(outputPath).delete()
  }

  // ---------------------------------------------------------------------------

  private fun drain(endOfStream: Boolean) {
    var idleLoops = 0
    while (true) {
      val outIndex = codec.dequeueOutputBuffer(bufferInfo, if (endOfStream) TIMEOUT_US else 0L)
      when {
        outIndex == MediaCodec.INFO_TRY_AGAIN_LATER -> {
          if (!endOfStream) return
          if (++idleLoops > MAX_EOS_WAIT_LOOPS) return
        }
        outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
          check(!muxerStarted) { "El formato de salida cambió dos veces" }
          trackIndex = muxer.addTrack(codec.outputFormat)
          muxer.start()
          muxerStarted = true
        }
        outIndex >= 0 -> {
          val encoded = codec.getOutputBuffer(outIndex)
          if (bufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) {
            // SPS/PPS ya viajan en el MediaFormat entregado al muxer.
            bufferInfo.size = 0
          }
          if (encoded != null && bufferInfo.size > 0 && muxerStarted) {
            encoded.position(bufferInfo.offset)
            encoded.limit(bufferInfo.offset + bufferInfo.size)
            muxer.writeSampleData(trackIndex, encoded, bufferInfo)
          }
          codec.releaseOutputBuffer(outIndex, false)
          if (bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
        }
      }
    }
  }

  /** ARGB -> YUV 4:2:0 (BT.601, rango limitado) respetando strides de cada plano. */
  private fun writeYuv(image: Image) {
    val planes = image.planes
    val yPlane = planes[0]
    val uPlane = planes[1]
    val vPlane = planes[2]
    val yBuf = yPlane.buffer
    val uBuf = uPlane.buffer
    val vBuf = vPlane.buffer
    val yRowStride = yPlane.rowStride
    val yPixelStride = yPlane.pixelStride
    val uRowStride = uPlane.rowStride
    val uPixelStride = uPlane.pixelStride
    val vRowStride = vPlane.rowStride
    val vPixelStride = vPlane.pixelStride

    // Luma
    for (j in 0 until height) {
      val rowOffset = j * width
      for (i in 0 until width) {
        val c = argb[rowOffset + i]
        val r = (c shr 16) and 0xFF
        val g = (c shr 8) and 0xFF
        val b = c and 0xFF
        val y = ((66 * r + 129 * g + 25 * b + 128) shr 8) + 16
        rowBuffer[i] = y.coerceIn(0, 255).toByte()
      }
      val base = j * yRowStride
      if (yPixelStride == 1) {
        yBuf.position(base)
        yBuf.put(rowBuffer, 0, width)
      } else {
        for (i in 0 until width) yBuf.put(base + i * yPixelStride, rowBuffer[i])
      }
    }

    // Croma (promedio 2x2)
    val chromaWidth = width / 2
    val chromaHeight = height / 2
    for (j in 0 until chromaHeight) {
      val row0 = (j * 2) * width
      val row1 = row0 + width
      for (i in 0 until chromaWidth) {
        val x = i * 2
        val c0 = argb[row0 + x]
        val c1 = argb[row0 + x + 1]
        val c2 = argb[row1 + x]
        val c3 = argb[row1 + x + 1]
        val r = (((c0 shr 16) and 0xFF) + ((c1 shr 16) and 0xFF) + ((c2 shr 16) and 0xFF) + ((c3 shr 16) and 0xFF)) shr 2
        val g = (((c0 shr 8) and 0xFF) + ((c1 shr 8) and 0xFF) + ((c2 shr 8) and 0xFF) + ((c3 shr 8) and 0xFF)) shr 2
        val b = ((c0 and 0xFF) + (c1 and 0xFF) + (c2 and 0xFF) + (c3 and 0xFF)) shr 2
        val u = (((-38 * r - 74 * g + 112 * b + 128) shr 8) + 128).coerceIn(0, 255)
        val v = (((112 * r - 94 * g - 18 * b + 128) shr 8) + 128).coerceIn(0, 255)
        uBuf.put(j * uRowStride + i * uPixelStride, u.toByte())
        vBuf.put(j * vRowStride + i * vPixelStride, v.toByte())
      }
    }
  }

  private fun centerCropRect(srcW: Int, srcH: Int): Rect {
    val srcRatio = srcW.toFloat() / srcH
    val dstRatio = width.toFloat() / height
    return if (srcRatio > dstRatio) {
      val cropW = (srcH * dstRatio).toInt()
      val left = (srcW - cropW) / 2
      Rect(left, 0, left + cropW, srcH)
    } else {
      val cropH = (srcW / dstRatio).toInt()
      val top = (srcH - cropH) / 2
      Rect(0, top, srcW, top + cropH)
    }
  }

  companion object {
    const val MIME = MediaFormat.MIMETYPE_VIDEO_AVC
    private const val TIMEOUT_US = 10_000L
    private const val MAX_DEQUEUE_ATTEMPTS = 500
    private const val MAX_EOS_WAIT_LOOPS = 500

    /**
     * Elige un encoder AVC que soporte la resolución pedida (1080x1920).
     * Algunos encoders no aceptan alturas > 1920 en vertical: si falla, cae a 720x1280.
     */
    fun pickEncoder(w: Int, h: Int): Pair<String?, Pair<Int, Int>> {
      val candidates = listOf(w to h, 720 to 1280)
      val infos = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
        .filter { info -> info.isEncoder && info.supportedTypes.any { it.equals(MIME, ignoreCase = true) } }
        // Preferir encoders por hardware
        .sortedBy { info -> if (info.name.startsWith("OMX.google.") || info.name.startsWith("c2.android.")) 1 else 0 }

      for ((cw, ch) in candidates) {
        for (info in infos) {
          val caps = try { info.getCapabilitiesForType(MIME) } catch (_: Exception) { null } ?: continue
          val video = caps.videoCapabilities ?: continue
          val flexible = caps.colorFormats.contains(MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
          if (flexible && video.isSizeSupported(cw, ch)) return info.name to (cw to ch)
        }
      }
      return null to (w to h)
    }
  }
}
