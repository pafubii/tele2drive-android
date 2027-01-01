package com.freecode.tele2drive;

/**
 * One-way channel from the playback notification / lock-screen controls (PlaybackService) back to
 * the WebView that is actually playing the song. Everything lives in the same process, so a plain
 * static listener is enough. The listener is called on the main thread.
 */
final class PlaybackBus {
    interface Listener {
        /** cmd: play, pause, toggle, next, prev, seek, stop; value: position in ms for "seek", else 0. */
        void onPlaybackCommand(String cmd, long value);
    }

    private static volatile Listener sListener;

    private PlaybackBus() {}

    static void setListener(Listener listener) {
        sListener = listener;
    }

    static void send(String cmd, long value) {
        Listener l = sListener;
        if (l == null || cmd == null) return;
        try {
            l.onPlaybackCommand(cmd, value);
        } catch (Throwable ignored) {}
    }
}
