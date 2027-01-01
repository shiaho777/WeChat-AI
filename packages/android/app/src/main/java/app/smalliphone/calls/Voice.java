package app.smalliphone.calls;

import android.content.*;
import android.media.*;
import android.os.*;
import android.speech.*;
import android.speech.tts.*;
import android.util.Base64;
import java.util.Locale;
import org.json.JSONObject;

final class Voice {
    final Phone p;
    SpeechRecognizer recognizer;
    String input = "", output = "";
    TextToSpeech tts;
    MediaPlayer player;
    boolean loaded, preferOffline;
    JSONObject pending;
    Voice(Phone app) {
        p = app;
    }
    void cancelInput(String id) {
        if (!input.equals(id))
            return;
        input = "";
        if (recognizer != null) {
            recognizer.cancel();
            recognizer.destroy();
            recognizer = null;
        }
    }
    void listen(JSONObject data) {
        cancelInput(input);
        String id = data.optString("id");
        input = id;
        if (!p.canSpeak() || !SpeechRecognizer.isRecognitionAvailable(p)) {
            p.emit("input", id, "error", p.canSpeak() ? "unsupported" : "not-allowed");
            return;
        }
        try {
            boolean local = preferOffline && SpeechRecognizer.isOnDeviceRecognitionAvailable(p);
            recognizer = local ? SpeechRecognizer.createOnDeviceSpeechRecognizer(p)
                               : SpeechRecognizer.createSpeechRecognizer(p);
            recognizer.setRecognitionListener(new RecognitionListener() {
                public void onReadyForSpeech(Bundle b) {}
                public void onBeginningOfSpeech() {
                    if (id.equals(input))
                        p.emit("speech", id);
                }
                public void onRmsChanged(float level) {}
                public void onBufferReceived(byte[] b) {}
                public void onEndOfSpeech() {}
                public void onEvent(int type, Bundle b) {}
                public void onError(int code) {
                    if (!id.equals(input))
                        return;
                    if (code == 1 || code == 2)
                        preferOffline = true;
                    if (code == 12 || code == 13)
                        preferOffline = false;
                    String reason = switch (code) {
                        case 6, 7, 8 -> "no-speech";
                        case 1, 2, 12, 13 -> "network";
                        case 9 -> "not-allowed";
                        default -> "audio-capture";
                    }; p.emit("input", id, "error", reason);
                }
                void text(Bundle b, boolean done) {
                    if (!id.equals(input))
                        return;
                    var values = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String value = values != null && !values.isEmpty() ? values.get(0) : "";
                    if (done || !value.isBlank())
                        p.emit("input", id, "text", value, "final", done);
                }
                public void onResults(Bundle b) {
                    text(b, true);
                }
                public void onPartialResults(Bundle b) {
                    text(b, false);
                }
            });
            recognizer.startListening(
                new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, data.optString("lang"))
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true));
        } catch (RuntimeException e) {
            p.emit("input", id, "error", "audio-capture");
        }
    }
    void cancelOutput(String id) {
        if (!output.equals(id))
            return;
        output = "";
        pending = null;
        if (player != null) {
            player.release();
            player = null;
        }
        if (tts != null && loaded)
            tts.stop();
    }
    void complete(String id, boolean ok) {
        p.main.post(() -> {
            if (id.equals(output)) {
                cancelOutput(id);
                p.emit("output", id, "error", ok ? "" : "audio");
            }
        });
    }
    void speak(JSONObject msg) {
        cancelOutput(output);
        String id = msg.optString("id");
        output = id;
        if (msg.has("sound")) {
            try {
                byte[] bytes = Base64.decode(msg.getString("sound"), Base64.DEFAULT);
                player = new MediaPlayer();
                player.setAudioAttributes(new AudioAttributes.Builder()
                                              .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                                              .build());
                player.setDataSource(new MediaDataSource() {
                    public long getSize() {
                        return bytes.length;
                    }
                    public int readAt(long pos, byte[] buffer, int offset, int size) {
                        if (pos >= bytes.length)
                            return -1;
                        int length = Math.min(size, bytes.length - (int) pos);
                        System.arraycopy(bytes, (int) pos, buffer, offset, length);
                        return length;
                    }
                    public void close() {}
                });
                player.setOnPreparedListener(MediaPlayer::start);
                player.setOnCompletionListener(m -> complete(id, true));
                player.setOnErrorListener((m, a, b) -> {
                    complete(id, false);
                    return true;
                });
                player.prepareAsync();
            } catch (Exception e) {
                complete(id, false);
            }
            return;
        }
        pending = msg;
        if (tts == null) {
            tts = new TextToSpeech(p, status -> p.main.post(() -> {
                if (tts == null)
                    return;
                if (status != TextToSpeech.SUCCESS) {
                    tts.shutdown();
                    tts = null;
                    complete(output, false);
                    return;
                }
                loaded = true;
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    public void onStart(String key) {}
                    public void onDone(String key) {
                        complete(key, true);
                    }
                    public void onError(String key) {
                        complete(key, false);
                    }
                });
                read();
            }));
        } else if (loaded)
            read();
    }
    void read() {
        if (pending == null)
            return;
        var lang = Locale.forLanguageTag(pending.optString("lang"));
        tts.setLanguage(lang);
        var voices = tts.getVoices();
        if (voices != null)
            for (var voice : voices) {
                if (!voice.isNetworkConnectionRequired()
                    && voice.getLocale().getLanguage().equals(lang.getLanguage())
                    && !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
                    tts.setVoice(voice);
                    break;
                }
            }
        if (tts.speak(pending.optString("text"), TextToSpeech.QUEUE_FLUSH, null, output)
            == TextToSpeech.ERROR)
            complete(output, false);
    }
    void close() {
        cancelInput(input);
        cancelOutput(output);
        if (tts != null) {
            tts.shutdown();
            tts = null;
            loaded = false;
        }
    }
}
