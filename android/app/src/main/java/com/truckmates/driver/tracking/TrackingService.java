package com.truckmates.driver.tracking;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.webkit.CookieManager;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.truckmates.driver.R;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Telling the office where the truck is, with the app closed.
 *
 * Why this is ours and not the plugin's: the plugin hands each reading to the
 * page, and the page is gone once the driver swipes the app away, so the
 * plugin stops its service when the page goes. This service owns the whole
 * path — Android's location, a small buffer, and the request to
 * /api/driver/position — so it needs nothing from the page and keeps going
 * until the server says stop.
 *
 * It signs its requests with the app's own session cookie, read from and
 * written back to the WebView's cookie store, so the server sees the same
 * driver the app does and refreshes the session the same way.
 *
 * The numbers are the ones src/driver/position.ts uses in a browser.
 */
public class TrackingService extends Service {

    private static final String CHANNEL = "tracking";
    private static final int NOTIFICATION_ID = 7041;

    /** How far the truck moves before the phone reports. */
    private static final float MOVED_METRES = 25f;
    /** How often to ask Android, at most, while moving. */
    private static final long EVERY_MS = 30_000L;
    /** Repeat the last place this often while standing, so a dwell at a dock is seen. */
    private static final long STILL_HERE_MS = 90_000L;
    /** Hold readings this long before sending: a drive is one request a minute. */
    private static final long HOLD_MS = 60_000L;
    /** And send anyway at this many. */
    private static final int HOLD_MOST = 20;
    /** What a failed send may keep. Whereabouts are cheap to lose. */
    private static final int KEEP_MOST = 200;
    /** The server's limit on one request. */
    private static final int SEND_MOST = 500;
    /** The server refuses readings the phone itself calls vaguer than this. */
    private static final float WORST_ACCURACY_M = 10_000f;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();

    // Touched on the main thread only.
    private final List<JSONObject> held = new ArrayList<>();
    private Location latest;
    private long latestAt;
    private long lastSentAt;
    private boolean sending;
    private boolean running;

    private FusedLocationProviderClient fused;

    private final LocationCallback callback = new LocationCallback() {
        @Override
        public void onLocationResult(@NonNull LocationResult result) {
            for (Location location : result.getLocations()) {
                take(location, location.getTime());
            }
        }
    };

    private final Runnable stillHere = new Runnable() {
        @Override
        public void run() {
            long now = System.currentTimeMillis();
            if (latest != null && now - latestAt >= STILL_HERE_MS) take(latest, now);
            else flush(false);
            main.postDelayed(this, STILL_HERE_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        fused = LocationServices.getFusedLocationProviderClient(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // First, always: Android ends an app that was asked to start a
        // foreground service and did not become one within seconds.
        try {
            goForeground();
        } catch (RuntimeException refused) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (!Tracking.on(this) || !Tracking.canTrack(this)) {
            finish();
            return START_NOT_STICKY;
        }

        if (!running) {
            running = true;
            follow();
            main.postDelayed(stillHere, STILL_HERE_MS);
        }

        // If Android has to end it for memory, it starts it again.
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // The driver swiped the app away. That is not "stop tracking"; the
        // service carries on, which is the point of it.
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        main.removeCallbacksAndMessages(null);
        if (fused != null) fused.removeLocationUpdates(callback);
        network.shutdown();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void goForeground() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Truck location", NotificationManager.IMPORTANCE_LOW)
        );

        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent tap = PendingIntent.getActivity(
            this,
            0,
            open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        // It says what it is for, because a notification a driver does not
        // understand is a notification a driver turns off.
        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tracking)
            .setContentTitle("TruckMates")
            .setContentText("Telling the office where the truck is.")
            .setOngoing(true)
            .setContentIntent(tap)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();

        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type);
    }

    private void follow() {
        LocationRequest request = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, EVERY_MS)
            .setMinUpdateDistanceMeters(MOVED_METRES)
            .setMinUpdateIntervalMillis(10_000L)
            .build();
        try {
            fused.requestLocationUpdates(request, callback, Looper.getMainLooper());
        } catch (SecurityException refused) {
            finish();
        }
    }

    private void take(Location location, long at) {
        latest = location;
        latestAt = at;
        if (location.hasAccuracy() && location.getAccuracy() > WORST_ACCURACY_M) return;

        try {
            JSONObject fix = new JSONObject();
            fix.put("at", iso(at));
            fix.put("lat", location.getLatitude());
            fix.put("lng", location.getLongitude());
            if (location.hasAccuracy()) fix.put("accuracyM", (double) location.getAccuracy());
            held.add(fix);
        } catch (JSONException impossible) {
            return;
        }
        flush(false);
    }

    private void flush(boolean force) {
        if (!running || sending || held.isEmpty()) return;
        long now = System.currentTimeMillis();
        if (!force && held.size() < HOLD_MOST && now - lastSentAt < HOLD_MS) return;

        String origin = Tracking.origin(this);
        if (origin == null) {
            finish();
            return;
        }

        int count = Math.min(held.size(), SEND_MOST);
        List<JSONObject> batch = new ArrayList<>(held.subList(0, count));
        held.subList(0, count).clear();
        sending = true;

        network.execute(() -> {
            Answer answer = post(origin, batch);
            main.post(() -> heard(batch, answer));
        });
    }

    private void heard(List<JSONObject> batch, Answer answer) {
        sending = false;
        if (!running) return;

        if (answer.status >= 200 && answer.status < 300) {
            lastSentAt = System.currentTimeMillis();
            Tracking.Listener listener = Tracking.listener;
            if (listener != null && !answer.noticed.isEmpty()) listener.noticed(answer.noticed);
            if (!answer.onLoad) finish();
            return;
        }

        if (answer.status == 401 || answer.status == 403) {
            // Signed out, or no longer a driver here: nobody to report for.
            finish();
            return;
        }

        if (answer.status == 400) {
            // The server will refuse this batch every time; keeping it would
            // block everything behind it.
            return;
        }

        // No signal, a hiccup, or slow down: they are still true, so they go
        // back at the front, and the oldest go if this lasts.
        held.addAll(0, batch);
        if (held.size() > KEEP_MOST) held.subList(0, held.size() - KEEP_MOST).clear();
    }

    /** Stop for good: until the app is opened again with a load on the go. */
    private void finish() {
        Tracking.turnOff(this);
        running = false;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private static final class Answer {
        final int status;
        final List<String> noticed;
        final boolean onLoad;

        Answer(int status, List<String> noticed, boolean onLoad) {
            this.status = status;
            this.noticed = noticed;
            this.onLoad = onLoad;
        }
    }

    private static Answer post(String origin, List<JSONObject> batch) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(origin + "/api/driver/position");
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(30_000);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("content-type", "application/json");
            connection.setRequestProperty("accept", "application/json");

            CookieManager cookies = CookieManager.getInstance();
            String cookie = cookies.getCookie(url.toString());
            if (cookie != null) connection.setRequestProperty("Cookie", cookie);

            JSONObject body = new JSONObject();
            body.put("fixes", new JSONArray(batch));
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(bytes);
            }

            int status = connection.getResponseCode();

            // A refreshed session comes back as cookies. Kept where the app
            // will find them too, so the two never disagree about who this is.
            for (Map.Entry<String, List<String>> header : connection.getHeaderFields().entrySet()) {
                if (header.getKey() == null || !header.getKey().equalsIgnoreCase("Set-Cookie")) continue;
                for (String value : header.getValue()) cookies.setCookie(origin, value);
            }
            cookies.flush();

            if (status < 200 || status >= 300) return new Answer(status, new ArrayList<>(), true);

            JSONObject answer = new JSONObject(read(connection.getInputStream()));
            List<String> noticed = new ArrayList<>();
            JSONArray ids = answer.optJSONArray("noticed");
            if (ids != null) for (int i = 0; i < ids.length(); i++) noticed.add(ids.getString(i));
            return new Answer(status, noticed, answer.optBoolean("onLoad", true));
        } catch (Exception offline) {
            return new Answer(0, new ArrayList<>(), true);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static String read(InputStream in) throws java.io.IOException {
        try (InputStream stream = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int n;
            while ((n = stream.read(buffer)) != -1) out.write(buffer, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static String iso(long millis) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        return format.format(new Date(millis));
    }
}
