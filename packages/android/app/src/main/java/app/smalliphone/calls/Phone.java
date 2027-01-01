package app.smalliphone.calls;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import android.provider.Settings;
import android.webkit.*;
import androidx.webkit.*;
import java.io.*;
import java.util.*;
import org.json.*;

public final class Phone extends Application {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    final Handler main = new Handler(Looper.getMainLooper());
    MutableContextWrapper context;
    Home home;
    LockCall screen;
    WebView web;
    boolean ready, visible, active, bound, mic, enabled;
    String id = "", pending = "", fault = "", phase = "", ended = "", service = "";
    boolean background = true;
    final Runnable connectTimeout = () -> {
        if (!bound)
            finishCall();
    };
    long expires;
    Voice voice;
    SharedPreferences prefs;
    public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences("calls", MODE_PRIVATE);
        enabled = prefs.getBoolean("enabled", false);
        voice = new Voice(this);
        Invite.channels(this);
    }
    boolean canSpeak() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }
    WebView page() {
        if (web != null)
            return web;
        context = new MutableContextWrapper(this);
        web = new WebView(context);
        WebSettings config = web.getSettings();
        config.setJavaScriptEnabled(true);
        config.setDomStorageEnabled(true);
        config.setAllowFileAccess(false);
        config.setAllowContentAccess(false);
        config.setMediaPlaybackRequiresUserGesture(false);
        WebViewAssetLoader loader =
            new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                var url = request.getUrl();
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(url.getScheme())
                    && "github.com".equals(url.getAuthority())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (ActivityNotFoundException ignored) {}
                    return true;
                }
                return !ORIGIN.equals("https://" + request.getUrl().getAuthority())
                    || !"https".equals(request.getUrl().getScheme());
            }
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest r) {
                var u = r.getUrl();
                if (!"appassets.androidplatform.net".equals(u.getHost()))
                    return null;
                var res =
                    loader.shouldInterceptRequest(r.isForMainFrame() && u.getPath().startsWith("/wechat")
                            ? android.net.Uri.parse(ORIGIN + "/index.html")
                            : u);
                if ((res == null || res.getData() == null) && r.isForMainFrame())
                    res = loader.shouldInterceptRequest(android.net.Uri.parse(ORIGIN + "/index.html"));
                if (res == null)
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(),
                        new ByteArrayInputStream(new byte[0]));
                if (u.getPath().endsWith(".js"))
                    res.setMimeType("text/javascript");
                return res;
            }
            public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                ready = false;
            }
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                finishCall();
                if (v.getParent() instanceof android.view.ViewGroup parent)
                    parent.removeView(v);
                v.destroy();
                web = null;
                ready = false;
                if (home != null)
                    home.recreate();
                return true;
            }
        });
        WebViewCompat.addWebMessageListener(
            web, "SmallCalls", Set.of(ORIGIN), (view, message, origin, mainFrame, response) -> {
                if (!mainFrame)
                    return;
                try {
                    handle(new JSONObject(message.getData()));
                } catch (JSONException ignored) {
                }
            });
        web.loadUrl(ORIGIN + "/wechat");
        return web;
    }
    void emit(String op, String key, Object... args) {
        if (web == null || !ready)
            return;
        try {
            var json = new JSONObject().put("op", op).put("id", key);
            for (int i = 0; i < args.length; i += 2) json.put((String) args[i], args[i + 1]);
            web.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('small-call',{detail:" + json + "}))", null);
        } catch (JSONException ignored) {
        }
    }
    void status() {
        var n = getSystemService(NotificationManager.class);
        emit("status", "", "enabled",
            enabled && canSpeak() && n.areNotificationsEnabled()
                && n.getNotificationChannel("incoming").getImportance() != 0,
            "exact", getSystemService(AlarmManager.class).canScheduleExactAlarms(), "full",
            Build.VERSION.SDK_INT < 34 || n.canUseFullScreenIntent());
    }
    void permission(boolean value) {
        enabled = value;
        prefs.edit().putBoolean("enabled", value).apply();
        if (!value)
            Invite.plan(this, new JSONArray());
        status();
    }
    void handle(JSONObject msg) throws JSONException {
        String op = msg.getString("op"), key = msg.optString("id");
        switch (op) {
            case "timer" ->
                main.postDelayed(
                    () -> emit("tick", key), Math.max(0, Math.min(65000, msg.optLong("delay"))));
            case "ready" -> {
                ready = true;
                if (!id.isEmpty() && !bound)
                    emit("invite", id);
                permission(msg.optBoolean("enabled"));
            }
            case "permit" -> {
                if (home != null)
                    home.permit(() -> permission(true));
            }
            case "disable" -> permission(false);
            case "exact", "full", "permissions" -> {
                if (home != null)
                    home.settings(op.equals("exact") ? Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM
                            : op.equals("full")      ? Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT
                                                     : Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            }
            case "plan" -> {
                if (enabled) {
                    var silence = msg.optJSONObject("silence");
                    prefs.edit()
                        .putString("quietStart", silence == null ? "" : silence.optString("start"))
                        .putString("quietEnd", silence == null ? "" : silence.optString("end"))
                        .apply();
                    Invite.plan(this, msg.getJSONArray("calls"));
                }
            }
            case "state" -> {
                if (key.equals(ended) || (!id.isEmpty() && !id.equals(key)))
                    return;
                id = key;
                boolean previousMic = mic, wasBackground = background;
                mic = msg.optBoolean("mic");
                background = msg.optBoolean("background");
                fault = msg.optString("fault");
                phase = msg.optString("phase");
                if (msg.getBoolean("active")) {
                    boolean starting = !active;
                    active = true;
                    main.removeCallbacks(timeout);
                    getSystemService(NotificationManager.class).cancel(41);
                    if (!background)
                        stopAudioService();
                    else if (starting || mic && !previousMic || !wasBackground)
                        begin();
                    if (screen != null)
                        screen.render();
                } else if (!active && enabled && expires == 0 && !Invite.quiet(this, System.currentTimeMillis())) {
                    expires = msg.optLong("expires");
                    Invite.show(this);
                }
            }
            case "bound" -> {
                if (id.equals(key)) {
                    main.removeCallbacks(connectTimeout);
                    bound = true;
                    dispatch();
                }
            }
            case "end" -> {
                if (key.equals(id))
                    finishCall();
            }
            case "listen" -> {
                if (!active || (!visible && !background)) {
                    emit("input", key, "error", "aborted");
                    return;
                }
                mic = true;
                if (!canSpeak() && home != null)
                    home.permit(() -> {
                        status();
                        if (active && mic) {
                            begin();
                            voice.listen(msg);
                        }
                    });
                else
                    voice.listen(msg);
            }
            case "speak" -> {
                if (active && (visible || background))
                    voice.speak(msg);
                else
                    emit("output", key);
            }
            case "cancelInput" -> voice.cancelInput(key);
            case "cancelOutput" -> voice.cancelOutput(key);
        }
    }
    void stopAudioService() {
        if (service.isEmpty()) return;
        service = "";
        stopService(new Intent(this, AudioService.class));
    }
    void begin() {
        if (!canSpeak() || !active || !background || service.equals(id))
            return;
        service = id;
        try {
            startService(new Intent(this, AudioService.class).putExtra("id", id));
        } catch (RuntimeException e) {
            service = "";
            if (!visible) action("hang");
        }
    }
    final Runnable timeout = () -> {
        if (!active) {
            if (bound)
                emit("miss", id);
            finishCall();
        }
    };
    void dispatch() {
        if (bound && !pending.isEmpty()) {
            emit(pending, id);
            pending = "";
        }
    }
    void action(String op) {
        if (id.isEmpty())
            return;
        if (op.equals("answer")) {
            if (active || System.currentTimeMillis() >= expires || !canSpeak())
                return;
            active = true;
            mic = true;
            main.removeCallbacks(timeout);
            getSystemService(NotificationManager.class).cancel(41);
            if (!bound)
                main.postDelayed(connectTimeout, 30000);
            begin();
            if (!active) return;
            if (screen != null)
                screen.render();
        }
        if (op.equals("hang")) {
            if (!bound) {
                pending = "hang";
                active = false;
                voice.close();
                stopAudioService();
                main.removeCallbacks(connectTimeout);
                main.postDelayed(connectTimeout, 20000);
                getSystemService(NotificationManager.class).cancel(41);
                if (screen != null)
                    screen.finishAndRemoveTask();
                page();
                if (ready)
                    emit("invite", id);
                return;
            }
            emit("hang", id);
            finishCall();
            return;
        }
        pending = op;
        dispatch();
    }
    void finishCall() {
        main.removeCallbacks(connectTimeout);
        main.removeCallbacks(timeout);
        active = false;
        bound = false;
        mic = false;
        expires = 0;
        if (!id.isEmpty()) ended = id;
        id = "";
        background = true;
        pending = "";
        voice.close();
        fault = "";
        phase = "";
        stopAudioService();
        getSystemService(NotificationManager.class).cancel(41);
        if (screen != null)
            screen.finishAndRemoveTask();
    }
}
