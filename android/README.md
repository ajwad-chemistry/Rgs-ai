# NAYRA AI — Android WebView wrapper

This Gradle project wraps the built PWA (`nayra-ai/dist/`) in the native Android app.

## App and native bridge

- `WebViewAssetLoader` serves `app/src/main/assets/` from
  `https://appassets.androidplatform.net/` instead of `file://`.
- `MainActivity` injects the operator's HTTPS app/API URL at runtime. The
  `NAYRA_NATIVE` JavaScript bridge is accepted only from the bundled asset origin
  or the exact configured HTTPS app origin; OAuth popups and unrelated pages do
  not receive the new IRIS module actions.
- Native events arrive through `NAYRA_NATIVE_HOOKS.onIrisEvent(name, payload)`.
  The PWA also dispatches `aura:iris-event` and keeps only a bounded,
  in-memory `window.AURA_IRIS_SESSION` for notification/call context. It shares
  that context only for matching message/call questions. Turns that include it
  are displayed for the current page session but are not persisted to chat,
  cloud sync, memory, tasks, or relay; persistent-write tools are blocked for
  those turns. Notification/call contents are not sent to analytics.
- The native module functions and `device_action` payload conventions are
  documented below and in `nayra-ai/src/bridge/nativeBridge.ts`.

## IRIS-MX v1.4.3 integration

- **Calls:** call-state listening is off until explicitly enabled in the app and
  Android grants `READ_PHONE_STATE`. Contact names are looked up only when
  `READ_CONTACTS` is granted. Call state, caller details, and brief summaries
  stay in process memory. `auto_answer` is always forced off. Answer/reject
  actions require `ANSWER_PHONE_CALLS` and a native confirmation; dial opens the
  system dialer and never places a call automatically. Call-log permission is
  declared as requested but call-log contents are not read.
- **Notifications:** the owner must grant Android Notification Access and enable
  the stream. Read-aloud defaults to off, has a separate nearby-audibility
  confirmation, and also obeys AURA's global sound toggle. A bounded in-memory
  session store holds notification text and `RemoteInput` handles; a direct reply
  always presents a native confirmation. Stopping the stream, disconnecting the
  listener, clearing the IRIS session, or destroying the activity clears that
  store; activity destruction also disables call/notification collection and
  stops audio and screen capture.
- **Voice/audio:** PCM capture is explicitly confirmed, 16 kHz, mono,
  little-endian signed 16-bit, and runs in a visible microphone foreground
  service. It stops when AURA leaves the foreground. PCM playback is bounded to
  about 31 seconds per call. Bluetooth routing requests `BLUETOOTH_CONNECT` only
  when needed. No IRIS wake-word model is bundled; always-on wake-word detection
  is therefore unavailable and is not claimed by the bridge.
- **WhatsApp:** each use shows the Terms-of-Service risk warning and requires
  the owner's confirmation. The integration opens a single prefilled draft only;
  it never sends automatically and must not be used for bulk messaging or spam.
- **Overlay/boot/battery:** overlay visibility and boot autostart are opt-in.
  Boot restore is limited to the already-enabled overlay; microphone capture is
  never started on boot. Before background work, the current battery exemption
  state is checked. OEM settings screens are only opened after confirmation.
- **Screen capture:** the app asks for confirmation, then uses Android's
  MediaProjection consent UI. Frames are downscaled, capped at 2 FPS, and held
  only in memory while AURA is foregrounded; the foreground notification has a
  Stop action.
- **Device actions:** alarms/timers and calendar writes open Android's system
  editors. Calendar reads require `READ_CALENDAR` and are returned in memory.
  App opening searches launchable apps by label/package and asks for confirmation;
  navigation/media and SMS composers use system intents. Dial opens the system
  dialer without placing a call; answering or ending a call requires permission
  and a separate native confirmation. Weather lookup uses a per-request native
  confirmation: city queries send only the city name; device-location queries
  also require the Android location permission. Approximate mode rounds
  coordinates to 2 decimal places (about 1 km), while Precise mode sends the
  unrounded coordinates. Coordinates are not saved. APK installation requires a
  user-selected file, a native confirmation, Android's per-app unknown-source setting when
  applicable, and the package installer's own confirmation.
- **Development/QA:** APK manifest analysis is implemented locally using
  Android package metadata; the temporary APK copy is deleted after parsing.
  Ghidra, Hopper, mitmproxy, and LLDB are desktop tools and return an explicit
  “desktop bridge not configured” result. No arbitrary shell or process attach
  capability is exposed from the Android APK.

The manifest includes the permissions in the supplied pack. Several are
sensitive or policy-restricted (`QUERY_ALL_PACKAGES`, `READ_CALL_LOG`,
`REQUEST_INSTALL_PACKAGES`, and battery-exemption requests); they are not all
requested at runtime, and Play Store distribution may require declarations or
may reject permissions that are not core to the app.

## Build

```bash
# from repository root
cd nayra-ai && npm ci && npm run build && cd ..
rm -rf android/app/src/main/assets/*
cp -R nayra-ai/dist/. android/app/src/main/assets/
cd android
./gradlew assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

The GitHub Actions workflow (`.github/workflows/build-apk.yml`) bundles the PWA
and uploads `nayra-ai-debug.apk` as a run artifact. Do not build or dispatch an
APK without the user's fresh `confirm_build=BUILD` authorization.

## Signing

`assembleDebug` uses the auto-generated Android debug key. For a release build,
create your own keystore and configure `signingConfigs` in `app/build.gradle.kts`.
Never commit a keystore or its passwords.

## Requirements

- JDK 17
- Android SDK platform 35 + build-tools 35.0.0
- Gradle 8.9 (wrapper included)
- minSdk 23 / targetSdk 35 / compileSdk 35
