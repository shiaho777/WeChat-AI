package app.smalliphone.calls;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.*;
import android.os.*;

public final class AudioService extends Service {
    PowerManager.WakeLock wake;
    AudioFocusRequest focus;
    public IBinder onBind(Intent i) {
        return null;
    }
    public int onStartCommand(Intent intent, int flags, int startId) {
        Phone p = (Phone) getApplication();
        if (intent == null || !p.active || !p.background || !p.id.equals(intent.getStringExtra("id")) || !p.canSpeak()) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        try {
            startForeground(42, Invite.notification(p, true),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    | ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            if (wake == null) {
                wake = getSystemService(PowerManager.class)
                           .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SmallPhone:call");
                wake.acquire();
                var audio = getSystemService(AudioManager.class);
                focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                            .setAudioAttributes(new AudioAttributes.Builder()
                                                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                                                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                                    .build())
                            .setOnAudioFocusChangeListener(change -> {
                                if (change == AudioManager.AUDIOFOCUS_LOSS)
                                    p.action("hang");
                            })
                            .build();
                audio.requestAudioFocus(focus);
                audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
            }
        } catch (RuntimeException e) {
            p.action("hang");
            stopSelf();
        }
        return START_NOT_STICKY;
    }
    public void onDestroy() {
        if (wake != null && wake.isHeld())
            wake.release();
        var audio = getSystemService(AudioManager.class);
        if (focus != null) {
            audio.abandonAudioFocusRequest(focus);
            audio.setMode(AudioManager.MODE_NORMAL);
        }
        super.onDestroy();
    }
}
