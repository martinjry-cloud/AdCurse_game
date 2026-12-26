package id.kicaulab.quiz.test;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class GameActivity extends Activity {
    private static final String ORIGIN = "http://127.0.0.1:3220";
    private WebView web;
    private VoiceLink voice;
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) pauseGame();
        }
    };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(0xff123d3b);
        if (Build.VERSION.SDK_INT >= 30) {
            frame.setOnApplyWindowInsetsListener((parent, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                parent.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web = new WebView(this);
        frame.addView(web);
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setGeolocationEnabled(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        // The game's own opt-in controls start speech. Later turns need no extra tap.
        settings.setMediaPlaybackRequiresUserGesture(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new LocalClient());
        voice = new VoiceLink(this);
        web.addJavascriptInterface(voice, "Suara");

        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisy, filter);

        // The host and path are fixed. Launcher extras and deep links are never loaded.
        web.loadUrl(ORIGIN + "/");
    }

    private static boolean local(Uri uri) {
        return "http".equals(uri.getScheme()) &&
                "127.0.0.1:3220".equals(uri.getEncodedAuthority());
    }

    private final class LocalClient extends WebViewClient {
        private final String policy = "default-src 'none'; base-uri 'none'; object-src 'none'; " +
                "frame-ancestors 'none'; frame-src 'none'; form-action 'none'; " +
                "script-src " + ORIGIN + "/app.js " + ORIGIN + "/ads.js " +
                ORIGIN + "/voice.js " + ORIGIN + "/art.js; " +
                "style-src 'self'; font-src 'self'; img-src 'self' data:; " +
                "media-src 'self' blob:; connect-src 'self'";

        @Override public boolean shouldOverrideUrlLoading(WebView page, WebResourceRequest r) {
            return !r.isForMainFrame() || !local(r.getUrl()) ||
                    !"/".equals(r.getUrl().getEncodedPath());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView page, WebResourceRequest r) {
            if (!local(r.getUrl())) return blocked();
            String path = r.getUrl().getEncodedPath();
            if (r.isForMainFrame() && !"/".equals(path)) return blocked();

            // All executable content is packaged and signed with the APK. The server
            // only supplies data and audio, and never an arbitrary document or frame.
            String file;
            String mime;
            switch (path) {
                case "/": file = "index.html"; mime = "text/html"; break;
                case "/style.css": file = "style.css"; mime = "text/css"; break;
                case "/baloo.woff2": file = "baloo.woff2"; mime = "font/woff2"; break;
                case "/app.js": case "/art.js": case "/voice.js": case "/ads.js":
                    file = path.substring(1);
                    mime = "text/javascript";
                    break;
                default:
                    if (path.equals("/healthz") || path.startsWith("/v1/") ||
                            path.startsWith("/speech/")) return null;
                    return blocked();
            }
            if (!"GET".equals(r.getMethod())) return blocked();
            try {
                String encoding = mime.startsWith("text/") ? "utf-8" : null;
                return new WebResourceResponse(mime, encoding, 200, "OK",
                        Collections.singletonMap("Content-Security-Policy", policy),
                        getAssets().open(file));
            } catch (IOException unavailable) {
                return blocked();
            }
        }

        private WebResourceResponse blocked() {
            return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    void send(String expression) {
        if (web != null && web.getUrl() != null && local(Uri.parse(web.getUrl()))) {
            web.evaluateJavascript(expression, null);
        }
    }

    void pauseGame() {
        voice.stopAll();
        send("window.pauseSuara && window.pauseSuara()");
    }

    @Override public boolean onKeyDown(int keyCode, KeyEvent event) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_MEDIA_STOP:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                pauseGame();
                return true;
            default:
                return super.onKeyDown(keyCode, event);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        web.setVisibility(View.VISIBLE);
        web.onResume();
        voice.resume();
    }

    @Override protected void onPause() {
        // A system microphone prompt can pause this Activity. Do not start
        // recognition until its result arrives AND this Activity is resumed.
        voice.suspend();
        if (!voice.prompting()) {
            pauseGame();
            web.setVisibility(View.INVISIBLE);
            web.onPause();
        }
        super.onPause();
    }

    @Override protected void onStop() {
        pauseGame();
        web.onPause();
        super.onStop();
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        voice.permissionResult(request, grants);
    }

    @Override protected void onDestroy() {
        unregisterReceiver(noisy);
        voice.close();
        web.removeJavascriptInterface("Suara");
        ((FrameLayout)web.getParent()).removeView(web);
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
