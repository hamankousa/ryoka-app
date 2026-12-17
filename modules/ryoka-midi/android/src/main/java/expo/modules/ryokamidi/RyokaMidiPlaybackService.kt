package expo.modules.ryokamidi

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/** What the notification and the lock screen can ask the piano player to do (main thread). */
interface RyokaMidiControls {
  fun play()
  fun pause()
  /** The ✕ in the notification: pause and take the notification away. */
  fun close()
  fun seekTo(positionMs: Long)
  fun isPlaying(): Boolean
  fun positionMs(): Long
  fun durationMs(): Long
}

/**
 * Keeps the piano playing while the app is in the background or the screen is off.
 *
 * Android stops (or freezes) an app in the background unless it runs a "foreground service",
 * which must show a notification. This one shows the song with play/pause and ✕, and publishes
 * a media session so the lock screen, headphones and Bluetooth buttons work too.
 * The sung tracks get the same from expo-audio; this is the piano's own copy.
 *
 * Started when the piano starts playing (the app is on screen then), kept while paused so that
 * play from the notification can start again, and stopped when the piano is stopped or unloaded,
 * or with ✕.
 */
class RyokaMidiPlaybackService : Service() {
  private var session: MediaSession? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    ensureChannel(this)
    session = MediaSession(this, "RyokaMidi").apply {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        // Android 7 still needs to be told that this session takes the headphone buttons
        @Suppress("DEPRECATION")
        setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS)
      }
      setCallback(sessionCallback, Handler(Looper.getMainLooper()))
      isActive = true
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Started with startForegroundService: go to the foreground first, whatever the action.
    goForeground()
    when (intent?.action) {
      ACTION_PLAY -> controls?.play()
      ACTION_PAUSE -> controls?.pause()
      ACTION_CLOSE -> {
        // close() stops this service; posting the notification again would leave it behind
        controls?.close() ?: stopSelf()
        return START_NOT_STICKY
      }
    }
    refresh()
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // the app was swiped away from the recent apps: stop like other music players do
    controls?.close()
    stopSelf()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    if (instance === this) {
      instance = null
    }
    session?.run {
      isActive = false
      release()
    }
    session = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    super.onDestroy()
  }

  private fun goForeground() {
    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  /** Puts the current song and state into the media session and the notification. */
  fun refresh() {
    val current = controls
    val playing = current?.isPlaying() ?: false
    session?.run {
      setMetadata(
        MediaMetadata.Builder()
          .putString(MediaMetadata.METADATA_KEY_TITLE, nowPlayingTitle)
          .putString(MediaMetadata.METADATA_KEY_ARTIST, nowPlayingArtist)
          .putLong(MediaMetadata.METADATA_KEY_DURATION, current?.durationMs() ?: 0L)
          .build()
      )
      setPlaybackState(
        PlaybackState.Builder()
          .setActions(
            PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
              PlaybackState.ACTION_STOP or PlaybackState.ACTION_SEEK_TO
          )
          .setState(
            if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
            current?.positionMs() ?: 0L,
            if (playing) 1f else 0f
          )
          // Since Android 13 the buttons of a media notification come from here, not from the
          // notification's own actions: without this the ✕ would not be shown.
          .addCustomAction(
            PlaybackState.CustomAction.Builder(
              CUSTOM_ACTION_CLOSE,
              "閉じる",
              android.R.drawable.ic_menu_close_clear_cancel
            ).build()
          )
          .build()
      )
    }
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    runCatching { manager.notify(NOTIFICATION_ID, buildNotification()) }
  }

  private fun buildNotification(): Notification {
    val playing = controls?.isPlaying() ?: false
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    val playPause = if (playing) {
      action(android.R.drawable.ic_media_pause, "一時停止", ACTION_PAUSE, 1)
    } else {
      action(android.R.drawable.ic_media_play, "再生", ACTION_PLAY, 2)
    }
    val close = action(android.R.drawable.ic_menu_close_clear_cancel, "閉じる", ACTION_CLOSE, 3)
    val style = Notification.MediaStyle().setShowActionsInCompactView(0, 1)
    session?.let { style.setMediaSession(it.sessionToken) }

    builder
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle(nowPlayingTitle)
      .setContentText(nowPlayingArtist)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setShowWhen(false)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .addAction(playPause)
      .addAction(close)
      .setStyle(style)
      // if a device lets the notification be swiped away, that closes the piano too (most do
      // not: it is a media notification; there ✕ and the media panel's stop do it)
      .setDeleteIntent(servicePendingIntent(ACTION_CLOSE, 4))
    openAppIntent()?.let { builder.setContentIntent(it) }
    return builder.build()
  }

  private fun action(icon: Int, title: String, action: String, requestCode: Int): Notification.Action {
    @Suppress("DEPRECATION")
    return Notification.Action.Builder(icon, title, servicePendingIntent(action, requestCode)).build()
  }

  private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent {
    val intent = Intent(this, RyokaMidiPlaybackService::class.java).setAction(action)
    return PendingIntent.getService(
      this,
      requestCode,
      intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }

  private fun openAppIntent(): PendingIntent? {
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    launch.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
    return PendingIntent.getActivity(
      this,
      0,
      launch,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }

  private val sessionCallback = object : MediaSession.Callback() {
    override fun onPlay() {
      controls?.play()
    }

    override fun onPause() {
      controls?.pause()
    }

    override fun onStop() {
      controls?.close()
    }

    override fun onSeekTo(pos: Long) {
      controls?.seekTo(pos)
    }

    override fun onCustomAction(action: String, extras: android.os.Bundle?) {
      if (action == CUSTOM_ACTION_CLOSE) {
        controls?.close() ?: stopSelf()
      }
    }
  }

  companion object {
    private const val CHANNEL_ID = "ryoka-midi-playback"
    private const val NOTIFICATION_ID = 0x52594f4b // "RYOK"
    private const val ACTION_PLAY = "expo.modules.ryokamidi.PLAY"
    private const val ACTION_PAUSE = "expo.modules.ryokamidi.PAUSE"
    private const val ACTION_CLOSE = "expo.modules.ryokamidi.CLOSE"
    private const val CUSTOM_ACTION_CLOSE = "close"

    /** Set by RyokaMidiModule while it exists. */
    var controls: RyokaMidiControls? = null
    var nowPlayingTitle: String = "寮歌"
    var nowPlayingArtist: String = "ピアノ"

    private var instance: RyokaMidiPlaybackService? = null

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        return
      }
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (manager.getNotificationChannel(CHANNEL_ID) == null) {
        val channel = NotificationChannel(CHANNEL_ID, "再生中の曲", NotificationManager.IMPORTANCE_LOW).apply {
          description = "ピアノで再生している曲と、再生・一時停止のボタン"
          setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
      }
    }

    /**
     * Called whenever the piano starts, pauses, seeks or changes song. Starts the service when
     * playback starts; otherwise only updates it if it is running.
     */
    fun update(context: Context) {
      val running = instance
      if (running != null) {
        running.refresh()
        return
      }
      if (controls?.isPlaying() != true) {
        return
      }
      val intent = Intent(context, RyokaMidiPlaybackService::class.java)
      // Android refuses to start it while the app is in the background (e.g. the first piano
      // song started there). The piano then plays on without it, and RyokaMidiModule asks again
      // when the app comes back to the screen, so the refusal is not an error worth stopping for.
      runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      }
    }

    fun stop(context: Context) {
      if (instance == null) {
        return
      }
      runCatching { context.stopService(Intent(context, RyokaMidiPlaybackService::class.java)) }
    }
  }
}
