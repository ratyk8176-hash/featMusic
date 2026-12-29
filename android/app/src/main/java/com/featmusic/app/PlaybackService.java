package com.featmusic.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.audiofx.Equalizer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Фоновый аудио-сервис featMusic с нативным MediaPlayer, аппаратным EQ,
 * MediaSession (обложка + кнопки на экране блокировки/гарнитуре) и Foreground-уведомлением.
 * Все операции с MediaPlayer строго сериализованы на главном потоке.
 */
public class PlaybackService extends Service {
    public static final String ACTION_PLAY_PAUSE = "com.featmusic.app.PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.featmusic.app.NEXT";
    public static final String ACTION_PREV = "com.featmusic.app.PREV";
    private static final String CHANNEL_ID = "featmusic_playback";
    private static final int NOTIF_ID = 1001;

    public interface Callback {
        void onStateChanged(boolean playing, boolean loading, int posMs, int durMs, String sourceKind, boolean isPreview);
        void onEnded();
        void onNext();
        void onPrev();
        void onError(String message);
    }

    public class LocalBinder extends Binder {
        public PlaybackService getService() { return PlaybackService.this; }
    }

    private final IBinder binder = new LocalBinder();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService ioPool = Executors.newCachedThreadPool();
    private final AtomicInteger playSeq = new AtomicInteger(0);

    private MediaPlayer player;
    private Equalizer equalizer;
    private MediaSession mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private Callback callback;
    private BroadcastReceiver noisyReceiver;

    private String currentTitle = "featMusic";
    private String currentArtist = "";
    private String currentCoverUrl = "";
    private Bitmap currentArt = null;
    private String currentSourceKind = "";
    private boolean currentIsPreview = false;
    private boolean isPrepared = false;
    private boolean isLoading = false;
    private float currentSpeed = 1.0f;
    private short[] pendingEqLevels = null;

    private String lastArtist = "";
    private String lastTitle = "";
    private String lastCoverUrl = "";
    private int lastExpectedDur = 0;
    private String lastPreviewUrl = "";
    private String triedExclude = "";

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        createChannel();
        initMediaSession();
        noisyReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                    pause();
                }
            }
        };
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(noisyReceiver, filter);
        }
    }

    @Override
    public IBinder onBind(Intent intent) { return binder; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && intent.getAction() != null) {
            String act = intent.getAction();
            if (ACTION_PLAY_PAUSE.equals(act)) togglePlay();
            else if (ACTION_NEXT.equals(act) && callback != null) callback.onNext();
            else if (ACTION_PREV.equals(act) && callback != null) callback.onPrev();
        }
        return START_NOT_STICKY;
    }

    public void setCallback(Callback cb) { this.callback = cb; }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Воспроизведение", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Управление музыкой featMusic");
            ch.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "featMusic");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(); }
            @Override public void onSkipToNext() { if (callback != null) callback.onNext(); }
            @Override public void onSkipToPrevious() { if (callback != null) callback.onPrev(); }
            @Override public void onSeekTo(long pos) { seekTo((int) pos); }
        });
        mediaSession.setActive(true);
    }

    private boolean requestFocus() {
        if (audioManager == null) return true;
        AudioManager.OnAudioFocusChangeListener listener = focusChange -> {
            if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT || focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                pause();
            }
        };
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build())
                    .setOnAudioFocusChangeListener(listener)
                    .build();
            return audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
        return audioManager.requestAudioFocus(listener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    public int beginNewPlay(String title, String artist, String coverUrl, int expectedDur) {
        final int seq = playSeq.incrementAndGet();
        main.post(() -> {
            if (seq != playSeq.get()) return;
            triedExclude = "";
            currentTitle = title == null ? "featMusic" : title;
            currentArtist = artist == null ? "" : artist;
            currentCoverUrl = coverUrl == null ? "" : coverUrl;
            currentArt = null;
            currentSourceKind = "";
            currentIsPreview = false;
            lastExpectedDur = Math.max(0, expectedDur);
            isLoading = true;
            isPrepared = false;
            releasePlayer();
            updateMediaMetadata();
            emitState(false);
            updateNotification(false, true);
            fetchArtworkAsync(seq, currentCoverUrl);
        });
        return seq;
    }

    public int getPlaySeq() { return playSeq.get(); }

    public void failNoStream(int seq, String message) {
        main.post(() -> {
            if (seq != playSeq.get()) return;
            isLoading = false;
            isPrepared = false;
            emitState(false);
            updateNotification(false, false);
            if (callback != null) callback.onError(message);
        });
    }

    public void playResolved(int seq, String artist, String title, int expectedDur, String previewUrl,
                             String coverUrl, String streamUrl, String kind, String referer, boolean isPreview) {
        main.post(() -> {
            if (seq != playSeq.get()) return;
            this.lastArtist = artist == null ? "" : artist;
            this.lastTitle = title == null ? "" : title;
            this.lastExpectedDur = Math.max(0, expectedDur);
            this.lastPreviewUrl = previewUrl == null ? "" : previewUrl;
            this.lastCoverUrl = coverUrl == null ? "" : coverUrl;
            this.currentTitle = this.lastTitle;
            this.currentArtist = this.lastArtist;
            this.currentSourceKind = kind == null ? "" : kind;
            this.currentIsPreview = isPreview;
            this.isLoading = true;
            this.isPrepared = false;

            releasePlayer();
            requestFocus();
            emitState(false);
            updateNotification(false, true);

            try {
                player = new MediaPlayer();
                player.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
                player.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build());

                Map<String, String> headers = new HashMap<>();
                headers.put("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36");
                if (referer != null && !referer.isEmpty()) headers.put("Referer", referer);
                player.setDataSource(getApplicationContext(), Uri.parse(streamUrl), headers);

                player.setOnPreparedListener(mp -> {
                    if (seq != playSeq.get()) return;
                    isPrepared = true;
                    isLoading = false;
                    initEqualizer(mp.getAudioSessionId());
                    applySpeed();
                    mp.start();
                    updateMediaMetadata();
                    emitState(true);
                    updateNotification(true, true);
                });
                player.setOnCompletionListener(mp -> {
                    if (seq != playSeq.get()) return;
                    isPrepared = true;
                    emitState(false);
                    updateNotification(false, false);
                    if (callback != null) callback.onEnded();
                });
                player.setOnErrorListener((mp, what, extra) -> {
                    if (seq != playSeq.get()) return true;
                    handlePlaybackError(seq);
                    return true;
                });
                player.prepareAsync();
            } catch (Exception e) {
                handlePlaybackError(seq);
            }
        });
    }

    private void handlePlaybackError(int seq) {
        if (seq != playSeq.get()) return;
        isLoading = false;
        isPrepared = false;
        if (!currentIsPreview && triedExclude.isEmpty() && !currentSourceKind.isEmpty()) {
            final String exclude = currentSourceKind;
            triedExclude = exclude;
            final String art = lastArtist;
            final String tit = lastTitle;
            final int expDur = lastExpectedDur;
            final String prev = lastPreviewUrl;
            final String cov = lastCoverUrl;
            ioPool.execute(() -> {
                ApiClient.ResolvedStream alt = ApiClient.resolveFullStream(art, tit, expDur, exclude);
                if (seq != playSeq.get()) return;
                if (alt != null) {
                    playResolved(seq, art, tit, expDur, prev, cov, alt.url, alt.kind, alt.referer, false);
                } else if (!prev.isEmpty()) {
                    playResolved(seq, art, tit, 30, "", cov, prev, "preview", "", true);
                } else {
                    failNoStream(seq, "Поток недоступен");
                }
            });
            return;
        }
        if (!currentIsPreview && !lastPreviewUrl.isEmpty()) {
            playResolved(seq, lastArtist, lastTitle, 30, "", lastCoverUrl, lastPreviewUrl, "preview", "", true);
        } else {
            failNoStream(seq, "Поток недоступен");
        }
    }

    private void fetchArtworkAsync(int seq, String urlStr) {
        if (urlStr == null || urlStr.isEmpty() || !urlStr.startsWith("http")) return;
        ioPool.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(4000);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0");
                if (conn.getResponseCode() != 200) return;
                try (InputStream in = conn.getInputStream()) {
                    Bitmap bmp = BitmapFactory.decodeStream(in);
                    if (bmp != null) {
                        final Bitmap scaled = Bitmap.createScaledBitmap(bmp, Math.min(256, bmp.getWidth()), Math.min(256, bmp.getHeight()), true);
                        main.post(() -> {
                            if (seq != playSeq.get()) return;
                            currentArt = scaled;
                            updateMediaMetadata();
                            updateNotification(isPlaying(), isPlaying() || isLoading);
                        });
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    public void togglePlay() {
        main.post(() -> {
            if (player == null || !isPrepared) return;
            if (player.isPlaying()) pauseInternal();
            else resumeInternal();
        });
    }

    public void pause() {
        main.post(this::pauseInternal);
    }

    private void pauseInternal() {
        if (player != null && isPrepared && player.isPlaying()) {
            player.pause();
            emitState(false);
            updateNotification(false, false);
        }
    }

    public void resume() {
        main.post(this::resumeInternal);
    }

    private void resumeInternal() {
        if (player != null && isPrepared && !player.isPlaying()) {
            requestFocus();
            player.start();
            emitState(true);
            updateNotification(true, true);
        }
    }

    public void seekTo(int ms) {
        main.post(() -> {
            if (player != null && isPrepared) {
                int dur = Math.max(0, player.getDuration());
                int safe = dur > 0 ? Math.max(0, Math.min(ms, dur)) : Math.max(0, ms);
                player.seekTo(safe);
                emitState(player.isPlaying());
            }
        });
    }

    public void setSpeed(float speed) {
        main.post(() -> {
            this.currentSpeed = Math.max(0.5f, Math.min(2.0f, speed));
            applySpeed();
        });
    }

    private void applySpeed() {
        if (player != null && isPrepared && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                boolean wasPlaying = player.isPlaying();
                PlaybackParams p = player.getPlaybackParams();
                p.setSpeed(currentSpeed);
                player.setPlaybackParams(p);
                if (!wasPlaying) player.pause();
            } catch (Exception ignored) {}
        }
    }

    private void initEqualizer(int sessionId) {
        try {
            if (equalizer != null) {
                equalizer.release();
                equalizer = null;
            }
            equalizer = new Equalizer(0, sessionId);
            equalizer.setEnabled(true);
            if (pendingEqLevels != null) applyEq(pendingEqLevels);
        } catch (Exception ignored) {}
    }

    public void applyEq(short[] millibels) {
        pendingEqLevels = millibels;
        if (equalizer == null || millibels == null || millibels.length == 0) return;
        try {
            short bands = equalizer.getNumberOfBands();
            short[] range = equalizer.getBandLevelRange();
            for (short b = 0; b < bands; b++) {
                int idx = Math.min(millibels.length - 1, (b * millibels.length) / Math.max(1, bands));
                short lvl = (short) Math.max(range[0], Math.min(range[1], millibels[idx]));
                equalizer.setBandLevel(b, lvl);
            }
        } catch (Exception ignored) {}
    }

    public int getCurrentPositionMs() {
        try { return player != null && isPrepared ? player.getCurrentPosition() : 0; } catch (Exception e) { return 0; }
    }

    public int getDurationMs() {
        try { return player != null && isPrepared ? player.getDuration() : lastExpectedDur * 1000; } catch (Exception e) { return lastExpectedDur * 1000; }
    }

    public boolean isPlaying() {
        try { return player != null && isPrepared && player.isPlaying(); } catch (Exception e) { return false; }
    }

    private void updateMediaMetadata() {
        if (mediaSession == null) return;
        MediaMetadata.Builder mb = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, getDurationMs());
        if (currentArt != null) {
            mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentArt);
        }
        mediaSession.setMetadata(mb.build());
    }

    private void emitState(boolean playing) {
        if (callback != null) {
            callback.onStateChanged(playing, isLoading, getCurrentPositionMs(), getDurationMs(), currentSourceKind, currentIsPreview);
        }
        if (mediaSession != null) {
            int state = isLoading ? PlaybackState.STATE_BUFFERING : playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PLAY
                            | PlaybackState.ACTION_PAUSE
                            | PlaybackState.ACTION_SKIP_TO_NEXT
                            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                            | PlaybackState.ACTION_SEEK_TO)
                    .setState(state, getCurrentPositionMs(), currentSpeed)
                    .build());
        }
    }

    private PendingIntent actionIntent(String action, int reqCode) {
        Intent i = new Intent(this, PlaybackService.class).setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getService(this, reqCode, i, flags);
    }

    private void updateNotification(boolean playing, boolean keepForeground) {
        Intent openIntent = new Intent(this, MainActivity.class);
        int pFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, pFlags);

        Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        nb.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(currentTitle)
                .setContentText(currentArtist.isEmpty() ? "featMusic" : currentArtist)
                .setContentIntent(contentIntent)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .addAction(android.R.drawable.ic_media_previous, "Назад", actionIntent(ACTION_PREV, 1))
                .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "Пауза" : "Играть", actionIntent(ACTION_PLAY_PAUSE, 2))
                .addAction(android.R.drawable.ic_media_next, "Дальше", actionIntent(ACTION_NEXT, 3))
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
        if (currentArt != null) {
            nb.setLargeIcon(currentArt);
        }

        Notification n = nb.build();
        try {
            if (keepForeground) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIF_ID, n);
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_DETACH);
                } else {
                    stopForeground(false);
                }
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIF_ID, n);
            }
        } catch (Exception ignored) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, n);
        }
    }

    private void releasePlayer() {
        if (equalizer != null) {
            try { equalizer.release(); } catch (Exception ignored) {}
            equalizer = null;
        }
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            try { player.reset(); } catch (Exception ignored) {}
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
    }

    @Override
    public void onDestroy() {
        playSeq.incrementAndGet();
        ioPool.shutdownNow();
        releasePlayer();
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (noisyReceiver != null) {
            try { unregisterReceiver(noisyReceiver); } catch (Exception ignored) {}
        }
        super.onDestroy();
    }
}
