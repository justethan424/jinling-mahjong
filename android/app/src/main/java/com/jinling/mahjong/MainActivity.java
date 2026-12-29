package com.jinling.mahjong;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;

import com.getcapacitor.BridgeActivity;

import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String pendingText = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // 系统语音引擎：用于出牌 / 碰 / 杠 / 胡 的中文语音播报
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                int r = tts.setLanguage(Locale.CHINA);
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                }
                tts.setSpeechRate(1.15f);
                tts.setPitch(1.0f);
                ttsReady = true;
                if (pendingText != null) {
                    tts.speak(pendingText, TextToSpeech.QUEUE_FLUSH, null, "nj");
                    pendingText = null;
                }
            }
        });
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new TtsBridge(), "AndroidTTS");
        }
    }

    private class TtsBridge {
        @JavascriptInterface
        public void speak(String text) {
            if (text == null || text.isEmpty()) return;
            if (!ttsReady) {
                pendingText = text;
                return;
            }
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "nj" + System.currentTimeMillis());
        }

        @JavascriptInterface
        public void stop() {
            if (ttsReady) tts.stop();
        }
    }

    @Override
    public void onDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
        }
        super.onDestroy();
    }
}
