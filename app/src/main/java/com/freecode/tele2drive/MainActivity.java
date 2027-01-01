package com.freecode.tele2drive;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Single-activity shell. It copies the bundled Node.js project (Tele2Drive's Telegram engine + the
 * mobile web UI) into app storage, starts it on the nodejs-mobile runtime bound to 127.0.0.1 with a
 * random port and session token, and shows the UI in a WebView. Native extras exposed to the page:
 * saving downloads into Downloads/Tele2Drive and opening links in the browser.
 */
public class MainActivity extends Activity {
    private static final String TAG = "Tele2Drive";
    private static final String ASSET_PROJECT = "nodejs-project";
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_STORAGE_PERMISSION = 1002;
    private static final int HEALTH_TIMEOUT_MS = 90_000;

    // Process-wide Node state: nodejs-mobile can only start one Node runtime per process, so if the
    // activity is recreated while the same process (and Node) is still alive we reuse it.
    private static volatile boolean sNodeStarted = false;
    private static volatile boolean sNodeExited = false;
    private static volatile String sStartError = null;
    private static int sPort = 0;
    private static String sToken = null;
    private static final List<Long> sDownloadIds = Collections.synchronizedList(new ArrayList<>());

    private WebView webView;
    private FrameLayout rootView;
    private View overlay;
    private TextView overlayTitle;
    private TextView overlayStatus;
    private ProgressBar overlayProgress;
    private Button overlayRetry;

    // Fullscreen HTML5 video (WebChromeClient.onShowCustomView): the <video> view is moved into the
    // activity's root while fullscreen, and the WebView (and its boot overlay) is hidden meanwhile.
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private int savedWebViewVisibility = View.VISIBLE;
    private int savedOverlayVisibility = View.GONE;
    private boolean playerWantsAwake = false;

    private int port = 0;
    private String token = "";
    private String baseUrl = "";
    private String webUrl = "";
    private volatile boolean destroyed = false;
    private boolean healthLoopRunning = false;

    private ValueCallback<Uri[]> filePathCallback;
    private String[] pendingDownload;

    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(getColor(R.color.t2d_bg));
        getWindow().setNavigationBarColor(getColor(R.color.t2d_nav));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setNavigationBarContrastEnforced(false);
            getWindow().setStatusBarContrastEnforced(false);
        }

        buildUi();
        // Media notification / lock-screen buttons -> the page's audio player.
        PlaybackBus.setListener((cmd, value) -> ui.post(() -> deliverPlaybackCommand(cmd, value)));
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);
        configureWebView();

        Thread boot = new Thread(this::bootNode, "t2d-boot");
        boot.start();
    }

    // ---------------------------------------------------------------- UI

    private void buildUi() {
        float d = getResources().getDisplayMetrics().density;
        int bg = getColor(R.color.t2d_bg);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(bg);
        rootView = root;

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.setVisibility(View.INVISIBLE);
        webView.setBackgroundColor(bg);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        root.addView(webView);

        FrameLayout ov = new FrameLayout(this);
        ov.setBackgroundColor(bg);
        ov.setClickable(true);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = (int) (32 * d);
        box.setPadding(pad, pad, pad, pad);

        overlayTitle = new TextView(this);
        overlayTitle.setText("Tele2Drive");
        overlayTitle.setTextColor(Color.rgb(234, 243, 251));
        overlayTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        overlayTitle.setTypeface(Typeface.DEFAULT_BOLD);
        overlayTitle.setGravity(Gravity.CENTER);
        box.addView(overlayTitle);

        overlayStatus = new TextView(this);
        overlayStatus.setText("Starting…");
        overlayStatus.setTextColor(Color.rgb(143, 166, 188));
        overlayStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        overlayStatus.setGravity(Gravity.CENTER);
        overlayStatus.setLineSpacing(0, 1.25f);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.topMargin = (int) (10 * d);
        box.addView(overlayStatus, slp);

        overlayProgress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        overlayProgress.setIndeterminate(true);
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams((int) (180 * d), ViewGroup.LayoutParams.WRAP_CONTENT);
        plp.topMargin = (int) (26 * d);
        box.addView(overlayProgress, plp);

        overlayRetry = new Button(this);
        overlayRetry.setText("Try again");
        overlayRetry.setAllCaps(false);
        overlayRetry.setVisibility(View.GONE);
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        blp.topMargin = (int) (20 * d);
        overlayRetry.setOnClickListener(v -> {
            if (baseUrl.isEmpty()) {
                // The engine could not be launched in this process at all; a fresh process is needed.
                showOverlay("Tele2Drive needs a fresh start", "Close Tele2Drive from the recent apps screen, then open it again.", false);
                return;
            }
            if (sNodeExited) {
                showOverlay("The background service stopped", "Close Tele2Drive from the recent apps screen, then open it again.", false);
                return;
            }
            startHealthLoop();
        });
        box.addView(overlayRetry, blp);

        FrameLayout.LayoutParams center = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        ov.addView(box, center);
        root.addView(ov);
        overlay = ov;

        setContentView(root);
    }

    private void showOverlay(String title, String status, boolean retry) {
        if (destroyed) return;
        overlayTitle.setText(title);
        overlayStatus.setText(status);
        overlayProgress.setVisibility(retry ? View.GONE : View.VISIBLE);
        overlayRetry.setVisibility(retry ? View.VISIBLE : View.GONE);
        overlay.setVisibility(View.VISIBLE);
    }

    private void hideOverlay() {
        overlay.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
    }

    private void toast(String msg) {
        try { Toast.makeText(this, msg, Toast.LENGTH_SHORT).show(); } catch (Throwable ignored) {}
    }

    // ---------------------------------------------------------------- WebView

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " Tele2DriveAndroid/1.0");

        webView.addJavascriptInterface(new Bridge(), "T2D");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isLocal(uri)) return false;
                openExternalUrl(uri);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!destroyed) hideOverlay();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (destroyed || request == null || !request.isForMainFrame()) return;
                if (isLocal(request.getUrl())) {
                    showOverlay("Can't reach the local service", String.valueOf(error.getDescription()), true);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                Intent intent = null;
                try { intent = params.createIntent(); } catch (Exception ignored) {}
                if (intent == null) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.setType("*/*");
                }
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                filePathCallback = callback;
                try {
                    startActivityForResult(Intent.createChooser(intent, "Choose files"), REQ_FILE_CHOOSER);
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    callback.onReceiveValue(null);
                    toast("No file picker is available on this device.");
                }
                return true;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (destroyed) {
                    try { callback.onCustomViewHidden(); } catch (Throwable ignored) {}
                    return;
                }
                showFullscreen(view, callback);
            }

            @Override
            public void onHideCustomView() {
                hideFullscreen();
            }
        });

        // Fallback for plain links with a download attribute (the UI normally calls T2D.startDownload).
        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return;
            String name = URLUtil.guessFileName(url, contentDisposition, mimetype);
            startDownload(url, name, "");
        });
    }

    private boolean isLocal(Uri uri) {
        return uri != null && port > 0 && "http".equals(uri.getScheme())
                && "127.0.0.1".equals(uri.getHost()) && uri.getPort() == port;
    }

    private void openExternalUrl(Uri uri) {
        if (uri == null) return;
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!(scheme.equals("http") || scheme.equals("https") || scheme.equals("mailto") || scheme.equals("tg"))) {
            toast("This link can't be opened.");
            return;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            toast("No browser is available to open this link.");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            ValueCallback<Uri[]> cb = filePathCallback;
            filePathCallback = null;
            if (cb == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    List<Uri> uris = new ArrayList<>();
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        Uri u = clip.getItemAt(i).getUri();
                        if (u != null) uris.add(u);
                    }
                    if (!uris.isEmpty()) results = uris.toArray(new Uri[0]);
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            cb.onReceiveValue(results);
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** Exposed to the local page as window.T2D. Keep it to these methods. */
    public final class Bridge {
        @JavascriptInterface
        public void startDownload(String url, String name, String kind) {
            ui.post(() -> MainActivity.this.startDownload(url, name, kind));
        }

        @JavascriptInterface
        public void openExternal(String url) {
            ui.post(() -> openExternalUrl(Uri.parse(url == null ? "" : url)));
        }

        /** Keeps the screen on while the in-app media player is open. */
        @JavascriptInterface
        public void setKeepAwake(final boolean on) {
            ui.post(() -> {
                playerWantsAwake = on;
                updateKeepScreenOn();
            });
        }

        /**
         * The page's audio player reports what it is doing (JSON: state, title, artist, positionMs,
         * durationMs, hasNext, hasPrev, cover). Starting it brings up the playback notification and
         * keeps the app alive in the background; later calls only update the notification.
         */
        @JavascriptInterface
        public void setPlayback(final String json) {
            PlaybackService.update(getApplicationContext(), json);
        }

        /** The in-app audio player closed: remove the notification and stop playback in the background. */
        @JavascriptInterface
        public void stopPlayback() {
            PlaybackService.stop(getApplicationContext());
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }
    }

    /** Base URL of the local engine (used outside the activity, e.g. for the notification's cover). */
    static String localBaseUrl() {
        int p = sPort;
        return p > 0 ? "http://127.0.0.1:" + p : "";
    }

    /** Runs a command from the media notification / lock-screen controls in the page's player. */
    private void deliverPlaybackCommand(String cmd, long value) {
        WebView w = webView;
        if (destroyed || w == null || cmd == null) return;
        String js = "window.T2DPlayer && window.T2DPlayer(" + org.json.JSONObject.quote(cmd) + "," + value + ")";
        try {
            w.evaluateJavascript(js, null);
        } catch (Throwable ignored) {}
    }

    // ---------------------------------------------------------------- Fullscreen video / keep awake

    private void updateKeepScreenOn() {
        if (playerWantsAwake || customView != null) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    private void showFullscreen(View view, WebChromeClient.CustomViewCallback callback) {
        if (customView != null) {
            // Already showing a custom view: refuse the previous one, like the Android docs recommend.
            if (customViewCallback != null) {
                try { customViewCallback.onCustomViewHidden(); } catch (Throwable ignored) {}
            }
            removeCustomView();
        }
        if (rootView == null || webView == null) {
            try { callback.onCustomViewHidden(); } catch (Throwable ignored) {}
            return;
        }
        customView = view;
        customViewCallback = callback;
        savedWebViewVisibility = webView.getVisibility();
        savedOverlayVisibility = overlay != null ? overlay.getVisibility() : View.GONE;
        view.setBackgroundColor(Color.BLACK);
        rootView.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (overlay != null) overlay.setVisibility(View.GONE);
        webView.setVisibility(View.INVISIBLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        updateKeepScreenOn();
        applyImmersive(true);
    }

    /** Leaves fullscreen video (back button, the video's exit-fullscreen control, or the page leaving fullscreen). */
    private void hideFullscreen() {
        if (customView == null) return;
        WebChromeClient.CustomViewCallback cb = customViewCallback;
        removeCustomView();
        if (cb != null) {
            try { cb.onCustomViewHidden(); } catch (Throwable ignored) {}
        }
    }

    private void removeCustomView() {
        View v = customView;
        customView = null;
        customViewCallback = null;
        if (rootView != null && v != null) {
            try { rootView.removeView(v); } catch (Throwable ignored) {}
        }
        if (webView != null) {
            try { webView.setVisibility(savedWebViewVisibility); } catch (Throwable ignored) {}
        }
        if (overlay != null) {
            try { overlay.setVisibility(savedOverlayVisibility); } catch (Throwable ignored) {}
        }
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        updateKeepScreenOn();
        applyImmersive(false);
    }

    @SuppressWarnings("deprecation")
    private void applyImmersive(boolean on) {
        View decor = getWindow().getDecorView();
        if (on) {
            decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        } else {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    // ---------------------------------------------------------------- Downloads

    private void startDownload(String rawUrl, String name, String kind) {
        if (rawUrl == null || rawUrl.isEmpty()) return;
        Uri uri = Uri.parse(rawUrl);
        if (!uri.isAbsolute()) uri = Uri.parse(baseUrl + rawUrl);
        // Only ever hand our own local backend to the DownloadManager.
        if (!isLocal(uri)) {
            toast("Blocked a download from an unexpected source.");
            return;
        }
        String safe = sanitizeFileName(name);
        if (safe.isEmpty()) safe = "download";
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            pendingDownload = new String[]{ uri.toString(), safe, kind == null ? "" : kind };
            requestPermissions(new String[]{ android.Manifest.permission.WRITE_EXTERNAL_STORAGE }, REQ_STORAGE_PERMISSION);
            return;
        }
        enqueueDownload(uri.toString(), safe, kind == null ? "" : kind);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_STORAGE_PERMISSION) {
            String[] pending = pendingDownload;
            pendingDownload = null;
            if (pending != null) {
                if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    enqueueDownload(pending[0], pending[1], pending[2]);
                } else {
                    toast("Storage permission is needed to save files into Downloads.");
                }
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    private void enqueueDownload(String url, String name, String kind) {
        try {
            String finalName = uniqueDownloadName(name);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                toast("Downloads are not available on this device.");
                return;
            }
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.addRequestHeader("x-t2d-token", token);
            String mime = mimeFor(finalName, kind);
            if (mime != null) req.setMimeType(mime);
            req.setTitle(finalName);
            req.setDescription("Tele2Drive");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "Tele2Drive/" + finalName);
            req.setAllowedOverMetered(true);
            req.setAllowedOverRoaming(true);
            long id = dm.enqueue(req);
            sDownloadIds.add(id);
        } catch (Exception e) {
            Log.e(TAG, "download failed", e);
            toast("Could not start the download: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    private static String sanitizeFileName(String name) {
        if (name == null) return "";
        String n = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").replaceAll("\\s+", " ").trim();
        while (n.endsWith(".") || n.endsWith(" ")) n = n.substring(0, n.length() - 1);
        if (n.equals(".") || n.equals("..")) return "";
        if (n.length() > 150) {
            int dot = n.lastIndexOf('.');
            String ext = (dot > 0 && n.length() - dot <= 12) ? n.substring(dot) : "";
            n = n.substring(0, 150 - ext.length()) + ext;
        }
        return n;
    }

    private static String[] splitExt(String name) {
        int dot = name.lastIndexOf('.');
        if (dot > 0 && dot < name.length() - 1) return new String[]{ name.substring(0, dot), name.substring(dot) };
        return new String[]{ name, "" };
    }

    private String uniqueDownloadName(String name) {
        String[] p = splitExt(name);
        String candidate = name;
        for (int i = 1; i < 500 && downloadNameExists(candidate); i++) candidate = p[0] + " (" + i + ")" + p[1];
        return candidate;
    }

    private boolean downloadNameExists(String name) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try (Cursor c = getContentResolver().query(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[]{ MediaStore.Downloads._ID },
                    MediaStore.Downloads.RELATIVE_PATH + "=? AND " + MediaStore.Downloads.DISPLAY_NAME + "=?",
                    new String[]{ Environment.DIRECTORY_DOWNLOADS + "/Tele2Drive/", name },
                    null)) {
                return c != null && c.getCount() > 0;
            } catch (Exception e) {
                return false;
            }
        }
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Tele2Drive");
        return new File(dir, name).exists();
    }

    private static String mimeFor(String name, String kind) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(Uri.encode(name));
        if (ext != null && !ext.isEmpty()) {
            String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase(Locale.ROOT));
            if (m != null) return m;
        }
        return "application/octet-stream";
    }

    private boolean hasActiveDownloads() {
        if (sDownloadIds.isEmpty()) return false;
        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) return false;
        boolean active = false;
        synchronized (sDownloadIds) {
            for (int i = sDownloadIds.size() - 1; i >= 0; i--) {
                long id = sDownloadIds.get(i);
                try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                    if (c == null || !c.moveToFirst()) { sDownloadIds.remove(i); continue; }
                    int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    if (status == DownloadManager.STATUS_PENDING || status == DownloadManager.STATUS_RUNNING) active = true;
                    else sDownloadIds.remove(i);
                } catch (Exception e) {
                    sDownloadIds.remove(i);
                }
            }
        }
        return active;
    }

    // ---------------------------------------------------------------- Node bootstrap

    /** Implemented in src/main/cpp/native-lib.cpp (node::Start). Blocks until the Node runtime exits. */
    private native Integer startNodeWithArguments(String[] arguments);

    private void bootNode() {
        try {
            File nodeDir = new File(getFilesDir(), ASSET_PROJECT);
            File dataDir = new File(getFilesDir(), "tele2drive-data");
            if (!dataDir.exists() && !dataDir.mkdirs()) Log.w(TAG, "could not create data dir");
            // Refresh the bundled JS project when the APK was updated or is missing; user data
            // lives in a separate directory and is never touched here.
            syncProjectAssets(nodeDir);

            if (sNodeStarted && sPort > 0 && sToken != null) {
                // Node is already running in this process (activity was recreated).
                port = sPort;
                token = sToken;
                baseUrl = "http://127.0.0.1:" + port;
                webUrl = baseUrl + "/?t=" + token;
                if (sNodeExited) {
                    String err = sStartError != null ? sStartError : "The background service stopped. Close Tele2Drive from the recent apps screen, then open it again.";
                    ui.post(() -> showOverlay("The background service stopped", err, false));
                    return;
                }
                startHealthLoop();
                return;
            }

            port = findFreePort();
            token = randomToken();
            sPort = port;
            sToken = token;
            sStartError = null;
            baseUrl = "http://127.0.0.1:" + port;
            webUrl = baseUrl + "/?t=" + token;

            sNodeStarted = true; // one Node runtime per process: set before launching, never reset
            if (!launchNode(nodeDir, dataDir)) {
                sNodeExited = true;
                final String err = sStartError != null ? sStartError : "The bundled engine could not be started.";
                ui.post(() -> showOverlay("Tele2Drive can't start", err, false));
                return;
            }
            startHealthLoop();
        } catch (Throwable e) {
            Log.e(TAG, "boot failed", e);
            sNodeExited = true;
            sStartError = "Startup failed: " + e;
            ui.post(() -> showOverlay("Tele2Drive can't start", "Startup failed: " + e.getMessage() + ". Close the app from recent apps and open it again.", false));
        }
    }

    private boolean launchNode(File nodeDir, File dataDir) {
        try {
            System.loadLibrary("native-lib");
        } catch (UnsatisfiedLinkError e) {
            Log.e(TAG, "native library failed to load", e);
            sStartError = "The bundled engine is not available for this device's CPU architecture (" + Build.SUPPORTED_ABIS[0] + ").";
            return false;
        }
        final String[] args = new String[]{
                "node",
                new File(nodeDir, "main.js").getAbsolutePath(),
                "--data", dataDir.getAbsolutePath(),
                "--port", String.valueOf(port),
                "--token", token
        };
        Thread nodeThread = new Thread(() -> {
            try {
                Integer code = startNodeWithArguments(args);
                Log.i(TAG, "node exited with code " + code);
            } catch (Throwable e) {
                Log.e(TAG, "node crashed", e);
                sStartError = "The background service crashed: " + e.getMessage();
            } finally {
                sNodeExited = true;
            }
        }, "t2d-node");
        nodeThread.setDaemon(false);
        nodeThread.start();
        return true;
    }

    /**
     * Called from the page once the local server answers /api/health. Polls on a background thread
     * and then points the WebView at the UI (the token is passed in the URL fragment query).
     */
    private void startHealthLoop() {
        if (healthLoopRunning || destroyed) return;
        healthLoopRunning = true;
        ui.post(() -> showOverlay("Starting Tele2Drive", "Preparing the Telegram engine…", false));
        Thread t = new Thread(() -> {
            try {
                long deadline = System.currentTimeMillis() + HEALTH_TIMEOUT_MS;
                boolean ready = false;
                while (!destroyed && System.currentTimeMillis() < deadline) {
                    if (sNodeExited) break;
                    if (healthOk()) { ready = true; break; }
                    try { Thread.sleep(200); } catch (InterruptedException e) { return; }
                }
                if (destroyed) return;
                if (ready) {
                    ui.post(() -> {
                        healthLoopRunning = false;
                        if (destroyed) return;
                        showOverlay("Starting Tele2Drive", "Opening your drive…", false);
                        webView.loadUrl(webUrl);
                    });
                } else {
                    ui.post(() -> {
                        healthLoopRunning = false;
                        if (destroyed) return;
                        if (sNodeExited) {
                            String err = sStartError != null ? sStartError : "The background service stopped.";
                            showOverlay("The background service stopped", err + " Close Tele2Drive from the recent apps screen, then open it again.", false);
                        } else {
                            showOverlay("Still starting…", "The local service is taking longer than usual. Tele2Drive needs an internet connection to reach Telegram.", true);
                        }
                    });
                }
            } catch (Throwable e) {
                healthLoopRunning = false;
                Log.e(TAG, "health loop failed", e);
            }
        }, "t2d-health");
        t.setDaemon(true);
        t.start();
    }

    private boolean healthOk() {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(baseUrl + "/api/health").openConnection();
            c.setConnectTimeout(1000);
            c.setReadTimeout(1500);
            c.setUseCaches(false);
            c.setRequestProperty("Connection", "close");
            int code = c.getResponseCode();
            if (code != 200) return false;
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[256];
                int n = in.read(buf);
                return n > 0 && new String(buf, 0, n, StandardCharsets.UTF_8).contains("tele2drive-mobile");
            }
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private boolean nodeDeclaredStarted() {
        return sNodeStarted;
    }

    private static int findFreePort() {
        try (ServerSocket socket = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))) {
            socket.setReuseAddress(true);
            return socket.getLocalPort();
        } catch (IOException e) {
            return 47821 + (int) (Math.random() * 900);
        }
    }

    private static String randomToken() {
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder(48);
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x & 0xff));
        return sb.toString();
    }

    /**
     * Copies assets/nodejs-project into filesDir/nodejs-project. Keeps a stamp file with the APK
     * install/update time; when the APK changes, the old copy is replaced. User data
     * (filesDir/tele2drive-data) is never touched.
     */
    private void syncProjectAssets(File nodeDir) throws IOException {
        String stamp = apkStamp();
        File stampFile = new File(nodeDir, ".t2d-assets");
        if (stampFile.isFile() && stamp.equals(readSmallFile(stampFile))) {
            if (new File(nodeDir, "main.js").isFile()) return;
        }
        Log.i(TAG, "installing bundled project into " + nodeDir);
        if (nodeDir.exists()) deleteRecursively(nodeDir);
        if (!nodeDir.mkdirs()) throw new IOException("Cannot create " + nodeDir);
        copyAssetDir(ASSET_PROJECT, nodeDir);
        try (FileOutputStream fos = new FileOutputStream(stampFile)) {
            fos.write(stamp.getBytes(StandardCharsets.UTF_8));
        }
        Log.i(TAG, "bundled project installed");
    }

    private String apkStamp() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            long update = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pi.lastUpdateTime : pi.firstInstallTime;
            // versionCode (int) works on every API level; getLongVersionCode() only exists from API 28.
            @SuppressWarnings("deprecation")
            long code = pi.versionCode;
            return pi.versionName + ":" + code + ":" + update;
        } catch (Exception e) {
            return "unknown";
        }
    }

    private static String readSmallFile(File f) {
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[256];
            int n = in.read(buf);
            return n > 0 ? new String(buf, 0, n, StandardCharsets.UTF_8) : "";
        } catch (IOException e) {
            return "";
        }
    }

    private void copyAssetDir(String assetPath, File dest) throws IOException {
        String[] children = getAssets().list(assetPath);
        if (children == null) return;
        if (children.length == 0) {
            // A file (assets.list returns an empty array for files).
            copyAssetFile(assetPath, dest);
            return;
        }
        if (!dest.exists() && !dest.mkdirs()) throw new IOException("Cannot create " + dest);
        for (String child : children) copyAssetDir(assetPath + "/" + child, new File(dest, child));
    }

    private void copyAssetFile(String assetPath, File dest) throws IOException {
        File parent = dest.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("Cannot create " + parent);
        try (InputStream in = getAssets().open(assetPath); OutputStream out = new FileOutputStream(dest)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }

    private static void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursively(k);
        }
        // best effort; a leftover file is replaced/overwritten on the next copy
        if (!f.delete()) Log.w(TAG, "could not delete " + f);
    }

    // ---------------------------------------------------------------- Lifecycle

    @Override
    protected void onPause() {
        // While the music player is active the WebView keeps running (not paused) so the song keeps
        // playing in the background, the next track starts when one ends, and the notification's
        // buttons reach the page. PlaybackService keeps the process alive as a foreground service.
        if (webView != null && !PlaybackService.isActive()) {
            try { webView.onPause(); } catch (Throwable ignored) {}
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) { try { webView.onResume(); } catch (Throwable ignored) {} }
    }

    @Override
    public void onBackPressed() {
        // Fullscreen video: back leaves fullscreen first, not the page.
        if (customView != null) {
            hideFullscreen();
            return;
        }
        if (overlay.getVisibility() == View.VISIBLE) {
            // While booting or showing a boot error, back leaves the app.
            finish();
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        PlaybackBus.setListener(null);
        // The audio lives in this activity's WebView: once it is going away, so is playback.
        PlaybackService.stop(getApplicationContext());
        if (customView != null) {
            View v = customView;
            customView = null;
            customViewCallback = null;
            try { if (rootView != null) rootView.removeView(v); } catch (Throwable ignored) {}
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        playerWantsAwake = false;
        if (filePathCallback != null) {
            try { filePathCallback.onReceiveValue(null); } catch (Throwable ignored) {}
            filePathCallback = null;
        }
        boolean finishing = isFinishing();
        // If a download is still running, keep this process alive for a moment: DownloadManager
        // reads the file from our local server. Otherwise end the process because nodejs-mobile
        // cannot start a second Node runtime in the same process.
        boolean keepForDownload = finishing && hasActiveDownloads();
        if (webView != null) {
            try {
                webView.stopLoading();
                webView.setWebChromeClient(null);
                webView.setWebViewClient(new WebViewClient());
                if (!keepForDownload) {
                    webView.loadUrl("about:blank");
                    webView.destroy();
                }
            } catch (Throwable ignored) {}
            webView = null;
        }
        super.onDestroy();
        if (finishing && !keepForDownload && (sNodeStarted || nodeDeclaredStarted())) {
            Log.i(TAG, "leaving app: ending process (Node cannot be restarted in-process)");
            android.os.Process.killProcess(android.os.Process.myPid());
        }
    }
}
