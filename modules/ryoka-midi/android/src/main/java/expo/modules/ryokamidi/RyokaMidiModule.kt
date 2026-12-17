package expo.modules.ryokamidi

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class LoadOptions : Record {
  /** A complete Standard MIDI File, base64 encoded. */
  @Field
  var midiBase64: String = ""

  @Field
  var positionMs: Double = 0.0

  @Field
  var loop: Boolean = false

  @Field
  var autoPlay: Boolean = true
}

/**
 * Plays one MIDI file with the MIDI synthesizer that ships with Android (MediaPlayer).
 *
 * The JavaScript side bakes tempo, instrument, octave and the drum part into the file
 * (src/features/player/midiRender.ts) and loads it again whenever one of them changes,
 * so this module only has to load, play, pause, seek and loop.
 *
 * Everything runs on the main thread: MediaPlayer is not thread safe, and its callbacks,
 * the audio focus callbacks and the notification's buttons arrive there too.
 * Like the sung tracks (expo-audio with shouldPlayInBackground = true), the piano keeps
 * playing in the background and with the screen off; RyokaMidiPlaybackService keeps the app
 * alive for that and shows the song in a notification with play/pause.
 */
class RyokaMidiModule : Module() {
  private var player: MediaPlayer? = null
  private var ended = false
  private var lastError: String? = null
  private var fileSerial = 0

  private var resumeOnFocusGain = false
  private var focusRequest: AudioFocusRequest? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val audioManager: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private val audioAttributes: AudioAttributes by lazy {
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
      .build()
  }

  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    val current = player ?: return@OnAudioFocusChangeListener
    when (change) {
      AudioManager.AUDIOFOCUS_GAIN -> {
        current.setVolume(1f, 1f)
        if (resumeOnFocusGain) {
          resumeOnFocusGain = false
          current.start()
          sendStatus()
          updateNotice()
        }
      }
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> current.setVolume(DUCKED_VOLUME, DUCKED_VOLUME)
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
        if (current.isPlaying) {
          current.pause()
          resumeOnFocusGain = true
          sendStatus()
          updateNotice()
        }
      }
      AudioManager.AUDIOFOCUS_LOSS -> {
        resumeOnFocusGain = false
        if (current.isPlaying) {
          current.pause()
          sendStatus()
          updateNotice()
        }
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RyokaMidi")

    Events(STATUS_EVENT)

    OnCreate {
      RyokaMidiPlaybackService.controls = notificationControls
    }

    // The notification can only be started while the app is on screen. If the piano started in
    // the background (its start was refused), start it now that the app is back.
    OnActivityEntersForeground {
      if (runCatching { player?.isPlaying == true }.getOrDefault(false)) {
        updateNotice()
      }
    }

    AsyncFunction("load") { options: LoadOptions ->
      load(options)
      updateNotice()
      status()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("pause") {
      pause()
      updateNotice()
      status()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("resume") {
      resume()
      updateNotice()
      status()
    }.runOnQueue(Queues.MAIN)

    // Pause and go back to the start; the file stays loaded. The app calls this when another
    // kind of playback takes over, so the notification goes away too.
    AsyncFunction("stop") {
      pause()
      player?.seekTo(0)
      ended = false
      stopNotice()
      status()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("seek") { positionMs: Double ->
      player?.let { current ->
        current.seekTo(clampPosition(current, positionMs))
        ended = false
      }
      updateNotice()
      status()
    }.runOnQueue(Queues.MAIN)

    // The song's name for the notification and the lock screen.
    AsyncFunction("setNowPlaying") { title: String, artist: String ->
      RyokaMidiPlaybackService.nowPlayingTitle = title
      RyokaMidiPlaybackService.nowPlayingArtist = artist
      updateNotice()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setLoop") { loop: Boolean ->
      player?.isLooping = loop
      status()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("unload") {
      releasePlayer()
      stopNotice()
      status()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getStatus") {
      status()
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      releasePlayer()
      stopNotice()
      if (RyokaMidiPlaybackService.controls === notificationControls) {
        RyokaMidiPlaybackService.controls = null
      }
    }
  }

  private fun load(options: LoadOptions) {
    releasePlayer()
    lastError = null

    val directory = File(context.cacheDir, CACHE_DIRECTORY)
    directory.mkdirs()
    directory.listFiles()?.forEach { it.delete() }
    fileSerial += 1
    val file = File(directory, "song-$fileSerial.mid")

    val next = MediaPlayer()
    try {
      file.writeBytes(Base64.decode(options.midiBase64, Base64.DEFAULT))
      next.setAudioAttributes(audioAttributes)
      next.setDataSource(file.absolutePath)
      next.isLooping = options.loop
      next.setOnCompletionListener { finished ->
        if (finished === player) {
          ended = true
          abandonFocus()
          sendStatus()
          // the app starts the next song from here (also in the background), which updates it
          updateNotice()
        }
      }
      next.setOnErrorListener { failed, what, extra ->
        if (failed === player) {
          releasePlayer()
          lastError = "MediaPlayer error $what ($extra)"
          sendStatus()
          stopNotice()
        }
        true
      }
      next.prepare()
      val startMs = clampPosition(next, options.positionMs)
      if (startMs > 0) {
        next.seekTo(startMs)
      }
    } catch (error: Exception) {
      next.release()
      file.delete()
      throw CodedException("ERR_RYOKA_MIDI_LOAD", "Could not load the MIDI file: ${error.message}", error)
    }

    player = next
    if (options.autoPlay) {
      start(next)
    }
  }

  private fun pause() {
    resumeOnFocusGain = false
    val current = player ?: return
    if (current.isPlaying) {
      current.pause()
    }
    abandonFocus()
  }

  private fun resume() {
    val current = player ?: return
    if (ended) {
      current.seekTo(0)
    }
    start(current)
  }

  private fun start(target: MediaPlayer) {
    ended = false
    requestFocus()
    target.setVolume(1f, 1f)
    target.start()
  }

  private fun releasePlayer() {
    resumeOnFocusGain = false
    ended = false
    val current = player
    player = null
    if (current != null) {
      current.setOnCompletionListener(null)
      current.setOnErrorListener(null)
      runCatching { current.release() }
    }
    abandonFocus()
  }

  private fun clampPosition(target: MediaPlayer, positionMs: Double): Int {
    val lastMs = (target.duration - 1).coerceAtLeast(0)
    return positionMs.toInt().coerceIn(0, lastMs)
  }

  /** Playback goes ahead even when another app keeps the focus (the same as the vocal tracks). */
  private fun requestFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(audioAttributes)
        .setOnAudioFocusChangeListener(focusListener)
        .build()
        .also { focusRequest = it }
      audioManager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    }
  }

  private fun abandonFocus() {
    val manager = runCatching { audioManager }.getOrNull() ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { manager.abandonAudioFocusRequest(it) }
    } else {
      @Suppress("DEPRECATION")
      manager.abandonAudioFocus(focusListener)
    }
  }

  /** Buttons of the notification, the lock screen and headphones (see RyokaMidiPlaybackService). */
  private val notificationControls = object : RyokaMidiControls {
    override fun play() {
      if (player == null) {
        return
      }
      resume()
      sendStatus()
      updateNotice()
    }

    override fun pause() {
      this@RyokaMidiModule.pause()
      sendStatus()
      updateNotice()
    }

    override fun close() {
      this@RyokaMidiModule.pause()
      sendStatus()
      stopNotice()
    }

    override fun seekTo(positionMs: Long) {
      val current = player ?: return
      current.seekTo(clampPosition(current, positionMs.toDouble()))
      ended = false
      sendStatus()
      updateNotice()
    }

    override fun isPlaying() = player?.isPlaying ?: false

    override fun positionMs() = player?.let { if (ended) it.duration.toLong() else it.currentPosition.toLong() } ?: 0L

    override fun durationMs() = player?.duration?.coerceAtLeast(0)?.toLong() ?: 0L
  }

  private fun updateNotice() {
    val ctx = appContext.reactContext ?: return
    RyokaMidiPlaybackService.update(ctx)
  }

  private fun stopNotice() {
    val ctx = appContext.reactContext ?: return
    RyokaMidiPlaybackService.stop(ctx)
  }

  private fun status(): Map<String, Any?> {
    val current = player
    val durationMs = current?.duration?.coerceAtLeast(0) ?: 0
    val positionMs = when {
      current == null -> 0
      ended -> durationMs
      else -> current.currentPosition.coerceIn(0, durationMs)
    }
    return mapOf(
      "isLoaded" to (current != null),
      "isPlaying" to (current?.isPlaying ?: false),
      "positionMs" to positionMs.toDouble(),
      "durationMs" to durationMs.toDouble(),
      "ended" to ended,
      "error" to lastError
    )
  }

  private fun sendStatus() {
    runCatching { sendEvent(STATUS_EVENT, status()) }
  }

  companion object {
    private const val STATUS_EVENT = "onStatus"
    private const val CACHE_DIRECTORY = "ryoka-midi"
    private const val DUCKED_VOLUME = 0.3f
  }
}
