'use strict';
/* World Powers: SEA BATTLES (Dec 14, owner). Player-vs-player naval battles: duels (with optional wagers), alliance clashes and free-for-alls.
   The server decides everything that matters: where every ship is, every cannonball, every hit. Players only send their controls.
   Live play uses one WebSocket per player (built in here, no extra packages), sends ten small updates a second, and nothing about a
   running match is written to disk: only the results (ladder, prizes, wagers) are saved. Wagers are held in escrow while a match runs
   and refunded automatically if the server restarts mid-match. Every ship class has the same stats for every nation: skill decides. */
const crypto = require('crypto');

module.exports = function makeSea(H) {
  const { S, auth, sameOrigin, addNote, systemMessage, persist, audit, WP, logErr, sendTo, isOnline, limited } = H;
  S.sea = S.sea || {}; for (const k of ['r', 'cos', 'cls', 'esc']) S.sea[k] = S.sea[k] || {}; S.sea.hist = S.sea.hist || [];
  const now_ = () => Date.now(), rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), nm = u => (S.docs['nations/' + u] || {}).name || 'Unknown';
  const DEF = { on: false, fee: .05, maxWagerDays: .5, duelPr: 3, clashPr: 3, ffaPr: [12, 8, 5], maxMatches: 6, spect: 40, wagers: true };
  const CFG = () => Object.assign({}, DEF, S.config.sea || {});
  // every nation gets the same ships: the class is the only choice
  const CLS = {
    sloop: { n: 'Sloop', hp: 70, spd: 19, acc: 5, turn: 1.25, guns: 3, rel: 3, dmg: 7, range: 150, size: 9, sp: 'ram', spN: 'Ramming speed', spCd: 22 },
    frigate: { n: 'Frigate', hp: 100, spd: 15, acc: 3.6, turn: .92, guns: 5, rel: 4, dmg: 7, range: 170, size: 11, sp: 'chain', spN: 'Chain shot', spCd: 24 },
    galleon: { n: 'Galleon', hp: 150, spd: 11, acc: 2.6, turn: .64, guns: 7, rel: 5.2, dmg: 7.5, range: 185, size: 14, sp: 'smoke', spN: 'Smoke screen', spCd: 26 } };
  const MODES = { duel: { n: 'Duel', R: 420, mins: 6 }, clash: { n: 'Alliance clash', R: 560, mins: 9 }, ffa: { n: 'Free-for-all', R: 760, mins: 9 } };
  const VB = 115, TICK = 100, WEATHER = ['clear', 'sunset', 'storm', 'fog', 'night'];
  // cosmetics: unlocked by total wins (any mode)
  const COS = { paint: [['nation', 'Nation colours', 0], ['oak', 'Natural oak', 0], ['black', 'Black hull', 1], ['white', 'White & gold', 3], ['red', 'Crimson', 5], ['royal', 'Royal blue & gold', 10], ['gold', 'Gilded', 20]],
    sail: [['flag', 'Nation flag', 0], ['plain', 'Plain canvas', 0], ['stripes', 'Stripes', 2], ['dark', 'Dark canvas', 4], ['quarter', 'Quartered', 8], ['crimson', 'Crimson sails', 15]],
    fig: [['none', 'None', 0], ['lion', 'Golden lion', 2], ['eagle', 'Eagle', 6], ['dragon', 'Dragon', 12], ['siren', 'Siren', 18]],
    trail: [['none', 'None', 0], ['foam', 'Bright foam', 1], ['gold', 'Gold sparkles', 7], ['fire', 'Embers', 14], ['rainbow', 'Rainbow', 25]] };
  const RANKS = [[0, 'Deckhand'], [1050, 'Bronze'], [1150, 'Silver'], [1250, 'Gold'], [1375, 'Captain'], [1500, 'Admiral']];
  const rankOf = e => RANKS.reduce((a, r) => e >= r[0] ? r[1] : a, 'Deckhand');
  const rec = u => S.sea.r[u] || (S.sea.r[u] = { elo: 1000, w: 0, l: 0, cw: 0, cl: 0, fw: 0, fg: 0, games: 0, dmg: 0, sinks: 0, hits: 0, shots: 0 });
  const wins = u => { const r = S.sea.r[u]; return r ? r.w + r.cw + r.fw : 0; };
  const cosOf = u => { const c = Object.assign({ paint: 'nation', sail: 'flag', fig: 'none', trail: 'none' }, S.sea.cos[u] || {}), w = wins(u); for (const k of Object.keys(COS)) { const it = COS[k].find(x => x[0] === c[k]); if (!it || it[2] > w) c[k] = COS[k][0][0]; } return c; };

  /* ---------- escrow: wagers held while a match runs; anything left after a restart goes back ---------- */
  function refundAll(why) { let n = 0; for (const [mid, E] of Object.entries(S.sea.esc)) { for (const [u, amt] of Object.entries(E)) { const d = S.docs['nations/' + u]; if (d && amt > 0) { d.cash = (d.cash || 0) + amt; n++; try { addNote(u, 'economy', `⚓ Your ${WP.moneyS(amt)} sea battle wager was returned (${why}).`); } catch (e) {} } } delete S.sea.esc[mid]; } if (n) persist(); return n; }
  setTimeout(() => { try { refundAll('the server restarted during the battle'); } catch (e) { logErr('sea refund: ' + (e.stack || e)); } }, 3000);
  const pay = (u, amt) => { const d = S.docs['nations/' + u]; if (!d || !amt) return; d.cash = (d.cash || 0) + amt; };
  const day = u => { try { return Math.max(0, H.pktDay(u)); } catch (e) { return 0; } };

  /* ---------- lobbies (in memory) ---------- */
  const matches = new Map(), chal = new Map(), clashes = new Map(), ffaQ = new Map(); let ffaAt = 0, mid = 0;
  const inMatch = u => [...matches.values()].find(m => m.state !== 'over' && m.byU[u] != null);
  const inClash = u => [...clashes.values()].find(c => c.a.some(x => x.u === u) || c.b.some(x => x.u === u));
  function busy(u) { if (inMatch(u)) return 'You are already in a sea battle.'; if (ffaQ.has(u)) return 'You are waiting for a free-for-all. Leave the queue first.'; if (inClash(u)) return 'You are in a clash lobby. Leave it first.'; return null; }
  const liveCount = () => [...matches.values()].filter(m => m.state !== 'over').length;
  const pushLobby = (() => { let t = null; return () => { if (t) return; t = setTimeout(() => { t = null; try { H.broadcast('sea', { type: 'lobby' }); } catch (e) {} }, 400); }; })();
  const canPlay = u => { const d = S.docs['nations/' + u]; if (!d || d.ai) return 'Found a nation first.'; if (!CFG().on) return 'Sea battles are closed right now.'; const j = H.hcJail(u); if (j) return j.error || 'Your account is on hold.'; return null; };

  /* ---------- the arena ---------- */
  function seeded(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  function islandsFor(seed, R, spawns) { const r = seeded(seed), out = []; const want = Math.round(R / 95); let tries = 0;
    while (out.length < want && tries++ < 400) { const a = r() * 6.283, d = Math.sqrt(r()) * R * .82, x = Math.cos(a) * d, z = Math.sin(a) * d, rad = 14 + r() * 32;
      if (spawns.some(p => Math.hypot(p[0] - x, p[1] - z) < rad + 70) || out.some(i => Math.hypot(i[0] - x, i[1] - z) < i[2] + rad + 45)) continue; out.push([Math.round(x), Math.round(z), Math.round(rad), Math.floor(r() * 1e6)]); }
    return out; }
  function createMatch(mode, entries, opt = {}) { // entries: [{u, cls, team}]
    const M = MODES[mode], R = M.R, id = (++mid).toString(36) + crypto.randomBytes(3).toString('hex'), seed = crypto.randomBytes(4).readUInt32LE(0), n = entries.length, sp = [];
    entries.forEach((e, i) => { let x, z, yaw;
      if (mode === 'duel') { x = (i ? 1 : -1) * R * .45; z = (i ? 1 : -1) * 40; }
      else if (mode === 'clash') { const tm = entries.filter(q => q.team === e.team), k = tm.indexOf(e); x = (e.team ? 1 : -1) * R * .55; z = (k - (tm.length - 1) / 2) * 55; }
      else { const a = i / n * 6.283; x = Math.cos(a) * R * .7; z = Math.sin(a) * R * .7; }
      yaw = Math.atan2(x, z); sp.push([x, z, yaw]); });
    const m = { id, mode, R, seed, wx: opt.wx || WEATHER[Math.floor(Math.random() * WEATHER.length)], state: 'count', t0: now_(), live: now_() + 9000, ends: now_() + 9000 + M.mins * 60e3, tick: 0,
      ships: [], byU: {}, balls: [], bid: 0, ev: [], conns: new Set(), watch: new Set(), zone: mode === 'ffa' ? { r: R, from: R, to: 130, t0: now_() + 9000 + 50e3, t1: now_() + 9000 + 50e3 + 6 * 60e3 } : null,
      wager: opt.wager || 0, out: [], name: opt.name || '', stats: {} };
    m.isl = islandsFor(seed, R, sp.map(p => [p[0], p[1]]));
    entries.forEach((e, i) => { const C = CLS[e.cls] ? e.cls : 'frigate', c = CLS[C]; const s = { sid: i, u: e.u, cls: C, team: mode === 'ffa' ? i : mode === 'duel' ? i : e.team, x: sp[i][0], z: sp[i][1], yaw: sp[i][2], v: 0, hp: c.hp, max: c.hp,
      thr: 0, rud: 0, rel: [0, 0], spAt: 0, boost: 0, smoke: 0, slow: 0, chain: 0, sunk: 0, lastHit: 0, lastIn: now_(), conn: false, name: nm(e.u), col: (S.docs['nations/' + e.u] || {}).color || '#8b98a5', cos: cosOf(e.u), rams: {} };
      m.ships.push(s); m.byU[e.u] = i; m.stats[e.u] = { dmg: 0, hits: 0, shots: 0, sinks: 0 }; });
    matches.set(id, m);
    if (m.wager) { S.sea.esc[id] = {}; for (const s of m.ships) { const d = S.docs['nations/' + s.u]; d.cash = (d.cash || 0) - m.wager; S.sea.esc[id][s.u] = m.wager; } persist(); }
    for (const s of m.ships) try { sendTo(s.u, 'sea', { type: 'start', id, mode }); } catch (e) {}
    pushLobby(); audit('system', 'Sea battle started', null, `${M.n}: ${m.ships.map(s => s.name).join(', ')}${m.wager ? `, wager ${WP.moneyS(m.wager)}` : ''}`); return m; }

  const fwd = s => [-Math.sin(s.yaw), -Math.cos(s.yaw)], right = s => [Math.cos(s.yaw), -Math.sin(s.yaw)];
  const foes = (m, a, b) => a.sid !== b.sid && (m.mode === 'clash' ? a.team !== b.team : true);
  function fire(m, s, side, t) { const c = CLS[s.cls], si = side === 1 ? 1 : 0; if (s.sunk || t < s.rel[si] || m.state !== 'live') return; s.rel[si] = t + c.rel * 1000;
    const [fx, fz] = fwd(s), [rx, rz] = right(s), chain = s.chain > t, list = [], first = m.bid; if (chain) s.chain = 0;
    for (let i = 0; i < c.guns; i++) { const off = (c.guns > 1 ? i / (c.guns - 1) - .5 : 0) * c.size * .62, sp = rnd(-.055, .055), dx = rx * side + fx * sp, dz = rz * side + fz * sp, l = Math.hypot(dx, dz);
      const b = { id: m.bid++, x: s.x + fx * off + rx * side * c.size * .2, z: s.z + fz * off + rz * side * c.size * .2, vx: dx / l * VB + fx * s.v, vz: dz / l * VB + fz * s.v, t: 0, life: c.range * rnd(.92, 1.06) / VB, from: s.sid, dmg: c.dmg * (chain ? .6 : 1), chain }; m.balls.push(b);
      list.push(Math.round(b.x * 10), Math.round(b.z * 10), Math.round(b.vx * 10), Math.round(b.vz * 10), Math.round(b.life * 1000)); }
    m.stats[s.u].shots += c.guns; m.ev.push(['f', s.sid, side, first, chain ? 1 : 0, list]); }
  function special(m, s, t) { const c = CLS[s.cls]; if (s.sunk || t < s.spAt || m.state !== 'live') return; s.spAt = t + c.spCd * 1000;
    if (c.sp === 'ram') s.boost = t + 3200; else if (c.sp === 'chain') s.chain = t + 9000; else s.smoke = t + 6500; m.ev.push(['sp', s.sid, c.sp]); }
  function hurt(m, s, dmg, by, t, x, z, crit, bid) { if (s.sunk) return; dmg = Math.round(dmg * 10) / 10; s.hp = Math.max(0, s.hp - dmg); s.lastHit = t; const B = m.ships[by];
    if (B && B.sid !== s.sid) { m.stats[B.u].dmg += dmg; m.stats[B.u].hits++; } m.ev.push(['h', s.sid, Math.round(dmg * 10), crit ? 1 : 0, Math.round(x * 10), Math.round(z * 10), by == null ? -1 : by, bid == null ? -1 : bid]);
    if (s.hp <= 0) { s.sunk = t; s.v = 0; m.out.push(s.sid); if (B && B.sid !== s.sid) m.stats[B.u].sinks++; m.ev.push(['k', s.sid, by == null ? -1 : by]); } }
  function segDist(px, pz, ax, az, bx, bz) { const vx = bx - ax, vz = bz - az, w = vx * vx + vz * vz, t = w ? clamp(((px - ax) * vx + (pz - az) * vz) / w, 0, 1) : 0; return Math.hypot(px - ax - vx * t, pz - az - vz * t); }

  function step(m) { const t = now_(), dt = TICK / 1000; m.tick++;
    if (m.state === 'count' && t >= m.live) { m.state = 'live'; m.ev.push(['go']); }
    if (m.state === 'live') {
      for (const s of m.ships) { if (s.sunk) continue; const c = CLS[s.cls]; const idle = !s.conn && t - s.lastIn > 20e3; const thr = idle ? 0 : s.thr, rud = idle ? 0 : s.rud;
        const top = c.spd * (s.slow > t ? .55 : 1) * (s.boost > t ? 1.7 : 1), want = thr * top; s.v += clamp(want - s.v, -c.acc * 2 * dt, c.acc * dt * (s.boost > t ? 2.5 : 1));
        const tf = clamp(.35 + Math.abs(s.v) / c.spd * .65, .35, 1); s.yaw -= rud * c.turn * tf * dt; const [fx, fz] = fwd(s); s.x += fx * s.v * dt; s.z += fz * s.v * dt;
        const d0 = Math.hypot(s.x, s.z); if (d0 > m.R) { s.x *= m.R / d0; s.z *= m.R / d0; s.v *= .6; }
        for (const I of m.isl) { const dx = s.x - I[0], dz = s.z - I[1], d = Math.hypot(dx, dz), lim = I[2] + c.size * .42; if (d < lim) { s.x = I[0] + dx / d * lim; s.z = I[1] + dz / d * lim; if (Math.abs(s.v) > 7 && t - (s.reef || 0) > 1500) { s.reef = t; hurt(m, s, 3, null, t, s.x, s.z, false); } s.v *= .5; } }
        if (m.zone && t > m.zone.t0) { const k = clamp((t - m.zone.t0) / (m.zone.t1 - m.zone.t0), 0, 1); m.zone.r = m.zone.from + (m.zone.to - m.zone.from) * k; if (Math.hypot(s.x, s.z) > m.zone.r && m.tick % 5 === 0) hurt(m, s, 2, null, t, s.x, s.z, false); }
        if (t - s.lastHit > 10e3 && s.hp < s.max && m.tick % 5 === 0) s.hp = Math.min(s.max, s.hp + .75); }
      // ships bump into each other; a sloop at ramming speed does real damage
      for (let i = 0; i < m.ships.length; i++) for (let j = i + 1; j < m.ships.length; j++) { const a = m.ships[i], b = m.ships[j]; if (a.sunk || b.sunk) continue; const ca = CLS[a.cls], cb = CLS[b.cls], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || .01, lim = (ca.size + cb.size) * .4;
        if (d < lim) { const p = (lim - d) / 2; a.x -= dx / d * p; a.z -= dz / d * p; b.x += dx / d * p; b.z += dz / d * p;
          for (const [s1, s2] of [[a, b], [b, a]]) if (s1.boost > t && Math.abs(s1.v) > 10 && foes(m, s1, s2) && t - (s1.rams[s2.sid] || 0) > 1500) { s1.rams[s2.sid] = t; hurt(m, s2, 22, s1.sid, t, s2.x, s2.z, false); hurt(m, s1, 4, null, t, s1.x, s1.z, false); }
          a.v *= .8; b.v *= .8; } }
    }
    // cannonballs: checked in small steps so fast shots never skip through a hull
    for (let k = m.balls.length - 1; k >= 0; k--) { const b = m.balls[k]; let gone = false; for (let q = 0; q < 4 && !gone; q++) { const h = dt / 4; b.x += b.vx * h; b.z += b.vz * h; b.t += h; if (b.t < .06) continue;
        for (const I of m.isl) if (Math.hypot(b.x - I[0], b.z - I[1]) < I[2] * .92) { gone = true; m.ev.push(['r', b.id]); break; } if (gone) break;
        const S0 = m.ships[b.from]; for (const s of m.ships) { if (s.sunk || !S0 || !foes(m, S0, s)) continue; const c = CLS[s.cls], [fx, fz] = fwd(s), L = c.size * .38, d = segDist(b.x, b.z, s.x - fx * L, s.z - fz * L, s.x + fx * L, s.z + fz * L);
          if (d < c.size * .17 + .7) { if (s.smoke > now_() && Math.random() < .5) continue; const crit = Math.random() < .08; hurt(m, s, b.dmg * (crit ? 2 : 1), b.from, now_(), b.x, b.z, crit, b.id); if (b.chain) s.slow = now_() + 5000; gone = true; break; } } }
      if (gone || b.t >= b.life) m.balls.splice(k, 1); }
    // the end
    if (m.state === 'live') { const alive = m.ships.filter(s => !s.sunk), teams = new Set(alive.map(s => s.team));
      if (teams.size <= 1 || t >= m.ends) finish(m, teams.size === 1 ? [...teams][0] : null); }
    send(m); }

  function finish(m, winTeam) { if (m.state === 'over') return; m.state = 'over'; m.overAt = now_(); const C = CFG(), res = { mode: m.mode, ships: [] };
    // no clear winner when time runs out: the side with the most health left (as a share) wins
    if (winTeam == null) { const tot = {}; for (const s of m.ships) { tot[s.team] = tot[s.team] || [0, 0]; tot[s.team][0] += s.hp; tot[s.team][1] += s.max; } const best = Object.entries(tot).map(([k, v]) => [+k, v[0] / v[1]]).sort((a, b) => b[1] - a[1]); if (best.length && (best.length < 2 || best[0][1] > best[1][1] + 1e-6)) winTeam = best[0][0]; }
    const order = m.mode === 'ffa' ? [...m.ships.filter(s => !s.sunk).sort((a, b) => b.hp - a.hp).map(s => s.sid), ...[...m.out].reverse()] : null;
    for (const s of m.ships) { const r = rec(s.u), st = m.stats[s.u], won = winTeam != null && s.team === winTeam; r.games++; r.dmg += Math.round(st.dmg); r.sinks += st.sinks; r.hits += st.hits; r.shots += st.shots;
      const place = order ? order.indexOf(s.sid) + 1 : won ? 1 : 2; let pr = 0, elo0 = r.elo;
      if (m.mode === 'duel') { const o = m.ships.find(x => x.sid !== s.sid), ro = rec(o.u); if (winTeam != null) { const ex = 1 / (1 + Math.pow(10, (ro.elo - r.elo) / 400)); r.elo = Math.round(r.elo + 32 * ((won ? 1 : 0) - ex)); if (won) { r.w++; pr = C.duelPr; } else r.l++; } }
      else if (m.mode === 'clash') { const opp = m.ships.filter(x => x.team !== s.team), avg = opp.reduce((a, x) => a + rec(x.u).elo, 0) / Math.max(1, opp.length); if (winTeam != null) { const ex = 1 / (1 + Math.pow(10, (avg - r.elo) / 400)); r.elo = Math.round(r.elo + 24 * ((won ? 1 : 0) - ex)); if (won) { r.cw++; pr = C.clashPr; } else r.cl++; } }
      else { r.fg++; if (place === 1) r.fw++; pr = place <= 3 ? (C.ffaPr[place - 1] || 0) : 0; const n = m.ships.length; r.elo = Math.round(r.elo + 20 * ((n - place) / Math.max(1, n - 1) - .5)); }
      const d = S.docs['nations/' + s.u]; if (d && pr) d.prestige = (d.prestige || 0) + pr;
      res.ships.push({ sid: s.sid, u: s.u, name: s.name, won, place, pr, elo: r.elo, de: r.elo - elo0, rank: rankOf(r.elo), dmg: Math.round(st.dmg), hits: st.hits, shots: st.shots, sinks: st.sinks, hp: Math.round(s.hp), team: s.team }); }
    // wagers: the winner takes the pot, less the harbour fee (the fee leaves the economy); a draw gives both back
    if (m.wager && S.sea.esc[m.id]) { const E = S.sea.esc[m.id], pot = Object.values(E).reduce((a, b) => a + b, 0); if (winTeam != null) { const w = m.ships.find(s => s.team === winTeam), got = Math.floor(pot * (1 - C.fee)); pay(w.u, got); res.pot = got; res.fee = pot - got; for (const s of m.ships) addNote(s.u, 'economy', s.team === winTeam ? `⚓ You won the sea duel and the ${WP.moneyS(got)} pot (after the ${Math.round(C.fee * 100)}% harbour fee).` : `⚓ You lost the sea duel and your ${WP.moneyS(m.wager)} wager.`); } else for (const [u, a] of Object.entries(E)) { pay(u, a); addNote(u, 'economy', `⚓ The sea duel was a draw: your ${WP.moneyS(a)} wager was returned.`); } delete S.sea.esc[m.id]; }
    for (const s of res.ships) { const r_ = res.ships.find(x => x.sid === s.sid); if (!m.wager || m.mode !== 'duel') try { addNote(s.u, 'military', `⚓ ${MODES[m.mode].n}: ${m.mode === 'ffa' ? `you finished #${s.place} of ${m.ships.length}` : s.won ? 'victory!' : winTeam == null ? 'a draw' : 'defeat'}. ${s.dmg} damage, ${s.sinks} ship${s.sinks === 1 ? '' : 's'} sunk.${s.pr ? ` +${s.pr} prestige.` : ''}`); } catch (e) {} }
    const top = res.ships.find(s => s.place === 1 && (m.mode !== 'duel' || s.won)); if (top && (m.mode !== 'duel' || m.wager >= 1e9) && m.ships.length >= 2) try { systemMessage(m.mode === 'ffa' ? `⚓ ${top.name} won a ${m.ships.length}-ship free-for-all sea battle!` : m.mode === 'clash' ? `⚓ Alliance clash at sea: ${res.ships.filter(s => s.won).map(s => s.name).join(', ')} won!` : `⚓ ${top.name} won a sea duel against ${res.ships.find(s => !s.won).name}${m.wager ? ` and a ${WP.moneyS(res.pot)} pot` : ''}!`); } catch (e) {}
    S.sea.hist = [{ id: m.id, mode: m.mode, t: m.overAt, n: m.ships.length, win: top ? top.name : null, names: m.ships.map(s => s.name).slice(0, 8), wager: m.wager || 0, us: m.ships.map(s => s.u) }, ...S.sea.hist].slice(0, 40);
    m.res = res; m.ev.push(['x', res]); persist(); pushLobby(); try { send(m); m.lastSend = now_(); } catch (e) {} }

  /* ---------- what goes over the wire ---------- */
  const q10 = v => Math.round(v * 10), q100 = v => Math.round(v * 100);
  function flags(s, t) { return (s.sunk ? 1 : 0) | (s.smoke > t ? 2 : 0) | (s.slow > t ? 4 : 0) | (s.boost > t ? 8 : 0) | (!s.conn ? 16 : 0) | (s.chain > t ? 32 : 0); }
  function send(m) { const t = now_(), ev = m.ev; m.ev = []; const z = m.zone ? [Math.round(m.zone.r), m.zone.t0, m.zone.t1, m.zone.to] : 0;
    const full = []; for (const s of m.ships) full.push(s.sid, q10(s.x), q10(s.z), q100(s.yaw), q10(s.v), Math.round(s.hp * 10), flags(s, t));
    const base = JSON.stringify(['s', m.tick, t, m.state, full, ev, z]);
    for (const c of m.conns) { if (!c.open) continue; if (c.watch && m.tick % 2 && !ev.length) continue; // spectators get five updates a second
      const me = c.sid != null ? m.ships[c.sid] : null; let msg = base;
      if (me && m.ships.length > 6 && m.tick % 3) { const near = []; for (const s of m.ships) if (s === me || Math.hypot(s.x - me.x, s.z - me.z) < 420) near.push(s.sid, q10(s.x), q10(s.z), q100(s.yaw), q10(s.v), Math.round(s.hp * 10), flags(s, t)); msg = JSON.stringify(['s', m.tick, t, m.state, near, ev, z]); } // far ships every third update
      if (me) { const r = [Math.max(0, me.rel[0] - t), Math.max(0, me.rel[1] - t), Math.max(0, me.spAt - t)]; msg = msg.slice(0, -1) + ',' + JSON.stringify(r) + ']'; }
      wsSend(c, msg); } }
  function initMsg(m, sid) { return JSON.stringify(['init', { id: m.id, mode: m.mode, R: m.R, seed: m.seed, wx: m.wx, isl: m.isl, state: m.state, live: m.live, ends: m.ends, now: now_(), you: sid, wager: m.wager,
    ships: m.ships.map(s => [s.sid, s.u, s.name, s.col, s.cls, s.team, s.cos, Math.round(s.max)]), cls: CLS, zone: m.zone, res: m.res || null }]); }

  /* ---------- WebSocket (RFC 6455, text frames only) ---------- */
  let OUT = 0;
  function wsSend(c, str) { if (!c.open) return; try { const p = Buffer.from(str), n = p.length, h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })(); c.out += n + h.length; OUT += n + h.length; c.sock.write(Buffer.concat([h, p])); } catch (e) { wsClose(c); } }
  function wsClose(c) { if (!c.open) return; c.open = false; try { c.sock.end(Buffer.from([0x88, 0])); } catch (e) {} try { c.sock.destroy(); } catch (e) {} onClose(c); }
  function upgrade(req, sock, head) { let u; try { u = new URL(req.url, 'http://x'); } catch (e) { return sock.destroy(); } if (u.pathname !== '/ws/sea') return false;
    const key = req.headers['sec-websocket-key'], me = auth(req); if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !sameOrigin(req) || !me) { try { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); } catch (e) {} return true; }
    const m = matches.get(u.searchParams.get('m') || ''), watch = u.searchParams.get('role') === 'watch'; if (!m) { try { sock.end('HTTP/1.1 404 Not Found\r\n\r\n'); } catch (e) {} return true; }
    const sid = m.byU[me.id]; if (!watch && sid == null) { try { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); } catch (e) {} return true; }
    if (watch && m.watch.size >= CFG().spect) { try { sock.end('HTTP/1.1 429 Too Many Requests\r\n\r\n'); } catch (e) {} return true; }
    const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n'); sock.setNoDelay(true); sock.setTimeout(0);
    const c = { sock, open: true, buf: Buffer.alloc(0), m, uid: me.id, sid: watch ? null : sid, watch, seen: now_(), msgs: 0, win: now_(), out: 0, cheerAt: 0 };
    if (watch) m.watch.add(c); else { for (const o of m.conns) if (o.sid === sid) wsClose(o); const s = m.ships[sid]; s.conn = true; s.lastIn = now_(); } m.conns.add(c);
    sock.on('data', d => { c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d; if (c.buf.length > 16384) return wsClose(c); parse(c); }); sock.on('close', () => { c.open = false; onClose(c); }); sock.on('error', () => wsClose(c));
    wsSend(c, initMsg(m, c.sid)); if (head && head.length) { c.buf = head; parse(c); } return true; }
  function parse(c) { while (c.buf.length >= 2) { const b0 = c.buf[0], b1 = c.buf[1], op = b0 & 15, masked = b1 & 128; let len = b1 & 127, o = 2;
      if (len === 126) { if (c.buf.length < 4) return; len = c.buf.readUInt16BE(2); o = 4; } else if (len === 127) return wsClose(c); if (!masked || len > 2048) return wsClose(c);
      if (c.buf.length < o + 4 + len) return; const mk = c.buf.slice(o, o + 4), p = Buffer.from(c.buf.slice(o + 4, o + 4 + len)); for (let i = 0; i < p.length; i++) p[i] ^= mk[i & 3]; c.buf = c.buf.slice(o + 4 + len); c.seen = now_();
      if (op === 8) return wsClose(c); if (op === 9) { try { c.sock.write(Buffer.concat([Buffer.from([0x8A, p.length]), p])); } catch (e) {} continue; } if (op !== 1) continue;
      const t = now_(); if (t - c.win > 1000) { c.win = t; c.msgs = 0; } if (++c.msgs > 30) continue; let a; try { a = JSON.parse(p.toString()); } catch (e) { continue; } if (!Array.isArray(a)) continue; onMsg(c, a); } }
  const CHEERS = ['👏', '🔥', '😂', '😱', '💀', '🎯', '⚓', '🏆', 'GG'];
  function onMsg(c, a) { const m = c.m, t = now_();
    if (a[0] === 'i' && c.sid != null) { const s = m.ships[c.sid]; if (!s || s.sunk) return; s.thr = clamp(+a[1] || 0, -.3, 1); s.rud = clamp(+a[2] || 0, -1, 1); s.lastIn = t; const f = a[3] | 0; if (f & 1) fire(m, s, -1, t); if (f & 2) fire(m, s, 1, t); if (f & 4) special(m, s, t); }
    else if (a[0] === 'c') { if (t - c.cheerAt < 1800) return; const e = CHEERS[a[1] | 0]; if (!e) return; c.cheerAt = t; m.ev.push(['c', e, c.sid != null ? m.ships[c.sid].name : nm(c.uid), c.sid == null ? 1 : 0]); }
    else if (a[0] === 'p') wsSend(c, JSON.stringify(['p', a[1] | 0, t])); }
  function onClose(c) { const m = c.m; if (!m) return; m.conns.delete(c); m.watch.delete(c); if (c.sid != null && ![...m.conns].some(o => o.sid === c.sid)) { const s = m.ships[c.sid]; if (s) s.conn = false; } }
  setInterval(() => { const t = now_(); for (const m of matches.values()) { for (const c of m.conns) if (t - c.seen > 75e3) wsClose(c); else if (m.state === 'over') { try { c.sock.write(Buffer.from([0x89, 0])); } catch (e) {} } } }, 25e3).unref();

  /* ---------- the clock ---------- */
  setInterval(() => { const t = now_(); for (const [id, m] of matches) { try { if (m.state === 'over') { if (t - m.overAt > 90e3) { for (const c of m.conns) wsClose(c); matches.delete(id); } else if (t - (m.lastSend || 0) > 1000) { m.lastSend = t; m.tick++; send(m); } continue; } step(m); } catch (e) { logErr('sea step: ' + (e.stack || e)); try { finish(m, null); } catch (_) {} } }
    for (const [id, x] of chal) if (t > x.exp) { chal.delete(id); try { sendTo(x.from, 'sea', { type: 'lobby' }); sendTo(x.to, 'sea', { type: 'lobby' }); } catch (e) {} }
    for (const [id, cl] of clashes) if (t - cl.t > 20 * 60e3) { clashes.delete(id); pushLobby(); }
    if (ffaQ.size && ffaAt && t >= ffaAt) startFfa(); }, TICK).unref();
  function startFfa() { for (const u of [...ffaQ.keys()]) if (!isOnline(u) || inMatch(u) || canPlay(u)) ffaQ.delete(u); if (ffaQ.size < 3) { ffaAt = 0; pushLobby(); return; } if (liveCount() >= CFG().maxMatches) { ffaAt = now_() + 15e3; return; }
    const ents = [...ffaQ.entries()].slice(0, 20).map(([u, q]) => ({ u, cls: q.cls })); for (const e of ents) ffaQ.delete(e.u); ffaAt = ffaQ.size >= 3 ? now_() + 30e3 : 0; createMatch('ffa', ents); }

  /* ---------- the lobby API (/api/sea) ---------- */
  function view(u) { const C = CFG(), r = S.sea.r[u] || null, t = now_(), d = S.docs['nations/' + u];
    const ladder = Object.entries(S.sea.r).filter(([k, x]) => x.games > 0 && S.docs['nations/' + k]).sort((a, b) => b[1].elo - a[1].elo).slice(0, 25).map(([k, x]) => ({ u: k, name: nm(k), elo: x.elo, rank: rankOf(x.elo), w: x.w + x.cw + x.fw, l: x.l + x.cl, g: x.games }));
    const m = inMatch(u); return { on: C.on, wagers: C.wagers, fee: C.fee, maxWager: Math.floor(day(u) * C.maxWagerDays / 1e6) * 1e6, cash: d ? Math.floor(d.cash || 0) : 0, cls: CLS, modes: MODES, cheers: CHEERS,
      me: { r: r ? Object.assign({ rank: rankOf(r.elo) }, r) : { elo: 1000, rank: 'Deckhand', w: 0, l: 0, cw: 0, cl: 0, fw: 0, fg: 0, games: 0, dmg: 0, sinks: 0, hits: 0, shots: 0 }, cos: cosOf(u), wins: wins(u), pick: S.sea.cls[u] || 'frigate', match: m ? { id: m.id, mode: m.mode } : null, inFfa: ffaQ.has(u), clash: (inClash(u) || {}).id || null },
      COS, chal: { in: [...chal.values()].filter(x => x.to === u).map(x => ({ id: x.id, from: x.from, name: nm(x.from), wager: x.wager, exp: x.exp })), out: [...chal.values()].filter(x => x.from === u).map(x => ({ id: x.id, to: x.to, name: nm(x.to), wager: x.wager, exp: x.exp })) },
      ffa: { n: ffaQ.size, names: [...ffaQ.keys()].slice(0, 20).map(nm), at: ffaAt },
      clashes: [...clashes.values()].map(c => ({ id: c.id, name: c.name, host: c.host, hostName: nm(c.host), size: c.size, ally: c.ally, a: c.a.map(x => ({ u: x.u, name: nm(x.u) })), b: c.b.map(x => ({ u: x.u, name: nm(x.u) })) })),
      live: [...matches.values()].filter(x => x.state !== 'over').map(x => ({ id: x.id, mode: x.mode, n: x.ships.length, names: x.ships.map(s => s.name).slice(0, 6), alive: x.ships.filter(s => !s.sunk).length, t0: x.live, watch: x.watch.size, wager: x.wager })),
      ladder, hist: S.sea.hist.filter(h => (h.us || []).includes(u)).slice(0, 10).map(({ us, ...h }) => h), recent: S.sea.hist.slice(0, 8).map(({ us, ...h }) => h), busy: liveCount() >= C.maxMatches }; }
  function api(u, b) { const op = String(b.op || ''), C = CFG(), t = now_(); const no = canPlay(u);
    if (op === 'cos') { const c = Object.assign({}, S.sea.cos[u] || {}), w = wins(u); for (const k of Object.keys(COS)) if (b[k] != null) { const it = COS[k].find(x => x[0] === b[k]); if (!it) return { error: 'Unknown choice.' }; if (it[2] > w) return { error: `Win ${it[2]} sea battle${it[2] === 1 ? '' : 's'} to unlock ${it[1]}.` }; c[k] = it[0]; } if (b.cls && CLS[b.cls]) S.sea.cls[u] = b.cls; S.sea.cos[u] = c; persist(); return { ok: 1 }; }
    if (no) return { error: no };
    const cls = CLS[b.cls] ? b.cls : (S.sea.cls[u] || 'frigate'); if (CLS[b.cls]) S.sea.cls[u] = b.cls;
    if (op === 'challenge') { const to = String(b.to || ''); if (to === u) return { error: 'Pick another nation.' }; const td = S.docs['nations/' + to]; if (!td || td.ai) return { error: 'That nation cannot be challenged.' }; if (!isOnline(to)) return { error: `${nm(to)} is not online right now.` };
      const bz = busy(u) || (inMatch(to) ? `${nm(to)} is already in a sea battle.` : null); if (bz) return { error: bz }; if ([...chal.values()].filter(x => x.from === u).length >= 3) return { error: 'You already have 3 open challenges.' };
      let wager = Math.max(0, Math.floor(+b.wager || 0)); if (wager) { if (!C.wagers) return { error: 'Wagers are switched off right now.' }; if (wager < 1e6) return { error: 'The smallest wager is $1M.' }; const cap = Math.floor(Math.min(day(u), day(to)) * C.maxWagerDays); if (wager > cap) return { error: `The biggest wager between you two is ${WP.moneyS(cap)} (half a day of the smaller nation's income).` };
        if (H.sharesNetwork(u, to)) return { error: 'Wagers are not allowed between accounts on the same network.' }; if ((S.docs['nations/' + u].cash || 0) < wager) return { error: 'You do not have that much in your treasury.' }; }
      const id = crypto.randomBytes(5).toString('hex'); chal.set(id, { id, from: u, to, cls, wager, exp: t + 120e3 });
      try { sendTo(to, 'sea', { type: 'challenge', id, from: u, name: nm(u), wager, cls }); sendTo(u, 'sea', { type: 'lobby' }); } catch (e) {} addNote(to, 'military', `⚓ ${nm(u)} challenged you to a sea duel${wager ? ` for a ${WP.moneyS(wager)} wager each` : ''}. Answer from Sea Battles within 2 minutes.`, '/play#sea'); return { ok: 1, msg: `Challenge sent to ${nm(to)}. It lasts 2 minutes.` }; }
    if (op === 'decline' || op === 'cancel') { const x = chal.get(String(b.id || '')); if (!x || (x.to !== u && x.from !== u)) return { error: 'That challenge has ended.' }; chal.delete(x.id); try { sendTo(x.from, 'sea', { type: 'lobby', msg: x.to === u ? `${nm(u)} declined your sea duel.` : '' }); sendTo(x.to, 'sea', { type: 'lobby' }); } catch (e) {} return { ok: 1 }; }
    if (op === 'accept') { const x = chal.get(String(b.id || '')); if (!x || x.to !== u) return { error: 'That challenge has ended.' }; const bz = busy(u) || (inMatch(x.from) ? `${nm(x.from)} is already in a battle.` : busy(x.from)); if (bz) return { error: bz }; if (liveCount() >= C.maxMatches) return { error: 'Every arena is busy. Try again in a minute.' };
      if (x.wager) { for (const v of [u, x.from]) if ((S.docs['nations/' + v].cash || 0) < x.wager) return { error: `${v === u ? 'You do' : nm(v) + ' does'} not have the ${WP.moneyS(x.wager)} wager any more.` }; }
      chal.delete(x.id); for (const [k, y] of chal) if (y.from === u || y.to === u || y.from === x.from || y.to === x.from) chal.delete(k); const m = createMatch('duel', [{ u: x.from, cls: x.cls }, { u, cls }], { wager: x.wager }); return { ok: 1, id: m.id }; }
    if (op === 'ffa') { const bz = busy(u); if (bz) return { error: bz }; ffaQ.set(u, { cls, t }); if (ffaQ.size >= 3 && !ffaAt) ffaAt = t + 45e3; if (ffaQ.size >= 20) ffaAt = t; pushLobby(); return { ok: 1, msg: ffaQ.size >= 3 ? 'You are in! The battle starts when the countdown ends.' : `You are in the queue (${ffaQ.size}/3 needed to start).` }; }
    if (op === 'ffaleave') { ffaQ.delete(u); if (ffaQ.size < 3) ffaAt = 0; pushLobby(); return { ok: 1 }; }
    if (op === 'clashnew') { const bz = busy(u); if (bz) return { error: bz }; if (clashes.size >= 8) return { error: 'There are too many open clash lobbies. Join one instead.' }; const id = crypto.randomBytes(4).toString('hex'), size = clamp(b.size | 0, 2, 5), d = S.docs['nations/' + u];
      const ally = !!b.ally && !!(d && d.bloc); clashes.set(id, { id, host: u, name: String(b.name || '').replace(/[<>]/g, '').slice(0, 32) || `${nm(u)}'s clash`, size, ally, bloc: ally ? d.bloc : null, a: [{ u, cls }], b: [], t }); pushLobby(); return { ok: 1, id }; }
    if (op === 'clashjoin') { const cl = clashes.get(String(b.id || '')); if (!cl) return { error: 'That lobby has closed.' }; const cur = inClash(u); if (cur && cur.id !== cl.id) return { error: 'Leave your other lobby first.' }; const bz = !cur && busy(u); if (bz) return { error: bz };
      const team = b.team === 'b' ? 'b' : 'a'; const d = S.docs['nations/' + u]; if (cl.ally) { const hb = cl.bloc; if (team === 'a' && (!d || d.bloc !== hb)) return { error: 'Team A is for the host\'s alliance.' }; if (team === 'b' && d && d.bloc === hb) return { error: 'Your alliance plays as Team A.' }; const bb = cl.b.length ? (S.docs['nations/' + cl.b[0].u] || {}).bloc : null; if (team === 'b' && bb && (!d || d.bloc !== bb)) return { error: 'Team B is already taken by another alliance.' }; }
      cl.a = cl.a.filter(x => x.u !== u); cl.b = cl.b.filter(x => x.u !== u); if (cl[team].length >= cl.size) return { error: 'That team is full.' }; cl[team].push({ u, cls }); if (!cl.a.length && !cl.b.length) clashes.delete(cl.id); pushLobby(); return { ok: 1 }; }
    if (op === 'clashleave') { const cl = inClash(u); if (!cl) return { ok: 1 }; cl.a = cl.a.filter(x => x.u !== u); cl.b = cl.b.filter(x => x.u !== u); if (cl.host === u || (!cl.a.length && !cl.b.length)) clashes.delete(cl.id); pushLobby(); return { ok: 1 }; }
    if (op === 'clashstart') { const cl = clashes.get(String(b.id || '')); if (!cl || cl.host !== u) return { error: 'Only the host can start.' }; if (cl.a.length < 1 || cl.b.length < 1 || cl.a.length + cl.b.length < 3 || Math.abs(cl.a.length - cl.b.length) > 1) return { error: 'You need at least 3 ships, both teams filled, and no more than one ship difference.' };
      if (liveCount() >= C.maxMatches) return { error: 'Every arena is busy. Try again in a minute.' }; const all = [...cl.a.map(x => ({ ...x, team: 0 })), ...cl.b.map(x => ({ ...x, team: 1 }))]; for (const e of all) if (!isOnline(e.u) || inMatch(e.u)) return { error: `${nm(e.u)} is not ready (offline or in another battle).` };
      clashes.delete(cl.id); const m = createMatch('clash', all, { name: cl.name }); return { ok: 1, id: m.id }; }
    return { error: 'Unknown action.' }; }

  /* ---------- admin ---------- */
  function adminView() { const C = CFG(); return { cfg: C, live: [...matches.values()].filter(x => x.state !== 'over').map(x => ({ id: x.id, mode: x.mode, names: x.ships.map(s => s.name), alive: x.ships.filter(s => !s.sunk).length, watch: x.watch.size, wager: x.wager, t0: x.live, out: Math.round([...x.conns].reduce((a, c) => a + c.out, 0) / 1024) })), hist: S.sea.hist.slice(0, 15).map(({ us, ...h }) => h), queue: ffaQ.size, lobbies: clashes.size, players: Object.keys(S.sea.r).length }; }
  function admin(me, b) { const op = String(b.op || ''), c = Object.assign({}, S.config.sea || {});
    if (op === 'cfg') { if (b.on != null) c.on = !!b.on; if (b.wagers != null) c.wagers = !!b.wagers; if (b.fee != null) c.fee = clamp(+b.fee || 0, 0, .25); if (b.maxWagerDays != null) c.maxWagerDays = clamp(+b.maxWagerDays || 0, 0, 3); if (b.duelPr != null) c.duelPr = clamp(b.duelPr | 0, 0, 50); if (b.clashPr != null) c.clashPr = clamp(b.clashPr | 0, 0, 50);
      if (Array.isArray(b.ffaPr)) c.ffaPr = b.ffaPr.slice(0, 3).map(x => clamp(x | 0, 0, 100)); if (b.maxMatches != null) c.maxMatches = clamp(b.maxMatches | 0, 1, 20); if (b.spect != null) c.spect = clamp(b.spect | 0, 0, 200); S.config.sea = c; persist(); audit(me.name, 'Sea battles settings changed', null, JSON.stringify(c).slice(0, 300)); pushLobby(); return { ok: 1, msg: 'Saved.' }; }
    if (op === 'end') { const m = matches.get(String(b.id || '')); if (!m || m.state === 'over') return { error: 'That battle has already ended.' }; finish(m, null); audit(me.name, 'Ended a sea battle', null, m.id); return { ok: 1, msg: 'Battle ended (decided by the health left).' }; }
    return { error: 'Unknown action.' }; }
  return { upgrade, view, api, admin, adminView, CLS, matches, refundAll, bytesOut: () => OUT, conns: () => [...matches.values()].reduce((a, m) => a + m.conns.size, 0), _test: { createMatch, step, finish } };
};
