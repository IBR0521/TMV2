# Putting the driver app on a phone

The driver app ships two ways from the same code.

**As a web app.** Open it in the phone's browser and add it to the home
screen. Nothing to install, works on any phone, and it is what a new driver
gets in the first five minutes. Its one real limit: a web page may only read
its position while it is on screen, so it cannot tell where a truck is when
the phone is face-down in a cradle.

**As an Android app.** The same screens, the same offline store, the same
sync, wrapped in a native shell that can keep a location service running with
the screen off. This is the one that can notice a truck arriving at a dock
without anybody tapping anything.

A driver who never installs the Android app loses nothing they have today.

---

## Trying it on your own phone, with no app store

Nothing here touches Google Play, and no developer account is involved. You
are installing a file you built.

### Once, on the phone

1. Settings → About phone → tap **Build number** seven times. It will say
   you are now a developer.
2. Settings → Developer options → turn on **USB debugging**.
3. Plug the phone into the laptop. A prompt appears on the phone asking
   whether to allow USB debugging from this computer — say yes.

### Every time

```bash
pnpm dev
```

```bash
pnpm apk:install
```

The first command runs TruckMates on the laptop. The second builds the Android
app, pushes it onto the phone, and connects the two — the phone's own
localhost is forwarded down the cable to the laptop, so the app finds the
server with no network setup at all. Open **TruckMates Driver** on the phone
and sign in as one of the demo drivers (`driver@redline.test` is on the demo
carrier and has a live load).

**Two ports are forwarded, not one.** The app comes from Next.js on 3000, but
signing in never goes through Next.js: the browser talks to Supabase Auth
directly on 54321, and storage uploads and the live feed go the same way.
Forward only 3000 and you get a login screen that renders perfectly and then
insists the email and password do not match an account, because the request
went to the phone's own loopback where nothing is listening. The script reads
the port out of `NEXT_PUBLIC_SUPABASE_URL` and forwards both.

If you would rather carry the file across by hand:

```bash
pnpm apk
```

That leaves an `.apk` under `android/app/build/outputs/apk/debug/`. Copy it to
the phone, tap it, and allow installing from that source when asked. It will
still expect the laptop at `localhost:3000`, so the cable is the simpler way
until there is a real address.

### Pointing it somewhere else

```bash
CAP_SERVER_URL=https://app.truckmates.example/d pnpm apk
```

The address is baked in when the app is built, so a build made for the laptop
can never be mistaken for one made for production.

---

## What to try

The thing worth testing is the part that is hard to get right:

1. Open a load and start driving it.
2. Put the phone in airplane mode.
3. Mark arrived, mark departed, photograph a POD.
4. Turn signal back on.

Everything recorded while offline should reach the office in order, and the
load should move on by itself. Nothing a driver records is ever lost to a lost
signal — it waits on the phone.

---

## Turning on notifications

The code is all here; it needs a Firebase project, which is two steps and no
money.

1. At console.firebase.google.com, make a project, add an **Android app** with
   the package name `com.truckmates.driver`, and download the
   `google-services.json` it gives you into `android/app/`. The build picks it
   up on its own — without it the app still builds and simply has no
   notifications.
2. In that project's settings, under service accounts, generate a private key.
   Put the whole JSON file, as one line, into the worker's environment as
   `FCM_SERVICE_ACCOUNT`. Without it the worker says so once at startup and
   carries on sending to browsers.

Neither file belongs in git. `google-services.json` is not a secret in the
way a password is — it ships inside every copy of the app — but the service
account key very much is.

Only Firebase Cloud Messaging is in use, and only for delivering a
notification. No Firestore, no Firebase Auth, no analytics. That is the
agreed boundary (`CLAUDE.md`, rule 5).

## What is not in it yet

- **iPhone.** Installing from a file is not realistic on iOS — it needs a Mac
  with Xcode and re-signing every seven days, or a paid Apple account and
  TestFlight. iPhone drivers use the web version until the App Store step.

## For whoever maintains this

`capacitor.config.ts` at the root is the whole configuration, and
`scripts/apk.sh` is the whole build. The `android/` directory is a generated
project that is committed on purpose: it is where Android-specific settings
live, and losing it would mean regenerating them from memory.

`android/variables.gradle` pins the compile and target SDK one version below
Capacitor's default, because the matching platform is not published yet. The
comment there says when to raise it.
