package app.smalliphone.calls;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.os.*;
import android.view.*;
import android.widget.*;

public final class LockCall extends Activity {
    Phone phone;
    public void onCreate(Bundle state) {
        super.onCreate(state);
        phone = (Phone) getApplication();
        apply(getIntent());
    }
    public void onNewIntent(Intent i) {
        super.onNewIntent(i);
        apply(i);
    }
    void apply(Intent i) {
        String id = i.getData().getLastPathSegment();
        if (phone.id.isEmpty() && phone.enabled
            && i.getLongExtra("expires", 0) > System.currentTimeMillis()) {
            phone.id = id;
            phone.expires = i.getLongExtra("expires", 0);
            phone.main.postDelayed(phone.timeout, phone.expires - System.currentTimeMillis());
        }
        if (!phone.id.equals(id)) {
            finish();
            return;
        }
        phone.screen = this;
        phone.page();
        if (phone.ready && !phone.bound)
            phone.emit("invite", id);
        render();
        if ("answer".equals(i.getAction()))
            phone.action("answer");
    }
    public void onDestroy() {
        if (phone.screen == this)
            phone.screen = null;
        super.onDestroy();
    }
    int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
    TextView label(String text, int size) {
        var v = new TextView(this);
        v.setText(text);
        v.setTextSize(size);
        v.setTextColor(Color.WHITE);
        v.setGravity(Gravity.CENTER);
        return v;
    }
    View button(String title, int color, Runnable action) {
        var v = label(title, 17);
        var bg = new GradientDrawable();
        bg.setColor(color);
        bg.setShape(GradientDrawable.OVAL);
        v.setBackground(bg);
        v.setOnClickListener(view -> action.run());
        var params = new LinearLayout.LayoutParams(dp(80), dp(80));
        params.setMargins(dp(16), 0, dp(16), 0);
        v.setLayoutParams(params);
        return v;
    }
    void render() {
        var panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setBackground(new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM, new int[] {0xff384452, 0xff12181d}));
        panel.setPadding(0, dp(120), 0, dp(96));
        panel.addView(label("Small iPhone", 29));
        var status = label(
            phone.active ? (phone.phase.isEmpty() ? "正在接通…" : phone.phase) : "邀请你语音通话", 16);
        status.setPadding(0, dp(12), 0, 0);
        status.setAlpha(.76f);
        panel.addView(status);
        if (!phone.fault.isEmpty()) {
            var error = label(phone.fault, 14);
            error.setTextColor(0xffffd9a0);
            error.setPadding(dp(30), dp(22), dp(30), 0);
            panel.addView(error);
        }
        panel.addView(new Space(this), new LinearLayout.LayoutParams(1, 0, 1));
        var row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER);
        row.addView(button(phone.active ? "挂断" : "拒绝", 0xffed4958, () -> phone.action("hang")));
        if (phone.active)
            row.addView(button(phone.mic    ? "静音"
                    : phone.fault.isEmpty() ? "开麦"
                                            : "重试",
                0xff48545e, () -> phone.emit("mute", phone.id, "muted", phone.mic)));
        else
            row.addView(button("接听", 0xff07c160, () -> phone.action("answer")));
        panel.addView(row);
        setContentView(panel);
    }
}
