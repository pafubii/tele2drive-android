package com.freecode.tele2drive;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Foreground service behind the in-app music player. The audio itself is decoded by the WebView's
 * <audio> element; this service keeps the process alive while the app is in the background or the
 * screen is off, shows the media notification (play/pause, previous/next, album art) and hands the
 * notification's and lock-screen's controls back to the page through {@link PlaybackBus}.
 *
 * The page is the source of truth: it sends its state with {@link #update} (Bridge.setPlayback)
 * and answers commands through window.T2DPlayer(...).
 */
public class PlaybackService extends Service {
    private static final String TAG = "Tele2Drive";
    private static final String CHANNEL_ID = "t2d_playback";
    private static final int NOTIF_ID = 7101;

    private static final String ACTION_UPDATE = "com.freecode.tele2drive.playback.UPDATE";
    private static final String ACTION_CONTROL = "com.freecode.tele2drive.playback.CONTROL";
    private static final String EXTRA_STATE = "state"; // JSON from the page
    private static final String EXTRA_CMD = "cmd";     // pause | toggle | next | prev | seek | stop
    private static final String EXTRA_MS = "ms";

    /** True from the moment the notification is up until the service is destroyed. */
    private static volatile boolean sRunning = false;
    /** True from the page's first setPlayback until stopPlayback (covers the start-up gap). */
    private static volatile boolean sRequested = false;

    private MediaSession session;
    private NotificationManager nm;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    // What the page last reported.
    private boolean playing = false;
    private String title = "Tele2Drive";
    private String artist = "";
    private long positionMs = 0;
    private long durationMs = 0;
    private boolean hasNext = false;
    private boolean hasPrev = false;

    // Album art for the notification and the lock screen (fetched from the app's own local server).
    private Bitmap art;
    private String artUrl = "";

    /** Whether the music player wants to keep running (playing or paused with its notification up). */
    public static boolean isActive() {
        return sRunning || sRequested;
    }

    /** Starts the service or updates it with the page's state. Safe to call from any thread. */
    public static void update(Context ctx, String json) {
        if (json == null || json.isEmpty()) return;
        if (json.contains("\"active\":false")) {
            stop(ctx);
            return;
        }
        sRequested = true;
        Intent i = new Intent(ctx, PlaybackService.class).setAction(ACTION_UPDATE).putExtra(EXTRA_STATE, json);
        try {
            // A foreground service that is already running may be sent further updates from the background.
            if (sRunning) ctx.startService(i);
            else ctx.startForegroundService(i);
        } catch (Throwable t) {
            Log.w(TAG, "could not start the playback service", t);
        }
    }

    /** Removes the notification and stops the service. */
    public static void stop(Context ctx) {
        sRequested = false;
        try {
            ctx.stopService(new Intent(ctx, PlaybackService.class));
        } catch (Throwable ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Controls for the song playing in Tele2Drive");
            ch.setShowBadge(false);
            ch.setSound(null, null);
            ch.enableVibration(false);
            nm.createNotificationChannel(ch);
        }
        ensureSession();
    }

    private void ensureSession() {
        if (session != null) return;
        session = new MediaSession(this, "Tele2Drive");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { PlaybackBus.send("play", 0); }
            @Override public void onPause() { PlaybackBus.send("pause", 0); }
            @Override public void onSkipToNext() { PlaybackBus.send("next", 0); }
            @Override public void onSkipToPrevious() { PlaybackBus.send("prev", 0); }
            @Override public void onSeekTo(long pos) { PlaybackBus.send("seek", pos); }
            @Override public void onStop() { PlaybackBus.send("stop", 0); }
        });
        session.setSessionActivity(openAppIntent());
        session.setPlaybackToLocal(new android.media.AudioAttributes.Builder()
                .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC)
                .build());
    }

    private PendingIntent openAppIntent() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent controlIntent(String cmd) {
        Intent i = new Intent(this, PlaybackService.class).setAction(ACTION_CONTROL).putExtra(EXTRA_CMD, cmd);
        return PendingIntent.getService(this, cmd.hashCode() & 0xff, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_CONTROL.equals(action)) {
            // A notification button or a lock-screen control was used.
            String cmd = intent.getStringExtra(EXTRA_CMD);
            if (cmd != null) PlaybackBus.send(cmd, intent.getLongExtra(EXTRA_MS, 0));
            return START_NOT_STICKY;
        }
        String json = intent == null ? null : intent.getStringExtra(EXTRA_STATE);
        if (json == null || json.isEmpty()) {
            // Restarted by the system without state: there is nothing to play.
            stopSelf();
            return START_NOT_STICKY;
        }
        boolean active = true;
        try {
            JSONObject o = new JSONObject(json);
            active = o.optBoolean("active", true);
            playing = "playing".equals(o.optString("state", "paused"));
            title = o.optString("title", "Tele2Drive");
            artist = o.optString("artist", "");
            positionMs = o.optLong("positionMs", 0);
            durationMs = o.optLong("durationMs", 0);
            hasNext = o.optBoolean("hasNext", false);
            hasPrev = o.optBoolean("hasPrev", false);
            String cover = o.optString("cover", "");
            if (!cover.equals(artUrl)) {
                artUrl = cover;
                art = null;
                if (!cover.isEmpty()) loadArt(cover);
            }
        } catch (Throwable t) {
            Log.w(TAG, "bad playback state", t);
        }
        if (!active) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        ensureSession();
        updateSession();
        try {
            if (!session.isActive()) session.setActive(true);
            Notification n = buildNotification();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, n);
            }
            sRunning = true;
        } catch (Throwable t) {
            // e.g. Android 12+ refusing a foreground service started from the background: the song
            // still plays in the app, only the notification is missing.
            Log.w(TAG, "could not go foreground for playback", t);
            sRunning = false;
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void updateSession() {
        if (session == null) return;
        MediaMetadata.Builder md = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "Tele2Drive");
        if (durationMs > 0) md.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
        if (art != null) md.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
        session.setMetadata(md.build());
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP
                | (hasNext ? PlaybackState.ACTION_SKIP_TO_NEXT : 0)
                | (hasPrev ? PlaybackState.ACTION_SKIP_TO_PREVIOUS : 0);
        long pos = Math.max(0, positionMs);
        if (durationMs > 0) pos = Math.min(pos, durationMs);
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, pos, playing ? 1f : 0f, SystemClock.elapsedRealtime())
                .build());
    }

    @SuppressWarnings("deprecation")
    private Notification buildNotification() {
        Notification.Action prev = new Notification.Action.Builder(android.R.drawable.ic_media_previous, "Previous", controlIntent("prev")).build();
        Notification.Action toggle = new Notification.Action.Builder(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "Pause" : "Play", controlIntent("toggle")).build();
        Notification.Action next = new Notification.Action.Builder(android.R.drawable.ic_media_next, "Next", controlIntent("next")).build();
        Notification.Builder b = new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_playback)
                .setContentTitle(title)
                .setContentText(artist)
                .setContentIntent(openAppIntent())
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setOngoing(playing)
                .setDeleteIntent(controlIntent("stop"));
        if (art != null) b.setLargeIcon(art);
        Notification.MediaStyle style = new Notification.MediaStyle().setMediaSession(session.getSessionToken());
        if (hasPrev || hasNext) {
            b.addAction(prev).addAction(toggle).addAction(next);
            style.setShowActionsInCompactView(0, 1, 2);
        } else {
            b.addAction(toggle);
        }
        b.setStyle(style);
        return b.build();
    }

    /** Downloads this song's cover from the app's local server (a relative /api/cover URL). */
    private void loadArt(final String coverPath) {
        final String base = MainActivity.localBaseUrl();
        if (base.isEmpty()) return;
        final String want = coverPath;
        io.execute(() -> {
            Bitmap got = null;
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(base + want).openConnection();
                c.setConnectTimeout(5000);
                c.setReadTimeout(8000);
                c.setUseCaches(false);
                if (c.getResponseCode() == 200) {
                    byte[] buf;
                    try (InputStream in = c.getInputStream()) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] chunk = new byte[16 * 1024];
                        int n;
                        while ((n = in.read(chunk)) > 0) {
                            out.write(chunk, 0, n);
                            if (out.size() > 8 * 1024 * 1024) break;
                        }
                        buf = out.toByteArray();
                    }
                    // The notification only needs a thumbnail: decode at a reduced size to save memory.
                    BitmapFactory.Options bounds = new BitmapFactory.Options();
                    bounds.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(buf, 0, buf.length, bounds);
                    int side = Math.min(bounds.outWidth, bounds.outHeight);
                    int sample = 1;
                    while (side > 0 && side / sample > 640) sample *= 2;
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inSampleSize = sample;
                    got = BitmapFactory.decodeByteArray(buf, 0, buf.length, opts);
                }
            } catch (Throwable t) {
                Log.w(TAG, "cover download failed", t);
            } finally {
                if (c != null) c.disconnect();
            }
            final Bitmap bmp = got;
            main.post(() -> {
                if (!sRunning || session == null || !want.equals(artUrl)) return;
                if (bmp == null) return;
                art = bmp;
                updateSession();
                if (nm != null) {
                    try { nm.notify(NOTIF_ID, buildNotification()); } catch (Throwable ignored) {}
                }
            });
        });
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // The task (and with it the WebView that decodes the audio) was swiped away: nothing can play.
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        sRunning = false;
        sRequested = false;
        if (session != null) {
            try { session.setActive(false); } catch (Throwable ignored) {}
            try { session.release(); } catch (Throwable ignored) {}
            session = null;
        }
        io.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
