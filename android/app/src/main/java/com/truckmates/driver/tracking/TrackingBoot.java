package com.truckmates.driver.tracking;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/**
 * Carry on after the phone restarts, or after the app is updated (an update
 * stops the service too).
 *
 * Only if the truck was being tracked when it went off, and only with "Allow
 * all the time": without it Android refuses a location service started this
 * way, and the app starts tracking again the next time the driver opens it.
 */
public class TrackingBoot extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }
        if (!Tracking.on(context) || !Tracking.canTrackFromBackground(context)) return;

        try {
            ContextCompat.startForegroundService(context, new Intent(context, TrackingService.class));
        } catch (RuntimeException refused) {
            // Android said no (a battery saver, a policy). The app starts it
            // when the driver next opens it; nothing else to do from here.
        }
    }
}
