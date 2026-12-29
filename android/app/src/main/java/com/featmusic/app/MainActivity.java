package com.featmusic.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.DownloadListener;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "featmusic_prefs";
    private static final String KEY_SERVER_URL = "server_url";

    private static final int BG_COLOR = Color.parseColor("#121210");
    private static final int SURFACE_COLOR = Color.parseColor("#1A1A17");
    private static final int BORDER_COLOR = Color.parseColor("#2A2A26");
    private static final int INK_COLOR = Color.parseColor("#F2EFE9");
    private static final int MUTED_COLOR = Color.parseColor("#938F86");
    private static final int ACCENT_COLOR = Color.parseColor("#FF5A1F");

    private FrameLayout rootLayout;
    private WebView webView;
    private LinearLayout setupView;
    private LinearLayout errorView;
    private TextView errorDetailText;
    private EditText urlInput;
    private SharedPreferences prefs;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(BG_COLOR);
        window.setNavigationBarColor(BG_COLOR);

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(BG_COLOR);

        buildWebView();
        buildSetupView();
        buildErrorView();

        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        rootLayout.addView(setupView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        rootLayout.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(rootLayout);

        String savedUrl = prefs.getString(KEY_SERVER_URL, "");
        if (savedUrl != null && isValidUrl(savedUrl)) {
            connectToServer(savedUrl);
        } else {
            showSetup("");
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildWebView() {
        webView = new WebView(this);
        webView.setBackgroundColor(BG_COLOR);
        webView.setVisibility(View.GONE);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String saved = prefs.getString(KEY_SERVER_URL, "");
                if (!saved.isEmpty()) {
                    Uri base = Uri.parse(saved);
                    if (uri.getHost() != null && uri.getHost().equalsIgnoreCase(base.getHost())) {
                        return false;
                    }
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    return true;
                } catch (Exception ignored) {
                    return false;
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (errorView.getVisibility() != View.VISIBLE && setupView.getVisibility() != View.VISIBLE) {
                    webView.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) {
                    String msg = error != null && error.getDescription() != null
                            ? error.getDescription().toString()
                            : "Нет связи с сервером featMusic";
                    showError(msg);
                }
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                }
            }
        });
    }

    private void buildSetupView() {
        setupView = new LinearLayout(this);
        setupView.setOrientation(LinearLayout.VERTICAL);
        setupView.setGravity(Gravity.CENTER);
        setupView.setBackgroundColor(BG_COLOR);
        int pad = dp(28);
        setupView.setPadding(pad, pad, pad, pad);

        LinearLayout brandRow = new LinearLayout(this);
        brandRow.setOrientation(LinearLayout.HORIZONTAL);
        brandRow.setGravity(Gravity.CENTER_VERTICAL);

        View dot = new View(this);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(ACCENT_COLOR);
        dot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(14), dp(14));
        dotLp.rightMargin = dp(10);
        brandRow.addView(dot, dotLp);

        TextView brand = new TextView(this);
        brand.setText("featMusic");
        brand.setTextColor(INK_COLOR);
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brandRow.addView(brand);
        setupView.addView(brandRow, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView subtitle = new TextView(this);
        subtitle.setText("Укажи адрес своего сервера featMusic (локальный Wi-Fi IP ПК или хостинг HTTPS):");
        subtitle.setTextColor(MUTED_COLOR);
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(14);
        subLp.bottomMargin = dp(22);
        setupView.addView(subtitle, subLp);

        urlInput = new EditText(this);
        urlInput.setHint("http://192.168.1.100:3000");
        urlInput.setHintTextColor(Color.parseColor("#5C5952"));
        urlInput.setTextColor(INK_COLOR);
        urlInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        urlInput.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setSingleLine(true);
        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(SURFACE_COLOR);
        inputBg.setCornerRadius(dp(8));
        inputBg.setStroke(dp(1), BORDER_COLOR);
        urlInput.setBackground(inputBg);
        urlInput.setPadding(dp(14), dp(12), dp(14), dp(12));
        setupView.addView(urlInput, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        Button connectBtn = new Button(this);
        connectBtn.setText("Подключиться");
        connectBtn.setTextColor(INK_COLOR);
        connectBtn.setAllCaps(false);
        connectBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        connectBtn.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(ACCENT_COLOR);
        btnBg.setCornerRadius(dp(999));
        connectBtn.setBackground(btnBg);
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        btnLp.topMargin = dp(16);
        connectBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                String raw = urlInput.getText().toString().trim();
                if (!raw.startsWith("http://") && !raw.startsWith("https://")) {
                    raw = "http://" + raw;
                }
                raw = raw.replaceAll("/+$", "");
                if (!isValidUrl(raw)) {
                    urlInput.setError("Введите корректный URL");
                    return;
                }
                prefs.edit().putString(KEY_SERVER_URL, raw).apply();
                connectToServer(raw);
            }
        });
        setupView.addView(connectBtn, btnLp);

        TextView hint = new TextView(this);
        hint.setText("На ПК в featMusic запусти сервер (npm start или featMusic.exe) и подключи телефон к тому же Wi-Fi.");
        hint.setTextColor(MUTED_COLOR);
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hintLp.topMargin = dp(18);
        setupView.addView(hint, hintLp);
    }

    private void buildErrorView() {
        errorView = new LinearLayout(this);
        errorView.setOrientation(LinearLayout.VERTICAL);
        errorView.setGravity(Gravity.CENTER);
        errorView.setBackgroundColor(BG_COLOR);
        errorView.setVisibility(View.GONE);
        int pad = dp(28);
        errorView.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("Нет подключения к featMusic");
        title.setTextColor(INK_COLOR);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        errorView.addView(title);

        errorDetailText = new TextView(this);
        errorDetailText.setTextColor(MUTED_COLOR);
        errorDetailText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        errorDetailText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams dLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        dLp.topMargin = dp(8);
        dLp.bottomMargin = dp(20);
        errorView.addView(errorDetailText, dLp);

        Button retryBtn = new Button(this);
        retryBtn.setText("Повторить");
        retryBtn.setTextColor(INK_COLOR);
        retryBtn.setAllCaps(false);
        GradientDrawable rBg = new GradientDrawable();
        rBg.setColor(ACCENT_COLOR);
        rBg.setCornerRadius(dp(999));
        retryBtn.setBackground(rBg);
        retryBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                String saved = prefs.getString(KEY_SERVER_URL, "");
                if (isValidUrl(saved)) connectToServer(saved);
                else showSetup("");
            }
        });
        errorView.addView(retryBtn, new LinearLayout.LayoutParams(dp(200), dp(44)));

        Button changeBtn = new Button(this);
        changeBtn.setText("Сменить адрес сервера");
        changeBtn.setTextColor(INK_COLOR);
        changeBtn.setAllCaps(false);
        GradientDrawable cBg = new GradientDrawable();
        cBg.setColor(SURFACE_COLOR);
        cBg.setCornerRadius(dp(999));
        cBg.setStroke(dp(1), BORDER_COLOR);
        changeBtn.setBackground(cBg);
        LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(dp(220), dp(44));
        cLp.topMargin = dp(10);
        changeBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                showSetup(prefs.getString(KEY_SERVER_URL, ""));
            }
        });
        errorView.addView(changeBtn, cLp);
    }

    private void showSetup(String prefill) {
        webView.setVisibility(View.GONE);
        errorView.setVisibility(View.GONE);
        setupView.setVisibility(View.VISIBLE);
        if (prefill != null && !prefill.isEmpty()) {
            urlInput.setText(prefill);
        }
    }

    private void showError(String message) {
        webView.setVisibility(View.GONE);
        setupView.setVisibility(View.GONE);
        errorDetailText.setText(message);
        errorView.setVisibility(View.VISIBLE);
    }

    private void connectToServer(String url) {
        setupView.setVisibility(View.GONE);
        errorView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(url);
    }

    private boolean isValidUrl(String raw) {
        if (raw == null || raw.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(raw);
            String scheme = uri.getScheme();
            return ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))
                    && uri.getHost() != null
                    && !uri.getHost().isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Не ставим webView.onPause()/pauseTimers(), чтобы музыка продолжала играть в фоне!
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.getVisibility() == View.VISIBLE && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
