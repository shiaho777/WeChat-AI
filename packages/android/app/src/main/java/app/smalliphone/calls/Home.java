package app.smalliphone.calls;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import java.util.ArrayList;

public final class Home extends Activity {
    Phone phone;
    PermissionRequest camera;
    ValueCallback<Uri[]> files;
    Runnable after;
    public void onCreate(Bundle state) {
        super.onCreate(state);
        phone = (Phone) getApplication();
        phone.home = this;
        var root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener((v, i) -> {
            Insets bars = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                | WindowInsets.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return i;
        });
        setContentView(root);
        WebView web = phone.page();
        phone.context.setBaseContext(this);
        if (web.getParent() instanceof ViewGroup prior)
            prior.removeView(web);
        root.addView(web);
        web.setWebChromeClient(new WebChromeClient() {
            public void onPermissionRequest(PermissionRequest request) {
                if (!Phone.ORIGIN.equals(request.getOrigin().toString()) || camera != null
                    || request.getResources().length != 1
                    || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(request.getResources()[0])) {
                    request.deny();
                    return;
                }
                camera = request;
                requestPermissions(new String[] {Manifest.permission.CAMERA}, 11);
            }
            public void onPermissionRequestCanceled(PermissionRequest r) {
                if (camera == r)
                    camera = null;
            }
            public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (files != null)
                    files.onReceiveValue(null);
                files = callback;
                try {
                    startActivityForResult(params.createIntent(), 12);
                    return true;
                } catch (Exception e) {
                    files = null;
                    return false;
                }
            }
        });
    }
    public void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 12 && files != null) {
            files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            files = null;
        }
    }
    public void onResume() {
        super.onResume();
        phone.visible = true;
        phone.status();
    }
    public void onPause() {
        phone.visible = false;
        super.onPause();
    }
    public void onDestroy() {
        if (phone.home == this) {
            phone.home = null;
            phone.context.setBaseContext(phone);
            phone.page().setWebChromeClient(null);
            if (phone.page().getParent() instanceof ViewGroup parent)
                parent.removeView(phone.page());
        }
        super.onDestroy();
    }
    public void onBackPressed() {
        if (phone.page().canGoBack())
            phone.page().goBack();
        else
            moveTaskToBack(true);
    }
    void permit(Runnable done) {
        var needed = new ArrayList<String>();
        if (!phone.canSpeak())
            needed.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= 33
            && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED)
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        if (needed.isEmpty()) {
            done.run();
            return;
        }
        after = done;
        requestPermissions(needed.toArray(new String[0]), 10);
    }
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == 11 && camera != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
                camera.grant(camera.getResources());
            else
                camera.deny();
            camera = null;
        }
        if (request == 10 && after != null) {
            var done = after;
            after = null;
            done.run();
        }
    }
    void settings(String action) {
        try {
            startActivity(new Intent(action, Uri.parse("package:" + getPackageName())));
        } catch (Exception e) {
            startActivity(new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }
    }
}
