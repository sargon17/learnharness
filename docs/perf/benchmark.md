# Startup benchmark

`scripts/bench-startup.mjs` launches the real packaged Electron app several times and prints how long each startup step takes. Use it for before/after numbers when you change startup.

## Build and run

The script builds nothing. Build the app first (Linux; produces `dist/linux-unpacked`):

```sh
npm run build && node scripts/build-server.mjs && npx electron-builder --linux --dir
node scripts/bench-startup.mjs
```

Options:

- `--runs N` — launches per mode (default 5).
- `--mode cold|repeat|both` — default `both`.
- `--app <path>` — executable to launch (default `dist/linux-unpacked/learnharness`). Another build can be measured this way, for example the binary inside a macOS `.app` (`Contents/MacOS/LearnHarness`). Only Linux has been run so far.
- `--out <file>` — full JSON results (default `dist/bench-startup.json`, which is git-ignored).

Each launch uses a throwaway `--user-data-dir` under the OS temp dir and a free `--remote-debugging-port`. The app writes its data, auth file and logs under that directory, so your real profile is never touched. After each launch the script kills the app's process group (Chromium helpers and the server child) and deletes the profile.

The app opens a real window on the current desktop session. `--ozone-platform=headless` crashes the app at window creation (segfault), so it is not supported.

## Modes

- `cold` — a fresh profile for every launch: no HTTP cache, no storage.
- `repeat` — one profile reused for all launches. Each launch is listed on its own, because cache effects show from the third launch.

## Columns

All values are milliseconds from the moment the script spawns the app. The table shows each launch and the median.

| Column | Meaning |
| --- | --- |
| `serverSpawn` | The shell logs `starting server:` (just before it spawns the Next server). |
| `serverUp` | The shell logs `server up:` (its readiness poll got an answer). |
| `navStart` | The window starts navigating to the server (`performance.timeOrigin`). |
| `htmlEnd` | The first HTML response has ended. |
| `dcl` | `DOMContentLoaded` event end. |
| `load` | `load` event end. |
| `dataShown` | The last of `/api/graph`, `/api/graph/costs` and `/api/chats` has finished (home screen data). |
| `rssMB` | Sum of RSS of the app process and all its descendants, read after `dataShown`. |

## Method and limits

- Log lines are timed when they arrive on the app's stdout, not from their own timestamps.
- Page timings come from the page's Performance API over CDP (`puppeteer-core`). They are converted with `performance.timeOrigin`, so attaching late loses nothing. Wall clock is used on both sides.
- `dataShown` is when the API responses finish (resource timing `responseEnd`), not when React paints the result.
- `rssMB` adds RSS per process, so memory shared between Chromium processes counts more than once. Use it to compare runs, not as an absolute figure.
- Runs are sequential on one machine. Other load, the GPU and the compositor change the numbers; compare only runs from the same machine in the same state.
- The window is shown on screen, so compositor cost is included. The server child shares the app's environment, so it still reads `HOME`.
- `repeat` reuses the profile directory only. The app, server and OS file cache are warm from launch 2 in both modes.

## Baseline

Date 2026-12-04, commit `a762701`. Linux, AMD Ryzen 5 PRO 4650GE (12 threads), Node 22.23.3 (runs the script), Electron 44.9.3, Wayland session. 5 launches per mode, median of each column, milliseconds.

| Mode | serverSpawn | serverUp | navStart | htmlEnd | dcl | load | dataShown | rssMB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cold | 261 | 1620 | 1710 | 1758 | 1816 | 2151 | 2386 | 1038 |
| repeat | 263 | 1633 | 1720 | 1762 | 1818 | 2134 | 2395 | 1022 |

The five `repeat` launches (`dataShown`: 2382, 2448, 2395, 2385, 2429) show no cache effect. This is expected today: the shell picks a new random port on every launch (`freePort()` in `electron/main.cjs`), so the page origin changes and Chromium's HTTP cache and V8 code cache never match a previous launch. The `repeat` rows should improve once the origin is stable. Reading the table: about 1.4 s passes between `serverSpawn` and `serverUp`, then about 0.7 s more until the home data is shown.
