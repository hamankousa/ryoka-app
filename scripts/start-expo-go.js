const { spawn, execFileSync } = require("node:child_process");

const MODES = ["lan", "tunnel", "tailscale"];
const mode = MODES.includes(process.argv[2]) ? process.argv[2] : "lan";
const npxCommand = "npx";
const childEnv = { ...process.env };
let expoArgs = ["expo", "start", "--go", mode === "tunnel" ? "--tunnel" : "--lan"];

if (mode === "tunnel") {
  // Expo CLI's tunnel startup tries ADB reverse. Some environments expose
  // non-emulator devices as emulator-like IDs and startup crashes there.
  // For iOS Expo Go, Android SDK is not needed, so skip ADB detection.
  childEnv.ANDROID_HOME = "C:\\__expo_skip_adb_reverse__";
  childEnv.ANDROID_SDK_ROOT = "C:\\__expo_skip_adb_reverse__";
}

if (mode === "tailscale") {
  // Serve to phones on the same tailnet. The QR code / exp:// URL uses this
  // machine's Tailscale address.
  let host = process.env.REACT_NATIVE_PACKAGER_HOSTNAME;
  if (!host) {
    try {
      host = execFileSync("tailscale", ["ip", "-4"], { encoding: "utf8" }).trim().split("\n")[0];
    } catch {
      console.error("Could not read the Tailscale address. Set REACT_NATIVE_PACKAGER_HOSTNAME.");
      process.exit(1);
    }
  }
  childEnv.REACT_NATIVE_PACKAGER_HOSTNAME = host;
  const port = process.env.EXPO_GO_PORT || "3002";
  expoArgs = ["expo", "start", "--go", "--port", port];
  if (!childEnv.EXPO_TOKEN) {
    // Without an Expo sign-in, serve unsigned and without the account / EAS
    // link (see app.config.js). Newer Expo Go builds may still refuse this;
    // then set EXPO_TOKEN (an access token from expo.dev) or run npx expo login.
    childEnv.EXPO_GO_ANONYMOUS = "1";
    expoArgs.push("--offline");
  }
  console.log(`Expo Go URL: exp://${host}:${port}`);
}

const child = spawn(npxCommand, expoArgs, {
  stdio: "inherit",
  env: childEnv,
  shell: process.platform === "win32",
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
