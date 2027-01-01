package com.freecode.tele2drive;

import android.app.Application;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;

/**
 * Writes the last uncaught Java exception to files/crash.log so a crash can be diagnosed with
 * "adb logcat" or by pulling the file (the app never uploads it anywhere).
 */
public class Tele2DriveApp extends Application {
    private static final String TAG = "Tele2Drive";

    @Override
    public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                StringWriter sw = new StringWriter();
                error.printStackTrace(new PrintWriter(sw));
                File out = new File(getFilesDir(), "crash.log");
                try (FileOutputStream fos = new FileOutputStream(out, false)) {
                    fos.write(sw.toString().getBytes(StandardCharsets.UTF_8));
                }
            } catch (Throwable ignored) {
                // Never mask the original crash.
            }
            Log.e(TAG, "Uncaught exception in " + thread.getName(), error);
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }
}
