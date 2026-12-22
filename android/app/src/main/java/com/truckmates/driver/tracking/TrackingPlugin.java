package com.truckmates.driver.tracking;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.List;

/**
 * The driver app's handle on the tracking service: start, stop, and hear
 * what the geofence noticed while the app is open.
 */
@CapacitorPlugin(
    name = "Tracking",
    permissions = {
        @Permission(
            alias = "location",
            strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }
        ),
    }
)
public class TrackingPlugin extends Plugin implements Tracking.Listener {

    /** Ask about "Allow all the time" again after a week, not every opening. */
    private static final long ASK_AGAIN_MS = 7L * 24 * 60 * 60 * 1000;
    private static final int ALWAYS_REQUEST = 7042;

    @Override
    public void load() {
        Tracking.listener = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (Tracking.listener == this) Tracking.listener = null;
        super.handleOnDestroy();
    }

    @PluginMethod
    public void start(PluginCall call) {
        String origin = call.getString("origin");
        if (origin == null || !(origin.startsWith("https://") || origin.startsWith("http://localhost"))) {
            call.reject("Tracking reports only to the app's own site.");
            return;
        }
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "afterLocation");
            return;
        }
        begin(call, origin);
    }

    @PermissionCallback
    private void afterLocation(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("Location was refused.");
            return;
        }
        begin(call, call.getString("origin"));
    }

    private void begin(PluginCall call, String origin) {
        Context context = getContext();
        Tracking.turnOn(context, origin);
        try {
            ContextCompat.startForegroundService(context, new Intent(context, TrackingService.class));
        } catch (RuntimeException refused) {
            call.reject("Android would not start tracking.");
            return;
        }
        askForAlways();

        JSObject result = new JSObject();
        result.put("always", Tracking.canTrackFromBackground(context));
        call.resolve(result);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        Tracking.turnOff(context);
        context.stopService(new Intent(context, TrackingService.class));
        call.resolve();
    }

    @Override
    public void noticed(List<String> stopIds) {
        JSObject event = new JSObject();
        event.put("stopIds", new JSArray(stopIds));
        notifyListeners("noticed", event);
    }

    /**
     * "Allow all the time", with the reason first.
     *
     * Without it tracking still survives the app being swiped away, but not
     * the phone restarting. Android shows this choice only on its own
     * settings page, so the driver is told why before being sent there.
     */
    private void askForAlways() {
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        if (Tracking.canTrackFromBackground(context)) return;
        if (System.currentTimeMillis() - Tracking.askedAlwaysAt(context) < ASK_AGAIN_MS) return;
        Tracking.askedAlways(context);

        activity.runOnUiThread(() ->
            new AlertDialog.Builder(activity)
                .setTitle("Keep tracking after a restart")
                .setMessage(
                    "So the office still sees the truck after your phone restarts, set TruckMates location to " +
                    "\u201cAllow all the time\u201d on the next screen. It only tracks while you have a load on the go."
                )
                .setPositiveButton("Open settings", (dialog, which) ->
                    // Android 11 and later take the driver straight to the
                    // app's location settings for this one; 10 asks in place.
                    ActivityCompat.requestPermissions(
                        activity,
                        new String[] { Manifest.permission.ACCESS_BACKGROUND_LOCATION },
                        ALWAYS_REQUEST
                    )
                )
                .setNegativeButton("Not now", null)
                .show()
        );
    }
}
