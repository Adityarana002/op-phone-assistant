// Opens Claude's own sign-in in the browser. OP never sees the password.
const { spawnSync } = require("child_process"), { findClaude } = require("./find.js");
const c = findClaude(); if (!c) { console.log("Claude isn't installed on this laptop."); process.exit(1); }
process.exit(spawnSync(c, ["auth", "login"], { stdio: "inherit" }).status || 0);
