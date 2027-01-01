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

| Photo viewer | A photo the WebView cannot decode | Album cover in the player |
| --- | --- | --- |
| ![Photo viewer](docs/screenshots/photo-viewer.png) | ![Unsupported photo](docs/screenshots/photo-unsupported.png) | ![Album cover](docs/screenshots/player-cover.png) |

> Screenshots come from the automated UI test run (fake Telegram backend, demo data; the test
> pictures and the cover are generated patterns, not real photos).

## What it is – and what it is not

- **Is:** a self-contained app: browse folders, play video and audio straight from the drive
  (streamed, not downloaded first), view photos from the drive in a full-screen viewer, show album
  covers in the audio player, upload from the phone, download to `Downloads/Tele2Drive`,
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
  For a song the player shows **album art**: first the cover embedded in the file (MP3 ID3v2 / FLAC
  picture), otherwise one looked up online by artist and title (iTunes Search, then Deezer) using the
  file's tags or its name (`Artist - Title.mp3`). Found covers are cached on the phone; when there is
  none the music-note icon stays.
- **Songs play as a playlist, in album order** – opening a song plays the audio files of the open
  folder (or of the search results) as a list, ordered the way the album was meant to be heard. The
  order comes from the **folders the songs sit in** and the **tags inside the files**, not from the
  file names:
  - A library layout such as `Music/<Artist>/<Album>/<song>` gives the artist (first folder) and
    the album (second folder) for every song inside, tagged or not, so albums stay grouped under
    their artist and play in their own order. Plain `Music` / `Songs` / `Audio` / `Downloads` style
    folders at the top are skipped, and the layout also works without a `Music` folder
    (`<Artist>/<Album>/<song>`).
  - Songs directly in an artist folder (`Music/<Artist>/<song>`, no album folder) are kept together
    as that artist's songs and play after the artist's albums, in track order; an album tag on such
    a file still names its album when it has one.
  - A folder directly under a library folder with no artist folder above it is taken as the album
    when the album tag names it; otherwise it is the artist folder.
  - Inside an album the songs follow the disc number (a tag, or a `CD1` / `Disc 2` subfolder inside
    the album folder, which is not mistaken for the album name) and the track number (`TRCK`/`TPOS` in
    MP3 ID3 tags, `TRACKNUMBER`/`DISCNUMBER` in FLAC, `trkn`/`disk` in M4A, a tag or the number in the
    name as `01 - Intro.mp3` / `CD1-03 Intro.mp3`), then the title. Songs with no numbering at all are
    ordered by title with an `Artist - ` prefix ignored.
  - Tags only fill in what the folders do not name (album / artist / album artist), so a file named
    `Aerodynamic.m4a` plays as track 3 of `Discovery` by Daft Punk when it sits in
    `Music/Daft Punk/Discovery/`. They are read once per file (only the start of the file — or the
    end for `.m4a` files that store their tags there) and cached on the phone.
  The player's subtitle shows where the song sits, e.g. `Discovery 3` or `The Wall 2-1` for album
  tracks and `Daft Punk 2/3` / `Docs 2/5` for songs without an album, and the media notification's
  second line shows the artist and that place. When a song finishes the next one starts by itself
  and the last one stops instead of looping. The buttons under the progress bar go to the previous
  song (back to the start of the current one first), play/pause, and the next song.
- **Background play** – the song keeps playing when you leave the app, switch to another app or lock
  the screen. A media notification shows the song, artist, album art and the previous / play-pause /
  next buttons; the lock screen and Bluetooth/headset controls work too. Closing the player (X or
  back), or leaving the app (the process ends), stops playback and removes the notification.
- **Photos** – tap a picture and choose *View photo*. It opens full-screen straight from Telegram
  (nothing is saved first; encrypted pictures are decrypted on the fly). Swipe left/right, use the
  arrow buttons, the keyboard arrows, or the ◀ ▶ buttons to move through the pictures of the folder
  (or of the current search results); pinch or double-tap to zoom, drag to pan while zoomed. The
  button in the top bar downloads the picture; the back button closes the viewer. Formats the phone's
  WebView cannot decode (often HEIC/HEIF, some TIFF) show a message pointing at Download.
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
  `setKeepAwake(on)`, `setPlayback(json)`, `stopPlayback()`, `platform()`. Downloads only accept URLs on
  the local `127.0.0.1:<port>` server. It also hosts the fullscreen video view
  (`WebChromeClient.onShowCustomView`) and sends the back button to it before the page.
- Background play: the page reports the audio player's state (song, artist, position, whether there is
  a next/previous song, the cover URL) through `T2D.setPlayback`; `PlaybackService` runs as a
  `mediaPlayback` foreground service with a `MediaSession`, so the process (with the WebView that
  decodes the audio) stays alive while the app is in the background or the screen is off, and shows the
  media notification with the album art fetched from `/api/cover` on the local server. Notification and
  lock-screen buttons come back as `window.T2DPlayer('play'|'pause'|'toggle'|'next'|'prev'|'seek',
  ms)` through `PlaybackBus`. `MainActivity.onPause` does not pause the WebView while that service is
  active, so the running song and the automatic advance to the next track keep working off-screen.
  `T2D.stopPlayback` (called when the player closes) removes the notification and ends the service.
- Song order is computed in plain JavaScript (`naturalCompare` and `songCompare` in
  `src/mobile-engine.js` for the folder listing and search, the same functions in `www/app.js` for the
  playlist), not with `localeCompare(…, { numeric: true })`: the V8 inside nodejs-mobile has no ICU
  data, so those options are silently ignored on the phone and the order would differ from the
  desktop. `songParts` reads a song into album order: the folders above it first (`folderParts` /
  `musicFolders`: `Music/<Artist>/<Album>/<song>` gives `Discovery` by `Daft Punk`,
  `Music/<Artist>/<song>` gives the artist only, library folders like `Music` are skipped, and a
  folder directly under a library folder is an album folder only when the album tag names it), then
  the tags (`album`, `albumArtist`, `disc`, `track`, `title`, `artist`), then what the file name says
  (a leading track number, and the artist and title of an `Artist - Title` name). `songCompare` sorts
  albums by album artist + album and tracks inside an album by disc, track number and title; songs
  without an album go next, kept together by their artist folder (`looseArtist`) and ordered by track
  number, then title; folders are always first and other file types keep their plain name order.
  `www/app.js` carries the same `musicFolders` / `folderParts` / `songParts` / `songCompare` for the
  playlist built in the WebView from the listing items (which include `path`).
- Song tags are read from the file itself through `src/covers.js` parsers (`parseID3` for MP3,
  `parseFLAC` for FLAC, `parseMP4` / `parseMP4Tail` for M4A/MP4 — the `moov` atom is looked for at the
  start and, when it is not there, in the last bytes of the file): `TIT2`/`TPE1`/`TALB`/`TPE2`/`TRCK`/
  `TPOS` (ID3v2.2 names too), `TITLE`/`ARTIST`/`ALBUM`/`ALBUMARTIST`/`TRACKNUMBER`/`DISCNUMBER`
  (Vorbis comments), `©nam`/`©ART`/`©alb`/`aART`/`trkn`/`disk` (MP4 `ilst`). Listing and search read
  only the head (24 KiB, grown up to 2 MiB when the file has tags but no track number yet) and up to
  4 files at a time, and cache the result in `<data>/tags/<sha1(path)>.json` keyed by size + mtime
  (cleared on sign-out); encrypted files are read through the vault like everything else. `_placeItems`
  then labels every song in the listing and of the search results (`item.place`: `Discovery 3`,
  `The Wall 2-1`, `Docs 2/5`; an album folder without track numbers gives `Discovery 3/4` by
  position) for the player subtitle and the media notification.
- Playback uses the WebView's own `<video>` / `<audio>` element pointed at `/api/stream?path=…&t=…`.
  That endpoint sends `Accept-Ranges: bytes` and answers `Range` requests with `206 Partial Content`
  (or `416`), mapping the requested byte range onto the Telegram parts of the file and reading only
  those parts through `src/telegram.js` `readRange` (which decrypts AES-CTR from any offset). Files up
  to 1900 MiB per Telegram part are joined transparently; player streams are not added to the Transfers
  list. `/api/download` returns the same bytes as an attachment for DownloadManager and also honours
  `Range`, so interrupted downloads can resume.
- The photo viewer is an `<img>` (inside the same page, with pinch/double-tap zoom and swipe) pointed
  at `/api/stream?path=…&t=…` as well: `/api/stream` serves pictures inline with their image
  `Content-Type` (JPEG, PNG, GIF, WebP, BMP, SVG, ICO, AVIF, HEIC/HEIF, TIFF) and a restrictive
  `Content-Security-Policy` so a directly opened image/SVG cannot run script. Pictures are added to
  the gallery from the folder (or search results) currently on screen and are not counted as transfers.
- Album art comes from `/api/cover?path=…&t=…` (`src/covers.js` + `mobile-engine.js`): it reads the
  first bytes of the audio file through the same decrypted `readRange` path and parses ID3v2.2–2.4
  `APIC`/`PIC` frames or the FLAC `PICTURE` block; if there is none it looks the song up by artist and
  title (`src/covers.js` `lookupOnline`: iTunes Search API → artwork upgraded to 600×600, Deezer as a
  fallback) and keeps the best match. Results are cached in `covers/` inside the app's private data
  directory (the file's size and modification time validate the entry; "no cover" is remembered for a
  week; `refresh=1` forces a new lookup) and the cache is removed on sign-out. The endpoint answers
  `200` with the image, `204` when there is no cover (or the file is not audio), and the same
  `401`/`403`/`404` rules as the file stream (encrypted files need the unlocked vault).
- `app/src/main/cpp/native-lib.cpp` – JNI shim that calls `node::Start` in `libnode.so`.
- `app/src/main/assets/nodejs-project/` – the mobile backend (`main.js`, `src/mobile-engine.js`, the
  added `src/covers.js`, reused pure-JS Tele2Drive modules) and the web UI (`www/`).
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
npm test                      # backend: 34 integration checks, no network, no Telegram account needed

# UI (headless Chrome at phone size, against the same fake backend):
npm run test:ui:server        # terminal 1: serves the real backend + Web UI on 127.0.0.1:47995
npm run test:ui               # terminal 2: drives it with Chrome DevTools, 23 checks, screenshots -> test/.out/shots
```

- `test/test-all.js` runs the real HTTP server + `MobileEngine` in-process against `test/fake-telegram.js`
  (an in-memory stand-in for `src/telegram.js`): auth flow, key validation, folders, uploads, downloads,
  nested/unicode/binary names, empty files, replace, search, rename, delete, folder remove/restore,
  refresh, backup/restore, vault lock/unlock, encrypted round-trip, and streaming: Content-Type and
  inline disposition, `HEAD`, full body, single / open-ended / suffix / clamped / unsatisfiable /
  multi-range requests, ranges across several Telegram parts, encrypted files decrypted at the
  requested offset (locked vault → 403, unlocked → bytes), token and 404/400 errors, and that player
  streams do not appear as transfers. Photos and covers: image `Content-Type`s and byte ranges on
  `/api/stream` (PNG/JPEG/GIF/WebP, inline disposition, CSP header, encrypted files), `/api/cover`
  serving the picture embedded in MP3 (ID3v2.2, 2.3 and 2.4, Latin-1/UTF-16/UTF-8 text) and FLAC
  files read through the vault and cached on disk, the online lookup (with a fake transport — no
  network in tests) building its query from tags or from the file name, cache hits and "no cover"
  misses (`204`), `refresh=1`, a failing lookup, non-audio files never being looked up, the vault
  lock closing the endpoint, `src/covers.js` parsing/matching unit checks
  (`test/media-fixtures.js` builds the PNG / ID3 / FLAC / M4A files in memory), and the listing/search
  order: folders first, natural numbers (`1`, `2`, `10`) ignoring case and accents, and album order
  from the tags - an `/Albums` folder of oddly named MP3, FLAC and M4A files is listed by album,
  disc and track (`parseID3`/`parseFLAC`/`parseMP4`/`parseMP4Tail` read `TRCK`/`TPOS`,
  `TRACKNUMBER`/`DISCNUMBER`, `trkn`/`disk`, including an M4A whose `moov` sits at the end of the
  file); tags ride on the listing items, are cached in `<data>/tags`, and search results use the
  same album order. A second folder step builds a `Music` library in untagged files
  (`Music/Daft Punk/Discovery/*.mp3`, loose songs in `Music/Daft Punk/`, `Music/Radiohead/OK Computer/*.flac`)
  and checks the order and `place` of each listing and of a search across artist folders. The UI test plays a folder of WAV files plus two tagged album M4A files
  uploaded last and checks the playlist opens in album order with the `Docs n/N` / album place in
  the subtitle.
  A static check also scans
  the phone-side sources (`main.js`, `src/*.js`) for Unicode property escapes (`\p{…}`): the V8 build
  inside nodejs-mobile has no ICU data and fails to *compile* such a regex, which is a SyntaxError
  for the whole file (this broke 1.2.0 on real phones, so the check keeps it from coming back).
- `test/ui-drive.js` uses the installed Chrome/Chromium (set `CHROME_PATH` if it is not in the default
  Windows location) over the DevTools protocol; it stubs `window.T2D` and checks the bridge calls,
  file uploads through the file input, the item sheet, rename, search, transfers, settings, that
  typing into the API-key, phone, code, search and rename fields keeps focus and text across the 1.5 s
  state poll, and the player: an uploaded WAV file is streamed through `/api/stream` (a real `206`
  range response), decodes and plays inside the page, downloads through the player button, and closes
  with the back button or the X (releasing keep-awake and stopping the media); an MP4 whose bytes are
  not decodable opens the video player with `playsinline` and shows the "can't be played here" message.
  Photo viewer: two real PNGs and an undecodable HEIC file are uploaded through the file input; the
  sheet's *View photo* opens the viewer on the `/api/stream` URL, the next / previous buttons, the
  keyboard arrows and a dragged swipe (synthetic pointer events) move through the gallery with the
  counter and dimensions, a short drag snaps back, double taps zoom in around the spot and back out,
  the HEIC file shows the message pointing at Download, Download calls the bridge, and the back
  button or the X closes the viewer and releases keep-awake. Album cover: the UI test server stubs
  the online lookup for one song name only, so the player shows the cover fetched from `/api/cover`
  (blob image over the music-note icon) for that song while `tone.wav` answers `204` and keeps the
  music-note fallback. Playlist: WAV songs uploaded out of order (`02`, `10`, `01`, plus the
  unnumbered `Zz Top - Aardvark.wav`) are listed in playlist order — numbered tracks in track order,
  the unnumbered song where its title belongs; opening the first one shows "1 of 6", plays it, and
  when the 0.4 s song ends the player moves to `02 - Second.wav` on its own, with the
  `T2D.setPlayback` state following it; the next and previous buttons, the play/pause button, and
  `window.T2DPlayer('pause'|'play'|'next'|'prev')` (the notification controls) all steer the same
  player; the playlist runs through to the last song and stops there; closing the player calls
  `T2D.stopPlayback`.
- Neither test runs the APK on a device. On-device behaviour of `libnode.so` start-up, the WebView file
  chooser, DownloadManager, notifications, real video/audio codecs in the phone's WebView, fullscreen
  video, touch zoom/swipe feel, real photo codecs, reachability of the cover catalogues and playback
  smoothness over a real Telegram connection are not covered by automation. The UI test drives the
  playlist and the notification commands in a desktop Chrome with a stubbed bridge; the
  foreground-service notification, lock-screen controls and playback with the screen locked can only be
  checked on a phone.

## Project layout

```
app/src/main/java/com/freecode/tele2drive/   MainActivity (WebView shell, bridge, downloads), PlaybackService
                                             (background audio notification + MediaSession), PlaybackBus, Tele2DriveApp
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
- Audio keeps playing in the background while the music player is open (a `mediaPlayback` foreground
  service with its notification). Closing the player, or swiping the app away from the recent apps
  screen, stops playback — the audio is decoded by the page, so the app's process has to stay alive.
  Video playback is not meant to continue off-screen; leaving the app pauses it.
- The notification's album art is fetched once per song from the local server; when a song has no
  cover the notification shows the app icon instead.
- Some phones (Xiaomi, Huawei, Samsung in "deep sleep") may stop background work to save power; if
  audio stops with the screen off, allow Tele2Drive to run in the background in the phone's battery
  settings.
- Seeking asks Telegram for the needed bytes, so the wait after a jump depends on the connection —
  usually a second or two, longer for 4K files. Watched data is not stored on the phone; only the
  first and last 1 MiB chunk of a file are kept in the engine's existing on-disk preview cache, which
  lets playback start quickly.
- Photo viewing uses the image decoders built into the phone's Android System WebView. JPEG, PNG,
  GIF, WebP, BMP and usually AVIF work everywhere; HEIC/HEIF (the iPhone camera default), TIFF and
  some exotic variants often have no decoder and show the "can't be shown here" message — download
  and open them in the gallery instead. Pictures are streamed whole (no zoom-into-detail tiles), so a
  very large photo takes a moment to appear on a slow connection.
- Album cover lookup needs an internet connection; without one only covers embedded in MP3/FLAC/M4A
  files are shown. Embedded art is read from MP3 (ID3v2.2-2.4), FLAC and M4A/MP4 (`covr`) files -
  not from OGG/Opus tags - and other formats fall back to the online lookup by file name.
- Album order comes first from the folders (`<Artist>/<Album>/<song>`, `<Artist>/<song>`) and then
  from the tags inside MP3, FLAC and M4A/MP4 files. Two folder levels are read as artist / album
  (library folders such as `Music`, `Songs`, `Audio`, `Tracks`, `Albums`, `Artists`, `Downloads`
  and `Telegram` are skipped); a deeper layout like `Music/<Genre>/<Artist>/<Album>/` would take
  the last two non-library folders, so keep artist and album as the two folders above the songs.
  Inside an album the order comes from the disc and track numbers in the tags; WAV/AIFF/OGG/Opus
  files and untagged files have none this app reads, so they are ordered by the number in their
  name (`01 - Intro.mp3`, `CD1-03 Intro.mp3`) or, without one, by title - the order they already
  have in the folder. Multi-disc albums use the disc number tags (`TPOS`, `DISCNUMBER`, `disk`).
  Only the first 24 KiB of each song is read to find its tags (more for a file whose tags sit
  further in, up to 2 MiB, or at the very end for M4A), so a first listing of a large music folder
  is a little slower than before; later listings come from the on-phone tag cache. The public
  iTunes Search and Deezer endpoints are free and need no key but are rate-limited and can change or
  be blocked in some regions/networks; a miss is remembered for a week (per file), and covers are
  only looked up when the audio player is opened, one song at a time. Cover cache entries are small
  (one image each, at most 8 MiB) and are deleted on sign-out.

## Changes

- **1.2.5** - the artist and album are now read from the **folders** the songs sit in: a library like
  `Music/<Artist>/<Album>/<song>` groups the songs under their artist and album and plays each album
  in disc / track order, without needing tags or an artist name in the file names. Songs stored
  directly in an artist folder (`Music/<Artist>/<song>`, no album folder) stay together as that
  artist's songs and play after the artist's albums in track order. Library folders (`Music`,
  `Songs`, `Audio`, `Tracks`, `Albums`, `Artists`, `Downloads`, `Telegram`, ...) are skipped; the
  layout works with or without a `Music` folder. Tags still fill in what the folders do not name
  (an album tag on a loose song in an artist folder, the artist when an album sits right under the
  library folder) and still order the tracks inside an album. Search results follow the same
  folder-based order; the subtitle / notification show e.g. `Discovery 3` or `Daft Punk 2/3`.
  `musicFolders` / `folderParts` in `src/mobile-engine.js` (mirrored in `www/app.js`) do the work.
  Tests: 34 backend checks, 23 UI checks.
- **1.2.4** - songs now play in **album order**, taken from the tags inside the files instead of
  their names. Albums are grouped by album artist + album, and inside an album the songs follow the
  disc number and track number (`TRCK`/`TPOS` in MP3, `TRACKNUMBER`/`DISCNUMBER` in FLAC,
  `trkn`/`disk` in M4A/MP4), then their title - so `Aerodynamic.m4a` (track 3) comes before
  `Too Long.m4a` (track 10) and before a file named `01 - First.mp3` that has no album tag. Songs
  with no album tag follow: ordered by their track number (from the tag or the name), then by title
  as in 1.2.3. Tags are read from the head of each file (and for M4A whose `moov` is at the end, from
  the tail), cached on the phone in `<data>/tags`, and folder listings and search results both run
  through `_tagItems` -> `listingOrder` (now async). New `parseMP4`/`parseMP4Tail` and track/disc/
  album-artist fields in `parseID3`/`parseFLAC` (`src/covers.js`), embedded covers for M4A too. The
  player subtitle and the media notification's second line now say where the song sits
  (`Daft Punk · Discovery 3`, `Tele2Drive · Docs 2/5`). WAV/OGG/Opus and untagged files keep the
  name-based order. Tests: 33 backend checks, 23 UI checks.
- **1.2.3** - songs no longer need track numbers to play in a sensible order. The folder listing and
  the playlist now order songs by their title, ignoring an `Artist - ` prefix, so unnumbered files
  (`Zz Top - Aardvark.mp3`, `Song.mp3`) play alphabetically by song title; names that do start with a
  track number (`01 - Intro`, `1. Intro`, `CD1-03 Intro`) keep their track order and come first.
  `songKey`/`songCompare` in `src/mobile-engine.js` (mirrored in `www/app.js`) do the work; other
  file types keep their plain name order and folders stay first. Tests: 32 backend checks, 23 UI
  checks.
- **1.2.2** - background play, song order and continuous playback. The music player now builds a
  playlist from the audio files of the open folder (or search results) in natural track order
  (`02 - Song` before `10 - Song`, whatever order the files were uploaded in) and starts the next song
  when one ends, stopping on the last one. New previous / play-pause / next buttons under the progress
  bar, and the player's subtitle shows the place in the playlist ("2 of 5"). Audio keeps playing when
  the app is in the background or the screen is locked: a new `PlaybackService` runs as a
  `mediaPlayback` foreground service with a `MediaSession` and a media notification (title, artist,
  album art, previous/play-pause/next); its buttons and the lock-screen controls drive the page's
  player through `window.T2DPlayer(...)`, and `MainActivity` no longer pauses the WebView while it is
  active. New bridge calls `setPlayback(json)` / `stopPlayback()`; new permissions
  `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MEDIA_PLAYBACK`. The folder listing and search now sort
  with a plain-JS natural comparator (`naturalCompare`) instead of `localeCompare` with numeric
  options, which the phone's V8 ignores because it has no ICU data. Tests: 32 backend checks, 23 UI
  checks. The background playback on a real phone (notification, lock screen, battery behaviour) was
  not verified with this release — it was built and published without a device attached.
- **1.2.1** - fixes the app closing right after the "Starting Tele2Drive" screen on 1.2.0. The
  album-art code split song and artist words with a Unicode property-escape regex
  (`/[^\p{L}\p{N}]+/gu`), which needs ICU data the V8 build inside nodejs-mobile does not have: on the
  phone the file failed to compile (`SyntaxError: Invalid property name in character class`) and the
  engine never started. `wordsOf` in `src/covers.js` now uses an explicit separator character class
  (and treats `normalize()` as optional), and the backend tests scan the phone-side sources for
  `\p{…}` so the construct cannot come back. Verified on a real Android phone (Galaxy S23 FE, Android
  16): the app starts, shows the drive, opens a 7.2 MB 8192×6144 JPEG in the photo viewer and the
  audio player shows a looked-up album cover while a song streams. Replaces 1.2.0, which was withdrawn.
  Tests: 31 backend checks, 22 UI checks.
- **1.2.0** - photo viewer and album covers. *View photo* in the item sheet opens pictures full-screen,
  streamed inline from `/api/stream` (image MIME types, CSP header, Range support, encrypted pictures
  decrypted on the fly); swipe / arrow buttons / keys / on-screen buttons move through the images of
  the folder or search results, pinch and double-tap zoom, drag pans, the back button or X closes, the
  top-bar button downloads, and undecodable formats explain themselves and point at Download. The
  audio player now shows album art from `/api/cover`: the picture embedded in MP3 (ID3v2) / FLAC tags
  first, otherwise an online lookup by artist/title (iTunes Search, Deezer fallback) with the query
  taken from tags or the file name (`Artist - Title.mp3`), cached on disk (misses remembered for a
  week, `refresh=1` re-checks), with the music-note icon kept as fallback. New `src/covers.js`.
  Tests: 30 backend checks, 22 UI checks.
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
  `chave-local.js`) come from that project; `src/covers.js` (album-art parsing and the online cover
  lookup) was written for this Android companion.
- This Android companion is an unofficial, separate piece of work: it is not presented as the original
  program, it is free, and it is not sold or bundled into paid packages. See [LICENSE](LICENSE) for the
  upstream terms of use (credit "Created by Xerife Tech" kept, no selling, no passing off modified
  versions as the original).
- Third-party components: [GramJS](https://github.com/gram-js/gramjs) (`telegram`, MIT),
  [nodejs-mobile](https://github.com/nodejs-mobile/nodejs-mobile) (MIT; includes Node.js, MIT),
  [qrcode](https://github.com/soldair/node-qrcode) (MIT), [big-integer](https://github.com/Yaffle/big-integer) (MIT).
- Tele2Drive and this app are not affiliated with Telegram.
