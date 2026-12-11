# Mission: native macOS shell for LearnHarness (no Electron)

Branch `native-macos-shell` from `perf` (adaabfb) in the fork `sargon17/learnharness`.
Design and limits: [`native/README.md`](native/README.md).

## Result in short

- `npm run native:mac` builds `dist-native/LearnHarness.app`: Objective-C Cocoa +
  one `WKWebView`, the official Node.js 24.22.0 binary, and the same server
  payload as the Electron build. Nothing named Electron is inside.
- Choice: **plain Objective-C + bundled Node, no `scriptc`.** The non-Cocoa shell
  logic already exists as pure-Node modules in `electron/`; the native app runs
  them unchanged in a small Node "host". `scriptc` is not installed here, and
  N3 Code's `libnode` launcher needs a Node build from source. Details in the README.
- Updates: **stubbed, not Sparkle.** `getUpdateState()` returns `disabled`;
  "Check for Updates…" opens Settings → General. Sparkle needs an appcast and
  EdDSA keys that the release pipeline does not make.
- Electron stays the Windows/Linux target; `electron/` and `electron-builder.yml`
  are kept. Shared code changes: `electron/front.cjs` takes an optional
  `apiHeaders` hook (Electron does not pass it), and `components/sidebar.tsx`
  also detects the `LearnHarnessNative` user agent.

## Build

```sh
npm ci && npm run plugins:setup    # once per fresh checkout
npm run native:mac
```

Output tail (final clean build, this branch):

```
[build-server] 139 packages in the runtime closure of 9 externals
[build-server] server payload ready: ~/code/learnharness-native/dist-server/standalone
[native:mac] assembling dist-native/LearnHarness.app
[native:mac] compiling native/macos/main.m
[native:mac] copying the server payload
[native:mac] signing (ad hoc)
~/code/learnharness-native/dist-native/LearnHarness.app: replacing existing signature
[native:mac] done: 284M	~/code/learnharness-native/dist-native/LearnHarness.app
[native:mac] open it: open "dist-native/LearnHarness.app"
```

App bundle: `dist-native/LearnHarness.app` (in this checkout:
`~/code/learnharness-native/dist-native/LearnHarness.app`).

```
$ find dist-native/LearnHarness.app -iname '*electron*'
$                                    # no output
$ codesign --verify --deep dist-native/LearnHarness.app && echo codesign-ok
codesign-ok
```

The build script also fails if `find` returns anything.

## Screenshots

All from the native app. Test data: a fresh data folder and a local
OpenAI-compatible mock model (no real provider key was used). The two
open-panel shots have the panel's sidebar and file list painted over: they
showed private file and volume names from this Mac.

| | Dark | Light (Ivory theme) |
|---|---|---|
| Main screen | ![](docs/native/shots/native-dark-main.png) | ![](docs/native/shots/native-light-main.png) |
| Lesson in progress (reply streaming) | ![](docs/native/shots/native-dark-chat.png) | ![](docs/native/shots/native-light-chat.png) |
| Attachment picker (native sheet) | ![](docs/native/shots/native-dark-attachment-picker.png) | ![](docs/native/shots/native-light-attachment-picker.png) |
| Subscription sign-in window | ![](docs/native/shots/native-dark-signin.png) GitHub Copilot | ![](docs/native/shots/native-light-signin.png) ChatGPT |
| Startup message | — | ![](docs/native/shots/native-light-startup-message.png) |

## Electron IPC → native replacement

"Tested" means I drove the native app (agent-desktop, accessibility actions)
and saw the result. "Not verified" is said plainly.

| Electron channel / feature | Native replacement | How tested |
|---|---|---|
| server child spawn + kill (`spawnServer`, `killServer`) | `native/host.cjs` spawns `server.mjs` with the same env and Node IPC; the app supervises the host over a socket on fd 3 | Launch: server listens (log). Quit: all 3 processes gone. `kill -9` of the app: host sees the socket close, stops the server (log, `pgrep`). Window close: app, host, server stay. |
| app origin (`front.cjs`) | same module in the host, port 43128 | SPA loads at once; `/api` forwards; SSE chat stream works. |
| `x-learnharness-desktop` header (`desktop-api.cjs`, `onBeforeSendHeaders`) | per-launch `HttpOnly; SameSite=Strict` cookie, swapped for the secret header by the host proxy (`apiHeaders` hook) | Chat and settings work in the app. `curl` without cookie, with a wrong cookie, and with a forged header: all `403 Desktop API access requires the trusted LearnHarness window.` New unit test in `tests/electron-front.test.ts`. |
| `lh:startup-message:take` / `:dismiss` | host runs `startup-messages.cjs` unchanged; the app feeds it focus/blur/key/mouse/navigation events of the first window | The 0.8.0 announcement appeared on launch; Close wrote `["release-v0.8.0"]` to the dismissal file. |
| `lh:attachment:pick` ("folder") | `NSOpenPanel` sheet, directories only | Folder → sheet → Open: the composer got the `sample-course` folder chip. Cancel: draft kept. |
| `getPathForFile` (`webUtils`) | the app reports paths of files it hands to the page (open panel, drag and drop); `bridge.js` looks a `File` up by name + size | Files → sheet → `binary-search.md`: chip inserted (insertion needs a resolved path). Drag and drop: **not verified** (needs a physical drag). |
| `lh:chatgpt:control`, `lh:chatgpt:changed` | host `chatGPTControl`; changes come back as `lh:chatgpt:changed` events | Settings → ChatGPT Connect → consent → native sign-in window on auth.openai.com; Cancel. Full sign-in **not done** (needs the user's account). |
| `lh:subscriptions:control`, `lh:subscriptions:changed` | host `subscriptionControl`; changes as events | Provider list rendered; GitHub Copilot: consent → enterprise prompt → "Open browser" → sign-in window on github.com; Cancel. The UI stepping through states shows the change events arrive. Full sign-in **not done**. |
| provider pages (`shell.openExternal` in sign-in flows) | `LHSignInWindow`: child window, own `WKWebView`, persistent separate store (`WKWebsiteDataStore dataStoreForIdentifier:`), address line, "Open in Browser"; closes itself after a loopback OAuth callback | Both sign-in windows above. Cookie persistence across relaunch **not verified** (no account signed in). |
| `lh:subscriptions:web-browser` (dev only) | host `openWebSubscriptionBrowser` → sign-in window | **Not verified** (dev mode only, needs `LH_DEV_URL`). |
| `lh:appearance` + `nativeTheme` + window background | `NSApp.appearance`, window and under-page colour, traffic-light relayout | Live Default → Ivory → Default; relaunch in Ivory starts light. Bug found and fixed: AppKit reset the title bar on appearance change and the lights went off the top. |
| title bar `hiddenInset`, lights at {16, 22.5} | full-size content view, transparent title bar, lights repositioned on every title-bar frame change | Screenshots in both themes and at zoom 1.25. |
| `.lh-drag` (`-webkit-app-region`) | `bridge.js` mousedown on `.lh-drag` (not a control) → `performWindowDragWithEvent` | **Not verified** (needs a physical mouse drag). |
| `lh:zoom`, `lh:zoom:get`, ⌘±/⌘0 ladder | `WKWebView.pageZoom` with the same ladder, pushed as `lh:zoom` | View → Zoom In ×2, Actual Size: UI scales, logo gutter stays clear of the lights. |
| `lh:expand-window` | widen to 928 px, top-left fixed | **Not verified**: a window manager on this Mac (Rectangle is running) puts every new window back to 1724×1115, so I could not make the window narrow. |
| `lh:update-status`, `lh:update:get`, `lh:update:check`, `lh:update-install`, menu "Check for Updates…", `lh:open-settings` | stub: status `disabled`; menu opens Settings → General | Menu click: Settings → General shows "Version 0.7.0" and Release notes, no Check button. |
| `window.open` / `will-navigate` → `openExternalLink` | navigation and UI delegates: other origins and new windows go to the default browser (http, https, mailto only) | Release notes link opened in the default browser; no new app window. |
| permission handler (media, clipboard) | `requestMediaCapturePermission` granted only for the app origin | **Not verified** (dictation needs a Deepgram key and the microphone). |
| app menu (Edit roles, View, Window) | `NSMenu` | Menus present; Zoom, Close and Check for Updates clicked. |
| downloads (Electron default) | `WKDownload` to `~/Downloads` | **Not verified**. |
| `--browser-service` (Electron's Chromium for demos) | none; the server falls back to system Chrome / `CHROME_PATH` | **Not verified**. |
| plugins open-folder | no such IPC channel exists on `perf` (`git grep`); nothing to port | — |

## Measurements (same commit, Electron vs native)

Electron build: `npx electron-builder --mac --arm64 --dir -c.mac.notarize=false
-c.mac.identity=null` then `codesign --force --deep --sign -` (both apps ad hoc
signed). Both apps started through LaunchServices with a fake home
(`open -n --env CFFIXED_USER_HOME=…`) holding the same configured data, so no
run touched the user's real data. Mock model: local OpenAI-compatible server,
170-word streamed reply. Harness: `native/bench/measure.py` (+ `window-probe.swift`,
`cdp-insert.mjs`). MacBook Pro (Mac15,6, Apple M3 Pro), macOS 27.0.1.

| Metric | Electron | Native | Change |
|---|---|---|---|
| App bundle on disk (`du -sk`) | 429.1 MB | 284.0 MB | −34% |
| RSS, all app processes, 10 s after launch | 702.3 MB | 601.4 MB | −14% |
| phys_footprint (Activity Monitor "Memory"), same moment | 371.7 MB | 333.5 MB | −10% |
| RSS after opening a lesson and one streamed reply | 729.3 MB | 752.4 MB | +3% |
| phys_footprint after that | 399.1 MB | 445.5 MB | +12% |
| First app window on screen (`open` → window, 5 ms poll) | 631 ms | 737 ms | +106 ms |
| Composer in the accessibility tree (`open` → "What do you want to learn?") | 3104 ms | 3048 ms | −56 ms (within probe noise) |

Memory: medians of runs 2–5 of 5 (run 1 was an outlier for both apps: one
probe timeout for Electron, a 47 s launch for native; raw values below).
Launch: medians of 7 runs, after one discarded warm-up each. "Cold" here means
a fresh data folder and cleared web caches, not a purged OS file cache (that
needs `sudo purge`).

Read these honestly:

- Size is the clear win: no Chromium framework (240 MB in the Electron bundle); the Node binary is 128 MB.
- Memory is lower at launch but higher after use. WebKit's WebContent process
  grows to about 275–300 MB RSS during a chat, and the native app runs two Node
  processes (host about 115 MB, server about 193 MB RSS) where Electron runs the
  shell logic inside its main process. Merging the host into the server, or
  slimming the host, is the obvious next step.
- The window shows about 0.1 s later: the app waits for the Node host (about
  300–500 ms) before it makes the window, and shows it at the first page load
  instead of the first paint. The composer-ready probe cannot separate the two
  apps: each accessibility poll costs 100–250 ms and the result is about 3 s
  for both.

Per-process RSS after use (one run):

- Electron: main 209.6, renderer 203.1, server child 143.3, GPU helper 117.7, network helper 53.3 MB.
- Native: WebKit WebContent 275.4, server `node` 193.0, host `node` 115.8, app 102.3, WebKit GPU 43.9, WebKit Networking 29.3 MB.

Commands:

```sh
# memory (5 runs + 1 warm-up each, interleaved)
python3 native/bench/measure.py --electron dist/mac-arm64/LearnHarness.app \
  --native dist-native/LearnHarness.app --template <fake-home> \
  --mock-log <mock.log> --runs 5 --out bench.json
# launch (7 runs + 1 warm-up each)
swiftc -O native/bench/window-probe.swift -o window-probe
python3 native/bench/measure.py --launch-only --probe ./window-probe \
  --electron dist/mac-arm64/LearnHarness.app --native dist-native/LearnHarness.app \
  --template <fake-home> --runs 7 --out launch.json
du -sk dist/mac-arm64/LearnHarness.app dist-native/LearnHarness.app
```

Raw memory runs (MB; RSS launch → used, footprint launch → used):

```
electron 1  655.5 → 655.5   278.3 → 278.3   (composer probe timed out; message not sent)
electron 2  702.7 → 731.6   365.0 → 394.9
electron 3  699.2 → 727.0   371.4 → 399.1
electron 4  712.0 → 741.2   372.9 → 402.4
electron 5  701.8 → 660.8   371.9 → 399.0
native   1  356.5 → 558.6   303.9 → 400.2   (47 s launch)
native   2  600.5 → 781.0   343.2 → 417.2
native   3  600.5 → 759.7   327.4 → 458.2
native   4  611.0 → 745.1   331.6 → 452.5
native   5  602.2 → 616.3   335.4 → 438.4
```

Raw launch runs (window ms / composer ms): Electron 612/2990, 688/3104,
584/3037, 687/3173, 631/3116, 581/3012, 688/3124; native 732/3076, 749/3074,
811/3117, 737/3035, 751/3048, 664/2956, 663/2975.

## Checks run

- `npm run typecheck`: clean (after excluding `dist-native` and `.cache`).
- `npx eslint .`: clean.
- `tsx --test` on `electron-front`, `desktop-api`, `appearance-chrome`,
  `render-sidebar`, `desktop-platform`, `desktop-payload`: 68 pass, 0 fail.
- The full `npm test` suite and the Electron e2e suite were **not run**.
- The Electron build was **not** started as a user would (only by the benchmark).

## Not done or not verified

- Sparkle / real updates (stub only).
- Developer ID signing, notarization, DMG; Liquid Glass `Assets.car` icon.
- Not verified: drag and drop paths, window drag from header bands,
  `expand-window`, downloads, microphone permission, dev-mode web sign-in,
  sign-in cookie persistence, the demo browser service (system Chrome fallback),
  a complete ChatGPT or Copilot sign-in.
- Native app identity differs on purpose: bundle id `com.learnharness.native`,
  data in `~/Library/Application Support/LearnHarness-Native`, port 43128.

## PR

See the PR description for the URL and head SHA (they change with this file).
