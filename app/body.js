"use strict";
/* OP's body: a cloud of dots on springs that takes the shape of what OP is doing.
   app.js calls Body.set(state) and Body.place(); if this file ever fails, the rest of the app still works.
   States: ready, listen, plan, work, ask, talk, done, off. Colours come from --mood in style.css. */
{
  const N = 2400, E = 260, TAU = Math.PI * 2, $ = id => document.getElementById(id), mix = (a, b, k) => a + (b - a) * k, clamp = (v, m) => Math.max(-m, Math.min(m, v));
  const cv = $("body"), still = matchMedia("(prefers-reduced-motion:reduce)");
  /* P where each dot is, V its speed, T where it wants to be, R its fixed luck, O what the graphics chip gets. The first E dots are the eyes. */
  const P = new Float32Array(N * 3), V = new Float32Array(N * 3), T = new Float32Array(N * 3), R = new Float32Array(N * 3), O = new Float32Array(N * 5), G = [0, 0, 0, 1, 1];
  for (let i = 0; i < N * 3; i++) { R[i] = Math.random(); P[i] = (R[i] - .5) * 3; }
  let s = "ready", small = false, voiceAt = 0, loud = 0, kick = 0;
  let w = 1, h = 1, dpr = 1, cx = 0, cy = 0, cz = 0, tx = 0, ty = 0, tz = 0, col = [.8, .88, 1], want = col, light = false;
  let blink = 0, nextBlink = 2, lid = 1, gx = 0, gy = 0, px = .5, py = .5, touch = null, last = 0, owed = 0, raf = 0;

  /* Angles that never change are worked out once here, so each frame costs less. */
  const RING = 84, BY = new Float32Array(N), BQ = new Float32Array(N), BC = new Float32Array(N), BS = new Float32Array(N), KC = new Float32Array(N), KS = new Float32Array(N), TC = new Float32Array(N), TS = new Float32Array(N), LV = new Float32Array(RING);
  for (let i = 0; i < N; i++) {
    /* Dots are dealt out all over the ball in turn, so the small OP, which uses only the first 900, is still whole. */
    const n = (Math.max(i, E) - E) * 1323 % (N - E), a = R[i * 3], k = Math.floor(a * RING) / RING * TAU; BY[i] = 1 - 2 * (n + .5) / (N - E); BQ[i] = Math.sqrt(1 - BY[i] ** 2); BC[i] = Math.cos(n * 2.39996); BS[i] = Math.sin(n * 2.39996); KC[i] = Math.cos(k); KS[i] = Math.sin(k); TC[i] = Math.cos(k + a); TS[i] = Math.sin(k + a);
  }
  let rc = 1, rs = 0;

  /* ---- shapes. Units: 1 is about half the space OP has; y points down. ---- */
  const lens = [];
  function along(p, u) {
    let L = lens.find(x => x[0] === p); if (!L) { const d = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1])); lens.push(L = [p, d, d.reduce((a, b) => a + b, 0)]); }
    u *= L[2]; for (let i = 0; i < L[1].length; i++) { if (u <= L[1][i] || i === L[1].length - 1) { const k = u / L[1][i]; return [mix(p[i][0], p[i + 1][0], k), mix(p[i][1], p[i + 1][1], k)]; } u -= L[1][i]; }
  }
  const TICK = [[-.62, .04], [-.18, .48], [.68, -.5]], LAPTOP = [[-.86, -.68], [.86, -.68], [.86, .4], [-.86, .4], [-.86, -.68]];
  const flat = (x, y, size, alpha) => { G[0] = x; G[1] = y; G[2] = 0; G[3] = size; G[4] = alpha; };
  function ball(i, u, t, r, wob = .045) {
    const y = BY[i], q = BQ[i], X = (BC[i] * rc - BS[i] * rs) * q, Z = (BS[i] * rc + BC[i] * rs) * q, k = r * (1 + wob * Math.sin(t * 1.3 + y * 4 + X * 2)); let al = .3 + .25 * (Z + 1);
    if (Z > 0) { const ex = Math.abs(X * k - gx * .5) - .25, ey = y * k - gy * .5 + .05; if (ex * ex / .022 + ey * ey / .085 < 1) al *= .12; }
    G[0] = X * k; G[1] = y * k; G[2] = Z; G[3] = .8 + .55 * Z; G[4] = al;
  }
  function eye(i, a, b) {
    const side = i % 2 ? 1 : -1, sc = s === "work" ? .72 : s === "plan" ? .6 : s === "ask" ? 1.12 : 1, tall = (s === "listen" ? .25 : s === "work" ? .16 : s === "off" ? .022 : .2) * (s === "off" ? 1 : lid) * sc, up = a * 2 - 1;
    let x = side * .25 * sc + (b * 2 - 1) * Math.sqrt(1 - up ** 4) * .062 * sc + gx, y = up * tall - .05 * sc + gy;
    if (s === "talk") y -= .045 * Math.cos((x - gx - side * .25) * 22); // smiling
    if (s === "ask") [x, y] = [x - y * .13, y + x * .13];                    // head to one side
    if (s === "work") y -= .27;
    G[0] = x; G[1] = y; G[2] = 1; G[3] = 1.25; G[4] = s === "off" ? .7 : 1;
  }
  function shape(i, t) {
    const a = R[i * 3], b = R[i * 3 + 1], c = R[i * 3 + 2], d = R[(i * 3 + 5) % (N * 3)], u = (i - E) / (N - E);
    if (i < E && s !== "done") return eye(i, a, b);
    if (s === "done") { if (c < .72 || i < E) { const p = along(TICK, a); return flat(p[0] + (b - .5) * .16, p[1] + (d - .5) * .16, 1.15, .95); } const an = a * TAU + t * .15, q = .98 + (b - .5) * .05; return flat(Math.cos(an) * q, Math.sin(an) * q, .8, .5); }
    if (s === "listen" || s === "talk") {
      if (c < .6) return ball(i, u, t, s === "talk" ? .66 + loud * .05 * Math.sin(t * 9) : .64);
      const k = Math.floor(a * RING);
      if (s === "talk") { const f = Math.floor(b * 3), q = .8 + f * .1 + loud * .045 * Math.sin(k * .45 + t * 6 - f * 1.3); return flat(TC[i] * q, TS[i] * q, 1, .85 - f * .22); }
      const q = .77 + b * (.035 + (.025 + .32 * loud) * LV[k]); return flat(KC[i] * q, KS[i] * q, 1, .85 - b * .35);
    }
    if (s === "plan") {
      if (c < .4) return ball(i, u, t, .44);
      const q = .56 + .5 * Math.pow(b, .8), an = (i % 2) * Math.PI + q * 5.2 + (a - .5) * 1.15 - t * 1.5, X = Math.cos(an) * q, z = Math.sin(an), Y = z * q * .42; return flat(X * .95 - Y * .3, X * .3 + Y * .95, 1 + .35 * z, (.62 + .3 * z) * (z < 0 && Math.hypot(X, Y) < .44 ? .1 : 1));
    }
    if (s === "work") {
      if (c < .36) { const p = along(LAPTOP, a); return flat(p[0] + (b - .5) * .04, p[1] + (d - .5) * .04, 1, .9); }
      if (c < .52) return flat((a * 2 - 1) * 1.1, .53 + (b - .5) * .09, 1, .85);
      if (c < .62) { const g = Math.sqrt(a); return flat(mix(-.78, .62, px) + g * b * .24, mix(-.2, .2, py) + g * mix(.32, .2, b), 1.3, 1); }
      const m = Math.floor(a * 25), n = Math.floor(b * 14); return flat(mix(-.76, .76, (m + .5) / 25), mix(-.58, .3, (n + .5) / 14), .65, .16 + .12 * Math.sin(t * 2 + (m * 14 + n) * .7));
    }
    if (s === "ask") { if (c < .74) return ball(i, u, t, .7); const f = (t * .42 + (i % 2) / 2) % 1, an = a * TAU, q = .76 + f * .34; return flat(Math.cos(an) * q, Math.sin(an) * q, 1, (1 - f) * .85); }
    ball(i, u, s === "off" ? t * .3 : t, s === "off" ? .7 : .82); if (s === "off") G[4] *= .55;
  }

  /* ---- movement ---- */
  function aim(t) {
    if (t > nextBlink) { blink = t; nextBlink = t + 2.4 + Math.random() * 3; } lid = mix(lid, t - blink < .12 ? .1 : 1, .5);
    loud = mix(loud, s === "talk" ? 1 : performance.now() - voiceAt < 700 ? 1 : 0, .15);
    px = mix(px, .5 + .42 * Math.sin(Math.floor(t / 1.6) * 2.4), .07); py = mix(py, .5 + .45 * Math.sin(Math.floor(t / 1.6) * 4.1), .07); // the pointer hops from spot to spot
    const to = touch ? [(touch[0] - cx) / cz * .12, (touch[1] - cy) / cz * .12] : s === "work" ? [(px - .5) * .5, (py - .5) * .3] : s === "plan" ? [Math.sin(t * 1.8) * .1, -.05] : s === "off" ? [0, .08] : [Math.sin(t * .45) * .07, Math.sin(t * .31) * .03];
    gx = mix(gx, clamp(to[0], .2), .12); gy = mix(gy, clamp(to[1], .16), .12);
    const spin = (s === "off" ? t * .3 : t) * .28, M = few(); rc = Math.cos(spin); rs = Math.sin(spin); if (s === "listen") for (let k = 0; k < RING; k++) LV[k] = Math.abs(Math.sin(k * .9 + t * 5) * Math.cos(k * .37 - t * 3.1));
    for (let i = 0, j = 0; i < M; i++, j += 3) { shape(i, t); T[j] = G[0]; T[j + 1] = G[1]; T[j + 2] = G[2]; O[i * 5 + 2] = G[3]; O[i * 5 + 3] = mix(O[i * 5 + 3], G[4], .16); }
  }
  const few = () => small && cz < 40 ? 900 : N;
  function move() {
    const M = few();
    const X = touch ? (touch[0] - cx) / cz : 9, Y = touch ? (touch[1] - cy) / cz : 9;
    for (let i = 0, j = 0; i < M; i++, j += 3) {
      const k = i < E ? .16 : .045 + .06 * R[j], damp = i < E ? .6 : .72;
      for (let m = 0; m < 3; m++) V[j + m] = (V[j + m] + (T[j + m] - P[j + m]) * k + (kick ? (R[(j + m * 7 + i) % (N * 3)] - .5) * kick : 0)) * damp;
      if (touch && i >= E) { const x = P[j] - X, y = P[j + 1] - Y, q = x * x + y * y; if (q < .12) { const f = (.12 - q) * .35 / Math.sqrt(q + .001); V[j] += x * f; V[j + 1] += y * f; } }
      P[j] += V[j]; P[j + 1] += V[j + 1]; P[j + 2] += V[j + 2];
    }
    kick = 0; cx = mix(cx, tx, .16); cy = mix(cy, ty, .16); cz = mix(cz, tz, .16); col = col.map((v, i) => mix(v, want[i], .08));
  }

  /* ---- drawing: WebGL, or plain canvas where there is none ---- */
  let gl = cv.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "low-power" }), U = {}; const c2 = gl ? null : cv.getContext("2d");
  function ready() {
    const sh = (t, x) => { const o = gl.createShader(t); gl.shaderSource(o, x); gl.compileShader(o); return o; }, p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, "attribute vec2 p;attribute vec3 q;uniform vec2 r;uniform float d;varying float a;varying float e;void main(){gl_Position=vec4(p.x/r.x*2.-1.,1.-p.y/r.y*2.,0.,1.);gl_PointSize=max(1.4,q.x*d);a=q.y;e=q.z;}"));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, "precision mediump float;uniform vec3 c;uniform vec3 k;varying float a;varying float e;void main(){float m=smoothstep(.5,.3,length(gl_PointCoord-.5))*a;gl_FragColor=vec4(mix(c,k,e*.8)*m,m);}"));
    gl.linkProgram(p); gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    for (const [x, n, o] of [["p", 2, 0], ["q", 3, 8]]) { const l = gl.getAttribLocation(p, x); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 20, o); }
    U = {}; for (const x of ["r", "d", "c", "k"]) U[x] = gl.getUniformLocation(p, x); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  if (gl) { ready(); cv.addEventListener("webglcontextlost", e => e.preventDefault()); cv.addEventListener("webglcontextrestored", () => { ready(); go(); }); }
  function draw() {
    const M = few(), z = Math.max(.55, Math.min(1.25, cz / 135));
    for (let i = 0; i < M; i++) { const o = i * 5, j = i * 3, f = 1 + P[j + 2] * .05; O[o] = cx + P[j] * cz * f; O[o + 1] = cy + P[j + 1] * cz * f; O[o + 4] = i < E && s !== "done" ? 1 : 0; }
    if (gl) { gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform2f(U.r, w, h); gl.uniform1f(U.d, 3.3 * dpr * z); gl.uniform3fv(U.c, col); gl.uniform3fv(U.k, light ? [.05, .08, .14] : [1, 1, 1]); gl.bufferData(gl.ARRAY_BUFFER, M === N ? O : O.subarray(0, M * 5), gl.DYNAMIC_DRAW); gl.drawArrays(gl.POINTS, 0, M); }
    else if (c2) { c2.setTransform(dpr, 0, 0, dpr, 0, 0); c2.clearRect(0, 0, w, h); c2.fillStyle = `rgb(${col.map(v => v * 255 | 0)})`; for (let i = 0; i < M; i++) { const q = O[i * 5 + 2] * 2 * z; c2.globalAlpha = Math.max(0, Math.min(1, O[i * 5 + 3])); c2.fillRect(O[i * 5] - q / 2, O[i * 5 + 1] - q / 2, q, q); } }
  }
  /* Calm states draw about 20 times a second, and sleep in between, to save battery, and nothing is drawn while the app is hidden. */
  const calm = () => !touch && Math.abs(cz - tz) < 1 && Math.abs(cy - ty) < 1 && (small || ["ready", "off", "ask"].includes(s) || (s === "listen" && loud < .05));
  function frame(now) {
    raf = 0; if (document.hidden || $("app").hidden) return draw0(); const rest = performance.now() > rushTill && calm();
    if (rest) nap = setTimeout(() => { nap = 0; raf = requestAnimationFrame(frame); }, 40); else raf = requestAnimationFrame(frame);
    const dt = now - last; if (dt < 12) return; last = now; owed = Math.min(owed + dt, 100);
    aim(now / 1000); while (owed >= 16) { move(); owed -= 16.7; } draw();
  }
  let rushTill = 0, nap = 0;
  const draw0 = () => { if ($("app").hidden && gl) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } };
  function settle() { cx = tx; cy = ty; cz = tz; col = want; loud = s === "listen" || s === "talk" ? .6 : 0; for (let i = 0; i < 24; i++) aim(1); P.set(T); V.fill(0); draw(); }
  function go() { if (document.hidden || $("app").hidden) return; if (still.matches) return settle(); if (nap && performance.now() < rushTill) { clearTimeout(nap); nap = 0; } if (!raf && !nap) { last = Math.max(last, performance.now() - 60); raf = requestAnimationFrame(frame); } }

  /* ---- where OP is, and what colour ---- */
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function tint() { const e = document.createElement("i"); e.style.color = "var(--mood)"; document.body.append(e); pen.fillStyle = getComputedStyle(e).color; e.remove(); pen.fillRect(0, 0, 1, 1); want = [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255); light = !matchMedia("(prefers-color-scheme:dark)").matches; }
  function place() {
    const W = innerWidth, H = innerHeight, r = Math.min(devicePixelRatio || 1, 2); if (w !== W || h !== H || dpr !== r) { w = W; h = H; dpr = r; cv.width = W * r; cv.height = H * r; }
    const big = $("stage").getBoundingClientRect(), roomy = big.height > 60; let b = roomy ? big : $("slot").getBoundingClientRect(); if (!b.height) return;
    small = b !== big; document.body.classList.toggle("small", small); if (small) b = $("slot").getBoundingClientRect(); tx = b.left + b.width / 2; ty = b.top + b.height / 2; tz = small ? 21 : Math.min(b.width / 2.35, b.height / 2.2); if (!cz) { cx = tx; cy = ty; cz = tz; } rushTill = performance.now() + 700; go();
  }
  window.Body = {
    set(state) { if (state === s && document.body.dataset.s === state) return; s = state; kick = .05; rushTill = performance.now() + 900; document.body.dataset.s = state; tint(); go(); },
    hear() { voiceAt = performance.now(); }, place, go, get state() { return s; }
  };
  const st = $("stage"), at = e => { touch = [e.clientX, e.clientY]; rushTill = performance.now() + 400; go(); }, off = () => touch = null; st.onpointerdown = st.onpointermove = at; st.onpointerup = st.onpointerleave = st.onpointercancel = off;
  matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => { tint(); go(); }); still.addEventListener("change", go);
  addEventListener("resize", place); new ResizeObserver(place).observe(st); tint();
}
