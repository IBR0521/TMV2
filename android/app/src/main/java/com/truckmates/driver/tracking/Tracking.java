package com.truckmates.driver.tracking;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import java.util.List;

/**
 * Whether the truck is being tracked, remembered across the app being swiped
 * away and the phone restarting.
 *
 * The app turns it on when the driver opens it. It turns itself off when the
 * server says the driver has no load on the go, or no longer knows who they
 * are (signed out). Nothing else turns it off: closing the app is not the
 * driver saying "stop", it is the driver putting the phone in the cradle.
 */
public final class Tracking {

    private static final String PREFS = "truckmates.tracking";
    private static final String ON = "on";
    private static final String ORIGIN = "origin";
    private static final String ASKED_ALWAYS_AT = "askedAlwaysAt";

    /** Whoever wants to hear about it: the app, while it is open. */
    public interface Listener {
        void noticed(List<String> stopIds);
    }

    static volatile Listener listener;

    private Tracking() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean on(Context context) {
        return prefs(context).getBoolean(ON, false) && origin(context) != null;
    }

    /** Where to send readings: the site the app itself was loaded from. */
    static String origin(Context context) {
        return prefs(context).getString(ORIGIN, null);
    }

    static void turnOn(Context context, String origin) {
        prefs(context).edit().putBoolean(ON, true).putString(ORIGIN, origin).apply();
    }

    static void turnOff(Context context) {
        prefs(context).edit().putBoolean(ON, false).apply();
    }

    static long askedAlwaysAt(Context context) {
        return prefs(context).getLong(ASKED_ALWAYS_AT, 0L);
    }

    static void askedAlways(Context context) {
        prefs(context).edit().putLong(ASKED_ALWAYS_AT, System.currentTimeMillis()).apply();
    }

    /** Location at all: needed to track with the app open. */
    static boolean canTrack(Context context) {
        return granted(context, Manifest.permission.ACCESS_FINE_LOCATION)
            || granted(context, Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    /**
     * "Allow all the time": needed to start again after a restart, when the
     * app has not been opened. Android gives location to a service started in
     * the background only with this.
     */
    static boolean canTrackFromBackground(Context context) {
        if (!canTrack(context)) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true;
        return granted(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION);
    }

    private static boolean granted(Context context, String permission) {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED;
    }
}
