// Downloads Google's Android build tools (about 125 MB) into android/sdk and checks them against Google's published checksums.
// They come under the Android SDK License Agreement: https://developer.android.com/studio/terms . Only run this once the owner has said yes to it.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
const SDK = path.join(__dirname, "sdk"), URLS = "https://dl.google.com/android/repository/";
const FILES = [["build-tools", "build-tools_r36.1_windows.zip", 59366211, "95f048ae758dad90617975fe3f787f038b03338c"], ["platform", "platform-36_r02.zip", 65878410, "2c1a80dd4d9f7d0e6dd336ec603d9b5c55a6f576"]];
if (!process.argv.includes("--licence-accepted")) { console.log("Read the licence first, then run: node android/get-tools.js --licence-accepted"); process.exit(1); }
(async () => {
  fs.mkdirSync(SDK, { recursive: true });
  await Promise.all(FILES.map(async ([dir, name, size, sha1]) => {
    const to = path.join(SDK, dir); if (fs.existsSync(to)) return console.log(dir, "is already here");
    const b = Buffer.from(await (await fetch(URLS + name)).arrayBuffer());
    if (b.length !== size || crypto.createHash("sha1").update(b).digest("hex") !== sha1) throw new Error(name + " doesn't match Google's checksum, so I didn't use it");
    const zip = path.join(SDK, name), x = path.join(SDK, "x-" + dir); fs.writeFileSync(zip, b); fs.mkdirSync(x);
    execFileSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", zip, "-C", x]);
    fs.renameSync(path.join(x, fs.readdirSync(x)[0]), to); fs.rmdirSync(x); fs.unlinkSync(zip); console.log(dir, "ready");
  }));
})().catch(e => { console.error(e.message); process.exit(1); });
