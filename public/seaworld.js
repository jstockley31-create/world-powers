/* World Powers: THE OPEN SEA (Dec 15, owner). One huge ocean shared by every captain who sets sail.
   Sail anywhere: 32 km of sea with 147 islands, nine harbours, freighters and tankers on the shipping lanes, storms that roll
   across the map, fog banks, day and night, whales, krakens, a ghost ship, wrecks, whirlpools and bottles with messages.
   When you meet another nation's ship you can hail it, salute it with fireworks, race it, sail together, or attack (a ladder duel).
   The world (seaw-world.js) is worked out from the clock, the same on every screen, so the server only passes on real players'
   positions. The ocean, sky, weather, particles and ships come from the sea battle engine, with weather that changes as you sail. */
import * as THREE from '/vendor/three-170.min.js';

let R = null;
export function open(ctx, opts) { if (R) return R; try { R = seaworld(ctx, opts || {}); } catch (e) { console.error(e); R = null; throw e; } return R; }
export function isOpen() { return !!R; }
export function close(silent) { if (R) R.close(silent); }
function loadWorld() { return new Promise((res, rej) => { if (window.SEAW) return res(window.SEAW); const s = document.createElement('script'); s.src = '/seaw-world.js?v=2'; s.onload = () => window.SEAW ? res(window.SEAW) : rej(new Error('world')); s.onerror = () => rej(new Error('world')); document.head.appendChild(s); }); }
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
function seaworld(ctx, opts) {
  const coarse = matchMedia('(pointer:coarse)').matches, reduced = matchMedia('(prefers-reduced-motion:reduce)').matches, dpr = devicePixelRatio || 1;
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let qPref = 'auto'; try { qPref = localStorage.getItem('owq') || localStorage.getItem('svq') || 'auto'; } catch (e) {} if (!QN[qPref]) qPref = 'auto';
  let qName = qPref === 'auto' ? (coarse || dpr > 2.5 ? 'medium' : 'high') : qPref, Q = QUAL[qName];
  let alive = true, W = null, ws = null, tries = 0, closedByUs = false, SEAW = null;
  injectCss();
  const root = document.createElement('div'); root.id = 'svd'; root.className = 'owd'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'The open sea');
  root.innerHTML = `<canvas class="svc" aria-hidden="true"></canvas><div class="svload"><div class="svspin"></div><b>Setting sail…</b><small id="svls">Loading the open sea</small><button type="button" data-sv="leave" class="svbtn">Back</button></div>`;
  document.body.appendChild(root); document.body.classList.add('svon');
  const vp = document.querySelector('meta[name=viewport]'), vp0 = vp ? vp.getAttribute('content') : null; if (vp) vp.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');
  const noZoom = e => e.preventDefault(), noMulti = e => { if (e.touches && e.touches.length > 1) e.preventDefault(); };
  document.addEventListener('gesturestart', noZoom, { passive: false }); document.addEventListener('gesturechange', noZoom, { passive: false }); document.addEventListener('dblclick', noZoom, { passive: false }); document.addEventListener('touchmove', noMulti, { passive: false });
  root.addEventListener('touchmove', e => { if (!e.target.closest('.svscroll')) e.preventDefault(); }, { passive: false });
  root.addEventListener('click', e => { const b = e.target.closest('[data-sv]'); if (b && b.dataset.sv === 'leave' && !W) close(); });
  let muted = false; try { muted = localStorage.getItem('b3mute') === '1'; } catch (e) {}
  function connect(first) { if (!alive) return; try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/seaw${first && opts.from != null ? '?from=' + opts.from : ''}`); } catch (e) { fail('Your browser could not open a live connection.'); return; }
    ws.onmessage = e => { let a; try { a = JSON.parse(e.data); } catch (er) { return; } tries = 0; if (a[0] === 'init') { if (!W) { try { W = world(a[1]); } catch (er) { console.error(er); fail('The open sea could not be drawn on this device.'); } } else W.reinit(a[1]); } else if (a[0] === 'bye') { closedByUs = true; fail(a[1]); if (W) W.note(a[1]); setTimeout(() => close(), 2500); } else if (W) W.msg(a); };
    ws.onclose = ev => { if (!alive || closedByUs) return; if (++tries > 8) { fail('Lost the connection to the open sea.'); return; } const el = root.querySelector('#svls'); if (el) el.textContent = 'Reconnecting…'; if (W) W.note('Reconnecting…'); setTimeout(() => connect(false), 700 * tries); };
    ws.onerror = () => {}; }
  function fail(t) { const l = root.querySelector('.svload'); if (l) { l.style.display = 'flex'; l.querySelector('b').textContent = t; const s = l.querySelector('small'); if (s) s.textContent = ''; } else if (W) W.note(t); }
  const wsend = a => { try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(a)); } catch (e) {} };
  function close(silent) { if (!alive) return; alive = false; closedByUs = true; try { ws && ws.close(); } catch (e) {} try { W && W.dispose(); } catch (e) {} root.remove(); document.body.classList.remove('svon'); document.body.classList.remove('owlap'); const lb = document.getElementById('owlapbar'); if (lb) lb.remove();
    try { if (vp && vp0 != null) vp.setAttribute('content', vp0); document.removeEventListener('gesturestart', noZoom); document.removeEventListener('gesturechange', noZoom); document.removeEventListener('dblclick', noZoom); document.removeEventListener('touchmove', noMulti); } catch (e) {}
    R = null; if (!silent && ctx.onClose) ctx.onClose(); }
  loadWorld().then(w => { SEAW = w; connect(true); }).catch(() => fail('The open sea could not load. Try refreshing the page.'));

  /* ================================================================= the world */
  function world(I) {
  const W0 = Object.assign({}, WX.clear), cv = root.querySelector('.svc'); let T = 0, off = I.now - Date.now(); let TOFF = 0; try { TOFF = +localStorage.getItem('owtoff') || 0; } catch (e) {} /* test setting: shifts the sea clock on this screen only (the server checks discoveries with the real clock) */ const sNow = () => Date.now() + off + TOFF;
  /* ================= sound (made on the fly) ================= */
  let AC = null, master = null, noiseBuf = null; const BED = {};
  function audio() { if (AC || muted) return; try { AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = .5; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const bed = (f, type, g0) => { const n = AC.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const fl = AC.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = AC.createGain(); g.gain.value = g0; n.connect(fl); fl.connect(g); g.connect(master); n.start(); return g; };
    BED.sea = bed(380, 'lowpass', .07); BED.rain = bed(2600, 'highpass', 0); BED.wind = bed(700, 'bandpass', 0); } catch (e) { AC = null; } }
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
  const el0 = W0.el * Math.PI / 180, az0 = W0.az * Math.PI / 180, sunDir = new THREE.Vector3(Math.sin(az0) * Math.cos(el0), Math.sin(el0), -Math.cos(az0) * Math.cos(el0)).normalize();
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
  const skyU = { uSun: { value: sunDir }, uZen: { value: C(W0.zen) }, uHor: { value: C(W0.hor) }, uGnd: { value: C(W0.gnd) }, uSunC: { value: C(W0.sun) }, uCov: { value: W0.cov }, uCD: { value: C(W0.cd) }, uCL: { value: C(W0.cl) }, uT: { value: 0 }, uStars: { value: W0.stars }, uMoon: { value: W0.moon ? 1 : 0 }, uFlash: { value: 0 }, uFog: { value: C(W0.fog) }, uFogK: { value: 0 } };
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
  function updEnv() { if (!renderer) return; try { if (envCube) envCube.dispose(); const eScene = new THREE.Scene(), eSky = new THREE.Mesh(sky.geometry, skyMat); eScene.add(eSky); const crt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType }); const cc = new THREE.CubeCamera(1, 3000, crt); cc.update(renderer, eScene); envCube = crt;
    pmrem = pmrem || new THREE.PMREMGenerator(renderer); const old = scene.environment; const envT = pmrem.fromCubemap(crt.texture); scene.environment = envT.texture; if (old) old.dispose(); try { seaU.uEnv.value = envCube.texture; seaU.uHasEnv.value = 1; } catch (e) {} } catch (e) { console.warn(e); } } updEnv();
  /* ================= ocean ================= */
  // eight Gerstner waves around the wind direction; the same maths moves the ships on the CPU
  const windA = SEAW.weatherAt(I.x, I.z, sNow()).wind.a, WAVES = []; { const L0 = [92, 61, 43, 31, 22, 15.5, 10.5, 7.2], St = [.075, .072, .068, .062, .058, .052, .046, .04], wr = SEAW.rng(SEAW.SEED + 77);
    for (let i = 0; i < 8; i++) { const a = windA + (i % 2 ? 1 : -1) * (.24 + i * .17) + (wr() - .5) * .4, L = L0[i], k = 2 * Math.PI / L; WAVES.push({ dx: Math.cos(a), dz: Math.sin(a), k, c: Math.sqrt(9.8 / k), q0: St[i] / k, q: St[i] / k, ph: wr() * 6.283 }); } }
  let AMPSUM = WAVES.reduce((a, w) => a + w.q, 0);
  const waveH = (x, z, t) => { let h = 0; for (const w of WAVES) h += w.q * Math.sin(w.k * (w.dx * x + w.dz * z) - w.k * w.c * t * .6 + w.ph); return h; };
  const MAXS = 24, shipU = []; for (let i = 0; i < MAXS; i++) shipU.push(new THREE.Vector4(0, 0, 0, 0));
  const seaU = { uT: { value: 0 }, uW: { value: WAVES.map(w => new THREE.Vector4(w.dx, w.dz, w.k, w.q)) }, uWc: { value: WAVES.map(w => new THREE.Vector2(w.c, w.ph)) }, uN: { value: waterN }, uEnv: { value: envCube ? envCube.texture : null }, uHasEnv: { value: envCube ? 1 : 0 },
    uRefl: { value: null }, uUseRefl: { value: 0 }, uTM: { value: new THREE.Matrix4() }, uDeep: { value: C(W0.deep) }, uShal: { value: C(W0.shal) }, uSunD: { value: sunDir }, uSunC: { value: C(W0.sun).multiplyScalar(W0.si / 2.6) }, uHor: { value: C(W0.hor) },
    uFogC: { value: C(W0.fog) }, uFN: { value: W0.fn }, uFF: { value: W0.ff }, uShips: { value: shipU }, uChop: { value: W0.amp }, uAmp: { value: AMPSUM }, uIsl: { value: Array.from({ length: 14 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uArc: { value: new THREE.Vector4(0, 0, 0, 0) }, uArcS: { value: new THREE.Vector4(0, 0, 0, 0) }, uSpec: { value: 1 }, uFlash: { value: 0 }, uPool: { value: new THREE.Vector4(0, 0, 0, 0) }, uGlow: { value: new THREE.Vector4(0, 0, 0, 0) } };
  const WAVE_GLSL = `uniform float uT;uniform vec4 uPool;uniform vec4 uW[8];uniform vec2 uWc[8];
   vec3 gerstD(vec2 p,out vec3 N,float cd);vec3 gerst(vec2 p,out vec3 N){return gerstD(p,N,0.);}
   vec3 gerstD(vec2 p,out vec3 N,float cd){vec3 o=vec3(p.x,0.,p.y);vec3 t=vec3(1,0,0),b=vec3(0,0,1);for(int i=0;i<8;i++){vec4 w=uW[i];float f=w.z*(dot(w.xy,p))-w.z*uWc[i].x*uT*.6+uWc[i].y;float s=sin(f),c=cos(f);float Lw=6.2832/w.z;float qa=w.w*(1.-smoothstep(Lw*11.,Lw*28.,cd));
    o.x+=w.x*qa*c*.85;o.z+=w.y*qa*c*.85;o.y+=qa*s;float wa=w.z*qa;t+=vec3(-w.x*w.x*wa*s*.85,w.x*wa*c,-w.x*w.y*wa*s*.85);b+=vec3(-w.x*w.y*wa*s*.85,w.y*wa*c,-w.y*w.y*wa*s*.85);}N=normalize(cross(b,t));return o;}`;
  const seaMat = new THREE.ShaderMaterial({ uniforms: seaU, fog: false,
    vertexShader: WAVE_GLSL + `uniform mat4 uTM;varying vec3 vW;varying vec3 vN;varying float vH;varying vec4 vR;
     void main(){vec4 w0=modelMatrix*vec4(position,1.);vec3 N;vec3 w=gerstD(w0.xz,N,length(w0.xz-cameraPosition.xz));float pd=length(w.xz-uPool.xy);if(uPool.z>0.&&pd<uPool.z){float pk=1.-pd/uPool.z;w.y-=pk*pk*pk*16.;}vW=w;vN=N;vH=w.y;vR=uTM*vec4(w,1.);gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: `uniform float uT;uniform sampler2D uN,uRefl;uniform samplerCube uEnv;uniform float uHasEnv,uUseRefl,uFN,uFF,uChop,uFlash,uAmp,uSpec;uniform vec3 uDeep,uShal,uSunD,uSunC,uHor,uFogC;uniform vec4 uShips[${MAXS}];uniform vec4 uIsl[14];uniform vec4 uArc,uArcS,uGlow,uPool;
     varying vec3 vW;varying vec3 vN;varying float vH;varying vec4 vR;
     void main(){vec2 p=vW.xz;float dist=length(cameraPosition-vW);
      vec3 n1=texture2D(uN,p*.021+uT*vec2(.011,.006)).xyz*2.-1.,n2=texture2D(uN,p*.067-uT*vec2(.009,.017)).xyz*2.-1.,n3=texture2D(uN,p*.19+uT*vec2(.03,-.02)).xyz*2.-1.;
      float fade=1.-smoothstep(80.,700.,dist);vec3 dn=(n1*.55+n2*.35+n3*.2*fade)*(.55+.25*uChop);
      vec3 n=normalize(vN+vec3(dn.x,0.,dn.y)*(.5+.5*fade));vec3 v=normalize(cameraPosition-vW);float nv=max(dot(n,v),0.);
      float F=.02+.98*pow(1.-nv,5.);F=min(F,.85);
      vec3 r=reflect(-v,n);r.y=abs(r.y);vec3 env=uHasEnv>.5?textureCube(uEnv,vec3(-r.x,r.y,r.z)).rgb:uHor;
      if(uUseRefl>.5){vec2 uv=vR.xy/vR.w+dn.xy*.035;vec4 pr=texture2D(uRefl,uv);if(pr.r>=0.&&pr.g>=0.&&pr.b>=0.&&pr.r<6e4&&pr.g<6e4&&pr.b<6e4)env=mix(env,pr.rgb,.92);}
      float crest=clamp(vH/uAmp*.5+.5,0.,1.);vec3 water=mix(uDeep,uShal,crest*.55+pow(nv,2.)*.15);
      float sss=pow(max(dot(v,-vec3(uSunD.x,-.2,uSunD.z)),0.),3.)*smoothstep(.45,1.,crest);water+=uShal*sss*1.4*length(uSunC);
      vec3 c=mix(water,env,F);vec3 h=normalize(uSunD+v);float nh=max(dot(n,h),0.);float sp=pow(nh,1100.)*26.+pow(nh,160.)*.55;c+=uSunC*sp*uSpec;
      float fn=texture2D(uN,p*.045+uT*.01).a,fn2=texture2D(uN,p*.13-uT*.02).a;float streak=texture2D(uN,vec2(p.x*.02,p.y*.09)+uT*.006).a;float foam=smoothstep(.8,.98,crest+fn*.1)*smoothstep(.52,.8,fn2*.6+streak*.4)*clamp((uChop-.6)*.7,.12,.7);
      for(int i=0;i<${MAXS};i++){vec4 s=uShips[i];if(s.z<=0.)continue;vec2 dd=p-s.xy;float d=length(dd);float ring=smoothstep(s.z*1.15,s.z*.55,d)*smoothstep(s.z*.25,s.z*.6,d);float trail=0.;foam=max(foam,ring*(.55+.45*fn2)*s.w);}
      for(int i=0;i<14;i++){vec4 s=uIsl[i];if(s.z<=0.)continue;float d=length(p-s.xy)-s.z;float sh=smoothstep(30.,0.,d);c=mix(c,vec3(.2,.6,.58)*(.45+.5*min(1.,length(uSunC))),sh*.5);float surf=smoothstep(3.5,0.,abs(d-1.+sin(uT*1.4+atan(p.y-s.y,p.x-s.x)*6.)*1.4))*(.45+.55*fn2);foam=max(foam,surf*.85);}
      if(uPool.z>0.){vec2 pq=p-uPool.xy;float pd=length(pq);if(pd<uPool.z*1.15){float an=atan(pq.y,pq.x);float spi=sin(an*3.+log(pd+1.)*7.*uPool.w-uT*2.6*uPool.w);float pk=1.-pd/(uPool.z*1.15);foam=max(foam,smoothstep(.55,1.,spi)*pk*1.1);c*=mix(.28,1.,smoothstep(0.,uPool.z*.4,pd));}}
      c=mix(c,vec3(.9,.94,.97)*(.5+.4*min(1.,length(uSunC))),clamp(foam,0.,1.)*.75);c+=vec3(.6,.65,.8)*uFlash*.4*F;
      if(uGlow.w>0.){float gd=length(p-uGlow.xy);float gk=smoothstep(uGlow.z,uGlow.z*.45,gd)*uGlow.w;c+=vec3(.05,.75,1.)*gk*(clamp(foam,0.,1.)*2.2+.12+.25*fn2);}
      if(uArc.w>0.){vec2 d=p-uArc.xy;float L=length(d);if(L<uArc.w*1.04&&L>3.){vec2 n=d/L;vec2 sb=vec2(cos(uArc.z),-sin(uArc.z));for(int k=0;k<2;k++){float sd=k==0?-1.:1.;float st=k==0?uArcS.x:uArcS.y;if(st<=0.)continue;float hl=k==0?uArcS.z:uArcS.w;float a=acos(clamp(dot(n,sb*sd),-1.,1.));float inA=smoothstep(.345,.315,a);float rim=smoothstep(uArc.w*.955,uArc.w*.995,L)*(1.-smoothstep(uArc.w*.995,uArc.w*1.03,L));float edge=(smoothstep(.36,.325,a)-smoothstep(.325,.29,a));vec3 ac=mix(vec3(.9,.95,1.),vec3(1.,.4,.18),hl);float w=inA*(st*(.03+.07*hl)*(1.-L/uArc.w*.55)+rim*st*(.22+.3*hl))+edge*st*.1*(1.-L/uArc.w*.4);c+=ac*w*(.6+.4*length(uSunC)+.0);}}}
      float fg=smoothstep(uFN,uFF,dist);c=mix(c,uFogC,fg);if(!(c.r>=0.&&c.g>=0.&&c.b>=0.&&c.r<6e4&&c.g<6e4&&c.b<6e4))c=uFogC;gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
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
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: blend, uniforms: { uS: { value: 400 }, uA: { value: atlas }, uLight: { value: C(W0.sun).lerp(C(W0.hor), .5).multiplyScalar(.9) } },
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
    const ct = top(.9), cw = width(.9) * 1.7, cl = L * .2; const castle = new THREE.Mesh(new THREE.BoxGeometry(cw, D * .55, cl), [MAT.dark, MAT.dark, MAT.dark, MAT.dark, new THREE.MeshStandardMaterial({ color: 0x2a1c12, emissive: 0xffffff, emissiveMap: windowTex, emissiveIntensity: o.lampCol ? 2.4 : 1.6, map: windowTex, roughness: .6 }), MAT.dark]);
    castle.position.set(0, ct + D * .2, L * .41); G.add(castle); const crail = new THREE.Mesh(new THREE.BoxGeometry(cw * 1.04, L * .012, cl * 1.02), MAT.gold); crail.position.set(0, ct + D * .48, L * .41); G.add(crail);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(o.lampCol ? '#ff7a3a' : '#ffc46b'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); lamp.scale.setScalar(L * .16); lamp.position.set(0, ct + D * .85, L * .52); G.add(lamp);
    const lampM = new THREE.Mesh(new THREE.SphereGeometry(L * .018, 8, 6), new THREE.MeshBasicMaterial({ color: o.lampCol || 0xffd28a })); lampM.position.copy(lamp.position); G.add(lampM);
    // bowsprit
    const bs = new THREE.Mesh(new THREE.CylinderGeometry(L * .008, L * .013, L * .32, 6), MAT.dark); bs.position.set(0, top(0) + L * .03, -L / 2 - L * .1); bs.rotation.x = Math.PI / 2 - .38; G.add(bs); const bowTip = new THREE.Vector3(0, top(0) + L * .09, -L / 2 - L * .24);
    // masts, yards, sails, rigging
    const masts = o.masts || 2, MZ = masts === 3 ? [.24, .47, .7] : masts === 2 ? [.33, .6] : [.45], MH = masts === 3 ? [.82, 1, .72] : [.9, .75], sails = [], rope = [], tops = [];
    for (let m = 0; m < masts; m++) { const z = -L / 2 + MZ[m] * L, h = L * MH[m], base = top(MZ[m]) - .1; const mast = new THREE.Mesh(new THREE.CylinderGeometry(L * .009, L * .016, h, 8), MAT.dark); mast.position.set(0, base + h / 2, z); G.add(mast); tops.push(new THREE.Vector3(0, base + h, z));
      const nest = new THREE.Mesh(new THREE.CylinderGeometry(L * .035, L * .028, L * .018, 10), MAT.dark); nest.position.set(0, base + h * .7, z); G.add(nest);
      for (const [y0, sw, sh, main] of [[.18, B * 2, h * .34, true], [.55, B * 1.6, h * .27, false], [.83, B * 1.15, h * .14, false]]) { const yy = base + h * y0;
        const yard = new THREE.Mesh(new THREE.CylinderGeometry(L * .006, L * .006, sw * 1.06, 5), MAT.dark); yard.rotation.z = Math.PI / 2; yard.position.set(0, yy + sh, z); G.add(yard);
        const sg = new THREE.PlaneGeometry(sw, sh, 10, 8), sp = sg.attributes.position; for (let i = 0; i < sp.count; i++) { const u = sp.getX(i) / sw + .5, vv = sp.getY(i) / sh + .5; sp.setZ(i, -Math.sin(Math.PI * u) * Math.sin(Math.PI * (.12 + .88 * vv)) * sw * .17); sp.setX(i, sp.getX(i) * (1 - .1 * (1 - vv))); } sg.computeVertexNormals();
        const isMain = main && m === (masts === 3 ? 1 : 0); const sm = new THREE.MeshStandardMaterial({ map: isMain ? o.mainTex : o.sailTex, side: THREE.DoubleSide, roughness: .95, alphaTest: .5 });
        const sl = new THREE.Mesh(sg, sm); sl.position.set(0, yy + sh / 2, z - L * .012); G.add(sl); sails.push(sl); }
      for (const s of [1, -1]) for (let k = 0; k < 3; k++) { const gi = Math.round((MZ[m] + (k - 1) * .05) * N), g0 = gw[s > 0 ? 0 : 1][clamp(gi, 0, N)]; rope.push(new THREE.Vector3(0, base + h * .92, z), g0.clone().add(new THREE.Vector3(0, .1, 0))); } }
    rope.push(tops[0], bowTip); for (let m = 0; m < tops.length - 1; m++) rope.push(tops[m], tops[m + 1]); rope.push(tops[tops.length - 1], new THREE.Vector3(0, top(1), L / 2));
    G.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rope), MAT.rope));
    // the flag at the masthead
    const tall = tops.reduce((a, b) => b.y > a.y ? b : a), fg = new THREE.PlaneGeometry(L * .26, L * .17, 10, 5); fg.translate(L * .13, 0, 0); const fl = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: o.flagTex, side: THREE.DoubleSide, roughness: .85 }));
    fl.position.set(0, tall.y - L * .085, tall.z); fl.rotation.y = Math.PI / 2; G.add(fl); fl.userData.base = Float32Array.from(fg.attributes.position.array);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(L * .004, L * .004, L * .2, 5), MAT.dark); pole.position.set(0, tall.y + L * .02, tall.z); G.add(pole);
    // cannons through the gunports, both sides
    const guns = []; const gN = o.guns || 4; for (const s of [1, -1]) for (let i = 0; i < gN; i++) { const t = .16 + .66 * i / Math.max(1, gN - 1), w = width(t), y = top(t) - (top(t) + depth(t)) * .17, gun = new THREE.Mesh(new THREE.CylinderGeometry(L * .012, L * .016, L * .09, 8), MAT.iron); gun.rotation.z = Math.PI / 2; gun.position.set(s * (w + L * .02), y, -L / 2 + t * L); G.add(gun); guns.push(gun); }
    G.traverse(m => { if (m.isMesh) m.layers.set(0); }); G.userData = { L, D, flag: fl, sails, guns, bow: bowTip, ph: Math.random() * 6 }; return G; }
  function waveFlag(fl, t, amp) { const p = fl.geometry.attributes.position, b = fl.userData.base, xm = b[b.length - 3] || 1; for (let i = 0; i < p.count; i++) { const x = b[i * 3], y = b[i * 3 + 1]; p.array[i * 3 + 2] = (Math.sin(x * 1.4 - t * 8) + .4 * Math.sin(x * 3.1 + y * 2 - t * 13)) * amp * (x / xm); } p.needsUpdate = true; fl.geometry.computeVertexNormals(); }
  /* ================= quality ================= */
  let composer = null, bloomP = null, AddOns = null; const ft = []; let autoT = performance.now() + 5000;
  async function setQuality(name) { qName = name; Q = QUAL[name]; if (!renderer) return; renderer.setPixelRatio(Math.min(dpr, Q.pr) * (coarse && name === 'low' ? .85 : 1)); size(); buildSea(); setRefl(Q.refl);
    if (Q.bloom && !composer) { try { AddOns = AddOns || await import('/vendor/three-addons-170.min.js'); const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }); composer = new AddOns.EffectComposer(renderer, rt); composer.addPass(new AddOns.RenderPass(scene, cam));
      bloomP = new AddOns.UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .42, .5, .95); composer.addPass(bloomP); const outP = new AddOns.OutputPass(); composer.addPass(outP); /* Dec 15: a pixel too bright for the glow buffers would turn into infinity and spread as black; drop it */ try { const hp = bloomP.materialHighPassFilter, t1 = 'vec4 texel = texture2D( tDiffuse, vUv );'; if (hp.fragmentShader.includes(t1)) { hp.fragmentShader = hp.fragmentShader.replace(t1, t1 + ' if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.); texel.rgb = min(texel.rgb, vec3(48.));'); hp.needsUpdate = true; } const t2 = 'gl_FragColor = texture2D( tDiffuse, vUv );'; if (outP.material.fragmentShader.includes(t2)) { outP.material.fragmentShader = outP.material.fragmentShader.replace(t2, 'gl_FragColor = clamp( texture2D( tDiffuse, vUv ), 0., 500. );'); outP.material.needsUpdate = true; } } catch (e) {} size(); } catch (e) { console.warn('bloom off', e); composer = null; } }
    if (!Q.bloom && composer) { composer.dispose && composer.dispose(); composer = null; } }
  function size() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.fov = w < h ? 66 : 50; cam.updateProjectionMatrix(); if (renderer) { renderer.setSize(w, h, false); if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); } }
    const s = h * (renderer ? renderer.getPixelRatio() : 1) * .5 / Math.tan(cam.fov * Math.PI / 360); FX.m.uniforms.uS.value = SM.m.uniforms.uS.value = s; rainM.uniforms.uS.value = s; }
  /* ================= weather: rain and lightning ================= */
  const RN = 2600, rainPos = new Float32Array(Math.max(1, RN) * 6), rainG = new THREE.BufferGeometry(); rainG.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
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
    if (W0.bolt > .5) { boltT -= dt; if (boltT <= 0) { boltT = rnd(5, 13); lightning(); if (Math.random() < .4) setTimeout(() => alive && lightning(), 180); } } if (bolt) { bolt.userData.t -= dt; boltM.opacity = Math.max(0, bolt.userData.t * 4) * (Math.random() < .3 ? .3 : 1); if (bolt.userData.t <= 0) { scene.remove(bolt); bolt.geometry.dispose(); bolt = null; } }
    if (RN) { const cx = cam.position.x, cz = cam.position.z, nR = Math.floor(RN * (Q.rain / 2600) * clamp(W0.rain, 0, 1)); for (let i = 0; i < RN; i++) { const o = i * 6; if (i >= nR) { rainPos[o + 1] = rainPos[o + 4] = -999; continue; } rainPos[o] += rainV.x * dt; rainPos[o + 1] += rainV.y * dt; rainPos[o + 2] += rainV.z * dt;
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

  /* a pixel brighter than the glow buffers can hold turns into infinity, and the glow would spread it over the whole screen as black:
     the glow's input and the final picture drop any such value (it costs nothing) */
  function cleanPasses(bp, op) { try { const hp = bp.materialHighPassFilter, a = 'vec4 texel = texture2D( tDiffuse, vUv );'; if (hp && hp.fragmentShader.includes(a)) { hp.fragmentShader = hp.fragmentShader.replace(a, a + ' if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.); texel.rgb = min(texel.rgb, vec3(48.));'); hp.needsUpdate = true; }
      const m = op.material, b = 'gl_FragColor = texture2D( tDiffuse, vUv );'; if (m && m.fragmentShader.includes(b)) { m.fragmentShader = m.fragmentShader.replace(b, 'gl_FragColor = clamp( texture2D( tDiffuse, vUv ), 0., 500. );'); m.needsUpdate = true; } } catch (e) {} }
  /* ================================================================= THE OPEN SEA: weather that changes as you sail */
  const NUMK = ['el', 'az', 'si', 'amb', 'cov', 'fn', 'ff', 'amp', 'wind', 'rain', 'bolt', 'stars', 'exp', 'moon'], COLK = ['zen', 'hor', 'gnd', 'sun', 'cd', 'cl', 'fog', 'deep', 'shal'];
  const PRE = {}; for (const [k, p] of Object.entries(WX)) { const o = {}; for (const n of NUMK) o[n] = +p[n] || 0; for (const n of COLK) o[n] = new THREE.Color(p[n]); PRE[k] = o; }
  // a brighter moonlit night than the battle arena's, so you can still see your ship and the sea
  PRE.night.amb = .8; PRE.night.si = 1.05; PRE.night.exp = 1.75; PRE.night.ff = 1800; PRE.night.shal.multiplyScalar(1.5); PRE.night.deep.multiplyScalar(1.4); PRE.night.hor.multiplyScalar(1.15);
  // a storm at night: the storm's sky, much darker, lit by lightning
  PRE.nstorm = (() => { const o = {}; for (const n of NUMK) o[n] = PRE.storm[n]; for (const n of COLK) o[n] = PRE.storm[n].clone().multiplyScalar(n === 'sun' ? .6 : .28); o.exp = 1.55; o.si = .45; o.amb = .5; return o; })();
  PRE.nfog = (() => { const o = {}; for (const n of NUMK) o[n] = PRE.fog[n]; for (const n of COLK) o[n] = PRE.fog[n].clone().multiplyScalar(n === 'sun' ? .6 : .2); o.exp = 1.5; o.stars = 0; o.moon = 1; o.si = .5; return o; })();
  const blank = () => { const o = {}; for (const n of NUMK) o[n] = 0; for (const n of COLK) o[n] = new THREE.Color(0, 0, 0); return o; };
  function mixInto(o, p, w) { if (w <= 0) return; for (const n of NUMK) o[n] += p[n] * w; for (const n of COLK) { o[n].r += p[n].r * w; o[n].g += p[n].g * w; o[n].b += p[n].b * w; } }
  const WXT = blank(), WXC = blank(); let wxInfo = null, wxFirst = true, envAt = 0, envSig = 0;
  function wxTarget(x, z, t) { const w = SEAW.weatherAt(x, z, t), D = w.D, st = w.storm, fg = w.fog * (1 - st * .6); wxInfo = w;
    const o = blank(), base = 1 - st - fg * (1 - st), b = Math.max(0, base);
    mixInto(o, PRE.clear, b * D.day); mixInto(o, PRE.sunset, b * D.dusk); mixInto(o, PRE.night, b * D.night);
    mixInto(o, PRE.storm, st * (1 - D.night)); mixInto(o, PRE.nstorm, st * D.night);
    mixInto(o, PRE.fog, fg * (1 - st) * (1 - D.night)); mixInto(o, PRE.nfog, fg * (1 - st) * D.night);
    // the sun follows the clock; at night the moon takes its place
    const sunEl = D.el > 0 ? 4 + D.el * 58 : 4, moonEl = 32; o.el = sunEl * (1 - D.night) + moonEl * D.night; o.az = D.az * (1 - D.night) + 20 * D.night;
    o.rain = SEAW.sst(.35, .72, st); o.bolt = st > .62 ? 1 : 0; o.amp = .85 + st * 1.25 - fg * .1; o.wind = 6 + w.wind.s * 5 + st * 6; o.moon = D.night > .5 ? 1 : 0; o.stars = D.night * (1 - st) * (1 - fg);
    o.fogk = fg * .65 + st * .35; o.spec = 1 - D.night * .78 - st * .6 - fg * .5;
    for (const n of NUMK) WXT[n] = o[n]; for (const n of COLK) WXT[n].copy(o[n]); WXT.fogk = o.fogk; WXT.spec = o.spec; }
  function wxStep(dt) { const k = wxFirst ? 1 : Math.min(1, dt * .35); wxFirst = false;
    for (const n of NUMK) WXC[n] += (WXT[n] - WXC[n]) * k; for (const n of COLK) WXC[n].lerp(WXT[n], k); WXC.fogk = (WXC.fogk || 0) + ((WXT.fogk || 0) - (WXC.fogk || 0)) * k; WXC.spec = (WXC.spec == null ? 1 : WXC.spec) + (WXT.spec - (WXC.spec == null ? 1 : WXC.spec)) * k;
    for (const n of NUMK) W0[n] = WXC[n]; W0.bolt = WXT.bolt; W0.rain = WXC.rain; }
  function wxApply() { const c = WXC, el = c.el * Math.PI / 180, az = c.az * Math.PI / 180; sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    skyU.uZen.value.copy(c.zen); skyU.uHor.value.copy(c.hor); skyU.uGnd.value.copy(c.gnd); skyU.uSunC.value.copy(c.sun); skyU.uCov.value = c.cov; skyU.uCD.value.copy(c.cd); skyU.uCL.value.copy(c.cl); skyU.uStars.value = c.stars > .25 ? 1 : 0; skyU.uMoon.value = c.moon > .5 ? 1 : 0; skyU.uFog.value.copy(c.fog); skyU.uFogK.value = c.fogk || 0;
    if (renderer) renderer.toneMappingExposure = c.exp; scene.fog.color.copy(c.fog); scene.fog.near = c.fn; scene.fog.far = c.ff; hemi.color.copy(c.hor); hemi.groundColor.copy(c.gnd); W0.amb = c.amb; sun.color.copy(c.sun); sun.intensity = c.si; sun.position.copy(sunDir).multiplyScalar(300);
    seaU.uDeep.value.copy(c.deep); seaU.uShal.value.copy(c.shal); seaU.uSunC.value.copy(c.sun).multiplyScalar(c.si / 2.6); seaU.uHor.value.copy(c.hor); seaU.uFogC.value.copy(c.fog); seaU.uFN.value = c.fn; seaU.uFF.value = c.ff; seaU.uChop.value = c.amp; seaU.uSpec.value = clamp(c.spec == null ? 1 : c.spec, .18, 1);
    const st = wxInfo ? wxInfo.storm : 0; let sum = 0; WAVES.forEach((w, i) => { const m = i < 4 ? .72 + st * 1.55 : .85 + st * .5; w.q = w.q0 * m * (c.amp > 0 ? 1 : 1); seaU.uW.value[i].w = w.q; sum += w.q; }); AMPSUM = sum; seaU.uAmp.value = sum;
    SM.m.uniforms.uLight.value.copy(c.sun).lerp(c.hor, .5).multiplyScalar(.35 + .55 * (1 - (wxInfo ? wxInfo.D.night : 0)));
    if (wxInfo) { const a = wxInfo.wind.a; wind.set(Math.cos(a), Math.sin(a)).multiplyScalar(c.wind * .25); rainV.set(wind.x * 1.6, -42, wind.y * 1.6); }
    if (bloomP) bloomP.strength = .42 + (wxInfo ? wxInfo.D.night * .1 : 0);
    if (AC && BED.sea) { const tt = AC.currentTime; BED.sea.gain.setTargetAtTime(.05 + c.amp * .035, tt, .8); BED.rain.gain.setTargetAtTime(.06 * c.rain, tt, .8); BED.wind.gain.setTargetAtTime(.05 * clamp((c.wind - 8) / 8, 0, 1), tt, .8); }
    // relight the ships and water from the new sky now and then (a few milliseconds each time)
    const sig = Math.round(c.el / 6) + Math.round(c.cov * 10) * 100 + Math.round(c.exp * 10) * 10000 + Math.round((wxInfo ? wxInfo.D.night : 0) * 6) * 1e6; const n = performance.now();
    if (sig !== envSig && n - envAt > 6000 && localStorage.getItem('owenv') !== '0') { envSig = sig; envAt = n; updEnv(); scene.environmentIntensity = .55 + .45 * (1 - (wxInfo ? wxInfo.D.night : 0)) - st * .25; } }

  /* ================================================================= THE OPEN SEA: things in the world */
  const M_ = o => new THREE.MeshStandardMaterial(o), NIGHT = []; // materials that glow at night
  const MT = { red: M_({ color: 0x7a2620, roughness: .75 }), dark: M_({ color: 0x27303b, roughness: .6, metalness: .15 }), navy: M_({ color: 0x1d2c4a, roughness: .55, metalness: .2 }), green: M_({ color: 0x24493a, roughness: .6, metalness: .2 }),
    white: M_({ color: 0xe9e7e1, roughness: .45 }), deck: M_({ color: 0x6b2c22, roughness: .85 }), deckG: M_({ color: 0x55615a, roughness: .85 }), steel: M_({ color: 0x9aa1a8, roughness: .55, metalness: .25 }), black: M_({ color: 0x15181c, roughness: .6 }),
    stone: M_({ color: 0xc9c0ad, roughness: .95 }), stoneD: M_({ color: 0x8d8576, roughness: .95 }), grass: M_({ color: 0x4f7a3c, roughness: 1 }), sand: M_({ color: 0xd9c49a, roughness: .95 }), roof: M_({ color: 0x9a4b34, roughness: .8 }), wood: M_({ color: 0x6b4a2c, roughness: .9 }),
    pine: M_({ color: 0x2e5a34, roughness: .95, flatShading: true }), ice: M_({ color: 0xe6f4fb, roughness: .25, metalness: 0, emissive: 0x0b2534, flatShading: true }), rock: M_({ color: 0x6f6a63, roughness: .95, flatShading: true }), basalt: M_({ color: 0x2c2926, roughness: .95, flatShading: true }),
    bronze: M_({ color: 0x5b8a74, roughness: .6, metalness: .3 }), lava: new THREE.MeshBasicMaterial({ color: 0xff6a1a }), glow: new THREE.MeshBasicMaterial({ color: 0xffe2a0 }) };
  const winM = M_({ color: 0xe9e7e1, roughness: .45, emissive: 0xffd9a0, emissiveMap: windowTex, emissiveIntensity: 0 }); NIGHT.push(winM);
  const houseM = M_({ color: 0xffffff, roughness: .85, emissive: 0xffc070, emissiveMap: windowTex, emissiveIntensity: 0 }); NIGHT.push(houseM);
  const lampMats = []; // sprites that only show at night
  const glowSprite = (col, s, night) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(col), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.scale.set(s, s, 1); if (night) lampMats.push(sp.material); return sp; };
  function hullShape(L, B, bow, stern) { const s = new THREE.Shape(), hb = B / 2; s.moveTo(-hb * .82, -L / 2); s.lineTo(hb * .82, -L / 2); s.quadraticCurveTo(hb, -L / 2, hb, -L / 2 + L * stern); s.lineTo(hb, L / 2 - L * bow); s.quadraticCurveTo(hb, L / 2 - L * bow * .2, 0, L / 2); s.quadraticCurveTo(-hb, L / 2 - L * bow * .2, -hb, L / 2 - L * bow); s.lineTo(-hb, -L / 2 + L * stern); s.quadraticCurveTo(-hb, -L / 2, -hb * .82, -L / 2); return s; }
  /* curved outlines can leave a few zero-length normals; on the graphics card those become NaN and the glow spreads them over the whole screen */
  function fixNormals(g) { g.computeVertexNormals(); const n = g.attributes.normal; for (let i = 0; i < n.count; i++) { const x = n.getX(i), y = n.getY(i), z = n.getZ(i), l = Math.hypot(x, y, z); if (!(l > 1e-5)) n.setXYZ(i, 0, 1, 0); else n.setXYZ(i, x / l, y / l, z / l); } n.needsUpdate = true; return g; }
  const hullGeoC = new Map(); function hullM(L, B, D, mat, bow = .16, stern = .05) { const key = [L, B, D, bow, stern].join(); if (!hullGeoC.has(key)) { const g = new THREE.ExtrudeGeometry(hullShape(L, B, bow, stern), { depth: D, bevelEnabled: false, curveSegments: 10 }); g.rotateX(-Math.PI / 2); fixNormals(g); hullGeoC.set(key, g); } return new THREE.Mesh(hullGeoC.get(key), mat); }
  const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), cyl = (a, b, h, m, s = 12) => new THREE.Mesh(new THREE.CylinderGeometry(a, b, h, s), m);
  const CONT = ['#b8352b', '#2f5f9e', '#e0a92e', '#3b7d4f', '#d0d0cc', '#8c4a2f', '#2d8a95', '#6b6f78', '#c45a22'];
  function navLights(g, x, y, z) { const r = glowSprite('#ff3a2a', 9, true), gr = glowSprite('#3aff7a', 9, true), wt = glowSprite('#fff4d0', 11, true); r.position.set(-x, y, z); gr.position.set(x, y, z); wt.position.set(0, y + 14, z - 4); g.add(r, gr, wt); }
  function superstructure(g, B, z, decks, w, m) { let y = 0; for (let i = 0; i < decks; i++) { const b = box(B * w * (1 - i * .08), 3.4, 12 - i * 1.2, winM); b.position.set(0, y + 1.7, z); g.add(b); y += 3.4; } const br = box(B * w * 1.08, 1.6, 4, MT.white); br.position.set(0, y - 1, z - 4); g.add(br); return y; }
  const NPCB = {
    freighter(v) { const g = new THREE.Group(), L = 150, B = 24; const lo = hullM(L, B, 8, MT.red, .15); lo.position.y = -8; g.add(lo); const hi = hullM(L, B, 6.5, v % 3 === 0 ? MT.navy : v % 3 === 1 ? MT.dark : MT.green, .15); hi.position.y = -.2; g.add(hi);
      const dk = hullM(L * .98, B * .96, .3, MT.deckG, .16); dk.position.y = 6.2; g.add(dk);
      const geo = new THREE.BoxGeometry(2.4, 2.55, 6), mat = M_({ color: 0xffffff, roughness: .7 }); const pos = []; for (let z = -L / 2 + L * .16; z < L / 2 - L * .26; z += 6.4) for (let x = -B / 2 + 2.6; x <= B / 2 - 2.6; x += 2.55) { const h = 2 + ((Math.abs(Math.sin(z * 12.9 + x * 7.1 + v)) * 4) | 0); for (let k = 0; k < h; k++) pos.push([x, 6.5 + 1.28 + k * 2.56, z]); }
      const im = new THREE.InstancedMesh(geo, mat, pos.length), m4 = new THREE.Matrix4(), col = new THREE.Color(); pos.forEach((p, i) => { m4.makeTranslation(p[0], p[1], p[2]); im.setMatrixAt(i, m4); im.setColorAt(i, col.set(CONT[(i * 7 + v * 3 + ((p[2] * 3) | 0)) % CONT.length]).offsetHSL(0, 0, (Math.sin(i * 3.1) * .05))); }); g.add(im);
      const sy = superstructure(g, B, L / 2 - L * .13, 5, .9); const f = cyl(2.6, 3, 9, MT.black, 16); f.position.set(0, 6.5 + sy + 2, L / 2 - L * .07); g.add(f); const fb = cyl(2.65, 2.65, 2, MT.red, 16); fb.position.set(0, 6.5 + sy + 4.5, L / 2 - L * .07); g.add(fb);
      g.children.forEach(c => { if (c.material === winM || c.material === MT.white) c.position.y += 6.5; }); navLights(g, B * .55, 6.5 + sy, L / 2 - L * .17); const mast = cyl(.3, .4, 14, MT.steel, 6); mast.position.set(0, 13, -L / 2 + 8); g.add(mast);
      g.userData = { L, B, funnel: new THREE.Vector3(0, 6.5 + sy + 7, L / 2 - L * .07), big: 1 }; return g; },
    tanker(v) { const g = new THREE.Group(), L = 170, B = 28; const lo = hullM(L, B, 9, MT.red, .14); lo.position.y = -9; g.add(lo); const hi = hullM(L, B, 5.5, v % 2 ? MT.dark : MT.navy, .14); hi.position.y = -.2; g.add(hi);
      const dk = hullM(L * .985, B * .96, .3, MT.deck, .15); dk.position.y = 5.2; g.add(dk); for (const x of [-4, 0, 4]) { const p = cyl(.5, .5, L * .72, MT.steel, 8); p.rotation.x = Math.PI / 2; p.position.set(x, 6.2, -L * .06); g.add(p); }
      for (let i = 0; i < 6; i++) { const t = box(B * .3, 1.4, 2.2, MT.steel); t.position.set(0, 6.4, -L / 2 + L * .18 + i * L * .1); g.add(t); }
      const z0 = L / 2 - L * .11; let y = 5.5; for (let i = 0; i < 5; i++) { const b = box(B * .82 * (1 - i * .08), 3.4, 13 - i, winM); b.position.set(0, y + 1.7, z0); g.add(b); y += 3.4; } const f = cyl(2.8, 3.2, 8, MT.black, 16); f.position.set(0, y + 2, L / 2 - L * .05); g.add(f);
      navLights(g, B * .5, y, z0 - 5); g.userData = { L, B, funnel: new THREE.Vector3(0, y + 6, L / 2 - L * .05), big: 1 }; return g; },
    fishing(v) { const g = new THREE.Group(), L = 22, B = 6.5; const h = hullM(L, B, 4.2, v % 2 ? MT.navy : MT.red, .25, .08); h.position.y = -2.4; g.add(h); const w = hullM(L, B, .9, MT.white, .25, .08); w.position.y = 1.6; g.add(w);
      const cab = box(4.2, 3, 5, winM); cab.position.set(0, 3.8, 2); g.add(cab); const rf = box(4.6, .3, 5.4, MT.white); rf.position.set(0, 5.4, 2); g.add(rf);
      const mast = cyl(.15, .2, 9, MT.steel, 6); mast.position.set(0, 7, -2); g.add(mast); for (const s of [1, -1]) { const bm = cyl(.1, .12, 9, MT.steel, 5); bm.rotation.z = s * 1.0; bm.position.set(s * 3.6, 6.2, -2); g.add(bm); }
      navLights(g, 2.3, 5.6, 2); g.userData = { L, B, funnel: new THREE.Vector3(0, 6, 4.5) }; return g; },
    schooner(v) { const fc = flagCanvas('npc' + v, { color: ['#c9a227', '#2b6cb0', '#b83232', '#2f855a'][v % 4] }); const s = makeShip({ L: 16, hullTex: hullFor('npc' + (v % 3), ['#4a3020', '#22303f', '#e9e4d8'][v % 3], ['#c9a227', '#7a1f1f', '#1f3a7a'][v % 3], '#d6ab52'), mainTex: clothTex(null), sailTex: clothTex(null), flagTex: tex(fc.c), masts: 2, guns: 2 });
      s.scale.setScalar(2.1); const g = new THREE.Group(); g.add(s); g.userData = { L: 34, B: 9, ship: s }; return g; },
    ferry(v) { const g = new THREE.Group(), L = 62, B = 14; const lo = hullM(L, B, 4.5, MT.navy, .2); lo.position.y = -4.5; g.add(lo); const hi = hullM(L, B, 4, MT.white, .2); hi.position.y = -.2; g.add(hi);
      let y = 3.8; for (let i = 0; i < 3; i++) { const b = box(B * (.92 - i * .1), 3, L * (.62 - i * .12), winM); b.position.set(0, y + 1.5, 2 + i * 2); g.add(b); y += 3; } const f = cyl(1.8, 2.1, 5, MT.navy, 14); f.position.set(0, y + 2, 10); g.add(f);
      navLights(g, B * .5, y, -4); g.userData = { L, B, funnel: new THREE.Vector3(0, y + 4.5, 10) }; return g; } };
  // one master model per kind and style; every ship on the water is a cheap copy that shares its geometry and materials
  const NPCM = new Map(); function npcModel(k, v) { const key = k + (v % 3); if (!NPCM.has(key)) NPCM.set(key, NPCB[k](v % 3)); const g = NPCM.get(key).clone(); g.userData = NPCM.get(key).userData; return g; }
  const NPCS = SEAW.npcs.map(n => ({ n, m: null, x: 0, z: 0, yaw: 0, v: 0, hornAt: 0 }));


  /* ---------- terrain: smooth islands with beaches, grass, woods and rock, and an irregular coastline ---------- */
  const terrM = M_({ vertexColors: true, roughness: .93, metalness: 0 });
  const CT = { sand: new THREE.Color(0xd8c39a), wet: new THREE.Color(0xa8946c), grassL: new THREE.Color(0x7e9e4c), grass: new THREE.Color(0x5b8a3a), wood: new THREE.Color(0x3d6a30), rock: new THREE.Color(0x837c70), rockD: new THREE.Color(0x5b554c), ash: new THREE.Color(0x3b3430), stone: new THREE.Color(0xb9b2a2) };
  function terrain(s, o = {}) { const R = s.r, rn = SEAW.rng(s.s + 11), rings = o.rings || Math.min(34, 16 + Math.round(R / 9)), segs = o.segs || Math.min(96, 40 + Math.round(R / 3)), Hk = o.H != null ? o.H : Math.min(70, R * (.22 + rn() * .2));
    const ph = Array.from({ length: 8 }, () => rn() * 6.283), fr = [1.3, 2.7, 4.1, 6.3].map(f => f / R * 6), prof = o.prof || (d => Math.pow(Math.max(0, 1 - d * d), 1.35));
    const reff = a => R * (1 + .16 * Math.sin(3 * a + ph[0]) + .09 * Math.sin(5 * a + ph[1]) + .05 * Math.sin(11 * a + ph[2]));
    const nz = (x, z) => .5 * Math.sin(x * fr[0] + ph[3]) * Math.cos(z * fr[0] + ph[4]) + .28 * Math.sin(x * fr[1] - ph[5]) * Math.sin(z * fr[1] + ph[6]) + .14 * Math.sin(x * fr[2] + z * fr[2] * .7 + ph[7]) + .07 * Math.sin(x * fr[3] - z * fr[3]);
    const pos = [], col = [], idx = [], H = [], hAt = (x, z) => { const a = Math.atan2(z, x), re = reff(a), d = Math.hypot(x, z) / re; if (d >= 1) return -1.5 - (d - 1) * re * .35; const base = prof(d), rough = o.rough != null ? o.rough : .22; return 1.2 + Hk * base * (1 + rough * nz(x, z)) * (o.flat && d < o.flat ? 0 : 1) + (o.flat && d < o.flat ? (o.flatH || 0) : 0) - 1.2 * Math.pow(d, 6); };
    pos.push(0, hAt(0, 0), 0); H.push(hAt(0, 0));
    for (let i = 1; i <= rings; i++) { const f = Math.pow(i / rings, .85) * 1.16; for (let j = 0; j < segs; j++) { const a = j / segs * 6.283, re = reff(a), x = Math.cos(a) * re * f, z = Math.sin(a) * re * f, y = hAt(x, z); pos.push(x, y, z); H.push(y); } }
    for (let j = 0; j < segs; j++) idx.push(0, 1 + (j + 1) % segs, 1 + j);
    for (let i = 1; i < rings; i++) for (let j = 0; j < segs; j++) { const a = 1 + (i - 1) * segs + j, b = 1 + (i - 1) * segs + (j + 1) % segs, c = a + segs, d = b + segs; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const nrm = g.attributes.normal, tc = new THREE.Color();
    for (let i = 0; i < H.length; i++) { const y = H[i], slope = 1 - nrm.getY(i), n = (Math.sin(pos[i * 3] * .21 + ph[0]) * Math.cos(pos[i * 3 + 2] * .17) + 1) * .5;
      if (o.pal === 'volcano') { if (y < 1.3) tc.copy(CT.wet); else if (y < 2.6) tc.copy(CT.sand).lerp(CT.ash, .5); else if (y < Hk * .1 && slope < .3) tc.copy(CT.grass).lerp(CT.ash, .45 + n * .25); else if (y > Hk * .7) tc.copy(CT.ash).lerp(new THREE.Color(0x2a1d18), .5 + n * .3); else tc.copy(CT.ash).lerp(CT.rockD, slope + n * .3); }
      else if (o.pal === 'stone') { if (y < 1.3) tc.copy(CT.wet); else if (y < (o.flatH || 2) - .3) tc.copy(CT.sand); else tc.copy(CT.grassL).lerp(CT.grass, n); }
      else { if (y < .9) tc.copy(CT.wet); else if (y < 2.4) tc.copy(CT.sand); else if (y < 3.6) tc.copy(CT.sand).lerp(CT.grassL, (y - 2.4) / 1.2); else if (slope > .42) tc.copy(CT.rock).lerp(CT.rockD, n); else { tc.copy(CT.grassL).lerp(CT.grass, Math.min(1, (y - 3.6) / 10)); if (o.pal === 'forest' || y > 10) tc.lerp(CT.wood, .35 + n * .45); if (y > Hk * .8) tc.lerp(CT.rock, .4); } }
      tc.offsetHSL(0, 0, (rn() - .5) * .04); col.push(tc.r, tc.g, tc.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); const m = new THREE.Mesh(g, terrM); m.userData.hAt = hAt; m.userData.Hk = Hk; return m; }
  // trees: instanced pines and palms placed on the slopes (not on the beach, not on cliffs)
  const pineG = (() => { const g = new THREE.ConeGeometry(2.4, 9, 7); g.translate(0, 6, 0); const t = new THREE.CylinderGeometry(.3, .4, 2, 5); t.translate(0, 1, 0); return [g, t]; })(), palmG = (() => { const t = new THREE.CylinderGeometry(.22, .38, 10, 6); t.translate(0, 5, 0); const l = new THREE.ConeGeometry(4.6, 1.9, 8, 1, true); l.rotateX(Math.PI); l.translate(0, 10, 0); return [l, t]; })();
  const leafM2 = M_({ color: 0x3e7a2e, roughness: .85, side: THREE.DoubleSide, flatShading: true }), trunkM2 = M_({ color: 0x7a5a3a, roughness: .95 });
  function trees(group, ter, s, n, palm) { const rn = SEAW.rng(s.s + 23), hAt = ter.userData.hAt, pts = []; for (let i = 0; i < n * 4 && pts.length < n; i++) { const a = rn() * 6.283, d = Math.sqrt(rn()) * s.r * .92, x = Math.cos(a) * d, z = Math.sin(a) * d, y = hAt(x, z); if (y < (palm ? 2.6 : 4) || y > ter.userData.Hk * .85 + 1.2) continue; const sl = Math.abs(hAt(x + 2, z) - y) + Math.abs(hAt(x, z + 2) - y); if (sl > 2.6) continue; pts.push([x, y - .3, z]); }
    if (!pts.length) return; const [cg, tg] = palm ? palmG : pineG, a = new THREE.InstancedMesh(cg, palm ? leafM2 : MT.pine, pts.length), b = new THREE.InstancedMesh(tg, palm ? trunkM2 : trunkM2, pts.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    pts.forEach((pt, i) => { const k = .75 + rn() * .6; e.set(palm ? (rn() - .5) * .25 : 0, rn() * 6.283, palm ? (rn() - .5) * .25 : 0); q.setFromEuler(e); sc.set(k, k * (palm ? .9 + rn() * .3 : .85 + rn() * .5), k); p.set(pt[0], pt[1], pt[2]); m4.compose(p, q, sc); a.setMatrixAt(i, m4); b.setMatrixAt(i, m4); }); group.add(a, b); }
  function landIsland(s, o) { const g = new THREE.Group(); g.position.set(s.x, 0, s.z); const ter = terrain(s, o); g.add(ter); g.userData.ter = ter; scene.add(g); return g; }

  /* ---------- islands of every kind ---------- */
  const ISL = new Map(), rayc = new THREE.Raycaster();
  function scatter(group, target, n, rn, r, make) { const pts = []; target.updateMatrixWorld(true); for (let i = 0; i < n * 2 && pts.length < n; i++) { const a = rn() * 6.283, d = Math.sqrt(rn()) * r; const o = new THREE.Vector3(group.position.x + Math.cos(a) * d, 400, group.position.z + Math.sin(a) * d); rayc.set(o, new THREE.Vector3(0, -1, 0)); const hit = rayc.intersectObject(target, false)[0]; if (hit && hit.point.y > 1.2) pts.push(hit.point.sub(group.position)); } if (pts.length) group.add(make(pts, rn)); }
  function pines(pts, rn) { const g = new THREE.ConeGeometry(2.2, 9, 7); g.translate(0, 4.5, 0); const im = new THREE.InstancedMesh(g, MT.pine, pts.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(); pts.forEach((p, i) => { const k = .7 + rn() * .9; s.set(k, k * (.9 + rn() * .5), k); m4.compose(p, q, s); im.setMatrixAt(i, m4); }); return im; }
  function rockIsland(s) { const g = new THREE.Group(), rn = SEAW.rng(s.s); g.position.set(s.x, 0, s.z); const n = 3 + Math.floor(rn() * 4); for (let i = 0; i < n; i++) { const a = rn() * 6.283, d = rn() * s.r * .55, rr = s.r * (.3 + rn() * .45); const geo = new THREE.DodecahedronGeometry(rr, 1), p = geo.attributes.position; for (let j = 0; j < p.count; j++) { const k = 1 + (Math.sin(p.getX(j) * 1.7 + i) * Math.cos(p.getZ(j) * 1.3) * .18); p.setXYZ(j, p.getX(j) * k, p.getY(j) * k * (.6 + rn() * .2), p.getZ(j) * k); } geo.computeVertexNormals(); const m = new THREE.Mesh(geo, MT.rock); m.position.set(Math.cos(a) * d, -rr * .25, Math.sin(a) * d); m.rotation.y = rn() * 6; g.add(m); } scene.add(g); return g; }
  function iceIsland(s) { const g = new THREE.Group(), rn = SEAW.rng(s.s); g.position.set(s.x, 0, s.z); const n = 2 + Math.floor(rn() * 3); for (let i = 0; i < n; i++) { const a = rn() * 6.283, d = rn() * s.r * .5, rr = s.r * (.35 + rn() * .4), geo = new THREE.IcosahedronGeometry(rr, 1); geo.scale(1, .5 + rn() * .9, 1); const m = new THREE.Mesh(geo, MT.ice); m.position.set(Math.cos(a) * d, rr * .05, Math.sin(a) * d); m.rotation.set(rn() * .3, rn() * 6, rn() * .3); g.add(m); }
    for (let i = 0; i < 10; i++) { const a = rn() * 6.283, d = s.r * (1.1 + rn() * 1.4), m = new THREE.Mesh(new THREE.IcosahedronGeometry(2 + rn() * 5, 0), MT.ice); m.scale.y = .4; m.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); g.add(m); } scene.add(g); return g; }
  function volcanoIsland(s) { const H_ = s.r * .9, g = landIsland(s, { H: H_, rough: .1, pal: 'volcano', prof: d => d < .11 ? .82 + d * 1.4 : Math.pow(1 - (d - .11) / .89, 1.25) * .97 });
    const crater = new THREE.Mesh(new THREE.CircleGeometry(s.r * .1, 24), MT.lava); crater.rotation.x = -Math.PI / 2; crater.position.y = 1.2 + H_ * .84; g.add(crater); const gl = glowSprite('#ff7a2a', s.r * .9, false); gl.position.y = H_ + 8; g.add(gl);
    g.userData.top = new THREE.Vector3(s.x, H_ * .9, s.z); g.userData.glow = gl; return g; }
  function ruinsIsland(s) { const g = landIsland(s, { H: 9, rough: .12, flat: .5, flatH: 9, pal: 'stone' }), rn = SEAW.rng(s.s + 2), W_ = s.r * .55, D_ = s.r * .32, top = 9.2; const base = box(W_ + 8, 3, D_ + 8, MT.stoneD); base.position.y = top; g.add(base); trees(g, g.userData.ter, s, 10, false);
    for (let i = 0; i < 7; i++) for (const zz of [-1, 1]) { const broken = rn() < .35, h = broken ? 3 + rn() * 7 : 14, c = cyl(1.4, 1.6, h, MT.stone, 10); c.position.set(-W_ / 2 + i * W_ / 6, top + 1.5 + h / 2, zz * D_ / 2); g.add(c); if (!broken && rn() < .6) { const lt = box(W_ / 6 + 3.2, 1.6, 3.6, MT.stone); lt.position.set(-W_ / 2 + i * W_ / 6 + W_ / 12, top + 1.5 + h + .8, zz * D_ / 2); g.add(lt); } }
    for (let i = 0; i < 6; i++) { const b = box(2 + rn() * 3, 1.2 + rn(), 1.5 + rn() * 2, MT.stone); b.position.set((rn() - .5) * W_, top + 2, (rn() - .5) * D_ * 1.6); b.rotation.set(rn(), rn() * 3, rn() * .5); g.add(b); } return g; }
  function statueIsland(s) { const g = landIsland(s, { H: 12, rough: .1, flat: .45, flatH: 12, pal: 'stone' }), top = 12, M = MT.bronze; const ped = box(26, 18, 26, MT.stoneD); ped.position.y = top + 9; g.add(ped); const y0 = top + 18;
    for (const x of [-4, 4]) { const l = box(5, 26, 6, M); l.position.set(x, y0 + 13, 0); g.add(l); } const robe = cyl(7, 9, 30, M, 10); robe.position.y = y0 + 26 + 15 - 14; g.add(robe); const torso = box(14, 18, 8, M); torso.position.y = y0 + 44; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 12), M); head.position.y = y0 + 58; g.add(head); const arm = cyl(1.8, 2, 22, M, 8); arm.position.set(9, y0 + 60, 0); arm.rotation.z = -.25; g.add(arm); const arm2 = cyl(1.8, 2, 18, M, 8); arm2.position.set(-9, y0 + 44, 3); arm2.rotation.x = .3; g.add(arm2);
    const cup = cyl(3, 1.5, 4, M, 10); cup.position.set(11.8, y0 + 72, 0); g.add(cup); const fl = glowSprite('#ffb04a', 26, false); fl.position.set(11.8, y0 + 77, 0); g.add(fl); g.userData.flame = fl; g.rotation.y = Math.atan2(-s.x, -s.z); return g; }
  function buildIsland(s) { let g; if (s.k === 'rock') g = rockIsland(s); else if (s.k === 'ice') g = iceIsland(s); else if (s.k === 'volcano') g = volcanoIsland(s); else if (s.k === 'ruins') g = ruinsIsland(s); else if (s.k === 'statue') g = statueIsland(s);
    else { const palm = s.k === 'palm'; g = landIsland(s, { pal: s.k, H: palm ? Math.min(26, s.r * .2) : undefined }); trees(g, g.userData.ter, s, Math.min(palm ? 60 : 140, Math.round(s.r * s.r / (palm ? 260 : 120)) + 2), palm); }
    g.userData.k = s.k; return g; }

  /* ---------- harbours: quays, warehouses, a town, cranes and a lighthouse ---------- */
  const PORTG = new Map(), beams = [];
  const stripeTex = (() => { const c = mkCanvas(64, 256), g = c.getContext('2d'); for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f2efe8' : '#b5332b'; g.fillRect(0, i * 32, 64, 32); } return tex(c); })();
  const beamM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uA: { value: 0 } }, vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uA;varying vec2 vU;void main(){gl_FragColor=vec4(1.,.92,.7,1.)*uA*pow(clamp(vU.y,0.,1.),1.6)*.35;}' });
  function buildPort(p) { const g = new THREE.Group(), rn = SEAW.rng(9000 + p.i), R_ = p.r; g.position.set(p.x, 0, p.z);
    const ter = terrain({ r: R_ * .98, s: 777 + p.i }, { H: 0, rough: 0, flat: .93, flatH: 1.2, pal: 'stone', rings: 22, segs: 80 }); g.add(ter);
    const plaza = cyl(R_ * .45, R_ * .45, .6, MT.stone, 40); plaza.position.y = 2.3; g.add(plaza);
    const out = p.i === 0 ? rn() * 6.283 : Math.atan2(-p.z, -p.x); // the harbour faces the open sea (the middle of the map)
    for (const off of [-.35, .35]) { const a = out + off, pier = box(10, 2.4, 140, MT.stone); pier.position.set(Math.cos(a) * (R_ + 60), .8, Math.sin(a) * (R_ + 60)); pier.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)); g.add(pier);
      for (let k = 0; k < 6; k++) { const bol = cyl(.5, .6, 1.4, MT.black, 6); bol.position.set(Math.cos(a) * (R_ + 8 + k * 22) + Math.sin(a) * 4.4, 2.6, Math.sin(a) * (R_ + 8 + k * 22) - Math.cos(a) * 4.4); g.add(bol); } }
    // warehouses near the water
    for (let i = 0; i < 6; i++) { const a = out + (i - 2.5) * .18, d = R_ * .8, w = box(16 + rn() * 10, 9 + rn() * 4, 30 + rn() * 14, [MT.red, MT.navy, MT.stoneD, MT.green][i % 4]); w.position.set(Math.cos(a) * d, 2 + w.geometry.parameters.height / 2, Math.sin(a) * d); w.rotation.y = -a; g.add(w); }
    // the town
    const N = 70, hg = new THREE.BoxGeometry(1, 1, 1), rg = new THREE.ConeGeometry(.75, .6, 4); rg.rotateY(Math.PI / 4); const hm = new THREE.InstancedMesh(hg, houseM, N), rm = new THREE.InstancedMesh(rg, MT.roof, N), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), col = new THREE.Color();
    let n = 0; for (let i = 0; i < 400 && n < N; i++) { const a = rn() * 6.283, d = R_ * (.2 + rn() * .55); if (Math.abs(((a - out + 9.42) % 6.283) - 3.14) < .7 && d > R_ * .55) continue; const w = 7 + rn() * 9, h = 6 + rn() * 12, dd = 7 + rn() * 9; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
      ps.set(Math.cos(a) * d, 2.4 + h / 2, Math.sin(a) * d); sc.set(w, h, dd); m4.compose(ps, q, sc); hm.setMatrixAt(n, m4); hm.setColorAt(n, col.set(['#efe3c8', '#e8d2b0', '#d9c3a2', '#f0ede6', '#e2b98f', '#cfd8d6'][n % 6]));
      ps.y = 2.4 + h + h * .0 + 2.2; sc.set(w * 1.15, 4.4, dd * 1.15); m4.compose(ps, q, sc); rm.setMatrixAt(n, m4); rm.setColorAt(n, col.set(['#9a4b34', '#7d3b2a', '#5b5f66', '#a5643e'][n % 4])); n++; }
    hm.count = rm.count = n; g.add(hm, rm);
    // cranes
    for (const off of [-.2, .2]) { const a = out + off, cx = Math.cos(a) * (R_ + 12), cz = Math.sin(a) * (R_ + 12); const tw = box(3, 36, 3, MT.red); tw.position.set(cx, 20, cz); g.add(tw); const jib = box(2, 2, 46, MT.red); jib.position.set(cx + Math.cos(a) * 14, 37, cz + Math.sin(a) * 14); jib.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)); g.add(jib); }
    // the lighthouse on the outer point
    const la = out + .75, lx = Math.cos(la) * R_ * .93, lz = Math.sin(la) * R_ * .93; const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 4.6, 30, 18), M_({ map: stripeTex, roughness: .6 })); tower.position.set(lx, 17, lz); g.add(tower);
    const gal = cyl(4.4, 4.4, .8, MT.black, 18); gal.position.set(lx, 32.4, lz); g.add(gal); const lan = cyl(2.6, 2.6, 4, MT.glow, 12); lan.position.set(lx, 34.8, lz); g.add(lan); const cap = new THREE.Mesh(new THREE.ConeGeometry(3.2, 3, 12), MT.red); cap.position.set(lx, 38.3, lz); g.add(cap);
    const lg = glowSprite('#ffe6a8', 40, true); lg.position.set(lx, 35, lz); g.add(lg);
    const bg = new THREE.ConeGeometry(42, 700, 20, 1, true); bg.translate(0, -350, 0); bg.rotateZ(Math.PI / 2); const beam = new THREE.Group(); beam.position.set(lx, 35, lz); for (const s of [0, Math.PI]) { const b = new THREE.Mesh(bg, beamM); b.rotation.y = s; b.layers.set(1); beam.add(b); } g.add(beam); beams.push(beam);
    // a few ships moored at the quays
    for (let i = 0; i < 2; i++) { const a = out + (i ? .35 : -.35), fc = flagCanvas('port' + p.i + i, { color: ['#3a8dff', '#d6ab52', '#c0392b', '#2e8b57'][(p.i + i) % 4] }); const sh = makeShip({ L: 10, hullTex: hullFor('npc' + i, '#5a3a22', '#7a1f1f', '#d6ab52'), mainTex: clothTex(null), sailTex: clothTex(null), flagTex: tex(fc.c), masts: 1 + i, guns: 2 });
      sh.position.set(Math.cos(a) * (R_ + 50) + Math.sin(a) * 11, -.2, Math.sin(a) * (R_ + 50) - Math.cos(a) * 11); sh.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)); g.add(sh); }
    const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex('⚓ ' + p.name, '#ffd36b'), depthWrite: false, transparent: true })); lab.scale.set(110, 24, 1); lab.position.y = 75; lab.layers.set(1); g.add(lab);
    scene.add(g); g.userData = { beam }; return g; }

  /* ---------- wonders ---------- */
  const WRG = new Map();
  function buildWreck(w) { const g = new THREE.Group(); g.position.set(w.x, 0, w.z); const sh = makeShip({ L: 12 + w.k * 2, hullTex: hullFor('wreck', '#3a2c22', '#2a2520', '#6b5a3a'), mainTex: clothTex(null, { torn: true, base: '#bfb29a' }), sailTex: clothTex(null, { torn: true, base: '#a89c84' }), flagTex: tex(mkCanvas(4, 4)), masts: 2 + (w.k % 2), guns: 3 });
    sh.rotation.set(w.tilt * .6, w.yaw, w.tilt); sh.position.y = -4.5; g.add(sh); const gl = glowSprite('#ffd36b', 7, false); gl.position.set(2, 1.5, 3); g.add(gl); g.userData = { glint: gl }; scene.add(g); return g; }
  // a kraken: eight tentacles of 14 segments each, drawn as one instanced mesh
  const KR = new Map(), tentG = new THREE.CylinderGeometry(1, 1, 1, 9); tentG.translate(0, .5, 0);
  const tentM = M_({ color: 0x6d2738, roughness: .5, metalness: .1, emissive: 0x1a0508 });
  function buildKraken() { const im = new THREE.InstancedMesh(tentG, tentM, 8 * 14); im.frustumCulled = false; const head = new THREE.Mesh(new THREE.SphereGeometry(16, 20, 14, 0, 6.283, 0, Math.PI / 2), tentM); const eyes = []; for (const s of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd23a })); e.position.set(s * 7, 5, -12); head.add(e); eyes.push(e); }
    const g = new THREE.Group(); g.add(im, head); scene.add(g); return { g, im, head }; }
  const m4k = new THREE.Matrix4(), qk = new THREE.Quaternion(), vk = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), sck = new THREE.Vector3();
  function poseKraken(K, k, t) { K.g.position.set(k.x, 0, k.z); const rise = k.rise; K.head.position.y = -16 + rise * 14; K.head.rotation.y = t * .05; let n = 0;
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + Math.sin(t * .3 + i) * .1; let px = Math.cos(a) * 18, pz = Math.sin(a) * 18, py = -6; const H_ = (30 + (i % 3) * 8) * rise;
      for (let j = 0; j < 14; j++) { const f = j / 13, curl = f * f * 2.4 * Math.sin(t * .9 + i * 1.7), out = 6 + f * 22; const nx = Math.cos(a) * (18 + out * (1 - f * .5)) + Math.cos(a + 1.57) * Math.sin(t * 1.3 + i + f * 4) * 6 * f, nz = Math.sin(a) * (18 + out * (1 - f * .5)) + Math.sin(a + 1.57) * Math.sin(t * 1.3 + i + f * 4) * 6 * f, ny = -6 + Math.sin(f * Math.PI * .85) * H_ + curl * 6 * rise;
        vk.set(nx - px, ny - py, nz - pz); const len = vk.length() || .01; qk.setFromUnitVectors(up, vk.normalize()); const r = (2.6 - f * 2.2) * (.4 + .6 * rise); sck.set(r, len, r); m4k.compose(new THREE.Vector3(px, py, pz), qk, sck); K.im.setMatrixAt(n++, m4k); px = nx; py = ny; pz = nz; } }
    K.im.instanceMatrix.needsUpdate = true; K.g.visible = rise > .01; }
  // the ghost ship: a pale green galleon with torn sails that fades when you get close
  let GH = null; function buildGhost() { const ghM = new THREE.MeshBasicMaterial({ color: 0x8affd0, transparent: true, opacity: .35, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const sh = makeShip({ L: 16, hullTex: hullFor('ghost', '#3f5f55', '#6aa08c', '#a0ffd8'), mainTex: clothTex(null, { torn: true, base: '#cfeee0' }), sailTex: clothTex(null, { torn: true, base: '#bfe6d4' }), flagTex: tex(mkCanvas(4, 4)), masts: 3, guns: 4 });
    sh.traverse(o => { if (o.isMesh) { const m = ghM.clone(); if (o.material && o.material.isMaterial && o.material.map && o.material.map.isTexture) { m.map = o.material.map; } o.material = m; } }); sh.scale.setScalar(1.3); const g = new THREE.Group(); g.add(sh); const gl = glowSprite('#4affb0', 60, false); gl.position.y = 14; g.add(gl); scene.add(g); return { g, sh, gl }; }
  // whales: a smooth body and tail flukes; they cruise just under the surface, blow, and now and then breach
  const WHG = new Map(); const whaleGeo = (() => { const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16, r = Math.sin(Math.pow(t, .7) * Math.PI) * 2.3 * (1 - t * .35); pts.push(new THREE.Vector2(Math.max(.05, r), (t - .5) * 18)); } const g = new THREE.LatheGeometry(pts, 16); g.rotateX(-Math.PI / 2); return g; })();
  const whaleM = M_({ color: 0x2f3a45, roughness: .45, metalness: .1 });
  function buildWhalePod(w) { const g = new THREE.Group(), list = []; for (let i = 0; i < 3; i++) { const b = new THREE.Group(), body = new THREE.Mesh(whaleGeo, whaleM); b.add(body); for (const s of [1, -1]) { const fl = box(4.2, .3, 2.2, whaleM); fl.position.set(s * 2.2, 0, 9.2); fl.rotation.y = s * .35; b.add(fl); } b.userData = { ox: (i - 1) * 16, oz: i * 9, ph: i * 2.1 + w.x * .001 }; g.add(b); list.push(b); } scene.add(g); return { g, list, spoutAt: 0 }; }
  // bottles bobbing with a message inside, and a twinkle so they can be spotted
  const BOT = new Map(), botGeo = (() => { const g = new THREE.CylinderGeometry(.35, .35, 1.3, 10); return g; })(), botM = new THREE.MeshStandardMaterial({ color: 0x5fbf7a, transparent: true, opacity: .75, roughness: .1, metalness: .2 });
  function buildBottle(b) { const g = new THREE.Group(), m = new THREE.Mesh(botGeo, botM); m.rotation.z = 1.3; g.add(m); const neck = cyl(.14, .2, .6, botM, 8); neck.rotation.z = 1.3; neck.position.set(-.9, .2, 0); g.add(neck); const sp = glowSprite('#bff7ff', 9, false); sp.position.y = 1; g.add(sp); g.userData = { sp }; scene.add(g); return g; }
  // waterspouts in the heart of a storm
  const spoutM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color(.55, .6, .65) } }, vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: NOISE_GLSL + 'uniform float uT;uniform vec3 uC;varying vec2 vU;void main(){float n=fbm(vec2(vU.x*6.+vU.y*3.-uT*1.8,vU.y*4.-uT*.6));float a=smoothstep(.25,.75,n)*(.25+.55*vU.y)*smoothstep(0.,.08,vU.y)*smoothstep(1.,.85,vU.y);gl_FragColor=vec4(uC*(.7+.5*n),a*.75);}' });
  const SPOUTS = []; function buildSpout() { const g = new THREE.CylinderGeometry(55, 5, 260, 24, 8, true); g.translate(0, 130, 0); const m = new THREE.Mesh(g, spoutM); m.layers.set(1); scene.add(m); return m; }

  /* ================================================================= THE OPEN SEA: ships of real players */
  const CLS = { sloop: { n: 'Sloop', spd: 19, acc: 5, turn: 1.25 }, frigate: { n: 'Frigate', spd: 15, acc: 3.6, turn: .92 }, galleon: { n: 'Galleon', spd: 11, acc: 2.6, turn: .64 } };
  const OT = new Map(); // short id -> another captain's ship
  let SAILORS = I.sailors || 1, you = I.you, myUid = I.uid, PH = I.phrases || [], LOG = I.log || { d: [], b: 0 }, found = new Set(LOG.d || []), FLOT = new Set(I.flot || []), FAR = [], RUM = [], battlesOn = !!I.battles;
  function shipFor(u, name, col, cls, cos, isMe) { const n = ctx.nation(u) || { name, color: col }, colr = '#' + new THREE.Color(col || n.color || '#888').getHexString(), P = PAINT[cos && cos.paint] || null, D = SHIPS[cls] || SHIPS.frigate, fc = flagCanvas(u, n); cos = cos || { paint: 'nation', sail: 'flag', fig: 'none', trail: 'none' };
    const hullT = P ? hullFor(cos.paint, P[0], P[1], P[2]) : hullFor('n' + colr, '#6b4528', colr, '#d6ab52'), [mainT, sailT] = sailsFor(cos, colr, fc), flagT = tex(fc.c);
    const m = makeShip({ L: D.L, hullTex: hullT, mainTex: mainT, sailTex: sailT, flagTex: flagT, masts: D.masts, guns: D.guns }); scene.add(m);
    if (!fc.ready) fc.subs.push(() => { try { flagT.needsUpdate = true; if (cos.sail === 'flag') { const nt = clothTex(fc.c); m.userData.sails.forEach(x => { if (x.material.map === mainT) { x.material.map = nt; x.material.needsUpdate = true; } }); } } catch (e) {} });
    if (cos.fig && cos.fig !== 'none') { const f = figurehead(cos.fig, D.L); f.position.copy(m.userData.bow).add(new THREE.Vector3(0, -.4, .9)); m.add(f); }
    const lab = isMe ? null : new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(name, '#ffffff'), depthWrite: false, transparent: true })); if (lab) { lab.scale.set(22, 4.8, 1); lab.renderOrder = 5; lab.layers.set(1); scene.add(lab); }
    // a big flag above the ship, so you can tell whose ship it is from far away
    const flagBig = isMe ? null : new THREE.Sprite(new THREE.SpriteMaterial({ map: flagT, depthWrite: false, transparent: true })); if (flagBig) { flagBig.scale.set(9, 6, 1); flagBig.layers.set(1); scene.add(flagBig); }
    const ring = isMe ? new THREE.Mesh(new THREE.RingGeometry(D.L * .62, D.L * .68, 64), new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: .4, blending: THREE.AdditiveBlending, depthWrite: false })) : null; if (ring) { ring.rotation.x = -Math.PI / 2; ring.layers.set(1); scene.add(ring); }
    return { u, name, col: colr, cls, cos, m, lab, flagBig, ring, L: D.L, flagT, fc, buf: [], x: 0, z: 0, yaw: 0, v: 0, st: 0, say: null, sayT: 0 }; }
  function dropShip(S) { for (const o of [S.m, S.lab, S.flagBig, S.ring, S.say]) if (o) { scene.remove(o); o.traverse(x => { if (x.geometry && x.geometry !== tentG) x.geometry.dispose(); }); } }
  // my ship
  const ME = shipFor(myUid, I.name, (ctx.nation(myUid) || {}).color, I.cls, I.cos, true); ME.x = I.x; ME.z = I.z; ME.yaw = I.yaw; const MYC = CLS[I.cls] || CLS.frigate;
  let thr = 0, rud = 0; const SAILS = [-.3, 0, .34, .67, 1]; let sailI = 1; const setSail = i => { sailI = clamp(i, 0, 4); thr = SAILS[sailI]; };
  let anchored = false, groundT = 0, edgeT = 0, krakT = 0, spinV = 0, lastSend = 0, sentSig = '';
  // how fast the wind lets you sail at this angle: fastest with the wind on the beam or quarter, slow running dead downwind, almost stopped heading into it
  function windFactor(yaw) { if (!wxInfo) return 1; const a = wxInfo.wind.a, fx = -Math.sin(yaw), fz = -Math.cos(yaw), d = clamp(fx * Math.cos(a) + fz * Math.sin(a), -1, 1), th = Math.acos(d); // 0 = wind from behind
    const f = th < 1.05 ? .86 + (th / 1.05) * .2 : th < 2.09 ? 1.08 : th < 2.6 ? 1.06 - (th - 2.09) / .51 * .78 : .24; return f * (.72 + wxInfo.wind.s * .36); }
  function pointOfSail(yaw) { if (!wxInfo) return ['', '']; const a = wxInfo.wind.a, fx = -Math.sin(yaw), fz = -Math.cos(yaw), th = Math.acos(clamp(fx * Math.cos(a) + fz * Math.sin(a), -1, 1)); return th < .5 ? ['Running with the wind', 'ok'] : th < 1.05 ? ['Broad reach', 'good'] : th < 2.09 ? ['Beam reach: fastest', 'best'] : th < 2.6 ? ['Close-hauled', 'ok'] : ['Into the wind: turn away!', 'bad']; }
  const shipY = (x, z, t) => { let h = waveH(x, z, t); const p = poolNear; if (p) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r) { const k = 1 - d / p.r; h -= k * k * k * 16; } } return h; };
  let poolNear = null, glowNear = null;
  function stepMe(dt) { const S = ME, c = MYC; if (anchored) { S.v *= Math.pow(.2, dt); } else {
      const wf = windFactor(S.yaw), want = (thr >= 0 ? c.spd * thr * wf : c.spd * thr * .6) * hullF(); const a = want > S.v ? c.acc * (.6 + .4 * thr) : c.acc * 1.4; S.v += clamp(want - S.v, -a * dt, a * dt);
      const steer = c.turn * rud * (.35 + .65 * Math.min(1, Math.abs(S.v) / (c.spd * .45))); S.yaw += steer * dt * (S.v < 0 ? -1 : 1) * .62; }
    S.yaw += spinV * dt; spinV *= Math.pow(.3, dt);
    let nx = S.x - Math.sin(S.yaw) * S.v * dt, nz = S.z - Math.cos(S.yaw) * S.v * dt;
    // whirlpools pull you round and in
    if (poolNear) { const p = poolNear, dx = nx - p.x, dz = nz - p.z, d = Math.hypot(dx, dz); if (d < p.r * 1.25) { const k = 1 - d / (p.r * 1.25), tg = p.cw * (6 + k * 22) * dt; nx += -dz / (d || 1) * tg - dx / (d || 1) * k * 7 * dt; nz += dx / (d || 1) * tg - dz / (d || 1) * k * 7 * dt; spinV += p.cw * k * dt * 1.6; if (d < 30 && T - (S.poolT || 0) > 6) { S.poolT = T; big('🌀 The whirlpool spat you out!', 'gold', 2400); nx = p.x + dx / (d || 1) * (p.r * 1.3); nz = p.z + dz / (d || 1) * (p.r * 1.3); S.v = 4; splash(new THREE.Vector3(nx, 1, nz), 1.4); } } }
    // islands and harbours: run aground
    const land = SEAW.landAt(nx, nz, S.L * .35); if (land) { const ax = nx - land.x, az = nz - land.z, d = Math.hypot(ax, az) || 1; nx = land.x + ax / d * (land.r * .95 + S.L * .4); nz = land.z + az / d * (land.r * .95 + S.L * .4); if (Math.abs(S.v) > 2.5 && T - groundT > 2) { groundT = T; msg('⚠️ Ran aground! Turn away from the shore.', 'bad', 2200); snd('wood', .7); shake(.5); } S.v *= -.25; }
    // the big ships on the lanes: bounce off them (and they sound their horns)
    for (const N of NPCS) { if (!N.m || !N.m.visible) continue; const L = N.m.userData.L, B = N.m.userData.B || L * .2, dx = nx - N.x, dz = nz - N.z, fx = -Math.sin(N.yaw), fz = -Math.cos(N.yaw), along = dx * fx + dz * fz, side = dx * fz - dz * fx;
      if (Math.abs(along) < L / 2 + S.L * .3 && Math.abs(side) < B / 2 + S.L * .2) { const push = (B / 2 + S.L * .2 - Math.abs(side)) * Math.sign(side || 1); nx += fz * push; nz += -fx * push; if (T - (N.bumpT || 0) > 3) { N.bumpT = T; msg(`💥 Bumped into a ${N.n.k}!`, 'bad', 1800); snd('wood', .8); shake(.6); snd('horn', .9); } S.v *= .4; } }
    const E = SEAW.H - 60; if (Math.abs(nx) > E || Math.abs(nz) > E) { nx = clamp(nx, -E, E); nz = clamp(nz, -E, E); if (T - edgeT > 4) { edgeT = T; msg('🌫 The edge of the known sea. Turn back!', 'bad', 2400); } S.v *= .5; }
    S.x = nx; S.z = nz; }
  // other captains: smooth between the server's updates
  function lerpAng(a, b, k) { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; }
  function sample(S, rt) { const B = S.buf; if (!B.length) return; let a = B[0], b = B[B.length - 1]; if (rt >= b.t) { const ex = Math.min(.4, (rt - b.t) / 1000); S.x = b.x - Math.sin(b.yaw) * b.v * ex; S.z = b.z - Math.cos(b.yaw) * b.v * ex; S.yaw = b.yaw; S.v = b.v; S.st = b.st; return; }
    for (let i = B.length - 1; i > 0; i--) if (B[i - 1].t <= rt) { a = B[i - 1]; b = B[i]; break; } const k = clamp((rt - a.t) / Math.max(1, b.t - a.t), 0, 1); S.x = a.x + (b.x - a.x) * k; S.z = a.z + (b.z - a.z) * k; S.yaw = lerpAng(a.yaw, b.yaw, k); S.v = a.v + (b.v - a.v) * k; S.st = b.st; }
  function placeShip(S, h, dt, isMe) { const L = S.L, pitchW = (waveH(S.x - Math.sin(S.yaw) * L * .45, S.z - Math.cos(S.yaw) * L * .45, T) - waveH(S.x + Math.sin(S.yaw) * L * .45, S.z + Math.cos(S.yaw) * L * .45, T)) / L, rollW = (waveH(S.x + Math.cos(S.yaw) * L * .15, S.z - Math.sin(S.yaw) * L * .15, T) - waveH(S.x - Math.cos(S.yaw) * L * .15, S.z + Math.sin(S.yaw) * L * .15, T)) / (L * .3);
    const turn = isMe ? -rud * Math.min(1, Math.abs(S.v) / 8) * .12 : 0; S.m.position.set(S.x, h - .25, S.z); S.m.rotation.set(pitchW * .9, S.yaw, rollW * .5 + turn, 'YXZ'); waveFlag(S.m.userData.flag, T + S.m.userData.ph, .6 + (wxInfo ? wxInfo.wind.s * .4 : 0));
    // sails fill with the wind (furled when anchored)
    const furl = (S.st & 1) || (isMe && (anchored || sailI <= 1)); for (const sl of S.m.userData.sails) { const k = furl ? .25 : 1; sl.scale.y += (k - sl.scale.y) * Math.min(1, dt * 2); }
    const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw), sp = Math.abs(S.v), Q2 = PQ() * (isMe ? 1 : .7);
    if (sp > .5 && Math.random() < dt * (3 + sp * 3) * Q2) SM.add(S.x - fx * L * .5 + rnd(-1, 1), h + .3, S.z - fz * L * .5 + rnd(-1, 1), -fx * rnd(1, 3), rnd(.3, 1.5), -fz * rnd(1, 3), rnd(.8, 1.4), 1, 3 + sp * .2, 1, 1, 1, .45, 4, .3, 3);
    if (sp > 2 && Math.random() < dt * sp * .9 * Q2) { const sx = Math.cos(S.yaw), sz = -Math.sin(S.yaw); for (const sd of [1, -1]) SM.add(S.x + fx * L * .45 + sx * sd * 1.2, h + .5, S.z + fz * L * .45 + sz * sd * 1.2, sx * sd * rnd(2, 4), rnd(1, 3), sz * sd * rnd(2, 4), .9, 1, 2.6, 1, 1, 1, .6, 9, .3, 3); }
    const tr = S.cos && S.cos.trail; if (sp > 1 && tr && tr !== 'none' && Math.random() < dt * 22 * Q2) { const bx = S.x - fx * L * .52, bz = S.z - fz * L * .52; if (tr === 'foam') SM.add(bx + rnd(-1.5, 1.5), h + .3, bz + rnd(-1.5, 1.5), 0, .3, 0, 2.2, 1.5, 4, 1, 1, 1, .7, 0, .2, 3); else { const c = tr === 'gold' ? [1, .8, .35] : tr === 'fire' ? [1, .45, .15] : (() => { const k = new THREE.Color().setHSL((T * .3 + Math.random() * .2) % 1, 1, .6); return [k.r, k.g, k.b]; })(); FX.add(bx + rnd(-1.2, 1.2), h + rnd(.5, 2), bz + rnd(-1.2, 1.2), rnd(-.5, .5), rnd(.5, 2), rnd(-.5, .5), rnd(.6, 1.2), tr === 'fire' ? 1.6 : 1, .2, c[0], c[1], c[2], 1, tr === 'fire' ? -1 : 0, .2, tr === 'gold' ? 2 : 1); } } }

  /* ================================================================= controls */
  const keys = {};
  const kd = e => { if (e.target && /input|textarea|select/i.test(e.target.tagName)) return; const k = e.key.toLowerCase(); if (laptop) return; const first = !keys[k]; keys[k] = true; if (!first) return; if (k === 'enter') { e.preventDefault(); chatOpen(true); return; }
    if (k === 'w' || k === 'arrowup') { setSail(sailI + 1); if (anchored) setAnchor(false); e.preventDefault(); } if (k === 's' || k === 'arrowdown') { setSail(sailI - 1); e.preventDefault(); }
    if (k === 'm') panel('chart'); if (k === 'l') panel('log'); if (k === 'escape') panel(null); if (k === 'c') camMode = camMode ? 0 : 1; if (k === 'z') spy = true; if (k === 'x') setAnchor(!anchored); if (k === 'h' && target) openHail(); if (k === 'tab') { e.preventDefault(); cycleTarget(); } if (k === 'f') startFishing(); if (k === 'b') fireAtPirate(); if (k === 'n') horn(); if (k === 'p') photo(!root.classList.contains('owphoto')); };
  const ku = e => { const k = e.key.toLowerCase(); keys[k] = false; if (k === 'z') spy = false; };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  let lookEnd = 0, stick = null, look = null, orbit = 0, pitch = 0, zoom = 1, camMode = 0, spy = false; const stk = () => root.querySelector('#svstick');
  root.addEventListener('pointerdown', e => { audio(); if (e.target.closest('[data-ow],[data-sv],.owpan,.owcard,.owmod')) return; if (e.target !== cv) return;
    if (coarse && e.clientX < innerWidth * .5) { stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, thr0: thr }; const s = stk(); s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.classList.add('on'); if (anchored) setAnchor(false); }
    else { look = { id: e.pointerId, x: e.clientX, y: e.clientY, o: orbit, p: pitch, t: performance.now() }; cv.setPointerCapture(e.pointerId); } });
  root.addEventListener('pointermove', e => { if (stick && e.pointerId === stick.id) { let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0; const l = Math.hypot(dx, dy), m = 60; if (l > m) { dx *= m / l; dy *= m / l; } stick.dx = dx / m; stick.dy = dy / m; stk().firstChild.style.transform = `translate(${dx}px,${dy}px)`; }
    if (look && e.pointerId === look.id) { orbit = look.o - (e.clientX - look.x) * .006; pitch = clamp(look.p + (e.clientY - look.y) * .004, -.5, .9); } });
  const endP = e => { if (stick && e.pointerId === stick.id) { stick = null; stk().classList.remove('on'); stk().firstChild.style.transform = ''; rud = 0; }
    if (look && e.pointerId === look.id) { const tap = performance.now() - look.t < 260 && Math.abs(orbit - look.o) < .03; look = null; lookEnd = performance.now(); if (tap) pickAt(e.clientX, e.clientY); } };
  root.addEventListener('pointerup', endP); root.addEventListener('pointercancel', endP);
  root.addEventListener('wheel', e => { if (e.target.closest('.owpan')) return; zoom = clamp(zoom * (e.deltaY > 0 ? 1.1 : .9), .5, 3.2); }, { passive: true });
  // tap or click a ship (or its name) to pick it
  const ray = new THREE.Raycaster(); function pickAt(x, y) { ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), cam); let best = null, bd = 1e9; for (const [k, S] of OT) { const p = new THREE.Vector3(S.x, 6, S.z), d = ray.ray.distanceToPoint(p), dist = cam.position.distanceTo(p); const tol = 12 + dist * .02; if (d < tol && dist < bd) { bd = dist; best = k; } } if (best != null) { target = best; pinned = true; HUSH.delete(best); snd('blip', .5); renderCard(true); } }
  function setAnchor(on) { anchored = on; if (on) { setSail(1); msg('⚓ Anchor dropped. Press W or set sail to move again.', '', 2200); } }

  /* ================================================================= server messages */
  /* HUSH: ships whose card the captain closed. They are not picked again on their own until they sail more than 1.5 km away or the captain taps them (Dec 15: a flotilla mate always sails close, so a closed card kept coming straight back) */
  const HUSH = new Set(); let target = null, pinned = false, race = null, chase = null, invite = [], hailOpen = false;
  function ot(k) { return OT.get(k); }
  const nameK = k => k === you ? 'You' : (OT.get(k) || {}).name || (WHO.get(k) || {})[3] || 'A ship', WHO = new Map();
  function onMsg(a) { const op = a[0];
    if (op === 'n') { const t = a[1], f = a[2], o = t - Date.now(); off = Math.abs(o - off) > 600 ? o : off * .92 + o * .08; const seen = new Set();
      for (let i = 0; i < f.length; i += 6) { const k = f[i], S = OT.get(k); seen.add(k); if (!S) continue; S.buf.push({ t, x: f[i + 1] / 10, z: f[i + 2] / 10, yaw: f[i + 3] / 100, v: f[i + 4] / 10, st: f[i + 5] }); if (S.buf.length > 30) S.buf.shift(); S.near = true; S.seenAt = t; }
      return; }
    if (op === 'who') { WHO.set(a[1], a); const [, k, u, name, col, cls, cos, rank, bloc, flot] = a; let S = OT.get(k); if (S && (S.cls !== cls || JSON.stringify(S.cos) !== JSON.stringify(cos))) { dropShip(S); OT.delete(k); S = null; }
      if (!S) { S = shipFor(u, name, col, cls, cos, false); S.k = k; OT.set(k, S); } S.rank = rank; S.bloc = bloc; S.flot = flot; S.lab.material.map.dispose(); S.lab.material.map = labelTex(name, FLOT.has(k) ? '#7cf0a0' : '#ffffff'); return; }
    if (op === 'gone') { const S = OT.get(a[1]); if (S) { dropShip(S); OT.delete(a[1]); if (target === a[1]) { target = null; renderCard(); } } return; }
    if (op === 'far') { if (a[2] != null) SAILORS = a[2]; FAR = []; for (let i = 0; i < a[1].length; i += 3) FAR.push({ k: a[1][i], x: a[1][i + 1] * 10, z: a[1][i + 2] * 10 }); const tn = sNow(); for (const [k, S] of OT) if (tn - (S.seenAt || 0) > 4000 && !FAR.some(f => f.k === k)) { S.buf = []; } return; }
    if (op === 'rum') { RUM = a[1]; return; }
    if (op === 'fix') { if (typeof FREE !== 'undefined' && FREE) return; ME.x = a[1]; ME.z = a[2]; return; }
    if (op === 'note') { msg(a[1], a[2] || '', 3200); return; }
    if (op === 'flot') { FLOT = new Set(a[1].filter(k => k !== you)); for (const [k, S] of OT) { S.lab.material.map.dispose(); S.lab.material.map = labelTex(S.name, FLOT.has(k) ? '#7cf0a0' : '#ffffff'); } renderCard(); return; }
    if (op === 'disc') { const [, id, n, b] = a; if (id[0] === 'b') { LOG.b = b; const f = SEAW.FORTUNES[Math.abs(hashS(id)) % SEAW.FORTUNES.length]; modal(`<div class="owbottle"><b>🍾 A message in a bottle</b><p>“${ctx.esc(f)}”</p><small>Bottles found: ${b}</small><button type="button" data-ow="mclose">Into the logbook</button></div>`); snd('blip', .8); }
      else { found.add(id); const d = SEAW.DISC[id]; big(`${d.e} Discovered: <span>${ctx.esc(d.n)}</span><small>${found.size} of ${Object.keys(SEAW.DISC).length} wonders found</small>`, 'gold', 3600); snd('horn', .4); if (ctx.onDiscover) ctx.onDiscover(id); } return; }
    if (op === 'race') { race = a[1]; buildRaceBuoy(); renderCard(); big(`🏁 Race against <span>${ctx.esc(nameK(race.other))}</span>!<small>First to the buoy wins. Starting…</small>`, 'gold', 2600); return; }
    if (op === 'log') { LOG = Object.assign(LOG, a[1]); return; }
    if (op === 'ch') { chatGot(a); return; } if (op === 'chh') { for (const m of a[1] || []) chatGot(m, true); return; }
    if (op === 'fish') { gotFish(a); return; } if (op === 'chest') { gotChest(a); return; } if (op === 'pk') { LOG.pk = a[2]; return; }
    if (op === 'pong') return;
    if (op === 'ev') onEv(a); }
  const hashS = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
  function onEv(a) { const k = a[1];
    if (k === 'horn') { const d = a[3] || 1000, S = OT.get(a[2]), f = FAR.find(f => f.k === a[2]), p = S && S.buf.length ? S : f; snd('horn', clamp(900 / d, .15, .8)); feed(`📯 <b>${ctx.esc(nameK(a[2]))}</b> sounded their horn${p ? ` ${fmtD(d)} to the ${bearingTxt(p.x - ME.x, p.z - ME.z)}` : ''}`); if (S) say(S, '📯'); return; }
    if (k === 'hail') { const [, , from, i, to] = a; const S = from === you ? ME : OT.get(from); const txt = PH[i] || ''; if (S) say(S, txt); feed(`<b>${ctx.esc(nameK(from))}</b>${to && to !== from ? ` → ${ctx.esc(nameK(to))}` : ''}: ${ctx.esc(txt)}`); if (from !== you) { snd('blip', .5); if (laptop) lapAlert(`📣 ${nameK(from)}: ${txt}`); } return; }
    if (k === 'salute') { const S = a[2] === you ? ME : OT.get(a[2]); if (S) fireworks(S); if (a[2] !== you) feed(`🎆 <b>${ctx.esc(nameK(a[2]))}</b> fired a salute`); return; }
    if (k === 'finv' || k === 'rinv') { invite.push({ kind: k, from: a[2], id: a[3], exp: performance.now() + 30000 }); renderMods(); snd('blip', .8); if (laptop) lapAlert(`${k === 'finv' ? '🤝' : '🏁'} ${nameK(a[2])} ${k === 'finv' ? 'wants to sail together' : 'challenged you to a race'}. Go back to the helm to answer.`); return; }
    if (k === 'atk') { chase = { id: a[3], who: a[2], role: 'target', st: 'ask', ends: performance.now() + a[4] * 1000 }; renderMods(); big(`⚔️ <span>${ctx.esc(nameK(a[2]))}</span> is attacking!`, 'bad', 2600); snd('horn', 1); shake(.4); return; }
    if (k === 'atking') { chase = { id: a[3], who: a[2], role: 'hunter', st: 'ask', ends: performance.now() + a[4] * 1000 }; renderMods(); msg(`⚔️ You hoisted the battle flag. ${nameK(a[2])} has 20 seconds to answer.`, 'gold', 3000); return; }
    if (k === 'parley') { if (chase) { chase.st = 'parley'; chase.ends = performance.now() + 15000; } renderMods(); snd('blip', .8); return; }
    if (k === 'chase') { const [, , id, who, secs, role, why] = a; chase = { id, who, role: role === 'hunt' ? 'hunter' : 'target', st: 'chase', ends: performance.now() + secs * 1000 }; renderMods();
      big(role === 'hunt' ? `🏴 The chase is on!<small>Stay within 1 km of ${ctx.esc(nameK(who))} for ${secs}s to force the battle.</small>` : `💨 Run for it!<small>${why === 'refused' ? 'They refused your truce. ' : why === 'noanswer' ? 'No answer, so you are running. ' : ''}Get more than 1 km away within ${secs}s to escape.</small>`, role === 'hunt' ? 'gold' : 'bad', 3200); return; }
    if (k === 'chasex') { chase = null; renderMods(); msg(a[3] === 'left' ? 'The other ship left the sea.' : 'The attack was called off.', '', 2600); return; }
    if (k === 'escaped') { const mine = chase && chase.role === 'target'; chase = null; renderMods(); big(mine ? '💨 You escaped!' : `They got away…`, mine ? 'gold' : 'bad', 2600); return; }
    if (k === 'truce') { chase = null; renderMods(); big(`🏳️ Truce with <span>${ctx.esc(nameK(a[3]))}</span><small>No attacks between you for 10 minutes.</small>`, 'gold', 3000); return; }
    if (k === 'battle') { chase = null; renderMods(); big(`⚔️ BATTLE STATIONS!<small>Against ${ctx.esc(nameK(a[3]))}. Opening the battle…</small>`, 'bad', 3000); snd('horn', 1); setTimeout(() => { if (ctx.onBattle) ctx.onBattle(); close(true); }, 2200); return; }
    if (k === 'racex') { const [, , id, w, why] = a; if (race && race.id === id) { const won = w === you; big(why === 'won' ? (won ? '🏆 You won the race!' : `${ctx.esc(nameK(w))} won the race`) : why === 'time' ? 'The race timed out' : 'The race was called off', won ? 'gold' : 'bad', 3000); if (won) confetti(); race = null; dropRaceBuoy(); renderCard(); } return; } }

  /* ================================================================= Dec 15: more life on the open sea
     pirates, sea serpents, the sunken city, treasure chests, fishing, the ship's horn, photo mode,
     dolphins, flying fish, gulls, sharks, rainbows, the northern lights and shooting stars.
     All of it is worked out on the player's own screen from the shared world, so it costs the server nothing
     (only fishing, treasure and sinking a pirate are checked by the server, because they go in the logbook). */
  const OPT = k => { try { return localStorage.getItem(k) !== '0'; } catch (e) { return true; } };
  let pirOn = OPT('owpir'), lifeOn = OPT('owlife');
  // ---------- your hull: pirate hits slow you down until a harbour patches you up
  ME.hp = 100; try { const h = +localStorage.getItem('owhp'); if (h >= 0 && h <= 100 && localStorage.getItem('owhp') != null) ME.hp = h; } catch (e) {}
  function hullF() { return ME.hp >= 60 ? 1 : ME.hp <= 0 ? .35 : .5 + .5 * ME.hp / 60; }
  let hpSaveT = 0, repairT = 0; const saveHp = () => { try { localStorage.setItem('owhp', String(Math.round(ME.hp))); } catch (e) {} };
  function hurt(n) { const was = ME.hp; ME.hp = Math.max(0, ME.hp - n); saveHp(); shake(.5); if (was > 0 && ME.hp <= 0) { big('⛵ Dismasted!<small>Your rigging is in pieces. Limp to a harbour for repairs.</small>', 'bad', 3600); for (const P of PS) if (P.mode === 'chase') { P.mode = 'home'; } }
    else if (was >= 60 && ME.hp < 60) msg('🔨 Your hull is damaged and the ship is slower. Any harbour can repair it.', 'bad', 3200); }

  // ---------- cannonballs (yours and the pirates')
  const ballG = new THREE.SphereGeometry(.45, 10, 8), ballM = M_({ color: 0x1b1b1b, roughness: .5, metalness: .4 }), BALLS = [];
  function lob(from, to, spread, who, i) { const tf = Math.max(.8, Math.hypot(to.x - from.x, to.z - from.z) / 95), m = new THREE.Mesh(ballG, ballM); m.position.copy(from); scene.add(m);
    const tx = to.x + rnd(-spread, spread), tz = to.z + rnd(-spread, spread); BALLS.push({ m, v: new THREE.Vector3((tx - from.x) / tf, (9.8 * tf) / 2 - from.y / tf, (tz - from.z) / tf), who, i, life: tf + 1 }); }
  function stepBalls(dt) { for (let n = BALLS.length - 1; n >= 0; n--) { const b = BALLS[n]; b.life -= dt; b.v.y -= 9.8 * dt; b.m.position.addScaledVector(b.v, dt); if (Math.random() < dt * 30 * PQ()) SM.add(b.m.position.x, b.m.position.y, b.m.position.z, 0, .3, 0, .6, .6, 1.6, .5, .5, .52, .35, 0, .5, 0);
      if (b.m.position.y > 0 && b.life > 0) continue; const p = b.m.position; scene.remove(b.m); BALLS.splice(n, 1);
      if (b.who === 'pir') { if (Math.hypot(p.x - ME.x, p.z - ME.z) < ME.L * .55 + 2) { boom(new THREE.Vector3(p.x, 2, p.z), .9, true, true); debris(new THREE.Vector3(p.x, 2, p.z), 5); hurt(rnd(7, 13)); } else splash(p.clone(), .7, Math.hypot(p.x - ME.x, p.z - ME.z) < 600); }
      else { const P = PS[b.i]; if (P && P.m && P.hp > 0 && Math.hypot(p.x - P.x, p.z - P.z) < 9) { boom(new THREE.Vector3(p.x, 2, p.z), 1, true, true); debris(new THREE.Vector3(p.x, 2, p.z), 6); P.hp--; if (P.hp <= 0) sinkPirate(P); else msg(`💥 Hit! The pirates have ${P.hp} hit${P.hp === 1 ? '' : 's'} left in them.`, 'gold', 1600); } else splash(p.clone(), .7); } } }

  // ---------- pirates: black-sailed raiders that patrol between the islands and come after ships that stray close
  const pirFlag = (() => { const c = mkCanvas(96, 64), g = c.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, 96, 64); drawSkull(g, 48, 30, 30, '#eee'); return tex(c); })();
  const PS = SEAW.pirates(sNow()).map(p => ({ i: p.i, mode: 'patrol', x: p.x, z: p.z, yaw: p.yaw, hp: 6, back: 0, fireAt: 0, m: null, sinkT: 0, warned: 0 }));
  try { const s = JSON.parse(localStorage.getItem('owpsunk') || '{}'); for (const P of PS) if (s[P.i] > Date.now()) { P.mode = 'gone'; P.back = s[P.i]; } } catch (e) {}
  function pirModel() { const sh = makeShip({ L: 14, hullTex: hullFor('pirate', '#2b1f18', '#151515', '#9a7a3a'), mainTex: clothTex(null, { torn: true, base: '#2e2b28' }), sailTex: clothTex(null, { torn: true, base: '#3b3733' }), flagTex: pirFlag, masts: 2, guns: 4 });
    const g = new THREE.Group(); g.add(sh); const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex('🏴‍☠️ Pirates', '#ff8a7a'), depthWrite: false, transparent: true })); lab.scale.set(24, 5.2, 1); lab.position.y = 26; g.add(lab); g.userData = { sh, lab }; scene.add(g); return g; }
  const nearPort = (x, z, pad) => SEAW.ports.some(p => Math.hypot(p.x - x, p.z - z) < p.r + pad);
  function sinkPirate(P) { P.mode = 'sink'; P.sinkT = 0; big('🏴‍☠️ Pirate ship sunk!<small>Their crew swims for the nearest island.</small>', 'gold', 3200); snd('boom', 1); wsend(['pk', P.i]); P.back = Date.now() + 9 * 60e3;
    try { const s = JSON.parse(localStorage.getItem('owpsunk') || '{}'); s[P.i] = P.back; localStorage.setItem('owpsunk', JSON.stringify(s)); } catch (e) {} }
  let fireT = 0; const nearPir = () => { let b = null, bd = 480; for (const P of PS) { if (P.hp <= 0 || !P.m || !P.m.visible || P.mode === 'gone' || P.mode === 'sink') continue; const d = Math.hypot(P.x - ME.x, P.z - ME.z); if (d < bd) { bd = d; b = P; } } return b; };
  function fireAtPirate() { const P = nearPir(); if (!P) return msg('No pirates in range (450 m).', '', 1600); if (performance.now() < fireT) return msg('Reloading…', '', 900); fireT = performance.now() + 3200;
    const dx = P.x - ME.x, dz = P.z - ME.z, d = Math.hypot(dx, dz), acc = clamp(d / 18, 3, 22); for (let k = 0; k < 3; k++) setTimeout(() => { if (!alive) return; const from = new THREE.Vector3(ME.x + dx / d * 6, 3, ME.z + dz / d * 6); muzzle(from, new THREE.Vector3(dx / d, 0, dz / d), 1); snd('cannon', .8); lob(from, { x: P.x - Math.sin(P.yaw) * 6, z: P.z - Math.cos(P.yaw) * 6 }, acc, 'me', PS.indexOf(P)); }, k * 160); }
  function stepPirates(t, dt) { const L = SEAW.pirates(t), safe = nearPort(ME.x, ME.z, 900), busy = !!chase || !!race || laptop;
    for (const P of PS) { const pp = L[P.i];
      if (P.mode === 'gone') { if (Date.now() > P.back) { P.mode = 'patrol'; P.hp = 6; } else { if (P.m) P.m.visible = false; continue; } }
      if (P.mode === 'patrol') { P.x = pp.x; P.z = pp.z; P.yaw = pp.yaw; }
      const d = Math.hypot(P.x - ME.x, P.z - ME.z);
      if (P.mode === 'patrol' && pirOn && !busy && !safe && ME.hp > 0 && d < 620) { P.mode = 'chase'; if (performance.now() - P.warned > 60e3) { P.warned = performance.now(); big('🏴‍☠️ PIRATES!<small>Run with the wind, or turn and fight with 💥 Fire.</small>', 'bad', 3200); snd('horn', .8); } }
      if (P.mode === 'chase' && (d > 1300 || safe || busy || !pirOn || ME.hp <= 0)) { P.mode = 'home'; if (d > 1300) msg('💨 You outran the pirates.', 'gold', 2400); else if (safe) msg('⚓ The pirates will not follow you into a harbour.', 'gold', 2400); }
      if (P.mode === 'chase' || P.mode === 'home') { const tx = P.mode === 'chase' ? ME.x + Math.cos(ME.yaw) * (d < 260 ? 120 : 0) : pp.x, tz = P.mode === 'chase' ? ME.z - Math.sin(ME.yaw) * (d < 260 ? 120 : 0) : pp.z;
        const want = Math.atan2(-(tx - P.x), -(tz - P.z)); let dy = ((want - P.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; P.yaw += clamp(dy, -.55 * dt, .55 * dt);
        const sp = P.mode === 'chase' ? Math.min(MYC.spd * .8, 9) : 8, nx = P.x - Math.sin(P.yaw) * sp * dt, nz = P.z - Math.cos(P.yaw) * sp * dt; if (!SEAW.landAt(nx, nz, 25)) { P.x = nx; P.z = nz; } else P.yaw += dt * .8;
        if (P.mode === 'home' && Math.hypot(pp.x - P.x, pp.z - P.z) < 40) P.mode = 'patrol';
        if (P.mode === 'chase' && d < 330 && performance.now() > P.fireAt && P.m) { P.fireAt = performance.now() + rnd(3800, 6000); const dx = ME.x - P.x, dz = ME.z - P.z; for (let k = 0; k < 2; k++) setTimeout(() => { if (!alive) return; const from = new THREE.Vector3(P.x + dx / d * 6, 3, P.z + dz / d * 6); muzzle(from, new THREE.Vector3(dx / d, 0, dz / d), 1); snd('cannon', clamp(200 / d, .3, .9)); lob(from, { x: ME.x - Math.sin(ME.yaw) * ME.v * 1.2, z: ME.z - Math.cos(ME.yaw) * ME.v * 1.2 }, clamp(d / 14, 4, 20), 'pir', P.i); }, k * 220); } }
      const vis = d < 3200; if (vis && !P.m) P.m = pirModel(); if (!P.m) continue; P.m.visible = vis; if (!vis) continue;
      let y = waveH(P.x, P.z, T) - .3, rx = 0, rz = Math.sin(T * .7 + P.i) * .04;
      if (P.mode === 'sink') { P.sinkT += dt; y -= P.sinkT * P.sinkT * .45; rz = P.sinkT * .12; rx = P.sinkT * .05; if (Math.random() < dt * 20 * PQ()) SM.add(P.x + rnd(-5, 5), 2, P.z + rnd(-5, 5), 0, rnd(2, 4), 0, rnd(3, 5), 4, 12, .2, .2, .22, .6, -.3, .15, 0); if (P.sinkT > 7) { P.mode = 'gone'; P.m.visible = false; } }
      P.m.position.set(P.x, y, P.z); P.m.rotation.set(rx, P.yaw, rz, 'YXZ'); P.m.userData.lab.visible = d < 1500 && P.mode !== 'sink'; waveFlag(P.m.userData.sh.userData.flag, T + P.i, .8); } }

  // ---------- sea serpents
  const serpG = new THREE.SphereGeometry(1, 14, 10), serpM = M_({ color: 0x2f5a46, roughness: .35, metalness: .15, emissive: 0x0a2a1a, emissiveIntensity: .4 }), SERP = new Map();
  function buildSerpent() { const im = new THREE.InstancedMesh(serpG, serpM, 46); im.frustumCulled = false; const head = new THREE.Group(), sk = new THREE.Mesh(serpG, serpM); sk.scale.set(3.2, 2.6, 5.4); head.add(sk);
    for (const s of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.7, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe24a })); e.position.set(s * 2.1, 1.2, -3.4); head.add(e); const fr = cyl(.1, .5, 4, serpM, 6); fr.position.set(s * 1.6, 2.4, 1.5); fr.rotation.x = -.8; head.add(fr); }
    const g = new THREE.Group(), inner = new THREE.Group(); inner.add(im, head); inner.scale.setScalar(2.4); g.add(inner); scene.add(g); return { g, im, head }; }
  const m4s = new THREE.Matrix4(), qs = new THREE.Quaternion(), ss = new THREE.Vector3(), vs = new THREE.Vector3(), es = new THREE.Euler();
  let serpScare = 0;
  function stepSerpents(t) { for (const z of SEAW.serpents(t)) { const d = Math.hypot(z.x - ME.x, z.z - ME.z); let S = SERP.get(z.id); if (z.up < .02 || d > 3000) { if (S) S.g.visible = false; continue; } if (!S) { S = buildSerpent(); SERP.set(z.id, S); } S.g.visible = true;
      S.g.position.set(z.x, 0, z.z); S.g.rotation.y = z.yaw; const up = z.up;
      for (let j = 0; j < 46; j++) { const f = j / 45, zz = 5 + j * 3.3, y = Math.sin(j * .3 - T * 1.6) * 7 * up - 5 + (1 - up) * -8, r = (2.9 - f * 2.3); vs.set(0, Math.cos(j * .3 - T * 1.6) * 7 * up * .3, 3.3).normalize(); es.set(-Math.atan2(vs.y, vs.z), 0, 0); qs.setFromEuler(es); ss.set(r, r, r * 2.3); m4s.compose(new THREE.Vector3(Math.sin(j * .15 - T) * 2, y, zz), qs, ss); S.im.setMatrixAt(j, m4s); }
      S.im.instanceMatrix.needsUpdate = true; S.head.position.set(0, -6 + up * 15 + Math.sin(T * 1.2) * 1.5, -2); S.head.rotation.x = Math.sin(T * .8) * .15 - .1;
      if (up > .4 && Math.random() < .04 * PQ()) SM.add(z.x + rnd(-10, 10), .5, z.z + rnd(-10, 10), rnd(-2, 2), rnd(2, 5), rnd(-2, 2), 1, 2, 5, 1, 1, 1, .5, 9, .3, 3);
      if (d < 260 && up > .5 && T - serpScare > 20) { serpScare = T; big('🐉 A SEA SERPENT!<small>It rises right beside your ship…</small>', 'bad', 3000); snd('thunder', .7); shake(.3); } } }

  // ---------- the sunken city
  let CITY = null;
  function buildCity() { const c = SEAW.sunken, g = new THREE.Group(), rn = SEAW.rng(4242), st = M_({ color: 0x9fb2a6, roughness: .92 }), moss = M_({ color: 0x5f7f62, roughness: 1 }), gold = M_({ color: 0xc9a04a, roughness: .35, metalness: .7 }); g.position.set(c.x, 0, c.z);
    for (let i = 0; i < 26; i++) { const a = rn() * 6.283, r = 40 + rn() * c.r, h = 6 + rn() * 30, col = cyl(2.2, 2.6, h, rn() < .4 ? moss : st, 10); col.position.set(Math.cos(a) * r, h / 2 - 9, Math.sin(a) * r); col.rotation.z = (rn() - .5) * .3; g.add(col); if (rn() < .5) { const cap = box(6, 1.4, 6, st); cap.position.set(col.position.x, h - 9, col.position.z); cap.rotation.z = col.rotation.z; g.add(cap); } }
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + .4, r = i ? 120 : 0, dm = new THREE.Mesh(new THREE.SphereGeometry(i ? 22 : 34, 24, 12, 0, 6.283, 0, Math.PI / 2), i ? st : gold); dm.position.set(Math.cos(a) * r, i ? -12 : -24, Math.sin(a) * r); g.add(dm); const sp = cyl(.6, 1.2, 18, gold, 8); sp.position.set(dm.position.x, dm.position.y + (i ? 30 : 42), dm.position.z); g.add(sp); }
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, arch = new THREE.Mesh(new THREE.TorusGeometry(10, 1.6, 8, 20, Math.PI), st); arch.position.set(Math.cos(a) * 170, -3, Math.sin(a) * 170); arch.rotation.y = -a + Math.PI / 2; g.add(arch); }
    const glows = []; for (let i = 0; i < 7; i++) { const gl = glowSprite('#4ff0ff', 34 + rn() * 26, false); const a = rn() * 6.283, r = rn() * c.r; gl.position.set(Math.cos(a) * r, .5, Math.sin(a) * r); g.add(gl); glows.push(gl); }
    g.userData.glows = glows; scene.add(g); return g; }

  // ---------- treasure chests that float near the wrecks (a new one every hour)
  const CH = new Map(), chestTaken = new Set(LOG.tl || []); let chestSlot = -1, CHL = [];
  const chWood = M_({ color: 0x6b4527, roughness: .8 }), chGold = M_({ color: 0xd8b04a, roughness: .3, metalness: .8 });
  function buildChest() { const g = new THREE.Group(), b = box(2.4, 1.3, 1.6, chWood); g.add(b); const lid = new THREE.Mesh(new THREE.CylinderGeometry(.8, .8, 2.4, 12, 1, false, 0, Math.PI), chWood); lid.rotation.z = Math.PI / 2; lid.position.y = .65; g.add(lid);
    for (const x of [-.8, .8]) { const band = box(.18, 1.36, 1.66, chGold); band.position.x = x; g.add(band); } const sp = glowSprite('#ffd36b', 12, false); sp.position.y = 2; g.add(sp); g.userData.sp = sp; g.scale.setScalar(1.7); scene.add(g); return g; }
  const LOOT = ['a bag of old silver coins', 'a brass spyglass', 'a pearl necklace', 'a jewelled dagger', "a drowned captain's journal", 'a torn treasure map', 'a golden pocket watch', 'a carved whale-bone compass', 'a crate of fine tea', 'a ruby the size of a walnut'];

  // ---------- fishing
  let fishing = null; const bob = (() => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.SphereGeometry(.35, 10, 8), M_({ color: 0xe8402a, roughness: .4 })); g.add(m); const sp = glowSprite('#ffffff', 4, false); sp.position.y = .5; g.add(sp); g.visible = false; scene.add(g); return g; })();
  function startFishing() { if (fishing) return msg('Your line is already in the water.', '', 1400); if (Math.abs(ME.v) > 1.6) return msg('🎣 Slow down or drop anchor (X) to fish.', '', 2000);
    const side = Math.random() < .5 ? 1 : -1, x = ME.x + Math.cos(ME.yaw) * 14 * side, z = ME.z - Math.sin(ME.yaw) * 14 * side; if (SEAW.landAt(x, z, 4)) return msg('Too close to the shore to cast.', '', 1600);
    fishing = { x, z, t: 0, wait: rnd(3.5, 7), sent: false }; bob.visible = true; splash(new THREE.Vector3(x, .2, z), .25, false); msg(SEAW.groundAt(ME.x, ME.z) ? '🎣 Line out… these look like rich fishing grounds!' : '🎣 Line out… wait for a bite.', '', 2400); }
  function stepFishing(dt) { if (!fishing) return; fishing.t += dt; const f = fishing, bite = f.t > f.wait; bob.position.set(f.x, waveH(f.x, f.z, T) + (bite ? -.25 + Math.sin(T * 18) * .2 : .05), f.z);
    if (Math.abs(ME.v) > 2.2) { fishing = null; bob.visible = false; msg('You pulled your line in to sail on.', '', 1400); return; }
    if (bite && !f.sent) { f.sent = true; splash(new THREE.Vector3(f.x, .2, f.z), .35, false); snd('blip', .8); wsend(['fi']); }
    if (f.t > f.wait + 6) { fishing = null; bob.visible = false; } }
  function gotFish(a) { const [, n, kg, e, best, cnt] = a; fishing = null; bob.visible = false; if (kg) { LOG.fish = cnt; if (best) LOG.fb = [n, kg, e]; }
    modal(`<div class="owbottle"><b>${e} ${kg ? `You caught ${kg >= 100 ? 'a monster' : kg >= 20 ? 'a big' : 'a'} ${ctx.esc(n)}!` : `You reeled in ${n === 'Old boot' ? 'an old boot' : 'a tangle of seaweed'}.`}</b>${kg ? `<p>${kg} kg${best ? ' · <b style="font-size:inherit">your best catch yet!</b>' : ''}</p><small>Fish caught: ${cnt}</small>` : '<p>Better luck next cast.</p>'}<button type="button" data-ow="fishagain">🎣 Cast again</button> <button type="button" data-ow="mclose">Done</button></div>`); }

  // ---------- photo mode
  function photo(on) { root.classList.toggle('owphoto', on); if (on) { panel(null); msg('📷 Photo mode: drag to frame your shot', '', 2200); } }
  function savePhoto() { try { if (composer) composer.render(); else renderer.render(scene, cam); const url = renderer.domElement.toDataURL('image/jpeg', .92), a = document.createElement('a'); a.href = url; a.download = `open-sea-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.jpg`; document.body.appendChild(a); a.click(); a.remove(); msg('📸 Picture saved', 'gold', 1600); snd('blip', .8); } catch (e) { msg('Could not save the picture on this device.', 'bad', 2000); } }

  // ---------- dolphins, flying fish, gulls and sharks
  const dolM = M_({ color: 0x6f8796, roughness: .35, metalness: .1 }), dolG = (() => { const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14, r = Math.sin(Math.pow(t, .6) * Math.PI) * .55 * (1 - t * .3); pts.push(new THREE.Vector2(Math.max(.03, r), (t - .5) * 3.6)); } const g = new THREE.LatheGeometry(pts, 12); g.rotateX(-Math.PI / 2); return g; })();
  const DOL = []; let pod = null, podNext = 25;
  function dolphin() { const g = new THREE.Group(), b = new THREE.Mesh(dolG, dolM); g.add(b); const fin = new THREE.Mesh(new THREE.ConeGeometry(.3, .8, 4), dolM); fin.scale.z = .3; fin.position.set(0, .55, .2); fin.rotation.x = -.5; g.add(fin); const tl = box(1.4, .08, .5, dolM); tl.position.z = 1.9; g.add(tl); g.visible = false; scene.add(g); return g; }
  function stepPod(dt) { if (!lifeOn) { if (pod) { for (const d of DOL) d.visible = false; pod = null; } return; } podNext -= dt;
    if (!pod && podNext < 0 && ME.v > 3.5 && !SEAW.landAt(ME.x, ME.z, 250)) { podNext = rnd(50, 110); pod = { t: 0, life: rnd(22, 32), side: Math.random() < .5 ? 1 : -1 }; while (DOL.length < 5) DOL.push(dolphin()); DOL.forEach((d, i) => { d.userData = { o: (i - 2) * 6 + rnd(-2, 2), b: 14 + i * 3, ph: rnd(0, 6), sp: 0 }; d.visible = true; }); feed('🐬 Dolphins are riding your bow wave'); }
    if (!pod) return; pod.t += dt; const out = pod.t > pod.life ? (pod.t - pod.life) * 12 : 0, fx = -Math.sin(ME.yaw), fz = -Math.cos(ME.yaw), sx = Math.cos(ME.yaw), sz = -Math.sin(ME.yaw), fade = clamp(pod.t / 2, 0, 1);
    for (const d of DOL) { const u = d.userData, ph = (T * 1.7 + u.ph) % 6.283, leap = Math.max(0, Math.sin(ph)), lat = pod.side * (7 + Math.abs(u.o) * .6 + out), fwd = u.b + u.o * .3 + Math.sin(T * .7 + u.ph) * 2;
      d.position.set(ME.x + fx * fwd + sx * lat, -1.5 + leap * 3.2 * fade - (1 - fade) * 2, ME.z + fz * fwd + sz * lat); d.rotation.set(-Math.cos(ph) * .7 * (leap > 0 ? 1 : .2), ME.yaw, 0, 'YXZ');
      if (leap > .05 && !u.sp) { u.sp = 1; } if (u.sp && leap === 0) { u.sp = 0; splash(d.position.clone().setY(.2), .22, false); } }
    if (pod.t > pod.life + 5) { for (const d of DOL) d.visible = false; pod = null; } }
  let flyNext = 12; function stepFlyingFish(dt) { if (!lifeOn) return; flyNext -= dt; if (flyNext > 0 || ME.v < 3) return; flyNext = rnd(14, 30); const fx = -Math.sin(ME.yaw), fz = -Math.cos(ME.yaw), side = Math.random() < .5 ? 1 : -1, bx = ME.x + fx * 30 + Math.cos(ME.yaw) * 12 * side, bz = ME.z + fz * 30 - Math.sin(ME.yaw) * 12 * side;
    for (let i = 0; i < 9 * PQ() + 3; i++) FX.add(bx + rnd(-4, 4), .6, bz + rnd(-4, 4), fx * rnd(11, 16) + Math.cos(ME.yaw) * side * rnd(2, 6), rnd(2.5, 4), fz * rnd(11, 16) - Math.sin(ME.yaw) * side * rnd(2, 6), rnd(1.2, 1.9), .7, .6, .75, .85, 1, .95, 3.2, .1, 1); }
  const gullM = new THREE.MeshBasicMaterial({ color: 0xf2f4f6, side: THREE.DoubleSide }), gullG = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -.3, 1.8, .2, .2, 0, 0, .5], 3)); g.computeVertexNormals(); return g; })(), GULL = [];
  function gull() { const g = new THREE.Group(), L = new THREE.Mesh(gullG, gullM), R = new THREE.Mesh(gullG, gullM); R.scale.x = -1; const b = box(.3, .3, 1.1, gullM); g.add(L, R, b); g.scale.setScalar(1.8); g.userData = { L, R }; scene.add(g); return g; }
  let gullC = null, gullT = 0;
  function stepGulls(t, dt) { if (!lifeOn || night > .55) { for (const g of GULL) g.visible = false; return; } gullT -= dt; if (gullT < 0) { gullT = 2; const p = SEAW.ports.find(p => Math.hypot(p.x - ME.x, p.z - ME.z) < p.r + 900), s = p ? null : SEAW.islandsNear(ME.x, ME.z, 700)[0]; gullC = p ? { x: p.x, z: p.z, r: p.r * .8 } : s ? { x: s.x, z: s.z, r: s.r + 30 } : null; }
    while (GULL.length < 7) GULL.push(gull()); GULL.forEach((g, i) => { g.visible = !!gullC; if (!gullC) return; const a = T * (.25 + i * .02) * (i % 2 ? 1 : -1) + i * .9, r = gullC.r * (.6 + (i % 3) * .25); g.position.set(gullC.x + Math.cos(a) * r, 26 + i * 3 + Math.sin(T * .6 + i) * 3, gullC.z + Math.sin(a) * r); g.rotation.set(0, -a + (i % 2 ? 0 : Math.PI), (i % 2 ? .3 : -.3));
      const fl = Math.sin(T * 7 + i * 2) * .5; g.userData.L.rotation.z = fl; g.userData.R.rotation.z = -fl; }); }
  const finG = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -1, 0, 1.6, .6, 0, 0, 1.1], 3)); g.computeVertexNormals(); return g; })(), finM = new THREE.MeshStandardMaterial({ color: 0x55606a, roughness: .5, side: THREE.DoubleSide }), FINS = [];
  function stepSharks(t) { let n = 0; if (lifeOn) for (const w of SEAW.wrecks) { if (n >= 3) break; const d = Math.hypot(w.x - ME.x, w.z - ME.z); if (d > 1100) continue; const f = FINS[n] || (FINS[n] = (() => { const m = new THREE.Mesh(finG, finM); m.scale.setScalar(1.3); scene.add(m); return m; })()); f.visible = true; const a = T * .35 + n * 2, r = 38 + n * 6; f.position.set(w.x + Math.cos(a) * r, waveH(w.x, w.z, T) - .3, w.z + Math.sin(a) * r); f.rotation.y = -a; n++; } for (; n < FINS.length; n++) FINS[n].visible = false; }

  // ---------- the sky: rainbows after storms, the northern lights, shooting stars
  const rbM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 0 } }, vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float uA;varying vec2 vU;vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}void main(){float r=vU.y;vec3 c=hue(.8-r*.8);float e=smoothstep(0.,.15,r)*smoothstep(1.,.85,r);gl_FragColor=vec4(c*e*uA*.85,1.);}' });
  const rainbow = new THREE.Mesh(new THREE.RingGeometry(1100, 1200, 96, 1, 0, Math.PI), rbM); rainbow.renderOrder = -5; rainbow.layers.set(1); rainbow.visible = false; scene.add(rainbow);
  { const uv = rainbow.geometry.attributes.uv, p = rainbow.geometry.attributes.position; for (let i = 0; i < uv.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)); uv.setY(i, (r - 1100) / 100); } }
  let rbUntil = 0, stormPeak = 0;
  const auM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uA: { value: 0 } }, vertexShader: 'varying vec2 vU;uniform float uT;void main(){vU=uv;vec3 p=position;p.z+=sin(p.x*.004+uT*.15)*180.+sin(p.x*.011-uT*.3)*60.;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
    fragmentShader: NOISE_GLSL + 'uniform float uT,uA;varying vec2 vU;void main(){float n=fbm(vec2(vU.x*9.-uT*.05,uT*.08));float rays=fbm(vec2(vU.x*60.,uT*.3))*.6+.4;float y=vU.y;float band=smoothstep(0.,.25,y)*smoothstep(1.,.35,y);vec3 c=mix(vec3(.15,1.,.45),vec3(.6,.25,1.),smoothstep(.45,1.,y));gl_FragColor=vec4(c*band*rays*smoothstep(.3,.75,n)*uA*.9,1.);}' });
  const aurora = new THREE.Mesh(new THREE.PlaneGeometry(4200, 700, 120, 1), auM); aurora.renderOrder = -4; aurora.layers.set(1); aurora.visible = false; scene.add(aurora);
  let starNext = 6;
  function stepSky(t, dt) { const st = wxInfo ? wxInfo.storm : 0, D = wxInfo ? wxInfo.D : null, sunUp = night < .35 && sunDir.y > .05;
    stormPeak = Math.max(stormPeak * Math.pow(.97, dt), st); if (stormPeak > .45 && st < .12 && sunUp && T > rbUntil + 300 && lifeOn) { rbUntil = T + 120; stormPeak = 0; feed('🌈 A rainbow after the storm'); }
    const rbA = clamp(Math.min(rbUntil - T, 120 - (rbUntil - T)) / 15, 0, 1) * (1 - st * 2); rainbow.visible = rbA > .01; if (rainbow.visible) { rbM.uniforms.uA.value = rbA; const ax = -sunDir.x, az = -sunDir.z, l = Math.hypot(ax, az) || 1; rainbow.position.set(cam.position.x + ax / l * 2200, -150, cam.position.z + az / l * 2200); rainbow.lookAt(cam.position.x, -150, cam.position.z); }
    const north = clamp((-ME.z - 4500) / 4500, 0, 1), auA = north * clamp((night - .45) * 3, 0, 1) * (1 - clamp(st * 2 + (wxInfo ? wxInfo.fog : 0), 0, 1)); aurora.visible = auA > .01 && lifeOn; if (aurora.visible) { auM.uniforms.uT.value = T; auM.uniforms.uA.value = auA; aurora.position.set(cam.position.x, 950, cam.position.z - 2300); aurora.rotation.set(-.25, 0, 0); }
    starNext -= dt; if (starNext < 0 && night > .6 && st < .2 && lifeOn) { starNext = rnd(5, 16); const a = rnd(0, 6.283), sx = cam.position.x + Math.cos(a) * 1900, sz = cam.position.z + Math.sin(a) * 1900, dir = rnd(0, 6.283), v = new THREE.Vector3(Math.cos(dir) * 700, -rnd(120, 260), Math.sin(dir) * 700);
      for (let i = 0; i < 26; i++) { const k = i / 26; FX.add(sx + v.x * k * .5, 1250 + v.y * k * .5, sz + v.z * k * .5, v.x * .06, v.y * .06, v.z * .06, .25 + k * .5, 16 * (1 - k * .6), 2, .85, .9, 1, 1, 0, 0, 1); } } }

  // ---------- repairs in harbour, smoke from a damaged hull
  function stepHull(dt, now) { const p = SEAW.ports.find(p => Math.hypot(p.x - ME.x, p.z - ME.z) < p.r + 350);
    if (p && ME.hp < 100 && Math.abs(ME.v) < 2.5) { const was = ME.hp; ME.hp = Math.min(100, ME.hp + dt * 9); if (now - repairT > 4000) { repairT = now; msg(`🔨 The shipwrights of ${p.name} are patching your hull… ${Math.round(ME.hp)}%`, 'gold', 2000); } if (was < 100 && ME.hp >= 100) { big('🔨 Ship repaired!<small>Good as new.</small>', 'gold', 2200); saveHp(); } if (now - hpSaveT > 3000) { hpSaveT = now; saveHp(); } }
    else if (p && ME.hp < 100 && now - repairT > 6000) { repairT = now; msg('🔨 Slow down in the harbour and the shipwrights will repair you.', '', 2200); }
    if (ME.hp < 55 && Math.random() < dt * (60 - ME.hp) * .25 * PQ()) SM.add(ME.x + rnd(-2, 2), 4, ME.z + rnd(-2, 2), rnd(-.5, .5), rnd(1.5, 3), rnd(-.5, .5), rnd(3, 5), 2, 7, .2, .2, .22, .5, -.3, .15, 0); }

  // ---------- the parts that run from the main loop
  let chT = 0;
  function lodX(t) { const s = SEAW.sunken, d = Math.hypot(s.x - ME.x, s.z - ME.z); if (d < 3200 && !CITY) queue('city', s.x, s.z, () => { CITY = buildCity(); }); if (CITY) CITY.visible = d < 3600;
    const slot = Math.floor(t / SEAW.SLOT); if (slot !== chestSlot) { chestSlot = slot; for (const g of CH.values()) scene.remove(g); CH.clear(); CHL = SEAW.chests(slot); }
    for (const c of CHL) { const d = Math.hypot(c.x - ME.x, c.z - ME.z); if (chestTaken.has(c.id)) { const g = CH.get(c.id); if (g) { scene.remove(g); CH.delete(c.id); } continue; } if (d < 1000 && !CH.has(c.id)) CH.set(c.id, buildChest()); const g = CH.get(c.id); if (g) g.visible = d < 1200; } }
  function extras(t, dt, now) { stepBalls(dt); stepPirates(t, dt); stepSerpents(t); stepFishing(dt); stepPod(dt); stepFlyingFish(dt); stepGulls(t, dt); stepSharks(t); stepSky(t, dt); stepHull(dt, now);
    if (CITY && CITY.visible) for (const [i, gl] of CITY.userData.glows.entries()) gl.material.opacity = (.08 + night * .32) * (.7 + .3 * Math.sin(T * 1.3 + i));
    for (const c of CHL) { const g = CH.get(c.id); if (!g || !g.visible) continue; g.position.set(c.x, waveH(c.x, c.z, T) + .1, c.z); g.rotation.set(Math.sin(T * 1.1 + c.f) * .12, T * .2 + c.f, Math.cos(T * .9) * .1); g.userData.sp.material.opacity = .45 + Math.max(0, Math.sin(T * 3 + c.f)) * .55; }
    if (now - chT > 700) { chT = now; for (const c of CHL) { if (chestTaken.has(c.id)) continue; if (Math.hypot(c.x - ME.x, c.z - ME.z) < 60) { chestTaken.add(c.id); wsend(['d', c.id]); const g = CH.get(c.id); if (g) splash(g.position.clone(), .4); } } } }
  function gotChest(a) { const [, id, n] = a; LOG.tr = n; LOG.tl = [id, ...(LOG.tl || [])]; const item = LOOT[Math.abs(hashS(id)) % LOOT.length]; big(`💰 Treasure!<small>The chest held ${ctx.esc(item)}. Chests found: ${n}</small>`, 'gold', 3600); snd('horn', .5); }
  let hornT = 0; function horn() { if (performance.now() - hornT < 12000) return msg('📯 Let the horn rest a moment.', '', 1200); hornT = performance.now(); snd('horn', 1); say(ME, '📯'); wsend(['hn']); feed('📯 You sounded your horn. Ships within 9 km can hear it.'); }

  /* ---------- CHAT AT SEA (Dec 15, owner): everyone at sea, or only ships within hailing range. Nearby messages also float above the captain's ship. */
  let chCh = 'a', chUnread = 0; const CHAT = [], chMuted = new Set((() => { try { return JSON.parse(localStorage.getItem('owmute') || '[]'); } catch (e) { return []; } })());
  function chatRender() { const el = $('owchl'); if (!el) return; const L = CHAT.filter(m => (chCh === 'a' ? m.ch === 'a' : m.ch === 'n') && !chMuted.has(m.u)).slice(-40);
    el.innerHTML = L.length ? L.map(m => `<div class="owchm${m.mine ? ' me' : ''}"><b data-ow="chmute" data-a="${ctx.esc(m.u)}" data-n="${ctx.esc(m.name)}" title="${m.mine ? '' : 'Tap to mute this captain'}">${ctx.esc(m.name)}</b> ${ctx.esc(m.x)}<small>${new Date(m.t).toTimeString().slice(0, 5)}</small></div>`).join('') : `<p class="owche">${chCh === 'a' ? 'No messages yet. Say ahoy to every captain at sea!' : 'Only ships within 2.6 km hear you here.'}</p>`; el.scrollTop = el.scrollHeight; }
  function chatOpen(on) { const p = $('owchat'); if (!p) return; p.classList.toggle('on', on); if (on) { chUnread = 0; chatBadge(); chatRender(); setTimeout(() => { const i = $('owchi'); if (i && !coarse) i.focus(); }, 30); } else { const i = $('owchi'); if (i) i.blur(); } }
  function chatCh(c) { chCh = c === 'n' ? 'n' : 'a'; $('owcha').classList.toggle('on', chCh === 'a'); $('owchn2').classList.toggle('on', chCh === 'n'); $('owchi').placeholder = chCh === 'a' ? 'Say something to everyone at sea…' : 'Say something to ships nearby…'; chatRender(); }
  function chatBadge() { const n = $('owchn'); if (n) { n.textContent = chUnread ? (chUnread > 9 ? '9+' : chUnread) : ''; n.style.display = chUnread ? 'inline-block' : 'none'; } }
  function chatMute(u, name) { if (!u || u === myUid) return; if (chMuted.has(u)) { chMuted.delete(u); msg(`🔈 You can hear ${name} again.`, '', 1600); } else { chMuted.add(u); msg(`🔇 Muted ${name}. Tap their name again to unmute.`, '', 2200); } try { localStorage.setItem('owmute', JSON.stringify([...chMuted])); } catch (e) {} chatRender(); }
  function chatGot(a, old) { const [, k, name, x, ch, t, u] = a; if (chMuted.has(u)) return; const mine = u === myUid || k === (typeof you !== 'undefined' ? you : null); CHAT.push({ k, name, x, ch, t, u, mine }); if (CHAT.length > 120) CHAT.splice(0, CHAT.length - 120);
    if (!old) { const S = OT.get(k); const bub = (T) => { say(T, x); T.sayK = .55; T.sayT = 6; if (T.say) T.say.scale.set(26 * .55, 5.7 * .55, 1); }; if (S && !mine && (ch === 'n' || Math.hypot(S.x - ME.x, S.z - ME.z) < 2600)) bub(S);
      const open = $('owchat') && $('owchat').classList.contains('on'); if (!open && !mine) { chUnread++; chatBadge(); if (ch === 'n') snd('blip', .4); } }
    if ($('owchat') && $('owchat').classList.contains('on')) chatRender(); }
  setTimeout(() => { const f = $('owchf'); if (f) f.addEventListener('submit', e => { e.preventDefault(); const i = $('owchi'), x = (i.value || '').trim(); if (!x) return; wsend(['c', x.slice(0, 140), chCh]); i.value = ''; });
    const i = $('owchi'); if (i) i.addEventListener('keydown', e => { if (e.key === 'Escape') { chatOpen(false); e.stopPropagation(); } }); chatBadge(); }, 0);

  /* ================================================================= HUD */
  let shakeA = 0; const shake = a => { if (!reduced) shakeA = Math.max(shakeA, a); };
  const hud = document.createElement('div'); hud.className = 'svhud owhud'; hud.innerHTML = `
   <div class="svtl"><button class="svbtn" type="button" data-ow="leave">⚓ Leave the sea</button><button class="svbtn sq" type="button" data-ow="mute" aria-label="Sound on or off">${muted ? '🔇' : '🔊'}</button><button class="svbtn sq" type="button" data-ow="q" aria-label="Graphics quality">⚙</button>
    <div class="svqm" id="svqm">${Object.entries(QN).map(([k, n]) => `<button type="button" data-ow="qset" data-q="${k}">${n}${k === 'auto' ? ' <small>(recommended)</small>' : k === 'high' ? ' <small>reflections + glow</small>' : k === 'low' ? ' <small>fastest</small>' : ''}</button>`).join('')}<label class="svopt"><input type="checkbox" id="owlab" checked> Ship names and flags</label><label class="svopt"><input type="checkbox" id="owpiro" ${OPT('owpir') ? 'checked' : ''}> Pirates</label><label class="svopt"><input type="checkbox" id="owlifeo" ${OPT('owlife') ? 'checked' : ''}> Sea life and sky effects</label></div></div>
   <div class="owtools"><button class="svbtn" type="button" data-ow="lap" aria-label="Open the laptop to check on your nation">💻 <span>Laptop</span></button><button class="svbtn" type="button" data-ow="chart" aria-label="Sea chart">🗺 <span>Chart</span></button><button class="svbtn" type="button" data-ow="log" aria-label="Logbook">📜 <span>Logbook</span></button><button class="svbtn owchb" type="button" data-ow="chat" aria-label="Chat with other captains" id="owchb">💬 <span>Chat</span><i id="owchn"></i></button><button class="svbtn" type="button" data-ow="fish" aria-label="Go fishing">🎣 <span>Fish</span></button><button class="svbtn owfire" type="button" data-ow="fire" aria-label="Fire your cannons at the pirates" id="owfire">💥 <span>Fire</span></button><button class="svbtn sq owmoreb" type="button" data-ow="more" aria-label="More tools" aria-expanded="false">⋯</button><div class="owmore" id="owmore"><button class="svbtn" type="button" data-ow="spy" aria-label="Spyglass">🔭 <span>Spyglass</span></button><button class="svbtn" type="button" data-ow="hailall" aria-label="Call out to nearby ships">📣 <span>Call out</span></button><button class="svbtn" type="button" data-ow="horn" aria-label="Sound your horn">📯 <span>Horn</span></button><button class="svbtn" type="button" data-ow="photo" aria-label="Photo mode">📷 <span>Photo</span></button></div></div>
   <div class="owphotob"><button class="svbtn" type="button" data-ow="snap">📸 Save picture</button><button class="svbtn" type="button" data-ow="photox">✕ Done</button></div>
   <div class="owcomp"><canvas id="owcomp" width="640" height="56" aria-hidden="true"></canvas><div class="owwx" id="owwx"></div></div>
   <div class="svtr"><canvas id="owmap" width="300" height="300" aria-label="Map of the sea around you"></canvas><div class="svfeed" id="svfeed" aria-live="polite"></div></div>
   <div class="owsail" id="owsail"></div>
   <div class="owchat" id="owchat" role="dialog" aria-label="Chat at sea"><div class="owchh"><button type="button" data-ow="chch" data-a="a" class="on" id="owcha">🌊 Everyone at sea</button><button type="button" data-ow="chch" data-a="n" id="owchn2">⛵ Nearby ships</button><button type="button" class="owchx" data-ow="chat" aria-label="Close chat">✕</button></div><div class="owchl" id="owchl" aria-live="polite"></div><form class="owchf" id="owchf"><input id="owchi" maxlength="140" autocomplete="off" placeholder="Say something to everyone at sea…" aria-label="Message"><button type="submit">Send</button></form></div>
   <div class="owcard" id="owcard"></div><div class="owmods" id="owmods"></div><div class="owrace" id="owrace"></div>
   <div class="svkeys">${coarse ? 'Left side: drag to steer and set sails · tap a ship to meet it' : 'W/S sails · A/D steer · X anchor · F fish · B fire · N horn · P photo · Tab next ship · M chart · L logbook · hold Z spyglass'}</div>
   <div class="svmsg" id="svmsg"></div><div class="svbig" id="svbig"></div><div class="svstick" id="svstick"><i></i></div>
   <div class="owpan svscroll" id="owpan"></div><div class="owmod" id="owmod"></div>`;
  root.appendChild(hud); root.querySelector('.svload').remove();
  const $ = id => root.querySelector('#' + id), mapC = $('owmap'), mapG = mapC.getContext('2d'), compC = $('owcomp'), compG = compC.getContext('2d'), labOn = $('owlab');
  let msgT = 0; function msg(t, cls, ms) { const e = $('svmsg'); e.textContent = t; e.className = 'svmsg on ' + (cls || ''); clearTimeout(msgT); msgT = setTimeout(() => { e.className = 'svmsg'; }, ms || 1600); }
  let bigT = 0; function big(t, cls, ms) { const e = $('svbig'); e.innerHTML = t; e.className = 'svbig on ' + (cls || ''); clearTimeout(bigT); bigT = setTimeout(() => { e.className = 'svbig'; }, ms || 1800); }
  function feed(html) { const f = $('svfeed'), d = document.createElement('div'); d.innerHTML = html; f.prepend(d); while (f.children.length > 5) f.lastChild.remove(); setTimeout(() => d.classList.add('old'), 9000); setTimeout(() => d.remove(), 11000); }
  function confetti() { for (let i = 0; i < 90; i++) { const d = document.createElement('i'); d.className = 'svcf'; d.style.left = Math.random() * 100 + '%'; d.style.background = ['#ffd36b', '#ff6b5b', '#6bd3ff', '#7cf0a0', '#ffffff'][i % 5]; d.style.animationDelay = Math.random() * .6 + 's'; d.style.animationDuration = 2 + Math.random() * 1.6 + 's'; hud.appendChild(d); setTimeout(() => d.remove(), 4400); } }
  function modal(html) { const m = $('owmod'); m.innerHTML = html; m.classList.add('on'); }
  const fmtD = d => d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(d < 10000 ? 1 : 0) + ' km';
  const bearingTxt = (dx, dz) => { const b = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360; return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8]; };
  function say(S, txt) { if (S.say) { scene.remove(S.say); S.say.material.map.dispose(); S.say.material.dispose(); } const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(txt, '#ffd36b'), depthWrite: false, depthTest: false, transparent: true })); sp.scale.set(26, 5.7, 1); sp.renderOrder = 9; sp.layers.set(1); scene.add(sp); S.say = sp; S.sayT = 5; S.sayK = 1; }
  // fireworks: rockets that climb and burst in colour
  function fireworks(S) { const cols = [[1, .4, .3], [1, .85, .3], [.4, .8, 1], [.6, 1, .5], [1, .5, 1], [1, 1, 1]]; for (let r = 0; r < 7; r++) setTimeout(() => { if (!alive) return; const x = S.x + rnd(-4, 4), z = S.z + rnd(-4, 4), H_ = rnd(45, 75), c = cols[(Math.random() * cols.length) | 0];
      for (let i = 0; i < 14; i++) FX.add(x, 4 + i * H_ / 14, z, 0, 2, 0, .25 + i * .03, 1.4, .4, 1, .8, .5, 1, 0, 0, 1); snd('laser', .25);
      setTimeout(() => { if (!alive) return; const n = Math.round(70 * PQ()) + 20; for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), u = rnd(-1, 1), s = rnd(14, 24), q = Math.sqrt(1 - u * u); FX.add(x, H_, z, Math.cos(a) * q * s, u * s, Math.sin(a) * q * s, rnd(1.2, 2), 2.2, .4, c[0], c[1], c[2], 1, 6, 1.2, 2); } FX.add(x, H_, z, 0, 0, 0, .25, 30, 50, c[0], c[1], c[2], 1, 0, 0, 1); const L = flashL.reduce((a, b) => a.intensity < b.intensity ? a : b); L.position.set(x, H_, z); L.color.setRGB(c[0], c[1], c[2]); L.intensity = 2500; snd('boom', clamp(80 / Math.max(30, cam.position.distanceTo(new THREE.Vector3(x, H_, z))), .1, .7)); }, 700); }, r * 380); }
  // the race buoy
  let buoy = null; function buildRaceBuoy() { dropRaceBuoy(); if (!race) return; const g = new THREE.Group(); const pole = new THREE.Mesh(new THREE.CylinderGeometry(.8, 1.4, 22, 12), M_({ map: stripeTex })); pole.position.y = 9; g.add(pole); const fl = glowSprite('#ffd36b', 30, false); fl.position.y = 22; g.add(fl);
    const ring = new THREE.Mesh(new THREE.RingGeometry(40, 45, 64), new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = .6; ring.layers.set(1); g.add(ring); g.position.set(race.x, 0, race.z); scene.add(g); buoy = g; }
  function dropRaceBuoy() { if (buoy) { scene.remove(buoy); buoy = null; } }

  /* ---------- the encounter card: who is that, and what do you want to do? ---------- */
  const flagURL = new Map(); function flagImg(S) { if (!S) return ''; const key = S.u + (S.fc.ready ? 'r' : ''); if (!flagURL.has(key)) { try { flagURL.set(key, S.fc.c.toDataURL()); } catch (e) { flagURL.set(key, ''); } } return flagURL.get(key); }
  function cycleTarget() { const list = [...OT.entries()].filter(([k, S]) => S.buf.length && Math.hypot(S.x - ME.x, S.z - ME.z) < 2600).sort((a, b) => Math.hypot(a[1].x - ME.x, a[1].z - ME.z) - Math.hypot(b[1].x - ME.x, b[1].z - ME.z)); if (!list.length) { msg('No ships in sight. Look on the compass and the chart.', '', 2000); return; } const i = list.findIndex(([k]) => k === target); target = list[(i + 1) % list.length][0]; pinned = true; HUSH.delete(target); renderCard(true); }
  let cardSig = ''; function renderCard(force) { const el = $('owcard'), S = target != null ? OT.get(target) : null; if (!S || !S.buf.length) { if (cardSig) { el.innerHTML = ''; el.classList.remove('on'); cardSig = ''; } return; }
    const d = Math.hypot(S.x - ME.x, S.z - ME.z), mate = FLOT.has(target), rest = S.st & 1, inRace = race && race.other === target, fight = chase && chase.who === target;
    const sig = [target, d <= 750, d <= 1200, d <= 1500, d <= 2600, mate, rest, inRace, !!race, !!chase, battlesOn, hailOpen, S.bloc, S.rank].join(); const de = el.querySelector('.owdist'); if (de) de.textContent = fmtD(d) + ' ' + bearingTxt(S.x - ME.x, S.z - ME.z); if (!force && sig === cardSig) return; cardSig = sig;
    const n = ctx.nation(S.u) || {}, can = (m) => d <= m, cls = CLS[S.cls] ? CLS[S.cls].n : S.cls;
    el.innerHTML = `<button type="button" class="owx" data-ow="untarget" aria-label="Close">✕</button><div class="owwho"><img src="${flagImg(S)}" alt="" class="owflag"><div><b>${ctx.esc(S.name)}</b><small>${[S.bloc ? '🛡 ' + ctx.esc(S.bloc) : '', ctx.esc(S.rank || ''), cls].filter(Boolean).join(' · ')} · <span class="owdist">${fmtD(d) + ' ' + bearingTxt(S.x - ME.x, S.z - ME.z)}</span></small>${rest ? '<em>⚓ At anchor: the captain is below deck</em>' : mate ? '<em class="g">🤝 Sailing with you</em>' : ''}</div></div>
      ${hailOpen ? `<div class="owph">${PH.map((p, i) => `<button type="button" data-ow="hail" data-i="${i}">${ctx.esc(p)}</button>`).join('')}</div>` : ''}
      <div class="owacts"><button type="button" data-ow="hailm" ${can(1500) ? '' : 'disabled'}>👋 Hail</button><button type="button" data-ow="salute" ${can(2600) ? '' : 'disabled'}>🎆 Salute</button>
      ${mate ? '<button type="button" data-ow="flotleave">🚪 Leave flotilla</button>' : `<button type="button" data-ow="flot" ${can(1500) && !rest ? '' : 'disabled'}>🤝 Sail together</button>`}
      <button type="button" data-ow="race" ${can(1200) && !rest && !inRace && !race ? '' : 'disabled'}>🏁 Race</button>
      <button type="button" class="red" data-ow="attack" ${can(750) && !rest && !mate && battlesOn && !chase ? '' : 'disabled'} title="${battlesOn ? 'A ladder duel. Nothing is lost but pride and ladder points.' : 'Sea battles are closed right now'}">⚔️ Attack</button>
      <button type="button" data-ow="nation">🔍 Their nation</button></div>${!can(750) && !mate && !rest ? `<small class="owhint">Sail closer to do more: ${d > 1500 ? 'hail within 1.5 km, ' : ''}race within 1.2 km, attack within 750 m.</small>` : ''}`;
    el.classList.add('on'); }
  function openHail() { hailOpen = !hailOpen; renderCard(true); }
  // attacks, chases, truces and invitations
  let modSig = ''; function renderMods() { const el = $('owmods'), now = performance.now(); invite = invite.filter(v => v.exp > now);
    const parts = []; if (chase) { const nm_ = ctx.esc(nameK(chase.who)), cd = '<b class="owcd"></b>';
      if (chase.st === 'ask' && chase.role === 'target') parts.push(`<div class="owm bad"><b>⚔️ ${nm_} is attacking you!</b><p>Fight a ladder duel now, run for it (get 1 km away), or ask for a truce. ${cd} to decide.</p><div><button type="button" class="red" data-ow="ar" data-a="fight">⚔ Fight</button><button type="button" data-ow="ar" data-a="flee">💨 Flee</button><button type="button" data-ow="ar" data-a="parley">🏳 Ask for a truce</button></div></div>`);
      else if (chase.st === 'ask') parts.push(`<div class="owm"><b>🏴 Waiting for ${nm_}…</b><p>They can fight, flee or ask for a truce. ${cd} left.</p><div><button type="button" data-ow="ax">Call it off</button></div></div>`);
      else if (chase.st === 'parley' && chase.role === 'hunter') parts.push(`<div class="owm"><b>🏳 ${nm_} asks for a truce</b><p>Accept, and neither of you can attack the other for 10 minutes. Refuse, and the chase begins. ${cd} left.</p><div><button type="button" data-ow="ap" data-a="1">🤝 Accept the truce</button><button type="button" class="red" data-ow="ap" data-a="0">⚔ Refuse</button></div></div>`);
      else if (chase.st === 'parley') parts.push(`<div class="owm"><b>🏳 White flag raised</b><p>Waiting for ${nm_} to answer… ${cd} left.</p></div>`);
      else if (chase.st === 'chase') parts.push(`<div class="owm ${chase.role === 'target' ? 'bad' : ''} slim"><b>${chase.role === 'target' ? '💨 Escape!' : '🏴 Chase!'}</b> ${chase.role === 'target' ? 'Get 1 km away' : 'Keep them within 1 km'} · now <b class="owcdd"></b> · ${cd} left${chase.role === 'hunter' ? ' <button type="button" data-ow="ax">Call off</button>' : ''}<i class="owbar"><s></s></i></div>`); }
    for (const v of invite) parts.push(`<div class="owm"><b>${v.kind === 'finv' ? '🤝' : '🏁'} ${ctx.esc(nameK(v.from))} ${v.kind === 'finv' ? 'wants to sail together' : 'challenges you to a race'}</b><p>${v.kind === 'finv' ? 'Flotilla ships see each other anywhere on the sea.' : 'A buoy appears 1.5 km ahead of them. First one there wins.'}</p><div><button type="button" data-ow="inv" data-id="${v.id}" data-k="${v.kind}" data-a="1">Accept</button><button type="button" data-ow="inv" data-id="${v.id}" data-k="${v.kind}" data-a="0">No thanks</button></div></div>`);
    const html = parts.join(''); if (html !== modSig) { modSig = html; el.innerHTML = html; }
    // only the numbers change from moment to moment, so the buttons never move under your finger
    if (chase) { const left = Math.max(0, Math.ceil((chase.ends - now) / 1000)) + 's'; el.querySelectorAll('.owcd').forEach(e => { if (e.textContent !== left) e.textContent = left; }); const S = OT.get(chase.who), dd = S ? Math.hypot(S.x - ME.x, S.z - ME.z) : 0, e2 = el.querySelector('.owcdd'); if (e2) e2.textContent = fmtD(dd); const bar = el.querySelector('.owbar s'); if (bar) bar.style.width = clamp(dd / 1000 * 100, 0, 100) + '%'; } }
  // panels: the sea chart and the logbook
  let panelK = null; function panel(k) { const el = $('owpan'); if (!k || panelK === k) { panelK = null; el.classList.remove('on'); el.innerHTML = ''; return; } panelK = k; el.classList.add('on');
    if (k === 'chart') { el.innerHTML = `<div class="owph2"><b>🗺 Sea chart</b><button type="button" class="owx" data-ow="pclose" aria-label="Close">✕</button></div><canvas id="owchart" width="900" height="900" aria-label="Chart of the whole sea"></canvas><div class="owleg"><span>⚓ harbours</span><span><i style="background:#ffd36b"></i>you</span><span><i style="background:#7cf0a0"></i>your flotilla</span><span><i style="background:#ffffff"></i>ships within 9 km</span><span>❔ rumoured sightings</span><span>⛈ storms (they move)</span><span>🌫 fog</span></div>`; drawChart(); }
    else { const ids = Object.keys(SEAW.DISC), got = ids.filter(i => found.has(i)).length; el.innerHTML = `<div class="owph2"><b>📜 Captain's logbook</b><button type="button" class="owx" data-ow="pclose" aria-label="Close">✕</button></div>
      <div class="owstats"><div><b>${got}/${ids.length}</b><small>wonders found</small></div><div><b>${LOG.b || 0}</b><small>bottles</small></div><div><b>${LOG.rw || 0}</b><small>races won</small></div><div><b>${LOG.esc || 0}</b><small>escapes</small></div><div><b>${LOG.met || 0}</b><small>captains met</small></div><div><b>${LOG.nm || 0}</b><small>nautical miles</small></div><div><b>${LOG.fish || 0}</b><small>fish caught</small></div><div><b>${LOG.fb ? LOG.fb[2] + ' ' + LOG.fb[1] + ' kg' : '–'}</b><small>${LOG.fb ? 'best catch: ' + ctx.esc(LOG.fb[0]) : 'best catch'}</small></div><div><b>${LOG.tr || 0}</b><small>treasure chests</small></div><div><b>${LOG.pk || 0}</b><small>pirate ships sunk</small></div><div><b>${Math.round(ME.hp)}%</b><small>hull</small></div></div>
      <div class="owdisc">${ids.map(i => { const d = SEAW.DISC[i], f = found.has(i); return `<div class="${f ? 'f' : ''}"><span>${f ? d.e : '❔'}</span><b>${f ? ctx.esc(d.n) : '???'}</b><small>${f ? 'Found' : d.e + ' ' + (i[0] === 'P' ? 'a harbour' : d.moving ? 'it moves around' : d.night ? 'only at night' : d.north ? 'far to the north' : d.storm ? 'deep in a storm' : 'somewhere out there')}</small></div>`; }).join('')}</div>
      <p class="owtip">Tips: krakens surface for 4 minutes every 20. The ghost ship and the glowing waters only appear at night. Bottles wash up every hour.</p>`; } }
  function drawChart() { const c = $('owchart'); if (!c) return; const g = c.getContext('2d'), S_ = c.width, H_ = SEAW.H, k = S_ / (H_ * 2), X = x => (x + H_) * k, Z = z => (z + H_) * k, t = sNow();
    const bg = g.createRadialGradient(S_ / 2, S_ / 2, 50, S_ / 2, S_ / 2, S_ * .75); bg.addColorStop(0, '#1b4a6e'); bg.addColorStop(1, '#0a2238'); g.fillStyle = bg; g.fillRect(0, 0, S_, S_);
    g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1; for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(i * S_ / 8, 0); g.lineTo(i * S_ / 8, S_); g.moveTo(0, i * S_ / 8); g.lineTo(S_, i * S_ / 8); g.stroke(); }
    g.setLineDash([6, 8]); g.strokeStyle = 'rgba(255,230,170,.18)'; for (const l of SEAW.lanes) { g.beginPath(); g.moveTo(X(l.ax), Z(l.az)); g.lineTo(X(l.bx), Z(l.bz)); g.stroke(); } g.setLineDash([]);
    for (const f of SEAW.fogList(t)) if (f.st > .1) { const gr = g.createRadialGradient(X(f.x), Z(f.z), 0, X(f.x), Z(f.z), f.r * k); gr.addColorStop(0, `rgba(200,210,220,${.35 * f.st})`); gr.addColorStop(1, 'rgba(200,210,220,0)'); g.fillStyle = gr; g.beginPath(); g.arc(X(f.x), Z(f.z), f.r * k, 0, 7); g.fill(); }
    for (const s of SEAW.stormList(t)) if (s.st > .1) { const gr = g.createRadialGradient(X(s.x), Z(s.z), 0, X(s.x), Z(s.z), s.r * k); gr.addColorStop(0, `rgba(40,45,60,${.7 * s.st})`); gr.addColorStop(1, 'rgba(40,45,60,0)'); g.fillStyle = gr; g.beginPath(); g.arc(X(s.x), Z(s.z), s.r * k, 0, 7); g.fill(); g.font = '22px sans-serif'; g.textAlign = 'center'; g.fillText('⛈', X(s.x), Z(s.z) + 8);
      g.strokeStyle = `rgba(255,255,255,${.35 * s.st})`; g.beginPath(); g.moveTo(X(s.x), Z(s.z)); g.lineTo(X(s.x + Math.cos(s.a) * 1500), Z(s.z + Math.sin(s.a) * 1500)); g.stroke(); }
    for (const s of SEAW.islands) { g.fillStyle = s.k === 'ice' ? '#dff1fa' : s.k === 'volcano' ? '#5a4036' : s.k === 'rock' ? '#7d7a72' : '#6f9a55'; g.beginPath(); g.arc(X(s.x), Z(s.z), Math.max(1.6, s.r * k), 0, 7); g.fill(); }
    g.font = '600 13px Inter,system-ui,sans-serif'; g.textAlign = 'center'; for (const p of SEAW.ports) { g.fillStyle = '#c9b38a'; g.beginPath(); g.arc(X(p.x), Z(p.z), Math.max(4, p.r * k), 0, 7); g.fill(); g.fillStyle = '#ffe9b8'; g.fillText('⚓ ' + p.name, X(p.x), Z(p.z) - 10); }
    g.font = '18px sans-serif'; for (const id of found) { const d = SEAW.DISC[id]; if (!d || d.x == null || id[0] === 'P') continue; g.fillText(d.e, X(d.x), Z(d.z) + 6); }
    for (const r of RUM) { g.setLineDash([4, 5]); g.strokeStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.arc(X(r[1]), Z(r[2]), 900 * k, 0, 7); g.stroke(); g.setLineDash([]); g.fillStyle = 'rgba(255,255,255,.8)'; g.font = '12px Inter,system-ui,sans-serif'; g.fillText('❔ ' + r[0], X(r[1]), Z(r[2]) + 4); }
    const dot = (x, z, col, lab, yaw) => { g.save(); g.translate(X(x), Z(z)); if (yaw != null) { g.rotate(-yaw); g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); } else { g.beginPath(); g.arc(0, 0, 5, 0, 7); } g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0a1220'; g.stroke(); g.restore(); if (lab) { g.fillStyle = col; g.font = '600 12px Inter,system-ui,sans-serif'; g.fillText(lab, X(x), Z(z) - 12); } };
    for (const f of FAR) dot(f.x, f.z, FLOT.has(f.k) ? '#7cf0a0' : '#ffffff', nameK(f.k)); for (const [k, S] of OT) if (S.buf.length) dot(S.x, S.z, FLOT.has(k) ? '#7cf0a0' : '#ffffff', S.name, S.yaw);
    if (race) { g.font = '20px sans-serif'; g.fillText('🏁', X(race.x), Z(race.z) + 7); } dot(ME.x, ME.z, '#ffd36b', 'You', ME.yaw); }
  // the laptop: check on your nation while the ship rides at anchor
  let laptop = false, lapNear = new Set();
  function setLaptop(on) { laptop = on; if (on) { setAnchor(true); root.style.display = 'none'; document.body.classList.add('owlap'); document.body.classList.remove('svon'); let b = document.getElementById('owlapbar'); if (!b) { b = document.createElement('div'); b.id = 'owlapbar'; document.body.appendChild(b); }
      b.innerHTML = `<span class="owlb1">💻 Captain's laptop</span><span class="owlb2" id="owlb2">Your ship is anchored at sea. Ships at anchor cannot be attacked.</span><button type="button" id="owback">⛵ Back to the helm</button>`; b.querySelector('#owback').onclick = () => setLaptop(false); lapNear = new Set([...OT.keys()].filter(k => { const S = OT.get(k); return S.buf.length && Math.hypot(S.x - ME.x, S.z - ME.z) < 900; })); if (ctx.onLaptop) ctx.onLaptop(true); }
    else { root.style.display = ''; document.body.classList.remove('owlap'); document.body.classList.add('svon'); const b = document.getElementById('owlapbar'); if (b) b.remove(); last = performance.now(); if (ctx.onLaptop) ctx.onLaptop(false); msg('⛵ Back at the helm. Press W to raise the sails.', 'gold', 2400); } }
  function lapAlert(t) { const e = document.getElementById('owlb2'); if (e) { e.textContent = t; e.parentElement.classList.remove('flash'); void e.offsetWidth; e.parentElement.classList.add('flash'); } try { ctx.toast(t); } catch (er) {} }

  /* ---------- buttons ---------- */
  root.addEventListener('click', e => { const b = e.target.closest('[data-ow]'); if (!b) return; const k = b.dataset.ow; snd('blip', .4);
    if (k === 'leave') { if (chase && !confirm('You are in the middle of an attack. Leave anyway? It will be called off.')) return; close(); }
    else if (k === 'mute') { muted = !muted; b.textContent = muted ? '🔇' : '🔊'; try { localStorage.setItem('b3mute', muted ? '1' : '0'); } catch (er) {} if (muted && AC) { AC.close(); AC = null; } else audio(); }
    else if (k === 'q') $('svqm').classList.toggle('on'); else if (k === 'qset') { qPref = b.dataset.q; try { localStorage.setItem('owq', qPref); } catch (er) {} setQuality(qPref === 'auto' ? (coarse || dpr > 2.5 ? 'medium' : 'high') : qPref); setRefl(Q.refl); buildSea(); $('svqm').classList.remove('on'); msg('Graphics: ' + QN[qPref], '', 1400); }
    else if (k === 'lap') setLaptop(true); else if (k === 'chart') panel('chart'); else if (k === 'log') panel('log'); else if (k === 'pclose') panel(null); else if (k === 'spy') { spy = !spy; b.classList.toggle('on', spy); }
    else if (k === 'hailall') { if (target != null && OT.get(target)) { openHail(); } else { const m = $('owmod'); modal(`<div class="owbottle"><b>📣 Call out to every ship within 1.5 km</b><div class="owph">${PH.map((p, i) => `<button type="button" data-ow="hail0" data-i="${i}">${ctx.esc(p)}</button>`).join('')}</div><button type="button" data-ow="mclose">Close</button></div>`); } }
    else if (k === 'hail0') { wsend(['h', 0, +b.dataset.i]); $('owmod').classList.remove('on'); }
    else if (k === 'mclose') $('owmod').classList.remove('on');
    else if (k === 'chat') chatOpen(!$('owchat').classList.contains('on')); else if (k === 'chch') chatCh(b.dataset.a); else if (k === 'chmute') chatMute(b.dataset.a, b.dataset.n);
    else if (k === 'fish') startFishing(); else if (k === 'fishagain') { $('owmod').classList.remove('on'); startFishing(); } else if (k === 'fire') fireAtPirate(); else if (k === 'horn') horn();
    else if (k === 'photo') photo(true); else if (k === 'photox') photo(false); else if (k === 'snap') savePhoto();
    else if (k === 'more') { const m = $('owmore'), on = !m.classList.contains('on'); m.classList.toggle('on', on); b.setAttribute('aria-expanded', on); }
    else if (k === 'sup') { setSail(sailI + 1); if (anchored) setAnchor(false); } else if (k === 'sdn') setSail(sailI - 1);
    else if (k === 'untarget') { if (target != null) HUSH.add(target); target = null; pinned = false; hailOpen = false; renderCard(); }
    else if (k === 'hailm') openHail(); else if (k === 'hail') { wsend(['h', target, +b.dataset.i]); hailOpen = false; renderCard(true); }
    else if (k === 'salute') wsend(['s']); else if (k === 'flot') wsend(['f', target]); else if (k === 'flotleave') wsend(['fl']); else if (k === 'race') wsend(['r', target]);
    else if (k === 'attack') { const S = OT.get(target); if (S && confirm(`Attack ${S.name}? They can fight a ladder duel, run (get 1 km away), or ask for a truce. Nothing is at stake but pride and ladder points.`)) wsend(['a', target]); }
    else if (k === 'nation') { const S = OT.get(target); if (S && ctx.openNation) { setLaptop(true); ctx.openNation(S.u); } }
    else if (k === 'ar') { if (chase) wsend(['ar', chase.id, b.dataset.a]); if (b.dataset.a === 'flee') setSail(4); }
    else if (k === 'ap') { if (chase) wsend(['ap', chase.id, +b.dataset.a]); } else if (k === 'ax') { if (chase) wsend(['ax', chase.id]); }
    else if (k === 'anchor') setAnchor(!anchored);
    else if (k === 'inv') { wsend([b.dataset.k === 'finv' ? 'fa' : 'ra', b.dataset.id, +b.dataset.a]); invite = invite.filter(v => v.id !== b.dataset.id); renderMods(); } });
  hud.querySelector('[data-ow="spy"]').addEventListener('touchstart', () => {}, { passive: true });

  /* ================================================================= the loop */
  let FREE = false; try { FREE = localStorage.getItem('owfree') === '1'; } catch (e) {} /* test setting: lets a tester move the ship anywhere on their own screen (positions are not sent) */
  setRefl(Q.refl); const camPos = new THREE.Vector3(ME.x + 160, 120, ME.z + 160), camLook = new THREE.Vector3(ME.x, 0, ME.z); let intro = 1, mapT = 0, lodT = 0, discT = 0, wxT = 0, lapT = 0, night = 0;
  const pend = new Map(), claimedB = new Set(I.log && I.log.bl || []); let slotNow = -1, BOTS = [];
  seaU.uIsl.value = islU; const KRS = new Map(); const tmpV = new THREE.Vector3();
  function lod(t) { const cx = ME.x, cz = ME.z;
    // islands: build the ones in sight, hide the far ones, and free memory if a lot have piled up
    for (const s of SEAW.islandsNear(cx, cz, 4300)) if (!ISL.has(s.id)) queue('i' + s.id, s.x, s.z, () => { try { ISL.set(s.id, buildIsland(s)); } catch (e) { console.warn('island', e); ISL.set(s.id, new THREE.Group()); } });
    for (const [id, g] of ISL) { const s = SEAW.islands[id], d = Math.hypot(s.x - cx, s.z - cz) - s.r; g.visible = d < 4200; if (d > 6500 && ISL.size > 50) { scene.remove(g); g.traverse(o => { if (o.geometry && !hullGeoC.has(o.geometry)) o.geometry.dispose(); }); ISL.delete(id); } }
    for (const p of SEAW.ports) { const d = Math.hypot(p.x - cx, p.z - cz); if (d < 5400 && !PORTG.has(p.i)) queue('p' + p.i, p.x, p.z, () => PORTG.set(p.i, buildPort(p))); const g = PORTG.get(p.i); if (g) g.visible = d < 6000; }
    for (const w of SEAW.wrecks) { const d = Math.hypot(w.x - cx, w.z - cz); if (d < 3000 && !WRG.has(w.id)) queue(w.id, w.x, w.z, () => WRG.set(w.id, buildWreck(w))); const g = WRG.get(w.id); if (g) g.visible = d < 3200; }
    for (const w of SEAW.whales(t)) { const d = Math.hypot(w.x - cx, w.z - cz); if (d < 2800 && !WHG.has(w.id)) queue(w.id, w.x, w.z, () => WHG.set(w.id, buildWhalePod(w))); const g = WHG.get(w.id); if (g) g.g.visible = d < 3000; }
    // the shallows around the nearest islands and harbours (the light green water and the surf)
    const near = [...SEAW.islandsNear(cx, cz, 2600).map(s => [s.x, s.z, s.r]), ...SEAW.ports.filter(p => Math.hypot(p.x - cx, p.z - cz) < 3000).map(p => [p.x, p.z, p.r * 1.1])].sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - a[2] - (Math.hypot(b[0] - cx, b[1] - cz) - b[2])).slice(0, 14);
    for (let i = 0; i < 14; i++) { const s = near[i]; if (s) islU[i].set(s[0], s[1], s[2] * 1.2, 1); else islU[i].set(0, 0, 0, 0); }
    poolNear = SEAW.pools.reduce((b, p) => { const d = Math.hypot(p.x - cx, p.z - cz); return d < p.r * 4 && (!b || d < Math.hypot(b.x - cx, b.z - cz)) ? p : b; }, null);
    if (poolNear) seaU.uPool.value.set(poolNear.x, poolNear.z, poolNear.r, poolNear.cw); else seaU.uPool.value.set(0, 0, 0, 0);
    glowNear = night > .3 ? SEAW.glows.find(g => Math.hypot(g.x - cx, g.z - cz) < g.r * 2.5) : null; if (glowNear) seaU.uGlow.value.set(glowNear.x, glowNear.z, glowNear.r, night); else seaU.uGlow.value.set(0, 0, 0, 0);
    // bottles of the current hour
    const slot = Math.floor(t / SEAW.SLOT); if (slot !== slotNow) { slotNow = slot; for (const g of BOT.values()) scene.remove(g); BOT.clear(); BOTS = SEAW.bottles(slot); }
    for (const b of BOTS) { if (claimedB.has(b.id)) { const g = BOT.get(b.id); if (g) { scene.remove(g); BOT.delete(b.id); } continue; } const p = SEAW.bottleAt(b, t), d = Math.hypot(p.x - cx, p.z - cz); if (d < 900 && !BOT.has(b.id)) BOT.set(b.id, buildBottle(b)); const g = BOT.get(b.id); if (g) g.visible = d < 1100; } }
  /* building an island or a harbour takes a few milliseconds; doing several at once made the picture stutter. They now wait in a queue,
     nearest first, and the game builds them a few at a time between frames (at most about 4 ms of work per frame) */
  const BQ = new Map(); function queue(k, x, z, fn) { if (!BQ.has(k)) BQ.set(k, { x, z, fn }); }
  function runQueue() { if (!BQ.size) return; const t0 = performance.now(); while (BQ.size && performance.now() - t0 < 4) { let bk = null, bd = 1e12; for (const [k, j] of BQ) { const d = (j.x - ME.x) ** 2 + (j.z - ME.z) ** 2; if (d < bd) { bd = d; bk = k; } } const j = BQ.get(bk); BQ.delete(bk); try { j.fn(); } catch (e) { console.warn(e); } } }
  function claims(t) { for (const id of Object.keys(SEAW.DISC)) { if (found.has(id) || (pend.get(id) || 0) > performance.now()) continue; if (SEAW.canClaim(id, ME.x, ME.z, t)) { pend.set(id, performance.now() + 5000); wsend(['d', id]); } }
    for (const b of BOTS) { if (claimedB.has(b.id)) continue; const p = SEAW.bottleAt(b, t); if (Math.hypot(p.x - ME.x, p.z - ME.z) < 40) { claimedB.add(b.id); wsend(['d', b.id]); const g = BOT.get(b.id); if (g) { splash(new THREE.Vector3(p.x, .5, p.z), .5); } } } }
  let last = performance.now();
  function frame(now) { if (!alive) return; raf = requestAnimationFrame(frame); if (document.hidden) { last = now; return; } const dt = Math.min(.05, (now - last) / 1000); last = now; const t = sNow();
    if (laptop) { // the ship rides at anchor while the captain is at the laptop: no drawing, just keep the server up to date
      ME.v *= .9; if (now - lastSend > 2000) { lastSend = now; wsend(['p', +ME.x.toFixed(1), +ME.z.toFixed(1), +ME.yaw.toFixed(3), 0, 1]); }
      if (now - lapT > 1000) { lapT = now; for (const [k, S] of OT) { if (!S.buf.length) continue; const rt = t - 320; sample(S, rt); const d = Math.hypot(S.x - ME.x, S.z - ME.z); if (d < 900 && !lapNear.has(k)) { lapNear.add(k); lapAlert(`⛵ A ship flying ${S.name}'s flag is approaching your anchored ship (${fmtD(d)}).`); } else if (d > 1200) lapNear.delete(k); } renderMods(); } return; }
    T += dt; seaU.uT.value = T; skyU.uT.value = T; spoutM.uniforms.uT.value = T;
    if (qPref === 'auto' && now > autoT) { ft.push(dt); if (ft.length >= 90) { const avg = ft.reduce((a, b) => a + b, 0) / ft.length; ft.length = 0; if (avg > .026 && qName !== 'low') { setQuality(qName === 'high' ? 'medium' : 'low'); setRefl(Q.refl); autoT = now + 4000; msg(`Graphics lowered to ${QN[qName]} to keep it smooth`, '', 1800); } } }
    // weather where you are
    if (now - wxT > 400) { wxT = now; wxTarget(ME.x, ME.z, t); } wxStep(dt); wxApply(); night = wxInfo ? wxInfo.D.night : 0; const dark = clamp(night + (wxInfo ? wxInfo.storm * .6 + wxInfo.fog * .4 : 0), 0, 1);
    // your controls
    let r = 0; if (keys.a || keys.arrowleft) r -= 1; if (keys.d || keys.arrowright) r += 1; if (stick) { r = clamp(stick.dx * 1.3, -1, 1); const want = clamp(stick.thr0 - stick.dy * 1.4, -.3, 1); thr = want; sailI = SAILS.reduce((bi, v, i) => Math.abs(v - thr) < Math.abs(SAILS[bi] - thr) ? i : bi, 0); } rud = r;
    stepMe(dt);
    const sig = `${ME.x.toFixed(0)}|${ME.z.toFixed(0)}|${ME.yaw.toFixed(2)}|${anchored}`; if (!FREE && now - lastSend > (sig !== sentSig ? 250 : 1000)) { lastSend = now; sentSig = sig; wsend(['p', +ME.x.toFixed(1), +ME.z.toFixed(1), +ME.yaw.toFixed(3), +ME.v.toFixed(2), anchored ? 1 : 0]); }
    const hMe = shipY(ME.x, ME.z, T); placeShip(ME, hMe, dt, true); ME.ring.position.set(ME.x, hMe + .3, ME.z); ME.ring.material.opacity = .12 + Math.sin(T * 3) * .05; ME.ring.visible = !root.classList.contains("owphoto");
    if (ME.say) { ME.sayT -= dt; ME.say.position.set(ME.x, hMe + ME.L + 12, ME.z); if (ME.sayT <= 0) { scene.remove(ME.say); ME.say = null; } }
    // other captains
    const rt = t - 320; for (const [k, S] of OT) { if (!S.buf.length) { S.m.visible = false; S.lab.visible = false; S.flagBig.visible = false; continue; } sample(S, rt); const d = Math.hypot(S.x - ME.x, S.z - ME.z); S.m.visible = d < 4000; const h = shipY(S.x, S.z, T); if (S.m.visible) placeShip(S, h, dt, false);
      const showLab = labOn.checked && (d < 1800 || spy) && S.m.visible; S.lab.visible = showLab; S.lab.position.set(S.x, h + S.L + 7 + d * .004, S.z); const ls = 1 + d / 900; S.lab.scale.set(22 * ls, 4.8 * ls, 1);
      S.flagBig.visible = labOn.checked && S.m.visible && d > 150; S.flagBig.position.set(S.x, h + S.L + 13 + d * .008, S.z); const fs = 1 + d / 500; S.flagBig.scale.set(9 * fs, 6 * fs, 1);
      if (S.say) { S.sayT -= dt; S.say.position.set(S.x, h + S.L + 20 + d * .01, S.z); const ss = 1 + d / 900; S.say.scale.set(26 * ss * (S.sayK || 1), 5.7 * ss * (S.sayK || 1), 1); if (S.sayT <= 0) { scene.remove(S.say); S.say = null; } } }
    // pick the nearest ship for the encounter card unless you picked one
    if (!pinned || target == null || !OT.get(target) || !OT.get(target).buf.length) { pinned = false; let best = null, bd = 900; for (const [k, S] of OT) { if (!S.buf.length) continue; const d = Math.hypot(S.x - ME.x, S.z - ME.z); if (HUSH.has(k)) { if (d > 1500) HUSH.delete(k); continue; } if (d < bd) { bd = d; best = k; } } if (best !== target) { target = best; hailOpen = false; } }
    // the world around you
    if (now - lodT > 500) { lodT = now; lod(t); lodX(t); } runQueue(); if (now - discT > 1500) { discT = now; claims(t); }
    // freighters, tankers, fishing boats, schooners and ferries
    let si = 0; const ships = [];
    for (const N of NPCS) { const p = SEAW.npcAt(N.n, t); N.x = p.x; N.z = p.z; N.yaw = p.yaw; N.v = p.v; const d = Math.hypot(p.x - ME.x, p.z - ME.z), vis = d < 3600;
      if (vis && !N.m) { N.m = npcModel(N.n.k, N.n.col); scene.add(N.m); } if (!N.m) continue; N.m.visible = vis; if (!vis) continue; const L = N.m.userData.L, big_ = N.m.userData.big;
      const h = waveH(p.x, p.z, T) * (big_ ? .35 : 1), pw = big_ ? 0 : (waveH(p.x - Math.sin(p.yaw) * L * .4, p.z - Math.cos(p.yaw) * L * .4, T) - waveH(p.x + Math.sin(p.yaw) * L * .4, p.z + Math.cos(p.yaw) * L * .4, T)) / L;
      N.m.position.set(p.x, h, p.z); N.m.rotation.set(pw * .8, p.yaw, Math.sin(T * .6 + N.n.i) * (big_ ? .008 : .03), 'YXZ'); if (N.m.userData.ship) waveFlag(N.m.userData.ship.userData.flag, T + N.n.i, .7);
      if (d < 900) ships.push([p.x, p.z, L * .48, clamp(p.v / 14, .25, .7)]);
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); if (d < 1400 && Math.random() < dt * (big_ ? 9 : 4) * PQ()) { SM.add(p.x + fx * L * .5 + rnd(-2, 2), h + .4, p.z + fz * L * .5 + rnd(-2, 2), fx * 2 + rnd(-2, 2), rnd(1, 3), fz * 2 + rnd(-2, 2), 1.2, big_ ? 3 : 1.5, big_ ? 7 : 3, 1, 1, 1, .6, 8, .3, 3); }
      const fu = N.m.userData.funnel; if (fu && d < 1800 && Math.random() < dt * 6 * PQ()) { tmpV.copy(fu).applyEuler(N.m.rotation).add(N.m.position); SM.add(tmpV.x, tmpV.y, tmpV.z, rnd(-.5, .5), rnd(2, 3.5), rnd(-.5, .5), rnd(4, 7), big_ ? 5 : 2, big_ ? 16 : 7, .32, .32, .34, .5, -.3, .15, 0); }
      if (big_ && d < 420 && T - N.hornAt > 40) { N.hornAt = T; snd('horn', clamp(260 / d, .2, 1)); } }
    // krakens, the ghost ship, whales, volcanoes, wrecks, bottles, lighthouses and waterspouts
    for (const k of SEAW.krakens(t)) { const d = Math.hypot(k.x - ME.x, k.z - ME.z); let K = KRS.get(k.id); if (k.rise > .01 && d < 3000) { if (!K) { K = buildKraken(); KRS.set(k.id, K); } poseKraken(K, k, T); if (Math.random() < dt * 20 * k.rise * PQ()) { const a = rnd(0, 6.283); SM.add(k.x + Math.cos(a) * 30, .5, k.z + Math.sin(a) * 30, rnd(-3, 3), rnd(3, 8), rnd(-3, 3), 1.2, 2, 6, 1, 1, 1, .6, 9, .3, 3); }
        if (d < 170 && k.rise > .5) { if (T - krakT > 9) { krakT = T; big('🦑 THE KRAKEN!<small>Full sail! Get away from it!</small>', 'bad', 2600); snd('boom', .9); snd('thunder', .6); } shake(.35); spinV += Math.sin(T * 3) * dt * .8; ME.v *= Math.pow(.6, dt); } }
      else if (K) K.g.visible = false; }
    { const g = SEAW.ghost(t), d = Math.hypot(g.x - ME.x, g.z - ME.z); if (g.vis && d < 3200) { if (!GH) GH = buildGhost(); GH.g.visible = true; GH.g.position.set(g.x, waveH(g.x, g.z, T) - .3, g.z); GH.g.rotation.y = g.yaw; const op = clamp((d - 110) / 220, 0, 1) * clamp((night - .55) * 4, 0, 1); GH.sh.traverse(o => { if (o.isMesh) o.material.opacity = .38 * op; }); GH.gl.material.opacity = op * .7; if (Math.random() < dt * 12 * op) SM.add(g.x + rnd(-15, 15), rnd(1, 8), g.z + rnd(-15, 15), rnd(-1, 1), rnd(.2, 1), rnd(-1, 1), rnd(3, 5), 8, 20, .5, 1, .8, .25, -.1, .2, 0); } else if (GH) GH.g.visible = false; }
    for (const w of SEAW.whales(t)) { const P = WHG.get(w.id); if (!P || !P.g.visible) continue; P.g.position.set(w.x, 0, w.z); P.g.rotation.y = w.yaw; for (const b of P.list) { const u = b.userData, ph = (T + u.ph * 5) % 30, br = ph < 2.4; b.position.set(u.ox, br ? -2 + Math.sin(ph / 2.4 * Math.PI) * 10 : -1.6 + Math.sin(T * .5 + u.ph) * .4, u.oz); b.rotation.x = br ? (ph / 2.4 - .5) * 1.6 : Math.sin(T * .5 + u.ph) * .06;
        if (br && ph > 2.3 && !u.sp) { u.sp = 1; tmpV.set(u.ox, 0, u.oz).applyEuler(P.g.rotation).add(P.g.position); splash(tmpV.clone(), 1.6, Math.hypot(tmpV.x - ME.x, tmpV.z - ME.z) < 900); } if (!br) u.sp = 0;
        if (((T + u.ph * 3) % 9) < dt * 1.5) { tmpV.set(u.ox, 0, u.oz - 6).applyEuler(P.g.rotation).add(P.g.position); for (let i = 0; i < 18 * PQ(); i++) SM.add(tmpV.x + rnd(-.5, .5), .8, tmpV.z + rnd(-.5, .5), rnd(-1, 1), rnd(8, 13), rnd(-1, 1), 1.4, 1, 3.5, 1, 1, 1, .7, 9, .2, 3); } } }
    for (const [id, g] of ISL) { if (!g.visible) continue; if (g.userData.k === 'volcano' && g.userData.top) { const v = SEAW.islands[id], top = g.userData.top, er = SEAW.erupting(v, t), d = Math.hypot(top.x - ME.x, top.z - ME.z);
        if (Math.random() < dt * (er ? 30 : 8) * PQ()) SM.add(top.x + rnd(-8, 8), top.y + 4, top.z + rnd(-8, 8), rnd(-2, 2) + wind.x * 2, rnd(6, 12), rnd(-2, 2) + wind.y * 2, rnd(8, 14), 12, 50, .22, .2, .2, .65, -.4, .05, 0);
        if (er) { for (let i = 0; i < 6 * PQ(); i++) FX.add(top.x + rnd(-6, 6), top.y + 2, top.z + rnd(-6, 6), rnd(-14, 14), rnd(25, 55), rnd(-14, 14), rnd(1.5, 3), rnd(2, 4), .5, 1, rnd(.3, .6), .1, 1, 18, .1, 1); g.userData.glow.material.opacity = .8 + Math.random() * .2; if (Math.random() < dt * .8) { snd('thunder', clamp(900 / Math.max(200, d), .1, .8)); if (d < 1500) shake(.15); } } else g.userData.glow.material.opacity = .45 + Math.sin(T * 2) * .1; }
      if (g.userData.flame) g.userData.flame.material.opacity = .25 + dark * .75 + Math.sin(T * 9) * .05; }
    for (const g of WRG.values()) if (g.visible) g.userData.glint.material.opacity = .25 + Math.max(0, Math.sin(T * 2.3)) * .75;
    for (const b of BOTS) { const g = BOT.get(b.id); if (!g || !g.visible) continue; const p = SEAW.bottleAt(b, t); g.position.set(p.x, waveH(p.x, p.z, T) + .2, p.z); g.rotation.y = T * .3; g.userData.sp.material.opacity = .4 + Math.max(0, Math.sin(T * 4 + p.x)) * .6; }
    beamM.uniforms.uA.value = clamp(dark * 1.2, 0, 1); for (const bm of beams) bm.rotation.y += dt * .55; for (const m of lampMats) m.opacity = clamp(dark * 1.3, 0, 1); for (const m of NIGHT) m.emissiveIntensity = dark * 1.4;
    // waterspouts in the heart of nearby storms
    { let n = 0; if (wxInfo) for (const s of SEAW.stormList(t)) { if (s.st < .6 || n >= 2) continue; const a = T * .02 + s.i * 2.1, x = s.x + Math.cos(a) * s.r * .25, z = s.z + Math.sin(a) * s.r * .25, d = Math.hypot(x - ME.x, z - ME.z); if (d > 3500) continue; const sp = SPOUTS[n] || (SPOUTS[n] = buildSpout()); sp.visible = true; sp.position.set(x, 0, z); sp.rotation.y = T * .8; const k = (s.st - .6) / .4; sp.scale.set(.6 + k * .5, .7 + k * .5, .6 + k * .5); if (d < 1600 && Math.random() < dt * 30 * PQ()) { const aa = rnd(0, 6.283); SM.add(x + Math.cos(aa) * 30, 1, z + Math.sin(aa) * 30, -Math.sin(aa) * 14, rnd(5, 14), Math.cos(aa) * 14, 1.6, 4, 12, .85, .88, .9, .5, 2, .2, 3); } if (d < 140 && T - (S_spT || 0) > 6) { S_spT = T; big('🌪 Waterspout!', 'bad', 1800); shake(.8); spinV += 1.5; } n++; } for (let i = n; i < SPOUTS.length; i++) SPOUTS[i].visible = false; }
    // foam rings round every ship on the water (for the ocean shader)
    si = 0; shipU[si++].set(ME.x, ME.z, ME.L * .48, clamp(.15 + Math.abs(ME.v) / 22, .15, .7)); for (const [k, S] of OT) { if (si >= MAXS) break; if (!S.buf.length || Math.hypot(S.x - ME.x, S.z - ME.z) > 900) continue; shipU[si++].set(S.x, S.z, S.L * .48, clamp(.15 + Math.abs(S.v) / 22, .15, .7)); }
    for (const s of ships) { if (si >= MAXS) break; shipU[si++].set(s[0], s[1], s[2], s[3]); } for (const f of foams) { f.t += dt; if (si < MAXS && f.t < 2.2) shipU[si++].set(f.x, f.z, f.r * (1 + f.t * .4), .8 * (1 - f.t / 2.2)); } for (let i = foams.length - 1; i >= 0; i--) if (foams[i].t > 2.2) foams.splice(i, 1); for (; si < MAXS; si++) shipU[si].set(0, 0, 0, 0);
    if (buoy) { buoy.position.y = waveH(race.x, race.z, T); buoy.children[2].scale.setScalar(1 + Math.sin(T * 3) * .05); }
    for (const l of flashL) if (l.intensity > 0) { l.intensity *= Math.pow(.0004, dt); if (l.intensity < 5) { l.intensity = 0; l.color.setHex(0xffa04a); } }
    extras(t, dt, now); stepDebris(dt); weatherStep(dt); FX.step(dt, wind); SM.step(dt, wind);
    // camera: behind your ship; Z for the spyglass; C for a view from above
    /* after you drag to look around, the camera swings back behind your ship by itself (2 seconds after you let go), so you never end up looking at your ship from the front */
    if (!look && !spy && now - lookEnd > 2000) { orbit = Math.atan2(Math.sin(orbit), Math.cos(orbit)); const k = 1 - Math.pow(.25, dt); orbit -= orbit * k; pitch -= pitch * k; if (Math.abs(orbit) < .002) orbit = 0; }
    const fy = ME.yaw + orbit, fx = -Math.sin(fy), fz = -Math.cos(fy), portrait = innerWidth < innerHeight; let want, lookAt, fov = portrait ? 66 : 50;
    if (spy) { want = new THREE.Vector3(ME.x - fx * 2, hMe + 9, ME.z - fz * 2); lookAt = new THREE.Vector3(ME.x + fx * 400, hMe + 6 - pitch * 120, ME.z + fz * 400); fov = 13; }
    else if (camMode === 1) { want = new THREE.Vector3(ME.x - fx * 10, 220 * zoom, ME.z - fz * 10 + 1); lookAt = new THREE.Vector3(ME.x, 0, ME.z); }
    else { const d = (portrait ? 48 : 38) * zoom * (ME.L / 11.5 * .5 + .5), hgt = (portrait ? 20 : 15) * zoom + pitch * 30; want = new THREE.Vector3(ME.x - fx * d, Math.max(4, hMe + hgt), ME.z - fz * d); lookAt = new THREE.Vector3(ME.x + fx * 24, 4 + pitch * -6, ME.z + fz * 24); }
    if (Math.abs(cam.fov - fov) > .1) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 6); cam.updateProjectionMatrix(); }
    if (intro > 0) intro = Math.max(0, intro - dt * .35); const kk = intro > 0 ? dt * 1.2 : spy ? 1 : Math.min(1, dt * 3); camPos.lerp(want, kk); camLook.lerp(lookAt, spy ? 1 : Math.min(1, dt * 4)); cam.position.copy(camPos); if (shakeA > .01) { cam.position.x += rnd(-1, 1) * shakeA; cam.position.y += rnd(-1, 1) * shakeA; shakeA *= Math.pow(.02, dt); } cam.lookAt(camLook);
    sky.position.copy(cam.position); sea.position.set(cam.position.x, 0, cam.position.z); /* the water mesh glides with the camera (it used to jump every 40 m) */
    if (now - mapT > 120) { mapT = now; drawMini(t); drawCompass(); hudTick(t); }
    if (renderer) { renderRefl(); if (composer) composer.render(); else renderer.render(scene, cam); } }
  let S_spT = 0, raf = requestAnimationFrame(frame);

  /* ---------- minimap, compass and numbers ---------- */
  function drawMini(t) { const g = mapG, Wd = mapC.width, c = Wd / 2, RR = 2400, k = (Wd / 2 - 8) / RR; g.clearRect(0, 0, Wd, Wd); g.save(); g.beginPath(); g.arc(c, c, Wd / 2 - 2, 0, 7); g.fillStyle = 'rgba(8,24,38,.74)'; g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.18)'; g.stroke(); g.clip();
    const P_ = (x, z) => [c + (x - ME.x) * k, c + (z - ME.z) * k];
    if (wxInfo) for (const s of SEAW.stormList(t)) { if (s.st < .1) continue; const [x, y] = P_(s.x, s.z); const gr = g.createRadialGradient(x, y, 0, x, y, s.r * k); gr.addColorStop(0, `rgba(30,30,45,${.6 * s.st})`); gr.addColorStop(1, 'rgba(30,30,45,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, s.r * k, 0, 7); g.fill(); }
    for (const s of SEAW.islandsNear(ME.x, ME.z, RR + 200)) { const [x, y] = P_(s.x, s.z); g.beginPath(); g.arc(x, y, Math.max(2.5, s.r * k), 0, 7); g.fillStyle = s.k === 'ice' ? '#dff1fa' : s.k === 'volcano' ? '#6a4a3c' : s.k === 'rock' ? '#8a867c' : '#6f8f55'; g.fill(); }
    for (const p of SEAW.ports) { const [x, y] = P_(p.x, p.z); if (Math.abs(x - c) > c + 20 || Math.abs(y - c) > c + 20) continue; g.beginPath(); g.arc(x, y, Math.max(4, p.r * k), 0, 7); g.fillStyle = '#c9b38a'; g.fill(); g.fillStyle = '#fff'; g.font = '600 15px Inter,system-ui,sans-serif'; g.textAlign = 'center'; g.fillText(p.name, x, y - p.r * k - 4); }
    if (poolNear) { const [x, y] = P_(poolNear.x, poolNear.z); g.strokeStyle = 'rgba(160,220,255,.7)'; g.lineWidth = 2; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x, y, poolNear.r * k * (1 - i * .3), T * 2 * poolNear.cw + i, T * 2 * poolNear.cw + i + 4); g.stroke(); } }
    g.fillStyle = 'rgba(190,195,200,.85)'; for (const N of NPCS) { if (!N.m || !N.m.visible) continue; const [x, y] = P_(N.x, N.z); g.save(); g.translate(x, y); g.rotate(-N.yaw); const L = Math.max(3, N.m.userData.L * k); g.fillRect(-1.6, -L / 2, 3.2, L); g.restore(); }
    for (const b of BOTS) { if (claimedB.has(b.id)) continue; const p = SEAW.bottleAt(b, t); if (Math.hypot(p.x - ME.x, p.z - ME.z) > 1200) continue; const [x, y] = P_(p.x, p.z); g.fillStyle = `rgba(190,250,255,${.5 + .5 * Math.sin(T * 5)})`; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    for (const c of CHL) { if (chestTaken.has(c.id) || Math.hypot(c.x - ME.x, c.z - ME.z) > RR) continue; const [x, y] = P_(c.x, c.z); g.fillStyle = `rgba(255,211,107,${.55 + .45 * Math.sin(T * 4)})`; g.fillRect(x - 3, y - 2.5, 6, 5); }
    for (const P of PS) { if (!P.m || !P.m.visible || P.mode === 'sink') continue; const [x, y] = P_(P.x, P.z); if (Math.hypot(x - c, y - c) > c) continue; g.fillStyle = P.mode === 'chase' ? '#ff4a3a' : 'rgba(255,110,90,.8)'; g.font = '14px sans-serif'; g.textAlign = 'center'; g.fillText('☠', x, y + 5); }
    if (race) { const [x, y] = P_(race.x, race.z); g.font = '18px sans-serif'; g.textAlign = 'center'; g.fillText('🏁', clamp(x, 12, Wd - 12), clamp(y, 18, Wd - 6)); }
    const arrow = (x, y, yaw, col, s = 1) => { g.save(); g.translate(x, y); g.rotate(-yaw); g.beginPath(); g.moveTo(0, -9 * s); g.lineTo(6 * s, 7 * s); g.lineTo(0, 3 * s); g.lineTo(-6 * s, 7 * s); g.closePath(); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0a1220'; g.stroke(); g.restore(); };
    for (const [kk, S] of OT) { if (!S.buf.length) continue; const [x, y] = P_(S.x, S.z); arrow(clamp(x, 8, Wd - 8), clamp(y, 8, Wd - 8), S.yaw, FLOT.has(kk) ? '#7cf0a0' : kk === target ? '#ff9d5c' : '#ffffff', .9); }
    arrow(c, c, ME.yaw, '#ffd36b', 1.15); g.restore(); g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '700 14px Inter,system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('N', c, 16); }
  function drawCompass() { const g = compG, Wd = compC.width, Hh = compC.height, head = -(ME.yaw + orbit), span = 2.2; g.clearRect(0, 0, Wd, Hh); const gr = g.createLinearGradient(0, 0, Wd, 0); gr.addColorStop(0, 'rgba(8,14,22,0)'); gr.addColorStop(.12, 'rgba(8,14,22,.62)'); gr.addColorStop(.88, 'rgba(8,14,22,.62)'); gr.addColorStop(1, 'rgba(8,14,22,0)'); g.fillStyle = gr; g.fillRect(0, 0, Wd, Hh);
    const X = b => { let d = ((b - head + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return Math.abs(d) > span / 2 ? null : Wd / 2 + d / span * Wd; };
    g.textAlign = 'center'; for (let i = 0; i < 72; i++) { const b = i / 72 * Math.PI * 2, x = X(b); if (x == null) continue; const major = i % 9 === 0; g.fillStyle = 'rgba(255,255,255,' + (major ? .9 : .35) + ')'; g.fillRect(x - .5, major ? 6 : 9, 1, major ? 10 : 5); if (major) { g.font = '700 15px Inter,system-ui,sans-serif'; g.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i / 9], x, 32); } }
    const mark = (dx, dz, txt, col) => { const x = X(Math.atan2(dx, -dz)); if (x == null) return; g.fillStyle = col; g.font = '600 12px Inter,system-ui,sans-serif'; g.fillText(txt, x, 50); g.beginPath(); g.moveTo(x, 38); g.lineTo(x - 4, 33); g.lineTo(x + 4, 33); g.fill(); };
    for (const p of SEAW.ports) { const d = Math.hypot(p.x - ME.x, p.z - ME.z); if (d < 9000 && d > p.r + 100) mark(p.x - ME.x, p.z - ME.z, `⚓ ${p.name} ${fmtD(d)}`, '#ffe2a0'); }
    for (const f of FAR) mark(f.x - ME.x, f.z - ME.z, `⛵ ${nameK(f.k)} ${fmtD(Math.hypot(f.x - ME.x, f.z - ME.z))}`, FLOT.has(f.k) ? '#7cf0a0' : '#ffffff');
    for (const [k, S] of OT) { if (!S.buf.length) continue; const d = Math.hypot(S.x - ME.x, S.z - ME.z); if (d > 400) mark(S.x - ME.x, S.z - ME.z, `⛵ ${S.name} ${fmtD(d)}`, FLOT.has(k) ? '#7cf0a0' : '#ffffff'); }
    for (const P of PS) if (P.mode === 'chase') mark(P.x - ME.x, P.z - ME.z, `☠ Pirates ${fmtD(Math.hypot(P.x - ME.x, P.z - ME.z))}`, '#ff7a6a');
    if (race) mark(race.x - ME.x, race.z - ME.z, `🏁 ${fmtD(Math.hypot(race.x - ME.x, race.z - ME.z))}`, '#ffd36b');
    g.fillStyle = '#ffd36b'; g.beginPath(); g.moveTo(Wd / 2, 2); g.lineTo(Wd / 2 - 6, -4); g.lineTo(Wd / 2 + 6, -4); g.fill(); g.fillRect(Wd / 2 - 1, 0, 2, 18); }
  function hudTick(t) { const D = wxInfo ? wxInfo.D : null, hh = D ? Math.floor(D.hour) : 12, mm = D ? Math.floor((D.hour % 1) * 60) : 0, st = wxInfo ? wxInfo.storm : 0, fg = wxInfo ? wxInfo.fog : 0;
    const sky_ = st > .6 ? '⛈ Storm' : st > .3 ? '🌧 Squalls' : fg > .45 ? '🌫 Fog' : D && D.night > .6 ? (st > .15 ? '🌙 Cloudy night' : '🌙 Night') : D && D.dusk > .4 ? (D.rising ? '🌅 Dawn' : '🌅 Dusk') : '☀️ Clear';
    const wa = wxInfo ? wxInfo.wind.a : 0, from = bearingTxt(-Math.cos(wa), -Math.sin(wa)); $('owwx').innerHTML = `<span>${sky_}</span><span>🕰 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</span><span>💨 ${wxInfo ? wxInfo.wind.kn + 6 * Math.round(st * 3) : 0} kn from ${from}</span><span title="Real players sailing the open sea right now, you included">⛵ ${SAILORS} captain${SAILORS === 1 ? '' : 's'} at sea</span>`;
    const pos = pointOfSail(ME.yaw), kn = Math.round(Math.abs(ME.v) * 1.94); const rel = wa - Math.atan2(-Math.cos(ME.yaw), -Math.sin(ME.yaw));
    const sb = $('owsail'); if (!sb.firstChild) { sb.innerHTML = `<div class="owspd"><b id="owkn">0</b><small>knots</small></div><div class="owsl"><div class="svsails" id="owpips"></div><div class="owpos" id="owpos"></div></div><div class="owwind" title="Wind direction"><i id="owwa">➜</i><small>wind</small></div><button type="button" class="svbtn sq" data-ow="anchor" id="owanc" aria-label="Drop or raise anchor">⚓</button>${coarse ? '<div class="owsud"><button type="button" class="svbtn sq" data-ow="sup" aria-label="More sail">＋</button><button type="button" class="svbtn sq" data-ow="sdn" aria-label="Less sail">－</button></div>' : ''}`; }
    const setT = (id, v) => { const e = $(id); if (e && e.textContent !== String(v)) e.textContent = v; }; setT('owkn', kn);
    const pips = ['⏪', '⚓', '▮', '▮▮', '▮▮▮'].map((s_, i) => `<i class="${i === sailI && !anchored ? 'on' : ''}">${s_}</i>`).join(''); if ($('owpips').innerHTML !== pips) $('owpips').innerHTML = pips;
    const pt = anchored ? '⚓ At anchor (W to sail)' : sailI <= 1 ? 'Sails furled' : pos[0], pc = 'owpos ' + (anchored ? '' : pos[1]); setT('owpos', pt); if ($('owpos').className !== pc) $('owpos').className = pc;
    $('owwa').style.transform = `rotate(${(-(wa - (Math.atan2(-Math.sin(ME.yaw), -Math.cos(ME.yaw)))) * 180 / Math.PI + 90).toFixed(0)}deg)`; setT('owanc', anchored ? '⛵' : '⚓');
    renderCard(); renderMods(); { const P = nearPir(), fb = $('owfire'), on = !!P && pirOn; if (fb.classList.contains('on') !== on) fb.classList.toggle('on', on); }
    if (race) { const left = Math.max(0, Math.ceil((race.t0 - sNow()) / 1000)), d = Math.hypot(race.x - ME.x, race.z - ME.z), O = OT.get(race.other), od = O && O.buf.length ? Math.hypot(race.x - O.x, race.z - O.z) : null; $('owrace').innerHTML = `<b>🏁 Race</b>${left > 0 ? `<span class="big">${left}</span>` : ''}<span>You: <b>${fmtD(d)}</b></span>${od != null ? `<span>${ctx.esc(O.name)}: <b>${fmtD(od)}</b></span>` : ''}`; $('owrace').classList.add('on'); } else $('owrace').classList.remove('on');
    if (panelK === 'chart' && (mapT | 0) % 2000 < 130) drawChart(); }
  function note(t) { msg(t, 'bad', 3000); }
  function dispose() { cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); removeEventListener('resize', size); try { if (AC) AC.close(); } catch (e) {}
    try { scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose(); m.dispose(); }); }); reflRT && reflRT.dispose(); envCube && envCube.dispose(); pmrem && pmrem.dispose(); composer && composer.dispose && composer.dispose(); renderer && renderer.dispose(); } catch (e) {} }
  $('owpiro').addEventListener('change', e => { pirOn = e.target.checked; try { localStorage.setItem('owpir', pirOn ? '1' : '0'); } catch (er) {} msg(pirOn ? '🏴‍☠️ Pirates are back on the sea' : 'Pirates turned off', '', 1600); });
  $('owlifeo').addEventListener('change', e => { lifeOn = e.target.checked; try { localStorage.setItem('owlife', lifeOn ? '1' : '0'); } catch (er) {} });
  addEventListener('resize', size); setQuality(qName); wxTarget(ME.x, ME.z, sNow()); wxStep(1); wxApply(); updEnv(); lod(sNow()); for (let i = 0; i < 40 && BQ.size; i++) runQueue();
  if (!localStorage.getItem('owhelp')) { setTimeout(() => modal(`<div class="owbottle owhelp"><b>⛵ Welcome to the open sea</b><p>${coarse ? 'Drag on the left side of the screen to steer and set your sails.' : '<b>W</b>/<b>S</b> raise and lower the sails, <b>A</b>/<b>D</b> steer, <b>X</b> drops anchor. Drag to look around, hold <b>Z</b> for the spyglass.'}</p><p>The wind matters: sailing with it on your side is fastest, and you can barely move straight into it. Watch the compass for harbours and other ships.</p><p>Out here you can fish 🎣, find treasure chests near the wrecks, and meet pirates ☠ who will chase you. Outrun them or fire back 💥. A damaged hull slows you down until a harbour repairs it.</p><p>When you meet another nation, tap their ship: hail them, salute, race, sail together, or attack (a ladder duel; they can run or ask for a truce).</p><p>💻 opens your laptop to check on your nation while your ship rides safely at anchor. 📜 tracks the wonders you find: wrecks, whirlpools, krakens, whales, a ghost ship and more.</p><button type="button" data-ow="mclose">Set sail!</button></div>`), 900); try { localStorage.setItem('owhelp', '1'); } catch (e) {} }
  window.__owdbg = { view: (o, p, z) => { orbit = o; pitch = p; zoom = z; }, snap: () => { intro = 0; camPos.set(ME.x + Math.sin(ME.yaw + orbit) * 45, 20, ME.z + Math.cos(ME.yaw + orbit) * 45); camLook.set(ME.x, 2, ME.z); }, setT: v => { T = v; }, scene, cam, ME, THREE, renderer, OT, NPCS, ISL, PORTG, seaU, skyU, WXC, WXT, sunDir, sun, hemi, get composer() { return composer; }, get bloomP() { return bloomP; }, setQuality, setRefl, get reflRT() { return reflRT; }, lod: () => lod(sNow()), KRS, WRG, BOT, WHG, SPOUTS, get GH() { return GH; }, buildGhost, PS, SERP, get CITY() { return CITY; }, CH, hurt, get pod() { return pod; }, startFishing, setRb: v => { rbUntil = T + v; }, forcePod: () => { podNext = -1; }, setWorldT: t => { TOFF = t - (Date.now() + off); }, wxSnap: () => { wxTarget(ME.x, ME.z, sNow()); wxStep(1); wxApply(); updEnv(); lod(sNow()); lodX(sNow()); for (let i = 0; i < 60 && BQ.size; i++) runQueue(); }, aurora, rainbow, photo };
  return { msg: onMsg, reinit: J => { you = J.you; battlesOn = !!J.battles; for (const S of OT.values()) dropShip(S); OT.clear(); FAR = []; target = null; renderCard(); msg('Reconnected', 'gold', 1400); }, note, dispose, laptop: on => setLaptop(on) };
  }
  return { close, laptop: on => { if (W) W.laptop(on); } };
}
function injectCss() { if (document.getElementById('owcss')) return; const s = document.createElement('style'); s.id = 'owcss'; s.textContent = `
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
@media (prefers-reduced-motion:reduce){#svd .svend>div,#svd .svfe,#svd .svcf{animation:none}}
#svd.owd .svtr{top:calc(78px + env(safe-area-inset-top))}
#svd .owtools{position:absolute;top:calc(58px + env(safe-area-inset-top));left:12px;display:flex;flex-direction:column;gap:6px}
#svd .owtools .svbtn{text-align:left}#svd .owtools .svbtn.on{background:rgba(212,166,74,.45);border-color:#ffd36b}
#svd .owcomp{position:absolute;top:max(10px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:min(640px,calc(100% - 420px));pointer-events:none;text-align:center}
#svd #owcomp{width:100%;height:56px;display:block}
#svd .owwx{display:inline-flex;gap:14px;margin-top:4px;padding:5px 14px;border-radius:999px;background:rgba(8,12,18,.55);font-size:13px;font-weight:600;backdrop-filter:blur(6px);white-space:nowrap}
#svd #owmap{width:180px;height:180px;border-radius:50%}
#svd .owsail{position:absolute;left:14px;bottom:calc(16px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:16px;background:rgba(8,12,18,.62);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(8px)}
#svd .owspd{text-align:center;min-width:52px}#svd .owspd b{display:block;font-size:30px;line-height:1;font-variant-numeric:tabular-nums}#svd .owspd small,#svd .owwind small{font-size:11px;color:#a9b4c0}
#svd .owsl .svsails{display:flex;gap:4px}#svd .owsl .svsails i{font-style:normal;padding:3px 7px;border-radius:6px;background:rgba(255,255,255,.07);font-size:12px;color:#9aa6b2}#svd .owsl .svsails i.on{background:#d4a64a;color:#111}
#svd .owpos{font-size:12.5px;margin-top:6px;font-weight:700;color:#cfd8e2}#svd .owpos.best{color:#7cf0a0}#svd .owpos.good{color:#bff0a0}#svd .owpos.bad{color:#ff8a7a}
#svd .owwind{text-align:center}#svd .owwind i{display:block;font-style:normal;font-size:24px;color:#9fd8ff;transition:transform .3s}
#svd .owcard{position:absolute;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translate(-50%,20px);width:min(600px,calc(100% - 500px));min-width:340px;padding:14px 16px;border-radius:18px;background:rgba(8,12,18,.78);border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(10px);opacity:0;pointer-events:none;transition:opacity .2s,transform .2s}
#svd .owcard.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
#svd .owwho{display:flex;gap:12px;align-items:center;margin-right:28px}#svd .owflag{width:66px;height:44px;border-radius:5px;object-fit:cover;box-shadow:0 2px 10px rgba(0,0,0,.5);background:#334}
#svd .owwho b{font-size:17px;display:block}#svd .owwho small{color:#a9b4c0;font-size:12.5px}#svd .owwho em{display:block;font-style:normal;font-size:12.5px;color:#ffd36b;margin-top:2px}#svd .owwho em.g{color:#7cf0a0}
#svd .owacts{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}#svd .owacts button,#svd .owm button,#svd .owph button,#svd .owbottle button{height:36px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#fff;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}
#svd .owacts button:hover:not(:disabled),#svd .owm button:hover,#svd .owph button:hover{background:rgba(255,255,255,.16)}#svd .owacts button:disabled{opacity:.35;cursor:default}
#svd button.red{background:rgba(214,60,48,.55)!important;border-color:rgba(255,120,100,.5)!important}
#svd .owph{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}#svd .owph button{height:32px;font-weight:600;background:rgba(212,166,74,.2)}
#svd .owhint{display:block;margin-top:8px;color:#8b98a5;font-size:12px}
#svd .owx{position:absolute;top:8px;right:8px;width:30px;height:30px;border-radius:50%;border:0;background:rgba(255,255,255,.08);color:#fff;cursor:pointer;font-size:14px}
#svd .owmods{position:absolute;left:50%;top:calc(130px + env(safe-area-inset-top));transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;width:min(520px,calc(100% - 24px))}
#svd .owm{padding:14px 16px;border-radius:16px;background:rgba(8,12,18,.86);border:1px solid rgba(255,211,107,.45);backdrop-filter:blur(10px);animation:owin .25s ease-out}#svd .owm.bad{border-color:rgba(255,100,80,.7);box-shadow:0 0 30px rgba(255,60,40,.25)}
#svd .owm b{font-size:16px}#svd .owm p{margin:6px 0 10px;color:#c9d2dc;font-size:13.5px;line-height:1.4}#svd .owm>div{display:flex;flex-wrap:wrap;gap:6px}#svd .owm.slim{font-size:14px;padding:10px 14px}#svd .owm.slim b{font-size:14px}#svd .owm.slim button{height:28px;margin-left:8px}
#svd .owbar{display:block;height:6px;border-radius:6px;background:rgba(255,255,255,.12);margin-top:8px;overflow:hidden}#svd .owbar s{display:block;height:100%;background:linear-gradient(90deg,#ff6a4a,#ffd36b,#7cf0a0);text-decoration:none;transition:width .3s}
@keyframes owin{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
#svd .owrace{position:absolute;right:14px;bottom:calc(16px + env(safe-area-inset-bottom));display:none;gap:12px;align-items:center;padding:10px 14px;border-radius:14px;background:rgba(8,12,18,.72);border:1px solid rgba(255,211,107,.5)}#svd .owrace.on{display:flex}#svd .owrace .big{font-size:28px;font-weight:900;color:#ffd36b}
#svd .owpan{position:absolute;inset:max(20px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left));margin:auto;max-width:980px;max-height:calc(100% - 40px);overflow:auto;padding:18px;border-radius:20px;background:rgba(6,12,20,.94);border:1px solid rgba(255,255,255,.12);display:none;z-index:5}
#svd .owpan.on{display:block}#svd .owph2{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;position:relative}#svd .owph2 b{font-size:20px}#svd .owph2 .owx{position:static}
#svd #owchart{width:100%;max-width:900px;aspect-ratio:1;display:block;margin:0 auto;border-radius:12px}
#svd .owleg{display:flex;flex-wrap:wrap;gap:14px;justify-content:center;margin-top:10px;font-size:12.5px;color:#c9d2dc}#svd .owleg i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px}
#svd .owstats{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin-bottom:14px}#svd .owstats div{padding:10px;border-radius:12px;background:rgba(255,255,255,.05);text-align:center}#svd .owstats b{display:block;font-size:22px}#svd .owstats small{color:#a9b4c0}
#svd .owdisc{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px}#svd .owdisc div{display:grid;grid-template-columns:30px 1fr;gap:0 8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.035);opacity:.6}#svd .owdisc div.f{opacity:1;background:rgba(212,166,74,.14)}
#svd .owdisc span{grid-row:span 2;font-size:22px;align-self:center}#svd .owdisc b{font-size:13.5px}#svd .owdisc small{font-size:11.5px;color:#a9b4c0}#svd .owtip{color:#a9b4c0;font-size:13px;margin-top:12px}
#svd .owmod{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.35);z-index:6}#svd .owmod.on{display:flex}
#svd .owbottle{max-width:440px;margin:16px;padding:22px;border-radius:18px;background:linear-gradient(160deg,#f4e7c6,#e3cf9f);color:#3a2a14;box-shadow:0 20px 60px rgba(0,0,0,.6);text-align:center}#svd .owbottle b{font-size:20px;font-family:Cinzel,Georgia,serif}#svd .owbottle p{font-size:16px;line-height:1.5;font-family:Georgia,serif;margin:12px 0}
#svd .owbottle button{background:#3a2a14!important;color:#f4e7c6!important;margin-top:10px}#svd .owbottle small{display:block;opacity:.7}#svd .owbottle .owph button{background:rgba(58,42,20,.85)!important}
#svd .owhelp{text-align:left;max-width:520px}#svd .owhelp p{font-size:14.5px;font-family:inherit}
#svd .svbig small{display:block;font-family:Inter,system-ui,sans-serif;font-size:17px;font-weight:600;margin-top:8px;opacity:.9}#svd .svbig span{color:#ffd36b}
body.owlap #owlapbar{position:fixed;left:50%;top:max(10px,env(safe-area-inset-top));transform:translateX(-50%);z-index:9500;display:flex;align-items:center;gap:12px;padding:8px 10px 8px 16px;border-radius:999px;background:rgba(10,24,40,.94);color:#e6eef6;border:1px solid rgba(255,211,107,.6);box-shadow:0 10px 30px rgba(0,0,0,.45);font:600 13.5px Inter,system-ui,sans-serif;max-width:calc(100% - 24px)}
body.owlap #owlapbar .owlb1{color:#ffd36b;white-space:nowrap}body.owlap #owlapbar .owlb2{color:#c9d2dc;font-weight:500;overflow:hidden;text-overflow:ellipsis}
body.owlap #owlapbar button{height:34px;padding:0 14px;border-radius:999px;border:0;background:#d4a64a;color:#111;font:inherit;font-weight:800;cursor:pointer;white-space:nowrap}
body.owlap #owlapbar.flash{animation:owfl 1.2s 2}@keyframes owfl{50%{box-shadow:0 0 0 6px rgba(255,211,107,.55)}}
@media (max-width:1100px){#svd .owcomp{width:min(520px,calc(100% - 260px))}#svd .owcard{width:calc(100% - 300px)}}
@media (max-width:820px){#svd .owcomp{top:calc(52px + env(safe-area-inset-top));width:calc(100% - 20px)}#svd .owwx{font-size:11.5px;gap:8px}#svd.owd .svtr{top:calc(140px + env(safe-area-inset-top))}#svd #owmap{width:104px;height:104px}
 #svd .owtools{top:calc(140px + env(safe-area-inset-top));left:8px}#svd .owtools .svbtn span{display:none}#svd .owtools .svbtn{width:40px;padding:0;text-align:center}
 #svd .owcard{width:calc(100% - 20px);min-width:0;bottom:calc(92px + env(safe-area-inset-bottom));padding:12px}#svd .owacts button{height:34px;padding:0 9px;font-size:12.5px}#svd .owflag{width:52px;height:35px}
 #svd .owsail{left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));justify-content:space-between;padding:8px 12px}#svd .owspd b{font-size:24px}
 #svd .owmods{top:calc(140px + env(safe-area-inset-top))}#svd .owrace{bottom:calc(170px + env(safe-area-inset-bottom))}body.owlap #owlapbar .owlb2{display:none}}

#svd .svtl{z-index:8}#svd .svqm{z-index:9;top:50px;min-width:260px}#svd .owtools{z-index:4}
#svd .owmore{display:contents}#svd .owmoreb{display:none}#svd .owfire{display:none;background:rgba(214,60,48,.6);border-color:#ff8a7a}#svd .owfire.on{display:block;animation:owfl 1.2s infinite}
#svd .owphotob{display:none;position:absolute;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);gap:10px;z-index:7}
#svd.owphoto .owphotob{display:flex}#svd.owphoto .svtl,#svd.owphoto .owtools,#svd.owphoto .owcomp,#svd.owphoto .svtr,#svd.owphoto .owsail,#svd.owphoto .owcard,#svd.owphoto .owmods,#svd.owphoto .svkeys,#svd.owphoto .owrace,#svd.owphoto .svmsg{display:none!important}
#svd .owsud{display:flex;flex-direction:column;gap:6px}#svd .owsud .svbtn{width:44px;height:40px;font-size:20px;padding:0}
@media (max-width:820px){#svd .owmoreb{display:block}#svd .owmore{display:none;flex-direction:column;gap:6px}#svd .owmore.on{display:flex}#svd .owtools .svbtn{height:42px;width:44px}
 #svd .svqm{position:fixed;left:8px;right:8px;top:calc(56px + env(safe-area-inset-top));max-height:70vh;overflow:auto}}
@media (pointer:coarse){#svd .owtools .svbtn{min-height:44px;min-width:44px}#svd .svtl .svbtn{min-height:42px}#svd .owacts button{min-height:40px}}
#svd .owchb{position:relative}#svd .owchb i{display:none;position:absolute;top:-5px;right:-5px;min-width:17px;height:17px;border-radius:9px;background:#ff4a3a;color:#fff;font:700 10.5px/17px system-ui;font-style:normal;text-align:center;padding:0 4px}
#svd .owchat{position:absolute;left:12px;bottom:calc(110px + env(safe-area-inset-bottom));width:min(380px,calc(100% - 24px));max-height:46vh;display:none;flex-direction:column;background:rgba(8,14,24,.88);border:1px solid rgba(255,255,255,.14);border-radius:14px;z-index:7;backdrop-filter:blur(6px);box-shadow:0 10px 30px rgba(0,0,0,.45)}
#svd .owchat.on{display:flex}#svd .owchh{display:flex;gap:6px;padding:8px;border-bottom:1px solid rgba(255,255,255,.1)}#svd .owchh button{flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#cfd9e4;border-radius:9px;padding:6px 4px;font:600 12px system-ui;cursor:pointer}#svd .owchh button.on{background:rgba(243,207,108,.2);border-color:#f3cf6c;color:#fff3d2}#svd .owchh .owchx{flex:0 0 34px}
#svd .owchl{flex:1;overflow:auto;padding:8px 10px;display:flex;flex-direction:column;gap:5px;min-height:120px;font:13px/1.35 system-ui;color:#e8eef5}#svd .owchm b{color:#f3cf6c;cursor:pointer}#svd .owchm.me b{color:#7fe0ff}#svd .owchm small{color:#8796a8;margin-left:6px;font-size:10.5px}#svd .owche{color:#8796a8;font-size:12.5px;margin:auto 0;text-align:center}
#svd .owchf{display:flex;gap:6px;padding:8px;border-top:1px solid rgba(255,255,255,.1)}#svd .owchf input{flex:1;min-width:0;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:9px;color:#fff;padding:9px 10px;font:14px system-ui}#svd .owchf button{background:#f3cf6c;color:#1a1204;border:0;border-radius:9px;padding:0 14px;font:700 13px system-ui;cursor:pointer}
@media (max-width:820px){#svd .owchat{left:8px;right:8px;width:auto;bottom:calc(150px + env(safe-area-inset-bottom));max-height:42vh}#svd .owchf input{font-size:16px}}
`; document.head.appendChild(s); }
