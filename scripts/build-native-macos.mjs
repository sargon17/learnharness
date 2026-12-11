#!/usr/bin/env node
/**
 * build-native-macos.mjs — build LearnHarness.app, the native macOS shell
 * (Cocoa + WKWebView, no Electron). Apple Silicon only.
 *
 *   npm run native:mac             web + server payload, then the app
 *   npm run native:mac -- --skip-web   reuse dist-server/standalone
 *
 * Output: dist-native/LearnHarness.app
 *
 *   Contents/MacOS/LearnHarness       native/macos/main.m (clang, ObjC ARC)
 *   Contents/Resources/bridge.js      window.lh (native/macos/bridge.js)
 *   Contents/Resources/node/node      official Node.js runtime, pinned below
 *   Contents/Resources/host/          native/host.cjs + the pure-Node shell
 *                                     modules from electron/ (renamed shell/)
 *   Contents/Resources/server/standalone   the same payload Electron ships
 *
 * Needs: Xcode command line tools (clang, codesign), network access the first
 * time (the Node tarball is cached in .cache/native-node and checked by SHA-256).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = new Set(process.argv.slice(2));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

// Same Node line as the Electron build: Electron 44.9.3 runs Node 24.22.0.
const NODE_VERSION = "24.22.0";
const NODE_TARBALL = `node-v${NODE_VERSION}-darwin-arm64.tar.xz`;
const NODE_SHA256 = "75ddfb875bbd868ebe57536f4442225f54dd10f6d2178dd439de869a5c648dc3";

const SHELL_MODULES = [
	"appearance-chrome.cjs", "chatgpt.cjs", "chatgpt-ipc.cjs", "front.cjs", "startup-messages.cjs",
	"subscription-ipc.cjs", "subscription-store.cjs", "subscriptions.cjs", "web-subscription-browser.cjs",
];

const out = path.join(root, "dist-native");
const app = path.join(out, "LearnHarness.app");
const contents = path.join(app, "Contents");
const resources = path.join(contents, "Resources");
const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { stdio: "inherit", cwd: root, ...opts });
const step = (text) => console.log(`[native:mac] ${text}`);

if (process.platform !== "darwin" || process.arch !== "arm64") {
	console.error("[native:mac] the native shell builds on Apple Silicon macOS only");
	process.exit(1);
}

// 1) Web client + server payload (the same one electron-builder ships).
const standalone = path.join(root, "dist-server", "standalone");
if (!args.has("--skip-web")) {
	step("building the web client and the server payload");
	run("npm", ["run", "build"]);
	run(process.execPath, ["scripts/build-server.mjs"]);
} else if (!fs.existsSync(path.join(standalone, "server.mjs"))) {
	console.error("[native:mac] --skip-web, but dist-server/standalone is missing");
	process.exit(1);
}

// 2) The Node runtime, cached and verified.
const cache = path.join(root, ".cache", "native-node");
const tarball = path.join(cache, NODE_TARBALL);
fs.mkdirSync(cache, { recursive: true });
if (!fs.existsSync(tarball)) {
	step(`downloading ${NODE_TARBALL}`);
	const response = await fetch(`https://nodejs.org/dist/v${NODE_VERSION}/${NODE_TARBALL}`);
	if (!response.ok) throw new Error(`Node download failed: HTTP ${response.status}`);
	fs.writeFileSync(`${tarball}.part`, Buffer.from(await response.arrayBuffer()));
	fs.renameSync(`${tarball}.part`, tarball);
}
const digest = createHash("sha256").update(fs.readFileSync(tarball)).digest("hex");
if (digest !== NODE_SHA256) {
	fs.rmSync(tarball);
	throw new Error(`Node tarball SHA-256 mismatch (${digest}); removed it, run again`);
}
const nodeDir = path.join(cache, `node-v${NODE_VERSION}-darwin-arm64`);
if (!fs.existsSync(path.join(nodeDir, "bin", "node"))) {
	run("tar", ["-xJf", tarball, "-C", cache]);
}

// 3) The bundle.
step("assembling dist-native/LearnHarness.app");
fs.rmSync(app, { recursive: true, force: true });
fs.mkdirSync(path.join(contents, "MacOS"), { recursive: true });
fs.mkdirSync(resources, { recursive: true });

step("compiling native/macos/main.m");
run("clang", [
	"-fobjc-arc", "-O2", "-Wall", "-Wextra", "-Wno-unused-parameter",
	"-arch", "arm64", "-mmacosx-version-min=14.0",
	"native/macos/main.m",
	"-framework", "Cocoa", "-framework", "WebKit",
	"-o", path.join(contents, "MacOS", "LearnHarness"),
]);
run("strip", ["-x", path.join(contents, "MacOS", "LearnHarness")]);

const plist = {
	CFBundleDevelopmentRegion: "en",
	CFBundleDisplayName: "LearnHarness",
	CFBundleExecutable: "LearnHarness",
	CFBundleIconFile: "AppIcon",
	// Not the Electron app's id: both can be installed and run side by side.
	CFBundleIdentifier: "com.learnharness.native",
	CFBundleInfoDictionaryVersion: "6.0",
	CFBundleName: "LearnHarness",
	CFBundlePackageType: "APPL",
	CFBundleShortVersionString: pkg.version,
	CFBundleVersion: pkg.version,
	LSApplicationCategoryType: "public.app-category.education",
	LSMinimumSystemVersion: "14.0",
	NSHighResolutionCapable: true,
	NSMicrophoneUsageDescription: "LearnHarness uses the microphone only for speech-to-text input into your sessions.",
	NSPrincipalClass: "NSApplication",
	NSSupportsAutomaticGraphicsSwitching: true,
};
const xml = (value) => typeof value === "boolean" ? (value ? "<true/>" : "<false/>") : `<string>${String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</string>`;
fs.writeFileSync(path.join(contents, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${Object.entries(plist).map(([k, v]) => `\t<key>${k}</key>\n\t${xml(v)}`).join("\n")}
</dict>
</plist>
`);
fs.writeFileSync(path.join(contents, "PkgInfo"), "APPL????");
fs.copyFileSync(path.join(root, "build", "icon.icns"), path.join(resources, "AppIcon.icns"));
fs.copyFileSync(path.join(root, "native", "macos", "bridge.js"), path.join(resources, "bridge.js"));

fs.mkdirSync(path.join(resources, "node"), { recursive: true });
fs.copyFileSync(path.join(nodeDir, "bin", "node"), path.join(resources, "node", "node"));
fs.chmodSync(path.join(resources, "node", "node"), 0o755);
fs.copyFileSync(path.join(nodeDir, "LICENSE"), path.join(resources, "node", "LICENSE"));

const host = path.join(resources, "host");
fs.mkdirSync(path.join(host, "native"), { recursive: true });
fs.mkdirSync(path.join(host, "shell"), { recursive: true });
fs.copyFileSync(path.join(root, "native", "host.cjs"), path.join(host, "native", "host.cjs"));
for (const name of SHELL_MODULES) fs.copyFileSync(path.join(root, "electron", name), path.join(host, "shell", name));
// chatgpt.cjs verifies ID tokens with jose (no dependencies of its own).
fs.cpSync(path.join(root, "node_modules", "jose"), path.join(host, "node_modules", "jose"), { recursive: true });

fs.mkdirSync(path.join(resources, "licenses"), { recursive: true });
fs.copyFileSync(path.join(root, "docs", "compaction-accounting.md"), path.join(resources, "licenses", "pi-compaction.md"));

step("copying the server payload");
fs.cpSync(standalone, path.join(resources, "server", "standalone"), { recursive: true, verbatimSymlinks: true });

// 4) Ad-hoc signature (local builds; Developer ID signing is not wired yet).
step("signing (ad hoc)");
run("codesign", ["--force", "--deep", "--sign", "-", app]);

const electronNamed = execFileSync("find", [app, "-iname", "*electron*"], { encoding: "utf8" }).trim();
if (electronNamed) throw new Error(`the bundle holds Electron-named files:\n${electronNamed}`);
const size = execFileSync("du", ["-sh", app], { encoding: "utf8" }).trim();
step(`done: ${size}`);
step(`open it: open "${path.relative(root, app)}"`);
