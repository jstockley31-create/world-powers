/* World Powers: SEA BATTLES arena (Dec 14, owner). Player-vs-player naval battles in 3D: duels, alliance clashes and free-for-alls.
   Loaded only when a battle starts or someone watches one. The server (sea.js) decides every position, cannonball and hit; this file
   draws the sea, steers your ship, and replays the battle afterwards from what it saw (nothing extra is downloaded for the replay).
   The ocean, sky, weather, particles and ships come from the world boss battle (boss3d.js), with a much bigger open sea, islands,
   an arena edge, ship classes and cosmetics. Quality drops by itself if a device struggles, and players can pick it in ⚙. */
import * as THREE from '/vendor/three-170.min.js';

let R = null;
export function open(ctx, mid, role) { if (R) { if (R.mid === mid) return; R.close(true); } try { R = arena(ctx, mid, role === 'watch'); } catch (e) { console.error(e); R = null; throw e; } }
export function isOpen() { return !!R; }
export function current() { return R ? R.mid : null; }

// weather (same as the boss battle, with the horizon pushed further out for a bigger, more open sea)
const WX = {
  clear: { n: '☀️ Clear', el: 38, az: -30, zen: '#2f6fc4', hor: '#b9d6ee', gnd: '#5f7f96', sun: '#fff4e0', si: 3.2, amb: .85, cov: .32, cd: '#8a97a8', cl: '#ffffff', fog: '#a9c4da', fn: 420, ff: 2300, deep: '#062a44', shal: '#13627a', amp: 1, wind: 7, rain: 0, bolt: 0, stars: 0, exp: 1 },
  sunset: { n: '🌅 Sunset', el: 5.5, az: -12, zen: '#24355f', hor: '#f08a4b', gnd: '#3a2c33', sun: '#ffb070', si: 2.6, amb: .7, cov: .45, cd: '#5b3a4a', cl: '#ffc8a0', fog: '#c27a62', fn: 360, ff: 2000, deep: '#0b2233', shal: '#21505f', amp: 1.05, wind: 8, rain: 0, bolt: 0, stars: 0, exp: 1.05 },
  storm: { n: '⛈ Storm', el: 22, az: 25, zen: '#262c35', hor: '#5d6670', gnd: '#20252b', sun: '#c9d3de', si: .8, amb: .75, cov: .96, cd: '#22272e', cl: '#7c8692', fog: '#4c555e', fn: 140, ff: 1000, deep: '#06161f', shal: '#1d3f48', amp: 1.6, wind: 15, rain: 1, bolt: 1, stars: 0, exp: 1.25 },
  fog: { n: '🌫 Fog', el: 18, az: -40, zen: '#7d8b97', hor: '#b7c0c6', gnd: '#6f7a82', sun: '#f2efe6', si: 1.2, amb: .95, cov: .75, cd: '#8d979f', cl: '#d6dbdf', fog: '#a8b1b7', fn: 40, ff: 520, deep: '#0c2733', shal: '#2c5662', amp: .75, wind: 4, rain: 0, bolt: 0, stars: 0, exp: 1.1 },
  night: { n: '🌙 Night', el: 32, az: 20, zen: '#030814', hor: '#16263d', gnd: '#05080d', sun: '#b9cdf2', si: .7, amb: .55, cov: .35, cd: '#0b111c', cl: '#3a4a64', fog: '#0d1a2b', fn: 260, ff: 1500, deep: '#020a12', shal: '#0b2a3a', amp: 1, wind: 7, rain: 0, bolt: 0, stars: 1, exp: 1.5, moon: 1 } };
const QUAL = { high: { pr: 2, seg: 320, refl: true, bloom: true, part: 1, rain: 2600 }, medium: { pr: 1.5, seg: 220, refl: false, bloom: false, part: .7, rain: 1500 }, low: { pr: 1, seg: 130, refl: false, bloom: false, part: .45, rain: 700 } };
const QN = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' };
const SHIPS = { sloop: { L: 9, masts: 1, guns: 3 }, frigate: { L: 11.5, masts: 2, guns: 5 }, galleon: { L: 14.5, masts: 3, guns: 7 } };
const PAINT = { nation: null, oak: ['#8a6440', '#6b4a2c', '#d6ab52'], black: ['#1d1a18', '#121110', '#d6ab52'], white: ['#e6dfcf', '#f4f1ea', '#d6ab52'], red: ['#5a1a14', '#a3201a', '#e0b45a'], royal: ['#1d335e', '#173a8c', '#e3bb5c'], gold: ['#6b4a20', '#c8a040', '#ffe08a'] };
const TEAMC = ['#3a8dff', '#ff4a3a'];

function arena(ctx, mid, watch) {
  const coarse = matchMedia('(pointer:coarse)').matches, reduced = matchMedia('(prefers-reduced-motion:reduce)').matches, dpr = devicePixelRatio || 1;
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let qPref = 'auto'; try { qPref = localStorage.getItem('svq') || localStorage.getItem('b3q') || 'auto'; } catch (e) {} if (!QN[qPref]) qPref = 'auto';
  let qName = qPref === 'auto' ? (coarse || dpr > 2.5 ? 'medium' : 'high') : qPref, Q = QUAL[qName];
  let alive = true, W = null, ws = null, tries = 0, closedByUs = false, pending = [];
  injectCss();
  const root = document.createElement('div'); root.id = 'svd'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Sea battle');
  root.innerHTML = `<canvas class="svc" aria-hidden="true"></canvas><div class="svload"><div class="svspin"></div><b>${watch ? 'Joining the spectators…' : 'Raising the sails…'}</b><small id="svls"></small><button type="button" data-sv="leave" class="svbtn">Back</button></div>`;
  document.body.appendChild(root); document.body.classList.add('svon');
  const vp = document.querySelector('meta[name=viewport]'), vp0 = vp ? vp.getAttribute('content') : null; if (vp) vp.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');
  const noZoom = e => e.preventDefault(), noMulti = e => { if (e.touches && e.touches.length > 1) e.preventDefault(); };
  document.addEventListener('gesturestart', noZoom, { passive: false }); document.addEventListener('gesturechange', noZoom, { passive: false }); document.addEventListener('dblclick', noZoom, { passive: false }); document.addEventListener('touchmove', noMulti, { passive: false });
  root.addEventListener('touchmove', e => { if (!e.target.closest('.svscroll')) e.preventDefault(); }, { passive: false });
  root.addEventListener('click', e => { const b = e.target.closest('[data-sv]'); if (b && b.dataset.sv === 'leave' && !W) close(); });
  let muted = false; try { muted = localStorage.getItem('b3mute') === '1'; } catch (e) {}
  function connect() { if (!alive) return; try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/sea?m=${encodeURIComponent(mid)}${watch ? '&role=watch' : ''}`); } catch (e) { fail('Your browser could not open a live connection.'); return; }
    ws.onmessage = e => { let a; try { a = JSON.parse(e.data); } catch (er) { return; } tries = 0; if (a[0] === 'init') { if (!W) { try { W = world(a[1]); } catch (er) { console.error(er); fail('The battle could not be drawn on this device.'); } } else W.reinit(a[1]); } else if (W) W.msg(a); };
    ws.onclose = () => { if (!alive || closedByUs) return; if (W && W.over()) return; if (++tries > 6) { fail('Lost the connection to the battle.'); return; } const el = root.querySelector('#svls'); if (el) el.textContent = 'Reconnecting…'; if (W) W.note('Reconnecting…'); setTimeout(connect, 600 * tries); };
    ws.onerror = () => {}; }
  function fail(t) { const l = root.querySelector('.svload'); if (l) { l.style.display = 'flex'; l.querySelector('b').textContent = t; } else if (W) W.note(t); }
  const wsend = a => { try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(a)); } catch (e) {} };
  function close(silent) { if (!alive) return; alive = false; closedByUs = true; try { ws && ws.close(); } catch (e) {} try { W && W.dispose(); } catch (e) {} root.remove(); document.body.classList.remove('svon');
    try { if (vp && vp0 != null) vp.setAttribute('content', vp0); document.removeEventListener('gesturestart', noZoom); document.removeEventListener('gesturechange', noZoom); document.removeEventListener('dblclick', noZoom); document.removeEventListener('touchmove', noMulti); } catch (e) {}
    R = null; if (!silent && ctx.onClose) ctx.onClose(); }
  connect();

  /* ================================================================= the world (built once the server says what it looks like) */
  function world(I) {
  const W0 = WX[I.wx] || WX.clear, cv = root.querySelector('.svc'); let T = 0, off = I.now - Date.now(); const sNow = () => Date.now() + off;
  /* ================= sound (made on the fly) ================= */
  let AC = null, master = null, noiseBuf = null;
  function audio() { if (AC || muted) return; try { AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = .5; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const bed = (f, type, g0) => { const n = AC.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const fl = AC.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = AC.createGain(); g.gain.value = g0; n.connect(fl); fl.connect(g); g.connect(master); n.start(); };
    bed(380, 'lowpass', .06 + W0.amp * .03); if (W0.rain) bed(2600, 'highpass', .05); if (W0.wind > 10) bed(700, 'bandpass', .04); } catch (e) { AC = null; } }
  function snd(type, vol = 1, delay = 0) { if (!AC || muted || vol < .02) return; try { const t = AC.currentTime + delay, g = AC.createGain(); g.connect(master);
    if (type === 'laser') { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(80, t + .5); g.gain.setValueAtTime(.12 * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .55); o.connect(g); o.start(t); o.stop(t + .56); return; }
    if (type === 'horn') { for (const fr of [98, 147]) { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; o.connect(lp); lp.connect(g); o.start(t); o.stop(t + 1.6); } g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.14 * vol, t + .2); g.gain.exponentialRampToValueAtTime(.001, t + 1.6); return; }
    if (type === 'blip') { const o = AC.createOscillator(); o.frequency.setValueAtTime(660, t); o.frequency.exponentialRampToValueAtTime(990, t + .08); g.gain.setValueAtTime(.08 * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .12); o.connect(g); o.start(t); o.stop(t + .13); return; }
    const s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(), P = { splash: [1600, 450, .6, 'bandpass', .5], boom: [900, 90, 1.1, 'lowpass', .9], cannon: [1900, 140, .55, 'lowpass', .6], thunder: [420, 40, 3.2, 'lowpass', .9], wood: [2600, 600, .25, 'bandpass', .5] }[type] || [1200, 200, .5, 'lowpass', .5];
    f.type = P[3]; f.frequency.setValueAtTime(P[0], t); f.frequency.exponentialRampToValueAtTime(P[1], t + P[2]); g.gain.setValueAtTime(Math.min(1, P[4] * vol), t); if (type === 'thunder') { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.min(1, .9 * vol), t + .25); } g.gain.exponentialRampToValueAtTime(.001, t + P[2]);
    s.connect(f); f.connect(g); s.start(t, Math.random()); s.stop(t + P[2] + .05);
    if (type === 'boom' || type === 'cannon') { const o = AC.createOscillator(), g2 = AC.createGain(); o.frequency.setValueAtTime(type === 'boom' ? 68 : 105, t); o.frequency.exponentialRampToValueAtTime(32, t + .45); g2.gain.setValueAtTime(.55 * vol, t); g2.gain.exponentialRampToValueAtTime(.001, t + .5); o.connect(g2); g2.connect(master); o.start(t); o.stop(t + .52); } } catch (e) {} }

  /* ================= renderer ================= */
  let renderer = null, ok3d = true;
  try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: !Q.bloom, powerPreference: 'high-performance', stencil: false }); } catch (e) { ok3d = false; }
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(52, 1, .5, 7000); cam.layers.enable(1);
  if (renderer) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = W0.exp; renderer.outputColorSpace = THREE.SRGBColorSpace; }
  const C = h => new THREE.Color(h);
  const el = W0.el * Math.PI / 180, az = W0.az * Math.PI / 180, sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  scene.fog = new THREE.Fog(C(W0.fog), W0.fn, W0.ff);
  const hemi = new THREE.HemisphereLight(C(W0.hor), C(W0.gnd), W0.amb); scene.add(hemi);
  const sun = new THREE.DirectionalLight(C(W0.sun), W0.si); sun.position.copy(sunDir).multiplyScalar(300); scene.add(sun);
  const flashL = []; for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffa04a, 0, 110, 1.6); scene.add(l); flashL.push(l); }

  /* ================= procedural textures ================= */
  const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1; return t; };
  function tileNoise(n, oct, seed) { // tileable value-noise fbm, 0..1
    let s = seed || 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, out = new Float32Array(n * n); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) { const P = 4 << o, g = new Float32Array(P * P); for (let i = 0; i < g.length; i++) g[i] = r(); const sc = P / n;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const fx = x * sc, fy = y * sc, x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
        const a = g[y0 * P + x0], b = g[y0 * P + x1], c = g[y1 * P + x0], d = g[y1 * P + x1]; out[y * n + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy); }
      tot += amp; amp *= .5; } for (let i = 0; i < out.length; i++) out[i] /= tot; return out; }
  // water detail normals (two layers scroll over each other in the shader)
  const waterN = (() => { const n = 256, h = tileNoise(n, 6, 7), d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, dx = h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n], dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x], s = 9;
    let nx = -dx * s, ny = -dy * s, nz = 1; const l = Math.hypot(nx, ny, nz); d[i * 4] = (nx / l * .5 + .5) * 255; d[i * 4 + 1] = (ny / l * .5 + .5) * 255; d[i * 4 + 2] = (nz / l * .5 + .5) * 255; d[i * 4 + 3] = h[i] * 255; }
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })();
  const N128 = tileNoise(128, 5, 3);
  function noiseFill(g, w, h, a, col) { const im = g.getImageData(0, 0, w, h), d = im.data; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = N128[(y % 128) * 128 + (x % 128)] - .5, i = (y * w + x) * 4; d[i] += v * a * col[0]; d[i + 1] += v * a * col[1]; d[i + 2] += v * a * col[2]; } g.putImageData(im, 0, 0); }
  // particle atlas: smoke, fire, spark, spray
  const atlas = (() => { const S = 256, c = mkCanvas(S * 2, S * 2), g = c.getContext('2d'), N = tileNoise(128, 5, 11);
    const blob = (ox, oy, fn) => { const im = g.createImageData(S, S), d = im.data; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2), r = Math.hypot(dx, dy), nz = N[((y >> 1) % 128) * 128 + ((x >> 1) % 128)], [rr, gg, bb, aa] = fn(r, nz, dx, dy), i = (y * S + x) * 4; d[i] = rr; d[i + 1] = gg; d[i + 2] = bb; d[i + 3] = clamp(aa, 0, 1) * 255; } g.putImageData(im, ox, oy); };
    blob(0, 0, (r, n) => { const a = Math.pow(clamp(1 - r * (1.05 - n * .55), 0, 1), 1.4) * (.55 + n * .7); return [235, 235, 235, a]; }); // smoke
    blob(S, 0, (r, n) => { const k = clamp(1 - r * (1.1 - n * .5), 0, 1), a = Math.pow(k, 1.6); return [255, 150 + 105 * Math.pow(k, 2), 60 + 190 * Math.pow(k, 4), a]; }); // fire
    blob(0, S, (r, n, dx, dy) => { const k = Math.max(0, 1 - r), star = Math.max(0, 1 - Math.abs(dx) * 9) * Math.max(0, 1 - Math.abs(dy) * 1.2) + Math.max(0, 1 - Math.abs(dy) * 9) * Math.max(0, 1 - Math.abs(dx) * 1.2); return [255, 255, 255, Math.pow(k, 6) + star * .6 * k]; }); // spark
    blob(S, S, (r, n) => { const a = clamp(1 - r * 1.1, 0, 1) * (n > .48 ? 1 : n * 1.6) * .95; return [255, 255, 255, a]; }); // spray / foam
    const t = tex(c); return t; })();
  function plankTex(o) { // hull planking: strakes along the length, a painted band with gunports, tarred bottom
    const w = 1024, h = 512, c = mkCanvas(w, h), g = c.getContext('2d'), rows = 22; for (let r = 0; r < rows; r++) { const y0 = r / rows * h, f = r / rows; let base;
      if (f < .07) base = o.rail; else if (f < .25) base = o.band; else if (f > .7) base = o.bottom; else base = o.wood;
      const cc = new THREE.Color(base).offsetHSL(0, 0, rnd(-.035, .035)); g.fillStyle = '#' + cc.getHexString(); g.fillRect(0, y0, w, h / rows + 1);
      if (f >= .25 && f <= .7) for (let x = rnd(0, 140); x < w; x += rnd(110, 190)) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, y0, 2, h / rows); }
      g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, y0, w, 2); }
    g.fillStyle = o.gold; g.fillRect(0, h * .068, w, 5); g.fillRect(0, h * .245, w, 4); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, h * .7, w, 3);
    if (o.ports) for (let i = 0; i < o.ports; i++) { const x = w * (.16 + .66 * i / Math.max(1, o.ports - 1)), y = h * .12; g.fillStyle = o.gold; g.fillRect(x - 15, y - 3, 30, 30); g.fillStyle = '#0d0907'; g.fillRect(x - 12, y, 24, 24); }
    noiseFill(g, w, h, 60, [1, .8, .6]); const t = tex(c); t.wrapS = THREE.RepeatWrapping; return t; }
  function clothTex(flagImg, opt = {}) { // sail cloth: panels, seams, weathering; the main sail carries the nation's flag
    const w = 512, h = 512, c = mkCanvas(w, h), g = c.getContext('2d'); g.fillStyle = opt.base || '#e8dcc2'; g.fillRect(0, 0, w, h);
    if (flagImg) { g.globalAlpha = .92; g.drawImage(flagImg, w * .06, h * .1, w * .88, h * .78); g.globalAlpha = 1; }
    if (opt.skull) drawSkull(g, w / 2, h * .46, w * .3, opt.skull);
    for (let x = w / 7; x < w; x += w / 7) { g.fillStyle = 'rgba(0,0,0,.13)'; g.fillRect(x, 0, 2, h); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x + 2, 0, 2, h); }
    for (let y = h / 5; y < h; y += h / 5) { g.fillStyle = 'rgba(0,0,0,.07)'; g.fillRect(0, y, w, 2); }
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(60,40,20,.22)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10); noiseFill(g, w, h, opt.skull ? 70 : 38, [1, 1, 1]);
    if (opt.torn) { g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 18) g.lineTo(x, h - rnd(4, 46)); g.lineTo(w, h); g.fill(); for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(rnd(40, w - 40), rnd(60, h - 90), rnd(5, 18), rnd(4, 14), rnd(0, 3), 0, 7); g.fill(); } g.globalCompositeOperation = 'source-over'; }
    return tex(c); }
  function drawSkull(g, cx, cy, s, col) { g.save(); g.translate(cx, cy); g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round'; g.lineWidth = s * .13;
    for (const k of [1, -1]) { g.beginPath(); g.moveTo(-s * .55 * k, -s * .35); g.lineTo(s * .55 * k, s * .62); g.stroke(); for (const [x, y] of [[-s * .55 * k, -s * .35], [s * .55 * k, s * .62]]) { g.beginPath(); g.arc(x, y, s * .09, 0, 7); g.fill(); } }
    g.beginPath(); g.ellipse(0, -s * .05, s * .36, s * .34, 0, 0, 7); g.fill(); g.fillRect(-s * .2, s * .18, s * .4, s * .2); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.ellipse(-s * .14, -s * .06, s * .1, s * .12, 0, 0, 7); g.ellipse(s * .14, -s * .06, s * .1, s * .12, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(0, s * .07); g.lineTo(-s * .06, s * .17); g.lineTo(s * .06, s * .17); g.fill(); g.restore(); }
  const deckTex = (() => { const c = mkCanvas(256, 512), g = c.getContext('2d'); for (let i = 0; i < 12; i++) { g.fillStyle = '#' + new THREE.Color('#a17a4e').offsetHSL(0, 0, rnd(-.05, .04)).getHexString(); g.fillRect(i * 256 / 12, 0, 256 / 12, 512); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * 256 / 12, 0, 1.5, 512); } noiseFill(g, 256, 512, 50, [1, .85, .6]); const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
  const windowTex = (() => { const c = mkCanvas(256, 128), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 128); for (let i = 0; i < 5; i++) { const x = 18 + i * 46; const gr = g.createRadialGradient(x + 15, 64, 2, x + 15, 64, 30); gr.addColorStop(0, '#ffd890'); gr.addColorStop(1, '#a25a12'); g.fillStyle = gr; g.fillRect(x, 40, 30, 50); g.fillStyle = '#000'; g.fillRect(x + 14, 40, 2, 50); g.fillRect(x, 63, 30, 2); } return tex(c); })();
  function glowTex(col) { const c = mkCanvas(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, col); gr.addColorStop(.22, col + 'aa'); gr.addColorStop(1, col + '00'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c); }
  const flagCache = new Map();
  function flagCanvas(u, n, cb) { const key = u + '|' + JSON.stringify((n && n.flag) || null) + (n && n.color); if (flagCache.has(key)) return flagCache.get(key);
    const c = mkCanvas(300, 200), g = c.getContext('2d'), col = (n && n.color) || '#8b98a5'; g.fillStyle = col; g.fillRect(0, 0, 300, 200); g.fillStyle = 'rgba(255,255,255,.88)'; g.beginPath(); g.arc(150, 100, 40, 0, 7); g.fill();
    const o = { c, ready: false, subs: [] }; flagCache.set(key, o);
    if (n && n.flag && ctx.flagSVG) try { let svg = String(ctx.flagSVG(n.flag, 300, 200)); if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'); const im = new Image();
      im.onload = () => { try { g.clearRect(0, 0, 300, 200); g.drawImage(im, 0, 0, 300, 200); o.ready = true; o.subs.forEach(f => f()); } catch (e) {} }; im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); } catch (e) {}
    return o; }
  function labelTex(text, color) { const c = mkCanvas(512, 112), g = c.getContext('2d'); g.font = '700 44px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const t = text.length > 22 ? text.slice(0, 21) + '…' : text;
    const w = Math.min(500, g.measureText(t).width + 40); g.fillStyle = 'rgba(6,10,16,.6)'; rr(g, 256 - w / 2, 18, w, 64, 18); g.fill(); g.fillStyle = color; g.shadowColor = '#000'; g.shadowBlur = 6; g.fillText(t, 256, 51); return tex(c); }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  /* ================= sky ================= */
  const NOISE_GLSL = `float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
   float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
   float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return s;}`;
  const skyU = { uSun: { value: sunDir }, uZen: { value: C(W0.zen) }, uHor: { value: C(W0.hor) }, uGnd: { value: C(W0.gnd) }, uSunC: { value: C(W0.sun) }, uCov: { value: W0.cov }, uCD: { value: C(W0.cd) }, uCL: { value: C(W0.cl) }, uT: { value: 0 }, uStars: { value: W0.stars }, uMoon: { value: W0.moon ? 1 : 0 }, uFlash: { value: 0 }, uFog: { value: C(W0.fog) }, uFogK: { value: W0 === WX.fog ? .65 : W0 === WX.storm ? .35 : 0 } };
  const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vD;void main(){vD=normalize(position);vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}',
    fragmentShader: NOISE_GLSL + `uniform vec3 uSun,uZen,uHor,uGnd,uSunC,uCD,uCL,uFog;uniform float uCov,uT,uStars,uMoon,uFlash,uFogK;varying vec3 vD;
     void main(){vec3 d=normalize(vD);float y=d.y;vec3 c=mix(uHor,uZen,pow(clamp(y,0.,1.),.42));c=mix(c,uGnd,smoothstep(0.,-.25,y));
      float s=max(dot(d,uSun),0.);
      if(uMoon>.5){c+=uSunC*(smoothstep(.9994,.9997,s)*2.2*(.75+.25*vn(d.xy*400.))+pow(s,90.)*.12);}else{c+=uSunC*(smoothstep(.99955,.99975,s)*18.+pow(s,600.)*2.+pow(s,9.)*.35)+uHor*pow(1.-abs(y),8.)*.15;}
      if(uStars>.5&&y>0.){vec3 g=floor(d*380.);float hs=h21(g.xy+g.z*7.31);float st=step(.9978,hs)*smoothstep(.02,.25,y)*(1.-uCov*.8);c+=vec3(st)*(.55+.45*sin(uT*2.+hs*90.));}
      if(y>.0){vec2 p=d.xz/(y+.08)*1.6+vec2(uT*.012,uT*.004);float n=fbm(p);float dens=smoothstep(1.-uCov-.05,1.-uCov+.35,n);float n2=fbm(p*2.3+vec2(uT*.02,0.));
       float lit=clamp(.55+.6*dot(normalize(vec3(d.x,0.,d.z)+vec3(1e-4,0.,0.)),normalize(vec3(uSun.x,0.,uSun.z)+vec3(1e-4,0.,0.)))*(1.-uCov*.6),0.,1.);vec3 cc=mix(uCD,uCL,lit*(.6+.4*n2));cc+=uSunC*pow(s,12.)*(1.-dens)*.9*dens*4.;
       c=mix(c,cc,dens*smoothstep(0.,.12,y)*.97);}
      c=mix(c,uFog,uFogK*(1.-smoothstep(0.,.35,abs(y))));c+=vec3(.75,.8,.95)*uFlash*(.6+.4*(1.-abs(y)));gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
  // environment lighting from the sky (ships' wood, metal and the water reflect the real sky colours)
  let envCube = null, pmrem = null;
  if (renderer) try { const eScene = new THREE.Scene(), eSky = new THREE.Mesh(sky.geometry, skyMat); eScene.add(eSky); const crt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType }); const cc = new THREE.CubeCamera(1, 3000, crt); cc.update(renderer, eScene); envCube = crt;
    pmrem = new THREE.PMREMGenerator(renderer); const envT = pmrem.fromCubemap(crt.texture); scene.environment = envT.texture; scene.environmentIntensity = W0.moon ? .6 : W0 === WX.storm ? .7 : 1; } catch (e) { console.warn(e); }

  /* ================= ocean ================= */
  // eight Gerstner waves around the wind direction; the same maths moves the ships on the CPU
  const windA = rnd(0, 6.283), WAVES = []; { const L0 = [71, 47, 33, 24, 17, 12.5, 8.6, 6.1], St = [.1, .1, .095, .09, .085, .075, .065, .055], sc = W0 === WX.storm ? 1.55 : W0 === WX.fog ? .8 : 1;
    for (let i = 0; i < 8; i++) { const a = windA + (i % 2 ? 1 : -1) * (.28 + i * .2) + rnd(-.25, .25), L = L0[i] * sc, k = 2 * Math.PI / L; WAVES.push({ dx: Math.cos(a), dz: Math.sin(a), k, c: Math.sqrt(9.8 / k), q: Math.min(.95 / 8 * 1.6, St[i] * W0.amp) / k, ph: rnd(0, 6.283) }); } }
  const AMPSUM = WAVES.reduce((a, w) => a + w.q, 0);
  const waveH = (x, z, t) => { let h = 0; for (const w of WAVES) h += w.q * Math.sin(w.k * (w.dx * x + w.dz * z) - w.k * w.c * t * .6 + w.ph); return h; };
  const MAXS = 24, shipU = []; for (let i = 0; i < MAXS; i++) shipU.push(new THREE.Vector4(0, 0, 0, 0));
  const seaU = { uT: { value: 0 }, uW: { value: WAVES.map(w => new THREE.Vector4(w.dx, w.dz, w.k, w.q)) }, uWc: { value: WAVES.map(w => new THREE.Vector2(w.c, w.ph)) }, uN: { value: waterN }, uEnv: { value: envCube ? envCube.texture : null }, uHasEnv: { value: envCube ? 1 : 0 },
    uRefl: { value: null }, uUseRefl: { value: 0 }, uTM: { value: new THREE.Matrix4() }, uDeep: { value: C(W0.deep) }, uShal: { value: C(W0.shal) }, uSunD: { value: sunDir }, uSunC: { value: C(W0.sun).multiplyScalar(W0.si / 2.6) }, uHor: { value: C(W0.hor) },
    uFogC: { value: C(W0.fog) }, uFN: { value: W0.fn }, uFF: { value: W0.ff }, uShips: { value: shipU }, uChop: { value: W0.amp }, uAmp: { value: AMPSUM }, uIsl: { value: Array.from({ length: 14 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uArc: { value: new THREE.Vector4(0, 0, 0, 0) }, uArcS: { value: new THREE.Vector4(0, 0, 0, 0) }, uSpec: { value: W0.moon ? .22 : W0 === WX.storm ? .35 : W0 === WX.fog ? .45 : 1 }, uFlash: { value: 0 } };
  const WAVE_GLSL = `uniform float uT;uniform vec4 uW[8];uniform vec2 uWc[8];
   vec3 gerst(vec2 p,out vec3 N){vec3 o=vec3(p.x,0.,p.y);vec3 t=vec3(1,0,0),b=vec3(0,0,1);for(int i=0;i<8;i++){vec4 w=uW[i];float f=w.z*(dot(w.xy,p))-w.z*uWc[i].x*uT*.6+uWc[i].y;float s=sin(f),c=cos(f);float qa=w.w;
    o.x+=w.x*qa*c*.85;o.z+=w.y*qa*c*.85;o.y+=qa*s;float wa=w.z*qa;t+=vec3(-w.x*w.x*wa*s*.85,w.x*wa*c,-w.x*w.y*wa*s*.85);b+=vec3(-w.x*w.y*wa*s*.85,w.y*wa*c,-w.y*w.y*wa*s*.85);}N=normalize(cross(b,t));return o;}`;
  const seaMat = new THREE.ShaderMaterial({ uniforms: seaU, fog: false,
    vertexShader: WAVE_GLSL + `uniform mat4 uTM;varying vec3 vW;varying vec3 vN;varying float vH;varying vec4 vR;
     void main(){vec4 w0=modelMatrix*vec4(position,1.);vec3 N;vec3 w=gerst(w0.xz,N);vW=w;vN=N;vH=w.y;vR=uTM*vec4(w,1.);gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: `uniform float uT;uniform sampler2D uN,uRefl;uniform samplerCube uEnv;uniform float uHasEnv,uUseRefl,uFN,uFF,uChop,uFlash,uAmp,uSpec;uniform vec3 uDeep,uShal,uSunD,uSunC,uHor,uFogC;uniform vec4 uShips[${MAXS}];uniform vec4 uIsl[14];uniform vec4 uArc,uArcS;
     varying vec3 vW;varying vec3 vN;varying float vH;varying vec4 vR;
     void main(){vec2 p=vW.xz;float dist=length(cameraPosition-vW);
      vec3 n1=texture2D(uN,p*.021+uT*vec2(.011,.006)).xyz*2.-1.,n2=texture2D(uN,p*.067-uT*vec2(.009,.017)).xyz*2.-1.,n3=texture2D(uN,p*.19+uT*vec2(.03,-.02)).xyz*2.-1.;
      float fade=1.-smoothstep(80.,700.,dist);vec3 dn=(n1*.55+n2*.35+n3*.2*fade)*(.55+.25*uChop);
      vec3 n=normalize(vN+vec3(dn.x,0.,dn.y)*(.5+.5*fade));vec3 v=normalize(cameraPosition-vW);float nv=max(dot(n,v),0.);
      float F=.02+.98*pow(1.-nv,5.);F=min(F,.85);
      vec3 r=reflect(-v,n);r.y=abs(r.y);vec3 env=uHasEnv>.5?textureCube(uEnv,vec3(-r.x,r.y,r.z)).rgb:uHor;
      if(uUseRefl>.5){vec2 uv=vR.xy/vR.w+dn.xy*.035;vec4 pr=texture2D(uRefl,uv);env=mix(env,pr.rgb,.92);}
      float crest=clamp(vH/uAmp*.5+.5,0.,1.);vec3 water=mix(uDeep,uShal,crest*.55+pow(nv,2.)*.15);
      float sss=pow(max(dot(v,-vec3(uSunD.x,-.2,uSunD.z)),0.),3.)*smoothstep(.45,1.,crest);water+=uShal*sss*1.4*length(uSunC);
      vec3 c=mix(water,env,F);vec3 h=normalize(uSunD+v);float nh=max(dot(n,h),0.);float sp=pow(nh,1100.)*26.+pow(nh,160.)*.55;c+=uSunC*sp*uSpec;
      float fn=texture2D(uN,p*.045+uT*.01).a,fn2=texture2D(uN,p*.13-uT*.02).a;float streak=texture2D(uN,vec2(p.x*.02,p.y*.09)+uT*.006).a;float foam=smoothstep(.8,.98,crest+fn*.1)*smoothstep(.52,.8,fn2*.6+streak*.4)*clamp((uChop-.6)*.7,.12,.7);
      for(int i=0;i<${MAXS};i++){vec4 s=uShips[i];if(s.z<=0.)continue;vec2 dd=p-s.xy;float d=length(dd);float ring=smoothstep(s.z*1.15,s.z*.55,d)*smoothstep(s.z*.25,s.z*.6,d);float trail=0.;foam=max(foam,ring*(.55+.45*fn2)*s.w);}
      for(int i=0;i<14;i++){vec4 s=uIsl[i];if(s.z<=0.)continue;float d=length(p-s.xy)-s.z;float sh=smoothstep(30.,0.,d);c=mix(c,vec3(.2,.6,.58)*(.45+.5*min(1.,length(uSunC))),sh*.5);float surf=smoothstep(3.5,0.,abs(d-1.+sin(uT*1.4+atan(p.y-s.y,p.x-s.x)*6.)*1.4))*(.45+.55*fn2);foam=max(foam,surf*.85);}
      c=mix(c,vec3(.9,.94,.97)*(.5+.4*min(1.,length(uSunC))),clamp(foam,0.,1.)*.75);c+=vec3(.6,.65,.8)*uFlash*.4*F;
      if(uArc.w>0.){vec2 d=p-uArc.xy;float L=length(d);if(L<uArc.w*1.04&&L>3.){vec2 n=d/L;vec2 sb=vec2(cos(uArc.z),-sin(uArc.z));for(int k=0;k<2;k++){float sd=k==0?-1.:1.;float st=k==0?uArcS.x:uArcS.y;if(st<=0.)continue;float hl=k==0?uArcS.z:uArcS.w;float a=acos(clamp(dot(n,sb*sd),-1.,1.));float inA=smoothstep(.345,.315,a);float rim=smoothstep(uArc.w*.955,uArc.w*.995,L)*(1.-smoothstep(uArc.w*.995,uArc.w*1.03,L));float edge=(smoothstep(.36,.325,a)-smoothstep(.325,.29,a));vec3 ac=mix(vec3(.9,.95,1.),vec3(1.,.4,.18),hl);float w=inA*(st*(.03+.07*hl)*(1.-L/uArc.w*.55)+rim*st*(.22+.3*hl))+edge*st*.1*(1.-L/uArc.w*.4);c+=ac*w*(.6+.4*length(uSunC)+.0)*mix(.3,1.,smoothstep(.2,.9,uSpec));}}}
      float fg=smoothstep(uFN,uFF,dist);c=mix(c,uFogC,fg);gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
  let sea = null; function buildSea() { if (sea) { scene.remove(sea); sea.geometry.dispose(); } const g = new THREE.PlaneGeometry(5200, 5200, Q.seg, Q.seg); g.rotateX(-Math.PI / 2);
    // pack vertices closer near the middle (where the ships are) and wider far away
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z) / 2600, k = r < 1e-6 ? 1 : Math.pow(r, 2.1) / r; p.setX(i, x * k); p.setZ(i, z * k); } g.computeBoundingSphere(); g.boundingSphere.radius = 9000;
    sea = new THREE.Mesh(g, seaMat); sea.frustumCulled = false; scene.add(sea); }
  buildSea();
  // planar reflection (High): the scene drawn from below the water, at half size
  let reflRT = null; const rCam = new THREE.PerspectiveCamera(); rCam.layers.set(0);
  function setRefl(on) { if (on && !reflRT && renderer) { reflRT = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType }); seaU.uRefl.value = reflRT.texture; } seaU.uUseRefl.value = on && reflRT ? 1 : 0; }
  function renderRefl() { if (!reflRT || !seaU.uUseRefl.value) return; const w = Math.max(256, Math.floor(innerWidth * renderer.getPixelRatio() * .5)), h = Math.max(256, Math.floor(innerHeight * renderer.getPixelRatio() * .5)); if (reflRT.width !== w || reflRT.height !== h) reflRT.setSize(w, h);
    const cp = cam.position, look = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).add(cp); rCam.position.set(cp.x, -cp.y, cp.z); rCam.up.set(0, 1, 0); rCam.lookAt(look.x, -look.y, look.z); rCam.fov = cam.fov; rCam.aspect = cam.aspect; rCam.near = cam.near; rCam.far = cam.far; rCam.updateProjectionMatrix(); rCam.updateMatrixWorld();
    // oblique clipping so nothing under the water shows in the reflection
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), .3).applyMatrix4(rCam.matrixWorldInverse), cpl = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), pm = rCam.projectionMatrix, q = new THREE.Vector4((Math.sign(cpl.x) + pm.elements[8]) / pm.elements[0], (Math.sign(cpl.y) + pm.elements[9]) / pm.elements[5], -1, (1 + pm.elements[10]) / pm.elements[14]);
    cpl.multiplyScalar(2 / cpl.dot(q)); pm.elements[2] = cpl.x; pm.elements[6] = cpl.y; pm.elements[10] = cpl.z + 1; pm.elements[14] = cpl.w;
    seaU.uTM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(pm).multiply(rCam.matrixWorldInverse);
    sea.visible = false; renderer.setRenderTarget(reflRT); renderer.clear(); renderer.render(scene, rCam); renderer.setRenderTarget(null); sea.visible = true; }

  /* ================= particles (textured) ================= */
  function pool(n, blend) { const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n), ang = new Float32Array(n), tx = new Float32Array(n), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); g.setAttribute('aAng', new THREE.BufferAttribute(ang, 1)); g.setAttribute('aTx', new THREE.BufferAttribute(tx, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: blend, uniforms: { uS: { value: 400 }, uA: { value: atlas }, uLight: { value: C(W0.sun).lerp(C(W0.hor), .5).multiplyScalar(W0 === WX.night ? .35 : .9) } },
      vertexShader: 'attribute vec4 aCol;attribute float aSize,aAng,aTx;uniform float uS;varying vec4 vC;varying float vA,vT;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aSize*uS/max(.5,-mv.z);gl_Position=projectionMatrix*mv;vC=aCol;vA=aAng;vT=aTx;}',
      fragmentShader: `uniform sampler2D uA;uniform vec3 uLight;varying vec4 vC;varying float vA,vT;void main(){vec2 q=gl_PointCoord-.5;float c=cos(vA),s=sin(vA);q=mat2(c,-s,s,c)*q+.5;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)discard;
       float t=floor(vT+.5);vec2 o=vec2(mod(t,2.),1.-floor(t/2.))*.5;vec4 tx=texture2D(uA,o+q*.5);vec3 rgb=vC.rgb*tx.rgb${blend === THREE.NormalBlending ? '*uLight' : ''};float a=tx.a*vC.a;if(a<.004)discard;gl_FragColor=vec4(rgb,a);}` });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
    const P = { n, i: 0, life: new Float32Array(n), max: new Float32Array(n), v: new Float32Array(n * 3), s0: new Float32Array(n), s1: new Float32Array(n), c: new Float32Array(n * 4), gr: new Float32Array(n), dr: new Float32Array(n), sp: new Float32Array(n), m };
    P.add = (x, y, z, vx, vy, vz, life, s0, s1, r, gg, b, a, grav = 0, drag = 0, t = 0) => { const i = P.i; P.i = (P.i + 1) % n; pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; P.v[i * 3] = vx; P.v[i * 3 + 1] = vy; P.v[i * 3 + 2] = vz;
      P.life[i] = life; P.max[i] = life; P.s0[i] = s0; P.s1[i] = s1; P.c[i * 4] = r; P.c[i * 4 + 1] = gg; P.c[i * 4 + 2] = b; P.c[i * 4 + 3] = a; P.gr[i] = grav; P.dr[i] = drag; ang[i] = rnd(0, 6.283); P.sp[i] = rnd(-1, 1); tx[i] = t; };
    P.step = (dt, wind) => { const add = blend === THREE.AdditiveBlending; for (let i = 0; i < n; i++) { if (P.life[i] <= 0) { if (size[i]) size[i] = 0; continue; } P.life[i] -= dt; const k = Math.max(0, P.life[i] / P.max[i]), dd = Math.max(0, 1 - P.dr[i] * dt);
      P.v[i * 3] = P.v[i * 3] * dd + (add ? 0 : wind.x * dt * .6); P.v[i * 3 + 1] = P.v[i * 3 + 1] * dd - P.gr[i] * dt; P.v[i * 3 + 2] = P.v[i * 3 + 2] * dd + (add ? 0 : wind.y * dt * .6); pos[i * 3] += P.v[i * 3] * dt; pos[i * 3 + 1] += P.v[i * 3 + 1] * dt; pos[i * 3 + 2] += P.v[i * 3 + 2] * dt;
      if (pos[i * 3 + 1] < -1 && P.gr[i] > 0) P.life[i] = 0; ang[i] += P.sp[i] * dt * .8; size[i] = P.s1[i] + (P.s0[i] - P.s1[i]) * k; col[i * 4] = P.c[i * 4]; col[i * 4 + 1] = P.c[i * 4 + 1]; col[i * 4 + 2] = P.c[i * 4 + 2];
      col[i * 4 + 3] = P.c[i * 4 + 3] * (add ? Math.pow(k, .7) : Math.min(1, k * 1.8) * Math.min(1, (1 - k) * 8 + .15)); }
      g.attributes.position.needsUpdate = g.attributes.aCol.needsUpdate = g.attributes.aSize.needsUpdate = g.attributes.aAng.needsUpdate = g.attributes.aTx.needsUpdate = true; };
    return P; }
  const FX = pool(coarse ? 2000 : 3600, THREE.AdditiveBlending), SM = pool(coarse ? 1400 : 2600, THREE.NormalBlending);
  const PQ = () => Q.part; // spawn less on lower quality
  const wind = new THREE.Vector2(Math.cos(windA), Math.sin(windA)).multiplyScalar(W0.wind * .25);
  function boom(p, s = 1, sound = true, wood = false) { const k = PQ(); for (let i = 0; i < 18 * s * k; i++) { const a = rnd(0, 6.283), u = rnd(-.3, 1), sp = rnd(3, 13) * s, r = Math.sqrt(1 - u * u); FX.add(p.x, p.y, p.z, Math.cos(a) * r * sp, u * sp + 3, Math.sin(a) * r * sp, rnd(.3, .75), rnd(3, 6) * s, rnd(7, 12) * s, 1, rnd(.6, .9), rnd(.35, .6), 1, 3, 2.5, 1); }
    for (let i = 0; i < 16 * s * k; i++) FX.add(p.x, p.y, p.z, rnd(-24, 24) * s, rnd(6, 28) * s, rnd(-24, 24) * s, rnd(.5, 1.2), rnd(.8, 1.4) * s, .3, 1, .8, .45, 1, 26, .5, 2);
    for (let i = 0; i < 10 * s * k; i++) SM.add(p.x + rnd(-2, 2), p.y + rnd(0, 2), p.z + rnd(-2, 2), rnd(-3, 3), rnd(2, 7), rnd(-3, 3), rnd(2.5, 4.5), rnd(3, 5) * s, rnd(10, 17) * s, .22, .21, .2, .5, -1.2, .6, 0);
    if (wood) debris(p, Math.round(10 * s));
    const L = flashL.reduce((a, b) => a.intensity < b.intensity ? a : b); L.position.copy(p); L.intensity = 1400 * s; if (sound) snd('boom', Math.min(1, 46 / Math.max(20, cam.position.distanceTo(p))) * s); }
  function splash(p, s = 1, sound = true) { const k = PQ(); for (let i = 0; i < 32 * s * k; i++) { const a = rnd(0, 6.283), r = rnd(0, 1.4) * s, up = rnd(10, 28) * s; SM.add(p.x + Math.cos(a) * r, .3, p.z + Math.sin(a) * r, Math.cos(a) * rnd(.5, 4.5) * s, up, Math.sin(a) * rnd(.5, 4.5) * s, rnd(.8, 1.4), rnd(1, 2) * s, rnd(2.8, 4.5) * s, 1, 1, 1, .7, 28, .25, 3); }
    for (let i = 0; i < 18 * s * k; i++) { const a = i / 18 * 6.283; SM.add(p.x, .25, p.z, Math.cos(a) * 9 * s, .8, Math.sin(a) * 9 * s, 1, 2 * s, 4.5 * s, 1, 1, 1, .42, 2, 1.6, 3); }
    foamAt(p.x, p.z, 7 * s); if (sound) snd('splash', Math.min(1, 56 / Math.max(20, cam.position.distanceTo(p))) * s); }
  const foams = []; function foamAt(x, z, r) { foams.push({ x, z, r, t: 0 }); }
  // wood splinters flying from a hit
  const debG = new THREE.BoxGeometry(.25, .12, 1.1), debM = new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: .9 }), DEB = new THREE.InstancedMesh(debG, debM, 160); DEB.frustumCulled = false; DEB.count = 160; scene.add(DEB); const debS = []; const dm4 = new THREE.Matrix4(), dq = new THREE.Quaternion(), de = new THREE.Euler(), dv = new THREE.Vector3(), d1 = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < 160; i++) { debS.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), w: new THREE.Vector3() }); DEB.setMatrixAt(i, dm4.makeScale(0, 0, 0)); } let debI = 0;
  function debris(p, n) { for (let i = 0; i < n * PQ(); i++) { const d = debS[debI]; debI = (debI + 1) % debS.length; d.on = true; d.p.copy(p); d.v.set(rnd(-12, 12), rnd(6, 20), rnd(-12, 12)); d.r.set(rnd(0, 6), rnd(0, 6), rnd(0, 6)); d.w.set(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)); } }

  /* ================= ships ================= */
  const MAT = { dark: new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: .8 }), gold: new THREE.MeshStandardMaterial({ color: 0xd8ad55, metalness: 1, roughness: .32 }), iron: new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: .85, roughness: .4 }), rope: new THREE.LineBasicMaterial({ color: 0x1a140e, transparent: true, opacity: .85 }), deck: new THREE.MeshStandardMaterial({ map: deckTex, roughness: .78 }) };
  /* Dec 15: the same better-looking ship as on the Open Sea (three-piece masts, rope ladders, jibs, a raked stern) */
  const shipLamps = new Set();
  function makeShip(o) { // o: {L, hullTex, mainTex, sailTex, flagTex, masts, guns, lampCol, castleCol}
    const G = new THREE.Group(), L = o.L, B = L * .3, D = L * .21, N = 26, M = 18, pos = [], uv = [], idx = [], gw = [[], []];
    const width = t => B / 2 * Math.pow(Math.sin(Math.min(1, t / .42) * Math.PI / 2), .85) * (1 - .18 * Math.max(0, (t - .82) / .18)), depth = t => D * (.62 + .38 * Math.sin(Math.PI * Math.min(1, t * 1.1))), top = t => D * .32 + D * (.62 * Math.pow(1 - t, 4) + .55 * Math.pow(t, 3.5));
    for (let i = 0; i <= N; i++) { const t = i / N, w = width(t), d = depth(t), tp = top(t), z = -L / 2 + t * L; for (let j = 0; j <= M; j++) { const ph = j / M * Math.PI, c = Math.cos(ph), s = Math.sin(ph), x = w * Math.sign(c) * Math.pow(Math.abs(c), .5) * (1 - .06 * Math.pow(s, 4)), y = tp - (d + tp) * Math.pow(s, 1.7) * (.15 + .85 * Math.min(1, s * 1.05));
      pos.push(x, y, z); uv.push(t * 2.2, 1 - Math.abs(j / M * 2 - 1)); } gw[0].push(new THREE.Vector3(width(t), tp, z)); gw[1].push(new THREE.Vector3(-width(t), tp, z)); }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); hg.setIndex(idx); hg.computeVertexNormals();
    const hm = new THREE.MeshStandardMaterial({ map: o.hullTex, roughness: .72, metalness: 0, side: THREE.DoubleSide }); G.add(new THREE.Mesh(hg, hm));
    // deck following the sheer
    const dp = [], du = [], di = []; for (let i = 0; i <= N; i++) { const a = gw[0][i], b = gw[1][i]; dp.push(a.x * .94, a.y - .08, a.z, b.x * .94, b.y - .08, b.z); du.push(1, i / N * 4, 0, i / N * 4); } for (let i = 0; i < N; i++) { const a = i * 2; di.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute(du, 2)); dg.setIndex(di); dg.computeVertexNormals(); const deck = new THREE.Mesh(dg, MAT.deck); deck.material.side = THREE.DoubleSide; G.add(deck);
    // gilded rails along both gunwales
    for (const side of gw) { const cv_ = new THREE.CatmullRomCurve3(side.map(p => p.clone().add(new THREE.Vector3(0, .12, 0)))); G.add(new THREE.Mesh(new THREE.TubeGeometry(cv_, 40, L * .009, 5, false), MAT.gold)); }
    // stern castle with lit windows, transom
    const ct = top(.9), cw = width(.9) * 1.7, cl = L * .2; /* the whole stern leans aft (rake), like a real ship's, instead of standing as a box */ const SG = new THREE.Group(), RAKE = .3, sy0 = ct - D * .08; SG.matrixAutoUpdate = false; SG.matrix.set(1, 0, 0, 0, 0, 1, 0, 0, 0, RAKE, 1, -RAKE * sy0, 0, 0, 0, 1); G.add(SG); const castle = new THREE.Mesh(new THREE.BoxGeometry(cw, D * .55, cl), [MAT.dark, MAT.dark, MAT.dark, MAT.dark, new THREE.MeshStandardMaterial({ color: 0x2a1c12, emissive: 0xffffff, emissiveMap: windowTex, emissiveIntensity: o.lampCol ? 2.4 : 1.6, map: windowTex, roughness: .6 }), MAT.dark]);
    castle.position.set(0, ct + D * .2, L * .41); SG.add(castle);
    { const poop = new THREE.Mesh(new THREE.BoxGeometry(cw * .82, D * .28, cl * .55), MAT.dark); poop.position.set(0, ct + D * .6, L * .445); SG.add(poop); const pr = new THREE.Mesh(new THREE.BoxGeometry(cw * .86, L * .01, cl * .57), MAT.gold); pr.position.set(0, ct + D * .75, L * .445); SG.add(pr);
      for (const [fw, fh, fy] of [[cw * 1.02, L * .012, ct + D * .47], [cw * 1.02, L * .012, ct - D * .07]]) { const fr = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, L * .01), MAT.gold); fr.position.set(0, fy, L * .41 + cl / 2 + L * .003); SG.add(fr); }
      for (const sx of [-1, 1]) { const fr = new THREE.Mesh(new THREE.BoxGeometry(L * .012, D * .56, L * .01), MAT.gold); fr.position.set(sx * cw * .5, ct + D * .2, L * .41 + cl / 2 + L * .003); SG.add(fr);
        const qgal = new THREE.Mesh(new THREE.BoxGeometry(L * .025, D * .38, cl * .5), [new THREE.MeshStandardMaterial({ color: 0x2a1c12, emissive: 0xffffff, emissiveMap: windowTex, emissiveIntensity: 1.4, map: windowTex, roughness: .6 }), MAT.dark, MAT.gold, MAT.dark, MAT.dark, MAT.dark]); qgal.rotation.y = sx > 0 ? 0 : Math.PI; qgal.position.set(sx * cw * .52, ct + D * .2, L * .43); SG.add(qgal); }
      const rud = new THREE.Mesh(new THREE.BoxGeometry(L * .012, D * 1.05, L * .05), MAT.dark); rud.position.set(0, ct - D * .55, L / 2 + L * .012); G.add(rud);
      const fc_ = new THREE.Mesh(new THREE.BoxGeometry(width(.12) * 1.75, D * .2, L * .13), MAT.dark); fc_.position.set(0, top(.07) + D * .07, -L / 2 + L * .085); G.add(fc_); const fcr = new THREE.Mesh(new THREE.BoxGeometry(width(.12) * 1.8, L * .008, L * .135), MAT.gold); fcr.position.set(0, top(.07) + D * .18, -L / 2 + L * .085); G.add(fcr);
      const fig = new THREE.Mesh(new THREE.ConeGeometry(L * .018, L * .07, 6), MAT.gold); fig.rotation.x = -Math.PI / 2 - .5; fig.position.set(0, top(0) - D * .12, -L / 2 - L * .03); G.add(fig); } const crail = new THREE.Mesh(new THREE.BoxGeometry(cw * 1.04, L * .012, cl * 1.02), MAT.gold); crail.position.set(0, ct + D * .48, L * .41); SG.add(crail);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(o.lampCol ? '#ff7a3a' : '#ffc46b'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); lamp.scale.setScalar(L * .16); lamp.position.set(0, ct + D * .95, L * .52 + RAKE * D * 1.0); G.add(lamp); shipLamps.add(lamp.material);
    const lampM = new THREE.Mesh(new THREE.SphereGeometry(L * .018, 8, 6), new THREE.MeshBasicMaterial({ color: o.lampCol || 0xffd28a })); lampM.position.copy(lamp.position); G.add(lampM);
    // bowsprit
    const bs = new THREE.Mesh(new THREE.CylinderGeometry(L * .008, L * .013, L * .32, 6), MAT.dark); bs.position.set(0, top(0) + L * .03, -L / 2 - L * .1); bs.rotation.x = Math.PI / 2 - .38; G.add(bs); const bowTip = new THREE.Vector3(0, top(0) + L * .09, -L / 2 - L * .24);
    // masts, yards, sails, rigging
    const masts = o.masts || 2, MZ = masts === 3 ? [.24, .47, .7] : masts === 2 ? [.33, .6] : [.45], MH = masts === 3 ? [.82, 1, .72] : [.9, .75], sails = [], rope = [], tops = [], fa = [];
    for (let m = 0; m < masts; m++) { const z = -L / 2 + MZ[m] * L, h = L * MH[m], base = top(MZ[m]) - .1; /* Dec 15 (owner: make the ships look better): the mast is three pieces, each thinner, with a platform (the top) and crosstrees where they meet */
      for (const [a0, a1, r0, r1] of [[0, .56, .017, .013], [.5, .86, .011, .0085], [.82, 1, .007, .005]]) { const mh = h * (a1 - a0), ms = new THREE.Mesh(new THREE.CylinderGeometry(L * r1, L * r0, mh, 8), MAT.dark); ms.position.set(0, base + h * (a0 + a1) / 2, z); G.add(ms); }
      tops.push(new THREE.Vector3(0, base + h, z));
      for (const [y1, wd] of [[.53, B * .42], [.845, B * .26]]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(wd, L * .008, L * .05), MAT.dark); pl.position.set(0, base + h * y1, z); G.add(pl); const ct_ = new THREE.Mesh(new THREE.BoxGeometry(wd * 1.25, L * .005, L * .008), MAT.gold); ct_.position.set(0, base + h * y1 + L * .006, z + L * .026); G.add(ct_); }
      for (const [y0, sw, sh, main] of [[.18, B * 2, h * .34, true], [.55, B * 1.6, h * .27, false], [.83, B * 1.15, h * .14, false]]) { const yy = base + h * y0;
        const yard = new THREE.Mesh(new THREE.CylinderGeometry(L * .0045, L * .0045, sw * 1.08, 6), MAT.dark); { const yc = new THREE.Mesh(new THREE.CylinderGeometry(L * .0085, L * .0085, sw * .36, 6), MAT.dark); yc.rotation.z = Math.PI / 2; yc.position.set(0, yy + sh, z); G.add(yc); } yard.rotation.z = Math.PI / 2; yard.position.set(0, yy + sh, z); G.add(yard);
        const sg = new THREE.PlaneGeometry(sw, sh, 10, 8), sp = sg.attributes.position; for (let i = 0; i < sp.count; i++) { const u = sp.getX(i) / sw + .5, vv = sp.getY(i) / sh + .5; sp.setZ(i, -Math.sin(Math.PI * u) * Math.sin(Math.PI * (.12 + .88 * vv)) * sw * .17); sp.setX(i, sp.getX(i) * (1 - .1 * (1 - vv))); } sg.translate(0, -sh / 2, 0); sg.computeVertexNormals();
        const isMain = main && m === (masts === 3 ? 1 : 0); const sm = new THREE.MeshStandardMaterial({ map: isMain ? o.mainTex : o.sailTex, side: THREE.DoubleSide, roughness: .95, alphaTest: .5, emissive: 0x2a2824, emissiveMap: isMain ? o.mainTex : o.sailTex });
        const sl = new THREE.Mesh(sg, sm); sl.position.set(0, yy + sh, z - L * .012); G.add(sl); sails.push(sl);
        const fb = new THREE.Mesh(new THREE.CylinderGeometry(L * .0095, L * .0095, sw * .9, 7), MAT.canvas || (MAT.canvas = new THREE.MeshStandardMaterial({ color: 0xc9bc9e, roughness: .95 }))); fb.rotation.z = Math.PI / 2; fb.position.set(0, yy + sh - L * .016, z - L * .006); fb.scale.set(.15, 1, .15); fb.visible = false; G.add(fb); sl.userData.furl = fb; }
      for (const s of [1, -1]) { const sh_ = []; for (let k = 0; k < 4; k++) { const gi = Math.round((MZ[m] + (k - 1.5) * .035) * N), g0 = gw[s > 0 ? 0 : 1][clamp(gi, 0, N)], a_ = new THREE.Vector3(s * B * .19, base + h * .53, z), b_ = g0.clone().add(new THREE.Vector3(s * L * .015, .1, 0)); rope.push(a_, b_); sh_.push([a_, b_]); rope.push(new THREE.Vector3(s * B * .12, base + h * .845, z), a_.clone()); }
        for (let r = 1; r < 9; r++) { const f = r / 9; for (let k = 0; k < 3; k++) rope.push(sh_[k][0].clone().lerp(sh_[k][1], f), sh_[k + 1][0].clone().lerp(sh_[k + 1][1], f)); }
        rope.push(new THREE.Vector3(0, base + h * .96, z), gw[s > 0 ? 0 : 1][clamp(Math.round((MZ[m] + .09) * N), 0, N)].clone()); }
      /* fore-and-aft sails: jibs from the foremast to the bowsprit, a spanker on the aftmost mast. They are taken in with the square sails. */
      if (m === 0) for (const [hy, sf, cy, cz] of [[.5, .55, .07, .1], [.78, 1, .13, .02]]) { const M_ = new THREE.Vector3(0, base + h * hy, z), Bt = new THREE.Vector3(0, top(0) + L * .09, -L / 2 - L * .24), S_ = new THREE.Vector3(0, top(0) + L * .03, -L / 2).lerp(Bt, sf), A_ = M_.clone().lerp(S_, .14), F_ = new THREE.Vector3(0, top(0) + L * cy, -L / 2 + L * cz); rope.push(M_, S_); const tg = new THREE.BufferGeometry().setFromPoints([A_, S_, F_]); tg.setAttribute('uv', new THREE.Float32BufferAttribute([.5, 1, 1, 0, 0, 0], 2)); tg.computeVertexNormals(); const jb = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ map: o.sailTex, side: THREE.DoubleSide, roughness: .95, emissive: 0x2a2824, emissiveMap: o.sailTex })); G.add(jb); fa.push(jb); }
      if (m === masts - 1 && masts > 1) { const p0 = new THREE.Vector3(0, base + h * .08, z + L * .02), p1 = new THREE.Vector3(0, base + h * .46, z + L * .02), p2 = new THREE.Vector3(0, base + h * .52, z + L * .23), p3 = new THREE.Vector3(0, base + h * .07, z + L * .27), qg = new THREE.BufferGeometry().setFromPoints([p0, p1, p2, p0, p2, p3]); qg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0], 2)); qg.computeVertexNormals(); const sp_ = new THREE.Mesh(qg, new THREE.MeshStandardMaterial({ map: o.sailTex, side: THREE.DoubleSide, roughness: .95, emissive: 0x2a2824, emissiveMap: o.sailTex })); G.add(sp_); fa.push(sp_);
        for (const [q0, q1] of [[p0, p3], [p1, p2]]) { const ln = q0.distanceTo(q1), bm = new THREE.Mesh(new THREE.CylinderGeometry(L * .005, L * .006, ln, 5), MAT.dark); bm.position.copy(q0).lerp(q1, .5); bm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q1.clone().sub(q0).normalize()); G.add(bm); } } }
    rope.push(tops[0], bowTip); for (let m = 0; m < tops.length - 1; m++) rope.push(tops[m], tops[m + 1]); rope.push(tops[tops.length - 1], new THREE.Vector3(0, top(1), L / 2));
    G.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rope), MAT.rope));
    // the flag at the masthead
    const tall = tops.reduce((a, b) => b.y > a.y ? b : a), fg = new THREE.PlaneGeometry(L * .19, L * .125, 10, 5); fg.translate(L * .095, 0, 0); const fl = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: o.flagTex, side: THREE.DoubleSide, roughness: .85 }));
    fl.position.set(0, tall.y - L * .062, tall.z); fl.rotation.y = Math.PI / 2; G.add(fl); fl.userData.base = Float32Array.from(fg.attributes.position.array);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(L * .004, L * .004, L * .2, 5), MAT.dark); pole.position.set(0, tall.y + L * .02, tall.z); G.add(pole);
    // cannons through the gunports, both sides
    const guns = []; const gN = o.guns || 4; for (const s of [1, -1]) for (let i = 0; i < gN; i++) { const t = .16 + .66 * i / Math.max(1, gN - 1), w = width(t), y = top(t) - (top(t) + depth(t)) * .17, gun = new THREE.Mesh(new THREE.CylinderGeometry(L * .012, L * .016, L * .09, 8), MAT.iron); gun.rotation.z = Math.PI / 2; gun.position.set(s * (w + L * .02), y, -L / 2 + t * L); G.add(gun); guns.push(gun); }
    G.traverse(m => { if (m.isMesh) m.layers.set(0); }); G.userData = { L, D, flag: fl, sails, fa, guns, bow: bowTip, ph: Math.random() * 6 }; return G; }
  function waveFlag(fl, t, amp) { const p = fl.geometry.attributes.position, b = fl.userData.base, xm = b[b.length - 3] || 1; for (let i = 0; i < p.count; i++) { const x = b[i * 3], y = b[i * 3 + 1]; p.array[i * 3 + 2] = (Math.sin(x * 1.4 - t * 8) + .4 * Math.sin(x * 3.1 + y * 2 - t * 13)) * amp * (x / xm); } p.needsUpdate = true; fl.geometry.computeVertexNormals(); }

  /* ================= quality ================= */
  let composer = null, bloomP = null, AddOns = null; const ft = []; let autoT = performance.now() + 5000;
  async function setQuality(name) { qName = name; Q = QUAL[name]; if (!renderer) return; renderer.setPixelRatio(Math.min(dpr, Q.pr) * (coarse && name === 'low' ? .85 : 1)); size(); buildSea(); setRefl(Q.refl);
    if (Q.bloom && !composer) { try { AddOns = AddOns || await import('/vendor/three-addons-170.min.js'); const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }); composer = new AddOns.EffectComposer(renderer, rt); composer.addPass(new AddOns.RenderPass(scene, cam));
      bloomP = new AddOns.UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), W0 === WX.night ? .45 : .42, .5, .95); composer.addPass(bloomP); const outP = new AddOns.OutputPass(); composer.addPass(outP); /* Dec 15: a pixel too bright for the glow buffers would turn into infinity and spread as black; drop it */ try { const hp = bloomP.materialHighPassFilter, t1 = 'vec4 texel = texture2D( tDiffuse, vUv );'; if (hp.fragmentShader.includes(t1)) { hp.fragmentShader = hp.fragmentShader.replace(t1, t1 + ' if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.); texel.rgb = min(texel.rgb, vec3(48.));'); hp.needsUpdate = true; } const t2 = 'gl_FragColor = texture2D( tDiffuse, vUv );'; if (outP.material.fragmentShader.includes(t2)) { outP.material.fragmentShader = outP.material.fragmentShader.replace(t2, 'gl_FragColor = clamp( texture2D( tDiffuse, vUv ), 0., 500. );'); outP.material.needsUpdate = true; } } catch (e) {} size(); } catch (e) { console.warn('bloom off', e); composer = null; } }
    if (!Q.bloom && composer) { composer.dispose && composer.dispose(); composer = null; } }
  function size() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.fov = w < h ? 66 : 50; cam.updateProjectionMatrix(); if (renderer) { renderer.setSize(w, h, false); if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); } }
    const s = h * (renderer ? renderer.getPixelRatio() : 1) * .5 / Math.tan(cam.fov * Math.PI / 360); FX.m.uniforms.uS.value = SM.m.uniforms.uS.value = s; rainM.uniforms.uS.value = s; }
  /* ================= weather: rain and lightning ================= */
  const RN = W0.rain ? 2600 : 0, rainPos = new Float32Array(Math.max(1, RN) * 6), rainG = new THREE.BufferGeometry(); rainG.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uS: { value: 400 }, uC: { value: C('#b8c4d0') } }, vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 uC;void main(){gl_FragColor=vec4(uC,.33);}' });
  const rain = new THREE.LineSegments(rainG, rainM); rain.frustumCulled = false; rain.layers.set(1); if (RN) scene.add(rain); const rainV = new THREE.Vector3(wind.x * 1.6, -42, wind.y * 1.6);
  for (let i = 0; i < RN; i++) { const x = rnd(-90, 90), y = rnd(0, 70), z = rnd(-90, 90); rainPos.set([x, y, z, x - rainV.x * .03, y - rainV.y * .03, z - rainV.z * .03], i * 6); }
  let boltT = rnd(4, 9), bolt = null; const boltM = new THREE.LineBasicMaterial({ color: new THREE.Color(4, 4.2, 5), transparent: true });
  function lightning() { const sx = cam.position.x + rnd(-300, 300), sz = cam.position.z - rnd(150, 450), pts = []; let x = sx, y = 260, z = sz; pts.push(new THREE.Vector3(x, y, z)); while (y > 0) { x += rnd(-14, 14); z += rnd(-8, 8); y -= rnd(10, 22); pts.push(new THREE.Vector3(x, Math.max(0, y), z)); }
    const seg = []; for (let i = 0; i < pts.length - 1; i++) seg.push(pts[i], pts[i + 1]); for (let b = 0; b < 3; b++) { let k = Math.floor(rnd(2, pts.length - 3)), p = pts[k].clone(); for (let j = 0; j < 5; j++) { const q = p.clone().add(new THREE.Vector3(rnd(-18, 18), -rnd(8, 18), rnd(-8, 8))); seg.push(p, q); p = q; } }
    if (bolt) { scene.remove(bolt); bolt.geometry.dispose(); } bolt = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), boltM); bolt.layers.set(1); scene.add(bolt); bolt.userData.t = .25; skyU.uFlash.value = 1.2; seaU.uFlash.value = 1; hemi.intensity = W0.amb * 3.5;
    snd('thunder', clamp(220 / cam.position.distanceTo(new THREE.Vector3(sx, 0, sz)), .25, 1), cam.position.distanceTo(new THREE.Vector3(sx, 0, sz)) / 340 * .5); }

  function muzzle(p, dir, s = 1) { const k = PQ(); for (let i = 0; i < 10 * k; i++) FX.add(p.x, p.y, p.z, dir.x * rnd(8, 22) + rnd(-2, 2), rnd(0, 3), dir.z * rnd(8, 22) + rnd(-2, 2), rnd(.12, .28), rnd(2.5, 4) * s, rnd(5, 7) * s, 1, .75, .45, 1, 0, 4, 1);
    FX.add(p.x, p.y, p.z, 0, 0, 0, .09, 7 * s, 9 * s, 1, .9, .7, 1, 0, 0, 2); for (let i = 0; i < 7 * k; i++) SM.add(p.x, p.y, p.z, dir.x * rnd(2, 7), rnd(.5, 2.5), dir.z * rnd(2, 7), rnd(2, 3.6), rnd(2, 3) * s, rnd(7, 11) * s, .8, .78, .76, .38, -.6, .9, 0);
    const L = flashL.reduce((a, b) => a.intensity < b.intensity ? a : b); L.position.copy(p); L.intensity = 500 * s; }
  function weatherStep(dt) {
    skyU.uFlash.value *= Math.pow(.006, dt); seaU.uFlash.value = skyU.uFlash.value; hemi.intensity += (W0.amb - hemi.intensity) * Math.min(1, dt * 6);
    if (W0.bolt) { boltT -= dt; if (boltT <= 0) { boltT = rnd(5, 13); lightning(); if (Math.random() < .4) setTimeout(() => alive && lightning(), 180); } } if (bolt) { bolt.userData.t -= dt; boltM.opacity = Math.max(0, bolt.userData.t * 4) * (Math.random() < .3 ? .3 : 1); if (bolt.userData.t <= 0) { scene.remove(bolt); bolt.geometry.dispose(); bolt = null; } }
    if (RN) { const cx = cam.position.x, cz = cam.position.z, nR = Math.floor(RN * (Q.rain / 2600)); for (let i = 0; i < RN; i++) { const o = i * 6; if (i >= nR) { rainPos[o + 1] = rainPos[o + 4] = -999; continue; } rainPos[o] += rainV.x * dt; rainPos[o + 1] += rainV.y * dt; rainPos[o + 2] += rainV.z * dt;
      if (rainPos[o + 1] < 0 || Math.abs(rainPos[o] - cx) > 95 || Math.abs(rainPos[o + 2] - cz) > 95) { if (rainPos[o + 1] < 0 && Math.random() < .08) SM.add(rainPos[o], .2, rainPos[o + 2], 0, 1.5, 0, .3, .3, .8, 1, 1, 1, .5, 6, 0, 3); rainPos[o] = cx + rnd(-90, 90); rainPos[o + 1] = rnd(30, 75); rainPos[o + 2] = cz + rnd(-90, 90); }
      rainPos[o + 3] = rainPos[o] - rainV.x * .028; rainPos[o + 4] = rainPos[o + 1] - rainV.y * .028; rainPos[o + 5] = rainPos[o + 2] - rainV.z * .028; } rainG.attributes.position.needsUpdate = true; }
  }
  function stepDebris(dt) {
    // splinters
    for (let i = 0; i < debS.length; i++) { const d = debS[i]; if (!d.on) continue; d.v.y -= 22 * dt; d.p.addScaledVector(d.v, dt); d.r.addScaledVector(d.w, dt); if (d.p.y < waveH(d.p.x, d.p.z, T)) { d.on = false; DEB.setMatrixAt(i, dm4.makeScale(0, 0, 0)); SM.add(d.p.x, .3, d.p.z, 0, 3, 0, .6, .6, 1.5, 1, 1, 1, .7, 8, .3, 3); continue; } de.set(d.r.x, d.r.y, d.r.z); dq.setFromEuler(de); dm4.compose(d.p, dq, d1); DEB.setMatrixAt(i, dm4); } DEB.instanceMatrix.needsUpdate = true;
  }

  /* ================= islands, arena edge, safe zone ================= */
  function seeded(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  const sandM = new THREE.MeshStandardMaterial({ color: 0xd9c49a, roughness: .95 }), rockM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, flatShading: true }), trunkM = new THREE.MeshStandardMaterial({ color: 0x6b4f33, roughness: .9 }), leafM = new THREE.MeshStandardMaterial({ color: 0x2f7a35, roughness: .8, side: THREE.DoubleSide });
  const islU = []; for (let i = 0; i < 14; i++) islU.push(new THREE.Vector4(0, 0, 0, 0));
  function island(x, z, r, seed) { const g = new THREE.Group(), rn = seeded(seed); g.position.set(x, 0, z);
    const beach = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.32, 3.2, 56, 1), sandM); beach.position.y = -.9; g.add(beach);
    const hg = new THREE.IcosahedronGeometry(r * .82, 4), p = hg.attributes.position, col = []; const hh = .45 + rn() * .55, ph = rn() * 10;
    for (let i = 0; i < p.count; i++) { let vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i); const n = Math.sin(vx * .21 + ph) * Math.cos(vz * .19 - ph) * .18 + Math.sin(vx * .53 + vz * .41) * .07 + (rn() - .5) * .05; const k = 1 + n; vx *= k; vz *= k; vy = vy > 0 ? vy * hh * k * (1 + .4 * Math.sin(vx * .1 + ph)) : vy * .1; p.setXYZ(i, vx, vy + .9, vz);
      const ht = vy / (r * .82 * hh + 1e-3), c = new THREE.Color(ht > .45 ? (ht > .85 && hh > .8 ? 0x8c8a80 : 0x3f7d3a) : ht > .18 ? 0x6d6152 : 0x8a7a64).offsetHSL(0, 0, (rn() - .5) * .06); col.push(c.r, c.g, c.b); }
    hg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); hg.computeVertexNormals(); g.add(new THREE.Mesh(hg, rockM));
    const palms = r > 18 ? 2 + Math.floor(rn() * 4) : rn() < .5 ? 1 : 0; for (let i = 0; i < palms; i++) { const a = rn() * 6.283, d = r * (.55 + rn() * .35), pg = new THREE.Group(), h = 9 + rn() * 7; pg.position.set(Math.cos(a) * d, 1.2, Math.sin(a) * d);
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(.28, .5, h, 6), trunkM); tr.position.y = h / 2; tr.rotation.z = (rn() - .5) * .35; pg.add(tr); const top = new THREE.Vector3(-Math.sin(tr.rotation.z) * h, h, 0);
      for (let k = 0; k < 7; k++) { const lf = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 6.5, 1, 4), leafM); const lp = lf.geometry.attributes.position; for (let j = 0; j < lp.count; j++) { const yy = lp.getY(j) + 3.25; lp.setZ(j, -yy * yy * .06); lp.setY(j, yy); } lf.geometry.computeVertexNormals(); lf.position.copy(top); lf.rotation.y = k / 7 * 6.283; lf.rotation.x = -1.05; pg.add(lf); }
      g.add(pg); }
    for (let i = 0; i < 3 + rn() * 4; i++) { const a = rn() * 6.283, d = r * (1.15 + rn() * .35), rk = new THREE.Mesh(new THREE.DodecahedronGeometry(1.2 + rn() * 2.4, 0), rockM); rk.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(rk.geometry.attributes.position.count * 3).fill(.45), 3)); rk.position.set(Math.cos(a) * d, -.4, Math.sin(a) * d); rk.rotation.set(rn() * 3, rn() * 3, rn() * 3); g.add(rk); }
    scene.add(g); return g; }
  I.isl.forEach((s, i) => { island(s[0], s[1], s[2], s[3]); if (i < islU.length) islU[i].set(s[0], s[1], s[2] * 1.2, 1); });
  seaU.uIsl.value = islU;
  // the edge of the arena: a ring of lit buoys
  const nB = Math.round(I.R / 9), bG = new THREE.CylinderGeometry(.7, 1.1, 2.6, 8), bM = new THREE.MeshStandardMaterial({ color: 0xd8382c, roughness: .6, emissive: 0x200000 }), BUOY = new THREE.InstancedMesh(bG, bM, nB); BUOY.frustumCulled = false; scene.add(BUOY);
  const bLp = new Float32Array(nB * 3); for (let i = 0; i < nB; i++) { const a = i / nB * 6.283; bLp.set([Math.cos(a) * I.R, 3, Math.sin(a) * I.R], i * 3); }
  const bLG = new THREE.BufferGeometry(); bLG.setAttribute('position', new THREE.BufferAttribute(bLp, 3)); const bL = new THREE.Points(bLG, new THREE.PointsMaterial({ map: glowTex('#ffb347'), size: 5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff })); bL.layers.set(1); scene.add(bL);
  let zoneWall = null; if (I.zone) { const zm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'uniform float uT;varying vec2 vU;void main(){float s=step(.5,fract(vU.x*240.+uT*.6));float a=(1.-vU.y)*(.28+.12*s)*smoothstep(0.,.08,vU.y+.02);gl_FragColor=vec4(1.,.18,.12,a);}' });
    zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 70, 160, 1, true), zm); zoneWall.position.y = 33; zoneWall.layers.set(1); scene.add(zoneWall); }

  /* ================= ships ================= */
  const SH = []; const me = I.you; let myTeam = me != null && I.ships[me] ? I.ships[me][5] : null;
  const hullCache = new Map(); function hullFor(key, wood, band, gold) { if (!hullCache.has(key)) hullCache.set(key, plankTex({ wood, band, bottom: '#2a1c14', rail: '#3b2616', gold, ports: 6 })); return hullCache.get(key); }
  function patternTex(kind, col) { const w = 512, c = mkCanvas(w, w), g = c.getContext('2d'); if (kind === 'stripes') { for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? '#efe6d2' : col; g.fillRect(0, i * w / 7, w, w / 7 + 1); } } else if (kind === 'quarter') { g.fillStyle = '#efe6d2'; g.fillRect(0, 0, w, w); g.fillStyle = col; g.fillRect(0, 0, w / 2, w / 2); g.fillRect(w / 2, w / 2, w / 2, w / 2); } return c; }
  function sailsFor(cos, col, fc) { const s = cos.sail; if (s === 'flag') return [clothTex(fc.c), clothTex(null)]; if (s === 'plain') return [clothTex(null), clothTex(null)]; if (s === 'dark') return [clothTex(null, { base: '#3b342d' }), clothTex(null, { base: '#3b342d' })]; if (s === 'crimson') return [clothTex(null, { base: '#8e1b1b' }), clothTex(null, { base: '#8e1b1b' })];
    const pc = patternTex(s, col); return [clothTex(pc), clothTex(pc)]; }
  const goldM = new THREE.MeshStandardMaterial({ color: 0xe0b45a, metalness: 1, roughness: .28 }), bronzeM = new THREE.MeshStandardMaterial({ color: 0x6a8a5a, metalness: .8, roughness: .4 }), paleM = new THREE.MeshStandardMaterial({ color: 0xe8d8c8, roughness: .5 });
  function figurehead(kind, L) { const g = new THREE.Group(), k = L / 11; if (kind === 'lion') { const h = new THREE.Mesh(new THREE.SphereGeometry(.55 * k, 12, 10), goldM); g.add(h); const mane = new THREE.Mesh(new THREE.TorusGeometry(.62 * k, .28 * k, 8, 16), goldM); mane.position.z = .15 * k; g.add(mane); }
    else if (kind === 'eagle') { const h = new THREE.Mesh(new THREE.SphereGeometry(.4 * k, 10, 8), goldM); g.add(h); for (const s of [1, -1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(2.2 * k, .08 * k, .7 * k), goldM); w.position.set(s * 1.1 * k, .3 * k, .4 * k); w.rotation.z = s * .5; w.rotation.y = s * .35; g.add(w); } const bk = new THREE.Mesh(new THREE.ConeGeometry(.15 * k, .5 * k, 6), goldM); bk.rotation.x = -Math.PI / 2; bk.position.z = -.45 * k; g.add(bk); }
    else if (kind === 'dragon') { const n = new THREE.Mesh(new THREE.ConeGeometry(.35 * k, 1.8 * k, 8), bronzeM); n.rotation.x = -1.1; g.add(n); const h = new THREE.Mesh(new THREE.BoxGeometry(.5 * k, .45 * k, 1 * k), bronzeM); h.position.set(0, .75 * k, -.55 * k); g.add(h); for (const s of [1, -1]) { const hr = new THREE.Mesh(new THREE.ConeGeometry(.08 * k, .6 * k, 5), goldM); hr.position.set(s * .2 * k, 1.1 * k, -.3 * k); hr.rotation.x = .6; g.add(hr); } }
    else if (kind === 'siren') { const b = new THREE.Mesh(new THREE.CapsuleGeometry(.22 * k, .9 * k, 4, 8), paleM); b.rotation.x = -.9; g.add(b); const t = new THREE.Mesh(new THREE.ConeGeometry(.25 * k, .9 * k, 8), goldM); t.position.set(0, -.55 * k, .4 * k); t.rotation.x = 2.4; g.add(t); }
    return g; }
  function makeFor(sid) { const [s, u, name, col, cls, team, cos, max] = I.ships[sid], n = ctx.nation(u) || { name, color: col }, colr = '#' + new THREE.Color(col || n.color || '#888').getHexString(), P = PAINT[cos.paint] || null, D = SHIPS[cls] || SHIPS.frigate, fc = flagCanvas(u, n);
    const hullT = P ? hullFor(cos.paint, P[0], P[1], P[2]) : hullFor('n' + colr, '#6b4528', colr, '#d6ab52'), [mainT, sailT] = sailsFor(cos, colr, fc), flagT = tex(fc.c);
    if (!fc.ready) fc.subs.push(() => { try { flagT.needsUpdate = true; if (cos.sail === 'flag') { const nt = clothTex(fc.c); SH[sid].m.userData.sails.forEach(x => { if (x.material.map === mainT) { x.material.map = nt; x.material.needsUpdate = true; } }); } } catch (e) {} });
    const m = makeShip({ L: D.L, hullTex: hullT, mainTex: mainT, sailTex: sailT, flagTex: flagT, masts: D.masts, guns: D.guns }); scene.add(m);
    if (cos.fig && cos.fig !== 'none') { const f = figurehead(cos.fig, D.L); f.position.copy(m.userData.bow).add(new THREE.Vector3(0, -.4, .9)); m.add(f); }
    const isMe = sid === me, ally = myTeam != null && I.mode === 'clash' && team === myTeam && !isMe, tc = I.mode === 'clash' ? TEAMC[team] : null;
    const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(name, isMe ? '#ffd36b' : ally ? '#7cf0a0' : tc && myTeam == null ? tc : '#ffffff'), depthWrite: false, transparent: true })); lab.scale.set(18, 4, 1); lab.renderOrder = 5; lab.layers.set(1); scene.add(lab);
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(7, .5), new THREE.MeshBasicMaterial({ color: 0x48e07a, depthWrite: false, transparent: true })); bar.layers.set(1); scene.add(bar);
    let ring = null; if (isMe || tc) { ring = new THREE.Mesh(new THREE.RingGeometry(D.L * .62, D.L * .68, 64), new THREE.MeshBasicMaterial({ color: isMe ? 0xffd36b : new THREE.Color(tc), transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.layers.set(1); scene.add(ring); }
    return { sid, u, name, col: colr, cls, team, cos, max, m, lab, bar, ring, buf: [], x: 0, z: 0, yaw: 0, v: 0, hp: max, fl: 0, sinkT: 0, smokeT: 0, L: D.L, seenHit: 0 }; }
  I.ships.forEach((s, i) => { SH[i] = makeFor(i); });
  const MY = me != null ? SH[me] : null; let follow = me != null ? me : 0;
  const isFoe = s => MY ? (s.sid !== me && (I.mode === 'clash' ? s.team !== myTeam : true)) : true;

  /* ================= cannonballs and effects ================= */
  const balls = new Map(), ballGeo = new THREE.SphereGeometry(.42, 10, 8), ballMat = new THREE.MeshStandardMaterial({ color: 0x0e0e0e, metalness: .7, roughness: .35 }), chainGeo = new THREE.CapsuleGeometry(.3, 1.6, 4, 8);
  function spawnBalls(e) { const [, sid, side, first, chain, L] = e, S = SH[sid]; if (!S) return; const n = L.length / 5, dist = MY ? Math.hypot(S.x - (SH[follow] || S).x, S.z - (SH[follow] || S).z) : 100;
    for (let i = 0; i < n; i++) { const x = L[i * 5] / 10, z = L[i * 5 + 1] / 10, vx = L[i * 5 + 2] / 10, vz = L[i * 5 + 3] / 10, life = L[i * 5 + 4] / 1000, m = new THREE.Mesh(chain ? chainGeo : ballGeo, ballMat); if (chain) m.rotation.z = Math.PI / 2; scene.add(m);
      balls.set(first + i, { m, x, z, vx, vz, t: 0, life, chain, sid, delay: i * .045 }); setTimeout(() => { if (!alive) return; const dir = new THREE.Vector3(vx, 0, vz).normalize(); muzzle(new THREE.Vector3(x, 2.4, z), dir, .65); }, i * 45); }
    snd('cannon', clamp(90 / Math.max(30, dist), .08, 1)); if (n > 3) snd('cannon', clamp(70 / Math.max(30, dist), .06, .8), .12); }
  function killBall(id, how, x, z) { const b = balls.get(id); if (b) { scene.remove(b.m); balls.delete(id); } if (how === 'rock') { const p = new THREE.Vector3(x != null ? x : b ? b.x : 0, 2, z != null ? z : b ? b.z : 0); for (let i = 0; i < 16 * PQ(); i++) SM.add(p.x, p.y, p.z, rnd(-5, 5), rnd(2, 9), rnd(-5, 5), rnd(1, 2), 1.5, 5, .55, .5, .45, .7, 3, .5, 0); for (let i = 0; i < 8 * PQ(); i++) FX.add(p.x, p.y, p.z, rnd(-14, 14), rnd(4, 14), rnd(-14, 14), rnd(.3, .6), 1, .2, 1, .8, .5, 1, 24, .5, 2); snd('wood', .3); } }
  const nums = [];
  function dmgNum(p, text, col, big) { const c = mkCanvas(256, 96), g = c.getContext('2d'); g.font = `900 ${big ? 60 : 46}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(text, 128, 50); g.fillStyle = col; g.fillText(text, 128, 50);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), depthTest: false, transparent: true })); s.renderOrder = 10; s.layers.set(1); const k = big ? 14 : 10; s.scale.set(k, k * .375, 1); s.position.copy(p); scene.add(s); nums.push({ s, t: 0, vx: rnd(-3, 3) }); }
  let shakeA = 0; const shake = a => { if (!reduced) shakeA = Math.max(shakeA, a); };
  function flashRed() { root.classList.remove('svhurt'); void root.offsetWidth; root.classList.add('svhurt'); }

  /* ================= HUD ================= */
  const MODEN = { duel: 'Duel', clash: 'Alliance clash', ffa: 'Free-for-all' }, CLSN = { sloop: 'Sloop', frigate: 'Frigate', galleon: 'Galleon' };
  const hud = document.createElement('div'); hud.className = 'svhud'; hud.innerHTML = `
   <div class="svtop"><div class="svtt"><b>${MODEN[I.mode]}</b><span id="svtime"></span></div><div class="svsub" id="svsub"></div><div class="svduel" id="svduel"></div></div>
   <div class="svtl"><button class="svbtn" type="button" data-sv="leave">✕ Leave</button><button class="svbtn sq" type="button" data-sv="mute" aria-label="Sound on or off">${muted ? '🔇' : '🔊'}</button><button class="svbtn sq" type="button" data-sv="q" aria-label="Graphics quality">⚙</button><button class="svbtn sq" type="button" data-sv="board" aria-label="Scoreboard">☰</button>
    <div class="svqm" id="svqm">${Object.entries(QN).map(([k, n]) => `<button type="button" data-sv="qset" data-q="${k}">${n}${k === 'auto' ? ' <small>(recommended)</small>' : k === 'high' ? ' <small>reflections + glow</small>' : k === 'low' ? ' <small>fastest</small>' : ''}</button>`).join('')}<label class="svopt"><input type="checkbox" id="svauto"> Auto-fire broadsides</label><label class="svopt"><input type="checkbox" id="svlab" checked> Ship names</label></div></div>
   <div class="svtr"><canvas id="svmap" width="360" height="360" aria-label="Map of the battle"></canvas><div class="svfeed" id="svfeed" aria-live="polite"></div></div>
   ${MY ? `<div class="svme"><div class="svcls">${CLSN[MY.cls]} · <span id="svspn"></span></div><div class="svhull"><span>Hull</span><div><i id="svhullf"></i></div><b id="svhullt"></b></div><div class="svsails" id="svsails" aria-label="Sails"></div></div>
   <div class="svctl"><button type="button" class="svfire port" data-sv="fire" data-s="1" aria-label="Fire the port (left) broadside"><i></i><span>◀ PORT</span></button><button type="button" class="svfire sp" data-sv="sp" aria-label="Special move"><i></i><span id="svspi">★</span></button><button type="button" class="svfire star" data-sv="fire" data-s="2" aria-label="Fire the starboard (right) broadside"><i></i><span>STARBOARD ▶</span></button></div>` : `<div class="svwatch"><button class="svbtn" type="button" data-sv="prev">◀</button><span id="svwn"></span><button class="svbtn" type="button" data-sv="next">▶</button></div>`}
   <div class="svcheer"><button class="svbtn sq" type="button" data-sv="cheers" aria-label="Cheer">😀</button><div class="svcr" id="svcr">${(['👏', '🔥', '😂', '😱', '💀', '🎯', '⚓', '🏆', 'GG']).map((e, i) => `<button type="button" data-sv="cheer" data-i="${i}">${e}</button>`).join('')}</div></div>
   <div class="svkeys">${MY ? (coarse ? 'Left side: drag to steer and set your sails' : 'A/D steer · W/S sails · Q/E fire left/right · Space both · F special · Tab scores · drag to look') : 'Spectating · drag to look · ◀ ▶ switch ships'}</div>
   <div class="svmsg" id="svmsg"></div><div class="svbig" id="svbig"></div><div class="svstick" id="svstick"><i></i></div><div class="svfloat" id="svfloat"></div>
   <div class="svboard svscroll" id="svboardp"></div><div class="svend svscroll" id="svend"></div><div class="svrep" id="svrep"></div>`;
  root.appendChild(hud); root.querySelector('.svload').remove();
  const $ = id => root.querySelector('#' + id), mapC = $('svmap'), mapG = mapC.getContext('2d');
  const auto = $('svauto'), labOn = $('svlab'); auto.checked = coarse; try { const v = localStorage.getItem('svauto'); if (v != null) auto.checked = v === '1'; } catch (e) {}
  auto.addEventListener('change', () => { try { localStorage.setItem('svauto', auto.checked ? '1' : '0'); } catch (e) {} });
  let msgT = 0; function msg(t, cls, ms) { const e = $('svmsg'); e.textContent = t; e.className = 'svmsg on ' + (cls || ''); clearTimeout(msgT); msgT = setTimeout(() => { e.className = 'svmsg'; }, ms || 1600); }
  let bigT = 0; function big(t, cls, ms) { const e = $('svbig'); e.innerHTML = t; e.className = 'svbig on ' + (cls || ''); clearTimeout(bigT); bigT = setTimeout(() => { e.className = 'svbig'; }, ms || 1800); }
  function feed(html) { const f = $('svfeed'), d = document.createElement('div'); d.innerHTML = html; f.prepend(d); while (f.children.length > 5) f.lastChild.remove(); setTimeout(() => d.classList.add('old'), 7000); setTimeout(() => d.remove(), 9000); }
  function floatCheer(e, name, spect) { const f = $('svfloat'), d = document.createElement('div'); d.className = 'svfe'; d.style.left = (20 + Math.random() * 60) + '%'; d.innerHTML = `<b>${ctx.esc(e)}</b><small>${ctx.esc(name)}${spect ? ' 👀' : ''}</small>`; f.appendChild(d); setTimeout(() => d.remove(), 2600); }
  const nameOf = sid => SH[sid] ? ctx.esc(SH[sid].name) : 'the sea';
  function board() { const rows = SH.map(s => s).sort((a, b) => (b.fl & 1 ? -1 : 0) - (a.fl & 1 ? -1 : 0) || (stats[b.sid] || {}).dmg - (stats[a.sid] || {}).dmg || b.hp - a.hp);
    $('svboardp').innerHTML = `<b>Scores</b><table><tr><th>Ship</th><th>Class</th><th>Hull</th><th>Damage</th><th>Sunk</th></tr>${rows.map(s => `<tr class="${s.sid === me ? 'me' : ''} ${s.fl & 1 ? 'dead' : ''}"><td>${I.mode === 'clash' ? `<i style="background:${TEAMC[s.team]}"></i>` : ''}${ctx.esc(s.name)}</td><td>${CLSN[s.cls]}</td><td>${s.fl & 1 ? '💀' : Math.ceil(s.hp)}</td><td>${Math.round((stats[s.sid] || {}).dmg || 0)}</td><td>${(stats[s.sid] || {}).sinks || 0}</td></tr>`).join('')}</table>`; }
  const stats = {}; SH.forEach(s => stats[s.sid] = { dmg: 0, sinks: 0, hits: 0, shots: 0 });

  /* ================= controls ================= */
  const keys = {}; let thr = 0, rud = 0, sail = 0, fireBits = 0, lastSent = 0, sentKey = ''; const SAILS = [-.3, 0, .34, .67, 1]; let sailI = 1;
  const setSail = i => { sailI = clamp(i, 0, 4); thr = SAILS[sailI]; };
  const kd = e => { if (e.target && /input|textarea|select/i.test(e.target.tagName) && e.target.type !== 'checkbox') return; const k = e.key.toLowerCase(); if (keys[k] && !['a', 'd', 'arrowleft', 'arrowright'].includes(k)) { if (k === 'tab') e.preventDefault(); return; } keys[k] = true; audio();
    if (k === 'tab') { e.preventDefault(); board(); $('svboardp').classList.add('on'); } if (!MY || replay) return;
    if (k === 'w' || k === 'arrowup') { setSail(sailI + 1); e.preventDefault(); } if (k === 's' || k === 'arrowdown') { setSail(sailI - 1); e.preventDefault(); } if (k === 'q') fireBits |= 1; if (k === 'e') fireBits |= 2; if (k === ' ') { fireBits |= 3; e.preventDefault(); } if (k === 'f') fireBits |= 4; if (k === 'c') camMode = (camMode + 1) % 2; if (k.startsWith('arrow')) e.preventDefault(); };
  const ku = e => { const k = e.key.toLowerCase(); keys[k] = false; if (k === 'tab') $('svboardp').classList.remove('on'); };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  let stick = null, look = null, orbit = 0, pitch = 0, zoom = 1, camMode = 0; const stk = $('svstick');
  root.addEventListener('pointerdown', e => { audio(); if (e.target.closest('[data-sv]') || e.target !== cv) return; $('svqm').classList.remove('on'); $('svcr').classList.remove('on');
    if (MY && !replay && coarse && e.clientX < innerWidth * .5) { stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, thr0: thr }; stk.style.left = e.clientX + 'px'; stk.style.top = e.clientY + 'px'; stk.classList.add('on'); cv.setPointerCapture(e.pointerId); }
    else { look = { id: e.pointerId, x: e.clientX, y: e.clientY, o: orbit, p: pitch }; cv.setPointerCapture(e.pointerId); } });
  root.addEventListener('pointermove', e => { if (stick && e.pointerId === stick.id) { let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0; const l = Math.hypot(dx, dy), m = 60; if (l > m) { dx *= m / l; dy *= m / l; } stick.dx = dx / m; stick.dy = dy / m; stk.firstChild.style.transform = `translate(${dx}px,${dy}px)`; return; }
    if (look && e.pointerId === look.id) { orbit = look.o - (e.clientX - look.x) * .006; pitch = clamp(look.p + (e.clientY - look.y) * .004, -.5, .9); } });
  const endP = e => { if (stick && e.pointerId === stick.id) { stick = null; stk.classList.remove('on'); stk.firstChild.style.transform = ''; rud = 0; } if (look && e.pointerId === look.id) look = null; };
  root.addEventListener('pointerup', endP); root.addEventListener('pointercancel', endP);
  root.addEventListener('wheel', e => { zoom = clamp(zoom * (e.deltaY > 0 ? 1.1 : .9), .55, 2.4); }, { passive: true });
  hud.querySelectorAll('[data-sv="fire"],[data-sv="sp"]').forEach(b => b.addEventListener('touchstart', e => { e.preventDefault(); audio(); if (b.dataset.sv === 'sp') fireBits |= 4; else fireBits |= +b.dataset.s; }, { passive: false }));
  root.addEventListener('click', e => { const b = e.target.closest('[data-sv]'); if (!b) return; const k = b.dataset.sv; snd('blip', .5);
    if (k === 'fire') fireBits |= +b.dataset.s; else if (k === 'sp') fireBits |= 4; else if (k === 'leave') { if (MY && !over && state === 'live' && !(SH[me].fl & 1) && !confirm('Leave the battle? Your ship stays on the water without you and can still be sunk.')) return; close(); }
    else if (k === 'mute') { muted = !muted; b.textContent = muted ? '🔇' : '🔊'; try { localStorage.setItem('b3mute', muted ? '1' : '0'); } catch (er) {} if (muted && AC) { AC.close(); AC = null; } else audio(); }
    else if (k === 'q') $('svqm').classList.toggle('on'); else if (k === 'qset') { qPref = b.dataset.q; try { localStorage.setItem('svq', qPref); } catch (er) {} setQuality(qPref === 'auto' ? (coarse || dpr > 2.5 ? 'medium' : 'high') : qPref); autoT = performance.now() + 4000; ft.length = 0; $('svqm').classList.remove('on'); msg(`Graphics: ${QN[qPref]}`, '', 1200); }
    else if (k === 'board') { board(); $('svboardp').classList.toggle('on'); } else if (k === 'cheers') $('svcr').classList.toggle('on'); else if (k === 'cheer') { wsend(['c', +b.dataset.i]); $('svcr').classList.remove('on'); }
    else if (k === 'prev' || k === 'next') cycle(k === 'next' ? 1 : -1); else if (k === 'home') close(); else if (k === 'rematch') rematch(); else if (k === 'replay') startReplay(b.dataset.r === 'full');
    else if (k === 'rp') { rp.play = !rp.play; } else if (k === 'rs') { rp.speed = rp.speed === 1 ? 2 : rp.speed === 2 ? .5 : 1; } else if (k === 'rx') stopReplay(); });
  function cycle(d) { const live = SH.filter(s => !(s.fl & 1)); const list = live.length ? live : SH; const i = list.findIndex(s => s.sid === follow); follow = list[(i + d + list.length) % list.length].sid; }

  /* ================= server messages ================= */
  let state = I.state, over = false, zone = I.zone ? I.zone.r : 0, zoneT = I.zone || null, relAt = [0, 0, 0], ping = 0; const rec = [];
  let replay = false;
  function onSnap(a, live) { const [, tick, t, st, flat, ev, z, rel] = a; if (live) { const o = t - Date.now(); off = Math.abs(o - off) > 400 ? o : off * .9 + o * .1; rec.push(a); if (rec.length > 7000) rec.shift(); }
    for (let i = 0; i < flat.length; i += 7) { const S = SH[flat[i]]; if (!S) continue; S.buf.push({ t, x: flat[i + 1] / 10, z: flat[i + 2] / 10, yaw: flat[i + 3] / 100, v: flat[i + 4] / 10, hp: flat[i + 5] / 10, fl: flat[i + 6] }); if (S.buf.length > 8) S.buf.shift(); }
    if (z) zone = z[0]; if (rel && live) { const n = Date.now(); relAt = [n + rel[0], n + rel[1], n + rel[2]]; }
    if (st !== state) { if (st === 'live' && state === 'count') { big('FIGHT!', 'gold', 1400); snd('horn', 1); } state = st; }
    for (const e of ev) onEv(e, live); }
  function onEv(e, live) { const k = e[0];
    if (k === 'f') { spawnBalls(e); stats[e[1]].shots += e[5].length / 5; }
    else if (k === 'h') { const [, sid, d10, crit, x10, z10, by, bid] = e, S = SH[sid], d = d10 / 10, p = new THREE.Vector3(x10 / 10, 2.6, z10 / 10); if (bid >= 0) killBall(bid); if (by >= 0 && stats[by] && by !== sid) { stats[by].dmg += d; stats[by].hits++; }
      if (S) { boom(p, crit ? 1 : .55, false, true); const dist = cam.position.distanceTo(p); snd('boom', clamp(60 / Math.max(20, dist), .05, 1) * (crit ? 1 : .7)); snd('wood', clamp(50 / Math.max(20, dist), .05, .8), .03);
        const mine = by === me && me != null, hurtMe = sid === me && me != null, fol = !MY && (sid === follow || by === follow); if (mine || hurtMe || fol || crit) dmgNum(p.clone().add(new THREE.Vector3(0, 4, 0)), (crit ? 'CRIT ' : '') + (hurtMe ? '−' : '') + d.toFixed(d < 10 ? 1 : 0), hurtMe ? '#ff7a6a' : crit ? '#ffd23a' : '#ffffff', crit);
        if (hurtMe && live) { shake(crit ? 1.2 : .6); flashRed(); } if (mine && live) { hitMark(crit); } } }
    else if (k === 'r') killBall(e[1], 'rock');
    else if (k === 'k') { const [, sid, by] = e, S = SH[sid]; if (!S) return; if (by >= 0 && stats[by] && by !== sid) stats[by].sinks++; const p = new THREE.Vector3(S.x, 3, S.z); boom(p, 1.6, true, true); setTimeout(() => alive && boom(p.clone().add(new THREE.Vector3(rnd(-3, 3), 1, rnd(-3, 3))), 1.1, false, true), 260); splash(p, 1.4, false);
      feed(by >= 0 && by !== sid ? `<b>${nameOf(by)}</b> sank <b>${nameOf(sid)}</b>` : `<b>${nameOf(sid)}</b> went down`);
      if (sid === me && live) { big(`SUNK${by >= 0 && by !== sid ? `<small>by ${nameOf(by)}</small>` : ''}`, 'bad', 3200); follow = by >= 0 && by !== sid ? by : follow; snd('horn', .6); }
      else if (by === me && live) big(`You sank <span>${nameOf(sid)}</span>!`, 'gold', 2200); }
    else if (k === 'sp') { const [, sid, kind] = e, S = SH[sid]; if (!S) return; if (kind === 'smoke') S.smokeT = 6.5; if (kind === 'ram') { for (let i = 0; i < 30 * PQ(); i++) SM.add(S.x + rnd(-3, 3), 1, S.z + rnd(-3, 3), rnd(-6, 6), rnd(3, 8), rnd(-6, 6), 1, 1.5, 4, 1, 1, 1, .7, 12, .4, 3); }
      if (sid === me && live) msg(kind === 'ram' ? '⚡ Ramming speed! Hit an enemy ship.' : kind === 'chain' ? '⛓ Chain shot loaded: your next broadside slows them down.' : '💨 Smoke screen: half their shots will miss you.', 'gold', 1800);
      else if (live && isFoe(S) && MY && Math.hypot(S.x - MY.x, S.z - MY.z) < 260) msg(`${S.name}: ${kind === 'ram' ? '⚡ ramming speed!' : kind === 'chain' ? '⛓ chain shot loaded' : '💨 smoke screen'}`, '', 1400); }
    else if (k === 'c') { floatCheer(e[1], e[2], e[3]); if (live) snd('blip', .4); }
    else if (k === 'go') { }
    else if (k === 'x') { if (!replay) endScreen(e[1]); } }
  function hitMark(crit) { const h = document.createElement('div'); h.className = 'svhit' + (crit ? ' crit' : ''); h.textContent = '✕'; hud.appendChild(h); setTimeout(() => h.remove(), 450); snd('blip', .6); }

  /* ================= end screen, rematch, replay ================= */
  let res = I.res || null;
  function endScreen(r) { res = r; over = true; hud.classList.add('over'); const mine = MY ? r.ships.find(s => s.sid === me) : null, n = r.ships.length; let head, cls;
    if (!mine) { const w = r.ships.find(s => s.place === 1 && (s.won || r.mode === 'ffa')); head = w ? `${ctx.esc(w.name)} wins` : 'A draw'; cls = 'win'; }
    else if (r.mode === 'ffa') { head = mine.place === 1 ? 'VICTORY!' : `#${mine.place} of ${n}`; cls = mine.place <= 3 ? 'win' : 'lose'; } else { head = mine.won ? 'VICTORY!' : r.ships.some(s => s.won) ? 'DEFEAT' : 'DRAW'; cls = mine.won ? 'win' : 'lose'; }
    const acc = mine && mine.shots ? Math.round(mine.hits / mine.shots * 100) : 0;
    $('svend').innerHTML = `<div><div class="svhead ${cls}">${head}</div>${mine ? `<div class="svgrid"><span>Damage</span><b>${mine.dmg}</b><span>Ships sunk</span><b>${mine.sinks}</b><span>Accuracy</span><b>${acc}% <small>(${mine.hits}/${mine.shots})</small></b><span>Rating</span><b>${mine.elo} <small class="${mine.de >= 0 ? 'up' : 'dn'}">${mine.de >= 0 ? '+' : ''}${mine.de}</small> · ${mine.rank}</b>${mine.pr ? `<span>Prestige</span><b>+${mine.pr}</b>` : ''}${r.pot && mine.won ? `<span>Pot won</span><b>${ctx.moneyS(r.pot)}</b>` : ''}</div>` : ''}
      <table class="svres">${r.ships.slice().sort((a, b) => a.place - b.place || b.dmg - a.dmg).map(s => `<tr class="${s.sid === me ? 'me' : ''}"><td>${r.mode === 'ffa' ? '#' + s.place : s.won ? '🏆' : ''}</td><td>${ctx.esc(s.name)}</td><td>${s.dmg} dmg</td><td>${s.sinks} 💀</td></tr>`).join('')}</table>
      <div class="svbtns"><button type="button" data-sv="replay">▶ Replay the finish</button><button type="button" data-sv="replay" data-r="full">Full replay</button>${MY && r.mode === 'duel' ? '<button type="button" data-sv="rematch">⚔ Rematch</button>' : ''}<button type="button" data-sv="home" class="pri">Back to my nation</button></div></div>`;
    setTimeout(() => { if (alive && !replay) $('svend').classList.add('on'); }, 1600); if (mine && (mine.won || mine.place === 1)) setTimeout(() => alive && confetti(), 1700); }
  function confetti() { for (let i = 0; i < 90; i++) { const d = document.createElement('i'); d.className = 'svcf'; d.style.left = Math.random() * 100 + '%'; d.style.background = ['#ffd36b', '#ff6b5b', '#6bd3ff', '#7cf0a0', '#ffffff'][i % 5]; d.style.animationDelay = Math.random() * .6 + 's'; d.style.animationDuration = 2 + Math.random() * 1.6 + 's'; hud.appendChild(d); setTimeout(() => d.remove(), 4400); } }
  async function rematch() { const o = I.ships.find(s => s[0] !== me); if (!o) return; try { const r = await ctx.api('POST', '/api/sea', { op: 'challenge', to: o[1], cls: MY.cls, wager: I.wager || 0 }); ctx.toast(r.msg || 'Challenge sent.'); close(); } catch (e) { msg(String(e.message || e), 'bad', 2500); } }
  const rp = { play: true, speed: 1, i: 0, t: 0, t0: 0, t1: 0 };
  function resetWorld() { for (const b of balls.values()) scene.remove(b.m); balls.clear(); for (const s of SH) { s.buf = []; s.sinkT = 0; s.smokeT = 0; } for (const k in stats) stats[k] = { dmg: 0, sinks: 0, hits: 0, shots: 0 }; $('svfeed').innerHTML = ''; }
  function startReplay(full) { if (!rec.length) return; replay = true; $('svend').classList.remove('on'); resetWorld(); rp.t0 = rec[0][2]; rp.t1 = rec[rec.length - 1][2]; const from = full ? rp.t0 : Math.max(rp.t0, rp.t1 - 22000); rp.i = rec.findIndex(a => a[2] >= from); if (rp.i < 0) rp.i = 0; rp.t = rec[rp.i][2]; rp.play = true; rp.speed = 1;
    for (let j = Math.max(0, rp.i - 3); j < rp.i; j++) onSnap(rec[j], false); $('svrep').classList.add('on'); repBar(); }
  function stopReplay() { replay = false; $('svrep').classList.remove('on'); resetWorld(); const last = rec[rec.length - 1]; if (last) { const lt = last[2]; for (const a of rec.slice(-3)) onSnap([a[0], a[1], a[2], a[3], a[4], [], a[6]], false); } $('svend').classList.add('on'); }
  function repBar() { const k = (rp.t - rp.t0) / Math.max(1, rp.t1 - rp.t0); $('svrep').innerHTML = `<b>⏮ Replay</b><button type="button" data-sv="rp">${rp.play ? '⏸' : '▶'}</button><button type="button" data-sv="rs">${rp.speed}×</button><div class="svrb"><i style="width:${(k * 100).toFixed(1)}%"></i></div><button type="button" data-sv="rx">Done</button>`; }
  let repBarT = 0;

  /* ================= quality / loop ================= */
  setRefl(Q.refl); const camPos = new THREE.Vector3(0, 220, I.R * 1.1), camLook = new THREE.Vector3(), tmp = new THREE.Vector3(); let intro = 1, mapT = 0, autoFireT = 0;
  if (MY) { const b = MY; camPos.set(0, 160, 0); }
  function lerpAng(a, b, k) { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; }
  function sample(S, rt) { const B = S.buf; if (!B.length) return; let a = B[0], b = B[B.length - 1]; if (rt >= b.t) { const ex = Math.min(.25, (rt - b.t) / 1000); const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw); S.x = b.x + fx * b.v * ex; S.z = b.z + fz * b.v * ex; S.yaw = b.yaw; S.v = b.v; S.hp = b.hp; S.fl = b.fl; return; }
    for (let i = B.length - 1; i > 0; i--) if (B[i - 1].t <= rt) { a = B[i - 1]; b = B[i]; break; } const k = clamp((rt - a.t) / Math.max(1, b.t - a.t), 0, 1); S.x = a.x + (b.x - a.x) * k; S.z = a.z + (b.z - a.z) * k; S.yaw = lerpAng(a.yaw, b.yaw, k); S.v = a.v + (b.v - a.v) * k; S.hp = b.hp; S.fl = b.fl; }
  let last = performance.now();
  function frame(now) { if (!alive) return; raf = requestAnimationFrame(frame); if (document.hidden) { last = now; return; } const dt = Math.min(.05, (now - last) / 1000); last = now; T += dt; seaU.uT.value = T; skyU.uT.value = T; if (zoneWall) zoneWall.material.uniforms.uT.value = T;
    if (qPref === 'auto' && now > autoT) { ft.push(dt); if (ft.length >= 90) { const avg = ft.reduce((a, b) => a + b, 0) / ft.length; ft.length = 0; if (avg > .026 && qName !== 'low') { setQuality(qName === 'high' ? 'medium' : 'low'); autoT = now + 4000; msg(`Graphics lowered to ${QN[qName]} to keep it smooth`, '', 1800); } } }
    // replay clock
    if (replay) { if (rp.play) { rp.t += dt * 1000 * rp.speed; while (rp.i < rec.length && rec[rp.i][2] <= rp.t) onSnap(rec[rp.i++], false); if (rp.i >= rec.length) { rp.play = false; } } if (now - repBarT > 250) { repBarT = now; repBar(); } }
    const rt = replay ? rp.t - 120 : sNow() - 160;
    // controls → server
    if (MY && !replay && !over) { let r = 0; if (keys.a || keys.arrowleft) r -= 1; if (keys.d || keys.arrowright) r += 1; if (stick) { r = clamp(stick.dx * 1.3, -1, 1); const want = clamp(stick.thr0 - stick.dy * 1.4, -.3, 1); thr = want; sailI = SAILS.reduce((bi, v, i) => Math.abs(v - thr) < Math.abs(SAILS[bi] - thr) ? i : bi, 0); } rud = stick ? r : r;
      if (auto.checked && now > autoFireT && !(MY.fl & 1) && state === 'live') { autoFireT = now + 250; for (const side of [1, 2]) { if (Date.now() < relAt[side - 1]) continue; if (targetIn(side === 1 ? -1 : 1)) fireBits |= side; } }
      const key = thr.toFixed(2) + '|' + rud.toFixed(2); if (fireBits || key !== sentKey || now - lastSent > 900) { wsend(['i', +thr.toFixed(2), +rud.toFixed(2), fireBits]); fireBits = 0; sentKey = key; lastSent = now; } }
    // ships
    for (const S of SH) { sample(S, rt); const h = waveH(S.x, S.z, T), sunk = !!(S.fl & 1); S.sinkT = clamp(S.sinkT + (sunk ? dt * .45 : -dt * 3), 0, 1); const L = S.L;
      const pitchW = (waveH(S.x - Math.sin(S.yaw) * L * .45, S.z - Math.cos(S.yaw) * L * .45, T) - waveH(S.x + Math.sin(S.yaw) * L * .45, S.z + Math.cos(S.yaw) * L * .45, T)) / L, rollW = (waveH(S.x + Math.cos(S.yaw) * L * .15, S.z - Math.sin(S.yaw) * L * .15, T) - waveH(S.x - Math.cos(S.yaw) * L * .15, S.z + Math.sin(S.yaw) * L * .15, T)) / (L * .3);
      const turn = S.buf.length > 1 ? lerpAng(0, S.buf[S.buf.length - 1].yaw - S.buf[S.buf.length - 2].yaw, 1) * 3 : 0;
      S.m.position.set(S.x, h - .25 - S.sinkT * 18, S.z); S.m.rotation.set(pitchW * .9 + S.sinkT * .6, S.yaw, rollW * .5 + clamp(turn, -.25, .25) + S.sinkT * .8, 'YXZ'); S.m.visible = S.sinkT < .99;
      waveFlag(S.m.userData.flag, T + S.m.userData.ph, .75);
      const hidden = (S.fl & 2) && isFoe(S) && MY; S.lab.position.set(S.x, h + S.L + 6 - S.sinkT * 6, S.z); S.lab.visible = labOn.checked && S.sid !== me && !hidden && S.sinkT < .9; S.bar.position.set(S.x, h + S.L + 4, S.z); S.bar.quaternion.copy(cam.quaternion); S.bar.scale.x = Math.max(.02, S.hp / S.max); S.bar.material.color.setHex(S.hp / S.max < .35 ? 0xff4a4a : S.hp / S.max < .65 ? 0xffc23a : 0x48e07a); S.bar.visible = S.lab.visible;
      if (S.ring) { S.ring.position.set(S.x, h + .25, S.z); S.ring.visible = !sunk; S.ring.material.opacity = (S.sid === me ? .4 + Math.sin(T * 4) * .15 : .35); }
      // wake, trails, smoke screen, sinking bubbles
      const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw), sp = Math.abs(S.v); if (!sunk && Math.random() < dt * (3 + sp * 3) * PQ()) { SM.add(S.x - fx * L * .5 + rnd(-1, 1), h + .3, S.z - fz * L * .5 + rnd(-1, 1), -fx * rnd(1, 3), rnd(.3, 1.5), -fz * rnd(1, 3), rnd(.8, 1.4), 1, 3 + sp * .2, 1, 1, 1, .45, 4, .3, 3); }
      if (!sunk && sp > 2 && Math.random() < dt * sp * .9 * PQ()) { const sx = Math.cos(S.yaw), sz = -Math.sin(S.yaw); for (const sd of [1, -1]) SM.add(S.x + fx * L * .45 + sx * sd * 1.2, h + .5, S.z + fz * L * .45 + sz * sd * 1.2, sx * sd * rnd(2, 4), rnd(1, 3), sz * sd * rnd(2, 4), .9, 1, 2.6, 1, 1, 1, .6, 9, .3, 3); }
      const tr = S.cos.trail; if (!sunk && tr && tr !== 'none' && Math.random() < dt * 22 * PQ()) { const bx = S.x - fx * L * .52, bz = S.z - fz * L * .52; if (tr === 'foam') SM.add(bx + rnd(-1.5, 1.5), h + .3, bz + rnd(-1.5, 1.5), 0, .3, 0, 2.2, 1.5, 4, 1, 1, 1, .7, 0, .2, 3); else { const c = tr === 'gold' ? [1, .8, .35] : tr === 'fire' ? [1, .45, .15] : (() => { const k = new THREE.Color().setHSL((T * .3 + Math.random() * .2) % 1, 1, .6); return [k.r, k.g, k.b]; })(); FX.add(bx + rnd(-1.2, 1.2), h + rnd(.5, 2), bz + rnd(-1.2, 1.2), rnd(-.5, .5), rnd(.5, 2), rnd(-.5, .5), rnd(.6, 1.2), tr === 'fire' ? 1.6 : 1, .2, c[0], c[1], c[2], 1, tr === 'fire' ? -1 : 0, .2, tr === 'gold' ? 2 : 1); } }
      if (S.smokeT > 0 || (S.fl & 2)) { S.smokeT = Math.max(0, S.smokeT - dt); if (Math.random() < dt * 40 * PQ()) SM.add(S.x + rnd(-L, L), h + rnd(1, 6), S.z + rnd(-L, L), rnd(-2, 2), rnd(.5, 2), rnd(-2, 2), rnd(3, 5), rnd(6, 9), rnd(18, 26), .82, .82, .84, .75, -.2, .3, 0); }
      if (S.fl & 8 && Math.random() < dt * 30) SM.add(S.x + fx * L * .5, h + .6, S.z + fz * L * .5, fx * 6 + rnd(-2, 2), rnd(2, 5), fz * 6 + rnd(-2, 2), .7, 1.2, 3, 1, 1, 1, .8, 10, .3, 3);
      if (sunk && S.sinkT < 1 && Math.random() < dt * 14 * PQ()) SM.add(S.x + rnd(-3, 3), .4, S.z + rnd(-3, 3), 0, rnd(2, 5), 0, 1, .8, 1.6, 1, 1, 1, .7, 0, 0, 3); }
    // foam around ships for the ocean shader
    let si = 0; for (const S of SH) { if (si >= MAXS) break; if (S.fl & 1) continue; shipU[si++].set(S.x, S.z, S.L * .48, clamp(.15 + Math.abs(S.v) / 22, .15, .7)); } for (const f of foams) { f.t += dt; if (si < MAXS && f.t < 2.2) shipU[si++].set(f.x, f.z, f.r * (.6 + f.t * .8), Math.max(0, 1 - f.t / 2.2)); } for (let i = foams.length - 1; i >= 0; i--) if (foams[i].t > 2.2) foams.splice(i, 1); for (; si < MAXS; si++) shipU[si].set(0, 0, 0, 0);
    // cannonballs fly in an arc; ones that miss splash down
    for (const [id, b] of balls) { if (b.delay > 0) { b.delay -= dt; b.m.visible = false; continue; } b.m.visible = true; b.t += dt; const k = Math.min(1, b.t / b.life); b.x += b.vx * dt; b.z += b.vz * dt; const y = 2.4 + b.life * 16 * k * (1 - k) - k * 2.4; b.m.position.set(b.x, y, b.z); if (b.chain) b.m.rotation.y += dt * 18;
      if (Math.random() < .55 * PQ()) SM.add(b.x, y, b.z, 0, .2, 0, .6, .6, 1.6, .85, .85, .85, .25, -.2, .5, 0); if (b.t >= b.life + .1) { scene.remove(b.m); balls.delete(id); splash(new THREE.Vector3(b.x, .3, b.z), .55, cam.position.distanceTo(b.m.position) < 120); } }
    for (let i = nums.length - 1; i >= 0; i--) { const n = nums[i]; n.t += dt; n.s.position.y += dt * 7; n.s.position.x += n.vx * dt; n.s.material.opacity = Math.max(0, 1 - Math.max(0, n.t - .7) / .6); if (n.t > 1.3) { scene.remove(n.s); n.s.material.map.dispose(); n.s.material.dispose(); nums.splice(i, 1); } }
    for (const l of flashL) if (l.intensity > 0) { l.intensity *= Math.pow(.0004, dt); if (l.intensity < 5) l.intensity = 0; }
    stepDebris(dt); weatherStep(dt);
    if (zoneWall) { zoneWall.scale.set(zone, 1, zone); zoneWall.visible = zone < I.R - 2; }
    BUOY_UP(); FX.step(dt, wind); SM.step(dt, wind);
    // camera
    const F = SH[MY && !(MY.fl & 1) ? me : follow] || SH[0], fy = F.yaw + orbit, fx = -Math.sin(fy), fz = -Math.cos(fy), portrait = innerWidth < innerHeight;
    let want, lookAt; if (camMode === 1) { want = new THREE.Vector3(F.x - fx * 10, 150 * zoom, F.z - fz * 10 + 1); lookAt = new THREE.Vector3(F.x, 0, F.z); }
    else { const d = (portrait ? 46 : 36) * zoom * (F.L / 11.5 * .5 + .5), hgt = (portrait ? 20 : 15) * zoom + pitch * 30; want = new THREE.Vector3(F.x - fx * d, Math.max(4, hgt), F.z - fz * d); lookAt = new THREE.Vector3(F.x + fx * 22, 4 + pitch * -6, F.z + fz * 22); }
    if (intro > 0) intro = Math.max(0, intro - dt * .4); const kk = intro > 0 ? dt * 1.1 : Math.min(1, dt * 3); camPos.lerp(want, kk); camLook.lerp(lookAt, Math.min(1, dt * 4)); cam.position.copy(camPos); if (shakeA > .01) { cam.position.x += rnd(-1, 1) * shakeA; cam.position.y += rnd(-1, 1) * shakeA; shakeA *= Math.pow(.02, dt); } cam.lookAt(camLook);
    sky.position.copy(cam.position); sea.position.set(Math.round(cam.position.x / 40) * 40, 0, Math.round(cam.position.z / 40) * 40);
    arcsUpdate(now); if (now - mapT > 100) { mapT = now; drawMap(); hudTick(); }
    if (renderer) { renderRefl(); if (composer) composer.render(); else renderer.render(scene, cam); } }
  let raf = requestAnimationFrame(frame);
  function BUOY_UP() { const m4 = new THREE.Matrix4(); for (let i = 0; i < nB; i++) { const a = i / nB * 6.283, x = Math.cos(a) * I.R, z = Math.sin(a) * I.R; m4.makeTranslation(x, waveH(x, z, T) + .6, z); BUOY.setMatrixAt(i, m4); bLp[i * 3 + 1] = waveH(x, z, T) + 2.6; } BUOY.instanceMatrix.needsUpdate = true; bLG.attributes.position.needsUpdate = true; }

  /* ================= aim arcs: where each broadside will land ================= */
  const arcs = [];
  function targetIn(side) { if (!MY) return null; const C = I.cls[MY.cls]; const sx = Math.cos(MY.yaw) * side, sz = -Math.sin(MY.yaw) * side; let best = null; for (const S of SH) { if (!isFoe(S) || (S.fl & 1)) continue; const dx = S.x - MY.x, dz = S.z - MY.z, d = Math.hypot(dx, dz); if (d > C.range * 1.02 || d < 6) continue; const a = Math.acos(clamp((dx * sx + dz * sz) / d, -1, 1)); if (a < .36 && (!best || d < best.d)) best = { S, d }; } return best; }
  function arcsUpdate(now) { const U = seaU.uArc.value, St = seaU.uArcS.value; if (!MY || (MY.fl & 1) || replay || over || state !== 'live') { U.w = 0; return; } const C = I.cls[MY.cls]; U.set(MY.x, MY.z, MY.yaw, C.range);
    const n = Date.now(), rp_ = n >= relAt[0], rs_ = n >= relAt[1]; St.set(rp_ ? 1 : .35, rs_ ? 1 : .35, rp_ && targetIn(-1) ? .6 + .4 * Math.sin(T * 9) : 0, rs_ && targetIn(1) ? .6 + .4 * Math.sin(T * 9) : 0); }
  /* ================= minimap and HUD numbers ================= */
  function drawMap() { const g = mapG, Wd = mapC.width, c = Wd / 2, k = (Wd / 2 - 8) / I.R; g.clearRect(0, 0, Wd, Wd); g.save(); g.beginPath(); g.arc(c, c, Wd / 2 - 2, 0, 7); g.fillStyle = 'rgba(8,24,38,.72)'; g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(255,190,90,.6)'; g.stroke(); g.clip();
    if (zoneWall && zone < I.R - 2) { g.beginPath(); g.arc(c, c, zone * k, 0, 7); g.lineWidth = 4; g.strokeStyle = 'rgba(255,70,50,.85)'; g.stroke(); }
    for (const s of I.isl) { g.beginPath(); g.arc(c + s[0] * k, c + s[1] * k, Math.max(3, s[2] * k), 0, 7); g.fillStyle = '#6f8f55'; g.fill(); }
    for (const S of SH) { const x = c + S.x * k, y = c + S.z * k; if (S.fl & 1) { g.fillStyle = 'rgba(200,200,200,.5)'; g.font = '16px sans-serif'; g.fillText('✕', x - 5, y + 5); continue; } if ((S.fl & 2) && isFoe(S) && MY) continue;
      const col = S.sid === me ? '#ffd36b' : I.mode === 'clash' ? (myTeam != null ? (S.team === myTeam ? '#7cf0a0' : '#ff5a4a') : TEAMC[S.team]) : (MY ? '#ff5a4a' : S.sid === follow ? '#ffd36b' : '#ffffff'); g.save(); g.translate(x, y); g.rotate(-S.yaw); g.beginPath(); g.moveTo(0, -11); g.lineTo(6, 7); g.lineTo(-6, 7); g.closePath(); g.fillStyle = col; g.fill(); g.restore(); }
    g.restore(); }
  function hudTick() { const now = sNow(), alive_ = SH.filter(s => !(s.fl & 1)); let tl;
    if (state === 'count') tl = `Starting in ${Math.max(0, Math.ceil((I.live - now) / 1000))}`; else if (over || state === 'over') tl = 'Finished'; else { const l = Math.max(0, I.ends - now); tl = `${Math.floor(l / 6e4)}:${String(Math.floor(l % 6e4 / 1e3)).padStart(2, '0')}`; } $('svtime').textContent = tl;
    let sub = `${W0.n}`; if (I.mode === 'ffa') { sub += ` · ${alive_.length} of ${SH.length} afloat`; if (zoneT) { const ts = zoneT.t0 - now; sub += ts > 0 ? ` · safe zone shrinks in ${Math.ceil(ts / 1000)}s` : zone > zoneT.to + 1 ? ' · safe zone shrinking' : ''; } } else if (I.mode === 'clash') { sub += ` · Blue ${alive_.filter(s => s.team === 0).length} · Red ${alive_.filter(s => s.team === 1).length}`; } if (watch) sub += ' · 👀 spectating'; if (I.wager) sub += ` · ${ctx.moneyS(I.wager)} wager each`; $('svsub').textContent = sub;
    if (I.mode === 'duel') { const a = SH[0], b = SH[1]; $('svduel').innerHTML = [a, b].map(s => `<div class="${s.sid === me ? 'me' : ''}${me == null ? ' t' + s.sid : ''}"><em>${ctx.esc(s.name)}</em><span><i style="width:${(s.hp / s.max * 100).toFixed(1)}%"></i></span></div>`).join('<b>VS</b>'); }
    if (MY) { const h = MY.hp, mx = MY.max; $('svhullf').style.width = (h / mx * 100).toFixed(1) + '%'; $('svhullf').className = h / mx < .35 ? 'lo' : h / mx < .65 ? 'mid' : ''; $('svhullt').textContent = MY.fl & 1 ? 'Sunk' : `${Math.ceil(h)} / ${mx}`;
      $('svsails').innerHTML = ['⏪', '⚓', '▮', '▮▮', '▮▮▮'].map((s, i) => `<i class="${i === sailI ? 'on' : ''}">${s}</i>`).join('') + `<b>${Math.round(Math.abs(MY.v) * 1.94)} kn</b>`;
      const C = I.cls[MY.cls], n = Date.now(); hud.querySelectorAll('.svfire').forEach(b => { const isSp = b.classList.contains('sp'), i = isSp ? 2 : b.classList.contains('port') ? 0 : 1, tot = (isSp ? C.spCd : C.rel) * 1000, left = Math.max(0, relAt[i] - n); b.classList.toggle('ready', left <= 0 && !(MY.fl & 1) && state === 'live'); b.firstChild.style.background = `conic-gradient(${isSp ? '#7cc7ff' : '#ffd36b'} ${(1 - Math.min(1, left / tot)) * 360}deg, rgba(255,255,255,.08) 0)`; if (!isSp) b.classList.toggle('tgt', left <= 0 && !!targetIn(i === 0 ? -1 : 1)); });
      $('svspn').textContent = C.spN + (relAt[2] > n ? ` · ${Math.ceil((relAt[2] - n) / 1000)}s` : ' · ready'); $('svspi').textContent = { ram: '⚡', chain: '⛓', smoke: '💨' }[C.sp] || '★'; }
    else { const F = SH[follow]; $('svwn').textContent = F ? `Watching ${F.name}` : ''; }
    if ($('svboardp').classList.contains('on')) board(); }
  function note(t) { msg(t, 'bad', 3000); }

  /* ================= cleanup ================= */
  function dispose() { cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); removeEventListener('resize', size); try { if (AC) AC.close(); } catch (e) {}
    try { scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose(); m.dispose(); }); }); reflRT && reflRT.dispose(); envCube && envCube.dispose(); pmrem && pmrem.dispose(); composer && composer.dispose && composer.dispose(); renderer && renderer.dispose(); } catch (e) {} }
  addEventListener('resize', size); setQuality(qName);
  if (I.res) endScreen(I.res);
  if (!localStorage.getItem('svhelp') && MY) { msg(coarse ? 'Drag on the left to steer and set sails · tap PORT or STARBOARD to fire' : 'W/S sails · A/D steer · Q/E fire left/right · F special', 'gold', 5000); try { localStorage.setItem('svhelp', '1'); } catch (e) {} }
  return { msg: a => { if (a[0] === 's') { if (!replay) onSnap(a, true); else rec.push(a); } }, reinit: () => {}, over: () => over, note, dispose };
  }
  return { mid, close };
}

function injectCss() { if (document.getElementById('svcss')) return; const s = document.createElement('style'); s.id = 'svcss'; s.textContent = `
#svd{position:fixed;inset:0;z-index:9000;background:#05080c;color:#f2f5f8;font-family:Inter,system-ui,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;overflow:hidden}
body.svon{overflow:hidden}
#svd .svc{position:absolute;inset:0;width:100%;height:100%;display:block}
#svd .svload{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(circle at 50% 40%,#122333,#05080c);z-index:20;font-size:18px}#svd .svload small{color:#9fb0c0}
#svd .svspin{width:46px;height:46px;border-radius:50%;border:4px solid rgba(255,255,255,.15);border-top-color:#f2c45a;animation:svsp 1s linear infinite}@keyframes svsp{to{transform:rotate(360deg)}}
#svd .svhud{position:absolute;inset:0;pointer-events:none}#svd .svhud>*{pointer-events:auto}
#svd .svbtn{height:38px;padding:0 14px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:rgba(8,12,18,.62);color:#fff;font:inherit;font-weight:700;cursor:pointer;backdrop-filter:blur(6px)}#svd .svbtn.sq{width:40px;padding:0}
#svd .svtop{position:absolute;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:min(560px,calc(100% - 560px));min-width:320px;text-align:center;pointer-events:none}
#svd .svtt{display:flex;align-items:center;justify-content:center;gap:10px;font-family:Cinzel,Georgia,serif;font-size:21px;letter-spacing:.05em;text-shadow:0 2px 8px #000}#svd .svtt span{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:15px;color:#ffd36b;background:rgba(0,0,0,.45);padding:2px 9px;border-radius:8px}
#svd .svsub{margin-top:5px;font-size:12.5px;color:#d9e2ea;text-shadow:0 1px 4px #000}
#svd .svduel{display:flex;align-items:center;gap:10px;margin-top:8px}#svd .svduel div{flex:1;text-align:left}#svd .svduel div+b+div{text-align:right}#svd .svduel em{font-style:normal;font-size:12px;font-weight:700;text-shadow:0 1px 3px #000}#svd .svduel .me em{color:#ffd36b}
#svd .svduel span{display:block;height:12px;border-radius:99px;background:rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.25);overflow:hidden;margin-top:3px}#svd .svduel i{display:block;height:100%;background:linear-gradient(90deg,#c21f1f,#ff6a4a);transition:width .3s}#svd .svduel .me i{background:linear-gradient(90deg,#2fbf62,#7cf0a0)}#svd .svduel b{font-family:Cinzel,Georgia,serif;font-size:14px;color:#ffd36b}#svd .svduel .t0 i{background:linear-gradient(90deg,#1d5fd1,#4aa0ff)}#svd .svduel .t0 em{color:#7cc0ff}#svd .svduel .t1 em{color:#ff9a8a}
#svd .svtl{position:absolute;top:max(12px,env(safe-area-inset-top));left:12px;display:flex;gap:8px;align-items:flex-start}
#svd .svqm{position:absolute;top:46px;left:0;display:none;flex-direction:column;min-width:240px;background:rgba(10,14,20,.96);border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:6px;box-shadow:0 10px 30px rgba(0,0,0,.5)}#svd .svqm.on{display:flex}
#svd .svqm button{text-align:left;padding:9px 11px;border:0;border-radius:8px;background:none;color:#fff;font:inherit;cursor:pointer}#svd .svqm button:hover{background:rgba(255,255,255,.08)}#svd .svqm small{color:#9fb0c0;font-size:11px}#svd .svopt{display:flex;gap:8px;align-items:center;padding:8px 11px;font-size:13px;border-top:1px solid rgba(255,255,255,.08)}
#svd .svtr{position:absolute;top:max(12px,env(safe-area-inset-top));right:12px;display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none}
#svd #svmap{width:180px;height:180px;border-radius:50%;box-shadow:0 6px 24px rgba(0,0,0,.5)}
#svd .svfeed{display:flex;flex-direction:column;gap:4px;align-items:flex-end;max-width:280px}#svd .svfeed div{background:rgba(8,12,18,.66);padding:4px 10px;border-radius:8px;font-size:12.5px;transition:opacity .6s}#svd .svfeed div.old{opacity:.35}#svd .svfeed b{color:#ffd36b;font-weight:700}
#svd .svme{position:absolute;left:14px;bottom:max(14px,env(safe-area-inset-bottom));width:min(320px,calc(100% - 330px));pointer-events:none}
#svd .svcls{font-size:12px;font-weight:700;color:#ffd36b;text-shadow:0 1px 3px #000;margin-bottom:5px}#svd .svcls span{color:#cfe3ff}
#svd .svhull{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;text-shadow:0 1px 3px #000}#svd .svhull div{flex:1;height:14px;border-radius:99px;background:rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.2);overflow:hidden}
#svd .svhull i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#2fbf62,#7cf0a0);transition:width .3s}#svd .svhull i.mid{background:linear-gradient(90deg,#d99a1c,#ffd25a)}#svd .svhull i.lo{background:linear-gradient(90deg,#c21f1f,#ff6a4a)}
#svd .svsails{display:flex;gap:5px;align-items:center;margin-top:7px}#svd .svsails i{font-style:normal;font-size:11px;padding:3px 7px;border-radius:6px;background:rgba(0,0,0,.45);color:#9fb0c0;letter-spacing:-1px}#svd .svsails i.on{background:#ffd36b;color:#1a1205}#svd .svsails b{margin-left:6px;font-size:13px;text-shadow:0 1px 3px #000;font-variant-numeric:tabular-nums}
#svd .svctl{position:absolute;right:16px;bottom:max(16px,env(safe-area-inset-bottom));display:flex;gap:12px;align-items:flex-end}
#svd .svfire{position:relative;width:96px;height:96px;border-radius:50%;border:0;padding:0;background:none;cursor:pointer;color:#fff;touch-action:none}#svd .svfire.sp{width:70px;height:70px;margin-bottom:14px}
#svd .svfire i{position:absolute;inset:0;border-radius:50%}#svd .svfire span{position:absolute;inset:6px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:12px;letter-spacing:.04em;text-align:center;background:radial-gradient(circle at 40% 35%,#4a2a1e,#1e0d08);box-shadow:inset 0 0 0 2px rgba(255,255,255,.1)}#svd .svfire.sp span{font-size:24px}
#svd .svfire.ready span{background:radial-gradient(circle at 40% 35%,#c96a3a,#7a2a14);box-shadow:inset 0 0 0 2px rgba(255,255,255,.25)}#svd .svfire.ready.tgt span{background:radial-gradient(circle at 40% 35%,#ff7a4a,#c4261a);box-shadow:0 0 26px rgba(255,90,50,.85),inset 0 0 0 2px rgba(255,255,255,.35)}#svd .svfire.sp.ready span{background:radial-gradient(circle at 40% 35%,#4aa0ff,#1a4a9a);box-shadow:0 0 18px rgba(80,160,255,.6)}
#svd .svfire:active span{transform:scale(.95)}#svd .svfire:focus-visible,#svd .svbtn:focus-visible{outline:2px solid #fff;outline-offset:3px}
#svd .svwatch{position:absolute;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:10px;align-items:center;background:rgba(8,12,18,.62);padding:6px 8px;border-radius:12px}#svd .svwatch span{min-width:160px;text-align:center;font-weight:700}
#svd .svcheer{position:absolute;right:16px;bottom:calc(130px + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:flex-end;gap:6px}#svd .svcr{display:none;flex-wrap:wrap;gap:4px;max-width:230px;background:rgba(8,12,18,.85);padding:6px;border-radius:12px;justify-content:flex-end}#svd .svcr.on{display:flex}#svd .svcr button{width:40px;height:40px;border-radius:9px;border:0;background:rgba(255,255,255,.08);font-size:20px;cursor:pointer;color:#fff;font-weight:800}
#svd .svkeys{position:absolute;left:50%;bottom:max(6px,env(safe-area-inset-bottom));transform:translateX(-50%);font-size:11px;color:#c9d3dc;text-shadow:0 1px 3px #000;pointer-events:none;white-space:nowrap}
#svd .svmsg{position:absolute;left:50%;top:30%;transform:translate(-50%,-10px);font-size:20px;font-weight:900;text-shadow:0 2px 10px #000;opacity:0;transition:opacity .2s,transform .2s;pointer-events:none;text-align:center;padding:0 16px;max-width:90%}#svd .svmsg.on{opacity:1;transform:translate(-50%,0)}#svd .svmsg.bad{color:#ff8a7a}#svd .svmsg.gold{color:#ffd36b}
#svd .svbig{position:absolute;left:50%;top:40%;transform:translate(-50%,-50%) scale(.7);font-family:Cinzel,Georgia,serif;font-size:64px;font-weight:700;text-shadow:0 4px 24px rgba(0,0,0,.8);opacity:0;transition:opacity .25s,transform .35s cubic-bezier(.2,.9,.3,1.4);pointer-events:none;text-align:center;line-height:1.1}
#svd .svbig.on{opacity:1;transform:translate(-50%,-50%) scale(1)}#svd .svbig.gold{color:#ffd36b}#svd .svbig.bad{color:#ff7a6a}#svd .svbig small{display:block;font-family:Inter,sans-serif;font-size:18px;color:#fff;margin-top:6px}#svd .svbig span{color:#fff}
#svd .svhit{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:40px;font-weight:900;color:#fff;text-shadow:0 0 12px #000;pointer-events:none;animation:svhit .45s ease-out forwards}#svd .svhit.crit{color:#ffd23a;font-size:56px}@keyframes svhit{from{transform:translate(-50%,-50%) scale(1.4);opacity:1}to{transform:translate(-50%,-50%) scale(.8);opacity:0}}
#svd .svstick{position:absolute;width:130px;height:130px;margin:-65px 0 0 -65px;border-radius:50%;border:2px solid rgba(255,255,255,.3);background:rgba(255,255,255,.06);display:none;pointer-events:none}#svd .svstick.on{display:block}#svd .svstick i{position:absolute;left:38px;top:38px;width:54px;height:54px;border-radius:50%;background:rgba(255,255,255,.35)}
#svd .svfloat{position:absolute;left:0;right:0;bottom:0;height:60%;pointer-events:none;overflow:hidden}#svd .svfe{position:absolute;bottom:60px;display:flex;flex-direction:column;align-items:center;animation:svfe 2.6s ease-out forwards}#svd .svfe b{font-size:38px}#svd .svfe small{font-size:11px;background:rgba(0,0,0,.5);padding:1px 6px;border-radius:6px}@keyframes svfe{0%{transform:translateY(0) scale(.6);opacity:0}15%{opacity:1;transform:translateY(-30px) scale(1.1)}100%{transform:translateY(-280px) scale(1);opacity:0}}
#svd .svboard{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:none;background:rgba(10,14,20,.94);border:1px solid rgba(255,255,255,.15);border-radius:14px;padding:16px 18px;max-height:80vh;overflow:auto;min-width:min(520px,92vw)}#svd .svboard.on{display:block}
#svd .svboard>b{font-family:Cinzel,Georgia,serif;font-size:18px}#svd table{width:100%;border-collapse:collapse;margin-top:8px;font-size:13px}#svd th{text-align:left;color:#9fb0c0;font-weight:600;padding:4px 6px}#svd td{padding:5px 6px;border-top:1px solid rgba(255,255,255,.06);font-variant-numeric:tabular-nums}#svd tr.me td{color:#ffd36b}#svd tr.dead td{opacity:.5}#svd td i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px}
#svd .svend{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(2,4,8,.55);padding:16px;overflow:auto}#svd .svend.on{display:flex}
#svd .svend>div{text-align:center;width:min(520px,100%);background:rgba(12,18,26,.94);border:1px solid rgba(242,196,90,.5);border-radius:18px;padding:24px 22px;animation:svin .5s cubic-bezier(.2,.9,.3,1.3)}@keyframes svin{from{transform:scale(.7);opacity:0}}
#svd .svhead{font-family:Cinzel,Georgia,serif;font-size:46px;color:#ffd36b;text-shadow:0 0 24px rgba(255,200,80,.6)}#svd .svhead.lose{color:#ff9a7a;text-shadow:0 0 24px rgba(255,90,60,.5)}
#svd .svgrid{display:grid;grid-template-columns:auto auto;gap:6px 18px;justify-content:center;margin:14px 0;text-align:left}#svd .svgrid span{color:#aab6c2}#svd .svgrid b{font-variant-numeric:tabular-nums}#svd .svgrid small{font-weight:400;color:#9fb0c0}#svd .up{color:#7cf0a0!important}#svd .dn{color:#ff8a7a!important}
#svd .svres{max-width:420px;margin:0 auto 14px}#svd .svbtns{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}#svd .svbtns button{padding:11px 16px;border-radius:11px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:#fff;font:inherit;font-weight:700;cursor:pointer}#svd .svbtns .pri,#svd .svload .svbtn{background:linear-gradient(180deg,#f2c45a,#c48a22);color:#1a1205;border:0}
#svd .svrep{position:absolute;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);display:none;align-items:center;gap:10px;background:rgba(8,12,18,.85);padding:8px 12px;border-radius:12px;width:min(560px,92vw)}#svd .svrep.on{display:flex}#svd .svrep button{height:34px;min-width:40px;border-radius:9px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;font:inherit;font-weight:700;cursor:pointer}#svd .svrb{flex:1;height:6px;border-radius:99px;background:rgba(255,255,255,.15);overflow:hidden}#svd .svrb i{display:block;height:100%;background:#ffd36b}
#svd .svhud.over .svctl,#svd .svhud.over .svme,#svd .svhud.over .svkeys{display:none}
#svd .svcf{position:absolute;top:-12px;width:9px;height:14px;pointer-events:none;animation:svcf linear forwards}@keyframes svcf{to{transform:translateY(105vh) rotate(720deg)}}
#svd.svhurt::after{content:'';position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 140px rgba(255,20,20,.7);animation:svhurt .6s ease-out forwards}@keyframes svhurt{to{opacity:0}}
@media (max-width:1100px){#svd .svtop{width:min(520px,calc(100% - 420px));min-width:0}}
@media (max-width:820px){#svd .svtop{width:calc(100% - 24px);top:calc(56px + env(safe-area-inset-top))}#svd .svtt{font-size:16px}#svd .svtr{top:calc(150px + env(safe-area-inset-top))}#svd #svmap{width:110px;height:110px}#svd .svfeed{max-width:200px}#svd .svfeed div{font-size:11px}
 #svd .svme{width:auto;right:14px;bottom:calc(98px + env(safe-area-inset-bottom))}#svd .svme .svhull div{max-width:140px}#svd .svcls{margin-bottom:3px}#svd .svfire{width:78px;height:78px}#svd .svfire.sp{width:58px;height:58px;margin-bottom:10px}#svd .svfire span{font-size:10px}#svd .svctl{gap:8px;right:10px}#svd .svkeys{display:none}#svd .svbig{font-size:42px}#svd .svbtn{height:36px;padding:0 11px;font-size:13px}#svd .svcheer{bottom:calc(178px + env(safe-area-inset-bottom))}#svd .svsails i{padding:2px 5px}}
@media (prefers-reduced-motion:reduce){#svd .svend>div,#svd .svfe,#svd .svcf{animation:none}}`; document.head.appendChild(s); }
