package id.kicaulab.quiz.test;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;

/** Speech runs on the main thread. WebView bridge calls arrive on its worker thread. */
public final class VoiceLink {
    private static final int MIC = 101;
    private static final Locale ID = Locale.forLanguageTag("id-ID");
    private static final AudioAttributes SPEECH = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final GameActivity host;
    private final AudioManager audio;
    private final AudioFocusRequest request;
    private final MediaSession controls;
    private final boolean supportsRecognition;
    private volatile boolean active, ready, playingAd, focused;
    private volatile String current;
    private TextToSpeech tts;
    private SpeechRecognizer recognizer;
    private boolean asking, granted, closed;
    private int generation;
    private final Runnable timeout = () -> complete(generation, "", -1, "timeout");

    VoiceLink(GameActivity activity) {
        host = activity;
        audio = host.getSystemService(AudioManager.class);
        request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(SPEECH).setWillPauseWhenDucked(true)
                .setOnAudioFocusChangeListener(change -> {
                    if (change < 0 && focused) host.pauseGame();
                }, main).build();
        controls = new MediaSession(host, "Kuis Kicau TEST");
        controls.setCallback(new MediaSession.Callback() {
            @Override public void onPause() { if (playingAd) host.pauseGame(); }
            @Override public void onStop() { if (playingAd) host.pauseGame(); }
        }, main);
        supportsRecognition = host.getPackageManager().hasSystemFeature(PackageManager.FEATURE_MICROPHONE)
                && SpeechRecognizer.isRecognitionAvailable(host);
        tts = new TextToSpeech(host, status -> main.post(() -> initSpeech(status)));
    }

    private void initSpeech(int status) {
        if (closed || status != TextToSpeech.SUCCESS) return;
        tts.setAudioAttributes(SPEECH);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) { result(id, ""); }
            @Override public void onError(String id) { result(id, "tts"); }
            private void result(String id, String error) {
                main.post(() -> {
                    if (String.valueOf(generation).equals(id)) complete(generation, "", 1, error);
                });
            }
        });
        // A missing local language pack leaves the game's prerecorded fallback available.
        if (tts.setLanguage(ID) >= TextToSpeech.LANG_AVAILABLE) {
            Voice voice = tts.getVoice();
            ready = voice != null && !voice.isNetworkConnectionRequired()
                    && ID.getLanguage().equals(voice.getLocale().getLanguage());
        }
    }

    @JavascriptInterface public boolean ttsReady() { return ready; }
    @JavascriptInterface public boolean recognitionAvailable() { return supportsRecognition; }

    private synchronized boolean acquire() {
        if (!active || audio.getStreamVolume(AudioManager.STREAM_MUSIC) == 0) return false;
        if (!focused) focused = audio.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        return focused;
    }

    private synchronized void release() {
        if (!focused || playingAd || current != null) return;
        focused = false;
        audio.abandonAudioFocusRequest(request);
    }

    private final Runnable checkVolume = new Runnable() {
        @Override public void run() {
            if (!playingAd) return;
            if (audio.getStreamVolume(AudioManager.STREAM_MUSIC) == 0) host.pauseGame();
            else main.postDelayed(this, 150);
        }
    };

    private void updateControls() {
        if (closed) return;
        if (playingAd) {
            // Headset controls may stop an ad, never start or resume one.
            controls.setPlaybackState(new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_STOP)
                    .setState(PlaybackState.STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1)
                    .build());
        }
        controls.setActive(playingAd);
    }

    // Decline playback if a speech request (including a permission dialog) is pending.
    @JavascriptInterface public synchronized boolean media(boolean start) {
        if (start && (current != null || !acquire())) return false;
        playingAd = start;
        main.post(this::updateControls);
        main.removeCallbacks(checkVolume);
        if (start) main.post(checkVolume);
        else release();
        return true;
    }

    private synchronized boolean begin(String id) {
        if (!active || playingAd || current != null || id == null || !id.matches("[0-9]{1,12}")) return false;
        generation++;
        current = id;
        return true;
    }

    @JavascriptInterface public void speak(String id, String text) {
        main.post(() -> {
            if (!begin(id)) return;
            if (!ready || text == null || text.isEmpty() || text.length() > 1500 || !acquire()
                    || tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, String.valueOf(generation))
                    != TextToSpeech.SUCCESS) {
                complete(generation, "", -1, "tts");
            } else main.postDelayed(timeout, 14000);
        });
    }

    @JavascriptInterface public void listen(String id) {
        main.post(() -> {
            if (!begin(id)) return;
            if (!supportsRecognition) {
                complete(generation, "", -1, "unavailable");
            } else if (host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                asking = true;
                host.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC);
            } else startListening();
        });
    }

    boolean prompting() { return asking; }

    void permissionResult(int requestCode, int[] grants) {
        if (requestCode != MIC || !asking) return;
        asking = false;
        if (grants.length != 1 || grants[0] != PackageManager.PERMISSION_GRANTED) {
            complete(generation, "", -1, "not-allowed");
        } else if (active) startListening();
        else granted = true;
    }

    private void startListening() {
        granted = false;
        if (!active || current == null || playingAd) return;
        // Android's recognizer may ignore PREFER_OFFLINE. The in-game opt-in explains this.
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "id-ID")
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(host);
            recognizer.setRecognitionListener(new Turn(generation));
            main.postDelayed(timeout, 9000);
            recognizer.startListening(intent);
        } catch (RuntimeException unavailable) {
            complete(generation, "", -1, "unavailable");
        }
    }

    private final class Turn implements RecognitionListener {
        private final int turn;
        Turn(int id) { turn = id; }
        @Override public void onReadyForSpeech(Bundle hints) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rms) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onPartialResults(Bundle result) {}
        @Override public void onEvent(int event, Bundle params) {}
        @Override public void onError(int code) {
            String error = "unavailable";
            if (code == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) error = "not-allowed";
            if (code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                error = "no-speech";
            }
            complete(turn, "", -1, error);
        }
        @Override public void onResults(Bundle result) {
            ArrayList<String> words = result.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            float[] scores = result.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
            float score = scores != null && scores.length > 0 && scores[0] >= 0 && scores[0] <= 1
                    ? scores[0] : -1;
            String text = words == null || words.isEmpty() ? null : words.get(0);
            if (text == null || text.isEmpty() || text.length() > 120) complete(turn, "", -1, "no-speech");
            else complete(turn, text, score, "");
        }
    }

    private void complete(int turn, String text, float score, String error) {
        if (turn != generation || current == null) return;
        String id = current;
        cancelTurn();
        host.send("window.onSuara && window.onSuara(" + JSONObject.quote(id) + ","
                + JSONObject.quote(text) + "," + score + "," + JSONObject.quote(error) + ")");
    }

    private void cancelTurn() {
        if (current == null) return;
        generation++;
        main.removeCallbacks(timeout);
        asking = granted = false;
        if (recognizer != null) {
            recognizer.cancel();
            recognizer.destroy();
            recognizer = null;
        }
        if (ready) tts.stop();
        current = null;
        release();
    }

    @JavascriptInterface public void stop() { main.post(this::cancelTurn); }

    void resume() {
        active = true;
        if (granted) startListening();
    }

    void suspend() { active = false; }

    void stopAll() {
        cancelTurn();
        media(false);
    }

    void close() {
        active = ready = false;
        closed = true;
        stopAll();
        controls.release();
        tts.shutdown();
    }
}
