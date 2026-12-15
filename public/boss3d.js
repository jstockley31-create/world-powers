/* World Powers: WORLD BOSS 3D sea battle (Dec 14, owner).
   Loaded only when a player presses "Join the battle". Each nation sails its own ship flying its flag, fires at the boss,
   and dodges the boss's attacks (a red circle on the water shows where each one will land). Ships near an ally slowly repair.
   The server decides damage, health, prizes and where the boss strikes; this file only draws and steers. */
import * as THREE from '/vendor/three-170.min.js';

let R = null;
export function open(ctx) { if (R) { R.focus(); return; } try { R = arena(ctx); } catch (e) { console.error(e); R = null; throw e; } }
export function isOpen() { return !!R; }

const XW = 70, Z0 = 55, ZD = 75; // the ships' box: x -1..1 → ±70, y 0..1 → 55..130 from the boss
const toW = (x, y) => [x * XW, Z0 + y * ZD];
const THEMES = {
  armada: { top: 0x1b1838, hor: 0xe7774a, fog: 0x5b3a48, deep: 0x0b2433, shal: 0x1f5a6a, sun: 0xffb27a, sunDir: [-.5, .16, -.85], amp: 1.35, stars: 0, hemi: [0xffc9a8, 0x1a2430, .75], dl: 1.7, light: 0xffc8a0 },
  rogue: { top: 0x02050c, hor: 0x0f4652, fog: 0x08262e, deep: 0x041520, shal: 0x0d3c48, sun: 0x9ff4ff, sunDir: [.4, .3, -.85], amp: .9, stars: 1, hemi: [0x7fe9ff, 0x0a0f18, .6], dl: 1.2, light: 0xbfefff },
  kraken: { top: 0x040b0a, hor: 0x35584a, fog: 0x1c3530, deep: 0x06150f, shal: 0x184236, sun: 0xd8ffe4, sunDir: [.3, .22, -.9], amp: 1.6, stars: 1, hemi: [0xb6f0cf, 0x0b1210, .55], dl: 1.1, light: 0xd0ffe0 } };

function arena(ctx) {
  const coarse = matchMedia('(pointer:coarse)').matches, reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let V = ctx.view() || {}; const kind = THEMES[V.k] ? V.k : 'armada', TH = THEMES[kind];
  let alive = true, raf = 0, last = performance.now(), T = 0, off = 0; // off: server clock minus ours
  const sNow = () => Date.now() + off;
  /* ---------- page ---------- */
  injectCss();
  const root = document.createElement('div'); root.id = 'b3d'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'World boss battle');
  root.innerHTML = `<canvas class="b3c" aria-hidden="true"></canvas>
  <div class="b3load"><div class="b3spin"></div><b>Sailing to the battle…</b></div>
  <div class="b3top"><div class="b3name"><span class="b3ic">${V.ic || '🏴‍☠️'}</span><b>${ctx.esc(V.n || 'World boss')}</b><span class="b3time" id="b3time"></span></div>
   <div class="b3hp" role="progressbar" aria-label="Boss health" aria-valuemin="0" aria-valuemax="100"><i class="b3hpl"></i><i class="b3hpf"></i><s style="left:25%"></s><s style="left:50%"></s><s style="left:75%"></s><span id="b3hpt"></span></div>
   <div class="b3sub" id="b3sub"></div></div>
  <button class="b3leave" type="button" data-b3="leave" aria-label="Leave the battle">✕ Leave</button>
  <button class="b3mute" type="button" data-b3="mute" aria-label="Sound on or off">🔊</button>
  <div class="b3board" id="b3board" aria-label="Top attackers"></div>
  <div class="b3me"><div class="b3hull"><span>Hull</span><div><i id="b3hullf"></i></div><b id="b3hullt">100</b></div><div class="b3stats" id="b3stats">Damage 0</div></div>
  <div class="b3fire"><button type="button" class="b3fb" data-b3="fire" aria-label="Fire the cannons"><i id="b3ring"></i><span>FIRE</span></button>
   <label class="b3auto"><input type="checkbox" id="b3auto"> Auto-fire</label><div class="b3keys">${coarse ? 'Drag on the left to steer' : 'WASD / arrows to steer · Space to fire · F auto-fire'}</div></div>
  <div class="b3msg" id="b3msg" aria-live="polite"></div>
  <div class="b3stick" id="b3stick"><i></i></div>
  <div class="b3help" id="b3help"><div><b>⚓ Sea battle</b><p>${coarse ? 'Drag anywhere on the left half to steer your ship.' : 'Steer with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or the arrow keys.'} Fire with ${coarse ? 'the Fire button' : '<kbd>Space</kbd> or the Fire button'} (or switch on Auto-fire).</p>
   <p><span class="b3red">Red circles</span> show where the boss will strike next: sail out of them before they fill up! If your hull breaks, your ship sinks and comes back after a short repair.</p><p>💚 Sail close to an ally to repair each other. Every shot costs a few troops.</p><button type="button" data-b3="help">Let's go!</button></div></div>
  <div class="b3end" id="b3end"></div>`;
  document.body.appendChild(root); document.body.classList.add('b3on');
  const $ = id => root.querySelector('#' + id), cv = root.querySelector('.b3c');
  let muted = false; try { muted = localStorage.getItem('b3mute') === '1'; } catch (e) {} root.querySelector('.b3mute').textContent = muted ? '🔇' : '🔊';
  try { if (localStorage.getItem('b3help') === '1') $('b3help').remove(); } catch (e) {}

  /* ---------- sound (made on the fly, no files) ---------- */
  let AC = null, master = null, noiseBuf = null, amb = null;
  function audio() { if (AC || muted) return; try { AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = .55; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = AC.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; const g = AC.createGain(); g.gain.value = .07; n.connect(f); f.connect(g); g.connect(master); n.start(); amb = g; } catch (e) { AC = null; } }
  function snd(type, vol = 1) { if (!AC || muted) return; try { const t = AC.currentTime, g = AC.createGain(); g.connect(master);
    if (type === 'laser') { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(90, t + .45); g.gain.setValueAtTime(.12 * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .5); o.connect(g); o.start(t); o.stop(t + .5); return; }
    if (type === 'horn') { for (const fr of [110, 165]) { const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; o.connect(lp); lp.connect(g); o.start(t); o.stop(t + 1.4); } g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.13 * vol, t + .15); g.gain.exponentialRampToValueAtTime(.001, t + 1.4); return; }
    if (type === 'blip') { const o = AC.createOscillator(); o.frequency.setValueAtTime(660, t); o.frequency.exponentialRampToValueAtTime(990, t + .08); g.gain.setValueAtTime(.08 * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + .12); o.connect(g); o.start(t); o.stop(t + .13); return; }
    const s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(); const len = type === 'splash' ? .55 : type === 'boom' ? .9 : .5;
    f.type = type === 'splash' ? 'bandpass' : 'lowpass'; f.frequency.setValueAtTime(type === 'splash' ? 1500 : type === 'boom' ? 900 : 1800, t); f.frequency.exponentialRampToValueAtTime(type === 'splash' ? 500 : 120, t + len);
    g.gain.setValueAtTime(Math.min(1, (type === 'boom' ? .9 : .55) * vol), t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(f); f.connect(g); s.start(t, Math.random()); s.stop(t + len);
    if (type === 'boom' || type === 'cannon') { const o = AC.createOscillator(), g2 = AC.createGain(); o.frequency.setValueAtTime(type === 'boom' ? 70 : 110, t); o.frequency.exponentialRampToValueAtTime(35, t + .4); g2.gain.setValueAtTime(.5 * vol, t); g2.gain.exponentialRampToValueAtTime(.001, t + .45); o.connect(g2); g2.connect(master); o.start(t); o.stop(t + .46); } } catch (e) {} }

  /* ---------- 3D ---------- */
  let renderer = null, ok3d = true;
  try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: !coarse, powerPreference: 'high-performance' }); } catch (e) { ok3d = false; }
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, .5, 1400);
  if (renderer) { renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.25 : 1.75)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace; }
  scene.fog = new THREE.Fog(TH.fog, 120, 520);
  const sunDir = new THREE.Vector3(...TH.sunDir).normalize();
  scene.add(new THREE.HemisphereLight(TH.hemi[0], TH.hemi[1], TH.hemi[2])); const dl = new THREE.DirectionalLight(TH.light, TH.dl); dl.position.copy(sunDir).multiplyScalar(200); scene.add(dl);
  const flashL = []; for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffa04a, 0, 90, 1.6); scene.add(l); flashL.push(l); }
  // sky dome
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color(TH.top) }, uHor: { value: new THREE.Color(TH.hor) }, uSun: { value: new THREE.Color(TH.sun) }, uDir: { value: sunDir }, uFlash: { value: 0 } },
    vertexShader: 'varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 uTop,uHor,uSun,uDir;uniform float uFlash;varying vec3 vD;void main(){float y=max(vD.y,0.);vec3 c=mix(uHor,uTop,pow(y,.45));float s=max(dot(vD,uDir),0.);c+=uSun*(pow(s,700.)*3.+pow(s,8.)*.35);c+=vec3(.7,.75,.9)*uFlash*(1.-y*.6);gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
  scene.add(sky);
  if (TH.stars) { const n = 700, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, y = .08 + Math.random() * .92, r = Math.sqrt(1 - y * y); p.set([Math.cos(a) * r * 850, y * 850, Math.sin(a) * r * 850], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .8 }))); }
  // ocean
  const AMP = TH.amp, WAVE = `uniform float uT,uA;float H(vec2 p){return uA*(.55*sin(.045*p.x+.9*uT)+.45*sin(.048*p.y+.035*p.x+1.3*uT)+.25*sin(.11*(p.x+p.y)+1.7*uT)+.15*sin(.17*(p.x*.6-p.y)+2.3*uT));}`;
  const waveH = (x, z, t) => AMP * (.55 * Math.sin(.045 * x + .9 * t) + .45 * Math.sin(.048 * z + .035 * x + 1.3 * t) + .25 * Math.sin(.11 * (x + z) + 1.7 * t) + .15 * Math.sin(.17 * (x * .6 - z) + 2.3 * t));
  const seaU = { uT: { value: 0 }, uA: { value: AMP }, uDeep: { value: new THREE.Color(TH.deep) }, uShal: { value: new THREE.Color(TH.shal) }, uSky: { value: new THREE.Color(TH.hor).lerp(new THREE.Color(TH.top), .35) }, uSun: { value: new THREE.Color(TH.sun) }, uDir: { value: sunDir }, uFog: { value: new THREE.Color(TH.fog) } };
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400, coarse ? 110 : 170, coarse ? 110 : 170), new THREE.ShaderMaterial({ uniforms: seaU,
    vertexShader: WAVE + 'varying vec3 vW;varying float vH;void main(){vec4 w=modelMatrix*vec4(position,1.);float h=H(w.xz);w.y+=h;vH=h;vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: WAVE + `uniform vec3 uDeep,uShal,uSky,uSun,uDir,uFog;varying vec3 vW;varying float vH;
     void main(){vec2 p=vW.xz;float e=.7;float hx=H(p+vec2(e,0.))-H(p-vec2(e,0.)),hz=H(p+vec2(0.,e))-H(p-vec2(0.,e));
      float rx=.09*cos(p.x*.9+uT*3.1)+.06*cos((p.x+p.y)*1.7+uT*4.)+.04*cos(p.x*2.9-uT*5.),rz=.09*cos(p.y*1.1-uT*2.7)+.06*cos((p.x+p.y)*1.7+uT*4.)+.04*cos(p.y*3.3+uT*4.6);
      vec3 n=normalize(vec3(-hx/(2.*e)-rx,1.,-hz/(2.*e)-rz));vec3 v=normalize(cameraPosition-vW);float fr=pow(1.-max(dot(n,v),0.),4.)*.8+.06;
      vec3 c=mix(uDeep,uShal,clamp(vH/uA*.35+.45,0.,1.)*.7);c=mix(c,uSky,fr);vec3 hv=normalize(uDir+v);c+=uSun*(pow(max(dot(n,hv),0.),220.)*2.2+pow(max(dot(n,hv),0.),24.)*.08);
      float f=smoothstep(uA*.95,uA*1.45,vH+.35*sin(p.x*.37+uT*.8)*sin(p.y*.41-uT*.6));c=mix(c,vec3(.82,.88,.92),f*.55);
      float d=length(vW-cameraPosition);c=mix(c,uFog,smoothstep(150.,560.,d));gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` }));
  sea.rotation.x = -Math.PI / 2; sea.position.z = 40; scene.add(sea);

  /* ---------- particles ---------- */
  function pool(n, blend) { const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: blend, uniforms: { uS: { value: 400 } },
      vertexShader: 'attribute vec4 aCol;attribute float aSize;uniform float uS;varying vec4 vC;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aSize*uS/max(.5,-mv.z);gl_Position=projectionMatrix*mv;vC=aCol;}',
      fragmentShader: 'varying vec4 vC;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,.05,d);if(a<.01)discard;gl_FragColor=vec4(vC.rgb,vC.a*a);}' });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
    const P = { n, i: 0, life: new Float32Array(n), max: new Float32Array(n), v: new Float32Array(n * 3), s0: new Float32Array(n), s1: new Float32Array(n), c: new Float32Array(n * 4), gr: new Float32Array(n), dr: new Float32Array(n), pos, col, size, g, m };
    P.add = (x, y, z, vx, vy, vz, life, s0, s1, r, gg, b, a, grav = 0, drag = 0) => { const i = P.i; P.i = (P.i + 1) % n; pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; P.v[i * 3] = vx; P.v[i * 3 + 1] = vy; P.v[i * 3 + 2] = vz;
      P.life[i] = life; P.max[i] = life; P.s0[i] = s0; P.s1[i] = s1; P.c[i * 4] = r; P.c[i * 4 + 1] = gg; P.c[i * 4 + 2] = b; P.c[i * 4 + 3] = a; P.gr[i] = grav; P.dr[i] = drag; };
    P.step = dt => { for (let i = 0; i < n; i++) { if (P.life[i] <= 0) { if (size[i]) size[i] = 0; continue; } P.life[i] -= dt; const k = Math.max(0, P.life[i] / P.max[i]), dd = Math.max(0, 1 - P.dr[i] * dt);
      P.v[i * 3] *= dd; P.v[i * 3 + 1] = P.v[i * 3 + 1] * dd - P.gr[i] * dt; P.v[i * 3 + 2] *= dd; pos[i * 3] += P.v[i * 3] * dt; pos[i * 3 + 1] += P.v[i * 3 + 1] * dt; pos[i * 3 + 2] += P.v[i * 3 + 2] * dt;
      size[i] = P.s1[i] + (P.s0[i] - P.s1[i]) * k; col[i * 4] = P.c[i * 4]; col[i * 4 + 1] = P.c[i * 4 + 1] * (blend === THREE.AdditiveBlending ? .55 + .45 * k : 1); col[i * 4 + 2] = P.c[i * 4 + 2] * (blend === THREE.AdditiveBlending ? k : 1); col[i * 4 + 3] = P.c[i * 4 + 3] * Math.min(1, k * 2.2); }
      g.attributes.position.needsUpdate = g.attributes.aCol.needsUpdate = g.attributes.aSize.needsUpdate = true; };
    return P; }
  const FX = pool(coarse ? 1800 : 3200, THREE.AdditiveBlending), SM = pool(coarse ? 900 : 1600, THREE.NormalBlending);
  const rnd = (a, b) => a + Math.random() * (b - a);
  function boom(p, s = 1, sound = true) { for (let i = 0; i < 26 * s; i++) { const a = rnd(0, 6.283), u = rnd(-1, 1), sp = rnd(4, 16) * s, r = Math.sqrt(1 - u * u); FX.add(p.x, p.y, p.z, Math.cos(a) * r * sp, u * sp + 4, Math.sin(a) * r * sp, rnd(.35, .8), rnd(2.5, 5) * s, rnd(5, 9) * s, 1, rnd(.55, .8), .25, 1, 6, 2.5); }
    for (let i = 0; i < 14 * s; i++) FX.add(p.x, p.y, p.z, rnd(-22, 22) * s, rnd(6, 26) * s, rnd(-22, 22) * s, rnd(.4, 1), .7 * s, .2, 1, .85, .5, 1, 28, .6);
    for (let i = 0; i < 9 * s; i++) SM.add(p.x + rnd(-2, 2), p.y, p.z + rnd(-2, 2), rnd(-3, 3), rnd(3, 8), rnd(-3, 3), rnd(1.4, 2.6), rnd(4, 6) * s, rnd(11, 18) * s, .16, .14, .13, .55, -1, .8);
    const L = flashL.find(l => l.intensity < .1) || flashL[0]; L.position.copy(p); L.intensity = 900 * s; L.userData.t = .35;
    if (sound) snd('boom', Math.min(1, 40 / Math.max(20, cam.position.distanceTo(p))) * s); }
  function splash(p, s = 1) { for (let i = 0; i < 46 * s; i++) { const a = rnd(0, 6.283), r = rnd(0, 2.2) * s; SM.add(p.x + Math.cos(a) * r, .5, p.z + Math.sin(a) * r, Math.cos(a) * rnd(1, 7) * s, rnd(9, 24) * s, Math.sin(a) * rnd(1, 7) * s, rnd(.7, 1.3), rnd(1.2, 2.2) * s, rnd(2.5, 4) * s, .85, .92, 1, .9, 26, .3); }
    for (let i = 0; i < 18 * s; i++) { const a = i / 18 * 6.283; SM.add(p.x, .4, p.z, Math.cos(a) * 9 * s, .5, Math.sin(a) * 9 * s, .9, 2 * s, 3.5 * s, .9, .95, 1, .55, 0, 1.4); }
    snd('splash', Math.min(1, 50 / Math.max(20, cam.position.distanceTo(p))) * s); }

  /* ---------- textures ---------- */
  const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const tex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  function clothShade(g, w, h) { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(0,0,0,.28)'); gr.addColorStop(.18, 'rgba(0,0,0,0)'); gr.addColorStop(.82, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 2; for (let x = w / 6; x < w; x += w / 6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); }
  function skullTex(bg, fg, stripe) { const c = mkCanvas(256, 256), g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 256, 256); if (stripe) { g.fillStyle = stripe; g.fillRect(0, 200, 256, 26); }
    g.fillStyle = fg; g.save(); g.translate(128, 112); g.lineCap = 'round'; g.strokeStyle = fg; g.lineWidth = 16; for (const s of [1, -1]) { g.beginPath(); g.moveTo(-62 * s, -40); g.lineTo(62 * s, 70); g.stroke(); for (const [x, y] of [[-62 * s, -40], [62 * s, 70]]) { g.beginPath(); g.arc(x + (s > 0 ? -6 : 6) * Math.sign(x), y, 11, 0, 7); g.fill(); } }
    g.beginPath(); g.ellipse(0, -6, 44, 40, 0, 0, 7); g.fill(); g.fillRect(-24, 22, 48, 26); g.fillStyle = bg; g.beginPath(); g.ellipse(-17, -6, 12, 14, 0, 0, 7); g.ellipse(17, -6, 12, 14, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(0, 8); g.lineTo(-7, 20); g.lineTo(7, 20); g.fill();
    for (let x = -16; x <= 16; x += 10) g.fillRect(x - 2, 34, 4, 14); g.restore();
    // tattered bottom edge
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(0, 256); for (let x = 0; x <= 256; x += 16) g.lineTo(x, 236 - Math.random() * 26 * (x % 32 ? 1 : .4)); g.lineTo(256, 256); g.fill(); g.globalCompositeOperation = 'source-over'; clothShade(g, 256, 256); return tex(c); }
  function plainSail(col) { const c = mkCanvas(128, 128), g = c.getContext('2d'); g.fillStyle = '#efe6d2'; g.fillRect(0, 0, 128, 128); g.fillStyle = col; g.fillRect(0, 96, 128, 16); clothShade(g, 128, 128); return tex(c); }
  const flagCache = new Map();
  function flagTex(u, n, cb) { const key = u + '|' + JSON.stringify((n && n.flag) || null) + (n && n.color); if (flagCache.has(key)) return flagCache.get(key);
    const c = mkCanvas(240, 160), g = c.getContext('2d'), col = (n && n.color) || '#8b98a5'; g.fillStyle = col; g.fillRect(0, 0, 240, 160); g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(120, 80, 34, 0, 7); g.fill(); clothShade(g, 240, 160);
    const t = tex(c); flagCache.set(key, t);
    if (n && n.flag && ctx.flagSVG) try { let svg = String(ctx.flagSVG(n.flag, 240, 160)); if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'); const im = new Image();
      im.onload = () => { try { g.clearRect(0, 0, 240, 160); g.drawImage(im, 0, 0, 240, 160); clothShade(g, 240, 160); t.needsUpdate = true; } catch (e) {} }; im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); } catch (e) {}
    return t; }
  function labelTex(text, color, sub) { const c = mkCanvas(512, 128), g = c.getContext('2d'); g.font = '700 46px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = Math.min(500, g.measureText(text).width + 40); g.fillStyle = 'rgba(6,10,16,.62)'; rr(g, 256 - w / 2, 20, w, 66, 18); g.fill(); g.fillStyle = color; g.shadowColor = '#000'; g.shadowBlur = 6; g.fillText(text.length > 22 ? text.slice(0, 21) + '…' : text, 256, 54); return tex(c); }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  /* ---------- ships ---------- */
  const WOOD = new THREE.MeshStandardMaterial({ color: 0x5b3a22, roughness: .85 }), WOOD2 = new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: .8 }), DARKW = new THREE.MeshStandardMaterial({ color: 0x24160e, roughness: .9 });
  const GOLD = new THREE.MeshStandardMaterial({ color: 0xd4a64a, metalness: .8, roughness: .35 }), IRON = new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: .7, roughness: .45 });
  function hullGeo(L, W, H) { const s = new THREE.Shape(); s.moveTo(0, L * .5); s.bezierCurveTo(W * .42, L * .36, W * .5, L * .1, W * .5, -L * .2); s.lineTo(W * .42, -L * .5); s.lineTo(-W * .42, -L * .5); s.lineTo(-W * .5, -L * .2); s.bezierCurveTo(-W * .5, L * .1, -W * .42, L * .36, 0, L * .5);
    const g = new THREE.ExtrudeGeometry(s, { depth: H, bevelEnabled: true, bevelThickness: H * .08, bevelSize: W * .04, bevelSegments: 2, curveSegments: 10 }); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = Math.max(0, Math.min(1, y / H)), z = p.getZ(i); p.setX(i, p.getX(i) * (.45 + .55 * Math.pow(k, .6))); p.setZ(i, z * (.86 + .14 * k)); p.setY(i, y + Math.max(0, z / L - .1) * H * .55 * k + Math.max(0, -z / L - .3) * H * .4 * k); }
    g.computeVertexNormals(); g.translate(0, -H * .45, 0); return { g, s }; }
  function sailGeo(w, h, bulge) { const g = new THREE.PlaneGeometry(w, h, 8, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w + .5, v = p.getY(i) / h + .5; p.setZ(i, -Math.sin(Math.PI * u) * Math.sin(Math.PI * (.15 + .85 * v)) * bulge); } g.computeVertexNormals(); return g; }
  function makeShip(o) { // o: {L, band, mainTex, foreTex, flag, masts, cannons, dark}
    const G = new THREE.Group(), L = o.L, W = L * .34, H = L * .2, hm = o.dark ? DARKW : WOOD; const { g, s } = hullGeo(L, W, H); const hull = new THREE.Mesh(g, hm); G.add(hull);
    const band = new THREE.Mesh(hullGeo(L * 1.015, W * 1.03, H * .13).g, new THREE.MeshStandardMaterial({ color: o.band, roughness: .5, metalness: .2 })); band.position.y = H * .42; G.add(band);
    const deck = new THREE.Mesh(new THREE.ShapeGeometry(s, 8).rotateX(-Math.PI / 2), WOOD2); deck.scale.set(.92, 1, .9); deck.position.y = H * .5; G.add(deck);
    const castle = new THREE.Mesh(new THREE.BoxGeometry(W * .78, H * .7, L * .2), hm); castle.position.set(0, H * .82, L * .38); G.add(castle);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(W * .82, H * .08, L * .21), GOLD); rail.position.set(0, H * 1.18, L * .38); G.add(rail);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(L * .025, 8, 6), new THREE.MeshBasicMaterial({ color: o.lamp || 0xffc46b })); lamp.position.set(0, H * 1.5, L * .5); G.add(lamp);
    const masts = o.masts || 2, sails = [], ms = [];
    for (let i = 0; i < masts; i++) { const z = masts === 1 ? -L * .02 : L * (.22 - i * (.5 / (masts - 1))), mh = L * (i === (masts === 3 ? 1 : 0) ? .95 : .78);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(L * .012, L * .018, mh, 6), DARKW); m.position.set(0, H * .5 + mh / 2, z); G.add(m); ms.push([z, mh]);
      for (const [hy, sw, sh] of [[.82, W * 1.5, mh * .38], [.42, W * 1.85, mh * .42]]) { const yard = new THREE.Mesh(new THREE.CylinderGeometry(L * .008, L * .008, sw * 1.08, 5), DARKW); yard.rotation.z = Math.PI / 2; yard.position.set(0, H * .5 + mh * hy + sh * .5, z); G.add(yard);
        const main = i === (masts === 3 ? 1 : 0) && hy < .6, sm = new THREE.MeshStandardMaterial({ map: main ? o.mainTex : o.foreTex, side: THREE.DoubleSide, roughness: .9, alphaTest: .4, transparent: false });
        const sl = new THREE.Mesh(sailGeo(sw, sh, sw * .16), sm); sl.position.set(0, H * .5 + mh * hy, z - L * .015); G.add(sl); sails.push(sl); } }
    // the flag at the top of the tallest mast
    const fg = new THREE.PlaneGeometry(L * .3, L * .2, 8, 4); fg.translate(L * .15, 0, 0); const fl = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: o.flag, side: THREE.DoubleSide, roughness: .8 }));
    const tall = ms.reduce((a, b) => b[1] > a[1] ? b : a); fl.position.set(0, H * .5 + tall[1] - L * .1, tall[0]); fl.rotation.y = Math.PI / 2; G.add(fl); fl.userData.base = Float32Array.from(fg.attributes.position.array);
    const cans = []; if (o.cannons) for (const side of [1, -1]) for (let i = 0; i < o.cannons; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(L * .022, L * .026, L * .12, 8), IRON); c.rotation.z = Math.PI / 2; const z = L * (-.32 + .62 * i / Math.max(1, o.cannons - 1)); c.position.set(side * W * .5, H * .25, z); G.add(c); cans.push(c); }
    G.userData = { L, H, flag: fl, sails, cans, ph: Math.random() * 6 }; return G; }
  function waveFlag(fl, t, amp) { const p = fl.geometry.attributes.position, b = fl.userData.base; for (let i = 0; i < p.count; i++) { const x = b[i * 3]; p.array[i * 3 + 2] = Math.sin(x * 1.3 - t * 7) * amp * (x / (b[b.length - 3] || 1)); } p.needsUpdate = true; }

  /* ---------- the boss ---------- */
  const boss = new THREE.Group(); scene.add(boss); const bossMats = [], fireAnchors = [], extras = { escorts: [], drones: null, tent: [], eye: null, rings: [] };
  const regMats = o => o.traverse(m => { if (m.isMesh && m.material && m.material.emissive && !bossMats.includes(m.material)) { m.material = m.material.clone(); bossMats.push(m.material); m.material.userData.e0 = m.material.emissive.clone(); } });
  let bossHitPts;
  if (kind === 'armada') { const skull = skullTex('#141414', '#efeae0', '#8e1b1b');
    const s = makeShip({ L: 46, band: 0x8e1b1b, mainTex: skull, foreTex: skullTex('#1a1a1a', '#d9d2c4'), flag: skullTex('#0d0d0d', '#ffffff'), masts: 3, cannons: 9, dark: true, lamp: 0xff6a3a }); s.rotation.y = -Math.PI / 2 + .62; boss.add(s); regMats(s); extras.flag = s;
    for (let i = 0; i < 4; i++) { const e = makeShip({ L: 14, band: 0x5a1010, mainTex: skullTex('#181818', '#ddd'), foreTex: skullTex('#1c1c1c', '#ccc'), flag: skullTex('#0d0d0d', '#fff'), masts: 2, cannons: 3, dark: true }); scene.add(e); extras.escorts.push({ m: e, a: i * Math.PI / 2, r: 46 + i % 2 * 10 }); }
    bossHitPts = () => new THREE.Vector3(rnd(-18, 18), rnd(2, 12), rnd(-3, 6)); for (let i = 0; i < 9; i++) fireAnchors.push(new THREE.Vector3(rnd(-19, 19), rnd(4, 10), rnd(-3, 4))); }
  else if (kind === 'rogue') { const core = new THREE.Mesh(new THREE.IcosahedronGeometry(11, 1), new THREE.MeshStandardMaterial({ color: 0x1a1f26, metalness: .9, roughness: .3, flatShading: true, emissive: 0x000000 })); boss.add(core);
    const plates = new THREE.Mesh(new THREE.OctahedronGeometry(14, 0), new THREE.MeshStandardMaterial({ color: 0x2a3038, metalness: .85, roughness: .4, flatShading: true, emissive: 0x000000 })); plates.scale.set(1.4, .55, 1.4); boss.add(plates);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(4.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0xff2a2a })); eye.position.set(0, 0, 10.5); boss.add(eye); extras.eye = eye;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#ff3030'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); glow.scale.set(26, 26, 1); glow.position.copy(eye.position); boss.add(glow); extras.glow = glow;
    for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(19 + i * 4.5, .45, 8, 80), new THREE.MeshBasicMaterial({ color: i === 1 ? 0xff3b3b : 0x37e6ff })); r.rotation.x = Math.PI / 2 + i * .35; boss.add(r); extras.rings.push(r); }
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(1.6, 9, 6), plates.material); const a = i / 6 * 6.283; sp.position.set(Math.cos(a) * 17, 0, Math.sin(a) * 17); sp.lookAt(Math.cos(a) * 40, 0, Math.sin(a) * 40); sp.rotateX(Math.PI / 2); boss.add(sp); }
    const dg = new THREE.TetrahedronGeometry(1.4), dm = new THREE.MeshStandardMaterial({ color: 0x222831, emissive: 0xff2020, emissiveIntensity: .6, metalness: .8, roughness: .3 }); extras.drones = new THREE.InstancedMesh(dg, dm, 26); scene.add(extras.drones);
    const red = new THREE.PointLight(0xff3030, 1600, 160, 1.5); red.position.set(0, 0, 18); boss.add(red); boss.position.y = 22; regMats(boss);
    bossHitPts = () => new THREE.Vector3().randomDirection().multiplyScalar(rnd(6, 14)); for (let i = 0; i < 9; i++) fireAnchors.push(new THREE.Vector3().randomDirection().multiplyScalar(12)); }
  else { const skin = new THREE.MeshStandardMaterial({ color: 0xb2476a, roughness: .42, metalness: .15, emissive: 0x2a0816 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), skin); head.scale.set(1, 1.55, .95); head.position.y = 10; boss.add(head);
    const mant = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 16, 0, 6.283, 0, 1.6), skin); mant.position.set(0, 22, -2); mant.rotation.x = -.35; boss.add(mant);
    for (const s of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(2.6, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffd23a })); e.position.set(s * 5.5, 12, 8.2); boss.add(e); const pu = new THREE.Mesh(new THREE.BoxGeometry(.7, 3.2, .6), new THREE.MeshBasicMaterial({ color: 0x110800 })); pu.position.set(s * 5.5, 12, 10.6); boss.add(pu);
      const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#ffcc33'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); gl.scale.set(9, 9, 1); gl.position.set(s * 5.5, 12, 9); boss.add(gl); }
    const tg = new THREE.SphereGeometry(1, 12, 8); for (let i = 0; i < 8; i++) { const im = new THREE.InstancedMesh(tg, skin, 18); boss.add(im); extras.tent.push({ im, a: (i / 8) * 6.283 + .2, ph: Math.random() * 6 }); }
    const kl = new THREE.PointLight(0x9dffcf, 2600, 150, 1.4); kl.position.set(0, 30, 40); boss.add(kl); const kl2 = new THREE.PointLight(0xff7aa8, 900, 80, 1.5); kl2.position.set(0, 6, 22); boss.add(kl2);
    regMats(boss); bossHitPts = () => new THREE.Vector3(rnd(-8, 8), rnd(4, 24), rnd(-2, 8)); for (let i = 0; i < 9; i++) fireAnchors.push(new THREE.Vector3(rnd(-8, 8), rnd(6, 22), rnd(2, 8))); }
  function glowTex(col) { const c = mkCanvas(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, col); gr.addColorStop(.25, col + 'aa'); gr.addColorStop(1, col + '00'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c); }
  let bossFlash = 0, bossRage = 0;
  const bossPos = new THREE.Vector3();

  /* ---------- player ships ---------- */
  const ships = new Map(); const me = ctx.uid; let myX = 0, myY = .7, vx = 0, vy = 0, myHull = 100, mySunk = 0, myDmg = 0, myShots = 0, myLost = 0, lastFire = 0, SHOT = (V.shot || 2000);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: .7, blending: THREE.AdditiveBlending, depthWrite: false });
  function shipFor(u, name, col) { let S = ships.get(u); if (S) return S; const n = ctx.nation(u) || { name, color: col }, ft = flagTex(u, n);
    const m = makeShip({ L: u === me ? 10 : 9, band: new THREE.Color(col || n.color || '#888').getHex(), mainTex: ft, foreTex: plainSail(col || n.color || '#888'), flag: ft, masts: 2, cannons: 3 });
    scene.add(m); const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(u === me ? 'YOU · ' + (name || n.name || '') : (name || n.name || '?'), u === me ? '#ffd36b' : '#ffffff'), depthWrite: false, transparent: true })); lab.scale.set(16, 4, 1); lab.renderOrder = 5; scene.add(lab);
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(6, .5), new THREE.MeshBasicMaterial({ color: 0x48e07a, depthWrite: false, transparent: true })); scene.add(bar);
    let ring = null; if (u === me) { ring = new THREE.Mesh(new THREE.RingGeometry(6.5, 7.4, 48), ringMat); ring.rotation.x = -Math.PI / 2; scene.add(ring); }
    S = { u, m, lab, bar, ring, x: 0, y: .7, tx: 0, ty: .7, hull: 100, sunk: 0, dmg: 0, seen: performance.now(), yaw: 0, sinkT: 0, col }; ships.set(u, S); return S; }
  function dropShip(S) { for (const o of [S.m, S.lab, S.bar, S.ring]) if (o) scene.remove(o); ships.delete(S.u); }
  const shipW = S => { const [X, Z] = toW(S.x, S.y); return new THREE.Vector3(X, 0, Z); };

  /* ---------- shots and attacks ---------- */
  const balls = [], ballGeo = new THREE.SphereGeometry(.55, 10, 8), ballMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: .6, roughness: .4, emissive: 0x331100 });
  function cannonball(from, to, dur, onHit, big) { const m = new THREE.Mesh(ballGeo, ballMat); m.scale.setScalar(big ? 2.2 : 1); scene.add(m); balls.push({ m, from: from.clone(), to: to.clone(), t: 0, dur, h: from.distanceTo(to) * .2, onHit, big }); }
  const nums = [];
  function dmgNum(p, text, crit, mine) { const c = mkCanvas(256, 96), g = c.getContext('2d'); g.font = `900 ${crit ? 64 : 50}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(text, 128, 50); g.fillStyle = crit ? '#ffd23a' : mine ? '#ffffff' : '#ffb4a0'; g.fillText(text, 128, 50);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(c), depthTest: false, transparent: true })); s.renderOrder = 10; const k = crit ? 15 : mine ? 11 : 8; s.scale.set(k, k * .375, 1); s.position.copy(p); scene.add(s); nums.push({ s, t: 0, vx: rnd(-3, 3) }); }
  const warns = new Map(), slams = [], beams = [];
  const warnGeoR = new THREE.RingGeometry(.86, 1, 56), warnGeoD = new THREE.CircleGeometry(1, 48);
  function addWarn(v) { const [id, x, y, r, t0, t1, big, dmg] = v; if (warns.has(id)) return; const [X, Z] = toW(x, y), R_ = r * XW;
    const col = big ? 0xff7a1a : 0xff2a2a, gr = new THREE.Group(); const ring = new THREE.Mesh(warnGeoR, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false })); const disc = new THREE.Mesh(warnGeoD, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .32, blending: THREE.AdditiveBlending, depthWrite: false }));
    for (const o of [ring, disc]) { o.rotation.x = -Math.PI / 2; gr.add(o); } gr.position.set(X, .6, Z); gr.scale.setScalar(R_); scene.add(gr);
    const W = { id, X, Z, R: R_, t0, t1, big, dmg, gr, ring, disc, launched: false, done: false, checked: false }; warns.set(id, W); }
  function launchAttack(W) { const tgt = new THREE.Vector3(W.X, 0, W.Z), left = Math.max(250, W.t1 - sNow());
    if (kind === 'armada') { const from = bossPos.clone().add(new THREE.Vector3(rnd(-18, 18), 5, 8)); muzzle(from); snd('cannon', .6); cannonball(from, tgt, left / 1000, () => impact(W), W.big); }
    else if (kind === 'rogue') { const from = boss.localToWorld(extras.eye.position.clone()); beams.push({ from, to: tgt, t: 0, start: W.t1, W, m: null }); }
    else slams.push({ W, t: 0, start: W.t1 - 700, base: tgt.clone().add(new THREE.Vector3(rnd(-6, 6), 0, 9)), m: null }); }
  function muzzle(p) { for (let i = 0; i < 14; i++) FX.add(p.x, p.y, p.z, rnd(-3, 3), rnd(0, 3), rnd(6, 14), rnd(.15, .35), rnd(2, 3.5), rnd(4, 6), 1, .8, .4, 1, 0, 3); for (let i = 0; i < 6; i++) SM.add(p.x, p.y, p.z, rnd(-1, 1), rnd(1, 3), rnd(2, 6), rnd(1, 2), 3, 8, .3, .3, .3, .5, -1, .8); }
  function impact(W) { if (W.done) return; W.done = true; const p = new THREE.Vector3(W.X, .5, W.Z); splash(p, W.big ? 1.8 : 1.1); if (kind !== 'kraken') boom(p.clone().setY(1.5), W.big ? 1.3 : .7, false);
    if (myIn && !mySunk) { const S = ships.get(me); if (S) { const d = shipW(S).distanceTo(new THREE.Vector3(W.X, 0, W.Z)); if (d < W.R + 3.2 && !W.checked) { W.checked = true; hurtMe(W); } else if (d < W.R + 22) shake(.35); } } }
  async function hurtMe(W) { shake(1.2); flashRed(); snd('boom', 1); try { const r = await ctx.api('POST', '/api/boss', { op: 'hurt', v: W.id }); if (r && r.hull != null) { myHull = r.hull; if (r.sunk) { mySunk = r.sunk; msg('💥 Your ship has sunk! Repairs underway…', 'bad', 2500); snd('splash', 1); } else msg(`Hit! −${W.dmg} hull`, 'bad', 1200); } } catch (e) {} }
  let shakeA = 0; const shake = a => { if (!reduced) shakeA = Math.max(shakeA, a); };
  function flashRed() { root.classList.remove('b3hurt'); void root.offsetWidth; root.classList.add('b3hurt'); }

  /* ---------- firing ---------- */
  let myIn = false, fireBusy = false;
  async function fire() { audio(); const now = Date.now(); if (!myIn || done || mySunk > sNow() || now - lastFire < SHOT || fireBusy) return; lastFire = now; fireBusy = true; const S = ships.get(me); if (!S) { fireBusy = false; return; }
    const from = shipW(S).add(new THREE.Vector3(0, 3.5, -3)), to = bossPos.clone().add(bossHitPts()); muzzle(from); snd('cannon', .8); shake(.15);
    const shot = { dmg: null, crit: false, landed: false, to }; cannonball(from, to, Math.max(.7, from.distanceTo(to) / 120), () => { shot.landed = true; boom(to, .55); bossFlash = 1; if (shot.dmg) dmgNum(to.clone().add(new THREE.Vector3(0, 4, 0)), (shot.crit ? 'CRIT ' : '') + ctx.num(shot.dmg), shot.crit, true); });
    try { const r = await ctx.api('POST', '/api/boss', { op: 'fire', x: +myX.toFixed(3), y: +myY.toFixed(3) }); shot.dmg = r.dmg; shot.crit = r.crit; myDmg += r.dmg || 0; myShots++; myLost += r.lost || 0; if (r.fx) seenFx.add(r.fx);
      if (shot.landed && r.dmg) dmgNum(to.clone().add(new THREE.Vector3(0, 4, 0)), (r.crit ? 'CRIT ' : '') + ctx.num(r.dmg), r.crit, true); if (r.crit) { msg('💥 CRITICAL HIT!', 'gold', 900); snd('blip'); } }
    catch (e) { const m = String(e.message || e); if (!/Reload|repaired/i.test(m)) msg(m, 'bad', 2200); if (/troops|nation|over|Join/i.test(m)) auto.checked = false; } finally { fireBusy = false; } }

  /* ---------- server updates ---------- */
  const seenFx = new Set(); let done = false, endShown = false, phase = 0, lastPkt = 0, hpShown = 1, hpNow = 1, hpLag = 1;
  function onPkt(P) { if (!alive || !P || P.id !== V.id) return; lastPkt = performance.now(); off = P.now - Date.now(); hpNow = Math.max(0, P.hp / P.max); V.hp = P.hp; V.max = P.max; V.end = P.end;
    if (P.ph > phase) { phase = P.ph; bossRage = 1; snd('horn', 1); msg(P.ph === 2 ? '⚠ The boss is in a fury: attacks come much faster!' : '⚠ The boss is enraged: attacks come faster!', 'bad', 3000); }
    const seenU = new Set(); for (const [u, name, col, x, y, hull, sunk, dmg] of P.ships) { seenU.add(u); const S = shipFor(u, name, col); S.seen = performance.now(); S.hull = hull; S.dmg = dmg; S.sunk = sunk;
      if (u === me) { myHull = hull; if (sunk && !mySunk) mySunk = sunk; if (!sunk && mySunk && mySunk <= sNow()) mySunk = 0; } else { S.tx = x; S.ty = y; } }
    for (const S of [...ships.values()]) if (!seenU.has(S.u) && S.u !== me && performance.now() - S.seen > 4000) dropShip(S);
    for (const v of P.vol) addWarn(v);
    for (const f of P.fx) { const k = f[0] + ':' + f[1]; if (seenFx.has(k)) continue; seenFx.add(k); if (f[0] === me) continue; const S = ships.get(f[0]); if (!S) continue;
      const from = shipW(S).add(new THREE.Vector3(0, 3.2, -3)), to = bossPos.clone().add(bossHitPts()); muzzle(from); cannonball(from, to, Math.max(.7, from.distanceTo(to) / 120), () => { boom(to, .45, true); bossFlash = Math.max(bossFlash, .6); if (f[3]) dmgNum(to.clone().add(new THREE.Vector3(0, 4, 0)), 'CRIT ' + ctx.num(f[2]), true, false); }); }
    if (seenFx.size > 400) { const a = [...seenFx]; seenFx.clear(); a.slice(-200).forEach(k => seenFx.add(k)); }
    if (P.done && !done) finish(P.won); }
  function onView(v) { if (!alive || !v || !v.id) return; if (v.id !== V.id) { close(true); return; } V = Object.assign(V, v); if (v.me) { myDmg = Math.max(myDmg, v.me.dmg || 0); } if (v.done && !done) finish(v.won); if (endShown && v.me && v.me.pay) endCard(); board(); }
  const onB = e => onPkt(e.detail), onV = e => onView(e.detail); window.addEventListener('wp-bossa', onB); window.addEventListener('wp-boss', onV);

  /* ---------- HUD ---------- */
  let msgT = 0; function msg(t, cls, ms) { const el = $('b3msg'); el.textContent = t; el.className = 'b3msg on ' + (cls || ''); clearTimeout(msgT); msgT = setTimeout(() => { el.className = 'b3msg'; }, ms || 1600); }
  function board() { const top = (V.top || []).slice(0, 5), mi = V.me && V.me.rank; $('b3board').innerHTML = `<b>Top attackers</b>${top.map((t, i) => `<div class="${t.u === me ? 'me' : ''}"><span>${['🥇', '🥈', '🥉', '4', '5'][i]}</span><em>${ctx.esc(t.name)}</em><i>${ctx.num(t.dmg)}</i></div>`).join('') || '<div class="mu">No hits yet</div>'}${mi > 5 ? `<div class="me"><span>#${mi}</span><em>You</em><i>${ctx.num(myDmg)}</i></div>` : ''}`; }
  function hud() { const now = sNow(), left = Math.max(0, (V.end || now) - now), mm = Math.floor(left / 6e4), ss = Math.floor(left % 6e4 / 1e3);
    hpShown += (hpNow - hpShown) * .12; root.querySelector('.b3hpf').style.width = (hpShown * 100).toFixed(2) + '%'; hpLag += (hpShown - hpLag) * (hpLag > hpShown ? .025 : 1); root.querySelector('.b3hpl').style.width = (hpLag * 100).toFixed(2) + '%';
    $('b3hpt').textContent = `${ctx.num(Math.max(0, Math.round(V.hp || 0)))} / ${ctx.num(V.max || 0)} · ${Math.max(0, Math.round(hpNow * 1000) / 10)}%`; $('b3time').textContent = done ? '' : `${mm}:${String(ss).padStart(2, '0')}`;
    $('b3sub').textContent = `${ships.size} ship${ships.size === 1 ? '' : 's'} in the battle${phase ? phase === 2 ? ' · 🔥 FURY' : ' · 😡 ENRAGED' : ''}`;
    $('b3hullf').style.width = myHull + '%'; $('b3hullf').className = myHull < 35 ? 'lo' : myHull < 65 ? 'mid' : ''; $('b3hullt').textContent = mySunk > now ? `Sunk · ${Math.ceil((mySunk - now) / 1000)}s` : Math.round(myHull);
    $('b3stats').innerHTML = `Damage <b>${ctx.num(myDmg)}</b>${V.me && V.me.rank ? ` · #${V.me.rank}` : ''} · Shots <b>${ctx.num(myShots)}</b> · Troops lost <b>${ctx.num(myLost)}</b>`;
    const cd = Math.max(0, SHOT - (Date.now() - lastFire)), fb = root.querySelector('.b3fb'), ready = cd <= 0 && !(mySunk > now) && myIn && !done; fb.classList.toggle('ready', ready);
    $('b3ring').style.background = `conic-gradient(#ffd36b ${(1 - cd / SHOT) * 360}deg, rgba(255,255,255,.08) 0)`; }

  /* ---------- controls ---------- */
  const keys = {}; const kd = e => { if (e.target && /input|textarea|select/i.test(e.target.tagName) && e.target.type !== 'checkbox') return; const k = e.key.toLowerCase(); keys[k] = true;
    if (k === ' ' || k === 'enter') { e.preventDefault(); fire(); } if (k === 'f') auto.checked = !auto.checked; if (k === 'escape') close(); if (k.startsWith('arrow')) e.preventDefault(); audio(); };
  const ku = e => { keys[e.key.toLowerCase()] = false; }; window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  const auto = $('b3auto'); let stick = null; const stk = $('b3stick');
  root.addEventListener('pointerdown', e => { audio(); const b = e.target.closest('[data-b3]'); if (b) return; if (e.target !== cv) return;
    if (coarse && e.clientX < innerWidth * .55) { stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 }; stk.style.left = e.clientX + 'px'; stk.style.top = e.clientY + 'px'; stk.classList.add('on'); cv.setPointerCapture(e.pointerId); }
    else fire(); });
  root.addEventListener('pointermove', e => { if (!stick || e.pointerId !== stick.id) return; let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0; const l = Math.hypot(dx, dy), m = 56; if (l > m) { dx *= m / l; dy *= m / l; } stick.dx = dx / m; stick.dy = dy / m; stk.firstChild.style.transform = `translate(${dx}px,${dy}px)`; });
  const endStick = e => { if (stick && e.pointerId === stick.id) { stick = null; stk.classList.remove('on'); stk.firstChild.style.transform = ''; } }; root.addEventListener('pointerup', endStick); root.addEventListener('pointercancel', endStick);
  root.addEventListener('click', e => { const b = e.target.closest('[data-b3]'); if (!b) return; const k = b.dataset.b3;
    if (k === 'fire') fire(); else if (k === 'leave') close(); else if (k === 'help') { $('b3help').remove(); try { localStorage.setItem('b3help', '1'); } catch (er) {} snd('blip'); }
    else if (k === 'mute') { muted = !muted; b.textContent = muted ? '🔇' : '🔊'; try { localStorage.setItem('b3mute', muted ? '1' : '0'); } catch (er) {} if (muted && AC) { AC.close(); AC = null; } else audio(); }
    else if (k === 'home') close(); });

  /* ---------- resize ---------- */
  function size() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.fov = w < h ? 68 : 52; cam.updateProjectionMatrix(); if (renderer) renderer.setSize(w, h, false); const s = h * (renderer ? renderer.getPixelRatio() : 1) * .5 / Math.tan(cam.fov * Math.PI / 360); FX.m.uniforms.uS.value = SM.m.uniforms.uS.value = s; }
  addEventListener('resize', size); size();

  /* ---------- the loop ---------- */
  let sendT = 0, sentX = 9, sentY = 9; const camPos = new THREE.Vector3(0, 40, 200), camLook = new THREE.Vector3(), tmp = new THREE.Vector3();
  function frame(now) { if (!alive) return; raf = requestAnimationFrame(frame); if (document.hidden) { last = now; return; } const dt = Math.min(.05, (now - last) / 1000); last = now; T += dt; seaU.uT.value = T;
    // boss motion
    if (kind === 'armada') { bossPos.set(Math.sin(T * .09) * 16, 0, Math.sin(T * .05) * 4); boss.position.copy(bossPos); boss.position.y = waveH(bossPos.x, bossPos.z, T) * .6 - (dying ? dieT * 3.2 : 0); boss.rotation.z = Math.sin(T * .6) * .03 + (dying ? dieT * .12 : 0); boss.rotation.x = Math.sin(T * .45) * .02; boss.rotation.y = Math.cos(T * .09) * .08;
      waveFlag(extras.flag.userData.flag, T, 1.4); for (const e of extras.escorts) { e.a += dt * .12; const x = Math.cos(e.a) * e.r * 1.25, z = Math.sin(e.a) * e.r * .55 - 18; e.m.position.set(x, waveH(x, z, T) * .8 - (dying ? dieT * 2 : 0), z); e.m.rotation.y = -e.a + Math.PI; e.m.rotation.z = Math.sin(T + e.a) * .05; waveFlag(e.m.userData.flag, T + e.a, .6); } }
    else if (kind === 'rogue') { bossPos.set(Math.sin(T * .13) * 22, 22 + Math.sin(T * .7) * 2.5 - (dying ? dieT * dieT * 9 : 0), Math.cos(T * .1) * 6); boss.position.copy(bossPos); boss.rotation.y = Math.sin(T * .2) * .4; boss.rotation.z = dying ? dieT * .5 : Math.sin(T * .5) * .05;
      extras.rings.forEach((r, i) => { r.rotation.z += dt * (i % 2 ? -.6 : .45) * (1 + bossRage); }); const pul = .85 + Math.sin(T * 6) * .15 + bossRage * .4; extras.glow.scale.setScalar(24 * pul); extras.eye.scale.setScalar(1 + Math.sin(T * 9) * .04);
      const dm = new THREE.Matrix4(), q = new THREE.Quaternion(); for (let i = 0; i < 26; i++) { const a = T * (.5 + i % 3 * .15) + i * .24, r = 30 + (i % 4) * 4, y = Math.sin(T * 1.3 + i) * 8; tmp.set(bossPos.x + Math.cos(a) * r, bossPos.y + y, bossPos.z + Math.sin(a) * r); q.setFromEuler(new THREE.Euler(T * 2 + i, T * 3 + i, 0)); dm.compose(tmp, q, new THREE.Vector3(1, 1, 1).multiplyScalar(dying ? Math.max(.01, 1 - dieT) : 1)); extras.drones.setMatrixAt(i, dm); } extras.drones.instanceMatrix.needsUpdate = true; }
    else { bossPos.set(Math.sin(T * .07) * 10, 0, 0); boss.position.set(bossPos.x, Math.sin(T * .8) * 1.2 - 3 - (dying ? dieT * 14 : 0), 0); boss.rotation.y = Math.sin(T * .3) * .2; boss.rotation.z = Math.sin(T * .5) * .05;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); for (const tt of extras.tent) { const a = tt.a + Math.sin(T * .4 + tt.ph) * .15; for (let j = 0; j < 18; j++) { const f = j / 17, rr_ = 12 + f * 30, lift = Math.sin(f * Math.PI) * (10 + 6 * Math.sin(T * 1.1 + tt.ph)) - f * 6 + Math.sin(T * 2 + f * 6 + tt.ph) * 3 * f;
        tmp.set(Math.cos(a) * rr_ + Math.sin(T * 1.5 + f * 4 + tt.ph) * 2 * f, lift + 4, Math.sin(a) * rr_ * .7 + 6); sc.setScalar((1 - f * .82) * 3.2); m4.compose(tmp, q, sc); tt.im.setMatrixAt(j, m4); } tt.im.instanceMatrix.needsUpdate = true; } }
    if (escaping) { escT += dt; const e = escT * escT * 6; boss.position.z -= e; bossPos.z -= e; boss.position.y -= kind === 'kraken' ? escT * 3 : 0; for (const x of extras.escorts) x.m.position.z -= e; }
    // flashes and fires on the boss
    bossFlash = Math.max(0, bossFlash - dt * 5); bossRage = Math.max(0, bossRage - dt * .4); const eCol = new THREE.Color(1, .55, .3);
    for (const m of bossMats) { m.emissive.copy(m.userData.e0).lerp(eCol, Math.min(1, bossFlash * .7 + (phase ? .12 + .08 * Math.sin(T * 5) : 0))); }
    const fires = done ? 0 : Math.round((1 - hpNow) * fireAnchors.length); for (let i = 0; i < fires; i++) { if (Math.random() > dt * 22) continue; const p = boss.localToWorld(fireAnchors[i].clone()); FX.add(p.x + rnd(-1, 1), p.y, p.z + rnd(-1, 1), rnd(-1, 1), rnd(3, 7), rnd(-1, 1), rnd(.4, .9), rnd(2, 3.5), rnd(.5, 1), 1, .55, .2, .9, -2, .5); if (Math.random() < .35) SM.add(p.x, p.y + 1, p.z, rnd(-1, 1), rnd(4, 7), rnd(-1, 1), rnd(2, 4), 3, 12, .12, .11, .1, .45, -1, .3); }
    // my ship
    const S = myIn ? ships.get(me) : null; let mx = 0, my = 0; if (keys.a || keys.arrowleft) mx -= 1; if (keys.d || keys.arrowright) mx += 1; if (keys.w || keys.arrowup) my -= 1; if (keys.s || keys.arrowdown) my += 1; if (stick) { mx += stick.dx; my += stick.dy; }
    const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; } const sunkNow = mySunk > sNow(); if (sunkNow) { mx = my = 0; }
    vx += (mx * .42 - vx) * Math.min(1, dt * 3); vy += (my * .32 - vy) * Math.min(1, dt * 3); myX = Math.max(-1, Math.min(1, myX + vx * dt)); myY = Math.max(0, Math.min(1, myY + vy * dt));
    if (S) { S.x = myX; S.y = myY; if (now - sendT > 380 && (Math.abs(myX - sentX) > .004 || Math.abs(myY - sentY) > .004)) { sendT = now; sentX = myX; sentY = myY; ctx.api('POST', '/api/boss', { op: 'move', x: +myX.toFixed(3), y: +myY.toFixed(3) }).catch(() => {}); } }
    if (myIn && auto.checked) fire();
    // ships
    for (const sh of ships.values()) { if (sh.u !== me) { sh.x += (sh.tx - sh.x) * Math.min(1, dt * 4); sh.y += (sh.ty - sh.y) * Math.min(1, dt * 4); } const [X, Z] = toW(sh.x, sh.y), h = waveH(X, Z, T), sunk = sh.u === me ? sunkNow : sh.sunk > sNow();
      sh.sinkT = Math.max(0, Math.min(1, sh.sinkT + (sunk ? dt * .7 : -dt * 1.2))); const dx = bossPos.x - X, dz = bossPos.z - Z, yaw = Math.atan2(-dx, -dz), mvx = sh.u === me ? vx : (sh.tx - sh.x);
      sh.yaw += (yaw - sh.yaw) * Math.min(1, dt * 3); sh.m.position.set(X, h - .3 - sh.sinkT * 7, Z); sh.m.rotation.set((waveH(X, Z - 4, T) - waveH(X, Z + 4, T)) * .06 + sh.sinkT * .5, sh.yaw, -mvx * .35 + (waveH(X - 3, Z, T) - waveH(X + 3, Z, T)) * .08 + sh.sinkT * .7);
      waveFlag(sh.m.userData.flag, T + sh.m.userData.ph, .7); sh.lab.position.set(X, h + 12 - sh.sinkT * 6, Z); sh.lab.material.opacity = 1 - sh.sinkT * .7; sh.lab.visible = sh.u !== me; sh.bar.position.set(X, h + 10, Z); sh.bar.quaternion.copy(cam.quaternion); sh.bar.scale.x = Math.max(.02, sh.hull / 100); sh.bar.material.color.setHex(sh.hull < 35 ? 0xff4a4a : sh.hull < 65 ? 0xffc23a : 0x48e07a); sh.bar.visible = !sunk && sh.u !== me;
      if (sh.ring) { sh.ring.position.set(X, h + .2, Z); sh.ring.material.opacity = .45 + Math.sin(T * 4) * .2; sh.ring.visible = !sunk; }
      const sp = sh.u === me ? Math.hypot(vx, vy) : Math.hypot(sh.tx - sh.x, sh.ty - sh.y) * 4; if (!sunk && Math.random() < dt * (3 + sp * 40)) { const a = sh.yaw; SM.add(X + Math.sin(a) * 4.5 + rnd(-1, 1), h + .15, Z + Math.cos(a) * 4.5 + rnd(-1, 1), rnd(-.6, .6), .1, rnd(-.6, .6), 1.1, .8, 2.2 + sp * 4, .92, .97, 1, .32, 0, .6); }
      if (sunk && Math.random() < dt * 10) SM.add(X + rnd(-3, 3), .5, Z + rnd(-3, 3), 0, rnd(2, 4), 0, 1, .6, 1.2, .8, .9, 1, .7, 0, 0); }
    // repair sparkles on my ship when an ally is close
    if (S && !sunkNow && myHull < 100) { const ally = [...ships.values()].some(o => o !== S && !(o.sunk > sNow()) && Math.hypot(o.x - S.x, (o.y - S.y) * 1.4) < .16); if (ally && Math.random() < dt * 12) { const p = shipW(S); FX.add(p.x + rnd(-3, 3), rnd(1, 4), p.z + rnd(-4, 4), 0, rnd(2, 4), 0, .8, 1.4, .3, .3, 1, .5, .9, 0, 0); } }
    // cannonballs
    for (let i = balls.length - 1; i >= 0; i--) { const b = balls[i]; b.t += dt / b.dur; const k = Math.min(1, b.t); b.m.position.lerpVectors(b.from, b.to, k); b.m.position.y += b.h * 4 * k * (1 - k);
      if (Math.random() < .9) FX.add(b.m.position.x, b.m.position.y, b.m.position.z, 0, 0, 0, .25, b.big ? 2.4 : 1.2, .2, 1, .6, .25, .8, 0, 0); if (Math.random() < .3) SM.add(b.m.position.x, b.m.position.y, b.m.position.z, 0, .5, 0, .8, 1, 2.5, .5, .5, .5, .35, 0, 0);
      if (k >= 1) { scene.remove(b.m); balls.splice(i, 1); try { b.onHit && b.onHit(); } catch (e) {} } }
    // the boss's attacks
    const sn = sNow(); for (const W of warns.values()) { const f = Math.max(0, Math.min(1, (sn - W.t0) / Math.max(1, W.t1 - W.t0))); W.disc.scale.setScalar(Math.max(.01, f)); W.ring.material.opacity = .5 + .45 * Math.abs(Math.sin(T * (6 + f * 10))); W.gr.position.y = waveH(W.X, W.Z, T) + .5;
      if (S && !sunkNow && !W.done && f > .15 && now - incT > 1400 && shipW(S).distanceTo(new THREE.Vector3(W.X, 0, W.Z)) < W.R + 3.2) { incT = now; msg(W.big ? '⚠ BIG ATTACK INCOMING! Sail away!' : '⚠ Incoming! Move!', 'bad', 1100); }
      if (!W.launched && sn > W.t1 - (kind === 'armada' ? 1100 : kind === 'rogue' ? 600 : 800)) { W.launched = true; launchAttack(W); }
      if (!W.done && sn > W.t1 + (kind === 'armada' ? 400 : 120) && kind !== 'armada') impact(W); if (!W.done && sn > W.t1 + 900) impact(W);
      if (sn > W.t1 + 700) { W.gr.scale.multiplyScalar(1 + dt * 2); W.ring.material.opacity *= .85; W.disc.material.opacity *= .85; } if (sn > W.t1 + 1400) { scene.remove(W.gr); warns.delete(W.id); } }
    for (let i = beams.length - 1; i >= 0; i--) { const b = beams[i], tl = (sNow() - (b.start - 550)) / 1000; if (tl < .55) { extras.glow.scale.setScalar(26 + tl * 40); continue; }
      if (!b.m) { const from = boss.localToWorld(extras.eye.position.clone()), len = from.distanceTo(b.to); b.m = new THREE.Mesh(new THREE.CylinderGeometry(.9, .9, len, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3a3a, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false })); b.m.position.copy(from).add(b.to).multiplyScalar(.5); b.m.lookAt(b.to); b.m.rotateX(Math.PI / 2); scene.add(b.m); snd('laser', .9); }
      const k = (tl - .55) / .4; b.m.scale.x = b.m.scale.z = Math.max(.05, 1.6 * (1 - k)); b.m.material.opacity = .9 * (1 - k); if (k >= 1) { scene.remove(b.m); b.m.geometry.dispose(); beams.splice(i, 1); } }
    for (let i = slams.length - 1; i >= 0; i--) { const s = slams[i], tl = (sNow() - s.start) / 1000; if (tl < 0) continue; if (!s.m) { s.m = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), extras.tent[0].im.material, 14); scene.add(s.m); splash(s.base, .8); }
      const rise = Math.min(1, tl / .6), sl = Math.max(0, Math.min(1, (tl - .6) / .18)), sink = Math.max(0, (tl - 1.1) / .6), tgt = new THREE.Vector3(s.W.X, 0, s.W.Z), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      for (let j = 0; j < 14; j++) { const f = j / 13, up = new THREE.Vector3(s.base.x, f * 22 * rise, s.base.z), down = s.base.clone().lerp(tgt, f * 1.15).setY(2 + (1 - f) * 2), p = up.lerp(down, sl); p.y -= sink * 12; sc.setScalar((1 - f * .8) * 2.6); m4.compose(p, q, sc); s.m.setMatrixAt(j, m4); } s.m.instanceMatrix.needsUpdate = true;
      if (sl >= 1 && !s.W.done) impact(s.W); if (sink >= 1) { scene.remove(s.m); slams.splice(i, 1); } }
    // damage numbers, lights
    for (let i = nums.length - 1; i >= 0; i--) { const n = nums[i]; n.t += dt; n.s.position.y += dt * 7; n.s.position.x += n.vx * dt; n.s.material.opacity = Math.max(0, 1 - Math.max(0, n.t - .7) / .6); if (n.t > 1.3) { scene.remove(n.s); n.s.material.map.dispose(); n.s.material.dispose(); nums.splice(i, 1); } }
    for (const l of flashL) if (l.intensity > 0) { l.intensity *= Math.pow(.0005, dt); if (l.intensity < 5) l.intensity = 0; }
    if (kind !== 'rogue' && Math.random() < dt * .05) { sky.material.uniforms.uFlash.value = 1; setTimeout(() => snd('boom', .25), 400); } sky.material.uniforms.uFlash.value *= Math.pow(.02, dt);
    if (dying) dieStep(dt);
    FX.step(dt); SM.step(dt);
    // camera behind my ship, looking past it at the boss
    const focus = S ? shipW(S) : new THREE.Vector3(0, 0, Z0 + ZD * .7), dir = tmp.copy(focus).sub(bossPos).setY(0).normalize(), portrait = innerWidth < innerHeight;
    const want = focus.clone().addScaledVector(dir, portrait ? 52 : 42).setY(portrait ? 27 : 20), look = focus.clone().lerp(bossPos.clone().setY(kind === 'rogue' ? 16 : 10), .5);
    camPos.lerp(want, Math.min(1, dt * 2.5)); camLook.lerp(look, Math.min(1, dt * 3)); cam.position.copy(camPos); if (shakeA > .01) { cam.position.x += rnd(-1, 1) * shakeA; cam.position.y += rnd(-1, 1) * shakeA; shakeA *= Math.pow(.02, dt); } cam.lookAt(camLook);
    sky.position.copy(cam.position);
    if (renderer) renderer.render(scene, cam); hud(); }

  /* ---------- the end ---------- */
  let dying = false, dieT = 0, dieB = 0;
  function finish(won) { if (done) return; done = true; auto.checked = false; for (const W of warns.values()) { scene.remove(W.gr); } warns.clear();
    if (won) { dying = true; msg(`🏆 ${V.n} is going down!`, 'gold', 3000); snd('horn', 1); } else { msg(`${V.n} is escaping…`, 'bad', 3000); escaping = true; }
    setTimeout(() => { endShown = true; endCard(); ctx.api('GET', '/api/boss').then(onView).catch(() => {}); }, won ? 3600 : 3000); }
  let escaping = false, escT = 0, incT = 0;
  function dieStep(dt) { dieT = Math.min(1.4, dieT + dt * .35); dieB -= dt; if (dieB <= 0 && dieT < 1.2) { dieB = .12; boom(boss.localToWorld(bossHitPts()), rnd(.8, 1.6)); shake(.5); } }
  function endCard() { const won = !!V.won, p = V.me && V.me.pay, el = $('b3end'); el.className = 'b3end on ' + (won ? 'win' : 'lose');
    el.innerHTML = `<div><div class="b3big">${won ? 'VICTORY!' : 'IT ESCAPED'}</div><p>${won ? `${ctx.esc(V.n)} was defeated by ${V.n_ || ships.size} nation${(V.n_ || 0) === 1 ? '' : 's'} working together.` : `${ctx.esc(V.n)} got away. Everyone who fought gets half prizes.`}</p>
      ${p ? `<div class="b3prize"><span>Your place</span><b>#${p.rank} of ${p.of}</b><span>Your prize</span><b>${ctx.moneyS(p.amt)}${p.pr ? ` + ${p.pr} prestige` : ''}</b><span>Damage</span><b>${ctx.num(myDmg)}</b></div>` : myDmg ? '<p class="mu">Working out your prize…</p>' : '<p class="mu">You did not land a hit this time.</p>'}
      <button type="button" data-b3="home">Back to my nation</button></div>`; }

  /* ---------- open / close ---------- */
  function close(silent) { if (!alive) return; alive = false; cancelAnimationFrame(raf); removeEventListener('resize', size); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('wp-bossa', onB); window.removeEventListener('wp-boss', onV);
    if (!done && myIn) ctx.api('POST', '/api/boss', { op: 'leave' }).catch(() => {}); try { if (AC) AC.close(); } catch (e) {}
    try { scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); } }); renderer && renderer.dispose(); } catch (e) {}
    root.remove(); document.body.classList.remove('b3on'); R = null; if (!silent && ctx.onClose) ctx.onClose(); }
  // join
  (async () => { try { const r = await ctx.api('POST', '/api/boss', { op: 'join' }); myX = r.x; myY = r.y; myHull = r.hull; SHOT = r.shot || SHOT; myIn = true; const n = ctx.nation(me) || {}; const S = shipFor(me, n.name, n.color); S.x = myX; S.y = myY;
      const [X, Z] = toW(myX, myY); camPos.set(X * .6, 60, Z + 120); root.querySelector('.b3load').remove(); if (!ok3d) msg('3D graphics are not available on this device, but you can still fire.', '', 6000); }
    catch (e) { root.querySelector('.b3load').innerHTML = `<b>${ctx.esc(String(e.message || e))}</b><button type="button" data-b3="leave">Back</button>`; } })();
  board(); raf = requestAnimationFrame(frame);
  if (V.done) { done = true; endShown = true; endCard(); }
  return { focus() { root.focus && root.focus(); }, close };
}

function injectCss() { if (document.getElementById('b3css')) return; const s = document.createElement('style'); s.id = 'b3css'; s.textContent = `
#b3d{position:fixed;inset:0;z-index:9000;background:#05080c;color:#f2f5f8;font-family:Inter,system-ui,sans-serif;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden}
body.b3on{overflow:hidden}
#b3d .b3c{position:absolute;inset:0;width:100%;height:100%;display:block}
#b3d .b3load{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:radial-gradient(circle at 50% 40%,#122333,#05080c);z-index:5;font-size:18px}
#b3d .b3load button,#b3d .b3end button,#b3d .b3help button{padding:12px 22px;border-radius:12px;border:0;background:linear-gradient(180deg,#f2c45a,#c48a22);color:#1a1205;font:inherit;font-weight:800;cursor:pointer}
#b3d .b3spin{width:46px;height:46px;border-radius:50%;border:4px solid rgba(255,255,255,.15);border-top-color:#f2c45a;animation:b3sp 1s linear infinite}@keyframes b3sp{to{transform:rotate(360deg)}}
#b3d .b3top{position:absolute;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:min(640px,calc(100% - 200px));text-align:center;pointer-events:none;z-index:3}
#b3d .b3name{display:flex;align-items:center;justify-content:center;gap:10px;font-family:Cinzel,Georgia,serif;font-size:21px;letter-spacing:.04em;text-shadow:0 2px 8px #000}
#b3d .b3ic{font-size:26px}#b3d .b3time{font-family:'JetBrains Mono',ui-monospace,monospace;font-size:15px;color:#ffd36b;background:rgba(0,0,0,.45);padding:2px 9px;border-radius:8px}
#b3d .b3hp{position:relative;height:22px;margin-top:8px;border-radius:999px;background:rgba(10,4,6,.75);border:1px solid rgba(255,90,90,.55);overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.6)}
#b3d .b3hp i{position:absolute;left:0;top:0;bottom:0}#b3d .b3hpl{background:#ffe2a0;opacity:.55}#b3d .b3hpf{background:linear-gradient(90deg,#c41616,#ff4b2b 60%,#ff9a3c);box-shadow:0 0 18px rgba(255,70,40,.7)}
#b3d .b3hp s{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.35)}#b3d .b3hp span{position:relative;display:block;line-height:20px;font-size:12px;font-weight:800;text-shadow:0 1px 3px #000;font-variant-numeric:tabular-nums}
#b3d .b3sub{margin-top:6px;font-size:12.5px;color:#d9e2ea;text-shadow:0 1px 4px #000}
#b3d .b3leave,#b3d .b3mute{position:absolute;top:max(12px,env(safe-area-inset-top));z-index:4;height:38px;padding:0 14px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:rgba(8,12,18,.6);color:#fff;font:inherit;font-weight:700;cursor:pointer;backdrop-filter:blur(6px)}
#b3d .b3leave{left:12px}#b3d .b3mute{left:112px;width:42px;padding:0}
#b3d .b3board{position:absolute;top:max(12px,env(safe-area-inset-top));right:12px;width:220px;z-index:3;background:rgba(8,12,18,.6);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:10px 12px;font-size:12.5px;backdrop-filter:blur(6px);pointer-events:none}
#b3d .b3board>b{display:block;font-size:11px;letter-spacing:.08em;color:#ffd36b;margin-bottom:4px}#b3d .b3board div{display:flex;gap:8px;padding:2px 0}#b3d .b3board em{flex:1;font-style:normal;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#b3d .b3board i{font-style:normal;font-variant-numeric:tabular-nums;color:#fff}#b3d .b3board .me{color:#ffd36b}
#b3d .b3me{position:absolute;left:14px;bottom:max(14px,env(safe-area-inset-bottom));z-index:3;width:min(340px,calc(100% - 190px));pointer-events:none}
#b3d .b3hull{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;text-shadow:0 1px 3px #000}#b3d .b3hull div{flex:1;height:14px;border-radius:99px;background:rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.2);overflow:hidden}
#b3d .b3hull i{display:block;height:100%;background:linear-gradient(90deg,#2fbf62,#7cf0a0);transition:width .3s}#b3d .b3hull i.mid{background:linear-gradient(90deg,#d99a1c,#ffd25a)}#b3d .b3hull i.lo{background:linear-gradient(90deg,#c21f1f,#ff6a4a)}
#b3d .b3stats{margin-top:6px;font-size:12px;color:#d7dfe7;text-shadow:0 1px 3px #000}#b3d .b3stats b{color:#fff;font-variant-numeric:tabular-nums}
#b3d .b3fire{position:absolute;right:16px;bottom:max(16px,env(safe-area-inset-bottom));z-index:3;display:flex;flex-direction:column;align-items:center;gap:8px}
#b3d .b3fb{position:relative;width:104px;height:104px;border-radius:50%;border:0;padding:0;background:none;cursor:pointer;color:#fff}
#b3d .b3fb i{position:absolute;inset:0;border-radius:50%}#b3d .b3fb span{position:absolute;inset:7px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:19px;letter-spacing:.08em;background:radial-gradient(circle at 40% 35%,#6b2a1e,#2a0d08);box-shadow:inset 0 0 0 2px rgba(255,255,255,.1)}
#b3d .b3fb.ready span{background:radial-gradient(circle at 40% 35%,#ff7a4a,#c4261a);box-shadow:0 0 26px rgba(255,90,50,.75),inset 0 0 0 2px rgba(255,255,255,.3)}#b3d .b3fb:active span{transform:scale(.95)}
#b3d .b3fb:focus-visible,#b3d .b3leave:focus-visible,#b3d .b3mute:focus-visible{outline:2px solid #fff;outline-offset:3px}
#b3d .b3auto{font-size:12.5px;font-weight:700;display:flex;gap:6px;align-items:center;background:rgba(8,12,18,.6);padding:5px 10px;border-radius:99px;cursor:pointer}
#b3d .b3keys{font-size:11px;color:#c9d3dc;text-shadow:0 1px 3px #000;max-width:200px;text-align:center}
#b3d .b3msg{position:absolute;left:50%;top:30%;transform:translate(-50%,-10px);z-index:4;font-size:22px;font-weight:900;text-shadow:0 2px 10px #000;opacity:0;transition:opacity .2s,transform .2s;pointer-events:none;text-align:center;padding:0 16px}
#b3d .b3msg.on{opacity:1;transform:translate(-50%,0)}#b3d .b3msg.bad{color:#ff8a7a}#b3d .b3msg.gold{color:#ffd36b;font-size:28px}
#b3d .b3stick{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;border:2px solid rgba(255,255,255,.3);background:rgba(255,255,255,.06);display:none;z-index:3;pointer-events:none}#b3d .b3stick.on{display:block}
#b3d .b3stick i{position:absolute;left:35px;top:35px;width:50px;height:50px;border-radius:50%;background:rgba(255,255,255,.35)}
#b3d .b3help{position:absolute;inset:0;z-index:6;display:flex;align-items:center;justify-content:center;background:rgba(2,4,8,.55);padding:16px}
#b3d .b3help>div{max-width:440px;background:rgba(12,18,26,.95);border:1px solid rgba(242,196,90,.45);border-radius:16px;padding:22px;font-size:14.5px;line-height:1.5}#b3d .b3help b{font-family:Cinzel,Georgia,serif;font-size:20px}
#b3d kbd{display:inline-block;min-width:22px;padding:1px 6px;margin:0 2px;border-radius:5px;background:#26313d;border:1px solid #3a4756;font:12px 'JetBrains Mono',monospace;text-align:center}#b3d .b3red{color:#ff6b5b;font-weight:800}
#b3d .b3end{position:absolute;inset:0;z-index:7;display:none;align-items:center;justify-content:center;background:rgba(2,4,8,.5);padding:16px}#b3d .b3end.on{display:flex}
#b3d .b3end>div{text-align:center;max-width:460px;background:rgba(12,18,26,.92);border:1px solid rgba(242,196,90,.5);border-radius:18px;padding:26px 24px;animation:b3in .5s cubic-bezier(.2,.9,.3,1.3)}@keyframes b3in{from{transform:scale(.7);opacity:0}}
#b3d .b3big{font-family:Cinzel,Georgia,serif;font-size:44px;color:#ffd36b;text-shadow:0 0 24px rgba(255,200,80,.6)}#b3d .b3end.lose .b3big{color:#ff9a7a;text-shadow:0 0 24px rgba(255,90,60,.5)}
#b3d .b3prize{display:grid;grid-template-columns:auto auto;gap:6px 18px;justify-content:center;margin:14px 0 18px;text-align:left}#b3d .b3prize span{color:#aab6c2}#b3d .b3prize b{font-variant-numeric:tabular-nums}
#b3d.b3hurt::after{content:'';position:absolute;inset:0;pointer-events:none;z-index:2;box-shadow:inset 0 0 140px rgba(255,20,20,.75);animation:b3hurt .6s ease-out forwards}@keyframes b3hurt{to{opacity:0}}
#b3d .mu{color:#aab6c2}
@media (max-width:820px){#b3d .b3top{width:calc(100% - 24px);top:calc(58px + env(safe-area-inset-top))}#b3d .b3name{font-size:16px}#b3d .b3board{top:auto;bottom:calc(150px + env(safe-area-inset-bottom));right:auto;left:12px;width:180px;font-size:11.5px;padding:7px 9px}#b3d .b3board div:nth-child(n+5){display:none}
 #b3d .b3me{width:calc(100% - 150px)}#b3d .b3fb{width:92px;height:92px}#b3d .b3keys{display:none}#b3d .b3msg{font-size:18px}}
@media (prefers-reduced-motion:reduce){#b3d .b3end>div{animation:none}#b3d.b3hurt::after{animation-duration:.01s}}`; document.head.appendChild(s); }
