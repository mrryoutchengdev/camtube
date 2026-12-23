package com.camtube.webapp;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_SHARED_FIELD_LEN = 2048;

    private PowerManager.WakeLock backgroundAudioWakeLock;

    private boolean orientationBridgeAttached = false;
    private boolean shareBridgeAttached = false;
    private boolean deepLinkBridgeAttached = false;
    private boolean systemBarsBridgeAttached = false;
    private volatile String pendingShareJson = null;
    private volatile String pendingDeepLinkUrl = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(CamTubeMediaSessionPlugin.class);
        super.onCreate(savedInstanceState);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        setupUnifiedSystemBarInsets();
        configureWebViewForBackgroundPlayback();
        handleIncomingShareIntent(getIntent(), false);
        handleIncomingDeepLinkIntent(getIntent(), false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingShareIntent(intent, true);
        handleIncomingDeepLinkIntent(intent, true);
    }

    @Override
    public void onStart() {
        super.onStart();
        configureWebViewForBackgroundPlayback();
    }

    @Override
    public void onResume() {
        super.onResume();
        releaseBackgroundWakeLock();
        configureWebViewForBackgroundPlayback();
        WebView webView = getActiveWebView();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
            if (pendingShareJson != null) {
                dispatchPendingShareToWebView(webView);
            }
            if (pendingDeepLinkUrl != null) {
                dispatchPendingDeepLinkToWebView(webView);
            }
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // Keep WebView media playback & JS timers active while audio is playing in background
        if (!isFinishing() && MediaPlaybackService.isBackgroundKeepAliveActive()) {
            acquireBackgroundWakeLock();
            WebView webView = getActiveWebView();
            if (webView != null) {
                webView.onResume();
                webView.resumeTimers();
            }
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        // Ensure audio continues uninterrupted even after the activity enters stopped state
        if (!isFinishing() && MediaPlaybackService.isBackgroundKeepAliveActive()) {
            acquireBackgroundWakeLock();
            WebView webView = getActiveWebView();
            if (webView != null) {
                webView.onResume();
                webView.resumeTimers();
            }
        }
    }

    @Override
    public void onDestroy() {
        releaseBackgroundWakeLock();
        if (isFinishing()) {
            try {
                Intent stopIntent = new Intent(this, MediaPlaybackService.class);
                stopIntent.setAction(MediaPlaybackService.ACTION_STOP_SESSION);
                startService(stopIntent);
            } catch (Exception ignored) {
                // Service may already be stopped
            }
        }
        super.onDestroy();
    }

    private WebView getActiveWebView() {
        if (this.bridge != null) {
            return this.bridge.getWebView();
        }
        return null;
    }

    private void configureWebViewForBackgroundPlayback() {
        WebView webView = getActiveWebView();
        if (webView == null) return;
        WebSettings settings = webView.getSettings();
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (!orientationBridgeAttached) {
            webView.addJavascriptInterface(new OrientationBridge(), "CamTubeOrientation");
            orientationBridgeAttached = true;
        }
        if (!shareBridgeAttached) {
            webView.addJavascriptInterface(new ShareTargetBridge(), "CamTubeShare");
            shareBridgeAttached = true;
        }
        if (!deepLinkBridgeAttached) {
            webView.addJavascriptInterface(new DeepLinkBridge(), "CamTubeDeepLink");
            deepLinkBridgeAttached = true;
        }
        if (!systemBarsBridgeAttached) {
            webView.addJavascriptInterface(new SystemBarsBridge(), "CamTubeSystemBars");
            systemBarsBridgeAttached = true;
        }
    }

    private void setupUnifiedSystemBarInsets() {
        Window window = getWindow();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams params = window.getAttributes();
            params.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(params);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        boolean systemDark =
            (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES;
        int initialBgColor = systemDark ? 0xFF0F0F0F : 0xFFFFFFFF;

        View contentView = findViewById(android.R.id.content);

        if (Build.VERSION.SDK_INT < 35) {
            // Android 8–14: let the OS position the WebView cleanly between the status bar and navigation bar
            WindowCompat.setDecorFitsSystemWindows(window, true);
            if (contentView != null) {
                contentView.setPadding(0, 0, 0, 0);
            }
        } else {
            // Android 15–17: edge-to-edge is enforced by the OS, so pad the content container exactly once
            WindowCompat.setDecorFitsSystemWindows(window, false);
            if (contentView != null) {
                ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                    Insets systemBars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    boolean keyboardVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
                    int bottomPadding = keyboardVisible
                        ? Math.max(systemBars.bottom, ime.bottom)
                        : systemBars.bottom;

                    v.setPadding(systemBars.left, systemBars.top, systemBars.right, bottomPadding);

                    return new WindowInsetsCompat.Builder(windowInsets)
                        .setInsets(
                            WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                            Insets.of(0, 0, 0, 0)
                        )
                        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                        .setVisible(WindowInsetsCompat.Type.ime(), false)
                        .build();
                });
                ViewCompat.requestApplyInsets(contentView);
            }
        }

        WebView webView = getActiveWebView();
        if (webView != null) {
            // Ensure WebView never receives system bar/cutout insets (prevents double padding in OEM WebViews)
            ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) ->
                new WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                        Insets.of(0, 0, 0, 0)
                    )
                    .build()
            );
            ViewCompat.requestApplyInsets(webView);
        }

        applySystemBarTheme(initialBgColor, systemDark);
    }

    @SuppressWarnings("deprecation")
    private void applyLegacySystemBarColors(Window window, int bgColor) {
        if (Build.VERSION.SDK_INT < 35) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(bgColor);
            window.setNavigationBarColor(bgColor);
        }
    }

    private void applySystemBarTheme(int bgColor, boolean isDarkSurface) {
        Window window = getWindow();
        View decorView = window.getDecorView();
        decorView.setBackgroundColor(bgColor);
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(bgColor);
        }
        applyLegacySystemBarColors(window, bgColor);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        controller.setAppearanceLightStatusBars(!isDarkSurface);
        controller.setAppearanceLightNavigationBars(!isDarkSurface);
    }

    private final class SystemBarsBridge {
        @JavascriptInterface
        public void setTheme(String bgHex, boolean isDarkSurface) {
            if (bgHex == null || !bgHex.matches("^#[0-9a-fA-F]{6}$")) {
                return;
            }
            final int parsedColor = Color.parseColor(bgHex);
            runOnUiThread(() -> applySystemBarTheme(parsedColor, isDarkSurface));
        }
    }

    private static String boundShareField(String value) {
        if (value == null) return "";
        String trimmed = value.trim();
        if (trimmed.length() > MAX_SHARED_FIELD_LEN) {
            return trimmed.substring(0, MAX_SHARED_FIELD_LEN);
        }
        return trimmed;
    }

    private static String escapeJsonForJsEval(String json) {
        return json
            .replace("<", "\\u003c")
            .replace(">", "\\u003e")
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029");
    }

    private void handleIncomingShareIntent(Intent intent, boolean dispatchImmediately) {
        if (intent == null) return;
        String action = intent.getAction();
        String type = intent.getType();
        if (!Intent.ACTION_SEND.equals(action) || type == null || !type.startsWith("text/")) {
            return;
        }

        String sharedText = boundShareField(intent.getStringExtra(Intent.EXTRA_TEXT));
        String sharedSubject = boundShareField(intent.getStringExtra(Intent.EXTRA_SUBJECT));
        if (sharedText.isEmpty() && sharedSubject.isEmpty()) {
            return;
        }

        try {
            JSONObject payload = new JSONObject();
            payload.put("title", sharedSubject);
            payload.put("text", sharedText);
            payload.put("url", "");
            payload.put("source", "android");
            pendingShareJson = payload.toString();
        } catch (JSONException ignored) {
            return;
        }

        // Clear processed action so configuration changes do not replay the same share intent
        intent.setAction(Intent.ACTION_MAIN);
        intent.removeExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(Intent.EXTRA_SUBJECT);

        if (dispatchImmediately) {
            WebView webView = getActiveWebView();
            if (webView != null) {
                dispatchPendingShareToWebView(webView);
            }
        }
    }

    private void dispatchPendingShareToWebView(WebView webView) {
        final String json = pendingShareJson;
        if (json == null || json.isEmpty()) return;
        final String safeLiteral = escapeJsonForJsEval(json);
        runOnUiThread(() -> {
            String script =
                "(function(p){if(typeof window.__camtubeOnNativeShare==='function'){" +
                "window.__camtubeOnNativeShare(p);return true;}return false;})(" +
                safeLiteral +
                ");";
            webView.evaluateJavascript(script, result -> {
                if ("true".equals(result)) {
                    pendingShareJson = null;
                }
            });
        });
    }

    private static boolean isSupportedAppLinkUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if (scheme == null) return false;
        String lowerScheme = scheme.toLowerCase();
        if ("com.camtube.webapp".equals(lowerScheme)) {
            return true;
        }
        if (!"https".equals(lowerScheme) && !"http".equals(lowerScheme)) {
            return false;
        }
        String host = uri.getHost();
        if (host == null) return false;
        String lowerHost = host.toLowerCase();
        return "camtube.vercel.app".equals(lowerHost)
            || "www.camtube.vercel.app".equals(lowerHost)
            || "camtubeapp.vercel.app".equals(lowerHost)
            || "www.camtubeapp.vercel.app".equals(lowerHost);
    }

    private void handleIncomingDeepLinkIntent(Intent intent, boolean dispatchImmediately) {
        if (intent == null) return;
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (!isSupportedAppLinkUri(data)) {
            return;
        }

        String rawUrl = boundShareField(data.toString());
        if (rawUrl.isEmpty()) {
            return;
        }

        pendingDeepLinkUrl = rawUrl;
        // Clear processed data so configuration changes do not replay the same deep link
        intent.setData(null);

        if (dispatchImmediately) {
            WebView webView = getActiveWebView();
            if (webView != null) {
                dispatchPendingDeepLinkToWebView(webView);
            }
        }
    }

    private void dispatchPendingDeepLinkToWebView(WebView webView) {
        final String url = pendingDeepLinkUrl;
        if (url == null || url.isEmpty()) return;
        final String payloadJson;
        try {
            JSONObject obj = new JSONObject();
            obj.put("url", url);
            payloadJson = obj.toString();
        } catch (JSONException ignored) {
            return;
        }
        final String safeLiteral = escapeJsonForJsEval(payloadJson);
        runOnUiThread(() -> {
            String script =
                "(function(p){if(typeof window.__camtubeOnDeepLink==='function'){" +
                "window.__camtubeOnDeepLink(p.url);return true;}return false;})(" +
                safeLiteral +
                ");";
            webView.evaluateJavascript(script, result -> {
                if ("true".equals(result)) {
                    pendingDeepLinkUrl = null;
                }
            });
        });
    }

    private final class DeepLinkBridge {
        @JavascriptInterface
        public String consumePendingDeepLink() {
            String url = pendingDeepLinkUrl;
            pendingDeepLinkUrl = null;
            return url != null ? url : "";
        }
    }

    private final class ShareTargetBridge {
        @JavascriptInterface
        public String consumePendingShare() {
            String json = pendingShareJson;
            pendingShareJson = null;
            return json != null ? json : "";
        }
    }

    private final class OrientationBridge {
        @JavascriptInterface
        public void lockPortrait() {
            runOnUiThread(() -> setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
        }

        @JavascriptInterface
        public void lockLandscape() {
            runOnUiThread(() -> setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE));
        }

        @JavascriptInterface
        public void allowLandscape() {
            runOnUiThread(() -> setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR));
        }
    }

    private void acquireBackgroundWakeLock() {
        try {
            if (backgroundAudioWakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    backgroundAudioWakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "CamTubeApp::BackgroundAudioWakeLock"
                    );
                    backgroundAudioWakeLock.setReferenceCounted(false);
                }
            }
            if (backgroundAudioWakeLock != null && !backgroundAudioWakeLock.isHeld()) {
                // Indefinite partial wake lock for 24/7 background playback (released on resume/destroy)
                backgroundAudioWakeLock.acquire();
            }
        } catch (Exception ignored) {
            // Safely ignore restricted power management environments
        }
    }

    private void releaseBackgroundWakeLock() {
        try {
            if (backgroundAudioWakeLock != null && backgroundAudioWakeLock.isHeld()) {
                backgroundAudioWakeLock.release();
            }
        } catch (Exception ignored) {
            // Safely ignore already-released wake lock
        }
    }
}
