package com.featmusic.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.palette.graphics.Palette;
import com.bumptech.glide.Glide;
import com.bumptech.glide.MemoryCategory;
import com.bumptech.glide.load.engine.DiskCacheStrategy;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Автономное Android-приложение featMusic на Google Media3 ExoPlayer + OkHttp 4 + DynamicsProcessing.
 */
public class MainActivity extends Activity {
    private static final int BG_COLOR = Color.parseColor("#121210");
    private static final String PREFS = "featmusic_store";
    private final ExecutorService bg = Executors.newCachedThreadPool();

    private WebView webView;
    private PlaybackService service;
    private boolean bound = false;
    private SharedPreferences prefs;

    private final ServiceConnection conn = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            service = ((PlaybackService.LocalBinder) binder).getService();
            bound = true;
            service.setCallback(new PlaybackService.Callback() {
                @Override
                public void onStateChanged(boolean playing, boolean loading, int posMs, int durMs, String sourceKind, boolean isPreview) {
                    emitJs("window.__FM_PLAYER_STATE && window.__FM_PLAYER_STATE("
                            + playing + "," + loading + "," + posMs + "," + durMs + ","
                            + quote(sourceKind) + "," + isPreview + ")");
                }
                @Override public void onEnded() { emitJs("window.__FM_NEXT && window.__FM_NEXT(true)"); }
                @Override public void onNext() { emitJs("window.__FM_NEXT && window.__FM_NEXT(false)"); }
                @Override public void onPrev() { emitJs("window.__FM_PREV && window.__FM_PREV()"); }
                @Override public void onError(String message) { emitJs("window.__FM_ERROR && window.__FM_ERROR(" + quote(message) + ")"); }
                @Override public void onSleepTick(int remSec) { emitJs("window.__FM_SLEEP_TICK && window.__FM_SLEEP_TICK(" + remSec + ")"); }
            });
            emitJs("window.__FM_SERVICE_READY && window.__FM_SERVICE_READY(" + quote(service.getEngineInfo()) + ")");
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            bound = false;
            service = null;
        }
    };

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window w = getWindow();
        w.setStatusBarColor(BG_COLOR);
        w.setNavigationBarColor(BG_COLOR);

        if (Build.VERSION.SDK_INT >= 33) {
            try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1); } catch (Exception ignored) {}
        }

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        try { Glide.get(this).setMemoryCategory(MemoryCategory.LOW); } catch (Exception ignored) {}

        Intent svcIntent = new Intent(this, PlaybackService.class);
        try { startService(svcIntent); } catch (Exception ignored) {}
        bindService(svcIntent, conn, BIND_AUTO_CREATE);

        webView = new WebView(this);
        webView.setBackgroundColor(BG_COLOR);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && ("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) {}
                    return true;
                }
                return false;
            }
        });
        webView.addJavascriptInterface(new NativeBridge(), "FeatMusicNative");

        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }

    private void emitJs(String code) {
        if (webView == null) return;
        runOnUiThread(() -> {
            if (webView != null) {
                try { webView.evaluateJavascript(code, null); } catch (Exception ignored) {}
            }
        });
    }

    private static String quote(String s) {
        return JSONObject.quote(s == null ? "" : s)
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
    }

    private final class NativeBridge {
        @JavascriptInterface
        public void getHome(String reqId, String country, String seedsJson, String penalizeJson) {
            bg.execute(() -> {
                try {
                    JSONArray seeds = (seedsJson == null || seedsJson.isEmpty()) ? new JSONArray() : new JSONArray(seedsJson);
                    JSONArray penalize = (penalizeJson == null || penalizeJson.isEmpty()) ? new JSONArray() : new JSONArray(penalizeJson);
                    JSONObject data = ApiClient.getHomeFeed(country, seeds, penalize);
                    emitJs("window.__FM_RESOLVE && window.__FM_RESOLVE(" + quote(reqId) + "," + quote(data.toString()) + ")");
                } catch (Exception e) {
                    emitJs("window.__FM_RESOLVE && window.__FM_RESOLVE(" + quote(reqId) + ",'{\"chart\":[],\"recommended\":[]}')");
                }
            });
        }

        @JavascriptInterface
        public void search(String reqId, String query, String country) {
            bg.execute(() -> {
                JSONObject data = ApiClient.searchAll(query, country);
                emitJs("window.__FM_RESOLVE && window.__FM_RESOLVE(" + quote(reqId) + "," + quote(data.toString()) + ")");
            });
        }

        @JavascriptInterface
        public void getRadio(String reqId, String seedsJson, String excludeJson, int limit, boolean playlistOnly, String penalizeJson) {
            bg.execute(() -> {
                try {
                    JSONArray seeds = (seedsJson == null || seedsJson.isEmpty()) ? new JSONArray() : new JSONArray(seedsJson);
                    JSONArray excl = (excludeJson == null || excludeJson.isEmpty()) ? new JSONArray() : new JSONArray(excludeJson);
                    JSONArray penalize = (penalizeJson == null || penalizeJson.isEmpty()) ? new JSONArray() : new JSONArray(penalizeJson);
                    JSONObject data = ApiClient.getRadio(seeds, excl, limit, playlistOnly, penalize);
                    emitJs("window.__FM_RESOLVE && window.__FM_RESOLVE(" + quote(reqId) + "," + quote(data.toString()) + ")");
                } catch (Exception e) {
                    emitJs("window.__FM_RESOLVE && window.__FM_RESOLVE(" + quote(reqId) + ",'{\"tracks\":[]}')");
                }
            });
        }

        @JavascriptInterface
        public void getLyrics(String reqId, String artist, String title, int duration) {
            bg.execute(() -> {
                String json = ApiClient.getLyricsJson(artist, title, duration);
                emitJs("window.__FM_RESOLVE && window.__FM_RESOLVE(" + quote(reqId) + "," + quote(json) + ")");
            });
        }

        @JavascriptInterface
        public void playTrack(String artist, String title, int expectedDur, String previewUrl, boolean prioritizeFull, String coverUrl) {
            PlaybackService svc = service;
            if (svc == null) {
                emitJs("window.__FM_ERROR && window.__FM_ERROR(" + quote("Аудио-сервис запускается, нажми ещё раз") + ")");
                return;
            }
            final int seq = svc.beginNewPlay(title, artist, coverUrl, expectedDur);
            bg.execute(() -> {
                ApiClient.ResolvedStream stream = prioritizeFull
                        ? ApiClient.resolveFullStream(artist, title, expectedDur, "")
                        : null;
                if (seq != svc.getPlaySeq()) return;
                if (stream != null) {
                    svc.playResolved(seq, artist, title, expectedDur, previewUrl, coverUrl, stream.url, stream.kind, stream.referer, false);
                } else if (previewUrl != null && !previewUrl.isEmpty()) {
                    svc.playResolved(seq, artist, title, 30, "", coverUrl, previewUrl, "preview", "", true);
                } else {
                    svc.failNoStream(seq, "Поток недоступен");
                }
            });
        }

        @JavascriptInterface
        public void prewarmTrack(String artist, String title, int expectedDur) {
            bg.execute(() -> ApiClient.resolveFullStream(artist, title, expectedDur, ""));
        }

        @JavascriptInterface public void togglePlay() { if (service != null) service.togglePlay(); }
        @JavascriptInterface public void pause() { if (service != null) service.pause(); }
        @JavascriptInterface public void seekTo(int ms) { if (service != null) service.seekTo(ms); }

        @JavascriptInterface
        public void setSpeed(float speed) {
            if (service != null) service.setAudioFx(speed, 1.0f, 0.0f);
        }

        @JavascriptInterface
        public void setAudioFx(float speed, float pitch, float reverb) {
            if (service != null) service.setAudioFxSmooth(speed, pitch, reverb, 0);
        }

        @JavascriptInterface
        public void setAudioFxSmooth(float speed, float pitch, float reverb, int durationMs) {
            if (service != null) service.setAudioFxSmooth(speed, pitch, reverb, durationMs);
        }

        @JavascriptInterface
        public void extractCoverPalette(String reqId, String coverUrl) {
            bg.execute(() -> {
                JSONObject out = new JSONObject();
                try {
                    if (coverUrl == null || !coverUrl.startsWith("http")) {
                        out.put("hex", "#FF5A1F").put("r", 255).put("g", 90).put("b", 31).put("fallback", true);
                    } else {
                        Bitmap bmp = Glide.with(getApplicationContext())
                                .asBitmap()
                                .load(coverUrl)
                                .diskCacheStrategy(DiskCacheStrategy.DATA)
                                .override(96, 96)
                                .centerCrop()
                                .submit()
                                .get();
                        Palette p = Palette.from(bmp).maximumColorCount(12).generate();
                        int rgb = p.getVibrantColor(p.getMutedColor(p.getDominantColor(0xFFFF5A1F)));
                        int r = Color.red(rgb), g = Color.green(rgb), b = Color.blue(rgb);
                        float[] hsl = new float[3];
                        Color.RGBToHSV(r, g, b, hsl);
                        if (hsl[1] < 0.14f || hsl[2] < 0.12f) {
                            r = 255; g = 90; b = 31;
                        } else {
                            hsl[1] = Math.max(0.52f, Math.min(0.86f, hsl[1]));
                            hsl[2] = Math.max(0.66f, Math.min(0.95f, hsl[2]));
                            int tuned = Color.HSVToColor(hsl);
                            r = Color.red(tuned); g = Color.green(tuned); b = Color.blue(tuned);
                        }
                        String hex = String.format("#%02X%02X%02X", r, g, b);
                        out.put("hex", hex).put("r", r).put("g", g).put("b", b).put("fallback", false);
                    }
                } catch (Exception e) {
                    try { out.put("hex", "#FF5A1F").put("r", 255).put("g", 90).put("b", 31).put("fallback", true); } catch (Exception ignored) {}
                }
                emitJs("window.__FM_RESOLVE && window.__FM_RESOLVE(" + quote(reqId) + "," + quote(out.toString()) + ")");
            });
        }

        @JavascriptInterface
        public void trimMemory() {
            runOnUiThread(() -> {
                try { Glide.get(MainActivity.this).clearMemory(); } catch (Exception ignored) {}
                try { if (webView != null) webView.clearCache(false); } catch (Exception ignored) {}
                ApiClient.trimCaches();
            });
        }

        @JavascriptInterface
        public void setEq10(String gainsJson, float preampDb, boolean autoPreamp, boolean subCut, boolean bypass) {
            PlaybackService svc = service;
            if (svc == null) return;
            try {
                JSONArray arr = new JSONArray(gainsJson);
                float[] g = new float[10];
                for (int i = 0; i < 10; i++) g[i] = (float) arr.optDouble(i, 0.0);
                svc.setEq10(g, preampDb, autoPreamp, subCut, bypass);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void setLoop(int aMs, int bMs) {
            if (service != null) service.setLoopPoints(aMs, bMs);
        }

        @JavascriptInterface
        public void setSleepTimer(int seconds, boolean trackEnd) {
            if (service != null) service.setSleepTimer(seconds, trackEnd);
        }

        @JavascriptInterface
        public int getCurrentPositionMs() { return service != null ? service.getCurrentPositionMs() : 0; }

        @JavascriptInterface
        public int getDurationMs() { return service != null ? service.getDurationMs() : 0; }

        @JavascriptInterface
        public boolean isPlaying() { return service != null && service.isPlaying(); }

        @JavascriptInterface
        public String getEngineInfo() { return service != null ? service.getEngineInfo() : "ExoPlayer 1.4 · OkHttp 4"; }

        @JavascriptInterface
        public String sha256(String input, String salt) {
            try {
                String payload = (salt == null ? "" : salt) + "::featmusic::" + (input == null ? "" : input);
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] digest = md.digest(payload.getBytes(StandardCharsets.UTF_8));
                StringBuilder hex = new StringBuilder(digest.length * 2);
                for (byte b : digest) hex.append(String.format("%02x", b & 0xff));
                return hex.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void shareText(String subject, String text) {
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_SUBJECT, subject == null ? "featMusic" : subject);
                    send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                    startActivity(Intent.createChooser(send, "Поделиться"));
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void saveData(String key, String value) {
            if (key != null && value != null) prefs.edit().putString(key, value).apply();
        }

        @JavascriptInterface
        public String loadData(String key) {
            return key == null ? "" : prefs.getString(key, "");
        }

        @JavascriptInterface public void minimizeApp() { runOnUiThread(() -> moveTaskToBack(true)); }
        @JavascriptInterface public void exitApp() { runOnUiThread(() -> finish()); }
    }

    @Override
    public void onBackPressed() {
        if (webView == null) { moveTaskToBack(true); return; }
        webView.evaluateJavascript("window.__FM_BACK ? window.__FM_BACK() : false", value -> {
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        try { Glide.get(this).trimMemory(level); } catch (Exception ignored) {}
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            ApiClient.trimCaches();
            if (webView != null) {
                try { webView.clearCache(false); } catch (Exception ignored) {}
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (bound) { try { unbindService(conn); } catch (Exception ignored) {} bound = false; }
        bg.shutdownNow();
        if (webView != null) { webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
