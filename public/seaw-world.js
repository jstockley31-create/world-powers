/* World Powers: THE OPEN SEA, shared world (Dec 15, owner).
   Everything in the open sea that is not another player is worked out from the clock and a fixed seed: islands, harbours, shipping
   lanes and the cargo ships on them, storms and fog banks, wind, day and night, whales, krakens, the ghost ship, bottles and wrecks.
   The server and every browser run this same file, so everyone sees the same storm in the same place and the same freighter passing,
   and the server never has to send any of it. The server also uses it to check discoveries (that a player really was at the wreck). */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.SEAW = m; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const H = 16000;                     // the sea runs from -H to +H on both axes (32 km across)
  const SEED = 20261215;
  const DAY_MS = 48 * 60e3;            // one day and night at sea lasts 48 real minutes
  const TAU = Math.PI * 2;
  const rng = s => { s = (s >>> 0) || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
  const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, k) => a + (b - a) * k, sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
  const segD = (px, pz, ax, az, bx, bz) => { const vx = bx - ax, vz = bz - az, w = vx * vx + vz * vz, t = w ? clamp(((px - ax) * vx + (pz - az) * vz) / w, 0, 1) : 0; return Math.hypot(px - ax - vx * t, pz - az - vz * t); };

  /* ---------- harbours ---------- */
  const R = rng(SEED);
  const PORT_N = ['Crossroads', 'Saltmere', 'Port Haven', 'Coral Reach', 'Iron Bay', 'Gull Rock', 'Amber Cove', 'Northwatch', 'Tidefall'];
  const ports = [{ i: 0, name: PORT_N[0], x: 0, z: 0, r: 230 }];
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + .2 + (R() - .5) * .3, d = 8600 + R() * 2200; ports.push({ i: i + 1, name: PORT_N[i + 1], x: Math.round(Math.cos(a) * d), z: Math.round(Math.sin(a) * d), r: 200 + Math.round(R() * 60) }); }
  // Northwatch is the one furthest north (smallest z) so its name fits the icy waters
  { const nIdx = ports.slice(1).reduce((b, p) => p.z < b.z ? p : b).i; const nw = ports.find(p => p.name === 'Northwatch'); if (nw && nw.i !== nIdx) { const o = ports[nIdx]; [nw.name, o.name] = [o.name, nw.name]; } }

  /* ---------- shipping lanes: every harbour to the Crossroads and to its two neighbours ---------- */
  const lanes = [];
  for (let i = 1; i <= 8; i++) { lanes.push([0, i]); lanes.push([i, i % 8 + 1]); }
  const laneGeo = lanes.map(([a, b]) => { const A = ports[a], B = ports[b], L = dist(A.x, A.z, B.x, B.z), dx = (B.x - A.x) / L, dz = (B.z - A.z) / L, ax = A.x + dx * (A.r + 120), az = A.z + dz * (A.r + 120), bx = B.x - dx * (B.r + 120), bz = B.z - dz * (B.r + 120); return { a, b, ax, az, bx, bz, dx, dz, L: dist(ax, az, bx, bz) }; });
  const nearLane = (x, z, m) => laneGeo.some(l => segD(x, z, l.ax, l.az, l.bx, l.bz) < m);

  /* ---------- islands ---------- */
  // k: palm (warm south), forest, rock, ice (far north), volcano, ruins, statue
  const islands = [];
  const fits = (x, z, r, pad) => Math.abs(x) < H - 600 && Math.abs(z) < H - 600 && !ports.some(p => dist(x, z, p.x, p.z) < p.r + r + 700) && !islands.some(s => dist(x, z, s.x, s.z) < s.r + r + pad) && !nearLane(x, z, r + 230);
  const place = (k, n, rmin, rmax, zone) => { let tries = 0, made = 0; while (made < n && tries++ < 4000) { const r = rmin + R() * (rmax - rmin), x = (R() * 2 - 1) * (H - 900), z = zone ? zone(R) : (R() * 2 - 1) * (H - 900); if (!fits(x, z, r, 260)) continue; islands.push({ id: islands.length, k, x: Math.round(x), z: Math.round(z), r: Math.round(r), s: Math.floor(R() * 1e6) }); made++; } };
  place('volcano', 2, 230, 300); place('statue', 1, 120, 130); place('ruins', 4, 110, 170);
  place('ice', 14, 50, 160, r => -H + 700 + r() * 4300);
  place('palm', 46, 26, 150, r => 2000 + r() * (H - 2900));
  place('forest', 34, 40, 190); place('rock', 46, 18, 90);
  for (const s of islands) if (s.k === 'forest' && s.z > 5000 && hash(s.id, 3) < .5) s.k = 'palm';
  // a grid of islands for quick "what is near me" lookups
  const GC = 1000, grid = new Map(), gk = (cx, cz) => cx * 100003 + cz;
  for (const s of islands) { const c0 = Math.floor((s.x - s.r) / GC), c1 = Math.floor((s.x + s.r) / GC), d0 = Math.floor((s.z - s.r) / GC), d1 = Math.floor((s.z + s.r) / GC); for (let a = c0; a <= c1; a++) for (let b = d0; b <= d1; b++) { const k = gk(a, b); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); } }
  function islandsNear(x, z, rad) { const out = new Set(), c0 = Math.floor((x - rad) / GC), c1 = Math.floor((x + rad) / GC), d0 = Math.floor((z - rad) / GC), d1 = Math.floor((z + rad) / GC); for (let a = c0; a <= c1; a++) for (let b = d0; b <= d1; b++) { const L = grid.get(gk(a, b)); if (L) for (const s of L) if (dist(x, z, s.x, s.z) < rad + s.r) out.add(s); } return [...out]; }
  function landAt(x, z, pad = 0) { for (const s of islandsNear(x, z, 40)) if (dist(x, z, s.x, s.z) < s.r * .95 + pad) return s; for (const p of ports) if (dist(x, z, p.x, p.z) < p.r * .9 + pad) return p; return null; }
  const freeSpot = (r, tries, pad) => { for (let i = 0; i < tries; i++) { const x = (r() * 2 - 1) * (H - 1200), z = (r() * 2 - 1) * (H - 1200); if (!landAt(x, z, pad)) return [Math.round(x), Math.round(z)]; } return [0, 600]; };

  /* ---------- fixed wonders ---------- */
  const wrecks = []; for (let i = 0; i < 14; i++) { const s = islands[Math.floor(R() * islands.length)], a = R() * TAU, d = s.r + 50 + R() * 90; wrecks.push({ id: 'w' + i, x: Math.round(s.x + Math.cos(a) * d), z: Math.round(s.z + Math.sin(a) * d), yaw: R() * TAU, tilt: .2 + R() * .35, k: i % 3 }); }
  const pools = []; for (let i = 0; i < 5; i++) { const [x, z] = freeSpot(R, 200, 500); pools.push({ id: 'p' + i, x, z, r: 150 + Math.round(R() * 60), cw: R() < .5 ? 1 : -1 }); }
  const glows = []; for (let i = 0; i < 3; i++) { const [x, z] = freeSpot(R, 200, 300); glows.push({ id: 'l' + i, x, z, r: 420 + Math.round(R() * 200) }); }
  const krakenLair = []; for (let i = 0; i < 3; i++) { const [x, z] = freeSpot(R, 200, 600); krakenLair.push({ id: 'k' + i, x, z, ph: R() }); }
  const ghostC = (() => { const [x, z] = freeSpot(R, 200, 400); return { x, z, r: 2300, ph: R() }; })();
  const whaleC = []; for (let i = 0; i < 8; i++) { const [x, z] = freeSpot(R, 200, 300); whaleC.push({ id: 'h' + i, x, z, r: 500 + R() * 900, sp: (.12 + R() * .1) * (R() < .5 ? 1 : -1), ph: R() * TAU }); }
  const volcanoes = islands.filter(s => s.k === 'volcano'), ruins = islands.filter(s => s.k === 'ruins'), statue = islands.find(s => s.k === 'statue');

  /* ---------- the clock ---------- */
  function day(t) { // a 48-minute day: about 30 minutes of daylight, a 3-minute sunrise and sunset, and a shorter night
    const p = ((t + DAY_MS * .3) % DAY_MS) / DAY_MS, s0 = .2, s1 = .84, span = s1 - s0, u = clamp((p - s0) / span, 0, 1);
    const inDay = sst(s0 - .025, s0 + .025, p) * sst(s1 + .025, s1 - .025, p), tri = c => clamp(1 - Math.abs(p - c) / .04, 0, 1), duskW = Math.max(tri(s0), tri(s1));
    const dayW = inDay * (1 - duskW), nightW = (1 - inDay) * (1 - duskW), sum = dayW + duskW + nightW || 1;
    const el = p > s0 && p < s1 ? Math.sin(Math.PI * u) : -.3, hour = p >= s0 && p <= s1 ? 6 + 14 * u : (20 + 10 * (((p - s1) % 1 + 1) % 1) / (1 - span)) % 24;
    return { p, el, day: dayW / sum, dusk: duskW / sum, night: nightW / sum, az: -70 + 150 * u, rising: u < .5, hour }; }

  /* ---------- weather: moving storms and fog banks, wind that shifts through the day ---------- */
  const storms = []; for (let i = 0; i < 12; i++) storms.push({ x0: (R() * 2 - 1) * H, z0: (R() * 2 - 1) * H, a: R() * TAU, v: 3.5 + R() * 3.5, r: 2300 + R() * 2200, st: .75 + R() * .25, life: 40 + R() * 40, ph: R() });
  const fogs = []; for (let i = 0; i < 12; i++) fogs.push({ x0: (R() * 2 - 1) * H, z0: (R() * 2 - 1) * H, a: R() * TAU, v: 1 + R() * 1.5, r: 1900 + R() * 1600, ph: R() });
  const wrap = v => ((v + H * 1.25) % (H * 2.5) + H * 2.5) % (H * 2.5) - H * 1.25;
  function stormList(t) { const m = t / 60e3; return storms.map((s, i) => { const k = ((m / s.life + s.ph) % 1), grow = sst(0, .15, k) * sst(1, .82, k), d = t / 1000 * s.v; return { i, x: wrap(s.x0 + Math.cos(s.a) * d), z: wrap(s.z0 + Math.sin(s.a) * d), r: s.r, st: s.st * grow, a: s.a, v: s.v }; }); }
  function fogList(t) { return fogs.map((f, i) => { const d = t / 1000 * f.v, k = Math.sin((t / 60e3 / 37 + f.ph) * TAU) * .5 + .5; return { i, x: wrap(f.x0 + Math.cos(f.a) * d), z: wrap(f.z0 + Math.sin(f.a) * d), r: f.r, st: sst(.2, .7, k) }; }); }
  function weatherAt(x, z, t) {
    let storm = 0, sx = 0, sz = 0, fog = 0; for (const s of stormList(t)) { const d = dist(x, z, s.x, s.z), k = sst(s.r, s.r * .3, d) * s.st; if (k > storm) { storm = k; sx = s.x; sz = s.z; } }
    for (const f of fogList(t)) { const k = sst(f.r, f.r * .35, dist(x, z, f.x, f.z)) * f.st; if (k > fog) fog = k; }
    // morning mist on the water at dawn
    const D = day(t); fog = Math.max(fog * (1 - storm), D.rising ? D.dusk * .35 : 0);
    const wa = 2.1 + Math.sin(t / 3.7e6) * .8 + Math.sin(t / 1.1e6) * .25, ws = .75 + Math.sin(t / 2.3e6 + 1) * .2 + storm * .7;
    return { storm, fog, sx, sz, wind: { a: wa, s: ws, kn: Math.round(8 + ws * 12) }, D }; }

  /* ---------- traffic: freighters, tankers, fishing boats, schooners and ferries on the lanes ---------- */
  const NPC_K = [['freighter', 8.5, 150], ['tanker', 7, 170], ['fishing', 4.5, 22], ['schooner', 7.5, 34], ['ferry', 10, 60]];
  const npcs = []; laneGeo.forEach((l, li) => { const n = l.a === 0 ? 5 : 3; for (let j = 0; j < n; j++) { const r = R(), k = r < .32 ? 0 : r < .52 ? 1 : r < .7 ? 2 : r < .86 ? 3 : 4; npcs.push({ i: npcs.length, lane: li, k: NPC_K[k][0], v: NPC_K[k][1] * (.9 + R() * .2), L: NPC_K[k][2], ph: R(), col: Math.floor(R() * 6) }); } });
  /* Dec 16 (owner): far more traffic, of every kind. These use their own random stream, so nothing else in the world moves.
     On the lanes: container ships, bulk carriers, supertankers, gas carriers, cruise liners, car carriers, ferries, trawlers, tugs with barges,
     motor yachts, sailing boats, speedboats and coastguard cutters, next to the old sailing ships. Off the lanes: fishing fleets working the
     fishing grounds and small boats pottering around each harbour. Rarely: a battleship with two destroyers crosses a lane, or a submarine runs on the surface. */
  const NPC_X = [['container', 10.5, 260, 10], ['bulk', 7.5, 190, 7], ['tankerm', 7, 250, 6], ['lng', 8.5, 230, 3], ['cruise', 10, 280, 4], ['roro', 9, 180, 4], ['chem', 8, 150, 4], ['cattle', 7, 140, 2], ['ferrym', 11, 90, 5], ['trawler', 5, 32, 11], ['tug', 4.2, 28, 5], ['yacht', 9, 42, 7],
    ['sloop', 4, 11, 12], ['speedboat', 15, 8, 5], ['cutter', 11, 50, 3], ['fishing', 4.5, 22, 7], ['schooner', 7.5, 34, 6], ['ferry', 9, 60, 5]], NPC_XW = NPC_X.reduce((a, k) => a + k[3], 0);
  const NAV_SLOT = 20 * 60e3, GONE = { x: 1e7, z: 1e7, yaw: 0, v: 0 };
  function npcAt(n, t) {
    if (n.orb) { const o = n.orb, a = n.ph * TAU + t / 1000 * n.v / o.r * o.d; return { x: o.x + Math.cos(a) * o.r, z: o.z + Math.sin(a) * o.r, yaw: Math.atan2(Math.sin(a) * o.d, -Math.cos(a) * o.d), v: n.v }; }
    if (n.nav) { const q = n.nav, slot = Math.floor(t / NAV_SLOT); if (hash(slot, q.salt) > q.p) return GONE; const l = laneGeo[Math.floor(hash(slot, q.salt + 1) * laneGeo.length) % laneGeo.length], side = hash(slot, q.salt + 2) < .5 ? 1 : -1, u0 = (t - slot * NAV_SLOT) / NAV_SLOT - q.lag / l.L; if (u0 < 0 || u0 > 1) return GONE;
      const u = side > 0 ? u0 : 1 - u0; return { x: lerp(l.ax, l.bx, u) - l.dz * q.lat * side, z: lerp(l.az, l.bz, u) + l.dx * q.lat * side, yaw: Math.atan2(-(l.dx * side), -(l.dz * side)), v: l.L / (NAV_SLOT / 1000) }; }
    const l = laneGeo[n.lane], len = l.L, s = ((t / 1000 * n.v / len + n.ph * 2) % 2 + 2) % 2, fwd = s < 1, u = fwd ? s : 2 - s, side = fwd ? 1 : -1, off = n.off || 70;
    // slow down near the harbours, as if coming in to dock
    const x = lerp(l.ax, l.bx, u) + -l.dz * off * side, z = lerp(l.az, l.bz, u) + l.dx * off * side, yaw = Math.atan2(-(l.dx * side), -(l.dz * side));
    return { x, z, yaw, v: n.v * sst(0, .02, Math.min(u, 1 - u)) }; }

  /* ---------- creatures and the uncanny ---------- */
  function krakens(t) { return krakenLair.map(k => { const cyc = ((t / 60e3 / 20 + k.ph) % 1), up = cyc < .2, rise = up ? sst(0, .02, cyc) * sst(.2, .18, cyc) : 0; const a = t / 1000 * .02 + k.ph * TAU; return { id: k.id, x: k.x + Math.cos(a) * 300, z: k.z + Math.sin(a) * 300, up, rise, next: up ? 0 : (1 - cyc) * 20 * 60e3 }; }); }
  function ghost(t) { const D = day(t), a = t / 1000 * .0045 + ghostC.ph * TAU; return { id: 'g0', x: ghostC.x + Math.cos(a) * ghostC.r, z: ghostC.z + Math.sin(a) * ghostC.r, yaw: Math.PI - a, vis: D.night > .55 }; }
  function whales(t) { return whaleC.map(w => { const a = w.ph + t / 1000 * w.sp * .02; return { id: w.id, x: w.x + Math.cos(a) * w.r, z: w.z + Math.sin(a) * w.r, yaw: Math.atan2(Math.sign(w.sp) * Math.sin(a), -Math.sign(w.sp) * Math.cos(a)) }; }); }
  // volcanoes rumble all the time and erupt for 2 minutes every 15
  const erupting = (v, t) => ((t / 60e3 / 15 + hash(v.id, 9)) % 1) < 2 / 15;
  // bottles: a fresh set every hour, drifting
  const SLOT = 60 * 60e3;
  function bottles(slot) { const r = rng(SEED + slot * 7919), out = []; for (let i = 0; i < 36; i++) { const [x, z] = freeSpot(r, 30, 60); out.push({ id: 'b' + slot + '_' + i, x, z, f: Math.floor(r() * 1e6) }); } return out; }
  const bottleAt = (b, t) => ({ x: b.x + Math.sin(t / 9e4 + b.f) * 40, z: b.z + Math.cos(t / 11e4 + b.f) * 40 });
  const FORTUNES = ['Fair winds favour the bold, but the patient arrive in one piece.', 'The map is not the sea. Trust your eyes.', 'Somewhere to the south, the water glows at night. Go and see.', 'A captain who waves first rarely fires first.', 'The kraken sleeps for twenty minutes and wakes for four.', 'Three wrecks lie near the warm islands. One still has its gold.', 'When the sky turns green, the ghost ship sails.', 'Gulls follow fishing boats. Fishing boats follow the fish.', 'The Crossroads sees every ship, sooner or later.', 'Storms move. Wait, and the sea will change its mind.', 'Never trust a calm sea next to a volcano.', 'The ice in the far north hides a strange light.', 'Ask a stranger to race. You may make a friend.', 'Whales breathe out before they dive. Look for the spray.', 'A full sail into the wind gets you nowhere fast.', 'The old statue faces the harbour it was built to guard.', 'Fortune: you will meet a nation that flies colours you do not know.', 'Fortune: a good trade is a gift that comes back.', 'Fortune: today, the sea is on your side.', 'Fortune: the wind will turn in your favour before dusk.', 'Whoever reads this owes the sea a song.', 'Do not sail into the whirlpool. Or do, and tell us what you saw.', 'Tankers turn slowly. Freighters even slower. Steer clear.', 'Every harbour has a lighthouse, and every lighthouse a keeper who waves.', 'Lost? Head for the lighthouse beams after dark.', 'The ruins are older than any nation on the map.', 'If you find this, you are exactly where you need to be.', 'Smoke on the horizon is a volcano or a battle. Either way, look closer.', 'Two ships that sail together see twice as far.', 'The sea remembers every captain who waves back.'];

  /* ---------- Dec 15: more of the sea ---------- */
  // two sea serpents that roam big loops, a sunken city whose towers break the surface, pirate raiders patrolling between the islands
  const serpC = []; for (let i = 0; i < 2; i++) { const [x, z] = freeSpot(R, 300, 900); serpC.push({ id: 'z' + i, x, z, r: 1400 + R() * 1200, sp: (.006 + R() * .004) * (R() < .5 ? 1 : -1), ph: R() * TAU }); }
  function serpents(t) { return serpC.map(c => { const a = c.ph + t / 1000 * c.sp, cyc = ((t / 60e3 / 12 + c.ph) % 1); return { id: c.id, x: c.x + Math.cos(a) * c.r, z: c.z + Math.sin(a) * c.r, yaw: Math.atan2(Math.sign(c.sp) * Math.sin(a), -Math.sign(c.sp) * Math.cos(a)), up: cyc < .45 ? sst(0, .04, cyc) * sst(.45, .41, cyc) : 0 }; }); }
  const sunken = (() => { const [x, z] = freeSpot(R, 300, 600); return { id: 'u0', x, z, r: 260 }; })();
  const pirC = []; for (let i = 0; i < 5; i++) { const [x, z] = freeSpot(R, 300, 500); pirC.push({ id: 'k' + (i + 10), x, z, r: 900 + R() * 900, sp: (.012 + R() * .006) * (R() < .5 ? 1 : -1), ph: R() * TAU }); }
  function pirates(t) { return pirC.map((c, i) => { const a = c.ph + t / 1000 * c.sp; return { i, x: c.x + Math.cos(a) * c.r, z: c.z + Math.sin(a) * c.r, yaw: Math.atan2(Math.sign(c.sp) * Math.sin(a), -Math.sign(c.sp) * Math.cos(a)), hx: c.x, hz: c.z, hr: c.r }; }); }
  // fishing grounds: richer water where the catches are better
  const grounds = []; for (let i = 0; i < 10; i++) { const [x, z] = freeSpot(R, 300, 300); grounds.push({ x, z, r: 500 + R() * 400 }); }
  const groundAt = (x, z) => grounds.some(g => dist(x, z, g.x, g.z) < g.r);
  /* Dec 16 (owner): what lives where. The sea gets deeper away from land (a few metres on the reefs, 320 m in open water). Your lure hangs at the depth
     its weight takes it to: near the surface, mid-water (20 m), deep (70 m) or on the sea bed. Each fish has the depths it feeds at (s, m, d, b), and
     some only live in the cold north, the warm south, near shore, far out, or only bite at night. Shared so the game can tell you what is likely here. */
  const FISH_D = [3, 20, 70, 9999], FISH_W = ['Float (no weight)', 'Light weight', 'Heavy weight', 'Sinker'], NORTH_Z = -8000, SOUTH_Z = 7000;
  const FISH = [{ n: 'Old boot', e: '🥾', w: 1.5, bw: 4, b: 'mdb' }, { n: 'Tangle of seaweed', e: '🌿', w: 4, bw: 4, b: 'smdb' },
    { n: 'Mackerel', e: '🐟', w: 22, kg: [.3, 1.4], b: 'sm' }, { n: 'Herring', e: '🐟', w: 16, kg: [.2, .6], b: 'sm', reg: 'n' }, { n: 'Sardine', e: '🐟', w: 15, kg: [.05, .2], b: 's', reg: 's' }, { n: 'Garfish', e: '🐟', w: 8, kg: [.3, 1.2], b: 's' },
    { n: 'Flying fish', e: '🐟', w: 8, kg: [.3, .9], b: 's', reg: 's', min: 80 }, { n: 'Sea bass', e: '🐟', w: 14, kg: [1, 6], b: 'sm', max: 90 }, { n: 'Salmon', e: '🐟', w: 7, kg: [2, 14], b: 'sm', reg: 'n' }, { n: 'Mahi-mahi', e: '🐠', w: 6, kg: [5, 18], b: 's', reg: 's', min: 100 },
    { n: 'Sailfish', e: '🗡️', w: 1.5, kg: [25, 90], b: 's', reg: 's', min: 150, rare: 1 }, { n: 'Squid', e: '🦑', w: 9, kg: [.2, 1.5], b: 'sm', night: 1 }, { n: 'Blue shark', e: '🦈', w: 1.5, kg: [40, 180], b: 'sm', min: 150, rare: 1 },
    { n: 'Red snapper', e: '🐠', w: 9, kg: [1, 9], b: 'md', reg: 's' }, { n: 'Cod', e: '🐟', w: 14, kg: [2, 12], b: 'mdb', reg: 't' }, { n: 'Pollock', e: '🐟', w: 10, kg: [1, 8], b: 'm', reg: 'n' }, { n: 'Barracuda', e: '🐟', w: 6, kg: [2, 16], b: 'm', reg: 's', max: 130 },
    { n: 'Bonito', e: '🐟', w: 8, kg: [2, 7], b: 'm' }, { n: 'Amberjack', e: '🐟', w: 5, kg: [5, 40], b: 'md', reg: 's' }, { n: 'Tuna', e: '🐟', w: 4, kg: [20, 220], b: 'md', min: 150, rare: 1 },
    { n: 'Hake', e: '🐟', w: 9, kg: [1, 6], b: 'd' }, { n: 'Conger eel', e: '🐍', w: 5, kg: [3, 30], b: 'db' }, { n: 'Grouper', e: '🐠', w: 5, kg: [4, 60], b: 'db', reg: 's', max: 160 }, { n: 'Swordfish', e: '🗡️', w: 2.5, kg: [40, 300], b: 'd', min: 200, rare: 1 },
    { n: 'Lantern fish', e: '🏮', w: 6, kg: [.1, .4], b: 'd', night: 1 }, { n: 'Octopus', e: '🐙', w: 6, kg: [1, 7], b: 'db' }, { n: 'Halibut', e: '🐟', w: 4, kg: [5, 120], b: 'db', reg: 'n', rare: 1 },
    { n: 'Lobster', e: '🦞', w: 5, kg: [.5, 4], b: 'b', max: 90, rare: 1, val: 2 }, { n: 'Crab', e: '🦀', w: 8, kg: [.4, 2.5], b: 'b', max: 130 }, { n: 'Flounder', e: '🐟', w: 10, kg: [.4, 3], b: 'b' }, { n: 'Monkfish', e: '🐟', w: 4, kg: [3, 25], b: 'b', min: 60 },
    { n: 'Giant squid', e: '🦑', w: .8, kg: [60, 280], b: 'db', night: 1, min: 250, rare: 1 }, { n: 'Greenland shark', e: '🦈', w: .6, kg: [150, 400], b: 'b', reg: 'n', min: 200, rare: 1 }, { n: 'Golden carp', e: '✨', w: .4, kg: [3, 9], b: 'smdb', rich: 1, rare: 1, val: 5 }];
  /* Dec 16 (owner): a 15-minute fishing tournament opens for every captain at sea every 3 hours (00:00, 03:00 … UTC), alternating between biggest fish and most species */
  const TOUR_EVERY = 3 * 3600e3, TOUR_LEN = 15 * 60e3; function tourAt(t) { const slot = Math.floor(t / TOUR_EVERY), start = slot * TOUR_EVERY, on = t - start < TOUR_LEN; return { slot, on, kind: slot % 2 ? 'species' : 'big', start, end: start + TOUR_LEN, next: start + TOUR_EVERY }; }
  // where you can dive: on a wreck, over the sunken city, or on any reef (water up to 40 m deep)
  function diveSite(x, z) { for (const w of wrecks) if (dist(x, z, w.x, w.z) < 170) return { id: w.id, kind: 'wreck', x: w.x, z: w.z }; if (dist(x, z, sunken.x, sunken.z) < sunken.r + 80) return { id: sunken.id, kind: 'city', x: sunken.x, z: sunken.z }; const d = depthAt(x, z); if (d <= 40 && !landAt(x, z, 12)) return { id: 'r' + Math.floor(x / 300) + '_' + Math.floor(z / 300), kind: 'reef', x, z }; return null; }
  /* Dec 18 (owner): tides, the moon and drifting schools of fish. A day at sea is 48 minutes, so the tide turns every 12 minutes (two high tides a day) and the moon
     goes round in 30 sea days (one real day). Fish bite best while the tide is moving, around the full moon and, a little, at the new moon. Shared, so the game can forecast it. */
  const TIDE_MS = DAY_MS / 2, MOON_MS = DAY_MS * 30;
  function bite(t) { const ph = (t % TIDE_MS) / TIDE_MS * TAU, level = Math.sin(ph), flow = Math.abs(Math.cos(ph)), mp = (t % MOON_MS) / MOON_MS, full = clamp(1 - Math.abs(mp - .5) / .07, 0, 1), dark = clamp(1 - Math.min(mp, 1 - mp) / .05, 0, 1), d = day(t);
    return { level, flow, rising: Math.cos(ph) > 0, moon: mp, full, dark, dusk: d.dusk, f: (flow - .5) * .16 + full * .09 + dark * .04 }; }
  const moonName = mp => ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][Math.round(mp * 8) % 8];
  // schools: 40 shoals, each wandering slowly round its own loop in open water. Birds circle above them.
  const SCHOOLS = (() => { const r = rng(SEED + 7717), L = []; for (let i = 0; i < 40; i++) L.push({ i, cx: (r() - .5) * 26000, cz: (r() - .5) * 26000, rx: 500 + r() * 1400, rz: 500 + r() * 1400, sp: (.5 + r()) * TAU / (40 * 60e3) * (r() < .5 ? 1 : -1), ph: r() * TAU }); return L; })();
  const schoolPos = (s, t) => { const a = s.ph + t * s.sp; return [s.cx + Math.cos(a) * s.rx, s.cz + Math.sin(a * 1.3) * s.rz]; };
  function schoolsNear(x, z, t, rad) { const out = []; for (const s of SCHOOLS) { if (Math.abs(s.cx - x) > rad + 2000 || Math.abs(s.cz - z) > rad + 2000) continue; const p = schoolPos(s, t), d = dist(x, z, p[0], p[1]); if (d <= rad && !landAt(p[0], p[1], 60)) out.push({ i: s.i, x: p[0], z: p[1], d }); } return out.sort((a, b) => a.d - b.d); }
  const SCHOOL_R = 260;
  function depthAt(x, z) { let d = 1e9; for (const s of islandsNear(x, z, 1700)) d = Math.min(d, dist(x, z, s.x, s.z) - s.r); for (const p of ports) d = Math.min(d, dist(x, z, p.x, p.z) - p.r); return Math.round(clamp(8 + Math.max(0, d) * .2, 6, 320)); }
  function fishInfo(x, z, t, di) { di = clamp(di | 0, 0, 3); const sea = depthAt(x, z), lure = Math.min(FISH_D[di], sea), bottom = lure >= sea, band = bottom ? 'b' : lure < 10 ? 's' : lure < 45 ? 'm' : 'd', north = z < NORTH_Z, south = z > SOUTH_Z, night = day(t).night > .5, rich = groundAt(x, z);
    const pool = FISH.filter(f => f.b.includes(band) && (!f.night || night) && (!f.rich || rich) && (!f.reg || (f.reg === 'n' ? north : f.reg === 's' ? south : !south)) && sea >= (f.min || 0) && sea <= (f.max || 1e9)).map(f => [f, ((band === 'b' && f.bw) || f.w) * (rich && f.rare ? 3 : 1)]);
    return { sea, lure, bottom, band, north, south, night, rich, pool }; }
  { const TR = rng(SEED + 7717), pick = () => { let r = TR() * NPC_XW; for (const k of NPC_X) { r -= k[3]; if (r <= 0) return k; } return NPC_X[0]; };
    laneGeo.forEach((l, li) => { const n = l.a === 0 ? 10 : 8; for (let j = 0; j < n; j++) { const k = pick(); npcs.push({ i: npcs.length, lane: li, k: k[0], v: k[1] * (.85 + TR() * .3), L: k[2], ph: TR(), col: Math.floor(TR() * 6), sc: .86 + TR() * .3, off: 70 + Math.floor(TR() * 3) * 55 }); } });
    // fishing fleets on the fishing grounds: slow circles, a few boats each
    const ring = (cx, cz, r0, r1, kinds, n) => { for (let j = 0; j < n; j++) { for (let tr = 0; tr < 8; tr++) { const a = TR() * TAU, d = TR() * r1 * .5, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, r = r0 + TR() * (r1 - r0); let ok = true; for (let q = 0; q < 12 && ok; q++) { const b = q / 12 * TAU; if (landAt(x + Math.cos(b) * r, z + Math.sin(b) * r, 60)) ok = false; }
      if (!ok) continue; const k = kinds[Math.floor(TR() * kinds.length)]; npcs.push({ i: npcs.length, k: k[0], v: k[1] * (.7 + TR() * .6), L: k[2], ph: TR(), col: Math.floor(TR() * 6), sc: .86 + TR() * .3, orb: { x, z, r, d: TR() < .5 ? 1 : -1 } }); break; } } };
    for (const g of grounds) ring(g.x, g.z, 90, 330, [['dinghy', .9, 5], ['dinghy', .7, 5], ['trawler', 2.2, 32], ['fishing', 2, 22], ['trawler', 1.8, 32]], 6);
    for (const p of ports) ring(p.x, p.z, p.r + 260, p.r + 620, [['sloop', 3.2, 11], ['dinghy', .8, 5], ['yacht', 4, 42], ['speedboat', 11, 8], ['sloop', 2.6, 11]], 4);
    // the navy: 20-minute slots; in about a quarter of them a battleship and two destroyers cross one lane from end to end
    for (const [k, L, lat, lag, salt, p] of [['battleship', 250, 190, 0, 911, .26], ['destroyer', 150, 320, 260, 911, .26], ['destroyer', 150, 60, 300, 911, .26], ['submarine', 110, 240, 0, 4242, .14]]) npcs.push({ i: npcs.length, k, v: 8, L, ph: 0, col: 0, nav: { lat, lag, salt, p } }); }
  // treasure chests: one floats near each wreck every hour
  function chests(slot) { const r = rng(SEED + slot * 4271 + 7); return wrecks.map((w, i) => { const a = r() * TAU, d = 60 + r() * 90; return { id: 'c' + slot + '_' + i, x: w.x + Math.cos(a) * d, z: w.z + Math.sin(a) * d, f: Math.floor(r() * 1e6) }; }); }

  /* ---------- discoveries the server checks ---------- */
  const DISC = {};
  ports.forEach(p => DISC['P' + p.i] = { n: `Harbour: ${p.name}`, e: '⚓', x: p.x, z: p.z, r: p.r + 500 });
  wrecks.forEach((w, i) => DISC[w.id] = { n: `Shipwreck ${i + 1}`, e: '🪦', x: w.x, z: w.z, r: 140 });
  pools.forEach((p, i) => DISC[p.id] = { n: `Whirlpool ${i + 1}`, e: '🌀', x: p.x, z: p.z, r: p.r + 250 });
  glows.forEach((g, i) => DISC[g.id] = { n: `Glowing waters ${i + 1}`, e: '✨', x: g.x, z: g.z, r: g.r, night: 1 });
  volcanoes.forEach((v, i) => DISC['v' + i] = { n: `Volcano ${i + 1}`, e: '🌋', x: v.x, z: v.z, r: v.r + 600 });
  ruins.forEach((v, i) => DISC['r' + i] = { n: `Ancient ruins ${i + 1}`, e: '🏛', x: v.x, z: v.z, r: v.r + 400 });
  if (statue) DISC.c0 = { n: 'The Colossus', e: '🗿', x: statue.x, z: statue.z, r: statue.r + 500 };
  krakenLair.forEach((k, i) => DISC[k.id] = { n: `Kraken ${i + 1}`, e: '🦑', moving: 1, r: 260, kraken: 1 });
  whaleC.forEach((w, i) => DISC[w.id] = { n: `Whale pod ${i + 1}`, e: '🐋', moving: 1, r: 300 });
  DISC.g0 = { n: 'The ghost ship', e: '👻', moving: 1, r: 320, night: 1 };
  serpC.forEach((c, i) => DISC[c.id] = { n: `Sea serpent ${i + 1}`, e: '🐉', moving: 1, r: 280 });
  DISC.u0 = { n: 'The sunken city', e: '🔱', x: sunken.x, z: sunken.z, r: sunken.r + 60 };
  DISC.n0 = { n: 'The frozen north', e: '🧊', north: 1 };
  DISC.s0 = { n: 'Sailed through a great storm', e: '⛈', storm: 1 };
  function discWhere(id, t) { const d = DISC[id]; if (!d) return null;
    if (d.kraken) { const k = krakens(t).find(x => x.id === id); return k && k.rise > .3 ? { x: k.x, z: k.z, r: d.r } : null; }
    if (id[0] === 'h') { const w = whales(t).find(x => x.id === id); return w ? { x: w.x, z: w.z, r: d.r } : null; }
    if (id === 'g0') { const g = ghost(t); return g.vis ? { x: g.x, z: g.z, r: d.r } : null; }
    if (id[0] === 'z') { const z = serpents(t).find(x => x.id === id); return z && z.up > .3 ? { x: z.x, z: z.z, r: d.r } : null; }
    if (d.night && day(t).night < .5) return null;
    return { x: d.x, z: d.z, r: d.r }; }
  // is (x, z) at time t close enough to claim discovery `id`? (bottles: "b<slot>_<i>")
  function canClaim(id, x, z, t) { id = String(id || '');
    if (id[0] === 'c' && id !== 'c0') { const m = /^c(\d+)_(\d+)$/.exec(id); if (!m) return false; const slot = +m[1], cur = Math.floor(t / SLOT); if (slot !== cur && slot !== cur - 1) return false; const c = chests(slot)[+m[2]]; if (!c) return false; return dist(x, z, c.x, c.z) < 70; }
    if (id[0] === 'b') { const m = /^b(\d+)_(\d+)$/.exec(id); if (!m) return false; const slot = +m[1], cur = Math.floor(t / SLOT); if (slot !== cur && slot !== cur - 1) return false; const b = bottles(slot)[+m[2]]; if (!b) return false; const p = bottleAt(b, t); return dist(x, z, p.x, p.z) < 70; }
    const d = DISC[id]; if (!d) return false; if (d.north) return z < -11000; if (d.storm) return weatherAt(x, z, t).storm > .75;
    const w = discWhere(id, t); return !!w && dist(x, z, w.x, w.z) < w.r + 40; }

  // the closest harbour to a point
  const nearestPort = (x, z) => ports.reduce((b, p) => dist(x, z, p.x, p.z) < dist(x, z, b.x, b.z) ? p : b);
  // where a ship starts when it leaves a harbour (just outside the breakwater, pointing out to sea)
  function portSpawn(i, k) { const p = ports[i] || ports[0], a = (p.i === 0 ? 0 : Math.atan2(-p.z, -p.x)) + (hash(k | 0, p.i) - .5) * 1.2; const d = p.r + 160 + hash(k | 0, 7) * 60; return { x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) }; }

  /* ---------- Dec 15 (owner): harbour missions. Each harbour posts three jobs every 15 minutes: escort a cargo ship along a shipping lane,
     chase down a smuggler, or rescue survivors from a raft. The server and every browser work out the same jobs and the same positions. */
  const MIS_SLOT = 15 * 60e3, CARGO_N = ['Merchant Grace', 'Salt Queen', 'Copper Wind', 'Northern Star', 'Lady Marigold', 'Swift Tea Clipper', 'Iron Duchess', 'Sea Lantern', 'Golden Bale', 'Harbour Belle'],
    SMUG_N = ['the Black Gull', 'the Quiet Eel', 'the Night Fox', 'the Rum Runner', 'the Grey Ghost', 'the Slippery Jack'], RAFT_N = ['fishermen', 'a lighthouse crew', 'shipwrecked sailors', 'a stranded survey team', 'castaways from a sunk trader'];
  const clearLine = (sx, sz, a, len, m) => { for (let d = 0; d <= len; d += 200) { const x = sx + Math.cos(a) * d, z = sz + Math.sin(a) * d; if (landAt(x, z, m) || Math.abs(x) > H - 300 || Math.abs(z) > H - 300) return false; } return true; };
  function missions(pi, t) { const P = ports[pi]; if (!P) return []; const slot = Math.floor(t / MIS_SLOT), r = rng(77000 + pi * 131 + slot * 7919), out = [];
    const ls = laneGeo.map((l, li) => ({ l, li })).filter(o => o.l.a === pi || o.l.b === pi); if (ls.length) { const e = ls[Math.floor(r() * ls.length)], fwd = e.l.a === pi ? 1 : 0; out.push({ id: 'e' + pi + '_' + slot, k: 'escort', pi, li: e.li, fwd, to: fwd ? e.l.b : e.l.a, name: CARGO_N[Math.floor(r() * CARGO_N.length)], len: Math.round(e.l.L), rew: 4 }); }
    const a0 = r() * TAU; for (let k = 0; k < 16; k++) { const a = a0 + k * .39, sx = P.x + Math.cos(a) * (P.r + 900), sz = P.z + Math.sin(a) * (P.r + 900); if (clearLine(sx, sz, a, 5400, 90)) { out.push({ id: 'c' + pi + '_' + slot, k: 'chase', pi, sx: Math.round(sx), sz: Math.round(sz), a: Math.round(a * 1000) / 1000, name: SMUG_N[Math.floor(r() * SMUG_N.length)], len: 5400, rew: 3 }); break; } }
    const b0 = r() * TAU; for (let k = 0; k < 24; k++) { const a = b0 + k * .26, d = P.r + 2000 + r() * 1400, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d; if (!landAt(x, z, 160) && Math.abs(x) < H - 300 && Math.abs(z) < H - 300) { out.push({ id: 'r' + pi + '_' + slot, k: 'rescue', pi, x: Math.round(x), z: Math.round(z), name: RAFT_N[Math.floor(r() * RAFT_N.length)], rew: 2.5 }); break; } }
    return out; }
  // where the mission's ship is at time t (m.t0 = when it started, m.v = its speed in m/s). p = how far along (0..1)
  function misPos(m, t) { const s = Math.max(0, (t - m.t0) / 1000);
    if (m.k === 'escort') { const l = laneGeo[m.li]; if (!l) return { x: 0, z: 0, yaw: 0, p: 1 }; const ax = m.fwd ? l.ax : l.bx, az = m.fwd ? l.az : l.bz, bx = m.fwd ? l.bx : l.ax, bz = m.fwd ? l.bz : l.az, dx = (bx - ax) / l.L, dz = (bz - az) / l.L, p = clamp(s * m.v / l.L, 0, 1); return { x: ax + dx * l.L * p, z: az + dz * l.L * p, yaw: Math.atan2(-dx, -dz), p }; }
    if (m.k === 'chase') { const d = Math.min(m.len, s * m.v), w = Math.sin(d / 260) * 90, ca = Math.cos(m.a), sa = Math.sin(m.a), x = m.sx + ca * d - sa * w, z = m.sz + sa * d + ca * w, dw = Math.cos(d / 260) * 90 / 260, fx = ca - sa * dw, fz = sa + ca * dw; return { x, z, yaw: Math.atan2(-fx, -fz), p: d / m.len }; }
    return { x: m.x, z: m.z, yaw: (m.x + m.z) % 6, p: 0 }; }
  return { serpents, sunken, pirates, grounds, groundAt, chests, H, SEED, DAY_MS, SLOT, ports, lanes: laneGeo, islands, islandsNear, landAt, wrecks, pools, glows, volcanoes, ruins, statue, krakens, ghost, whales, erupting, bottles, bottleAt, FORTUNES,
    bite, moonName, TIDE_MS, MOON_MS, SCHOOLS, schoolPos, schoolsNear, SCHOOL_R, FISH, FISH_D, FISH_W, depthAt, fishInfo, tourAt, TOUR_EVERY, TOUR_LEN, diveSite, npcs, npcAt, missions, misPos, MIS_SLOT, stormList, fogList, weatherAt, day, DISC, discWhere, canClaim, nearestPort, portSpawn, hash, rng, clamp, lerp, sst, dist };
});
