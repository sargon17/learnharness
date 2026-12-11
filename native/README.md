# Native macOS shell (no Electron)

An additional macOS target for LearnHarness: a Cocoa app with one `WKWebView`,
in the style of [N3 Code](https://github.com/jasonkneen/n3code). The Electron
build stays as it is and is still the Windows and Linux target.

```sh
npm ci && npm run plugins:setup   # once per checkout
npm run native:mac                # web client + server payload + LearnHarness.app
open dist-native/LearnHarness.app
```

`npm run native:mac -- --skip-web` reuses an existing `dist-server/standalone`.
Requirements: Apple Silicon, macOS 14 or later, Xcode command line tools
(`clang`, `strip`, `codesign`). The first build downloads the official Node.js
runtime (pinned version and SHA-256 in `scripts/build-native-macos.mjs`) into
`.cache/native-node/`.

## Why not `scriptc` and libnode

N3 Code links its Cocoa shell against a static core that Vercel's `scriptc`
compiles from TypeScript, and starts its server through a launcher that
`dlopen`s an embedded `libnode`. For LearnHarness that buys little:

- The shell logic that is not Cocoa (ChatGPT and subscription sign-in,
  startup messages, the app origin proxy) already exists as pure-Node CommonJS
  in `electron/`. Running it in Node reuses it unchanged; porting it to
  `scriptc` would fork it.
- Official Node.js releases ship no `libnode`. A `libnode` build means
  building Node from source for every upgrade.
- `scriptc` is not installed on the build Mac and is not needed by anything else.

So the shell is plain Objective-C (`native/macos/main.m`, about 1,150 lines) and
the app bundles the official `node` binary, the same Node line as Electron 44
(24.22.0), so the server and its N-API modules (`@resvg/resvg-js`,
`@napi-rs/canvas`) run as they do under Electron.

## Architecture

```
LearnHarness.app/Contents
├── MacOS/LearnHarness        Cocoa: window, menus, WKWebView, dialogs, sign-in windows
└── Resources
    ├── bridge.js             window.lh, injected at document start (main frame only)
    ├── node/node             Node.js 24.22.0 (official darwin-arm64 binary)
    ├── host/native/host.cjs  the Node half of electron/main.cjs
    ├── host/shell/*.cjs      electron/{chatgpt,subscriptions,front,startup-messages,…}.cjs, unchanged
    └── server/standalone     the same server payload electron-builder ships
```

Processes: the app, `node host.cjs`, `node server.mjs`, and WebKit's own XPC
helpers (WebContent, Networking, GPU). The app and the host talk over one Unix
socket on fd 3 (newline-delimited JSON). The host talks to the server over
inherited Node IPC, exactly as Electron's main process does. If the app dies,
the socket closes and the host stops the server and exits.

### Desktop API capability

Electron adds the `x-learnharness-desktop` header to every `/api` request from
the trusted window in the browser process. WKWebView has no per-request hook.
The native shell sets a per-launch `HttpOnly; SameSite=Strict` cookie for the
app origin before the first load; the front proxy in the host drops any
header the page sent, and swaps a valid cookie (with `Sec-Fetch-Site` absent
or `same-origin`) for the server's secret header. The server is unchanged. A
page in another browser has no cookie and gets the same refusal as before.

### `window.lh`

`native/macos/bridge.js` exposes the same API as `electron/preload.cjs`. Calls
go to one `WKScriptMessageHandlerWithReply`; the app accepts them only from
the main frame of the app window at the exact app origin (Electron's
`trustedSender`). Events (`lh:zoom`, `lh:chatgpt:changed`, …) come back through
`evaluateJavaScript`.

Two Chromium-only renderer features have stand-ins:

- `getPathForFile(file)`: WebKit gives the page no paths. The app reports the
  paths of the files it hands to the page (open panel, drag and drop) before
  the page receives them; `getPathForFile` looks a `File` up by name and size.
- `-webkit-app-region: drag`: a mouse-down on an `.lh-drag` band that is not
  on a control asks the app to drag the window (`performWindowDragWithEvent`);
  a double click zooms or minimizes per the system setting.

The SPA detects the native shell by its user agent (`LearnHarnessNative`), next
to `Electron` (`components/sidebar.tsx`), so the desktop chrome CSS applies.

## Differences from the Electron shell

- **Updates are not wired.** `getUpdateState()` reports `disabled`, so
  Settings → General shows the version and release-notes link without the
  Check button, and "Check for Updates…" opens Settings → General only. Sparkle needs a signed appcast feed and EdDSA keys that the release
  pipeline does not make yet; electron-updater's `latest-mac.yml` + zip feed
  cannot drive it.
- **Demo browser service.** Electron serves demos with its own Chromium
  (`--browser-service`). There is no Chromium in the native app, so the server
  uses its existing fallback: system Chrome or `CHROME_PATH`.
- **Separate identity.** Bundle id `com.learnharness.native`, data in
  `~/Library/Application Support/LearnHarness-Native`, app origin
  `http://127.0.0.1:43128`. The Electron app (43127, `LearnHarness`) can run
  beside it. Set `LH_USER_DATA` to use another data folder.
- **Signing.** Ad hoc only; no Developer ID signature, notarization or DMG yet.
- **Icon.** `build/icon.icns`; the layered Liquid Glass `Assets.car` that
  `electron-builder` compiles with `actool` is not made.
- **DevTools.** The web view is inspectable: Safari → Develop → LearnHarness.
- **Dev mode.** The host supports `LH_DEV_URL` (no server, web subscription
  transport), but there is no `npm run` entry for a native dev shell.

## Logs

`~/Library/Application Support/LearnHarness-Native/logs/main.log` (app) and
`host.log` (host and server output).

## Measuring

`native/bench/measure.py` compares an Electron build and the native build of
the same commit (bundle size, RSS of all app processes, launch time). See the
docstring and `MISSION.md` in the repository root.
