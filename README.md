# Tele2Drive for Android

An **unofficial Android companion app** for [Tele2Drive](https://github.com/dimzfrantic/Tele2Drive)
– the private "Telegram as a drive" project. It runs Tele2Drive's Telegram engine locally on the
phone and opens the **same private drive channel** as the desktop app, so your desktop Tele2Drive
and this app see the same files, folders and encryption vault.

| Sign in | Your drive | File actions | Settings |
| --- | --- | --- | --- |
| ![API key form](docs/screenshots/sign-in.png) | ![Drive](docs/screenshots/drive.png) | ![Item actions](docs/screenshots/item-actions.png) | ![Settings](docs/screenshots/settings.png) |

| Stream audio | Stream video (a file the phone cannot decode) |
| --- | --- |
| ![Audio player](docs/screenshots/player-audio.png) | ![Video player](docs/screenshots/player-video.png) |

> Screenshots come from the automated UI test run (fake Telegram backend, demo data).

## What it is – and what it is not

- **Is:** a self-contained app: browse folders, play video and audio straight from the drive
  (streamed, not downloaded first), upload from the phone, download to `Downloads/Tele2Drive`,
  rename, delete, search, refresh from Telegram, and the optional encryption vault.
- **Is not:** a `T:` drive mount (Android has no drive letters) and it does not run Electron or any
  Windows code.
- **Not affiliated with Telegram** and not the original Tele2Drive – see [Credits & license](#credits--license).

## Install

1. Download `Tele2Drive-<version>-android.apk` from the [Releases](../../releases) page and copy it to the phone.
2. Open it and allow "install unknown apps" for the file manager / browser when asked.
3. Launch **Tele2Drive** (Android 8.0+, arm64 / armv7 / x86_64).

The release APK is signed with a project-local sideload key that is **not** in this repository.
That is fine for installing the release; but an APK you build yourself is signed with your own key,
so uninstall the release build first (Android refuses to update an app with a different signature).

## First run

1. Create your own API application at [my.telegram.org](https://my.telegram.org/apps) → *API development
   tools* and paste `api_id` / `api_hash`. They stay on the phone. No Telegram credentials are bundled.
2. Sign in with your phone number and the login code, or use QR login (another Telegram device scans it).
3. The first sign-in creates (or attaches to) your private `Tele2Drive` channel.

## Using it

- **Upload** – the + button opens the system file picker; files are uploaded to the current folder
  (top-level folders get their own private Telegram channel).
- **Play** – tap a video or audio file and choose *Play video* / *Play audio*. The file starts playing
  right away inside the app while it is still being read from Telegram; nothing is downloaded to the
  phone first. Dragging the progress bar seeks, which fetches only the bytes needed from the new
  position (encrypted files are decrypted on the fly, byte-exact, while the vault is unlocked). The
  button in the player's top bar downloads the file instead, and the screen stays on while the player
  is open. Video can go fullscreen from the video controls; the phone's back button closes the player.
- **Download** – *Download* in the item sheet hands the file to Android's DownloadManager; it lands in
  `Downloads/Tele2Drive/` and a notification appears when it's done.
- **Rename / Delete / New folder / Search** work like on the desktop.
- **Encryption** (Settings) – optional vault password (AES-CTR + PBKDF2); encrypted files show a lock and
  are decrypted on download while the vault is unlocked.
- **Refresh from Telegram** – re-scans the channels and imports files sent from other devices into the
  folder channels (a background rescan also runs every 10 minutes).

## How it works

```
MainActivity (WebView + window.T2D bridge)
   │  http://127.0.0.1:<random port>/?t=<random token>
   ▼
Node.js 18.20.4 runtime (nodejs-mobile v18.20.4, libnode.so per ABI)
   └─ main.js  ──  src/mobile-engine.js + Tele2Drive engine modules
                   (src/telegram.js, pastas.js, index-store.js, cifra.js, …)
                   └─ GramJS ──► Telegram
```

- `app/src/main/java/.../MainActivity.java` – a plain `android.app.Activity` with a WebView, an overlay
  while the engine starts, and a small JS bridge: `startDownload(url, name, kind)`, `openExternal(url)`,
  `setKeepAwake(on)`, `platform()`. Downloads only accept URLs on the local `127.0.0.1:<port>` server.
  It also hosts the fullscreen video view (`WebChromeClient.onShowCustomView`) and sends the back
  button to it before the page.
- Playback uses the WebView's own `<video>` / `<audio>` element pointed at `/api/stream?path=…&t=…`.
  That endpoint sends `Accept-Ranges: bytes` and answers `Range` requests with `206 Partial Content`
  (or `416`), mapping the requested byte range onto the Telegram parts of the file and reading only
  those parts through `src/telegram.js` `readRange` (which decrypts AES-CTR from any offset). Files up
  to 1900 MiB per Telegram part are joined transparently; player streams are not added to the Transfers
  list. `/api/download` returns the same bytes as an attachment for DownloadManager and also honours
  `Range`, so interrupted downloads can resume.
- `app/src/main/cpp/native-lib.cpp` – JNI shim that calls `node::Start` in `libnode.so`.
- `app/src/main/assets/nodejs-project/` – the mobile backend (`main.js`, `src/mobile-engine.js`, reused
  pure-JS Tele2Drive modules) and the web UI (`www/`).
- Every launch picks a random free loopback port and a random 24-byte session token; the page talks to
  the backend on `127.0.0.1` only, and cleartext HTTP is allowed only for localhost
  (`res/xml/network_security_config.xml`).
- User data (session, settings, index cache, vault metadata) lives in the app's private data directory.
  Backups and device-to-device transfer are disabled (`allowBackup=false`).

## Build from source

### Prerequisites

| Tool | Version used |
| --- | --- |
| JDK | 17 or newer (built with JDK 26) |
| Android SDK | platform **android-36**, build-tools **36.0.0** |
| NDK | **27.3.13750724** |
| CMake | **3.31.6** (SDK package) |
| Node.js + npm | Node 18 or newer (for `npm ci` and the tests) |
| Gradle | not needed – the wrapper (`gradlew`) downloads 9.9.4 |

Point Gradle at your SDK with the `ANDROID_HOME` environment variable or a `local.properties` file in
this folder containing `sdk.dir=/path/to/android-sdk`.

### Steps

```powershell
# 1. nodejs-mobile runtime: libnode.so per ABI (~180 MB) + Node headers, not committed to git
powershell -ExecutionPolicy Bypass -File scripts\fetch-nodejs-mobile.ps1    # Windows
bash scripts/fetch-nodejs-mobile.sh                                          # macOS / Linux

# 2. optional: release signing (see "Signing"); without it you get an unsigned APK
#    keystore.properties in this folder

# 3. build
.\gradlew.bat assembleRelease      # Windows
./gradlew assembleRelease          # macOS / Linux
```

The build installs the bundled Node.js dependencies automatically (`npm ci --omit=dev` in
`app/src/main/assets/nodejs-project`, 74 packages, from the committed `package-lock.json`) when
`node_modules` is missing, and fails early with instructions if step 1 was skipped.

Output: `app/build/outputs/apk/release/app-release.apk` (signed) or `app-release-unsigned.apk`.

### Signing

Release signing is optional and never committed. Configure it in `keystore.properties` in this folder
(git-ignored) …

```properties
storeFile=tele2drive-release.keystore
storePassword=…
keyAlias=tele2drive
keyPassword=…
```

… or with the environment variables `T2D_KEYSTORE`, `T2D_STORE_PASSWORD`, `T2D_KEY_ALIAS`,
`T2D_KEY_PASSWORD`. Create your own key with:

```bash
keytool -genkeypair -v -keystore tele2drive-release.keystore -alias tele2drive \
        -keyalg RSA -keysize 2048 -validity 10950 -storetype PKCS12
```

## Tests

```powershell
npm test                      # backend: 26 integration checks, no network, no Telegram account needed

# UI (headless Chrome at phone size, against the same fake backend):
npm run test:ui:server        # terminal 1: serves the real backend + Web UI on 127.0.0.1:47995
npm run test:ui               # terminal 2: drives it with Chrome DevTools, 20 checks, screenshots -> test/.out/shots
```

- `test/test-all.js` runs the real HTTP server + `MobileEngine` in-process against `test/fake-telegram.js`
  (an in-memory stand-in for `src/telegram.js`): auth flow, key validation, folders, uploads, downloads,
  nested/unicode/binary names, empty files, replace, search, rename, delete, folder remove/restore,
  refresh, backup/restore, vault lock/unlock, encrypted round-trip, and streaming: Content-Type and
  inline disposition, `HEAD`, full body, single / open-ended / suffix / clamped / unsatisfiable /
  multi-range requests, ranges across several Telegram parts, encrypted files decrypted at the
  requested offset (locked vault → 403, unlocked → bytes), token and 404/400 errors, and that player
  streams do not appear as transfers.
- `test/ui-drive.js` uses the installed Chrome/Chromium (set `CHROME_PATH` if it is not in the default
  Windows location) over the DevTools protocol; it stubs `window.T2D` and checks the bridge calls,
  file uploads through the file input, the item sheet, rename, search, transfers, settings, that
  typing into the API-key, phone, code, search and rename fields keeps focus and text across the 1.5 s
  state poll, and the player: an uploaded WAV file is streamed through `/api/stream` (a real `206`
  range response), decodes and plays inside the page, downloads through the player button, and closes
  with the back button or the X (releasing keep-awake and stopping the media); an MP4 whose bytes are
  not decodable opens the video player with `playsinline` and shows the "can't be played here" message.
- Neither test runs the APK on a device. On-device behaviour of `libnode.so` start-up, the WebView file
  chooser, DownloadManager, notifications, real video/audio codecs in the phone's WebView, fullscreen
  video and playback smoothness over a real Telegram connection are not covered by automation.

## Project layout

```
app/src/main/java/com/freecode/tele2drive/   MainActivity (WebView shell, bridge, downloads), Tele2DriveApp
app/src/main/cpp/                            native-lib.cpp (JNI → node::Start), CMakeLists.txt, libnode/ (fetched headers)
app/src/main/jniLibs/<abi>/libnode.so        nodejs-mobile v18.20.4 runtime (fetched)
app/src/main/assets/nodejs-project/          mobile backend (main.js, src/) + web UI (www/) + package.json/lock
app/src/main/res/                            icons, theme, network security config, backup rules
app/src/main/AndroidManifest.xml
scripts/                                     fetch-nodejs-mobile.ps1 / .sh
test/                                        backend + UI tests, fake Telegram
docs/screenshots/                            README images
```

## Notes and limits

- The embedded runtime is nodejs-mobile 18.20.4 (the latest published release), whose `libnode.so`
  segments are 4 KB aligned. The manifest enables `android:pageSizeCompat="enabled"` so the app also
  runs on 16 KB page-size devices. It is meant for sideloading, not for Google Play.
- Signing out inside the app does not end the Telegram session on other devices.
- If the app ever fails to start, a Java crash trace is written to `files/crash.log` inside the app
  sandbox: `adb shell run-as com.freecode.tele2drive cat files/crash.log`.
- nodejs-mobile can start only one Node runtime per process; the app therefore ends its process when
  you leave it, unless a download is still being served to DownloadManager.
- Playback uses the codecs built into the phone's Android System WebView. MP4 (H.264/H.265 + AAC),
  WebM, MP3, M4A/AAC, OGG/Opus, WAV and (on most phones) FLAC play directly. Containers the WebView has
  no decoder for — typically AVI, WMV, FLV, some MKV/AC3 files, or exotic audio codecs — show a message
  in the player; use its download button and open the file in another app then.
- Playback continues while the screen is on; leaving the app (home / switching apps) ends the process,
  as noted above, so audio does not keep playing in the background.
- Seeking asks Telegram for the needed bytes, so the wait after a jump depends on the connection —
  usually a second or two, longer for 4K files. Watched data is not stored on the phone; only the
  first and last 1 MiB chunk of a file are kept in the engine's existing on-disk preview cache, which
  lets playback start quickly.

## Changes

- **1.1.0** – in-app streaming player: *Play video* / *Play audio* in the item sheet plays files
  directly from the drive without downloading them first, with the WebView's native controls, seeking
  and (for video) fullscreen; encrypted files are decrypted on the fly while the vault is unlocked.
  New `/api/stream` endpoint with HTTP Range support (`206`/`416`/`HEAD`), byte ranges mapped across
  Telegram parts; `/api/download` also honours `Range` now. Fullscreen video, back-button handling and
  keep-screen-on added to the Android shell. Tests: 26 backend checks, 20 UI checks.
- **1.0.1** – fixed the soft keyboard closing while typing: the 1.5 s state poll rebuilt the sign-in
  card and destroyed the focused input. The form is now rebuilt only when it actually changes and keeps
  typed text and focus when it does. Added a repo-ready build (fetch script, Gradle wrapper, lockfile).
- **1.0.0** – first build: sign-in (API key, phone/code, QR, 2FA), drive browser, upload, download,
  rename, delete, search, refresh, encryption vault.

## Credits & license

- Engine and drive format: **Tele2Drive** by [dimzfrantic](https://github.com/dimzfrantic/Tele2Drive)
  (English fork), based on the original **"Xerife TeleDisco"** by **Xerife Tech**
  (youtube.com/@xerifetech). The reused modules in `app/src/main/assets/nodejs-project/src/`
  (`telegram.js`, `pastas.js`, `index-store.js`, `cifra.js`, `previas.js`, `flood-wait.js`,
  `chave-local.js`) come from that project.
- This Android companion is an unofficial, separate piece of work: it is not presented as the original
  program, it is free, and it is not sold or bundled into paid packages. See [LICENSE](LICENSE) for the
  upstream terms of use (credit "Created by Xerife Tech" kept, no selling, no passing off modified
  versions as the original).
- Third-party components: [GramJS](https://github.com/gram-js/gramjs) (`telegram`, MIT),
  [nodejs-mobile](https://github.com/nodejs-mobile/nodejs-mobile) (MIT; includes Node.js, MIT),
  [qrcode](https://github.com/soldair/node-qrcode) (MIT), [big-integer](https://github.com/Yaffle/big-integer) (MIT).
- Tele2Drive and this app are not affiliated with Telegram.
