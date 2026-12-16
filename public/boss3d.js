/* World Powers: WORLD BOSS 3D sea battle, version 2 (Dec 14, owner).
   Loaded only when a player presses "Join the battle". Each nation sails its own ship flying its flag, fires at the boss,
   and dodges the boss's attacks (a red circle on the water shows where each one will land). Ships near an ally slowly repair.
   The server decides damage, health, prizes and where the boss strikes; this file only draws and steers.
   Graphics: a Gerstner-wave ocean with detail ripples, sky reflections and (on High) real reflections of the ships; a sky with
   moving clouds, sun or moon and stars; rain, lightning and fog; textured smoke, fire and spray; bloom on High.
   Quality drops by itself if a device struggles (High → Medium → Low), and players can pick it in ⚙. */
import * as THREE from '/vendor/three-170.min.js';

let R = null;
export function open(ctx) { if (R) { R.focus(); return; } try { R = arena(ctx); } catch (e) { console.error(e); R = null; throw e; } }
export function isOpen() { return !!R; }
export function _dbg() { return R && R.dbg; }

const XW = 70, Z0 = 58, ZD = 75; // the ships' box: x -1..1 → ±70, y 0..1 → 58..133 from the boss
const toW = (x, y) => [x * XW, Z0 + y * ZD];
// weather: sun height (degrees) and colours. The boss kind adds its own accent light.
const WX = {
  clear: { n: '☀️ Clear', el: 38, az: -30, zen: '#2f6fc4', hor: '#b9d6ee', gnd: '#5f7f96', sun: '#fff4e0', si: 3.2, amb: .85, cov: .32, cd: '#8a97a8', cl: '#ffffff', fog: '#a9c4da', fn: 260, ff: 1300, deep: '#062a44', shal: '#13627a', amp: 1, wind: 7, rain: 0, bolt: 0, stars: 0, exp: 1 },
  sunset: { n: '🌅 Sunset', el: 5.5, az: -12, zen: '#24355f', hor: '#f08a4b', gnd: '#3a2c33', sun: '#ffb070', si: 2.6, amb: .7, cov: .45, cd: '#5b3a4a', cl: '#ffc8a0', fog: '#c27a62', fn: 200, ff: 1100, deep: '#0b2233', shal: '#21505f', amp: 1.05, wind: 8, rain: 0, bolt: 0, stars: 0, exp: 1.05 },
  storm: { n: '⛈ Storm', el: 22, az: 25, zen: '#262c35', hor: '#5d6670', gnd: '#20252b', sun: '#c9d3de', si: .8, amb: .75, cov: .96, cd: '#22272e', cl: '#7c8692', fog: '#4c555e', fn: 90, ff: 620, deep: '#06161f', shal: '#1d3f48', amp: 1.6, wind: 15, rain: 1, bolt: 1, stars: 0, exp: 1.25 },
  fog: { n: '🌫 Fog', el: 18, az: -40, zen: '#7d8b97', hor: '#b7c0c6', gnd: '#6f7a82', sun: '#f2efe6', si: 1.2, amb: .95, cov: .75, cd: '#8d979f', cl: '#d6dbdf', fog: '#a8b1b7', fn: 25, ff: 340, deep: '#0c2733', shal: '#2c5662', amp: .75, wind: 4, rain: 0, bolt: 0, stars: 0, exp: 1.1 },
  night: { n: '🌙 Night', el: 32, az: 20, zen: '#030814', hor: '#16263d', gnd: '#05080d', sun: '#b9cdf2', si: .7, amb: .55, cov: .35, cd: '#0b111c', cl: '#3a4a64', fog: '#0d1a2b', fn: 160, ff: 900, deep: '#020a12', shal: '#0b2a3a', amp: 1, wind: 7, rain: 0, bolt: 0, stars: 1, exp: 1.5, moon: 1 } };
const QUAL = { high: { pr: 2, seg: 300, refl: true, bloom: true, part: 1, rain: 2600 }, medium: { pr: 1.5, seg: 200, refl: false, bloom: false, part: .7, rain: 1500 }, low: { pr: 1, seg: 120, refl: false, bloom: false, part: .45, rain: 700 } };
const QN = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' };

function arena(ctx) {
  const coarse = matchMedia('(pointer:coarse)').matches, reduced = matchMedia('(prefers-reduced-motion:reduce)').matches, dpr = devicePixelRatio || 1;
  let V = ctx.view() || {}; const kind = ['armada', 'rogue', 'kraken'].includes(V.k) ? V.k : 'armada', W0 = WX[V.wx] || WX.sunset;
  let alive = true, raf = 0, last = performance.now(), T = 0, off = 0; const sNow = () => Date.now() + off;
  let qPref = 'auto'; try { qPref = localStorage.getItem('b3q') || 'auto'; } catch (e) {} if (!QN[qPref]) qPref = 'auto';
  let qName = qPref === 'auto' ? (coarse || dpr > 2.5 ? 'medium' : 'high') : qPref, Q = QUAL[qName];
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ================= page ================= */
  injectCss();
  const root = document.createElement('div'); root.id = 'b3d'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'World boss battle');
  root.innerHTML = `<canvas class="b3c" aria-hidden="true"></canvas>
  <div class="b3load"><div class="b3spin"></div><b>Sailing to the battle…</b><small>${W0.n}</small></div>
  <div class="b3top"><div class="b3name"><span class="b3ic">${V.ic || '🏴‍☠️'}</span><b>${ctx.esc(V.n || 'World boss')}</b><span class="b3time" id="b3time"></span></div>
   <div class="b3hp" role="progressbar" aria-label="Boss health" aria-valuemin="0" aria-valuemax="100"><i class="b3hpl"></i><i class="b3hpf"></i><s style="left:25%"></s><s style="left:50%"></s><s style="left:75%"></s><span id="b3hpt"></span></div>
   <div class="b3sub" id="b3sub"></div></div>
  <div class="b3tl"><button class="b3btn" type="button" data-b3="leave" aria-label="Take a break from the battle">⏸ Take a break</button><button class="b3btn sq" type="button" data-b3="mute" aria-label="Sound on or off">🔊</button><button class="b3btn sq" type="button" data-b3="q" aria-label="Graphics quality">⚙</button>
   <div class="b3qm" id="b3qm" role="menu">${Object.entries(QN).map(([k, n]) => `<button type="button" role="menuitemradio" data-b3="qset" data-q="${k}">${n}${k === 'auto' ? ' <small>(recommended)</small>' : k === 'high' ? ' <small>reflections + glow</small>' : k === 'low' ? ' <small>fastest</small>' : ''}</button>`).join('')}</div></div>
  <div class="b3board" id="b3board" aria-label="Top attackers"></div>
  <div class="b3me"><div class="b3hull"><span>Hull</span><div><i id="b3hullf"></i></div><b id="b3hullt">100</b></div><div class="b3stats" id="b3stats">Damage 0</div></div>
  <div class="b3fire"><button type="button" class="b3fb" data-b3="fire" aria-label="Fire the cannons"><i id="b3ring"></i><span>FIRE</span></button>
   <label class="b3auto"><input type="checkbox" id="b3auto"> Auto-fire</label><div class="b3keys">${coarse ? 'Drag on the left to steer' : 'WASD / arrows to steer · Space to fire · F auto-fire'}</div></div>
  <div class="b3msg" id="b3msg" aria-live="polite"></div>
  <div class="b3stick" id="b3stick"><i></i></div>
  <div class="b3help" id="b3help"><div><b>⚓ Sea battle</b><p>${coarse ? 'Drag anywhere on the left half to steer your ship.' : 'Steer with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or the arrow keys.'} Fire with ${coarse ? 'the Fire button' : '<kbd>Space</kbd> or the Fire button'}, or switch on Auto-fire. Critical hits (double damage) are pure luck: about 1 shot in 10.</p>
   <p><span class="b3red">Red circles</span> show where the boss will strike next: sail out of them before they fill up! If your hull breaks, your ship sinks and comes back after a short repair.</p><p>💚 Sail close to an ally to repair each other. Every shot costs a few troops.</p><p>⏸ Need a break? Your ship and your damage are kept: come back from the banner any time before the boss is beaten.</p><button type="button" data-b3="help">Let's go!</button></div></div>
  <div class="b3end" id="b3end"></div>`;
  document.body.appendChild(root); document.body.classList.add('b3on');
  // phones: steering with one finger while tapping Fire with another looked like a pinch, and double-tapping Fire zoomed the page. The page can't zoom while the battle is open.
  const vp = document.querySelector('meta[name=viewport]'), vp0 = vp ? vp.getAttribute('content') : null; if (vp) vp.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');
  const noZoom = e => { e.preventDefault(); }, noMulti = e => { if (e.touches && e.touches.length > 1) e.preventDefault(); };
  document.addEventListener('gesturestart', noZoom, { passive: false }); document.addEventListener('gesturechange', noZoom, { passive: false }); document.addEventListener('dblclick', noZoom, { passive: false }); document.addEventListener('touchmove', noMulti, { passive: false });
  root.addEventListener('touchmove', e => { if (!e.target.closest('.b3qm,.b3help>div,.b3end>div')) e.preventDefault(); }, { passive: false });
  const fb0 = root.querySelector('[data-b3="fire"]'); // one tap, one shot, straight away (no double-tap zoom)
  fb0.addEventListener('touchstart', e => { e.preventDefault(); fire(); }, { passive: false }); fb0.addEventListener('touchend', e => { e.preventDefault(); }, { passive: false });
  const $ = id => root.querySelector('#' + id), cv = root.querySelector('.b3c');
  let muted = false; try { muted = localStorage.getItem('b3mute') === '1'; } catch (e) {} root.querySelector('[data-b3="mute"]').textContent = muted ? '🔇' : '🔊';
  try { if (localStorage.getItem('b3help') === '1') $('b3help').remove(); } catch (e) {}
  const markQ = () => root.querySelectorAll('[data-b3="qset"]').forEach(b => b.classList.toggle('on', b.dataset.q === qPref));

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
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(52, 1, .5, 2600); cam.layers.enable(1);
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
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 48, 24), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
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
    uFogC: { value: C(W0.fog) }, uFN: { value: W0.fn }, uFF: { value: W0.ff }, uShips: { value: shipU }, uChop: { value: W0.amp }, uAmp: { value: AMPSUM }, uSpec: { value: W0.moon ? .22 : W0 === WX.storm ? .35 : W0 === WX.fog ? .45 : 1 }, uFlash: { value: 0 } };
  const WAVE_GLSL = `uniform float uT;uniform vec4 uW[8];uniform vec2 uWc[8];
   vec3 gerst(vec2 p,out vec3 N){vec3 o=vec3(p.x,0.,p.y);vec3 t=vec3(1,0,0),b=vec3(0,0,1);for(int i=0;i<8;i++){vec4 w=uW[i];float f=w.z*(dot(w.xy,p))-w.z*uWc[i].x*uT*.6+uWc[i].y;float s=sin(f),c=cos(f);float qa=w.w;
    o.x+=w.x*qa*c*.85;o.z+=w.y*qa*c*.85;o.y+=qa*s;float wa=w.z*qa;t+=vec3(-w.x*w.x*wa*s*.85,w.x*wa*c,-w.x*w.y*wa*s*.85);b+=vec3(-w.x*w.y*wa*s*.85,w.y*wa*c,-w.y*w.y*wa*s*.85);}N=normalize(cross(b,t));return o;}`;
  const seaMat = new THREE.ShaderMaterial({ uniforms: seaU, fog: false,
    vertexShader: WAVE_GLSL + `uniform mat4 uTM;varying vec3 vW;varying vec3 vN;varying float vH;varying vec4 vR;
     void main(){vec4 w0=modelMatrix*vec4(position,1.);vec3 N;vec3 w=gerst(w0.xz,N);vW=w;vN=N;vH=w.y;vR=uTM*vec4(w,1.);gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: `uniform float uT;uniform sampler2D uN,uRefl;uniform samplerCube uEnv;uniform float uHasEnv,uUseRefl,uFN,uFF,uChop,uFlash,uAmp,uSpec;uniform vec3 uDeep,uShal,uSunD,uSunC,uHor,uFogC;uniform vec4 uShips[${MAXS}];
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
      c=mix(c,vec3(.9,.94,.97)*(.5+.4*min(1.,length(uSunC))),clamp(foam,0.,1.)*.75);c+=vec3(.6,.65,.8)*uFlash*.4*F;
      float fg=smoothstep(uFN,uFF,dist);c=mix(c,uFogC,fg);gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
  let sea = null; function buildSea() { if (sea) { scene.remove(sea); sea.geometry.dispose(); } const g = new THREE.PlaneGeometry(1800, 1800, Q.seg, Q.seg); g.rotateX(-Math.PI / 2);
    // pack vertices closer near the middle (where the ships are) and wider far away
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z) / 900, k = r < 1e-6 ? 1 : Math.pow(r, 1.7) / r; p.setX(i, x * k); p.setZ(i, z * k); } g.computeBoundingSphere(); g.boundingSphere.radius = 3000;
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

  /* ================= the boss ================= */
  const boss = new THREE.Group(); scene.add(boss); const bossMats = [], fireAnchors = [], extras = { escorts: [], rings: [], tent: [] };
  const regMats = o => o.traverse(m => { if (m.isMesh && m.material && !Array.isArray(m.material) && m.material.emissive && !bossMats.includes(m.material)) { m.material = m.material.clone(); bossMats.push(m.material); m.material.userData.e0 = m.material.emissive.clone(); m.material.userData.ei = m.material.emissiveIntensity; } });
  let bossHitPts, bossGuns = [];
  if (kind === 'armada') { const sk = clothTex(null, { base: '#1d1b1a', skull: '#ece6da', torn: 1 }), sk2 = clothTex(null, { base: '#24211f', torn: 1 }), jr = clothTex(null, { base: '#0c0c0c', skull: '#ffffff' });
    const s = makeShip({ L: 50, hullTex: plankTex({ wood: '#3a2618', band: '#5e1414', bottom: '#151110', rail: '#24170e', gold: '#c99a3e', ports: 11 }), mainTex: sk, sailTex: sk2, flagTex: jr, masts: 3, guns: 10, lampCol: 0xff6a3a }); s.rotation.y = -Math.PI / 2 + .62; boss.add(s); regMats(s); extras.flag = s; bossGuns = s.userData.guns.filter((g, i) => i < 10);
    for (let i = 0; i < 4; i++) { const e = makeShip({ L: 17, hullTex: plankTex({ wood: '#3e2a1a', band: '#3a0f0f', bottom: '#151110', rail: '#24170e', gold: '#a8823a', ports: 5 }), mainTex: clothTex(null, { base: '#22201e', skull: '#ddd', torn: 1 }), sailTex: sk2, flagTex: jr, masts: 2, guns: 4, lampCol: 0xff6a3a }); scene.add(e); extras.escorts.push({ m: e, a: i * Math.PI / 2 + .4, r: 50 + i % 2 * 12 }); }
    bossHitPts = () => new THREE.Vector3(rnd(-17, 17), rnd(2, 10), rnd(-2, 5)); for (let i = 0; i < 10; i++) fireAnchors.push(new THREE.Vector3(rnd(-18, 18), rnd(4, 9), rnd(-3, 4))); }
  else if (kind === 'rogue') { const panel = (() => { const c = mkCanvas(512, 512), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.strokeStyle = '#ff2a2a'; g.lineWidth = 3; for (let i = 0; i < 40; i++) { g.beginPath(); let x = rnd(0, 512), y = rnd(0, 512); g.moveTo(x, y); for (let k = 0; k < 4; k++) { if (Math.random() < .5) x += rnd(-120, 120); else y += rnd(-120, 120); g.lineTo(x, y); } g.stroke(); } for (let i = 0; i < 90; i++) { g.fillStyle = Math.random() < .2 ? '#36e8ff' : '#ff3a3a'; g.fillRect(rnd(0, 512), rnd(0, 512), 4, 4); } return tex(c); })();
    const metal = new THREE.MeshPhysicalMaterial({ color: 0x23272d, metalness: .95, roughness: .28, clearcoat: .6, emissive: 0xffffff, emissiveMap: panel, emissiveIntensity: 1.6, flatShading: true });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(11, 1), metal); boss.add(core); const plates = new THREE.Mesh(new THREE.OctahedronGeometry(14, 0), new THREE.MeshPhysicalMaterial({ color: 0x343a42, metalness: .95, roughness: .35, clearcoat: .4, flatShading: true, emissive: 0x000000 })); plates.scale.set(1.45, .5, 1.45); boss.add(plates);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(4.2, 32, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, .5, .4) })); eye.position.set(0, 0, 10.6); boss.add(eye); extras.eye = eye;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#ff3030'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); glow.scale.set(28, 28, 1); glow.position.copy(eye.position); boss.add(glow); extras.glow = glow;
    for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(20 + i * 4.6, .42, 10, 120), new THREE.MeshBasicMaterial({ color: i === 1 ? new THREE.Color(3, .4, .3) : new THREE.Color(.4, 2.2, 2.8) })); r.rotation.x = Math.PI / 2 + i * .35; boss.add(r); extras.rings.push(r); }
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(1.6, 10, 6), plates.material); const a = i / 6 * 6.283; sp.position.set(Math.cos(a) * 18, 0, Math.sin(a) * 18); sp.lookAt(Math.cos(a) * 40, 0, Math.sin(a) * 40); sp.rotateX(Math.PI / 2); boss.add(sp); }
    extras.drones = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1.4), new THREE.MeshStandardMaterial({ color: 0x1e2229, emissive: 0xff2020, emissiveIntensity: 1.5, metalness: .8, roughness: .3 }), 26); extras.drones.frustumCulled = false; scene.add(extras.drones);
    const red = new THREE.PointLight(0xff3030, 2400, 170, 1.5); red.position.set(0, 0, 20); boss.add(red); boss.position.y = 22; regMats(boss);
    bossHitPts = () => new THREE.Vector3().randomDirection().multiplyScalar(rnd(7, 14)); for (let i = 0; i < 10; i++) fireAnchors.push(new THREE.Vector3().randomDirection().multiplyScalar(12)); }
  else { const skinTex = (() => { const c = mkCanvas(512, 512), g = c.getContext('2d'); g.fillStyle = '#7a2a44'; g.fillRect(0, 0, 512, 512); noiseFill(g, 512, 512, 90, [1, .5, .7]); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rnd(150, 220)},${rnd(60, 110)},${rnd(80, 130)},${rnd(.25, .6)})`; g.beginPath(); g.arc(rnd(0, 512), rnd(0, 512), rnd(2, 12), 0, 7); g.fill(); } return tex(c); })();
    const skin = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: skinTex, roughness: .38, metalness: 0, clearcoat: 1, clearcoatRoughness: .18, sheen: .4, sheenColor: new THREE.Color(0xff9ab8), emissive: 0x1a0410 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 36), skin); head.scale.set(1, 1.55, .95); head.position.y = 10; boss.add(head);
    const mant = new THREE.Mesh(new THREE.SphereGeometry(9, 36, 24, 0, 6.283, 0, 1.6), skin); mant.position.set(0, 22, -2); mant.rotation.x = -.35; boss.add(mant);
    for (const s of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(2.6, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, .4) })); e.position.set(s * 5.5, 12, 8.2); boss.add(e); const pu = new THREE.Mesh(new THREE.BoxGeometry(.7, 3.2, .6), new THREE.MeshBasicMaterial({ color: 0x110800 })); pu.position.set(s * 5.5, 12, 10.6); boss.add(pu);
      const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#ffcc33'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); gl.scale.set(9, 9, 1); gl.position.set(s * 5.5, 12, 9); boss.add(gl); }
    const tg = new THREE.SphereGeometry(1, 16, 12); for (let i = 0; i < 8; i++) { const im = new THREE.InstancedMesh(tg, skin, 30); im.frustumCulled = false; boss.add(im); extras.tent.push({ im, a: (i / 8) * 6.283 + .2, ph: Math.random() * 6 }); }
    const kl = new THREE.PointLight(0xc8ffe0, 1400, 150, 1.4); kl.position.set(0, 30, 40); boss.add(kl);
    regMats(boss); extras.skin = skin; bossHitPts = () => new THREE.Vector3(rnd(-8, 8), rnd(4, 24), rnd(-2, 8)); for (let i = 0; i < 10; i++) fireAnchors.push(new THREE.Vector3(rnd(-8, 8), rnd(6, 22), rnd(2, 8))); }
  let bossFlash = 0, bossRage = 0; const bossPos = new THREE.Vector3();

  /* ================= player ships ================= */
  const ships = new Map(); const me = ctx.uid; let myX = 0, myY = .7, vx = 0, vy = 0, myHull = 100, mySunk = 0, myDmg = 0, myShots = 0, myLost = 0, lastFire = 0, SHOT = (V.shot || 2000);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: .7, blending: THREE.AdditiveBlending, depthWrite: false });
  const hullCache = new Map(); function hullFor(col) { if (!hullCache.has(col)) hullCache.set(col, plankTex({ wood: '#6b4528', band: col, bottom: '#2a1c14', rail: '#3b2616', gold: '#d6ab52', ports: 5 })); return hullCache.get(col); }
  function shipFor(u, name, col) { let S = ships.get(u); if (S) return S; const n = ctx.nation(u) || { name, color: col }, colr = '#' + new THREE.Color(col || n.color || '#888').getHexString(), fc = flagCanvas(u, n);
    const mainT = clothTex(fc.c), flagT = tex(fc.c); if (!fc.ready) fc.subs.push(() => { try { const nt = clothTex(fc.c); S.m.userData.sails.forEach(s => { if (s.material.map === mainT) { s.material.map = nt; s.material.needsUpdate = true; } }); flagT.needsUpdate = true; } catch (e) {} });
    const m = makeShip({ L: u === me ? 11.5 : 10.5, hullTex: hullFor(colr), mainTex: mainT, sailTex: clothTex(null), flagTex: flagT, masts: 2, guns: 4 }); scene.add(m);
    const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(name || n.name || '?', '#ffffff'), depthWrite: false, transparent: true })); lab.scale.set(16, 3.5, 1); lab.renderOrder = 5; lab.layers.set(1); scene.add(lab);
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(6, .45), new THREE.MeshBasicMaterial({ color: 0x48e07a, depthWrite: false, transparent: true })); bar.layers.set(1); scene.add(bar);
    let ring = null; if (u === me) { ring = new THREE.Mesh(new THREE.RingGeometry(7, 7.7, 64), ringMat); ring.rotation.x = -Math.PI / 2; ring.layers.set(1); scene.add(ring); }
    S = { u, m, lab, bar, ring, x: 0, y: .7, tx: 0, ty: .7, hull: 100, sunk: 0, dmg: 0, seen: performance.now(), yaw: 0, sinkT: 0, col: colr, spd: 0 }; ships.set(u, S); return S; }
  function dropShip(S) { for (const o of [S.m, S.lab, S.bar, S.ring]) if (o) scene.remove(o); ships.delete(S.u); }
  const shipW = S => { const [X, Z] = toW(S.x, S.y); return new THREE.Vector3(X, 0, Z); };

  /* ================= shots and attacks ================= */
  const balls = [], ballGeo = new THREE.SphereGeometry(.5, 12, 8), ballMat = new THREE.MeshStandardMaterial({ color: 0x0e0e0e, metalness: .7, roughness: .35 });
  function cannonball(from, to, dur, onHit, big) { const m = new THREE.Mesh(ballGeo, ballMat); m.scale.setScalar(big ? 2.2 : 1); scene.add(m); balls.push({ m, from: from.clone(), to: to.clone(), t: 0, dur, h: from.distanceTo(to) * .16, onHit, big }); }
  const nums = [];
  function dmgNum(p, text, crit, mine) { const c = mkCanvas(256, 96), g = c.getContext('2d'); g.font = `900 ${crit ? 62 : 48}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(text, 128, 50); g.fillStyle = crit ? '#ffd23a' : mine ? '#ffffff' : '#ffb4a0'; g.fillText(text, 128, 50);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), depthTest: false, transparent: true })); s.renderOrder = 10; s.layers.set(1); const k = crit ? 15 : mine ? 11 : 8; s.scale.set(k, k * .375, 1); s.position.copy(p); scene.add(s); nums.push({ s, t: 0, vx: rnd(-3, 3) }); }
  const warns = new Map(), slams = [], beams = [];
  const warnGeoR = new THREE.RingGeometry(.9, 1, 64), warnGeoD = new THREE.CircleGeometry(1, 64);
  function addWarn(v) { const [id, x, y, r, t0, t1, big, dmg] = v; if (warns.has(id) || done) return; const [X, Z] = toW(x, y), R_ = r * XW;
    const col = big ? new THREE.Color(2.2, .7, .1) : new THREE.Color(2, .2, .15), gr = new THREE.Group(); const ring = new THREE.Mesh(warnGeoR, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false })); const disc = new THREE.Mesh(warnGeoD, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .22, blending: THREE.AdditiveBlending, depthWrite: false }));
    for (const o of [ring, disc]) { o.rotation.x = -Math.PI / 2; o.layers.set(1); gr.add(o); } gr.position.set(X, .6, Z); gr.scale.setScalar(R_); scene.add(gr);
    warns.set(id, { id, X, Z, R: R_, t0, t1, big, dmg, gr, ring, disc, launched: false, done: false, checked: false }); }
  function muzzle(p, dir, s = 1) { const k = PQ(); for (let i = 0; i < 10 * k; i++) FX.add(p.x, p.y, p.z, dir.x * rnd(8, 22) + rnd(-2, 2), rnd(0, 3), dir.z * rnd(8, 22) + rnd(-2, 2), rnd(.12, .28), rnd(2.5, 4) * s, rnd(5, 7) * s, 1, .75, .45, 1, 0, 4, 1);
    FX.add(p.x, p.y, p.z, 0, 0, 0, .09, 7 * s, 9 * s, 1, .9, .7, 1, 0, 0, 2); for (let i = 0; i < 7 * k; i++) SM.add(p.x, p.y, p.z, dir.x * rnd(2, 7), rnd(.5, 2.5), dir.z * rnd(2, 7), rnd(2, 3.6), rnd(2, 3) * s, rnd(7, 11) * s, .8, .78, .76, .38, -.6, .9, 0);
    const L = flashL.reduce((a, b) => a.intensity < b.intensity ? a : b); L.position.copy(p); L.intensity = 500 * s; }
  function launchAttack(W) { const tgt = new THREE.Vector3(W.X, 0, W.Z), left = Math.max(250, W.t1 - sNow());
    if (kind === 'armada') { const g = bossGuns[Math.floor(Math.random() * bossGuns.length)], from = g ? g.getWorldPosition(new THREE.Vector3()) : bossPos.clone().add(new THREE.Vector3(rnd(-18, 18), 5, 8)); const dir = tgt.clone().sub(from).setY(0).normalize(); muzzle(from, dir, 1.4); snd('cannon', Math.min(1, 70 / cam.position.distanceTo(from)) * .9); cannonball(from, tgt, left / 1000, () => impact(W), W.big); }
    else if (kind === 'rogue') beams.push({ to: tgt, start: W.t1, W, m: null });
    else slams.push({ W, start: W.t1 - 750, base: tgt.clone().add(new THREE.Vector3(rnd(-6, 6), 0, 10)), m: null }); }
  function impact(W) { if (W.done) return; W.done = true; const p = new THREE.Vector3(W.X, .4, W.Z); splash(p, W.big ? 2 : 1.2); if (kind === 'rogue') boom(p.clone().setY(1.5), W.big ? 1.3 : .8, false);
    if (myIn && !(mySunk > sNow())) { const S = ships.get(me); if (S) { const d = shipW(S).distanceTo(new THREE.Vector3(W.X, 0, W.Z)); if (d < W.R + 3.4 && !W.checked) { W.checked = true; hurtMe(W); } else if (d < W.R + 24) shake(.35); } } }
  async function hurtMe(W) { shake(1.2); flashRed(); snd('boom', 1); snd('wood', 1, .05); const S = ships.get(me); if (S) boom(shipW(S).setY(3), .7, false, true); try { const r = await ctx.api('POST', '/api/boss', { op: 'hurt', v: W.id }); if (r && r.hull != null) { myHull = r.hull; if (r.sunk) { mySunk = r.sunk; msg('💥 Your ship has sunk! Repairs underway…', 'bad', 2500); snd('splash', 1); } else msg(`Hit! −${W.dmg} hull`, 'bad', 1200); } } catch (e) {} }
  let shakeA = 0; const shake = a => { if (!reduced) shakeA = Math.max(shakeA, a); };
  function flashRed() { root.classList.remove('b3hurt'); void root.offsetWidth; root.classList.add('b3hurt'); }

  /* ================= firing ================= */
  let myIn = false, fireBusy = false;
  function broadside(S, to, onLand, big) { const g = S.m.userData.guns, L = S.m.userData.L; const side = g.filter(x => x.position.x * Math.cos(S.m.rotation.y) > -9999).slice(0, 4); const from = shipW(S).add(new THREE.Vector3(0, 2.6, -L * .2));
    for (let i = 0; i < 3; i++) setTimeout(() => { if (!alive) return; const f = from.clone().add(new THREE.Vector3(rnd(-1.2, 1.2), rnd(-.3, .3), (i - 1) * 1.6)), dir = to.clone().sub(f).setY(0).normalize(), tt = to.clone().add(new THREE.Vector3(rnd(-2, 2), rnd(-1.5, 1.5), rnd(-1, 1))); muzzle(f, dir, .8); cannonball(f, tt, Math.max(.75, f.distanceTo(tt) / 115), i === 1 ? onLand : () => { boom(tt, .35, false, kind === 'armada'); }); }, i * 110); }
  async function fire() { audio(); const now = Date.now(); if (!myIn || done || mySunk > sNow() || now - lastFire < SHOT || fireBusy) return; lastFire = now; fireBusy = true; const S = ships.get(me); if (!S) { fireBusy = false; return; }
    const to = bossPos.clone().add(bossHitPts()); snd('cannon', .9); snd('cannon', .7, .11); snd('cannon', .6, .22); shake(.18);
    const shot = { dmg: null, crit: false, landed: false }; broadside(S, to, () => { shot.landed = true; boom(to, .6, true, kind === 'armada'); bossFlash = 1; if (shot.dmg) dmgNum(to.clone().add(new THREE.Vector3(0, 4, 0)), (shot.crit ? 'CRIT ' : '') + ctx.num(shot.dmg), shot.crit, true); });
    try { const r = await ctx.api('POST', '/api/boss', { op: 'fire', x: +myX.toFixed(3), y: +myY.toFixed(3) }); shot.dmg = r.dmg; shot.crit = r.crit; myDmg += r.dmg || 0; myShots++; myLost += r.lost || 0;
      if (shot.landed && r.dmg) dmgNum(to.clone().add(new THREE.Vector3(0, 4, 0)), (r.crit ? 'CRIT ' : '') + ctx.num(r.dmg), r.crit, true); if (r.crit) { msg('💥 CRITICAL HIT!', 'gold', 900); snd('blip'); } }
    catch (e) { const m = String(e.message || e); if (!/Reload|repaired/i.test(m)) msg(m, 'bad', 2200); if (/troops|nation|over|Join/i.test(m)) auto.checked = false; } finally { fireBusy = false; } }

  /* ================= server updates ================= */
  const seenFx = new Set(); let done = false, endShown = false, phase = 0, hpShown = 1, hpNow = 1, hpLag = 1;
  function onPkt(P) { if (!alive || !P || P.id !== V.id) return; off = P.now - Date.now(); hpNow = Math.max(0, P.hp / P.max); V.hp = P.hp; V.max = P.max; V.end = P.end;
    if (P.ph > phase) { phase = P.ph; bossRage = 1; snd('horn', 1); msg(P.ph === 2 ? '⚠ The boss is in a fury: attacks come much faster!' : '⚠ The boss is enraged: attacks come faster!', 'bad', 3000); }
    const seenU = new Set(); for (const [u, name, col, x, y, hull, sunk, dmg] of P.ships) { seenU.add(u); const S = shipFor(u, name, col); S.seen = performance.now(); S.hull = hull; S.dmg = dmg; S.sunk = sunk;
      if (u === me) { myHull = hull; if (sunk && !mySunk) mySunk = sunk; if (!sunk && mySunk && mySunk <= sNow()) mySunk = 0; } else { S.tx = x; S.ty = y; } }
    for (const S of [...ships.values()]) if (!seenU.has(S.u) && S.u !== me && performance.now() - S.seen > 4000) dropShip(S);
    for (const v of P.vol) addWarn(v);
    for (const f of P.fx) { const k = f[0] + ':' + f[1]; if (seenFx.has(k)) continue; seenFx.add(k); if (f[0] === me) continue; const S = ships.get(f[0]); if (!S) continue;
      const to = bossPos.clone().add(bossHitPts()); if (cam.position.distanceTo(shipW(S)) < 150) snd('cannon', .35); broadside(S, to, () => { boom(to, .5, true, kind === 'armada'); bossFlash = Math.max(bossFlash, .6); if (f[3]) dmgNum(to.clone().add(new THREE.Vector3(0, 4, 0)), 'CRIT ' + ctx.num(f[2]), true, false); }); }
    if (seenFx.size > 400) { const a = [...seenFx]; seenFx.clear(); a.slice(-200).forEach(k => seenFx.add(k)); }
    if (P.done && !done) finish(P.won); }
  function onView(v) { if (!alive || !v || !v.id) return; if (v.id !== V.id) { close(true); return; } V = Object.assign(V, v); if (v.me) myDmg = Math.max(myDmg, v.me.dmg || 0); if (v.done && !done) finish(v.won); if (endShown && v.me && v.me.pay) endCard(); board(); }
  const onB = e => onPkt(e.detail), onV = e => onView(e.detail); window.addEventListener('wp-bossa', onB); window.addEventListener('wp-boss', onV);

  /* ================= HUD ================= */
  let msgT = 0; function msg(t, cls, ms) { const e = $('b3msg'); e.textContent = t; e.className = 'b3msg on ' + (cls || ''); clearTimeout(msgT); msgT = setTimeout(() => { e.className = 'b3msg'; }, ms || 1600); }
  function board() { const top = (V.top || []).slice(0, 5), mi = V.me && V.me.rank; $('b3board').innerHTML = `<b>Top attackers</b>${top.map((t, i) => `<div class="${t.u === me ? 'me' : ''}"><span>${['🥇', '🥈', '🥉', '4', '5'][i]}</span><em>${ctx.esc(t.name)}</em><i>${ctx.num(t.dmg)}</i></div>`).join('') || '<div class="mu">No hits yet</div>'}${mi > 5 ? `<div class="me"><span>#${mi}</span><em>You</em><i>${ctx.num(myDmg)}</i></div>` : ''}`; }
  function hud() { const now = sNow(), left = Math.max(0, (V.end || now) - now), mm = Math.floor(left / 6e4), ss = Math.floor(left % 6e4 / 1e3);
    hpShown += (hpNow - hpShown) * .12; hpLag += (hpShown - hpLag) * (hpLag > hpShown ? .025 : 1); root.querySelector('.b3hpf').style.width = (hpShown * 100).toFixed(2) + '%'; root.querySelector('.b3hpl').style.width = (hpLag * 100).toFixed(2) + '%';
    $('b3hpt').textContent = `${ctx.num(Math.max(0, Math.round(V.hp || 0)))} / ${ctx.num(V.max || 0)} · ${Math.max(0, Math.round(hpNow * 1000) / 10)}%`; $('b3time').textContent = done ? '' : `${mm}:${String(ss).padStart(2, '0')}`;
    $('b3sub').textContent = `${W0.n} · ${ships.size} ship${ships.size === 1 ? '' : 's'} in the battle${phase ? phase === 2 ? ' · 🔥 FURY' : ' · 😡 ENRAGED' : ''}`;
    $('b3hullf').style.width = myHull + '%'; $('b3hullf').className = myHull < 35 ? 'lo' : myHull < 65 ? 'mid' : ''; $('b3hullt').textContent = mySunk > now ? `Sunk · ${Math.ceil((mySunk - now) / 1000)}s` : Math.round(myHull);
    $('b3stats').innerHTML = `Damage <b>${ctx.num(myDmg)}</b>${V.me && V.me.rank ? ` · #${V.me.rank}` : ''} · Shots <b>${ctx.num(myShots)}</b> · Troops lost <b>${ctx.num(myLost)}</b>`;
    const cd = Math.max(0, SHOT - (Date.now() - lastFire)), fb = root.querySelector('.b3fb'), ready = cd <= 0 && !(mySunk > now) && myIn && !done; fb.classList.toggle('ready', ready);
    $('b3ring').style.background = `conic-gradient(#ffd36b ${(1 - cd / SHOT) * 360}deg, rgba(255,255,255,.08) 0)`; }

  /* ================= controls ================= */
  const keys = {}; const kd = e => { if (e.target && /input|textarea|select/i.test(e.target.tagName) && e.target.type !== 'checkbox') return; const k = e.key.toLowerCase(); keys[k] = true;
    if (k === ' ' || k === 'enter') { e.preventDefault(); if (!e.repeat) fire(); } if (k === 'f') auto.checked = !auto.checked; if (k === 'escape') close(); if (k.startsWith('arrow')) e.preventDefault(); audio(); };
  const ku = e => { keys[e.key.toLowerCase()] = false; }; window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  const auto = $('b3auto'); let stick = null; const stk = $('b3stick');
  root.addEventListener('pointerdown', e => { audio(); if (e.target.closest('[data-b3]') || e.target !== cv) return; $('b3qm').classList.remove('on');
    if (coarse && e.clientX < innerWidth * .55) { stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 }; stk.style.left = e.clientX + 'px'; stk.style.top = e.clientY + 'px'; stk.classList.add('on'); cv.setPointerCapture(e.pointerId); } else fire(); });
  root.addEventListener('pointermove', e => { if (!stick || e.pointerId !== stick.id) return; let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0; const l = Math.hypot(dx, dy), m = 56; if (l > m) { dx *= m / l; dy *= m / l; } stick.dx = dx / m; stick.dy = dy / m; stk.firstChild.style.transform = `translate(${dx}px,${dy}px)`; });
  const endStick = e => { if (stick && e.pointerId === stick.id) { stick = null; stk.classList.remove('on'); stk.firstChild.style.transform = ''; } }; root.addEventListener('pointerup', endStick); root.addEventListener('pointercancel', endStick);
  root.addEventListener('click', e => { const b = e.target.closest('[data-b3]'); if (!b) return; const k = b.dataset.b3;
    if (k === 'fire') fire(); else if (k === 'leave' || k === 'home') close(); else if (k === 'help') { $('b3help').remove(); try { localStorage.setItem('b3help', '1'); } catch (er) {} snd('blip'); }
    else if (k === 'mute') { muted = !muted; b.textContent = muted ? '🔇' : '🔊'; try { localStorage.setItem('b3mute', muted ? '1' : '0'); } catch (er) {} if (muted && AC) { AC.close(); AC = null; } else audio(); }
    else if (k === 'q') { markQ(); $('b3qm').classList.toggle('on'); }
    else if (k === 'qset') { qPref = b.dataset.q; try { localStorage.setItem('b3q', qPref); } catch (er) {} setQuality(qPref === 'auto' ? (coarse || dpr > 2.5 ? 'medium' : 'high') : qPref); autoT = performance.now() + 4000; ft.length = 0; $('b3qm').classList.remove('on'); msg(`Graphics: ${QN[qPref]}`, '', 1200); } });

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

  /* ================= the loop ================= */
  let sendT = 0, sentX = 9, sentY = 9; const camPos = new THREE.Vector3(0, 70, 260), camLook = new THREE.Vector3(0, 10, 0), tmp = new THREE.Vector3(); let intro = 1;
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), sc4 = new THREE.Vector3();
  function frame(now) { if (!alive) return; raf = requestAnimationFrame(frame); if (document.hidden) { last = now; return; } const dt = Math.min(.05, (now - last) / 1000); last = now; T += dt; seaU.uT.value = T; skyU.uT.value = T;
    // keep the quality where the device can hold it
    if (qPref === 'auto' && now > autoT) { ft.push(dt); if (ft.length >= 90) { const avg = ft.reduce((a, b) => a + b, 0) / ft.length; ft.length = 0; if (avg > .026 && qName !== 'low') { setQuality(qName === 'high' ? 'medium' : 'low'); autoT = now + 4000; msg(`Graphics lowered to ${QN[qName]} to keep it smooth`, '', 1800); } } }
    // boss motion
    if (kind === 'armada') { bossPos.set(Math.sin(T * .09) * 16, 0, Math.sin(T * .05) * 4); boss.position.set(bossPos.x, waveH(bossPos.x, bossPos.z, T) * .55 - (dying ? dieT * 3.4 : 0), bossPos.z); boss.rotation.z = Math.sin(T * .55) * .028 + (dying ? dieT * .13 : 0); boss.rotation.x = Math.sin(T * .42) * .018; boss.rotation.y = Math.cos(T * .09) * .08;
      waveFlag(extras.flag.userData.flag, T, 1.5); for (const e of extras.escorts) { e.a += dt * .11; const x = Math.cos(e.a) * e.r * 1.25, z = Math.sin(e.a) * e.r * .55 - 20; e.m.position.set(x, waveH(x, z, T) * .85 - .4 - (dying ? dieT * 2 : 0), z); e.m.rotation.y = -e.a + Math.PI; e.m.rotation.z = Math.sin(T + e.a) * .05; waveFlag(e.m.userData.flag, T + e.a, .7); } }
    else if (kind === 'rogue') { bossPos.set(Math.sin(T * .13) * 22, 22 + Math.sin(T * .7) * 2.5 - (dying ? dieT * dieT * 9 : 0), Math.cos(T * .1) * 6); boss.position.copy(bossPos); boss.rotation.y = Math.sin(T * .2) * .4; boss.rotation.z = dying ? dieT * .5 : Math.sin(T * .5) * .05;
      extras.rings.forEach((r, i) => { r.rotation.z += dt * (i % 2 ? -.6 : .45) * (1 + bossRage); }); extras.glow.scale.setScalar(26 * (.85 + Math.sin(T * 6) * .15 + bossRage * .4)); extras.eye.scale.setScalar(1 + Math.sin(T * 9) * .04);
      for (let i = 0; i < 26; i++) { const a = T * (.5 + i % 3 * .15) + i * .24, r = 31 + (i % 4) * 4, y = Math.sin(T * 1.3 + i) * 8; tmp.set(bossPos.x + Math.cos(a) * r, bossPos.y + y, bossPos.z + Math.sin(a) * r); q4.setFromEuler(new THREE.Euler(T * 2 + i, T * 3 + i, 0)); m4.compose(tmp, q4, sc4.setScalar(dying ? Math.max(.01, 1 - dieT) : 1)); extras.drones.setMatrixAt(i, m4); } extras.drones.instanceMatrix.needsUpdate = true;
      if (Math.random() < dt * 30 * PQ()) { const p = boss.localToWorld(new THREE.Vector3(rnd(-6, 6), -7, rnd(-6, 6))); FX.add(p.x, p.y, p.z, 0, -rnd(6, 12), 0, .5, 3, 1, .4, .9, 1, .7, 0, 0, 1); } }
    else { bossPos.set(Math.sin(T * .07) * 10, 0, 0); boss.position.set(bossPos.x, Math.sin(T * .8) * 1.2 - 3 - (dying ? dieT * 14 : 0), 0); boss.rotation.y = Math.sin(T * .3) * .2; boss.rotation.z = Math.sin(T * .5) * .05;
      for (const tt of extras.tent) { const a = tt.a + Math.sin(T * .4 + tt.ph) * .15; for (let j = 0; j < 30; j++) { const f = j / 29, rr_ = 12 + f * 32, lift = Math.sin(f * Math.PI) * (10 + 6 * Math.sin(T * 1.1 + tt.ph)) - f * 7 + Math.sin(T * 2 + f * 6 + tt.ph) * 3 * f;
        tmp.set(Math.cos(a) * rr_ + Math.sin(T * 1.5 + f * 4 + tt.ph) * 2 * f, lift + 4, Math.sin(a) * rr_ * .7 + 6); sc4.setScalar((1 - f * .84) * 3.1); m4.compose(tmp, q4.identity(), sc4); tt.im.setMatrixAt(j, m4);
        if (j === 29 && Math.random() < dt * 3 * PQ()) { const p = boss.localToWorld(tmp.clone()); if (p.y < 4) SM.add(p.x, .5, p.z, rnd(-1, 1), rnd(3, 7), rnd(-1, 1), 1, 1.5, 4, 1, 1, 1, .6, 9, .3, 3); } } tt.im.instanceMatrix.needsUpdate = true; }
      if (Math.random() < dt * 8 * PQ()) { const a = rnd(0, 6.283), r = rnd(10, 16); SM.add(bossPos.x + Math.cos(a) * r, .3, Math.sin(a) * r * .7 + 4, 0, rnd(.5, 1.5), 0, 2, 2, 5, 1, 1, 1, .45, 0, .2, 3); } }
    if (escaping) { escT += dt; const e = escT * escT * 6 * dt * 60 / 60; boss.position.z -= escT * escT * 6; bossPos.z -= escT * escT * 6; if (kind === 'kraken') boss.position.y -= escT * 3; for (const x of extras.escorts) x.m.position.z -= escT * escT * 6; }
    // the boss flashes when hit, glows when enraged, and burns as it loses health
    bossFlash = Math.max(0, bossFlash - dt * 5); bossRage = Math.max(0, bossRage - dt * .4); const eCol = new THREE.Color(1, .5, .25);
    for (const m of bossMats) { m.emissive.copy(m.userData.e0).lerp(eCol, Math.min(1, bossFlash * .6 + (phase ? .1 + .07 * Math.sin(T * 5) : 0))); }
    const fires = done ? 0 : Math.round((1 - hpNow) * fireAnchors.length); for (let i = 0; i < fires; i++) { if (Math.random() > dt * 24 * PQ()) continue; const p = boss.localToWorld(fireAnchors[i].clone()); FX.add(p.x + rnd(-1, 1), p.y, p.z + rnd(-1, 1), rnd(-1, 1), rnd(3, 7), rnd(-1, 1), rnd(.4, .9), rnd(2.5, 4), rnd(1, 2), 1, .7, .45, 1, -2, .5, 1); if (Math.random() < .4) SM.add(p.x, p.y + 1.5, p.z, rnd(-1, 1), rnd(4, 7), rnd(-1, 1), rnd(3, 5), 3, 13, .12, .11, .1, .5, -1, .3, 0); }
    // my ship
    const S = myIn ? ships.get(me) : null; let mx = 0, my = 0; if (keys.a || keys.arrowleft) mx -= 1; if (keys.d || keys.arrowright) mx += 1; if (keys.w || keys.arrowup) my -= 1; if (keys.s || keys.arrowdown) my += 1; if (stick) { mx += stick.dx; my += stick.dy; }
    const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; } const sunkNow = mySunk > sNow(); if (sunkNow) { mx = my = 0; }
    vx += (mx * .4 - vx) * Math.min(1, dt * 2.6); vy += (my * .3 - vy) * Math.min(1, dt * 2.6); myX = clamp(myX + vx * dt, -1, 1); myY = clamp(myY + vy * dt, 0, 1);
    if (S) { S.x = myX; S.y = myY; if (now - sendT > 380 && (Math.abs(myX - sentX) > .004 || Math.abs(myY - sentY) > .004)) { sendT = now; sentX = myX; sentY = myY; ctx.api('POST', '/api/boss', { op: 'move', x: +myX.toFixed(3), y: +myY.toFixed(3) }).catch(() => {}); } }
    if (myIn && auto.checked) fire();
    // all ships ride the waves
    let si = 0; for (const sh of ships.values()) { const px = sh.x, py = sh.y; if (sh.u !== me) { sh.x += (sh.tx - sh.x) * Math.min(1, dt * 4); sh.y += (sh.ty - sh.y) * Math.min(1, dt * 4); } const [X, Z] = toW(sh.x, sh.y), h = waveH(X, Z, T), sunk = sh.u === me ? sunkNow : sh.sunk > sNow();
      sh.spd += (Math.hypot(sh.x - px, sh.y - py) / Math.max(dt, .001) - sh.spd) * Math.min(1, dt * 3); sh.sinkT = clamp(sh.sinkT + (sunk ? dt * .6 : -dt * 1.2), 0, 1);
      const dx = bossPos.x - X, dz = bossPos.z - Z, yaw = Math.atan2(-dx, -dz), mvx = sh.u === me ? vx : (sh.tx - sh.x); sh.yaw += (yaw - sh.yaw) * Math.min(1, dt * 2.5);
      const L = sh.m.userData.L, pitch = (waveH(X, Z - L * .45, T) - waveH(X, Z + L * .45, T)) / L, roll = (waveH(X - L * .15, Z, T) - waveH(X + L * .15, Z, T)) / (L * .3);
      sh.m.position.set(X, h - .25 - sh.sinkT * 16, Z); sh.m.visible = sh.sinkT < .98; sh.m.rotation.set(pitch * .9 + sh.sinkT * .55, sh.yaw, -mvx * .32 + roll * .5 + sh.sinkT * .75, 'YXZ');
      waveFlag(sh.m.userData.flag, T + sh.m.userData.ph, .7); sh.lab.position.set(X, h + 13 - sh.sinkT * 6, Z); sh.lab.material.opacity = 1 - sh.sinkT * .7; sh.lab.visible = sh.u !== me;
      sh.bar.position.set(X, h + 11, Z); sh.bar.quaternion.copy(cam.quaternion); sh.bar.scale.x = Math.max(.02, sh.hull / 100); sh.bar.material.color.setHex(sh.hull < 35 ? 0xff4a4a : sh.hull < 65 ? 0xffc23a : 0x48e07a); sh.bar.visible = !sunk && sh.u !== me;
      if (sh.ring) { sh.ring.position.set(X, h + .25, Z); sh.ring.material.opacity = .4 + Math.sin(T * 4) * .18; sh.ring.visible = !sunk; }
      if (si < MAXS) shipU[si++].set(X, Z, sunk ? 0 : L * .62, clamp(.25 + sh.spd * 6, .25, 1));
      if (!sunk && Math.random() < dt * (4 + sh.spd * 60) * PQ()) { const a = sh.yaw, bx = X - Math.sin(a) * L * .5, bz = Z - Math.cos(a) * L * .5; SM.add(bx + rnd(-1.2, 1.2), h + .4, bz + rnd(-1.2, 1.2), rnd(-2, 2), rnd(.5, 2), rnd(-2, 2), rnd(.6, 1.1), 1, 2.4, 1, 1, 1, .5, 6, .4, 3); }
      if (sunk && Math.random() < dt * 12 * PQ()) SM.add(X + rnd(-3, 3), .4, Z + rnd(-3, 3), 0, rnd(2, 4), 0, 1, .7, 1.4, 1, 1, 1, .7, 0, 0, 3); }
    for (const f of foams) { f.t += dt; if (si < MAXS && f.t < 2.2) shipU[si++].set(f.x, f.z, f.r * (.6 + f.t * .8), Math.max(0, 1 - f.t / 2.2)); } for (let i = foams.length - 1; i >= 0; i--) if (foams[i].t > 2.2) foams.splice(i, 1); for (; si < MAXS; si++) shipU[si].set(0, 0, 0, 0);
    // repair sparkles on my ship when an ally is close
    if (S && !sunkNow && myHull < 100) { const ally = [...ships.values()].some(o => o !== S && !(o.sunk > sNow()) && Math.hypot(o.x - S.x, (o.y - S.y) * 1.4) < .16); if (ally && Math.random() < dt * 12) { const p = shipW(S); FX.add(p.x + rnd(-3, 3), rnd(1, 5), p.z + rnd(-4, 4), 0, rnd(2, 4), 0, .9, 1.4, .3, .3, 1, .5, .9, 0, 0, 2); } }
    // cannonballs
    for (let i = balls.length - 1; i >= 0; i--) { const b = balls[i]; b.t += dt / b.dur; const k = Math.min(1, b.t); b.m.position.lerpVectors(b.from, b.to, k); b.m.position.y += b.h * 4 * k * (1 - k);
      if (Math.random() < .5 * PQ()) SM.add(b.m.position.x, b.m.position.y, b.m.position.z, 0, .3, 0, .7, b.big ? 1.6 : .7, b.big ? 4 : 2, .85, .85, .85, .22, -.2, .5, 0);
      if (k >= 1) { scene.remove(b.m); balls.splice(i, 1); try { b.onHit && b.onHit(); } catch (e) {} } }
    // the boss's attacks
    const sn = sNow(); for (const Wn of warns.values()) { const f = clamp((sn - Wn.t0) / Math.max(1, Wn.t1 - Wn.t0), 0, 1); Wn.disc.scale.setScalar(Math.max(.01, f)); Wn.ring.material.opacity = .5 + .45 * Math.abs(Math.sin(T * (6 + f * 10))); Wn.gr.position.y = waveH(Wn.X, Wn.Z, T) + .6;
      if (S && !sunkNow && !Wn.done && f > .15 && now - incT > 1400 && shipW(S).distanceTo(new THREE.Vector3(Wn.X, 0, Wn.Z)) < Wn.R + 3.4) { incT = now; msg(Wn.big ? '⚠ BIG ATTACK INCOMING! Sail away!' : '⚠ Incoming! Move!', 'bad', 1100); }
      if (!Wn.launched && sn > Wn.t1 - (kind === 'armada' ? 1150 : kind === 'rogue' ? 600 : 800)) { Wn.launched = true; launchAttack(Wn); }
      if (!Wn.done && sn > Wn.t1 + (kind === 'armada' ? 900 : 300)) impact(Wn);
      if (sn > Wn.t1 + 600) { Wn.gr.scale.multiplyScalar(1 + dt * 2); Wn.ring.material.opacity *= .85; Wn.disc.material.opacity *= .85; } if (sn > Wn.t1 + 1400) { scene.remove(Wn.gr); warns.delete(Wn.id); } }
    for (let i = beams.length - 1; i >= 0; i--) { const b = beams[i], tl = (sNow() - (b.start - 550)) / 1000; if (tl < .55) { extras.glow.scale.setScalar(26 + tl * 50); if (Math.random() < .6) { const e = boss.localToWorld(extras.eye.position.clone()); FX.add(e.x + rnd(-6, 6), e.y + rnd(-6, 6), e.z + rnd(-6, 6), 0, 0, 0, .2, 2, .2, 1, .3, .25, 1, 0, 0, 2); } continue; }
      if (!b.m) { const from = boss.localToWorld(extras.eye.position.clone()), len = from.distanceTo(b.to); b.m = new THREE.Group(); const core_ = new THREE.Mesh(new THREE.CylinderGeometry(.35, .35, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4, 4), transparent: true, depthWrite: false })), halo = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, len, 12, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, .25, .2), transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false }));
        b.m.add(core_, halo); b.m.position.copy(from).add(b.to).multiplyScalar(.5); b.m.lookAt(b.to); b.m.rotateX(Math.PI / 2); scene.add(b.m); snd('laser', .9); impact(b.W); for (let k = 0; k < 20 * PQ(); k++) SM.add(b.to.x, .6, b.to.z, rnd(-4, 4), rnd(4, 14), rnd(-4, 4), rnd(1.2, 2.2), 3, 10, 1, 1, 1, .6, 1, .6, 0); }
      const k = (tl - .55) / .42; b.m.scale.x = b.m.scale.z = Math.max(.05, 1.4 * (1 - k)); b.m.children.forEach(c => c.material.opacity = (c === b.m.children[0] ? 1 : .55) * (1 - k)); if (k >= 1) { scene.remove(b.m); b.m.children.forEach(c => c.geometry.dispose()); beams.splice(i, 1); } }
    for (let i = slams.length - 1; i >= 0; i--) { const s = slams[i], tl = (sNow() - s.start) / 1000; if (tl < 0) continue; if (!s.m) { s.m = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), extras.skin, 24); s.m.frustumCulled = false; scene.add(s.m); splash(s.base, 1, false); }
      const rise = Math.min(1, tl / .62), sl = clamp((tl - .62) / .18, 0, 1), sink = Math.max(0, (tl - 1.15) / .6), tgt = new THREE.Vector3(s.W.X, 0, s.W.Z);
      for (let j = 0; j < 24; j++) { const f = j / 23, up = new THREE.Vector3(s.base.x + Math.sin(f * 3 + tl * 4) * f, f * 24 * rise, s.base.z), down = s.base.clone().lerp(tgt, f * 1.15).setY(2 + (1 - f) * 2), p = up.lerp(down, sl); p.y -= sink * 14; sc4.setScalar((1 - f * .8) * 2.5); m4.compose(p, q4.identity(), sc4); s.m.setMatrixAt(j, m4);
        if (rise < 1 && j % 4 === 0 && Math.random() < .3 * PQ()) SM.add(p.x, p.y, p.z, rnd(-1, 1), -2, rnd(-1, 1), .9, 1, 2, 1, 1, 1, .6, 14, .2, 3); } s.m.instanceMatrix.needsUpdate = true;
      if (sl >= 1 && !s.W.done) { impact(s.W); snd('boom', .7); } if (sink >= 1) { scene.remove(s.m); s.m.dispose(); slams.splice(i, 1); } }
    // splinters
    for (let i = 0; i < debS.length; i++) { const d = debS[i]; if (!d.on) continue; d.v.y -= 22 * dt; d.p.addScaledVector(d.v, dt); d.r.addScaledVector(d.w, dt); if (d.p.y < waveH(d.p.x, d.p.z, T)) { d.on = false; DEB.setMatrixAt(i, dm4.makeScale(0, 0, 0)); SM.add(d.p.x, .3, d.p.z, 0, 3, 0, .6, .6, 1.5, 1, 1, 1, .7, 8, .3, 3); continue; } de.set(d.r.x, d.r.y, d.r.z); dq.setFromEuler(de); dm4.compose(d.p, dq, d1); DEB.setMatrixAt(i, dm4); } DEB.instanceMatrix.needsUpdate = true;
    // numbers, flashes, weather
    for (let i = nums.length - 1; i >= 0; i--) { const n = nums[i]; n.t += dt; n.s.position.y += dt * 7; n.s.position.x += n.vx * dt; n.s.material.opacity = Math.max(0, 1 - Math.max(0, n.t - .7) / .6); if (n.t > 1.3) { scene.remove(n.s); n.s.material.map.dispose(); n.s.material.dispose(); nums.splice(i, 1); } }
    for (const l of flashL) if (l.intensity > 0) { l.intensity *= Math.pow(.0004, dt); if (l.intensity < 5) l.intensity = 0; }
    skyU.uFlash.value *= Math.pow(.006, dt); seaU.uFlash.value = skyU.uFlash.value; hemi.intensity += (W0.amb - hemi.intensity) * Math.min(1, dt * 6);
    if (W0.bolt) { boltT -= dt; if (boltT <= 0) { boltT = rnd(5, 13); lightning(); if (Math.random() < .4) setTimeout(() => alive && lightning(), 180); } } if (bolt) { bolt.userData.t -= dt; boltM.opacity = Math.max(0, bolt.userData.t * 4) * (Math.random() < .3 ? .3 : 1); if (bolt.userData.t <= 0) { scene.remove(bolt); bolt.geometry.dispose(); bolt = null; } }
    if (RN) { const cx = cam.position.x, cz = cam.position.z, nR = Math.floor(RN * (Q.rain / 2600)); for (let i = 0; i < RN; i++) { const o = i * 6; if (i >= nR) { rainPos[o + 1] = rainPos[o + 4] = -999; continue; } rainPos[o] += rainV.x * dt; rainPos[o + 1] += rainV.y * dt; rainPos[o + 2] += rainV.z * dt;
      if (rainPos[o + 1] < 0 || Math.abs(rainPos[o] - cx) > 95 || Math.abs(rainPos[o + 2] - cz) > 95) { if (rainPos[o + 1] < 0 && Math.random() < .08) SM.add(rainPos[o], .2, rainPos[o + 2], 0, 1.5, 0, .3, .3, .8, 1, 1, 1, .5, 6, 0, 3); rainPos[o] = cx + rnd(-90, 90); rainPos[o + 1] = rnd(30, 75); rainPos[o + 2] = cz + rnd(-90, 90); }
      rainPos[o + 3] = rainPos[o] - rainV.x * .028; rainPos[o + 4] = rainPos[o + 1] - rainV.y * .028; rainPos[o + 5] = rainPos[o + 2] - rainV.z * .028; } rainG.attributes.position.needsUpdate = true; }
    if (dying) dieStep(dt);
    FX.step(dt, wind); SM.step(dt, wind);
    // camera: behind my ship looking past it at the boss; a sweeping arrival when you join
    const focus = S ? shipW(S) : new THREE.Vector3(0, 0, Z0 + ZD * .7), dir = tmp.copy(focus).sub(bossPos).setY(0).normalize(), portrait = innerWidth < innerHeight;
    const want = focus.clone().addScaledVector(dir, portrait ? 38 : 44).setY(portrait ? 18 : 19), look = focus.clone().lerp(bossPos.clone().setY(kind === 'rogue' ? 16 : 10), .5);
    if (intro > 0 && S) { intro = Math.max(0, intro - dt * .45); } const kk = intro > 0 ? dt * 1.2 : Math.min(1, dt * 2.4); camPos.lerp(want, kk); camLook.lerp(look, Math.min(1, dt * 3)); cam.position.copy(camPos);
    if (shakeA > .01) { cam.position.x += rnd(-1, 1) * shakeA; cam.position.y += rnd(-1, 1) * shakeA; shakeA *= Math.pow(.02, dt); } cam.lookAt(camLook); sky.position.copy(cam.position);
    sea.position.set(Math.round(cam.position.x / 40) * 40, 0, Math.round(cam.position.z / 40) * 40);
    if (rain) rain.position.set(0, 0, 0);
    if (renderer) { renderRefl(); if (composer) composer.render(); else renderer.render(scene, cam); } hud(); }

  /* ================= the end ================= */
  let dying = false, dieT = 0, dieB = 0, escaping = false, escT = 0, incT = 0;
  function finish(won) { if (done) return; done = true; auto.checked = false; for (const Wn of warns.values()) scene.remove(Wn.gr); warns.clear();
    if (won) { dying = true; msg(`🏆 ${V.n} is going down!`, 'gold', 3000); snd('horn', 1); } else { msg(`${V.n} is escaping…`, 'bad', 3000); escaping = true; }
    setTimeout(() => { endShown = true; endCard(); ctx.api('GET', '/api/boss').then(onView).catch(() => {}); }, won ? 3800 : 3000); }
  function dieStep(dt) { dieT = Math.min(1.4, dieT + dt * .35); dieB -= dt; if (dieB <= 0 && dieT < 1.2) { dieB = .11; boom(boss.localToWorld(bossHitPts()), rnd(.9, 1.8), true, kind === 'armada'); shake(.5); } if (dieT > .6 && Math.random() < dt * 20) splash(bossPos.clone().add(new THREE.Vector3(rnd(-20, 20), 0, rnd(-6, 6))), rnd(1, 2), false); }
  function endCard() { const won = !!V.won, p = V.me && V.me.pay, e = $('b3end'); e.className = 'b3end on ' + (won ? 'win' : 'lose');
    e.innerHTML = `<div><div class="b3big">${won ? 'VICTORY!' : 'IT ESCAPED'}</div><p>${won ? `${ctx.esc(V.n)} was defeated by ${V.n_ || ships.size} nation${(V.n_ || 0) === 1 ? '' : 's'} working together.` : `${ctx.esc(V.n)} got away. Everyone who fought gets half prizes.`}</p>
      ${p ? `<div class="b3prize"><span>Your place</span><b>#${p.rank} of ${p.of}</b><span>Your prize</span><b>${ctx.moneyS(p.amt)}${p.pr ? ` + ${p.pr} prestige` : ''}</b><span>Damage</span><b>${ctx.num(myDmg)}</b></div>` : myDmg ? '<p class="mu">Working out your prize…</p>' : '<p class="mu">You did not land a hit this time.</p>'}
      <button type="button" data-b3="home">Back to my nation</button></div>`; }

  /* ================= open / close ================= */
  function close(silent) { if (!alive) return; alive = false; cancelAnimationFrame(raf); removeEventListener('resize', size); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('wp-bossa', onB); window.removeEventListener('wp-boss', onV);
    if (!done && myIn) ctx.api('POST', '/api/boss', { op: 'leave' }).catch(() => {}); try { if (AC) AC.close(); } catch (e) {}
    try { scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose(); m.dispose(); }); }); reflRT && reflRT.dispose(); envCube && envCube.dispose(); pmrem && pmrem.dispose(); composer && composer.dispose && composer.dispose(); renderer && renderer.dispose(); } catch (e) {}
    root.remove(); document.body.classList.remove('b3on'); try { if (vp && vp0 != null) vp.setAttribute('content', vp0); document.removeEventListener('gesturestart', noZoom); document.removeEventListener('gesturechange', noZoom); document.removeEventListener('dblclick', noZoom); document.removeEventListener('touchmove', noMulti); } catch (e) {} R = null; if (!silent && ctx.onClose) ctx.onClose(); }
  addEventListener('resize', size);
  setQuality(qName); markQ();
  (async () => { try { const r = await ctx.api('POST', '/api/boss', { op: 'join' }); myX = r.x; myY = r.y; myHull = r.hull; if (r.sunk) mySunk = r.sunk; SHOT = r.shot || SHOT; myIn = true; const n = ctx.nation(me) || {}; const S = shipFor(me, n.name, n.color); S.x = myX; S.y = myY;
      root.querySelector('.b3load').remove(); if (r.back) msg('⚓ Welcome back to the battle!', 'gold', 1800); if (!ok3d) msg('3D graphics are not available on this device, but you can still fire.', '', 6000); }
    catch (e) { root.querySelector('.b3load').innerHTML = `<b>${ctx.esc(String(e.message || e))}</b><button type="button" data-b3="home">Back</button>`; } })();
  board(); raf = requestAnimationFrame(frame);
  if (V.done) { done = true; endShown = true; endCard(); }
  return { focus() {}, close, dbg: { seaU, skyU, setQuality } };
}

function injectCss() { if (document.getElementById('b3css')) return; const s = document.createElement('style'); s.id = 'b3css'; s.textContent = `
#b3d{position:fixed;inset:0;z-index:9000;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;background:#05080c;color:#f2f5f8;font-family:Inter,system-ui,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden}
body.b3on{overflow:hidden}
#b3d .b3c{position:absolute;inset:0;width:100%;height:100%;display:block}
#b3d .b3load{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(circle at 50% 40%,#122333,#05080c);z-index:5;font-size:18px}#b3d .b3load small{color:#9fb0c0}
#b3d .b3load button,#b3d .b3end button,#b3d .b3help button{padding:12px 22px;border-radius:12px;border:0;background:linear-gradient(180deg,#f2c45a,#c48a22);color:#1a1205;font:inherit;font-weight:800;cursor:pointer}
#b3d .b3spin{width:46px;height:46px;border-radius:50%;border:4px solid rgba(255,255,255,.15);border-top-color:#f2c45a;animation:b3sp 1s linear infinite}@keyframes b3sp{to{transform:rotate(360deg)}}
#b3d .b3top{position:absolute;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:min(640px,calc(100% - 520px));min-width:340px;text-align:center;pointer-events:none;z-index:3}
#b3d .b3name{display:flex;align-items:center;justify-content:center;gap:10px;font-family:Cinzel,Georgia,serif;font-size:21px;letter-spacing:.04em;text-shadow:0 2px 8px #000}
#b3d .b3ic{font-size:26px}#b3d .b3time{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:15px;color:#ffd36b;background:rgba(0,0,0,.45);padding:2px 9px;border-radius:8px}
#b3d .b3hp{position:relative;height:22px;margin-top:8px;border-radius:999px;background:rgba(10,4,6,.75);border:1px solid rgba(255,90,90,.55);overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.6)}
#b3d .b3hp i{position:absolute;left:0;top:0;bottom:0}#b3d .b3hpl{background:#ffe2a0;opacity:.55}#b3d .b3hpf{background:linear-gradient(90deg,#c41616,#ff4b2b 60%,#ff9a3c);box-shadow:0 0 18px rgba(255,70,40,.7)}
#b3d .b3hp s{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.35)}#b3d .b3hp span{position:relative;display:block;line-height:20px;font-size:12px;font-weight:800;text-shadow:0 1px 3px #000;font-variant-numeric:tabular-nums}
#b3d .b3sub{margin-top:6px;font-size:12.5px;color:#d9e2ea;text-shadow:0 1px 4px #000}
#b3d .b3tl{position:absolute;top:max(12px,env(safe-area-inset-top));left:12px;z-index:4;display:flex;gap:8px;align-items:flex-start}
#b3d .b3btn{height:38px;padding:0 14px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:rgba(8,12,18,.62);color:#fff;font:inherit;font-weight:700;cursor:pointer;backdrop-filter:blur(6px)}#b3d .b3btn.sq{width:40px;padding:0}
#b3d .b3qm{position:absolute;top:46px;left:0;display:none;flex-direction:column;min-width:230px;background:rgba(10,14,20,.96);border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:6px;box-shadow:0 10px 30px rgba(0,0,0,.5)}#b3d .b3qm.on{display:flex}
#b3d .b3qm button{text-align:left;padding:9px 11px;border:0;border-radius:8px;background:none;color:#fff;font:inherit;cursor:pointer}#b3d .b3qm button:hover{background:rgba(255,255,255,.08)}#b3d .b3qm button.on{background:rgba(242,196,90,.18);color:#ffd36b}#b3d .b3qm small{color:#9fb0c0;font-size:11px}
#b3d .b3board{position:absolute;top:max(12px,env(safe-area-inset-top));right:12px;width:220px;z-index:3;background:rgba(8,12,18,.6);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:10px 12px;font-size:12.5px;backdrop-filter:blur(6px);pointer-events:none}
#b3d .b3board>b{display:block;font-size:11px;letter-spacing:.08em;color:#ffd36b;margin-bottom:4px}#b3d .b3board div{display:flex;gap:8px;padding:2px 0}#b3d .b3board em{flex:1;font-style:normal;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#b3d .b3board i{font-style:normal;font-variant-numeric:tabular-nums;color:#fff}#b3d .b3board .me{color:#ffd36b}
#b3d .b3me{position:absolute;left:14px;bottom:max(14px,env(safe-area-inset-bottom));z-index:3;width:min(340px,calc(100% - 190px));pointer-events:none}
#b3d .b3hull{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;text-shadow:0 1px 3px #000}#b3d .b3hull div{flex:1;height:14px;border-radius:99px;background:rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.2);overflow:hidden}
#b3d .b3hull i{display:block;height:100%;background:linear-gradient(90deg,#2fbf62,#7cf0a0);transition:width .3s}#b3d .b3hull i.mid{background:linear-gradient(90deg,#d99a1c,#ffd25a)}#b3d .b3hull i.lo{background:linear-gradient(90deg,#c21f1f,#ff6a4a)}
#b3d .b3stats{margin-top:6px;font-size:12px;color:#d7dfe7;text-shadow:0 1px 3px #000}#b3d .b3stats b{color:#fff;font-variant-numeric:tabular-nums}
#b3d .b3fire{position:absolute;right:16px;bottom:max(16px,env(safe-area-inset-bottom));z-index:3;display:flex;flex-direction:column;align-items:center;gap:8px}
#b3d .b3fb{touch-action:none;position:relative;width:104px;height:104px;border-radius:50%;border:0;padding:0;background:none;cursor:pointer;color:#fff}
#b3d .b3fb i{position:absolute;inset:0;border-radius:50%}#b3d .b3fb span{position:absolute;inset:7px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:19px;letter-spacing:.08em;background:radial-gradient(circle at 40% 35%,#6b2a1e,#2a0d08);box-shadow:inset 0 0 0 2px rgba(255,255,255,.1)}
#b3d .b3fb.ready span{background:radial-gradient(circle at 40% 35%,#ff7a4a,#c4261a);box-shadow:0 0 26px rgba(255,90,50,.75),inset 0 0 0 2px rgba(255,255,255,.3)}#b3d .b3fb:active span{transform:scale(.95)}
#b3d .b3fb:focus-visible,#b3d .b3btn:focus-visible,#b3d .b3qm button:focus-visible{outline:2px solid #fff;outline-offset:3px}
#b3d .b3auto{font-size:12.5px;font-weight:700;display:flex;gap:6px;align-items:center;background:rgba(8,12,18,.6);padding:5px 10px;border-radius:99px;cursor:pointer}
#b3d .b3keys{font-size:11px;color:#c9d3dc;text-shadow:0 1px 3px #000;max-width:200px;text-align:center}
#b3d .b3msg{position:absolute;left:50%;top:30%;transform:translate(-50%,-10px);z-index:4;font-size:22px;font-weight:900;text-shadow:0 2px 10px #000;opacity:0;transition:opacity .2s,transform .2s;pointer-events:none;text-align:center;padding:0 16px}
#b3d .b3msg.on{opacity:1;transform:translate(-50%,0)}#b3d .b3msg.bad{color:#ff8a7a}#b3d .b3msg.gold{color:#ffd36b;font-size:28px}
#b3d .b3stick{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;border:2px solid rgba(255,255,255,.3);background:rgba(255,255,255,.06);display:none;z-index:3;pointer-events:none}#b3d .b3stick.on{display:block}
#b3d .b3stick i{position:absolute;left:35px;top:35px;width:50px;height:50px;border-radius:50%;background:rgba(255,255,255,.35)}
#b3d .b3help{position:absolute;inset:0;z-index:6;display:flex;align-items:center;justify-content:center;background:rgba(2,4,8,.55);padding:16px}
#b3d .b3help>div{max-width:450px;background:rgba(12,18,26,.95);border:1px solid rgba(242,196,90,.45);border-radius:16px;padding:22px;font-size:14.5px;line-height:1.5}#b3d .b3help b{font-family:Cinzel,Georgia,serif;font-size:20px}
#b3d kbd{display:inline-block;min-width:22px;padding:1px 6px;margin:0 2px;border-radius:5px;background:#26313d;border:1px solid #3a4756;font:12px 'JetBrains Mono',monospace;text-align:center}#b3d .b3red{color:#ff6b5b;font-weight:800}
#b3d .b3end{position:absolute;inset:0;z-index:7;display:none;align-items:center;justify-content:center;background:rgba(2,4,8,.5);padding:16px}#b3d .b3end.on{display:flex}
#b3d .b3end>div{text-align:center;max-width:460px;background:rgba(12,18,26,.92);border:1px solid rgba(242,196,90,.5);border-radius:18px;padding:26px 24px;animation:b3in .5s cubic-bezier(.2,.9,.3,1.3)}@keyframes b3in{from{transform:scale(.7);opacity:0}}
#b3d .b3big{font-family:Cinzel,Georgia,serif;font-size:44px;color:#ffd36b;text-shadow:0 0 24px rgba(255,200,80,.6)}#b3d .b3end.lose .b3big{color:#ff9a7a;text-shadow:0 0 24px rgba(255,90,60,.5)}
#b3d .b3prize{display:grid;grid-template-columns:auto auto;gap:6px 18px;justify-content:center;margin:14px 0 18px;text-align:left}#b3d .b3prize span{color:#aab6c2}#b3d .b3prize b{font-variant-numeric:tabular-nums}
#b3d.b3hurt::after{content:'';position:absolute;inset:0;pointer-events:none;z-index:2;box-shadow:inset 0 0 140px rgba(255,20,20,.75);animation:b3hurt .6s ease-out forwards}@keyframes b3hurt{to{opacity:0}}
#b3d .mu{color:#aab6c2}
@media (max-width:1100px){#b3d .b3top{width:min(560px,calc(100% - 300px));min-width:0;top:calc(58px + env(safe-area-inset-top))}}
@media (max-width:820px){#b3d .b3top{width:calc(100% - 24px);top:calc(58px + env(safe-area-inset-top))}#b3d .b3name{font-size:16px}#b3d .b3board{top:calc(160px + env(safe-area-inset-top));bottom:auto;left:50%;right:auto;transform:translateX(-50%);width:auto;max-width:calc(100% - 24px);display:flex;flex-wrap:nowrap;gap:10px;align-items:center;padding:3px 10px;border-radius:99px;font-size:11px;background:rgba(6,10,16,.42);border-color:rgba(255,255,255,.08);backdrop-filter:none;white-space:nowrap;overflow:hidden}#b3d .b3board>b{display:none}#b3d .b3board div{padding:0;gap:4px;min-width:0}#b3d .b3board em{max-width:84px}#b3d .b3board div:nth-child(n+5):not(.me){display:none}
 #b3d .b3me{width:calc(100% - 150px)}#b3d .b3fb{width:92px;height:92px}#b3d .b3keys{display:none}#b3d .b3msg{font-size:18px}#b3d .b3btn{height:36px;padding:0 11px;font-size:13px}}
@media (prefers-reduced-motion:reduce){#b3d .b3end>div{animation:none}#b3d.b3hurt::after{animation-duration:.01s}}`; document.head.appendChild(s); }
