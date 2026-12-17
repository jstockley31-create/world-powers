'use strict';
/* World Powers: SEA BATTLES (Dec 14, owner). Player-vs-player naval battles: duels (with optional wagers), alliance clashes and free-for-alls.
   The server decides everything that matters: where every ship is, every cannonball, every hit. Players only send their controls.
   Live play uses one WebSocket per player (built in here, no extra packages), sends ten small updates a second, and nothing about a
   running match is written to disk: only the results (ladder, prizes, wagers) are saved. Wagers are held in escrow while a match runs
   and refunded automatically if the server restarts mid-match. Every ship class has the same stats for every nation: skill decides. */
const crypto = require('crypto');

module.exports = function makeSea(H) {
  const { MOD, isMuted, S, auth, sameOrigin, addNote, systemMessage, persist, audit, WP, logErr, sendTo, isOnline, limited } = H;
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
  function upgrade(req, sock, head) { let u; try { u = new URL(req.url, 'http://x'); } catch (e) { return sock.destroy(); } if (u.pathname === '/ws/seaw') { const me0 = auth(req); if (!req.headers['sec-websocket-key'] || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !sameOrigin(req) || !me0) { try { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); } catch (e) {} return true; } return owUpgrade(req, sock, head, u, me0); } if (u.pathname !== '/ws/sea') return false;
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
      const t = now_(); if (t - c.win > 1000) { c.win = t; c.msgs = 0; } if (++c.msgs > 30) continue; let a; try { a = JSON.parse(p.toString()); } catch (e) { continue; } if (!Array.isArray(a)) continue; if (c.ow) { try { owMsg(c, a); } catch (e) { logErr('ow msg: ' + (e.stack || e)); } } else onMsg(c, a); } }
  const CHEERS = ['👏', '🔥', '😂', '😱', '💀', '🎯', '⚓', '🏆', 'GG'];
  function onMsg(c, a) { const m = c.m, t = now_();
    if (a[0] === 'i' && c.sid != null) { const s = m.ships[c.sid]; if (!s || s.sunk) return; s.thr = clamp(+a[1] || 0, -.3, 1); s.rud = clamp(+a[2] || 0, -1, 1); s.lastIn = t; const f = a[3] | 0; if (f & 1) fire(m, s, -1, t); if (f & 2) fire(m, s, 1, t); if (f & 4) special(m, s, t); }
    else if (a[0] === 'c') { if (t - c.cheerAt < 1800) return; const e = CHEERS[a[1] | 0]; if (!e) return; c.cheerAt = t; m.ev.push(['c', e, c.sid != null ? m.ships[c.sid].name : nm(c.uid), c.sid == null ? 1 : 0]); }
    else if (a[0] === 'p') wsSend(c, JSON.stringify(['p', a[1] | 0, t])); }
  function onClose(c) { if (c.ow) return owClose(c); const m = c.m; if (!m) return; m.conns.delete(c); m.watch.delete(c); if (c.sid != null && ![...m.conns].some(o => o.sid === c.sid)) { const s = m.ships[c.sid]; if (s) s.conn = false; } }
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
      ow: owView(u), ladder, hist: S.sea.hist.filter(h => (h.us || []).includes(u)).slice(0, 10).map(({ us, ...h }) => h), recent: S.sea.hist.slice(0, 8).map(({ us, ...h }) => h), busy: liveCount() >= C.maxMatches }; }
  function api(u, b) { const op = String(b.op || ''), C = CFG(), t = now_(); const no = canPlay(u);
    if (op === 'cos') { const c = Object.assign({}, S.sea.cos[u] || {}), w = wins(u); for (const k of Object.keys(COS)) if (b[k] != null) { const it = COS[k].find(x => x[0] === b[k]); if (!it) return { error: 'Unknown choice.' }; if (it[2] > w) return { error: `Win ${it[2]} sea battle${it[2] === 1 ? '' : 's'} to unlock ${it[1]}.` }; c[k] = it[0]; } if (b.cls && CLS[b.cls]) S.sea.cls[u] = b.cls; S.sea.cos[u] = c; persist(); return { ok: 1 }; }
    if (no) return { error: no };
    const cls = CLS[b.cls] ? b.cls : (S.sea.cls[u] || 'frigate'); if (CLS[b.cls]) S.sea.cls[u] = b.cls;
    if (op === 'challenge') { const to = String(b.to || ''); if (to === u) return { error: 'Pick another nation.' }; const td = S.docs['nations/' + to]; if (!td || td.ai) return { error: 'That nation cannot be challenged.' }; if (!isOnline(to)) return { error: `${nm(to)} is not online right now.` };
      const bz = busy(u) || (inMatch(to) ? `${nm(to)} is already in a sea battle.` : null); if (bz) return { error: bz }; if ([...chal.values()].filter(x => x.from === u).length >= 3) return { error: 'You already have 3 open challenges.' };
      let wager = Math.max(0, Math.floor(+b.wager || 0)); if (wager) { if (!C.wagers) return { error: 'Wagers are switched off right now.' }; if (wager < 1e6) return { error: 'The smallest wager is $1M.' }; const cap = Math.floor(Math.min(day(u), day(to)) * C.maxWagerDays); if (wager > cap) return { error: `The biggest wager between you two is ${WP.moneyS(cap)} (half a day of the smaller nation's income).` };
        if (H.sharesNetwork(u, to)) return { error: 'Wagers are not allowed between accounts on the same network.' }; if ((S.docs['nations/' + u].cash || 0) < wager) return { error: 'You do not have that much in your treasury.' }; }
      const id = crypto.randomBytes(5).toString('hex'); chal.set(id, { id, from: u, to, cls, wager, exp: t + 120e3 });
      try { sendTo(to, 'sea', { type: 'challenge', id, from: u, name: nm(u), wager, cls }); sendTo(u, 'sea', { type: 'lobby' }); } catch (e) {} addNote(to, 'military', `⚓ ${nm(u)} challenged you to a sea duel${wager ? ` for a ${WP.moneyS(wager)} wager each` : ''}. Answer from the Open Sea page within 2 minutes.`, '/play#sea'); return { ok: 1, msg: `Challenge sent to ${nm(to)}. It lasts 2 minutes.` }; }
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
  function adminView() { const C = CFG(); return { cfg: C, live: [...matches.values()].filter(x => x.state !== 'over').map(x => ({ id: x.id, mode: x.mode, names: x.ships.map(s => s.name), alive: x.ships.filter(s => !s.sunk).length, watch: x.watch.size, wager: x.wager, t0: x.live, out: Math.round([...x.conns].reduce((a, c) => a + c.out, 0) / 1024) })), hist: S.sea.hist.slice(0, 15).map(({ us, ...h }) => h), queue: ffaQ.size, lobbies: clashes.size, ow: { on: owOn(), sailors: OWC.size, chases: chases.size, races: races.size, flots: flots.size, out: Math.round([...OWC.values()].reduce((a, c) => a + c.out, 0) / 1024) }, players: Object.keys(S.sea.r).length }; }
  function admin(me, b) { const op = String(b.op || ''), c = Object.assign({}, S.config.sea || {});
    if (op === 'cfg') { if (b.on != null) c.on = !!b.on; if (b.ow != null) { c.ow = !!b.ow; if (!c.ow) for (const oc of [...OWC.values()]) { owSend(oc, ['bye', 'The open sea has been closed for now.']); wsClose(oc); } } if (b.wagers != null) c.wagers = !!b.wagers; if (b.fee != null) c.fee = clamp(+b.fee || 0, 0, .25); if (b.maxWagerDays != null) c.maxWagerDays = clamp(+b.maxWagerDays || 0, 0, 3); if (b.duelPr != null) c.duelPr = clamp(b.duelPr | 0, 0, 50); if (b.clashPr != null) c.clashPr = clamp(b.clashPr | 0, 0, 50);
      if (Array.isArray(b.ffaPr)) c.ffaPr = b.ffaPr.slice(0, 3).map(x => clamp(x | 0, 0, 100)); if (b.maxMatches != null) c.maxMatches = clamp(b.maxMatches | 0, 1, 20); if (b.spect != null) c.spect = clamp(b.spect | 0, 0, 200); S.config.sea = c; persist(); audit(me.name, 'Sea battles settings changed', null, JSON.stringify(c).slice(0, 300)); pushLobby(); return { ok: 1, msg: 'Saved.' }; }
    if (op === 'end') { const m = matches.get(String(b.id || '')); if (!m || m.state === 'over') return { error: 'That battle has already ended.' }; finish(m, null); audit(me.name, 'Ended a sea battle', null, m.id); return { ok: 1, msg: 'Battle ended (decided by the health left).' }; }
    return { error: 'Unknown action.' }; }
  /* ===================================================================================================================
     THE OPEN SEA (Dec 15, owner). One huge shared ocean where players sail freely and may run into each other.
     The world itself (islands, ships, storms, creatures) comes from public/seaw-world.js, which every browser runs too,
     so the server only passes real players' positions to the players near enough to see them (4 times a second),
     sends a coarse list of sails on the horizon every 2 seconds, and referees the meetings: hails, salutes, races,
     sailing together, and attacks (which turn into a normal ladder duel). Nothing at stake but pride and ladder points.
     =================================================================================================================== */
  const SW = require('./public/seaw-world.js');
  S.seaw = S.seaw || {}; for (const k of ['pos', 'log']) S.seaw[k] = S.seaw[k] || {};
  const OW_CHAT = []; // the last messages to everyone at sea, shown to captains who set sail later
  const OWC = new Map(); let owK = 0; const owByK = new Map(); // uid -> connection; short id -> connection
  const OW_NEAR = 2600, OW_FAR = 9000, OW_MAXV = 34, PHRASES = ['Ahoy! 👋', 'Fair winds! ⛵', 'Race you! 🏁', 'Follow me!', 'Nice ship!', 'Stay back! ⚠️', 'Truce? 🏳️', 'Where are you headed?', 'Storm ahead! ⛈', 'Look over there! 👀', 'GG 🤝', 'Ha! 😂'];
  const owOn = () => !!(S.config.sea && S.config.sea.ow);
  const OW_FISH = SW.FISH; // Dec 16: the fish table lives in the shared sea world now (what bites depends on depth, region, shore and time of day)
  const owLog = u => S.seaw.log[u] || (S.seaw.log[u] = { d: [], b: 0, rw: 0, rl: 0, esc: 0, met: 0, mu: [], h: 0, nm: 0, bl: [] });
  /* ---------- Dec 16 (owner): fishing tournaments, messages in bottles, crab pots and diving ---------- */
  const TOUR_PRIZE = [.04, .025, .015], BTL = { max: 300, perDay: 3, minAge: 3600e3, life: 14 * 864e5, pick: 60 }, POT = { max: 3, minM: 20, cap: 6, depth: 140 }, DIVE = { cd: 20 * 60e3, air: { wreck: 70, city: 60, reef: 80 } };
  const REEF_FINDS = [['a giant pearl', '🦪', 2], ['a conch shell', '🐚', 1], ['a branch of red coral', '🪸', 1], ['an old anchor chain', '⛓️', 1], ['a barnacled bronze coin', '🪙', 1]];
  const tourBoard = T => Object.entries(T.e).map(([u, e]) => ({ u, name: e.name, v: T.kind === 'big' ? e.kg : e.sp.length, d: T.kind === 'big' ? e.n : '', t: e.t })).filter(x => x.v > 0).sort((a, b) => b.v - a.v || a.t - b.t);
  const tourOut = t => { const A = SW.tourAt(t), T = S.seaw.tour; return ['tour', A.on ? 1 : 0, A.kind, A.on ? A.end : A.next, T && T.slot === A.slot ? tourBoard(T).slice(0, 5).map(x => [x.name, x.v, x.d]) : []]; };
  function tourClose(t) { const T = S.seaw.tour; if (!T || T.paid) return; const A = SW.tourAt(t); if (A.on && A.slot === T.slot) return; T.paid = 1; const B = tourBoard(T).slice(0, 3), unit = T.kind === 'big' ? ' kg' : ' species'; B.forEach((x, i) => { try { seaEarn(x.u, TOUR_PRIZE[i], 'tour'); const L = owLog(x.u); if (!i) L.tw = (L.tw || 0) + 1; } catch (e) {} });
    if (B.length) { const txt = '🏆 Fishing tournament over! ' + B.map((x, i) => `${['🥇', '🥈', '🥉'][i]} ${x.name} (${x.v}${unit}${x.d ? ' ' + x.d : ''})`).join(' · '); for (const w of OWC.values()) { owNote(w, txt, 'good'); owSend(w, tourOut(t)); } } persist(); }
  function tourCatch(c, pick, kg, t) { const A = SW.tourAt(t); if (!A.on) return; let T = S.seaw.tour; if (!T || T.slot !== A.slot) { tourClose(t); T = S.seaw.tour = { slot: A.slot, kind: A.kind, e: {} }; } const e = T.e[c.uid] || (T.e[c.uid] = { name: c.name, kg: 0, n: '', sp: [], t });
    if (kg > e.kg) { e.kg = kg; e.n = pick.n; if (T.kind === 'big') e.t = t; } if (!e.sp.includes(pick.n)) { e.sp.push(pick.n); if (T.kind === 'species') e.t = t; } const m = tourOut(t); for (const w of OWC.values()) owSend(w, m); }
  const btlPos = (b, t) => { const a = SW.hash(b.s, 7) * 6.2832, d = Math.min(2500, (t - b.t) / 1000 * .12), H_ = SW.H - 300; return [SW.clamp(b.x + Math.cos(a) * d, -H_, H_), SW.clamp(b.z + Math.sin(a) * d, -H_, H_)]; };
  let tourSlotSaid = -1;
  setInterval(() => { try { if (!OWC.size) return; const t = now_(), A = SW.tourAt(t); tourClose(t); if (A.on && tourSlotSaid !== A.slot) { tourSlotSaid = A.slot; for (const w of OWC.values()) { owSend(w, tourOut(t)); owNote(w, `🏆 A fishing tournament has begun: ${A.kind === 'big' ? 'biggest fish' : 'most different species'} in 15 minutes wins. Drop anchor and fish!`, 'good'); } }
    const B = S.seaw.btl || []; if (!B.length) return; const sec = Math.floor(t / 1000); for (const c of OWC.values()) { let near = null; for (let i = B.length - 1; i >= 0; i--) { const b = B[i]; if (b.u === c.uid || t - b.t < BTL.minAge) continue; const p = btlPos(b, t), d = Math.hypot(p[0] - c.x, p[1] - c.z);
        if (d < BTL.pick) { B.splice(i, 1); const L = owLog(c.uid); L.bf = (L.bf || 0) + 1; owSend(c, ['btf', b.name, b.text, Math.max(0, Math.floor((t - b.t) / 864e5)), L.bf]); const au = OWC.get(b.u); if (au) owNote(au, `📜 ${c.name} found your message in a bottle!`, 'good'); persist(); } else if (d < 1800 && sec % 4 === 0) (near = near || []).push([Math.round(p[0]), Math.round(p[1])]); }
      if (sec % 4 === 0 && (near || c.btlHad)) { c.btlHad = !!near; owSend(c, ['bts', near || []]); } } } catch (e) { logErr('ow extras: ' + (e.stack || e)); } }, 1000).unref();
  /* ---------- Dec 16 (owner): COME ABOARD. Two captains lying close together and nearly stopped can sit down to checkers or Liar's Dice.
     The server holds the board and the dice and checks every move, so nobody can cheat from the browser. No wagers; wins go in the logbook. ---------- */
  const tables = new Map(), TB_GAMES = { checkers: 'checkers', dice: "Liar's Dice" }, sgn = v => v > 0 ? 1 : v < 0 ? -1 : 0, roll = n => Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6)).sort();
  const CK = { init() { const b = new Array(64).fill(0); for (let r = 0; r < 8; r++) for (let c_ = 0; c_ < 8; c_++) if ((r + c_) % 2) b[r * 8 + c_] = r < 3 ? -1 : r > 4 ? 1 : 0; return b; },
    // side 1 (seat 0) moves up the board, side -1 (seat 1) moves down. A capture must be taken; a piece that can capture again must go on.
    legal(b, side, must) { const mv = [], jp = []; for (let q = 0; q < 64; q++) { const v = b[q]; if (sgn(v) !== side || (must != null && q !== must)) continue; const r = q >> 3, c_ = q & 7, drs = Math.abs(v) === 2 ? [-1, 1] : [-side]; for (const dr of drs) for (const dc of [-1, 1]) { const r1 = r + dr, c1 = c_ + dc; if (r1 < 0 || r1 > 7 || c1 < 0 || c1 > 7) continue; const t1 = b[r1 * 8 + c1];
          if (!t1) mv.push([q, r1 * 8 + c1]); else if (sgn(t1) === -side) { const r2 = r1 + dr, c2 = c1 + dc; if (r2 >= 0 && r2 <= 7 && c2 >= 0 && c2 <= 7 && !b[r2 * 8 + c2]) jp.push([q, r2 * 8 + c2, r1 * 8 + c1]); } } } return jp.length ? jp : must != null ? [] : mv; },
    move(T, seat, a) { const side = seat ? -1 : 1, K = T.ck, from = a[1] | 0, to = a[2] | 0, m = CK.legal(K.b, side, K.must).find(x => x[0] === from && x[1] === to); if (!m) return 'That move is not allowed.' + (CK.legal(K.b, side, K.must).some(x => x.length === 3) ? ' You must take the capture.' : ''); let v = K.b[from]; K.b[from] = 0; let crowned = false; if (Math.abs(v) === 1 && (to >> 3) === (side === 1 ? 0 : 7)) { v *= 2; crowned = true; } K.b[to] = v; K.last = [from, to];
      if (m.length === 3) { K.b[m[2]] = 0; if (!crowned && CK.legal(K.b, side, to).length) { K.must = to; return null; } } K.must = null; T.turn = 1 - seat; if (!CK.legal(K.b, -side, null).length) { T.over = 1; T.win = seat; } return null; } };
  const DC = { init(T) { T.dc = { d: [roll(5), roll(5)], bid: null, last: null }; }, total: T => T.dc.d[0].length + T.dc.d[1].length,
    move(T, seat, a) { const D = T.dc; if (a[1] === 'bid') { const q = a[2] | 0, f = a[3] | 0; if (!(q >= 1 && q <= DC.total(T) && f >= 1 && f <= 6)) return 'That is not a bid.'; if (D.bid && !(q > D.bid.q || (q === D.bid.q && f > D.bid.f))) return 'Your bid must be higher: more dice, or the same number of a higher face.'; D.bid = { q, f, by: seat }; D.last = null; T.turn = 1 - seat; return null; }
      if (a[1] === 'liar') { if (!D.bid) return 'There is no bid to challenge yet.'; const n = [...D.d[0], ...D.d[1]].filter(x => x === D.bid.f).length, honest = n >= D.bid.q, loser = honest ? seat : D.bid.by; D.last = { d: [D.d[0].slice(), D.d[1].slice()], bid: D.bid, n, loser }; const left = [D.d[0].length, D.d[1].length]; left[loser]--; D.bid = null; if (left[loser] <= 0) { D.d[loser] = []; T.over = 1; T.win = 1 - loser; return null; } D.d = [roll(left[0]), roll(left[1])]; T.turn = loser; return null; } return 'Unknown move.'; } };
  const tbView = (T, seat) => ['tb', { id: T.id, g: T.g, me: seat, names: T.names, ks: T.ks, turn: T.turn, over: T.over || 0, win: T.win, why: T.why || '', ck: T.ck ? { b: T.ck.b, must: T.ck.must, last: T.ck.last || null } : undefined, dc: T.dc ? { mine: T.dc.d[seat], n: [T.dc.d[0].length, T.dc.d[1].length], bid: T.dc.bid, last: T.dc.last } : undefined }];
  const tbSend = T => T.p.forEach((u, i) => { const m = OWC.get(u); if (m && m.tbl === T.id) owSend(m, tbView(T, i)); });
  function tbEnd(T, why) { if (T.over && !T.done) { T.done = 1; const w = T.p[T.win], l = T.p[1 - T.win]; try { const L = owLog(w); L.gw = (L.gw || 0) + 1; const L2 = owLog(l); L2.gl = (L2.gl || 0) + 1; persist(); } catch (e) {} } T.why = why || T.why || ''; tbSend(T); if (T.over) { tables.delete(T.id); for (const u of T.p) { const m = OWC.get(u); if (m && m.tbl === T.id) m.tbl = null; } } }
  function tbLeave(c) { const T = tables.get(c.tbl); c.tbl = null; if (!T) return; const seat = T.p.indexOf(c.uid); if (!T.over) { T.over = 1; T.win = 1 - seat; } tbEnd(T, `${c.name} left the table.`); }
  function owLand(c, L, pick, kg) { L.fish = (L.fish || 0) + 1; const best = !L.fb || kg > L.fb[1]; if (best) L.fb = [pick.n, kg, pick.e]; L.sp = L.sp || []; const isNew = !L.sp.includes(pick.n); if (isNew) L.sp.push(pick.n); L.hold = L.hold || []; const full = L.hold.length >= HOLD_MAX; if (!full) L.hold.push([pick.n, pick.e, kg, pick.val || 1]); persist();
    owSend(c, ['fish', pick.n, kg, pick.e, best ? 1 : 0, L.fish, full ? -1 : L.hold.length, L.sp.length, OW_FISH.filter(f => f.kg).length, isNew ? 1 : 0]); try { tourCatch(c, pick, kg, now_()); } catch (e) {} }
  const owRank = u => { const r = S.sea.r[u]; return r ? rankOf(r.elo) : 'Deckhand'; };
  const owBloc = u => { const d = S.docs['nations/' + u]; const b = d && d.bloc && S.blocs && S.blocs[d.bloc]; return b ? String(b.name || '').slice(0, 30) : ''; };
  const owWho = c => ['who', c.k, c.uid, c.name, c.col, c.cls, c.cos, owRank(c.uid), owBloc(c.uid), c.flot || ''];
  const owSend = (c, a) => wsSend(c, JSON.stringify(a));
  /* Dec 15 (owner): HARBOURS, MISSIONS AND FLEETS. Dock at a harbour to sell your catch and salvage, chat in the tavern, repair at the shipyard and take
     missions. Money from the sea is a small share of a day's tax income, capped each day, so it is a nice extra and never a way to get rich. */
  const SEA_CAP = .15, HOLD_MAX = 30, SALV_MAX = 30, PORT_CHAT = [], MPAY = { escort: 4, chase: 3, rescue: 2.5 };
  const SALV = [['a bag of old silver coins', '🪙', 2], ['a brass spyglass', '🔭', 1], ['a pearl necklace', '📿', 2], ['a jewelled dagger', '🗡️', 2], ["a drowned captain's journal", '📔', 1], ['a torn treasure map', '🗺️', 1], ['a golden pocket watch', '⌚', 2], ['a carved whale-bone compass', '🧭', 1], ['a crate of fine tea', '📦', 1], ['a ruby the size of a walnut', '💎', 3]];
  const PIR_SALV = [['a pirate cutlass', '⚔️', 1], ['a keg of gunpowder', '🛢️', 1], ['a chest of stolen doubloons', '💰', 2], ["the pirate captain's hat", '🎩', 1]];
  const seaBase = u => Math.max(1e8, day(u)), dayKey = () => new Date().toISOString().slice(0, 10);
  const fishVal = f => (.0015 + Math.sqrt(f[2] || 0) * .0006) * (f[3] || 1); // share of a day's income
  const portMul = (i, t) => { const h = Math.floor(t / 3600e3), r = SW.rng(5100 + i * 37 + h * 101); return { fish: Math.round((.8 + r() * .5) * 100) / 100, salv: Math.round((.8 + r() * .5) * 100) / 100, want: (K => K[Math.floor(r() * K.length)].n)(OW_FISH.filter(f => f.kg)) }; };
  const owPortAt = (c, extra) => SW.ports.find(p => Math.hypot(p.x - c.x, p.z - c.z) < p.r + (extra || 450)) || null;
  function seaEarn(u, pct, why) { const L = owLog(u), k = dayKey(); if (!L.earn || L.earn.d !== k) L.earn = { d: k, v: 0 }; const base = seaBase(u), cap = base * SEA_CAP, want = Math.round(base * pct / 1e4) * 1e4, got = Math.max(0, Math.min(want, cap - L.earn.v));
    if (got > 0) { pay(u, got); L.earn.v += got; L.cash = (L.cash || 0) + got; persist(); } return { got, want, cap, used: L.earn.v }; }
  const earnInfo = u => { const L = owLog(u), base = seaBase(u), used = L.earn && L.earn.d === dayKey() ? L.earn.v : 0; return { used, cap: base * SEA_CAP, base }; };
  function portInfo(c, p) { const L = owLog(c.uid), t = now_(), pm = portMul(p.i, t), offers = SW.missions(p.i, t);
    return { i: p.i, name: p.name, hold: L.hold || [], salv: L.salv || [], pm, earn: earnInfo(c.uid), chat: PORT_CHAT[p.i] || [], offers, mis: c.mis ? misOut(c.mis) : null, done: L.mdone || 0, next: (Math.floor(t / SW.MIS_SLOT) + 1) * SW.MIS_SLOT, val: { fish: (L.hold || []).reduce((a, f) => a + fishVal(f) * pm.fish * (f[0] === pm.want ? 1.6 : 1), 0), salv: (L.salv || []).reduce((a, x) => a + x[2] * .006 * pm.salv, 0) } }; }
  const misOut = m => ({ id: m.id, k: m.k, name: m.name, t0: m.t0, v: m.v, li: m.li, fwd: m.fwd, to: m.to, sx: m.sx, sz: m.sz, a: m.a, len: m.len, x: m.x, z: m.z, pi: m.pi, got: m.got || 0, end: m.end, away: m.away || 0 });
  function misEnd(c, ok, why) { const m = c.mis; if (!m) return; c.mis = null; const L = owLog(c.uid);
    if (!ok) { owSend(c, ['mis', null, why || 'failed']); return; }
    L.mdone = (L.mdone || 0) + 1; const r = seaEarn(c.uid, MPAY[m.k] / 100, 'mission'); const mates = [];
    if (c.flot) for (const u of flots.get(c.flot) || []) { if (u === c.uid) continue; const o = OWC.get(u); if (o && owDist(o, c) < 2000) { const rr = seaEarn(u, MPAY[m.k] * .4 / 100, 'fleet share'); mates.push(o.name); owSend(o, ['note', `🤝 Fleet share: ${c.name} finished a mission near you. ${rr.got ? WP.moneyS(rr.got) + ' paid into your treasury.' : 'You have reached today’s sea earnings limit.'}`, 'good']); } }
    owSend(c, ['mis', null, 'done', m.k, r.got, r.got < r.want ? 1 : 0, L.mdone, mates]); persist(); }
  const owDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const flots = new Map(), races = new Map(), chases = new Map(), invites = new Map(); let owSeq = 0;
  const truce = new Map(); // "a|b" -> until
  const pairK = (a, b) => a < b ? a + '|' + b : b + '|' + a;
  function owUpgrade(req, sock, head, u, me) {
    const key = req.headers['sec-websocket-key']; if (!owOn() && !me.admin) { try { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); } catch (e) {} return true; }
    const no = (() => { const d = S.docs['nations/' + me.id]; if (!d || d.ai) return 1; const j = H.hcJail(me.id); return j ? 1 : 0; })(); if (no || inMatch(me.id)) { try { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); } catch (e) {} return true; }
    if (OWC.size >= 300 && !OWC.has(me.id)) { try { sock.end('HTTP/1.1 429 Too Many Requests\r\n\r\n'); } catch (e) {} return true; }
    const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n'); sock.setNoDelay(true); sock.setTimeout(0);
    const old = OWC.get(me.id); if (old) { owSend(old, ['bye', 'You opened the open sea somewhere else.']); wsClose(old); }
    const d = S.docs['nations/' + me.id], from = u.searchParams.get('from'), saved = S.seaw.pos[me.id]; let x, z, yaw;
    if (from && /^\d$/.test(from) && SW.ports[+from]) { const p = SW.portSpawn(+from, Math.floor(Math.random() * 1e6)); x = p.x; z = p.z; yaw = p.yaw; }
    else if (saved && !SW.landAt(saved[0], saved[1], 8)) { x = saved[0]; z = saved[1]; yaw = saved[2]; }
    else { const p = SW.portSpawn(0, Math.floor(Math.random() * 1e6)); x = p.x; z = p.z; yaw = p.yaw; }
    const c = { ow: true, sock, open: true, buf: Buffer.alloc(0), uid: me.id, k: ++owK, name: nm(me.id), col: (d && d.color) || '#8b98a5', cls: S.sea.cls[me.id] || 'frigate', cos: cosOf(me.id),
      x, z, yaw, v: 0, st: 0, t: now_(), seen: now_(), msgs: 0, win: now_(), out: 0, known: new Set(), met: new Set(), act: 0, salAt: 0, hailAt: {}, lastMv: now_(), flot: null, savedAt: now_(), disc: new Set([...owLog(me.id).d, ...(owLog(me.id).tl || [])]), joined: now_() };
    OWC.set(me.id, c); owByK.set(c.k, c);
    sock.on('data', dd => { c.buf = c.buf.length ? Buffer.concat([c.buf, dd]) : dd; if (c.buf.length > 16384) return wsClose(c); parse(c); }); sock.on('close', () => { c.open = false; onClose(c); }); sock.on('error', () => wsClose(c));
    const L = owLog(me.id); for (const [fid, f] of flots) if (f.has(me.id)) c.flot = fid;
    owSend(c, ['init', { sailors: OWC.size, you: c.k, uid: me.id, now: now_(), x, z, yaw, cls: c.cls, cos: c.cos, name: c.name, phrases: PHRASES, battles: !!CFG().on, log: { d: L.d, b: L.b, bl: L.bl || [], rw: L.rw, rl: L.rl, esc: L.esc, met: L.met, nm: Math.round(L.nm * 10) / 10, fish: L.fish || 0, fb: L.fb || null, tr: L.tr || 0, tl: L.tl || [], pk: L.pk || 0 }, flot: c.flot ? [...flots.get(c.flot)].map(x => (OWC.get(x) || {}).k).filter(Boolean) : [] }]); owSend(c, tourOut(now_())); owSend(c, ['pots', owLog(c.uid).pots || []]);
    if (OW_CHAT.length) owSend(c, ['chh', OW_CHAT.slice(-25)]);
    if (head && head.length) { c.buf = head; parse(c); } return true; }
  function owSave(c) { S.seaw.pos[c.uid] = [Math.round(c.x), Math.round(c.z), Math.round(c.yaw * 100) / 100, now_()]; c.savedAt = now_(); }
  function owClose(c) { if (OWC.get(c.uid) !== c) return; try { if (c.tbl) tbLeave(c); } catch (e) {} OWC.delete(c.uid); owByK.delete(c.k); owSave(c); persist();
    for (const o of OWC.values()) if (o.known.has(c.k)) { o.known.delete(c.k); owSend(o, ['gone', c.k]); }
    for (const [id, ch] of chases) if (ch.a === c.uid || ch.b === c.uid) { chases.delete(id); const o = OWC.get(ch.a === c.uid ? ch.b : ch.a); if (o) owSend(o, ['ev', 'chasex', id, 'left']); }
    for (const [id, r] of races) if (r.a === c.uid || r.b === c.uid) { races.delete(id); const o = OWC.get(r.a === c.uid ? r.b : r.a); if (o) owSend(o, ['ev', 'racex', id, -1, 'left']); } }
  const owTarget = (c, k, maxD) => { const o = owByK.get(k | 0); if (!o || o === c || !o.open) return null; if (maxD && owDist(c, o) > maxD) return null; return o; };
  const owNote = (c, text, kind) => owSend(c, ['note', text, kind || '']);
  function owFlotSync(fid) { const f = flots.get(fid); if (!f) return; const ks = [...f].map(u => OWC.get(u)).filter(Boolean); for (const m of ks) { m.flot = fid; owSend(m, ['flot', ks.map(x => x.k)]); }
    for (const o of OWC.values()) for (const m of ks) if (o.known.has(m.k)) owSend(o, owWho(m)); }
  function owLeaveFlot(c) { if (!c.flot) return; const f = flots.get(c.flot); const fid = c.flot; c.flot = null; if (f) { f.delete(c.uid); if (f.size < 2) { for (const u of f) { const m = OWC.get(u); if (m) { m.flot = null; owSend(m, ['flot', []]); owNote(m, 'Your flotilla has broken up.'); } } flots.delete(fid); } else owFlotSync(fid); } owSend(c, ['flot', []]); for (const o of OWC.values()) if (o.known.has(c.k)) owSend(o, owWho(c)); }
  function owBusy(u) { return !!inMatch(u) || [...chases.values()].some(x => x.a === u || x.b === u); }
  function owStartDuel(ch) { chases.delete(ch.id); const A = OWC.get(ch.a), B = OWC.get(ch.b); if (!A || !B) return;
    if (!CFG().on) { for (const c of [A, B]) owNote(c, 'Sea battles are closed right now, so the fight is off.'); return; }
    if (liveCount() >= CFG().maxMatches) { for (const c of [A, B]) owNote(c, 'Every battle arena is busy. The fight is off for now.'); return; }
    if (inMatch(A.uid) || inMatch(B.uid)) return;
    for (const c of [A, B]) { owSave(c); owSend(c, ['ev', 'battle', ch.id, c === A ? B.k : A.k]); }
    setTimeout(() => { try { createMatch('duel', [{ u: A.uid, cls: S.sea.cls[A.uid] || 'frigate' }, { u: B.uid, cls: S.sea.cls[B.uid] || 'frigate' }], { name: 'Open sea' }); } catch (e) { logErr('ow duel: ' + (e.stack || e)); } }, 2500);
    audit('system', 'Open sea attack became a duel', null, `${A.name} attacked ${B.name}`); }
  function owMsg(c, a) { const t = now_(), op = a[0];
    if (op === 'p') { const x = +a[1], z = +a[2], yaw = +a[3], v = +a[4]; if (![x, z, yaw, v].every(Number.isFinite)) return; const d = Math.hypot(x - c.x, z - c.z);
      /* speed check against where the ship was about a second ago, so two updates that arrive close together are not mistaken for a jump */
      if (c.at == null || t - c.at > 1000) { c.ax = c.x; c.az = c.z; c.at = c.t; } const dA = Math.hypot(x - c.ax, z - c.az), dtA = Math.max(.25, (t - c.at) / 1000);
      if (dA > OW_MAXV * dtA * 1.5 + 20) { owSend(c, ['fix', Math.round(c.x * 10) / 10, Math.round(c.z * 10) / 10]); c.ax = c.x; c.az = c.z; c.at = t; c.t = t; return; }
      const nx = clamp(x, -SW.H, SW.H), nz = clamp(z, -SW.H, SW.H); if (d > .5) { owLog(c.uid).nm += d / 1852; c.lastMv = t; }
      c.x = nx; c.z = nz; c.yaw = yaw; c.v = clamp(v, -12, OW_MAXV); c.st = (a[5] | 0) & 7; c.t = t; return; }
    if (op === 'ping') { owSend(c, ['pong', a[1] | 0, t]); return; }
    /* these two have their own limits and come often, so they are handled before the one-action-every-0.7-seconds rule and do not use it up */
    /* Dec 16 (owner): camera drones are seen by other sailors. While you fly, your browser reports the drone about 5 times a second; the server checks it
       (within 5.2 km of your anchored ship, no higher than 1,600 m, no faster than a drone can fly) and passes it to every captain within 2.5 km of the drone.
       Nothing is stored: a drone that stops reporting fades from other screens after two seconds. */
    if (op === 'dr') { const x = +a[1], y = +a[2], z = +a[3], yaw = +a[4]; if (![x, y, z, yaw].every(Number.isFinite) || t - (c.drAt || 0) < 150) return; if (Math.abs(c.v) > 3 || y < 0 || y > 1600 || Math.hypot(x - c.x, z - c.z) > 5200) return;
      if (c.dr && t - c.drAt < 3000 && Math.hypot(x - c.dr[0], z - c.dr[1]) > 320 * Math.max(.2, (t - c.drAt) / 1000) + 60) return; c.dr = [x, z]; c.drAt = t; const m = ['dr', c.k, Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(z * 10) / 10, Math.round(yaw * 100) / 100];
      for (const w of OWC.values()) if (w !== c && Math.hypot(w.x - x, w.z - z) < 2500) owSend(w, m); return; }
    if (op === 'dc') { const dv = c.dive; if (!dv || t - dv.t > 160e3 || t - dv.last < 1200 || dv.got >= dv.n) return; dv.got++; dv.last = t; const L = owLog(c.uid), pool = dv.kind === 'reef' ? REEF_FINDS : SALV, it = pool[Math.floor(Math.random() * pool.length)]; L.salv = L.salv || []; const full = L.salv.length >= SALV_MAX; if (!full) L.salv.push(it); persist(); owSend(c, ['divi', dv.got, it[0], it[1], full ? 1 : 0, L.salv.length]); return; }
    if (op === 'gm') { const T = tables.get(c.tbl); if (!T || T.over || t - (c.gmAt || 0) < 250) return; c.gmAt = t; const seat = T.p.indexOf(c.uid); if (seat !== T.turn) return owNote(c, 'It is not your turn.'); const err = (T.g === 'checkers' ? CK : DC).move(T, seat, a); if (err) return owNote(c, err); tbEnd(T); return; }
    if (t - c.act < 700 && op !== 'd') return; c.act = t;
    if (op === 'h') { const o = owTarget(c, a[1], 1500), i = a[2] | 0; if (!PHRASES[i]) return; const key = o ? o.k : 0; if (t - (c.hailAt[key] || 0) < 3500) return; c.hailAt[key] = t; owLog(c.uid).h++;
      for (const w of OWC.values()) if (w === c || owDist(w, c) < 1500) owSend(w, ['ev', 'hail', c.k, i, o ? o.k : 0]); return; }
    if (op === 's') { if (t - c.salAt < 15e3) return owNote(c, 'Your gunners are reloading the fireworks.'); c.salAt = t; for (const w of OWC.values()) if (w === c || owDist(w, c) < OW_NEAR) owSend(w, ['ev', 'salute', c.k]); return; }
    if (op === 'f' || op === 'r') { const o = owTarget(c, a[1], op === 'f' ? 1500 : 1200); if (!o) return owNote(c, 'They are too far away.'); if (o.st & 1) return owNote(c, `${o.name}'s captain is below deck at the laptop.`);
      if (op === 'f') { if (c.flot && o.flot === c.flot) return owNote(c, 'You already sail together.'); const f = c.flot && flots.get(c.flot); if (f && f.size >= 6) return owNote(c, 'A flotilla holds up to 6 ships.'); }
      if (op === 'r' && ([...races.values()].some(r => [r.a, r.b].includes(c.uid) || [r.a, r.b].includes(o.uid)))) return owNote(c, 'One of you is already racing.');
      const id = (++owSeq).toString(36); invites.set(id, { id, kind: op, from: c.uid, to: o.uid, exp: t + 30e3 }); owSend(o, ['ev', op === 'f' ? 'finv' : 'rinv', c.k, id]); owNote(c, op === 'f' ? `You asked ${o.name} to sail together.` : `You challenged ${o.name} to a race.`); return; }
    if (op === 'fa' || op === 'ra') { const iv = invites.get(String(a[1] || '')); if (!iv || iv.to !== c.uid || iv.kind !== op[0]) return; invites.delete(iv.id); const o = OWC.get(iv.from); if (!o) return owNote(c, 'They have sailed away.');
      if (!a[2]) { owNote(o, `${c.name} said no thanks.`); return; }
      if (op === 'fa') { if (c.flot && c.flot !== o.flot) owLeaveFlot(c); let fid = o.flot; if (!fid) { fid = (++owSeq).toString(36); flots.set(fid, new Set([o.uid])); o.flot = fid; } const f = flots.get(fid); if (f.size >= 6) return owNote(c, 'That flotilla is full.'); f.add(c.uid); owFlotSync(fid); for (const m of f) { const mc = OWC.get(m); if (mc) owNote(mc, `🤝 ${c.name} joined the flotilla. You can see each other anywhere on the sea.`, 'good'); } return; }
      // race: a buoy about 1.5 km ahead of the challenger, somewhere with open water
      let bx = 0, bz = 0, okB = false; for (let k = 0; k < 24 && !okB; k++) { const ang = o.yaw + (k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * .26 : 0), dd = 1500; bx = o.x - Math.sin(ang) * dd; bz = o.z - Math.cos(ang) * dd; okB = !SW.landAt(bx, bz, 60) && Math.abs(bx) < SW.H - 200 && Math.abs(bz) < SW.H - 200; }
      if (!okB) return owNote(c, 'No clear water for a race course here. Try again further out.');
      const id = (++owSeq).toString(36), r = { id, a: o.uid, b: c.uid, x: Math.round(bx), z: Math.round(bz), t0: t + 5000, exp: t + 6 * 60e3 }; races.set(id, r);
      for (const [m, oth] of [[o, c], [c, o]]) owSend(m, ['race', { id, x: r.x, z: r.z, t0: r.t0, other: oth.k }]); return; }
    if (op === 'fl') { owLeaveFlot(c); return; }
    if (op === 'a') { const o = owTarget(c, a[1], 750); if (!o) return owNote(c, 'Get within 750 m to attack.'); if (!CFG().on) return owNote(c, 'Sea battles are closed right now.');
      if (c.st & 1) return owNote(c, 'Come back to the helm first.'); if (o.st & 1) return owNote(c, `${o.name}'s captain is below deck at the laptop. Ships at anchor cannot be attacked.`);
      if (t - c.joined < 20e3) return owNote(c, 'Your crew is still settling in. Try again in a few seconds.');
      if (owBusy(c.uid) || owBusy(o.uid)) return owNote(c, 'One of you is already in a fight.'); const tk = pairK(c.uid, o.uid); if ((truce.get(tk) || 0) > t) return owNote(c, `You agreed a truce with ${o.name}. It lasts ${Math.ceil((truce.get(tk) - t) / 60e3)} more minute(s).`);
      if (c.flot && c.flot === o.flot) return owNote(c, 'You cannot attack your own flotilla. Leave it first.');
      const id = (++owSeq).toString(36); chases.set(id, { id, a: c.uid, b: o.uid, st: 'ask', ends: t + 20e3 }); owSend(o, ['ev', 'atk', c.k, id, 20]); owSend(c, ['ev', 'atking', o.k, id, 20]); return; }
    if (op === 'ar') { const ch = chases.get(String(a[1] || '')); if (!ch || ch.b !== c.uid || ch.st !== 'ask') return; const A = OWC.get(ch.a); const ans = String(a[2] || '');
      if (ans === 'fight') { owStartDuel(ch); return; }
      if (ans === 'parley') { ch.st = 'parley'; ch.ends = t + 15e3; if (A) owSend(A, ['ev', 'parley', c.k, ch.id]); owNote(c, 'You raised the white flag and asked for a truce. Waiting for their answer…'); return; }
      ch.st = 'chase'; ch.ends = t + 45e3; for (const m of [A, c]) if (m) owSend(m, ['ev', 'chase', ch.id, m === c ? A.k : c.k, 45, m === c ? 'flee' : 'hunt']); return; }
    if (op === 'ap') { const ch = chases.get(String(a[1] || '')); if (!ch || ch.a !== c.uid || ch.st !== 'parley') return; const B = OWC.get(ch.b);
      if (a[2]) { chases.delete(ch.id); truce.set(pairK(ch.a, ch.b), t + 10 * 60e3); for (const m of [c, B]) if (m) owSend(m, ['ev', 'truce', ch.id, m === c ? (B || {}).k : c.k]); return; }
      ch.st = 'chase'; ch.ends = t + 45e3; for (const m of [c, B]) if (m) owSend(m, ['ev', 'chase', ch.id, m === c ? (B || {}).k : c.k, 45, m === c ? 'hunt' : 'flee', 'refused']); return; }
    if (op === 'ax') { const ch = chases.get(String(a[1] || '')); if (!ch || ch.a !== c.uid) return; chases.delete(ch.id); const B = OWC.get(ch.b); if (B) owSend(B, ['ev', 'chasex', ch.id, 'off']); owSend(c, ['ev', 'chasex', ch.id, 'off']); return; }
    /* Dec 15: fishing, the ship's horn and pirates. The server checks where you are, so nothing can be faked from the browser */
    if (op === 'fi') { const L = owLog(c.uid), nw = a.length > 1; /* Dec 16: ['fi', depth] is the new deck fishing: the server picks the fish for that depth and place and says what is on the hook; the catch counts when the fight is won (['fw', 1]). A bare ['fi'] still works the old way. */
      if (Math.abs(c.v) > 1.6) return owNote(c, 'Slow down or drop anchor to fish.'); if (t - (c.fishAt || 0) < (nw ? 22e3 : 40e3)) return owNote(c, 'The line is still out. Give it a moment.'); if (SW.landAt(c.x, c.z, 15)) return; c.fishAt = t; c.hook = null;
      const info = SW.fishInfo(c.x, c.z, t, nw ? a[1] : 1), pool = info.pool.length ? info.pool : [[OW_FISH[1], 1]]; let w = pool.reduce((s_, p) => s_ + p[1], 0) * Math.random(), pick = pool[0][0]; for (const p of pool) { w -= p[1]; if (w <= 0) { pick = p[0]; break; } }
      if (!pick.kg) { L.fx = (L.fx || 0) + 1; owSend(c, ['fish', pick.n, 0, pick.e, 0]); return; }
      const kg = Math.round((pick.kg[0] + Math.random() ** 2 * (pick.kg[1] - pick.kg[0])) * 10) / 10;
      if (nw) { c.hook = { pick, kg, t }; owSend(c, ['bite', pick.n, pick.e, kg, Math.max(1, Math.min(5, Math.round(1 + Math.log10(Math.max(1, kg)) * 1.7)))]); return; }
      owLand(c, L, pick, kg); return; }
    if (op === 'fw') { const h = c.hook; c.hook = null; if (!h || !a[1] || t - h.t < 2500 || t - h.t > 150e3) return; owLand(c, owLog(c.uid), h.pick, h.kg); return; }
    /* Dec 15 (owner): CHAT AT SEA. 'n' = ships within hailing range (2.6 km), 'a' = everyone on the open sea. Filtered like the main chat; muted players cannot post */
    if (op === 'c') { const ch = a[2] === 'a' ? 'a' : a[2] === 'f' ? 'f' : a[2] === 'p' ? 'p' : 'n'; const tp = ch === 'p' ? owPortAt(c, 1500) : null; if (ch === 'p' && !tp) return owNote(c, 'Sail into a harbour to talk in its tavern.'); if (ch === 'f' && !c.flot) return owNote(c, 'You are not sailing in a fleet.'); if (isMuted && isMuted(c.uid)) return owNote(c, 'You are muted by the administrators and cannot post right now.'); if (t - (c.chatAt || 0) < 2500) return owNote(c, 'Slow down a little.'); let x = String(a[1] || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140); if (MOD && MOD.cleanChat) x = MOD.cleanChat(x); if (!x) return; c.chatAt = t;
      const m = ['ch', c.k, c.name, x, ch === 'p' ? 'p' + tp.i : ch, t, c.uid]; if (ch === 'p') { for (const w of OWC.values()) if (Math.hypot(w.x - tp.x, w.z - tp.z) < tp.r + 1500) owSend(w, m); const pc = PORT_CHAT[tp.i] || (PORT_CHAT[tp.i] = []); pc.push(m); if (pc.length > 20) pc.shift(); }
      else if (ch === 'f') { for (const u of flots.get(c.flot) || []) { const w = OWC.get(u); if (w) owSend(w, m); } }
      else if (ch === 'a') { for (const w of OWC.values()) owSend(w, m); OW_CHAT.push(m); if (OW_CHAT.length > 40) OW_CHAT.shift(); } else for (const w of OWC.values()) if (w === c || owDist(w, c) < OW_NEAR) owSend(w, m);
      S.seaw.chat = [...(S.seaw.chat || []).slice(-199), { t, u: c.uid, name: c.name, x, ch }]; return; }
    if (op === 'dock') { const p = owPortAt(c); if (!p) return owNote(c, 'Sail closer to a harbour to dock.'); if (Math.abs(c.v) > 3) return owNote(c, 'Slow down to come alongside the quay.'); c.dockP = p.i; owSend(c, ['port', portInfo(c, p)]); return; }
    if (op === 'sell') { const p = owPortAt(c); if (!p) return owNote(c, 'You need to be in a harbour to sell.'); const L = owLog(c.uid), pm = portMul(p.i, t), H_ = L.hold || [], Sv = L.salv || []; if (!H_.length && !Sv.length) return owNote(c, 'Your hold is empty.');
      const pct = H_.reduce((s_, f) => s_ + fishVal(f) * pm.fish * (f[0] === pm.want ? 1.6 : 1), 0) + Sv.reduce((s_, x) => s_ + x[2] * .006 * pm.salv, 0), r = seaEarn(c.uid, pct, 'market'); const nf = H_.length, ns = Sv.length;
      if (r.got <= 0 && r.want > 0) return owSend(c, ['sold', 0, nf, ns, earnInfo(c.uid), 'cap']); L.hold = []; L.salv = []; L.sold = (L.sold || 0) + nf + ns; persist(); owSend(c, ['sold', r.got, nf, ns, earnInfo(c.uid), r.got < r.want ? 'part' : '']); return; }
    if (op === 'rep') { const p = owPortAt(c); if (!p) return owNote(c, 'The shipyard is in the harbour.'); const hp = clamp(+a[1] || 0, 0, 100); if (hp >= 100) return owSend(c, ['rep', 0]); const d = S.docs['nations/' + c.uid]; const fee = Math.min(Math.max(0, Math.floor((d && d.cash) || 0)), Math.round(seaBase(c.uid) * .004 * (100 - hp) / 100 / 1e4) * 1e4); if (d && fee > 0) d.cash -= fee; persist(); owSend(c, ['rep', fee]); return; }
    if (op === 'mis') { const p = owPortAt(c); if (!p) return owNote(c, 'Missions are posted in the harbours.'); if (c.mis) return owNote(c, 'Finish or abandon your current mission first.'); const m = SW.missions(p.i, t).find(x => x.id === String(a[1] || '')); if (!m) return owNote(c, 'That job has been taken off the board. Check the new ones.');
      const L = owLog(c.uid); L.mtaken = L.mtaken || {}; if (L.mtaken[m.id]) return owNote(c, 'You have already done that job. New ones are posted every 15 minutes.'); L.mtaken[m.id] = t; for (const k of Object.keys(L.mtaken)) if (t - L.mtaken[k] > 3 * 3600e3) delete L.mtaken[k];
      const spd = ({ sloop: 19, frigate: 15, galleon: 11 })[c.cls] || 15; const M = Object.assign({}, m, { t0: t + 3000, away: 0 }); if (m.k === 'escort') { M.v = Math.min(11, spd * .7); M.end = M.t0 + m.len / M.v * 1000 + 5000; } else if (m.k === 'chase') { M.v = spd * .6; M.end = M.t0 + 7 * 60e3; } else { M.end = t + 12 * 60e3; }
      c.mis = M; owSend(c, ['mis', misOut(M)]); return; }
    if (op === 'misq') { if (c.mis) misEnd(c, false, 'abandoned'); return; }
    if (op === 'hn') { if (t - (c.hornAt || 0) < 12e3) return; c.hornAt = t; for (const w of OWC.values()) if (w !== c && owDist(w, c) < OW_FAR) owSend(w, ['ev', 'horn', c.k, Math.round(owDist(w, c))]); return; }
    if (op === 'bt') { if (isMuted && isMuted(c.uid)) return owNote(c, 'You are muted by the administrators and cannot send messages right now.'); let x = String(a[1] || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140); if (MOD && MOD.cleanChat) x = MOD.cleanChat(x); if (!x) return; if (SW.landAt(c.x, c.z, 20)) return owNote(c, 'Throw your bottle from open water.');
      const L = owLog(c.uid), k = dayKey(); if (!L.btd || L.btd.d !== k) L.btd = { d: k, n: 0 }; if (L.btd.n >= BTL.perDay) return owNote(c, `You can send ${BTL.perDay} bottles a day.`); L.btd.n++; const B = S.seaw.btl = (S.seaw.btl || []).filter(b => t - b.t < BTL.life); B.push({ s: Math.floor(Math.random() * 1e9), u: c.uid, name: c.name, x: Math.round(c.x), z: Math.round(c.z), t, text: x }); while (B.length > BTL.max) B.shift(); persist(); owSend(c, ['bto', BTL.perDay - L.btd.n]); return; }
    if (op === 'cpd') { const L = owLog(c.uid); L.pots = L.pots || []; if (Math.abs(c.v) > 2.5) return owNote(c, 'Slow down or drop anchor to set a crab pot.'); if (L.pots.length >= POT.max) return owNote(c, `You have ${POT.max} crab pots out already. Haul one in first.`); if (SW.landAt(c.x, c.z, 15)) return; if (SW.depthAt(c.x, c.z) > POT.depth) return owNote(c, `Crabs and lobsters live in water up to ${POT.depth} m deep. Set your pot closer to an island.`);
      if (L.pots.some(p => Math.hypot(p[0] - c.x, p[1] - c.z) < 80)) return owNote(c, 'You already have a pot right here.'); L.pots.push([Math.round(c.x), Math.round(c.z), t]); persist(); owSend(c, ['pots', L.pots, 1]); return; }
    if (op === 'cph') { const L = owLog(c.uid), P = L.pots || [], i = P.findIndex(p => Math.hypot(p[0] - c.x, p[1] - c.z) < 70); if (i < 0) return owNote(c, 'Sail up to one of your crab pot buoys first.'); if (Math.abs(c.v) > 2.5) return owNote(c, 'Slow down to haul the pot.'); const p = P[i], mins = (t - p[2]) / 60e3; if (mins < POT.minM) return owNote(c, `Nothing in the pot yet. Give it ${Math.ceil(POT.minM - mins)} more minutes.`);
      const n = Math.min(POT.cap, Math.floor(mins / 10)), shallow = SW.depthAt(p[0], p[1]) <= 90, got = []; L.hold = L.hold || []; L.sp = L.sp || []; for (let j = 0; j < n; j++) { const f = OW_FISH.find(x => x.n === (shallow && Math.random() < .28 ? 'Lobster' : 'Crab')), kg = Math.round((f.kg[0] + Math.random() ** 2 * (f.kg[1] - f.kg[0])) * 10) / 10; got.push([f.n, f.e, kg]); if (L.hold.length < HOLD_MAX) L.hold.push([f.n, f.e, kg, f.val || 1]); if (!L.sp.includes(f.n)) L.sp.push(f.n); L.fish = (L.fish || 0) + 1; try { tourCatch(c, f, kg, t); } catch (e) {} }
      P.splice(i, 1); persist(); owSend(c, ['poth', got, L.hold.length >= HOLD_MAX ? -1 : L.hold.length, P]); return; }
    if (op === 'dv') { if (Math.abs(c.v) > 1.6) return owNote(c, 'Drop anchor before you dive.'); const site = SW.diveSite(c.x, c.z); if (!site) return owNote(c, 'There is nothing to dive on here. Try a wreck, the sunken city or a reef close to an island.'); const L = owLog(c.uid); L.dv = L.dv || {}; for (const k of Object.keys(L.dv)) if (t - L.dv[k] > DIVE.cd) delete L.dv[k];
      if (L.dv[site.id]) return owNote(c, `You picked this spot clean. It needs ${Math.ceil((DIVE.cd - (t - L.dv[site.id])) / 60e3)} more minutes to be worth another dive.`); L.dv[site.id] = t; const n = site.kind === 'wreck' ? 4 + Math.floor(Math.random() * 2) : site.kind === 'city' ? 5 : 2 + Math.floor(Math.random() * 2); c.dive = { kind: site.kind, t, n, got: 0, last: t }; L.dives = (L.dives || 0) + 1; persist();
      owSend(c, ['dive', site.kind, n, Math.min(60, SW.depthAt(c.x, c.z)), DIVE.air[site.kind], Math.floor(Math.random() * 1e6)]); return; }
    if (op === 'dx') { c.dive = null; return; }
    if (op === 'gi') { const o = owTarget(c, a[1], 260), g = TB_GAMES[a[2]] ? a[2] : null; if (!o || !g) return owNote(c, 'Bring your ship within 250 m of theirs to invite them aboard.'); if (Math.abs(c.v) > 3 || Math.abs(o.v) > 3) return owNote(c, 'Both ships need to be nearly stopped to go aboard.'); if (c.tbl || o.tbl) return owNote(c, o.tbl ? `${o.name} is already at a table.` : 'You are already at a table.');
      if (t - (c.giAt || 0) < 8000) return owNote(c, 'Give them a moment to answer.'); c.giAt = t; const id = (++owSeq).toString(36); invites.set(id, { id, kind: 'g', g, from: c.uid, to: o.uid, exp: t + 40e3 }); owSend(o, ['ginv', c.k, id, g, c.name]); owNote(c, `You invited ${o.name} aboard for ${TB_GAMES[g]}.`); return; }
    if (op === 'ga') { const iv = invites.get(String(a[1] || '')); if (!iv || iv.to !== c.uid || iv.kind !== 'g') return; invites.delete(iv.id); const o = OWC.get(iv.from); if (!o) return owNote(c, 'They have sailed away.'); if (!a[2]) return owNote(o, `${c.name} said no thanks.`); if (t > iv.exp) return owNote(c, 'That invitation ran out.'); if (c.tbl || o.tbl || owDist(c, o) > 320) return owNote(c, 'You are too far apart now.');
      const T = { id: 'g' + (++owSeq).toString(36), g: iv.g, p: [o.uid, c.uid], ks: [o.k, c.k], names: [o.name, c.name], turn: 0, t }; if (T.g === 'checkers') T.ck = { b: CK.init(), must: null }; else DC.init(T); tables.set(T.id, T); o.tbl = c.tbl = T.id; tbSend(T); return; }
    if (op === 'gx') { tbLeave(c); return; }
    if (op === 'pk') { const i = a[1] | 0, P = SW.pirates(t)[i]; if (!P || Math.hypot(P.x - c.x, P.z - c.z) > 700) return; c.pk = c.pk || {}; if (t - (c.pk[i] || 0) < 9 * 60e3) return; c.pk[i] = t; const L = owLog(c.uid); L.pk = (L.pk || 0) + 1; const it = PIR_SALV[Math.floor(Math.random() * PIR_SALV.length)]; L.salv = L.salv || []; if (L.salv.length < SALV_MAX) L.salv.push(it); persist(); owSend(c, ['pk', i, L.pk, it[0], it[1]]); return; }
    if (op === 'd') { const id = String(a[1] || '').slice(0, 24); if (c.disc.has(id)) return; if (!SW.canClaim(id, c.x, c.z, t)) return; const L = owLog(c.uid); c.disc.add(id);
      if (/^c\d+_\d+$/.test(id)) { L.tr = (L.tr || 0) + 1; L.tl = [id, ...(L.tl || [])].slice(0, 40); const it = SALV[Math.abs(SW.hash(id)) % SALV.length]; L.salv = L.salv || []; if (L.salv.length < SALV_MAX) L.salv.push(it); persist(); owSend(c, ['chest', id, L.tr, it[0], it[1]]); return; }
      if (id[0] === 'b') { L.b++; L.bl = [id, ...(L.bl || [])].slice(0, 80); } else { L.d.push(id); }
      persist(); owSend(c, ['disc', id, L.d.length, L.b]); return; } }
  // missions are checked against where the server knows the ship is, once a second
  setInterval(() => { const t = now_(); for (const c of OWC.values()) { const m = c.mis; if (!m || t < m.t0) continue; try { const q = SW.misPos(m, t), d = Math.hypot(q.x - c.x, q.z - c.z);
    if (m.k === 'escort') { if (d > 1000) { m.away = (m.away || 0) + 1; if (m.away === 20) owNote(c, `⚠ You are falling behind the ${m.name}. Stay within 1 km!`, 'bad'); if (m.away > 45) { misEnd(c, false, 'lost'); continue; } } else m.away = Math.max(0, (m.away || 0) - 2); if (q.p >= 1) { misEnd(c, true); continue; } }
    else if (m.k === 'chase') { if (d < 140) { m.near = (m.near || 0) + 1; if (m.near >= 3) { misEnd(c, true); continue; } } else m.near = 0; }
    else if (m.k === 'rescue') { if (!m.got && d < 100 && Math.abs(c.v) < 3.5) { m.got = 1; owSend(c, ['mis', misOut(m), 'aboard']); } if (m.got && owPortAt(c, 350)) { misEnd(c, true); continue; } }
    if (t > m.end) misEnd(c, false, m.k === 'chase' ? 'escaped' : 'late'); } catch (e) { logErr('ow mis: ' + (e.stack || e)); c.mis = null; } } }, 1000);
  // the open sea's clock: 4 updates a second to each sailor about the ships near them
  let owTick = 0;
  setInterval(() => { if (!OWC.size) return; const t = now_(); owTick++; const all = [...OWC.values()];
    for (const c of all) { if (!c.open) continue; const near = []; for (const o of all) { if (o === c) continue; const d = owDist(c, o); if (d < OW_NEAR) near.push(o);
        if (d < 600 && !c.met.has(o.uid)) { c.met.add(o.uid); const L = owLog(c.uid); if (!L.mu.includes(o.uid)) { L.mu = [o.uid, ...L.mu].slice(0, 60); L.met++; } } }
      for (const o of near) if (!c.known.has(o.k)) { c.known.add(o.k); owSend(c, owWho(o)); }
      /* to save data: a ship that has not moved is only resent every 2 seconds, and ships more than 900 m away are sent twice a second instead of four times */
      const flat = []; c.sent = c.sent || new Map(); for (const o of near) { const sig = Math.round(o.x * 2) + ',' + Math.round(o.z * 2) + ',' + Math.round(o.yaw * 30) + ',' + o.st, pv = c.sent.get(o.k), age = pv ? owTick - pv[0] : 99;
        if (pv && ((pv[1] === sig && age < 8) || (owDist(c, o) > 900 && age < 2))) continue; c.sent.set(o.k, [owTick, sig]); flat.push(o.k, Math.round(o.x * 10), Math.round(o.z * 10), Math.round(o.yaw * 100), Math.round(o.v * 10), o.st); }
      if (flat.length || owTick % 8 === 0) owSend(c, ['n', t, flat]);
      if (owTick % 8 === (c.k % 8)) { const far = []; for (const o of all) { if (o === c) continue; const d = owDist(c, o), mate = c.flot && o.flot === c.flot; if ((d >= OW_NEAR && d < OW_FAR) || (mate && d >= OW_NEAR)) { if (!c.known.has(o.k)) { c.known.add(o.k); owSend(c, owWho(o)); } far.push(o.k, Math.round(o.x / 10), Math.round(o.z / 10)); } } owSend(c, ['far', far, OWC.size]); }
      if (owTick % 120 === (c.k % 120)) { const rum = []; for (const o of all) { if (o === c || owDist(c, o) < OW_FAR || (c.flot && o.flot === c.flot)) continue; const gx = Math.round(o.x / 1500) * 1500 + (SW.hash(o.k, Math.floor(t / 6e5)) - .5) * 900, gz = Math.round(o.z / 1500) * 1500 + (SW.hash(Math.floor(t / 6e5), o.k) - .5) * 900; rum.push([o.name, Math.round(gx), Math.round(gz), o.col]); } owSend(c, ['rum', rum.slice(0, 40)]); }
      if (t - c.savedAt > 60e3) { owSave(c); const L = owLog(c.uid); owSend(c, ['log', { b: L.b, rw: L.rw, rl: L.rl, esc: L.esc, met: L.met, nm: Math.round(L.nm * 10) / 10, fish: L.fish || 0, fb: L.fb || null, tr: L.tr || 0, pk: L.pk || 0 }]); }
      if (t - c.seen > 75e3) wsClose(c); }
    // races
    for (const [id, r] of races) { const A = OWC.get(r.a), B = OWC.get(r.b); if (!A || !B) { races.delete(id); continue; } if (t < r.t0) continue;
      if (t > r.exp) { races.delete(id); for (const m of [A, B]) owSend(m, ['ev', 'racex', id, 0, 'time']); continue; }
      const da = Math.hypot(A.x - r.x, A.z - r.z), db = Math.hypot(B.x - r.x, B.z - r.z); if (da < 45 || db < 45) { const w = da <= db ? A : B, l = w === A ? B : A; races.delete(id); owLog(w.uid).rw++; owLog(l.uid).rl++; persist(); for (const m of [A, B]) owSend(m, ['ev', 'racex', id, w.k, 'won']); } }
    // attacks and chases
    for (const [id, ch] of chases) { const A = OWC.get(ch.a), B = OWC.get(ch.b); if (!A || !B) { chases.delete(id); continue; }
      if (ch.st === 'chase') { const d = owDist(A, B); if (d > 1000) { chases.delete(id); owLog(B.uid).esc++; persist(); for (const m of [A, B]) owSend(m, ['ev', 'escaped', id, m === A ? B.k : A.k]); continue; } if (t > ch.ends) owStartDuel(ch); continue; }
      if (t > ch.ends) { if (ch.st === 'ask') { ch.st = 'chase'; ch.ends = t + 30e3; for (const m of [A, B]) owSend(m, ['ev', 'chase', id, m === A ? B.k : A.k, 30, m === A ? 'hunt' : 'flee', 'noanswer']); } else if (ch.st === 'parley') { ch.st = 'chase'; ch.ends = t + 45e3; for (const m of [A, B]) owSend(m, ['ev', 'chase', id, m === A ? B.k : A.k, 45, m === A ? 'hunt' : 'flee', 'refused']); } } }
    if (owTick % 40 === 0) { for (const [id, iv] of invites) if (t > iv.exp) invites.delete(id); for (const [k, v] of truce) if (v < t) truce.delete(k); } }, 250).unref();
  function owView(u) { const L = S.seaw.log[u], p = S.seaw.pos[u]; return { on: owOn(), sailors: OWC.size, me: L ? { d: L.d.length, b: L.b, rw: L.rw, rl: L.rl, esc: L.esc, met: L.met, nm: Math.round(L.nm * 10) / 10, fish: L.fish || 0, tr: L.tr || 0, pk: L.pk || 0 } : null, pos: p ? { x: p[0], z: p[1], port: SW.nearestPort(p[0], p[1]).name } : null, ports: SW.ports.map(p => ({ i: p.i, name: p.name })), disc: Object.keys(SW.DISC).length, discList: L ? L.d : [] }; }
  return { owView, owSailors: () => OWC.size, upgrade, view, api, admin, adminView, CLS, matches, refundAll, bytesOut: () => OUT, conns: () => [...matches.values()].reduce((a, m) => a + m.conns.size, 0) + OWC.size, _test: { createMatch, step, finish } };
};
