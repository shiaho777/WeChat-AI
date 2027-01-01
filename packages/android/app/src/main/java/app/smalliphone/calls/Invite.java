package app.smalliphone.calls;

import android.app.*;
import android.content.*;
import android.media.*;
import android.net.Uri;
import android.os.Build;
import java.time.*;
import org.json.*;

public final class Invite extends BroadcastReceiver {
    static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    static void channels(Phone p) {
        var manager = p.getSystemService(NotificationManager.class);
        var ring = new NotificationChannel("incoming", "角色来电", NotificationManager.IMPORTANCE_HIGH);
        ring.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
        ring.enableVibration(true);
        manager.createNotificationChannel(ring);
        manager.createNotificationChannel(
            new NotificationChannel("live", "通话中", NotificationManager.IMPORTANCE_LOW));
    }
    static Intent intent(Phone p, Class<?> cls, String op, String id) {
        return new Intent(p, cls).setAction(op).setData(Uri.parse("smallcall://local/" + Uri.encode(id)));
    }
    static PendingIntent alarm(Phone p, String id) {
        return PendingIntent.getBroadcast(p, 0, intent(p, Invite.class, "ring", id), FLAGS);
    }
    static JSONArray saved(Phone p) {
        try {
            return new JSONArray(p.prefs.getString("plan", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }
    static void plan(Phone p, JSONArray calls) {
        var manager = p.getSystemService(AlarmManager.class);
        var old = saved(p);
        for (int i = 0; i < old.length(); i++)
            manager.cancel(alarm(p, old.optJSONObject(i).optString("id")));
        p.prefs.edit().putString("plan", calls.toString()).apply();
        for (int i = 0; i < Math.min(32, calls.length()); i++) {
            var c = calls.optJSONObject(i);
            long at = c.optLong("at");
            if (at + 75000 <= System.currentTimeMillis())
                continue;
            var pi = alarm(p, c.optString("id"));
            try {
                if (manager.canScheduleExactAlarms()) {
                    manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                    continue;
                }
            } catch (SecurityException ignored) {
            }
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }
    static boolean quiet(Phone p, long at) {
        String start = p.prefs.getString("quietStart", "");
        String end = p.prefs.getString("quietEnd", "");
        if (start.isEmpty() || end.isEmpty() || start.equals(end))
            return false;
        String time = Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault()).toLocalTime()
                          .withSecond(0).withNano(0).toString();
        boolean afterStart = time.compareTo(start) >= 0, beforeEnd = time.compareTo(end) < 0;
        return start.compareTo(end) < 0 ? afterStart && beforeEnd : afterStart || beforeEnd;
    }
    public void onReceive(Context context, Intent i) {
        Phone p = (Phone) context.getApplicationContext();
        if (i.getData() == null) {
            if (p.enabled)
                plan(p, saved(p));
            return;
        }
        String key = i.getData().getLastPathSegment();
        if ("hang".equals(i.getAction())) {
            if (p.id.equals(key))
                p.action("hang");
            return;
        }
        if (!p.enabled || !p.id.isEmpty() || !p.canSpeak() || p.visible)
            return;
        var rows = saved(p);
        for (int n = 0; n < rows.length(); n++) {
            var row = rows.optJSONObject(n);
            if (!row.optString("id").equals(key))
                continue;
            long at = row.optLong("at"), now = System.currentTimeMillis();
            if (now < at - 1500 || now >= at + 75000 || quiet(p, at) || quiet(p, now))
                return;
            p.id = key;
            p.expires = at + 75000;
            show(p);
            if (p.ready)
                p.emit("invite", key);
            return;
        }
    }
    static PendingIntent lock(Phone p, String op) {
        Intent i = intent(p, LockCall.class, op, p.id)
                       .putExtra("expires", p.expires)
                       .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(p, 0, i, FLAGS);
    }
    static Notification notification(Phone p, boolean active) {
        var caller = new Person.Builder().setName("Small iPhone").setImportant(true).build();
        var stop = PendingIntent.getBroadcast(p, 0, intent(p, Invite.class, "hang", p.id), FLAGS);
        var open = lock(p, "open");
        var b = new Notification.Builder(p, active ? "live" : "incoming")
                    .setSmallIcon(android.R.drawable.sym_call_incoming)
                    .setCategory(Notification.CATEGORY_CALL)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setContentIntent(open)
                    .setStyle(active
                            ? Notification.CallStyle.forOngoingCall(caller, stop)
                            : Notification.CallStyle.forIncomingCall(caller, stop, lock(p, "answer")));
        if (!active) {
            b.setTimeoutAfter(Math.max(1, p.expires - System.currentTimeMillis()));
            if (Build.VERSION.SDK_INT < 34
                || p.getSystemService(NotificationManager.class).canUseFullScreenIntent())
                b.setFullScreenIntent(open, true);
        }
        return b.build();
    }
    static void show(Phone p) {
        p.getSystemService(NotificationManager.class).notify(41, notification(p, false));
        p.main.postDelayed(p.timeout, Math.max(1, p.expires - System.currentTimeMillis()));
    }
}
