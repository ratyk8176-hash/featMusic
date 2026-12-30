package com.featmusic.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.audiofx.DynamicsProcessing;
import android.media.audiofx.Equalizer;
import android.media.audiofx.PresetReverb;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.AuxEffectInfo;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;

import java.io.File;

import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Флагманский аудио-сервис featMusic на Google Media3 ExoPlayer + OkHttp 4:
 * - True bit-perfect bypass (эффекты полностью отключаются при нулевом EQ)
 * - 10-band DynamicsProcessing (API 28+) + Auto-Preamp + Sub-Cut 32 Гц + Brickwall Limiter -1 dB
 * - Аппаратный PresetReverb + настоящая связка скорости/тона (PlaybackParameters(speed, pitch)) для Sped Up / Slowed+Reverb
 * - Фоновая работа, A-B петля, таймер сна, MediaSession + обложки на экране блокировки.
 */
@OptIn(markerClass = UnstableApi.class)
public class PlaybackService extends Service {
    public static final String ACTION_PLAY_PAUSE = "com.featmusic.app.PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.featmusic.app.NEXT";
    public static final String ACTION_PREV = "com.featmusic.app.PREV";
    private static final String CHANNEL_ID = "featmusic_playback";
    private static final int NOTIF_ID = 1001;
    private static final String UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private static final float[] ISO_FREQS_10 = {
            31.5f, 63f, 125f, 250f, 500f, 1000f, 2000f, 4000f, 8000f, 16000f
    };

    public interface Callback {
        void onStateChanged(boolean playing, boolean loading, int posMs, int durMs, String sourceKind, boolean isPreview);
        void onEnded();
        void onNext();
        void onPrev();
        void onError(String message);
        void onSleepTick(int remainingSec);
    }

    public class LocalBinder extends Binder {
        public PlaybackService getService() { return PlaybackService.this; }
    }

    private final IBinder binder = new LocalBinder();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService ioPool = Executors.newCachedThreadPool();
    private final AtomicInteger playSeq = new AtomicInteger(0);

    private ExoPlayer exo;
    private OkHttpDataSource.Factory okFactory;
    private SimpleCache mediaCache;
    private StandaloneDatabaseProvider cacheDb;
    private DynamicsProcessing dynamics;
    private Equalizer legacyEq;
    private PresetReverb reverb;
    private int currentAudioSessionId = C.AUDIO_SESSION_ID_UNSET;
    private MediaSession mediaSession;
    private Callback callback;

    private String currentTitle = "featMusic";
    private String currentArtist = "";
    private String currentCoverUrl = "";
    private Bitmap currentArt = null;
    private String currentSourceKind = "";
    private boolean currentIsPreview = false;
    private boolean isLoading = false;

    // Audio FX / EQ state
    private float[] eqGains10 = new float[10];
    private float eqPreampDb = 0f;
    private boolean eqAutoPreamp = true;
    private boolean eqSubCut = false;
    private boolean eqBypass = false;
    private float fxSpeed = 1.0f;
    private float fxPitch = 1.0f;
    private float fxReverb = 0.0f;
    private Runnable fxRampRunnable = null;

    // A-B Loop
    private int loopAMs = -1;
    private int loopBMs = -1;

    // Sleep timer
    private int sleepRemainingSec = -1;
    private boolean sleepTrackEnd = false;

    // Failover metadata
    private String lastArtist = "";
    private String lastTitle = "";
    private String lastCoverUrl = "";
    private int lastExpectedDur = 0;
    private String lastPreviewUrl = "";
    private String triedExclude = "";

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (exo != null && exo.isPlaying()) {
                int pos = (int) Math.max(0, exo.getCurrentPosition());
                if (loopAMs >= 0 && loopBMs > loopAMs + 400 && pos >= loopBMs) {
                    exo.seekTo(loopAMs);
                }
            }
            main.postDelayed(this, 180);
        }
    };

    private final Runnable sleepTick = new Runnable() {
        @Override
        public void run() {
            if (sleepRemainingSec > 0) {
                sleepRemainingSec--;
                if (callback != null) callback.onSleepTick(sleepRemainingSec);
                if (sleepRemainingSec == 0) {
                    sleepRemainingSec = -1;
                    pauseInternal();
                    if (callback != null) callback.onError("Таймер сна: воспроизведение остановлено");
                    return;
                }
                main.postDelayed(this, 1000);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        initMediaSession();
        initExoPlayer();
        main.post(ticker);
    }

    private void initExoPlayer() {
        OkHttpClient client = ApiClient.getSharedHttpClient();
        okFactory = new OkHttpDataSource.Factory(client).setUserAgent(UA);

        // Hard 8 MB audio RAM buffer cap + 120 MB LRU disk cache (SimpleCache) for zero-traffic replay/seek!
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(12000, 32000, 1200, 2500)
                .setTargetBufferBytes(8 * 1024 * 1024)
                .setPrioritizeTimeOverSizeThresholds(false)
                .build();

        DefaultMediaSourceFactory mediaFactory;
        try {
            File cacheDir = new File(getCacheDir(), "exo_media_cache");
            cacheDb = new StandaloneDatabaseProvider(this);
            mediaCache = new SimpleCache(cacheDir, new LeastRecentlyUsedCacheEvictor(120L * 1024L * 1024L), cacheDb);
            CacheDataSource.Factory cacheFactory = new CacheDataSource.Factory()
                    .setCache(mediaCache)
                    .setUpstreamDataSourceFactory(okFactory)
                    .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
            mediaFactory = new DefaultMediaSourceFactory(cacheFactory);
        } catch (Exception ignored) {
            mediaFactory = new DefaultMediaSourceFactory(okFactory);
        }

        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        exo = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(mediaFactory)
                .setLoadControl(loadControl)
                .setAudioAttributes(attrs, true)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();

        exo.addListener(new Player.Listener() {
            @Override
            public void onAudioSessionIdChanged(int audioSessionId) {
                currentAudioSessionId = audioSessionId;
                attachAudioEffects(audioSessionId);
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_BUFFERING) {
                    isLoading = true;
                    emitState(false);
                } else if (playbackState == Player.STATE_READY) {
                    isLoading = false;
                    boolean pl = exo.isPlaying();
                    updateMediaMetadata();
                    emitState(pl);
                    updateNotification(pl, pl);
                } else if (playbackState == Player.STATE_ENDED) {
                    isLoading = false;
                    if (sleepTrackEnd) {
                        sleepTrackEnd = false;
                        emitState(false);
                        updateNotification(false, false);
                        if (callback != null) callback.onError("Таймер сна: трек завершён");
                        return;
                    }
                    emitState(false);
                    updateNotification(false, false);
                    if (callback != null) callback.onEnded();
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (isPlaying) isLoading = false;
                emitState(isPlaying);
                updateNotification(isPlaying, isPlaying || isLoading);
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                handlePlaybackError(playSeq.get());
            }
        });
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

    public int beginNewPlay(String title, String artist, String coverUrl, int expectedDur) {
        final int seq = playSeq.incrementAndGet();
        main.post(() -> {
            if (seq != playSeq.get()) return;
            triedExclude = "";
            loopAMs = -1;
            loopBMs = -1;
            currentTitle = title == null ? "featMusic" : title;
            currentArtist = artist == null ? "" : artist;
            currentCoverUrl = coverUrl == null ? "" : coverUrl;
            currentArt = null;
            currentSourceKind = "";
            currentIsPreview = false;
            lastExpectedDur = Math.max(0, expectedDur);
            isLoading = true;
            if (exo != null) {
                exo.stop();
                exo.clearMediaItems();
            }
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
            emitState(false);
            updateNotification(false, false);
            if (callback != null) callback.onError(message);
        });
    }

    public void playResolved(int seq, String artist, String title, int expectedDur, String previewUrl,
                             String coverUrl, String streamUrl, String kind, String referer, boolean isPreview) {
        main.post(() -> {
            if (seq != playSeq.get() || exo == null) return;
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

            Map<String, String> headers = new HashMap<>();
            headers.put("User-Agent", UA);
            if (referer != null && !referer.isEmpty()) headers.put("Referer", referer);
            okFactory.setDefaultRequestProperties(headers);

            exo.setMediaItem(MediaItem.fromUri(Uri.parse(streamUrl)));
            exo.setPlaybackParameters(new PlaybackParameters(fxSpeed, fxPitch));
            exo.prepare();
            exo.play();
            applyReverb();
            applyEqEffects();
            emitState(false);
            updateNotification(false, true);
        });
    }

    private void handlePlaybackError(int seq) {
        if (seq != playSeq.get()) return;
        isLoading = false;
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
            try {
                // Downsampled 256x256 via Glide (bounded disk/RAM cache instead of raw BitmapFactory!)
                final Bitmap scaled = Glide.with(getApplicationContext())
                        .asBitmap()
                        .load(urlStr)
                        .diskCacheStrategy(DiskCacheStrategy.DATA)
                        .override(256, 256)
                        .centerCrop()
                        .submit()
                        .get();
                if (scaled != null) {
                    main.post(() -> {
                        if (seq != playSeq.get()) return;
                        currentArt = scaled;
                        updateMediaMetadata();
                        updateNotification(isPlaying(), isPlaying() || isLoading);
                    });
                }
            } catch (Exception ignored) {}
        });
    }

    public void togglePlay() {
        main.post(() -> {
            if (exo == null) return;
            if (exo.isPlaying()) pauseInternal();
            else resumeInternal();
        });
    }

    public void pause() { main.post(this::pauseInternal); }

    private void pauseInternal() {
        if (exo != null) {
            exo.pause();
            emitState(false);
            updateNotification(false, false);
        }
    }

    public void resume() { main.post(this::resumeInternal); }

    private void resumeInternal() {
        if (exo != null) {
            exo.play();
            emitState(true);
            updateNotification(true, true);
        }
    }

    public void seekTo(int ms) {
        main.post(() -> {
            if (exo != null) {
                long dur = Math.max(0, exo.getDuration());
                long safe = dur > 0 ? Math.max(0, Math.min(ms, dur)) : Math.max(0, ms);
                exo.seekTo(safe);
                emitState(exo.isPlaying());
            }
        });
    }

    private void cancelFxRamp() {
        if (fxRampRunnable != null) {
            main.removeCallbacks(fxRampRunnable);
            fxRampRunnable = null;
        }
    }

    public void setAudioFx(float speed, float pitch, float reverbAmount) {
        setAudioFxSmooth(speed, pitch, reverbAmount, 0);
    }

    public void setAudioFxSmooth(float speed, float pitch, float reverbAmount, int durationMs) {
        main.post(() -> {
            cancelFxRamp();
            final float targetSpeed = Math.max(0.55f, Math.min(1.75f, speed));
            final float targetPitch = Math.max(0.55f, Math.min(1.75f, pitch));
            final float targetReverb = Math.max(0f, Math.min(1f, reverbAmount));
            final int dur = Math.max(0, Math.min(2000, durationMs));

            final float startSpeed = fxSpeed;
            final float startPitch = fxPitch;
            final float startReverb = fxReverb;
            boolean small = Math.abs(targetSpeed - startSpeed) < 0.01f
                    && Math.abs(targetPitch - startPitch) < 0.01f
                    && Math.abs(targetReverb - startReverb) < 0.01f;

            if (dur <= 30 || small || exo == null) {
                fxSpeed = targetSpeed;
                fxPitch = targetPitch;
                fxReverb = targetReverb;
                if (exo != null) exo.setPlaybackParameters(new PlaybackParameters(fxSpeed, fxPitch));
                applyReverb();
                return;
            }

            final long t0 = android.os.SystemClock.uptimeMillis();
            final Runnable step = new Runnable() {
                @Override
                public void run() {
                    long elapsed = android.os.SystemClock.uptimeMillis() - t0;
                    float raw = Math.min(1f, (float) elapsed / (float) dur);
                    // Cubic ease-out for smooth tape/vinyl ramp: Sped Up <-> Normal <-> Slowed+
                    float ease = 1f - (float) Math.pow(1f - raw, 3.0);
                    fxSpeed = startSpeed + (targetSpeed - startSpeed) * ease;
                    fxPitch = startPitch + (targetPitch - startPitch) * ease;
                    fxReverb = startReverb + (targetReverb - startReverb) * ease;
                    if (exo != null) {
                        exo.setPlaybackParameters(new PlaybackParameters(fxSpeed, fxPitch));
                    }
                    applyReverb();
                    if (raw < 1f) {
                        main.postDelayed(this, 28);
                    } else {
                        fxSpeed = targetSpeed;
                        fxPitch = targetPitch;
                        fxReverb = targetReverb;
                        fxRampRunnable = null;
                    }
                }
            };
            fxRampRunnable = step;
            main.post(step);
        });
    }

    public void setEq10(float[] gains10, float preampDb, boolean autoPreamp, boolean subCut, boolean bypass) {
        main.post(() -> {
            if (gains10 != null && gains10.length > 0) {
                for (int i = 0; i < 10; i++) {
                    float g = i < gains10.length ? gains10[i] : 0f;
                    eqGains10[i] = Math.max(-15f, Math.min(15f, Float.isFinite(g) ? g : 0f));
                }
            }
            eqPreampDb = Math.max(-12f, Math.min(12f, preampDb));
            eqAutoPreamp = autoPreamp;
            eqSubCut = subCut;
            eqBypass = bypass;
            applyEqEffects();
        });
    }

    public void setLoopPoints(int aMs, int bMs) {
        main.post(() -> {
            loopAMs = aMs;
            loopBMs = bMs;
        });
    }

    public void setSleepTimer(int seconds, boolean trackEnd) {
        main.post(() -> {
            main.removeCallbacks(sleepTick);
            sleepTrackEnd = trackEnd;
            if (seconds > 0 && !trackEnd) {
                sleepRemainingSec = seconds;
                if (callback != null) callback.onSleepTick(sleepRemainingSec);
                main.postDelayed(sleepTick, 1000);
            } else {
                sleepRemainingSec = -1;
                if (callback != null) callback.onSleepTick(-1);
            }
        });
    }

    public int getSleepRemainingSec() { return sleepRemainingSec; }

    public String getEngineInfo() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? "ExoPlayer 1.4 · SimpleCache 120MB · Glide · Palette · DynamicsProcessing"
                : "ExoPlayer 1.4 · SimpleCache 120MB · Glide · Palette · EQ";
    }

    private void attachAudioEffects(int sessionId) {
        if (sessionId == C.AUDIO_SESSION_ID_UNSET || sessionId == 0) return;
        releaseEffects();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                DynamicsProcessing.Config cfg = new DynamicsProcessing.Config.Builder(
                        DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                        2,
                        true, 10,
                        false, 0,
                        false, 0,
                        true
                ).build();
                dynamics = new DynamicsProcessing(0, sessionId, cfg);
            } else {
                legacyEq = new Equalizer(0, sessionId);
            }
        } catch (Exception ignored) {
            try {
                if (legacyEq == null) legacyEq = new Equalizer(0, sessionId);
            } catch (Exception ignored2) {}
        }
        try {
            reverb = new PresetReverb(0, sessionId);
            reverb.setPreset(PresetReverb.PRESET_LARGEHALL);
            reverb.setEnabled(false);
        } catch (Exception ignored) {
            reverb = null;
        }
        applyEqEffects();
        applyReverb();
    }

    private boolean isEqFlat() {
        if (eqSubCut) return false;
        if (Math.abs(eqPreampDb) > 0.05f && !eqAutoPreamp) return false;
        for (float g : eqGains10) {
            if (Math.abs(g) > 0.05f) return false;
        }
        return true;
    }

    private void applyEqEffects() {
        // Bit-perfect bypass: полностью выключаем обработку при Flat или Bypass!
        boolean disableAll = eqBypass || isEqFlat();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && dynamics != null) {
            try {
                if (disableAll) {
                    dynamics.setEnabled(false);
                    return;
                }
                float maxBoost = 0f;
                for (int i = 0; i < 10; i++) {
                    float g = (eqSubCut && i == 0) ? Math.min(eqGains10[i], -12f) : eqGains10[i];
                    if (g > maxBoost) maxBoost = g;
                }
                float headroom = eqAutoPreamp ? -(maxBoost + 0.5f) : eqPreampDb;
                dynamics.setInputGainAllChannelsTo(Math.max(-15f, Math.min(12f, headroom)));

                DynamicsProcessing.Eq eq = new DynamicsProcessing.Eq(true, true, 10);
                for (int i = 0; i < 10; i++) {
                    float g = (eqSubCut && i == 0) ? Math.min(eqGains10[i], -12f) : eqGains10[i];
                    DynamicsProcessing.EqBand band = new DynamicsProcessing.EqBand(true, ISO_FREQS_10[i], g);
                    eq.setBand(i, band);
                }
                dynamics.setPreEqAllChannelsTo(eq);

                // Brickwall Limiter -1.0 dB: полностью убирает хрип и клиппинг на басах!
                DynamicsProcessing.Limiter lim = new DynamicsProcessing.Limiter(
                        true, true, 0,
                        2.0f, 60.0f, 10.0f,
                        -1.0f, 0.0f
                );
                dynamics.setLimiterAllChannelsTo(lim);
                dynamics.setEnabled(true);
            } catch (Exception ignored) {}
            return;
        }

        if (legacyEq != null) {
            try {
                if (disableAll) {
                    legacyEq.setEnabled(false);
                    return;
                }
                short bands = legacyEq.getNumberOfBands();
                short[] range = legacyEq.getBandLevelRange();
                float maxBoost = 0f;
                for (float g : eqGains10) if (g > maxBoost) maxBoost = g;
                float cut = eqAutoPreamp ? maxBoost + 0.5f : -eqPreampDb;
                for (short b = 0; b < bands; b++) {
                    int idx = Math.min(9, (b * 10) / Math.max(1, bands));
                    float g = (eqSubCut && idx == 0) ? Math.min(eqGains10[idx], -12f) : eqGains10[idx];
                    short mb = (short) Math.round((g - cut) * 100f);
                    legacyEq.setBandLevel(b, (short) Math.max(range[0], Math.min(range[1], mb)));
                }
                legacyEq.setEnabled(true);
            } catch (Exception ignored) {}
        }
    }

    private void applyReverb() {
        if (exo == null || reverb == null) return;
        try {
            if (fxReverb <= 0.02f) {
                reverb.setEnabled(false);
                exo.setAuxEffectInfo(new AuxEffectInfo(AuxEffectInfo.NO_AUX_EFFECT_ID, 0f));
            } else {
                reverb.setPreset(fxReverb > 0.65f ? PresetReverb.PRESET_LARGEHALL : fxReverb > 0.35f ? PresetReverb.PRESET_MEDIUMHALL : PresetReverb.PRESET_PLATE);
                reverb.setEnabled(true);
                exo.setAuxEffectInfo(new AuxEffectInfo(reverb.getId(), Math.min(0.9f, fxReverb * 0.85f)));
            }
        } catch (Exception ignored) {}
    }

    public int getCurrentPositionMs() {
        try { return exo != null ? (int) Math.max(0, exo.getCurrentPosition()) : 0; } catch (Exception e) { return 0; }
    }

    public int getDurationMs() {
        try {
            if (exo == null) return lastExpectedDur * 1000;
            long d = exo.getDuration();
            return d > 0 && d != C.TIME_UNSET ? (int) d : lastExpectedDur * 1000;
        } catch (Exception e) { return lastExpectedDur * 1000; }
    }

    public boolean isPlaying() {
        try { return exo != null && exo.isPlaying(); } catch (Exception e) { return false; }
    }

    private void updateMediaMetadata() {
        if (mediaSession == null) return;
        MediaMetadata.Builder mb = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, getDurationMs());
        if (currentArt != null) mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentArt);
        mediaSession.setMetadata(mb.build());
    }

    private void emitState(boolean playing) {
        if (callback != null) {
            callback.onStateChanged(playing, isLoading, getCurrentPositionMs(), getDurationMs(), currentSourceKind, currentIsPreview);
        }
        if (mediaSession != null) {
            int state = isLoading ? PlaybackState.STATE_BUFFERING : playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
                    .setState(state, getCurrentPositionMs(), fxSpeed)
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
        if (currentArt != null) nb.setLargeIcon(currentArt);

        Notification n = nb.build();
        try {
            if (keepForeground) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIF_ID, n);
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_DETACH);
                else stopForeground(false);
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIF_ID, n);
            }
        } catch (Exception ignored) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, n);
        }
    }

    private void releaseEffects() {
        if (dynamics != null) { try { dynamics.release(); } catch (Exception ignored) {} dynamics = null; }
        if (legacyEq != null) { try { legacyEq.release(); } catch (Exception ignored) {} legacyEq = null; }
        if (reverb != null) { try { reverb.release(); } catch (Exception ignored) {} reverb = null; }
    }

    @Override
    public void onDestroy() {
        playSeq.incrementAndGet();
        cancelFxRamp();
        main.removeCallbacksAndMessages(null);
        ioPool.shutdownNow();
        releaseEffects();
        if (exo != null) { try { exo.release(); } catch (Exception ignored) {} exo = null; }
        if (mediaCache != null) { try { mediaCache.release(); } catch (Exception ignored) {} mediaCache = null; }
        if (mediaSession != null) { mediaSession.release(); mediaSession = null; }
        super.onDestroy();
    }
}
