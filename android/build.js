// Builds out/op.apk without Gradle: node android/build.js [--bump]
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
const A = __dirname, SDK = path.join(A, "sdk"), T = path.join(A, "tmp"), OUT = path.join(A, "out"), PRIV = path.join(A, "..", "private");
const JDK = process.env.JAVA_HOME || fs.readdirSync("C:/Program Files/Java").filter(n => /^jdk/.test(n)).map(n => "C:/Program Files/Java/" + n).pop();
const BT = path.join(SDK, "build-tools"), JAR = path.join(SDK, "platform", "android.jar");
if (!fs.existsSync(JAR)) { console.error("The Android build tools aren't here yet: run node android/get-tools.js"); process.exit(1); }
const run = (exe, args) => execFileSync(exe, args, { stdio: ["ignore", "pipe", "inherit"], windowsHide: true }).toString();
const java = n => path.join(JDK, "bin", n + ".exe"), walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const V = JSON.parse(fs.readFileSync(path.join(A, "version.json"))); if (process.argv.includes("--bump")) { V.code++; V.name = "1." + (V.code - 1); }
fs.rmSync(T, { recursive: true, force: true }); for (const d of [T, T + "/classes", T + "/gen", T + "/dex", OUT, PRIV]) fs.mkdirSync(d, { recursive: true });

run(path.join(BT, "aapt2.exe"), ["compile", "--dir", path.join(A, "res"), "-o", T + "/res.zip"]);
run(path.join(BT, "aapt2.exe"), ["link", "-I", JAR, "--manifest", path.join(A, "AndroidManifest.xml"), "--java", T + "/gen", "--min-sdk-version", "29", "--target-sdk-version", "35", "--version-code", String(V.code), "--version-name", V.name, "-o", T + "/a.apk", T + "/res.zip"]);
run(java("javac"), ["--release", "11", "-Xlint:-options", "-encoding", "UTF-8", "-classpath", JAR, "-d", T + "/classes", ...walk(path.join(A, "src")), ...walk(T + "/gen")]);
run(java("java"), ["-cp", path.join(BT, "lib", "d8.jar"), "com.android.tools.r8.D8", "--release", "--min-api", "29", "--lib", JAR, "--output", T + "/dex", ...walk(T + "/classes")]);
run(java("jar"), ["--update", "--no-manifest", "--file", T + "/a.apk", "-C", T + "/dex", "classes.dex"]);
run(path.join(BT, "zipalign.exe"), ["-f", "-p", "4", T + "/a.apk", T + "/b.apk"]);

// The same signing key must be used every time, or the phone refuses the update.
const ks = path.join(PRIV, "sign.p12"), pw = path.join(PRIV, "sign.txt");
if (!fs.existsSync(ks)) { fs.writeFileSync(pw, crypto.randomBytes(24).toString("hex")); run(java("keytool"), ["-genkeypair", "-keystore", ks, "-storetype", "PKCS12", "-storepass:file", pw, "-alias", "op", "-keyalg", "RSA", "-keysize", "3072", "-validity", "12000", "-dname", "CN=OP"]); }
run(java("java"), ["-jar", path.join(BT, "lib", "apksigner.jar"), "sign", "--ks", ks, "--ks-pass", "file:" + pw, "--out", T + "/op.apk", T + "/b.apk"]);
console.log(run(java("java"), ["-jar", path.join(BT, "lib", "apksigner.jar"), "verify", "--verbose", T + "/op.apk"]).split("\n").slice(0, 5).join("\n"));
run(path.join(BT, "zipalign.exe"), ["-c", "-p", "4", T + "/op.apk"]);
fs.copyFileSync(T + "/op.apk", path.join(OUT, "op.apk")); fs.writeFileSync(path.join(A, "version.json"), JSON.stringify(V) + "\n"); fs.rmSync(T, { recursive: true, force: true });
console.log("Built android/out/op.apk, version " + V.name + " (" + V.code + "), " + Math.round(fs.statSync(path.join(OUT, "op.apk")).size / 1024) + " KB");
