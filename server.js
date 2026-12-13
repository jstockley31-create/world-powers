// World Powers — self-hosted game server. No dependencies: run `node server.js`.
// The server is authoritative: every rule, every dice roll and every change to a nation happens here.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const os = require('os');
const WP = require('./public/core.js');
const SCENARIOS = require('./public/scenarios.js');
// Two maps ship with the game: v1 (961 provinces) and v2 (the bigger map: the same world with its big provinces split, 1,711 provinces).
// Every v1 province keeps its number in v2, so nothing saved needs renumbering. The game runs on v1 until the real world is back
// from the season, then switches to v2 for good (see map2Switch below).
const PROV1 = require('./prov-lite.json'), PROV2 = require('./prov2-lite.json');
function mkCore(prov) { const c = WP.Core(prov, SCENARIOS); try { const landT = require('./geo-land.js')(); if (landT) c.setLandTest(landT); } catch (e) {} return c; }
let PROV = PROV1, core = mkCore(PROV1);
const makeBots = require('./bots.js');
const PUSH = require('./push.js');
const MOD = require('./moderation.js');
const makeSupporters = require('./supporters.js'); let SUPP = null;

const PORT = +process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const BUG_DIR = path.join(DATA_DIR, 'bugs');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const FILE = path.join(DATA_DIR, 'world.json');
const COLS = ['nations', 'chat', 'online'];
const SESSION_DAYS = 30;
const MAP_VERSION = 4;
const START = Date.now();
// World Council votes: players only (AI nations don't vote), 3 hours, a majority of the votes cast wins (at least 2 yes), and a vote closes early once the result is certain
const COUNCIL_H = 3, COUNCIL_MIN_YES = 3; // a resolution needs at least 3 yes votes and more yes than no
// heavier penalties need more: sanctions two thirds of the vote and at least 5 yes, the other penalties at least 4 yes
const PENALTY_TYPES = ['sanction', 'embargo', 'armsEmb', 'freeze', 'condemn', 'inspect'];
const minYes = t => t === 'sanction' ? 5 : PENALTY_TYPES.includes(t) ? 4 : COUNCIL_MIN_YES;
const passes = (t, ys, ns) => ys >= minYes(t) && ys > ns && (t !== 'sanction' || ys * 3 >= (ys + ns) * 2);
const PENALTY_FEE = .01; // the proposer of a penalty pays 1% of its treasury, refunded if the vote passes
// bonus laws can pass at most once every 3 days (counted from when the last one ended for the 72-hour free market week)
const BONUS_LAWS = ['climate', 'arms', 'freetrade', 'peacekeeping', 'health', 'science', 'food', 'tariffs', 'freemarket'];
const bonusWait = k => { if (!BONUS_LAWS.includes(k)) return 0; const t = ((S.council && S.council.passed) || {})[k] || 0; if (!t) return 0; const R = WP.RESOLUTIONS[k]; return Math.max(72, (R.h || 24) + 48) * HOUR - (Date.now() - t); };
const HOUR = 36e5;
const ACTIVE_WINDOW = 2 * HOUR; // nations keep producing for 2 hours after their leader was last seen
const NOTE_KINDS = ['ready', 'attack', 'war', 'diplo', 'mail', 'election', 'event', 'council', 'covert', 'economy', 'rank', 'mention', 'admin'];
const DEFAULT_PREFS = { spygames: true, ready: true, attack: true, war: true, diplo: true, mail: true, election: true, event: true, council: true, covert: true, economy: true, rank: false, mention: true, admin: true };

fs.mkdirSync(BACKUP_DIR, { recursive: true });
let S = { users: {}, sessions: {}, docs: {}, meta: {}, flags: [], audit: [], config: { ...WP.DEFCFG } };
try { S = { ...S, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch (e) { if (e.code !== 'ENOENT') { console.error('Could not read', FILE, e.message); process.exit(1); } }
S.config = { ...WP.DEFCFG, ...(S.config || {}) };
if (!S.config.sizeFrom) S.config.sizeFrom = Date.now(); // Dec 5: size upkeep is phased in over 48 hours from the first start with it
if (!S.gdpPricesV1) { S.config.gdpPrices = true; S.gdpPricesV1 = 1; } // Dec 5: prices that keep up with the economy start switched on (the owner approved them); the New features tab can switch them off
if (!S.councilAutoOffV1) { S.config.councilAuto = false; S.councilAutoOffV1 = 1; } // automatic World Council resolutions are off; only players propose
// one-time 24-hour pause on overstretch penalties, starting when this update first boots
if (!S.overPauseSet) { S.overPause = Date.now() + 24 * 36e5; S.overPauseSet = 1; }
// one-time (owner's request): the 9:23 AM Nov 29 message "Ok little update removing all fee's etc (2nd try)" was sent from the wrong account. It moves from Nation of Death to Republic of Cash, keeping its time.
if (!S.migChatMove1) { S.migChatMove1 = 1; try { const idOf = nm => { const k = Object.keys(S.docs).find(k => k.startsWith('nations/') && S.docs[k] && S.docs[k].name === nm); return k ? k.slice(8) : null; }, a = idOf('Nation of Death'), b = idOf('Republic of Cash');
  const A = a && S.docs['chat/' + a]; if (A && b && Array.isArray(A.m)) { const i = A.m.findIndex(x => x && typeof x.x === 'string' && /removing all fee/i.test(x.x) && x.t >= Date.parse('2026-11-29T16:00:00Z') && x.t <= Date.parse('2026-11-29T16:45:00Z')); if (i >= 0) { const [msg] = A.m.splice(i, 1); const Bd = S.docs['chat/' + b] = S.docs['chat/' + b] || { m: [] }; Bd.m = Array.isArray(Bd.m) ? Bd.m : []; Bd.m.push(msg); Bd.m.sort((x, y) => (y.t || 0) - (x.t || 0)); Bd.m = Bd.m.slice(0, 40); } } } catch (e) {} }
if (!S.migWBmsg) { const d = S.docs['chat/_system']; if (d && Array.isArray(d.m)) d.m = d.m.filter(x => !(x && typeof x.x === 'string' && /^🚢 World Bank: trade routes now pay/.test(x.x))); S.migWBmsg = true; } // owner's economy changes no longer post in chat; remove the one already posted
if (!S.migLS24) { S.config.lastStandH = 24; S.migLS24 = true; } // the capital warning period became 24 hours
for (const k of ['meta', 'mail', 'notes', 'push', 'stats', 'actlog', 'botsig']) S[k] = S[k] || {};
const fallenPub = () => S.fallen.slice(0, 30).map(({ msg, leader, ...f }) => f); // the public fallen list never carries the conqueror's last message (that is only for the fallen player)
const LASTWORDS_MIN = 30, LASTWORDS_MAX = 200; // the conqueror's last message: how long they have to send it, and its length
for (const k of ['polls', 'finance', 'flags', 'audit', 'reports', 'fallen', 'bugs', 'schedule', 'nukes', 'strikes', 'strikeLog', 'ntests', 'ntestPending']) S[k] = S[k] || [];
const VOTE_SITES = { gt: 'Gametoor', mm: 'BrowserMMORPG', xt: 'XtremeTop100', m5: 'Top MMO Games', tw: 'Top Web Games', ax: 'Apex Web Gaming' }, VOTE_GAP = 6 * HOUR; // one bonus per site each time its button lights up again
const voteBonus = n => Math.min(25e6, Math.max(2e6, Math.round((n.gdp || 0) * .02 / 1e5) * 1e5)); // at least $2M per vote (2% of GDP for bigger nations, up to $25M)
// nuclear tests are announced ahead of time; at the scheduled moment everyone gets a 30-second countdown, then the blast
const NT_COUNT = 30e3, oceanPhrase = o => o === 'Hudson Bay' ? 'Hudson Bay' : 'the ' + o;
function armTest(fx) { setTimeout(() => fireTest(fx.id), Math.max(0, fx.go - Date.now())); }
function fireTest(id) {
  const i = S.ntestPending.findIndex(x => x.id === id); if (i < 0) return;
  const fx = { ...S.ntestPending.splice(i, 1)[0], fired: Date.now() }; S.ntests.unshift(fx); S.ntests = S.ntests.slice(0, 50); persist();
  broadcast('ntest', fx);
  setTimeout(() => systemMessage(`☢ NUCLEAR TEST: ${fx.byName} detonated a nuclear device in ${oceanPhrase(fx.ocean)}. The world condemns the test.`), NT_COUNT + 500);
}
// after a restart: re-arm tests still to come; one that should have fired more than 3 minutes ago is simply recorded
function ntestSweep() { for (const fx of S.ntestPending.slice()) { if (Date.now() - fx.go > 3 * 60e3) { S.ntestPending = S.ntestPending.filter(x => x.id !== fx.id); S.ntests.unshift({ ...fx, fired: fx.go, missed: true }); } else armTest(fx); } }
setTimeout(ntestSweep, 2000); // also run when the real world comes back after a season, so a test that was pending at the switch does not stay stuck
// provinces still burning after air and missile strikes: { province: { t: last hit, n: hits } }. Fires smoulder for a day; a new hit re-ignites them.
const BURN_MS = 24 * HOUR; S.burn = S.burn && typeof S.burn === 'object' && !Array.isArray(S.burn) ? S.burn : {};
function burnList() { const now = Date.now(), out = []; for (const [h, b] of Object.entries(S.burn)) { if (now - b.t < BURN_MS) out.push([+h, b.t, b.n]); else delete S.burn[h]; } return out; }
S.council = S.council || { props: [], active: {} };
S.blocs = Object.assign(Object.create(null), S.blocs && typeof S.blocs === 'object' ? S.blocs : {}); // alliances (teams)
S.crisis = S.crisis || null; S.crisisHist = S.crisisHist || []; S.games = S.games || null; S.gamesHist = S.gamesHist || []; S.dis = Array.isArray(S.dis) ? S.dis : []; S.camps = Array.isArray(S.camps) ? S.camps : []; S.wild = S.wild && typeof S.wild === 'object' && !Array.isArray(S.wild) ? S.wild : {}; S.pirates = Array.isArray(S.pirates) ? S.pirates : []; S.ww = S.ww || null; if (!S.nextGames) S.nextGames = Date.now() + 12 * HOUR; if (!S.nextDis) S.nextDis = Date.now() + 3 * HOUR; if (!S.nextCrisis) S.nextCrisis = Date.now() + 36 * HOUR; // world crises
// the Council no longer raises inspection votes on its own (nuclear nations pay a daily inspection fee instead): withdraw any that are still open
for (const p of S.council.props || []) if (p.status === 'open' && p.auto && p.type === 'inspect') { p.status = 'failed'; p.result = 'withdrawn'; p.end = Date.now(); }
if (S.mapVersion !== MAP_VERSION) {
  for (const k of Object.keys(S.docs)) if (k.startsWith('nations/') || k.startsWith('online/') || (k.startsWith('chat/') && k !== 'chat/_system')) delete S.docs[k];
  S.council = { props: [], active: {} }; S.event = null; S.blocs = Object.create(null); S.crisis = null; S.games = null; S.dis = []; S.camps = []; S.wild = {}; S.mapVersion = MAP_VERSION;
}
// every id-keyed map gets no prototype, so ids like "__proto__" or "constructor" can never match anything
for (const k of ['users', 'sessions', 'docs', 'meta', 'mail', 'notes', 'push', 'stats', 'actlog', 'botsig']) S[k] = Object.assign(Object.create(null), S[k]);
S.wgs = S.wgs && typeof S.wgs === 'object' ? S.wgs : {}; S.wgSum = S.wgSum && typeof S.wgSum === 'object' ? S.wgSum : {}; for (const [u, x] of Object.entries(S.wgSum)) if (!x || Date.now() - (x.t || 0) > 12 * HOUR) delete S.wgSum[u]; // old war games summaries are dropped
const wgOf = uid => { for (const g of Object.values(S.wgs)) if (g.a === uid || g.b === uid) return g; return null; };
if (!S.migGPN) { // grand projects: credit past failures so the new rising chance counts them (from fail notes kept; at least 1 if a failure is on record)
  const GN = { genome: 'Human Genome Project', collider: 'Super Collider', moon: 'Moon Landing', mars: 'Mars Colony', agi: 'Artificial Superintelligence' };
  for (const [key, d] of Object.entries(S.docs || {})) { if (!key.startsWith('nations/') || !d || !d.gpfail) continue; const uid = key.slice(8), nt = S.notes[uid] || [];
    for (const k of Object.keys(d.gpfail)) { if (d.gpdone && d.gpdone[k]) continue; const tx = x => typeof x === 'string' ? x : x && (x.text || x.t || x.m || x.msg) || '', nf = "'s " + (GN[k] || '?') + ' failed', cn = arr => (Array.isArray(arr) ? arr : []).filter(x => String(tx(x)).includes(nf)).length, c = Math.max(nt.filter(x => x && typeof x.text === 'string' && x.text.startsWith('💥 Your ' + (GN[k] || '?') + ' failed')).length, cn(d.log), cn(d.out)); d.gpn = { ...(d.gpn || {}), [k]: Math.min(4, Math.max(1, c, (d.gpn || {})[k] || 0)) }; } }
  S.migGPN = true; }
if (!S.adminPath) S.adminPath = '/hq-' + crypto.randomBytes(12).toString('hex');
if (!S.vapid) S.vapid = PUSH.makeVapid();
if (!S.nextEvent) S.nextEvent = Date.now() + 6 * HOUR;
// ---------- fair play: a fingerprint of the exact game code running, its release history, and a public log of admin game actions ----------
const FAIR_ACTIONS = new Set(['Changed game settings', 'Edited nation', 'Set rogue status', 'Reset nation', 'Rolled back the world', 'Wiped the world', 'Started world event', 'Ended world event', 'Scheduled', 'Cancelled scheduled event', 'Cancelled council vote', 'Added AI nation', 'Removed AI nation', 'Restored nation from snapshot', 'Started the World Games', 'Ended the World Games', 'Triggered a disaster', 'Triggered a nuclear accident', 'Started world crisis', 'Ended world crisis', 'Disbanded alliance']);
const CODE_FILES = ['server.js', 'bots.js', 'moderation.js', 'push.js', 'supporters.js', 'public/core.js', 'public/scenarios.js', 'public/index.html', 'public/index2.html', 'public/prov.js', 'public/prov2.js', 'prov2-lite.json', 'public/admin.html'];
const CODE = CODE_FILES.filter(f => fs.existsSync(path.join(__dirname, f))).map(f => ({ name: f, sha: crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, f))).digest('hex') }));
const FINGERPRINT = crypto.createHash('sha256').update(CODE.map(c => c.name + ':' + c.sha).join('\n')).digest('hex');
S.releases = S.releases || [];
if (!S.releases.length || S.releases[0].fp !== FINGERPRINT) { S.releases.unshift({ t: START, fp: FINGERPRINT }); S.releases = S.releases.slice(0, 200); }
if (!S.fairlog) S.fairlog = (S.audit || []).filter(a => FAIR_ACTIONS.has(a.action)).map(a => ({ t: a.t, action: a.action, target: a.target, detail: a.detail }));

const health = { lastSave: 0, saveError: null, errors: [], reqs: new Map(), cmds: 0, pushes: 0, hist: [] };
/* Dec 12 (owner): a sample of the server every 5 minutes for the admin dashboard's 24-hour charts. Kept in memory only, so it starts again after a restart. */
function healthSample() { try { const now = Date.now(), m = Math.floor(now / 60000); let r = 0; for (let i = 0; i < 5; i++) r += health.reqs.get(m - i) || 0;
  const online = Object.entries(S.docs).filter(([k, d]) => k.startsWith('online/') && d && !d.ai && !d.test && now - (d.t || 0) < 5 * 60e3).length;
  health.hist.push({ t: now, mem: Math.round(process.memoryUsage().rss / 1048576), req: r, on: online, cmd: health.cmds }); if (health.hist.length > 288) health.hist.splice(0, health.hist.length - 288); } catch (e) {} }
setInterval(healthSample, 5 * 60e3).unref(); setTimeout(healthSample, 60e3).unref();
const cashHist = []; function gainWatch() { try { const now = Date.now(), cur = {}; for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n && !n.ai && S.users[k.slice(8)]) cur[k.slice(8)] = n.cash || 0; cashHist.push({ t: now, c: cur }); while (cashHist.length && now - cashHist[0].t > 75 * 60e3) cashHist.shift();
  const old = cashHist.find(x => now - x.t >= 50 * 60e3); if (!old) return; const X = alertCfg().gainX; for (const [u, v] of Object.entries(cur)) { const g = v - (old.c[u] || 0); if (old.c[u] != null && g >= X) ownerAlert('gain', `${(S.docs['nations/' + u] || {}).name || u} gained ${WP.moneyS(g)} in the last hour`, u); } } catch (e) {} }
setInterval(gainWatch, 10 * 60e3).unref();
let saveTimer = null;
function writeNow() {
  try { const t0 = process.hrtime.bigint(), tmp = FILE + '.tmp', js = JSON.stringify(S); fs.writeFileSync(tmp, js); fs.renameSync(tmp, FILE); health.lastSave = Date.now(); health.saveMs = Number(process.hrtime.bigint() - t0) / 1e6; health.dataBytes = js.length; health.saveError = null; }
  catch (e) { health.saveError = e.message; logErr('Saving failed: ' + e.message); }
}
function persist(now) { if (now) { clearTimeout(saveTimer); saveTimer = null; return writeNow(); } if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; writeNow(); }, 1500); }
persist(true);
// shutting down for an update: tell every open page first (they show a calm "installing an update" note and reconnect quickly), refuse new actions so a retried click can never run twice, save, then exit
let SHUTTING = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { if (SHUTTING) return; SHUTTING = true; try { if (typeof broadcast === 'function') broadcast('updating', { t: Date.now() }); } catch (e) {} persist(true); setTimeout(() => process.exit(0), 400); });
let lastAlert = 0;
/* Dec 12 (owner): ALERTS. Server errors, a failed save, a new player report and a nation gaining more than a set amount in an hour reach the owner: a note in the game,
   which also goes to their phone when they have notifications on and are not in the game, and an email when they ask for one. Each kind at most once every 15 minutes. */
/* Dec 12 (owner): FEATURE USAGE. Which players used which part of the game each day (a successful game action counts), kept 15 days, for the admin's "what is worth building on" table. */
const USE_MAP = { casino: 'Casinos', games: 'World Games', exped: 'Expeditions', attack: 'Ground attacks', strike: 'Air and missile strikes', heavy: 'Heavy weapons', stance: 'Standing defence', scramble: 'Scramble', dip: 'Diplomacy', market: 'World market', offer: 'Trade deals', offerok: 'Trade deals', aid: 'Sending aid', bloc: 'Alliances', joint: 'Joint attacks', develop: 'Developing land', zone: 'Zoning', act: 'Operations', decide: 'Decisions', law: 'Laws', budget: 'Budget', tax: 'Taxes', festival: 'Festivals', convoy: 'Goods convoys', xcontract: 'Export contracts', bonds: 'Bonds', curcoin: 'Currency', camp: 'Rebel camps', pirate: 'Pirate hunts', mission: 'Missions', wonder: 'Wonders', uwonder: 'Wonders', program: 'Projects', grand: 'Projects', covert: 'Spies', reserve: 'Reserves', release: 'Releasing land', outpost: 'Outposts', nuke: 'Nuclear', launch: 'Nuclear', dirty: 'Nuclear', vacation: 'Vacation mode', wargame: 'War games', animal: 'Animals', relief: 'Disaster relief', carbon: 'Climate', green: 'Climate', crisis: 'World crises', swap: 'Land swaps', flag: 'Flags and looks', color: 'Flags and looks', cosmetic: 'Flags and looks' };
function useMark(u, b) { if (!b || !b.c || !S.users[u]) return; let f = USE_MAP[b.c]; if (!f) return; if (b.c === 'attack' && b.plan && b.plan !== 'bal') f = 'Battle plans'; if (b.c === 'dip' && b.kind === 'war' && b.terms && b.terms.goal) f = 'War goals';
  const d = new Date().toISOString().slice(0, 10), U = S.usage = S.usage || {}, day = U[d] = U[d] || {}, row = day[f] = day[f] || {}; row[u] = (row[u] || 0) + 1;
  if (b.c === 'attack') { const r2 = day['Ground attacks'] = day['Ground attacks'] || {}; if (f !== 'Ground attacks') r2[u] = (r2[u] || 0) + 1; }
  const keys = Object.keys(U).sort(); while (keys.length > 15) delete U[keys.shift()]; }
function usageView() { const U = S.usage || {}, now = Date.now(), dayOf = k => Math.floor((now - Date.parse(k + 'T12:00:00Z')) / 864e5), F = {};
  for (const [d, day] of Object.entries(U)) { const ago = dayOf(d), wk = ago <= 6 ? 'w' : ago <= 13 ? 'l' : null; if (!wk) continue; for (const [f, row] of Object.entries(day)) { const x = F[f] = F[f] || { w: new Set(), l: new Set(), wa: 0, la: 0 }; for (const [u, k] of Object.entries(row)) { x[wk].add(u); x[wk + 'a'] += k; } } }
  const active = new Set(); for (const [u, m] of Object.entries(S.meta)) if (m && m.lastSeen && now - m.lastSeen < 7 * 864e5 && S.users[u] && !S.users[u].guest) active.add(u);
  return { since: Object.keys(U).sort()[0] || null, active: active.size, rows: Object.entries(F).map(([f, x]) => ({ f, w: x.w.size, l: x.l.size, wa: x.wa, la: x.la })).sort((a, b) => b.w - a.w || b.wa - a.wa) }; }
const ALERT_KINDS = { test: 'Test alert', err: 'Server error', save: 'Saving failed', report: 'New player report', gain: 'Big gain in an hour' }, alertLast = {};
const alertCfg = () => { const c = (S && S.alertCfg) || {}; return { on: c.on !== false, err: c.err !== false, save: c.save !== false, report: c.report !== false, gain: c.gain !== false, gainX: c.gainX > 0 ? c.gainX : 1e12, email: !!c.email }; };
function ownerAlert(kind, text, key) { try { const c = alertCfg(); if (!c.on || (kind !== 'test' && !c[kind])) return; const k = kind + ':' + (key || ''); if (Date.now() - (alertLast[k] || 0) < 15 * 60e3) return; alertLast[k] = Date.now();
  const line = `🔔 ${ALERT_KINDS[kind] || 'Alert'}: ${String(text).split('\n')[0].slice(0, 200)}`; (S.alertLog = S.alertLog || []).unshift({ t: Date.now(), kind, text: line }); S.alertLog.length = Math.min(S.alertLog.length, 40);
  setImmediate(() => { try { for (const [id, u] of Object.entries(S.users)) if (u && u.admin) { addNote(id, 'admin', line); /* addNote also sends it to their phone when they are not in the game */
      if (c.email && u.email && process.env.RESEND_API_KEY) sendMail(u.email, `World Powers: ${ALERT_KINDS[kind] || 'alert'}`, `<p style="font-family:sans-serif">${line.replace(/[<>&]/g, '')}</p>`, line).catch(() => {}); } } catch (e) {} }); } catch (e) {} }
function logErr(msg) {
  health.errors.unshift({ t: Date.now(), msg: String(msg).slice(0, 600) }); health.errors.length = Math.min(health.errors.length, 100); console.error(msg);
  if (Date.now() - lastAlert > 15 * 60e3 && typeof addNote === 'function') { lastAlert = Date.now(); if (/^Saving failed/.test(String(msg))) ownerAlert('save', String(msg)); else ownerAlert('err', String(msg)); }
}
process.on('uncaughtException', e => logErr('Crash avoided: ' + (e.stack || e)));
process.on('unhandledRejection', e => logErr('Async error: ' + (e && e.stack || e)));
const rng = () => crypto.randomInt(0, 2 ** 32) / 2 ** 32;
if (S.map2) { PROV = PROV2; core = mkCore(PROV2); } // the bigger map is already in use
// THE REAL-BORDER MAP (Dec 5): v3, about 1,930 provinces drawn on real state, province and region borders. Its province numbers are new, so the switch
// moves every nation's land, capital, development, outposts and specialties across (map3Switch below); map3-move.json says which new provinces cover each old one.
let PROV3 = null; try { PROV3 = require('./prov3-lite.json'); } catch (e) {}
if (S.map3 && PROV3) { PROV = PROV3; core = mkCore(PROV3); }
let BOTS = makeBots(core, WP, rng);
// the pieces each v1 province was split into: { old number: [new numbers] }
const MAP2_PIECES = (() => { const m = {}; PROV2.p.forEach((p, i) => { if (p.of != null) (m[p.of] = m[p.of] || []).push(i); }); return m; })();
// a nation saved on the old map keeps every piece of each split province it held: the extra pieces are "legacy pieces" (no administration, no score)
function map2Grant(n) { if (!n || !n.hexes) return 0; let k = 0; for (const [h, ts] of Object.entries(n.hexes)) { const ps = MAP2_PIECES[h]; if (!ps) continue; for (const q of ps) if (n.hexes[q] == null) { n.hexes[q] = ts; (n.split = n.split || {})[q] = ts; k++; } } return k; }
function map2GrantAll() { let k = 0, c = 0; for (const [key, n] of Object.entries(S.docs)) if (key.startsWith('nations/')) { const g = map2Grant(n); if (g) { k += g; c++; } } return { pieces: k, nations: c }; }
// switch the running game to the bigger map: only ever called with the real world loaded and no Chaos world running
function map2Switch(why) {
  if (S.map2) return false; if (S.fresh || (S.chaos && S.chaos.on)) return false;
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); fs.writeFileSync(path.join(BACKUP_DIR, `before-bigger-map-${Date.now()}.json.gz`), zlib.gzipSync(JSON.stringify(S))); } catch (e) { logErr('Could not write the backup before the bigger map: ' + e.message); return false; } // no backup, no switch
  PROV = PROV2; core = mkCore(PROV2); BOTS = makeBots(core, WP, rng); S.map2 = Date.now(); const g = map2GrantAll();
  try { SW = null; publicCache = null; } catch (e) {} try { labStop(); } catch (e) {} persist(true);
  try { audit('System', 'The bigger map is live', `${PROV1.p.length} → ${PROV2.p.length} provinces (${why}). ${g.nations} nations kept ${g.pieces} extra pieces of their split provinces. Building tall now pays.`); } catch (e) {}
  try { systemMessage(`🗺 The world just got bigger: ${PROV2.p.length.toLocaleString('en-US')} provinces instead of ${PROV1.p.length}, with more detail in Europe. You kept every piece of your land, and the extra pieces don't count against your province limit. Well-developed nations now earn a bonus. See Updates for details.`); } catch (e) {}
  setTimeout(() => { try { broadcast('config', effCfg()); broadcast('reload', { t: Date.now() }); } catch (e) {} }, 400);
  return true;
}
let MAP3AREA = null; const map3A = i => { if (!MAP3AREA) { MAP3AREA = []; try { const t = fs.readFileSync(path.join(__dirname, 'public', 'prov3.js'), 'utf8'); const P_ = JSON.parse(t.slice(t.indexOf('=') + 1, t.lastIndexOf(';'))); MAP3AREA = P_.p.map(p => p.a || 0); } catch (e) {} } return MAP3AREA[+i] || 0; }; // smallest new provinces become the legacy pieces
let MAP3M = null; const map3M = () => MAP3M || (MAP3M = JSON.parse(fs.readFileSync(path.join(__dirname, 'map3-move.json'), 'utf8')));
// move a set of nations from the old map to the new one. docs: { id: nation }. Returns counts. World-level lists are moved by map3World.
function map3Move(docs) { const M = map3M(), O2N = M.old2new, N2O = M.new2old, main = h => { const L = O2N[h]; return L && L.length ? L[0][0] : null; };
  const own = {}, ts = {}; for (const [u, n] of Object.entries(docs)) { if (!n || !n.hexes) continue; for (const [h, t] of Object.entries(n.hexes)) { if (own[h] == null || t > ts[h]) { own[h] = u; ts[h] = t; } } }
  const win = {}, P3 = PROV3.p.length;
  for (let i = 0; i < P3; i++) { const tally = {}; let free = 0; for (const [h, a] of N2O[i] || []) { const u = own[h]; if (u) tally[u] = (tally[u] || 0) + a; else free += a; } let best = null, ba = free; for (const [u, a] of Object.entries(tally)) if (a > ba) { best = u; ba = a; } if (best) win[i] = best; }
  // capitals first: each nation's capital goes to the new province that covers most of it (or the next one, if a neighbour's capital already took it)
  const capOf = {}, taken = new Set(); const order = Object.entries(docs).filter(([, n]) => n && n.cap != null && P3).sort((a, b) => (a[1].created || 0) - (b[1].created || 0));
  for (const [u, n] of order) { let pick = null; for (const [i] of O2N[n.cap] || []) if (!taken.has(i)) { pick = i; break; }
    if (pick == null) for (let i = 0; i < P3; i++) if (win[i] === u && !taken.has(i)) { pick = i; break; }
    if (pick == null) { const c = PROV3.p[(O2N[n.cap] || [[0]])[0][0]].c; let bd = 1e9; for (let i = 0; i < P3; i++) { if (taken.has(i) || win[i]) continue; const q = PROV3.p[i].c, d = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2; if (d < bd) { bd = d; pick = i; } } }
    if (pick != null) { taken.add(pick); capOf[u] = pick; win[pick] = u; } }
  let moved = 0; const per = {};
  for (const [u, n] of Object.entries(docs)) { if (!n) continue; const hx = {}, dev = {}, oldDev = n.dev || {}, oldHex = n.hexes || {};
    const raw = {}; for (let i = 0; i < P3; i++) { if (win[i] !== u) continue; let t = null, dw = 0, da = 0; for (const [h, a] of N2O[i] || []) { if (own[h] !== u) continue; t = t == null ? oldHex[h] : Math.min(t, oldHex[h]); dw += (oldDev[h] || 0) * a; da += a; } hx[i] = t || Date.now(); if (da && dw > 0) raw[i] = dw / da; }
    { // development is conserved: the nation keeps the same total number of development levels, spread over its new provinces where they were (at most 4 each)
      const T = Object.entries(oldDev).filter(([h]) => oldHex[h] != null && own[h] === u).reduce((s, [, l]) => s + (l || 0), 0), sum = Object.values(raw).reduce((s, x) => s + x, 0);
      if (T > 0 && sum > 0) { const k = T / sum, want = Object.entries(raw).map(([i, x]) => [i, Math.min(4, x * k)]); let left = T; for (const [i, x] of want) { const f = Math.floor(x); if (f > 0) { dev[i] = f; left -= f; } }
        for (const [i, x] of want.slice().sort((a, b) => (b[1] % 1) - (a[1] % 1))) { if (left <= 0) break; if ((dev[i] || 0) < 4 && x % 1 > 0) { dev[i] = (dev[i] || 0) + 1; left--; } } } }
    if (capOf[u] != null) { const c = capOf[u]; if (hx[c] == null) hx[c] = oldHex[n.cap] || Date.now(); const cl = oldDev[n.cap] || 0; if (cl > (dev[c] || 0)) dev[c] = cl; n.cap = c; }
    const spec = {}; for (const [h, l] of Object.entries(n.spec || {})) { const m = main(h); if (m != null && hx[m] != null) spec[m] = Math.max(spec[m] || 0, l); }
    const outp = {}, opl = {}, oldOpl = n.opl && !Array.isArray(n.opl) ? n.opl : {}; for (const [h, t] of Object.entries(n.outposts || {})) { const m = main(h); if (m != null && hx[m] != null && m !== n.cap) { outp[m] = t; if (oldOpl[h]) opl[m] = Math.max(opl[m] || 1, oldOpl[h]); } }
    const rm = x => x && x.h != null ? { ...x, h: main(x.h) != null ? main(x.h) : x.h } : x;
    n.hexes = hx; n.dev = dev; n.spec = spec; n.outposts = outp; n.opl = opl; if (n.rad) n.rad = rm(n.rad); if (Array.isArray(n.rads)) n.rads = n.rads.map(rm); if (n.nuked && n.nuked.h != null) n.nuked = rm(n.nuked);
    { // keep every nation's load as it was: what it counted for administration (provinces minus legacy pieces) stays the same, and its old legacy pieces still count for size upkeep
      const oldRaw = Object.keys(oldHex).length, oldLeg = Object.keys(n.split || {}).filter(h => oldHex[h] != null && n.split[h] === oldHex[h]).length, oldEff = Math.max(1, oldRaw - oldLeg), keys = Object.keys(hx);
      const sp = {}; if (keys.length > oldEff) { const area = i => (PROV3.p[i] && PROV3.p[i].a) || 0, pick = keys.filter(i => +i !== n.cap && !outp[i] && !spec[i]).sort((a, b) => ((dev[a] || 0) - (dev[b] || 0)) || (map3A(a) - map3A(b)) || (+a - +b)); for (const i of pick.slice(0, keys.length - oldEff)) sp[i] = hx[i]; void area; }
      n.split_ = sp; n.sizeExtra = oldLeg; delete n.mapAdj; }
    for (const k of ['tp', 'split', 'bat', 'cut', 'unrest', 'ptrade']) delete n[k]; if (n.split_ && Object.keys(n.split_).length) n.split = n.split_; delete n.split_; per[u] = Object.keys(hx).length; moved++; }
  return { moved, per }; }
function map3World() { const M = map3M(), main = h => { const L = M.old2new[h]; return L && L.length ? L[0][0] : h; };
  for (const d of S.dis || []) { if (d.h != null) d.h = main(d.h); if (Array.isArray(d.spill)) d.spill = d.spill.map(main); }
  const nb = {}; for (const [h, v] of Object.entries(S.burn || {})) nb[main(+h)] = v; S.burn = nb;
  for (const c of S.camps || []) if (c && c.h != null) c.h = main(c.h); S.wild = {};
  for (const L of [S.nukes, S.strikes, S.ntests]) for (const x of L || []) { if (x && x.h != null) x.h = main(x.h); if (x && typeof x.from === 'number') x.from = main(x.from); }
  try { TL = { v: 1, id: null, start: 0, names: {}, frames: [] }; TL_CUR = {}; fs.writeFileSync(TL_FILE, JSON.stringify(TL)); } catch (e) {} }
// REPAIR (Dec 5): the first real-border build moved land without legacy pieces and without conserving development, so some nations were suddenly far over their
// administration capacity (and could see uprisings) while others gained free development. If the world was switched by that build, redo the move on a copy of the
// backup written just before the switch, and apply the fair result to the nations as they are now: legacy pieces, the old size count, and conserved development.
function map3Repair() { if (!S.map3 || S.map3FixV1 || !PROV3) return null; S.map3FixV1 = Date.now(); let used = null;
  try { const fl = fs.readdirSync(BACKUP_DIR).filter(f => /^before-real-map-\d+\.json\.gz$/.test(f)).map(f => ({ f, t: +f.match(/\d+/)[0] })).filter(x => x.t <= S.map3 + 60e3).sort((a, b) => b.t - a.t); if (!fl.length) { logErr('map3Repair: no backup from before the switch'); return null; }
    used = fl[0].f; const B = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(BACKUP_DIR, used))).toString()); const docs = {}; for (const [k, n] of Object.entries(B.docs || {})) if (k.startsWith('nations/') && n) docs[k.slice(8)] = n;
    map3Move(docs); let fixed = 0, legacy = 0;
    for (const [u, f] of Object.entries(docs)) { const n = S.docs['nations/' + u]; if (!n || !n.hexes) continue;
      n.sizeExtra = f.sizeExtra || 0; delete n.mapAdj; delete n.admSince; delete n.overSince;
      const sp = {}; for (const h of Object.keys(f.split || {})) if (n.hexes[h] != null && +h !== +n.cap) { sp[h] = n.hexes[h]; legacy++; } if (Object.keys(sp).length) n.split = sp; else delete n.split;
      const dev = {}; for (const [h, l] of Object.entries(f.dev || {})) if (n.hexes[h] != null) dev[h] = l; for (const [h, l] of Object.entries(n.dev || {})) if (n.hexes[h] != null && f.hexes && f.hexes[h] == null) dev[h] = l; /* land taken since the switch keeps its level */ n.dev = dev; fixed++; }
    persist(true); console.log(`Real-border map repaired from ${used}: ${fixed} nations, ${legacy} legacy pieces.`); try { audit('System', 'Real-border map repaired', `${fixed} nations, ${legacy} legacy pieces, from ${used}`); } catch (e) {}
    return { fixed, legacy }; } catch (e) { logErr('map3Repair: ' + (e.stack || e)); return null; } }
// COMPENSATION (Dec 5): real provinces are bigger in some places, so some nations ended up with fewer provinces (and, where a province can hold at most 4 levels,
// fewer development levels) for the same land. Each such nation is paid once: what settling the lost provinces cost at its old size, and what the lost
// development levels cost to build at today's prices. Worked out from the backup written just before the switch.
function map3Comp() { if (!S.map3 || S.map3CompV1 || !PROV3) return null; S.map3CompV1 = Date.now(); const paid = [];
  try { const fl = fs.readdirSync(BACKUP_DIR).filter(f => /^before-real-map-\d+\.json\.gz$/.test(f)).map(f => ({ f, t: +f.match(/\d+/)[0] })).filter(x => x.t <= S.map3 + 60e3).sort((a, b) => b.t - a.t); if (!fl.length) return null;
    const B = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(BACKUP_DIR, fl[0].f))).toString()), before = {}, docs = {}; for (const [k, n] of Object.entries(B.docs || {})) if (k.startsWith('nations/') && n) { const u = k.slice(8); before[u] = { n: Object.keys(n.hexes || {}).length, dev: Object.values(n.dev || {}).reduce((s, x) => s + (x || 0), 0) }; docs[u] = JSON.parse(JSON.stringify(n)); }
    map3Move(docs); const W = mkWorld();
    for (const [u, f] of Object.entries(docs)) { const n = W.A[u], b = before[u]; if (!n || !b || n.ai || BOTS.isBot(u)) continue; const nowN = Object.keys(f.hexes || {}).length, nowDev = Object.values(f.dev || {}).reduce((s, x) => s + (x || 0), 0);
      const lostP = Math.max(0, b.n - nowN), lostD = Math.max(0, b.dev - nowDev); if (!lostP && !lostD) continue;
      let cash = 0; for (let k = nowN + 1; k <= b.n; k++) cash += Math.round(8e4 * Math.pow(k, 1.35)); let dc = 0; try { dc = core.devCost(W, u, 3).cash; } catch (e) { dc = 5e6; } cash += lostD * dc; if (lostP) { try { cash += Math.round(Math.max(0, core.taxIncome(W, u)) * 6); } catch (e) {} } /* plus an hour of tax income for the trouble */ cash = Math.round(cash / 1e5) * 1e5; if (cash <= 0) continue;
      n.cash = (n.cash || 0) + cash; W.changed.add(u); paid.push({ u, name: n.name, lostP, lostD, cash });
      addNote(u, 'economy', `🗺 Map compensation: the switch to real borders left you ${lostP ? `${lostP} fewer province${lostP > 1 ? 's' : ''}` : ''}${lostP && lostD ? ' and ' : ''}${lostD ? `${lostD} fewer development level${lostD > 1 ? 's' : ''}` : ''} for the same land, so ${WP.money(cash)} has been paid into your treasury. Your land itself did not shrink: real provinces are bigger where you are, and a bigger province now produces more (up to double).`); }
    commit(W); persist(true); if (paid.length) { try { audit('System', 'Map compensation paid', paid.map(p => `${p.name}: ${WP.moneyS(p.cash)} (−${p.lostP} provinces, −${p.lostD} dev)`).join('; ')); } catch (e) {} console.log(`Map compensation paid to ${paid.length} nations.`); } return paid; } catch (e) { logErr('map3Comp: ' + (e.stack || e)); return null; } }
// DEPOSITS (Dec 5): the switch handed each new province to whoever held most of its area, so a nation that held a real deposit's province could lose the deposit
// to a neighbour or to empty land. Each deposit now goes back to the nation that held it just before the switch, if it still exists: free land is simply returned;
// if another nation got it only through the switch it is returned too, unless it is that nation's capital, in which case the old holder is paid for it instead.
function map3DepFix() { if (!S.map3 || !PROV3) return null; const doDep = !S.map3DepV1, doOp = !S.map3OpV1; if (!doDep && !doOp) return null; S.map3DepV1 = S.map3DepV1 || Date.now(); S.map3OpV1 = Date.now(); const out = [];
  try { const fl = fs.readdirSync(BACKUP_DIR).filter(f => /^before-real-map-\d+\.json\.gz$/.test(f)).map(f => ({ f, t: +f.match(/\d+/)[0] })).filter(x => x.t <= S.map3 + 60e3).sort((a, b) => b.t - a.t); if (!fl.length) return null;
    const B = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(BACKUP_DIR, fl[0].f))).toString()), oldOwn = {}; for (const [k, n] of Object.entries(B.docs || {})) if (k.startsWith('nations/') && n && n.hexes) for (const [h, t] of Object.entries(n.hexes)) if (oldOwn[h] == null || t > oldOwn[h][1]) oldOwn[h] = [k.slice(8), t];
    const docs = {}; for (const [k, n] of Object.entries(B.docs || {})) if (k.startsWith('nations/') && n) docs[k.slice(8)] = JSON.parse(JSON.stringify(n)); map3Move(docs); const atSwitch = {}; for (const [u, n] of Object.entries(docs)) for (const h of Object.keys(n.hexes || {})) atSwitch[h] = u;
    const c2 = mkCore(PROV2); c2.depMap(); core.depMap(); const W = mkWorld(), usedTo = new Set();
    if (doDep) for (const D2 of c2.DEPOS) { const D3 = core.DEPOS.find(x => x.k === D2.k); if (!D3 || D2.h == null || D3.h == null) continue; const was = oldOwn[D2.h] && oldOwn[D2.h][0], wn = was && W.A[was]; if (!wn) continue;
      const cur = core.owner(W, D3.h); if (cur === was) continue; const cn = cur && W.A[cur], gotBySwitch = !!cn && atSwitch[D3.h] === cur;
      if (cur && !gotBySwitch) continue; // won in a fight since the switch: it stays where it is
      if (!cur || (cur && cn.cap !== D3.h)) { if (cur) { delete cn.hexes[D3.h]; if (cn.dev) delete cn.dev[D3.h]; if (cn.split) delete cn.split[D3.h]; W.changed.add(cur); addNote(cur, 'event', `🗺 ${core.pname(D3.h)} holds the ${D2.n}, which ${wn.name} held before the map changed, so it was returned to them.`); }
        wn.hexes = { ...wn.hexes, [D3.h]: (B.docs['nations/' + was].hexes || {})[D2.h] || Date.now() }; W.changed.add(was); addNote(was, 'event', `🗺 The ${D2.n} you held before the map changed is yours again: ${core.pname(D3.h)} has been returned to you.`); out.push(`${D2.n} → ${wn.name}`); }
      else if ((() => { // the deposit sits in the other nation's capital: move that capital to the nearest free land province, then hand the deposit back
          const dep = new Set(core.DEPOS.map(x => x.h)), seen = new Set([D3.h]), q = [D3.h]; let to = null;
          while (q.length && to == null) { const h = q.shift(); for (const j of (PROV3.p[h] && PROV3.p[h].j) || []) { if (seen.has(j)) continue; seen.add(j); const p = PROV3.p[j]; if (!p || p.t === 'A') continue; if (!core.owner(W, j) && !dep.has(j) && !usedTo.has(j)) { to = j; break; } q.push(j); } }
          if (to == null) return false; usedTo.add(to); const old = D3.h, cname = core.pname(old);
          cn.hexes = { ...cn.hexes, [to]: cn.hexes[old] || Date.now() }; delete cn.hexes[old];
          for (const f of ['dev', 'split']) if (cn[f] && cn[f][old] != null) { cn[f][to] = cn[f][old]; delete cn[f][old]; }
          cn.cap = to; W.changed.add(cur); addNote(cur, 'event', `🗺 Your capital stood on the ${D2.n}, which ${wn.name} held before the map changed, so it has moved to ${core.pname(to)}, with all its development. ${cname} has been returned to ${wn.name}.`);
          wn.hexes = { ...wn.hexes, [old]: (B.docs['nations/' + was].hexes || {})[D2.h] || Date.now() }; W.changed.add(was); addNote(was, 'event', `🗺 The ${D2.n} you held before the map changed is yours again: ${cname} has been returned to you.`);
          out.push(`${D2.n} → ${wn.name} (${cn.name}'s capital moved to ${core.pname(to)})`); return true; })()) {}
      else { let inc = 0; try { inc = Math.max(0, core.taxIncome(W, was)) * 144; } catch (e) {} const cr = D2.crit && core.CRIT[D2.crit], sh = cr ? (cr.gdp || 0) + (cr.goods || 0) + (cr.def || 0) : .02; /* three days of what the deposit's bonus was worth */ const cash = Math.round(Math.max(5e7, inc * sh * 3) / 1e5) * 1e5; wn.cash = (wn.cash || 0) + cash; W.changed.add(was); addNote(was, 'economy', `🗺 The ${D2.n} you held before the map changed now lies in ${cn.name}'s capital, ${core.pname(D3.h)}, which cannot be moved, so you were paid ${WP.money(cash)} for it.`); out.push(`${D2.n}: ${wn.name} paid ${WP.moneyS(cash)}`); } }
    // OUTPOSTS: an outpost whose province ended up as empty land (the province around it was mostly unclaimed) goes back to its owner, with its level.
    const M3 = map3M(); W.OWN = core.computeOwn ? core.computeOwn(W.A) : W.OWN;
    for (const [u, bn] of Object.entries(B.docs || {})) { if (!u.startsWith('nations/') || !bn || !bn.outposts) continue; const id = u.slice(8), n = W.A[id]; if (!n) continue;
      for (const h2 of Object.keys(bn.outposts)) { const succ = ((M3.old2new || {})[h2] || []).map(x => +x[0]); if (!succ.length || succ.some(i => n.outposts && n.outposts[i])) continue;
        if (Object.keys(n.outposts || {}).length >= ((core.OUTPOST && core.OUTPOST.max) || 4)) continue; const to = succ.find(i => !core.owner(W, i) && !usedTo.has(i)); if (to == null) continue; usedTo.add(to);
        n.hexes = { ...n.hexes, [to]: (bn.hexes || {})[h2] || Date.now() }; n.outposts = { ...(n.outposts || {}), [to]: bn.outposts[h2] }; const lv = (bn.opl && !Array.isArray(bn.opl) && bn.opl[h2]) || 1; if (lv > 1) n.opl = { ...(n.opl || {}), [to]: lv };
        W.OWN = core.computeOwn ? core.computeOwn(W.A) : W.OWN; W.changed.add(id); addNote(id, 'event', `🗺 Your outpost in ${PROV2.p[h2] ? PROV2.p[h2].n : 'the old map'} was lost when the map changed. It has been rebuilt in ${core.pname(to)}${lv > 1 ? ` at level ${lv}` : ''}, and the province is yours again.`); out.push(`outpost → ${n.name} in ${core.pname(to)}`); } }
    W.OWN = core.computeOwn ? core.computeOwn(W.A) : W.OWN; commit(W); persist(true); if (out.length) { try { audit('System', 'Deposits and outposts returned after the map change', out.join('; ')); } catch (e) {} console.log('Map fixes: ' + out.join('; ')); } return out; } catch (e) { logErr('map3DepFix: ' + (e.stack || e)); return null; } }
setTimeout(() => { try { const r1 = map3Repair(), r2 = map3Comp(), r3 = map3DepFix(); if (r3 && r3.length) { SW = null; publicCache = null; } if (r1 || (r2 && r2.length)) { SW = null; publicCache = null; for (const k of Object.keys(S.docs)) if (k.startsWith('nations/')) try { sendNation(k.slice(8)); } catch (e) {} } if (r2 && r2.length) systemMessage(`🗺 Map compensation: ${r2.length} nations that ended up with fewer provinces or development levels after the switch to real borders have been paid back what settling and developing them cost. Your land did not shrink: real provinces are bigger in places, and bigger provinces now produce more.`); } catch (e) { logErr('map3 fix-ups: ' + e.message); } }, 3000);
// switch the running game to the real-border map: only with the real world loaded and no Chaos world running, and never without a backup
function map3Switch(why) {
  if (S.map3 || !PROV3) return false; if (S.fresh || (S.chaos && S.chaos.on)) return false;
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); fs.writeFileSync(path.join(BACKUP_DIR, `before-real-map-${Date.now()}.json.gz`), zlib.gzipSync(JSON.stringify(S))); } catch (e) { logErr('Could not write the backup before the real-border map: ' + e.message); return false; }
  const docs = {}; for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n) docs[k.slice(8)] = n;
  const was = {}; for (const [u, n] of Object.entries(docs)) was[u] = Object.keys(n.hexes || {}).length;
  const r = map3Move(docs); map3World();
  PROV = PROV3; core = mkCore(PROV3); BOTS = makeBots(core, WP, rng); S.map3 = Date.now(); S.map3FixV1 = S.map3; setTimeout(() => { try { map3DepFix(); const r2 = map3Comp(); if (r2 && r2.length) systemMessage(`🗺 Map compensation: ${r2.length} nations that ended up with fewer provinces or development levels were paid back what settling and developing them cost.`); } catch (e) {} }, 2000);
  try { SW = null; publicCache = null; } catch (e) {} try { labStop(); } catch (e) {} persist(true);
  for (const [u, n] of Object.entries(docs)) { if (n.ai || BOTS.isBot(u)) continue; try { addNote(u, 'event', `🗺 The world now uses real borders. Your land was moved across: you held ${was[u] || 0} provinces on the old map and hold ${r.per[u] || 0} on the new one, each following a real state, province or region border. Your capital, development, outposts and specialties came with you, and any extra provinces are legacy pieces, so your administration and upkeep did not go up.`); } catch (e) {} }
  try { audit('System', 'The real-border map is live', `${PROV2.p.length} → ${PROV3.p.length} provinces (${why}). ${r.moved} nations moved.`); } catch (e) {}
  try { systemMessage(`🗺 The world map now follows real borders: ${PROV3.p.length.toLocaleString('en-US')} provinces, each a real state, province or region with its real name. Everyone's land, capital, development and outposts were moved across.`); } catch (e) {}
  setTimeout(() => { try { broadcast('config', effCfg()); broadcast('reload', { t: Date.now() }); } catch (e) {} }, 400);
  return true; }
const rid = () => Date.now().toString(36) + crypto.randomBytes(4).toString('hex');

// ---------- passwords ----------
function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) { return { salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') }; }
const tokHash = t => crypto.createHash('sha256').update(t).digest('hex');
const DUMMY_PW = hashPw('dummy-password-for-timing');
function checkPw(pw, u) { return crypto.timingSafeEqual(crypto.scryptSync(pw, u.salt, 64), Buffer.from(u.hash, 'hex')); }
const inviteCode = id => crypto.createHash('sha256').update('inv:' + id + S.adminPath).digest('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 7);
const byInvite = code => typeof code === 'string' && /^[A-Za-z0-9]{7}$/.test(code) ? Object.keys(S.users).find(id => inviteCode(id) === code) : null;
const findByEmail = email => Object.entries(S.users).find(([, u]) => u.email === email);

// ---------- command line tools ----------
const [, , cmd, a1, a2] = process.argv;
if (cmd === 'reset-password') {
  const f = findByEmail((a1 || '').toLowerCase());
  if (!f || !a2 || a2.length < 8) { console.log('Usage: node server.js reset-password <email> <new password (8+ chars)>'); process.exit(1); }
  Object.assign(f[1], hashPw(a2)); for (const [t, s] of Object.entries(S.sessions)) if (s.uid === f[0]) delete S.sessions[t];
  persist(true); console.log('Password reset for', a1); process.exit(0);
}
if (cmd === 'make-admin' || cmd === 'remove-admin') {
  const f = findByEmail((a1 || '').toLowerCase());
  if (!f) { console.log(`Usage: node server.js ${cmd} <email>`); process.exit(1); }
  f[1].admin = cmd === 'make-admin'; persist(true); console.log('Done:', a1); process.exit(0);
}
if (cmd === 'list-users') { for (const [id, u] of Object.entries(S.users)) console.log(id, u.email, u.name, u.admin ? '(admin)' : '', u.banned ? '(banned)' : ''); process.exit(0); }
if (cmd === 'admin-link') { console.log('Admin page:', S.adminPath); process.exit(0); }

// ---------- static files ----------
const STATIC = {};
// files are compressed quickly at start-up so the server answers within a second of a deploy; the smallest versions are made in the background a few seconds later.
// images and fonts are already compressed, so they are sent as they are.
const PACKED = /^(image\/(png|jpeg|webp)|font\/)/, SLOWZ = [];
function slowZip() { const f = SLOWZ.shift(); if (!f) return; zlib.brotliCompress(f.buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: f.buf.length } }, (e, br) => { if (!e && br.length < f.br.length) f.br = br; zlib.gzip(f.buf, { level: 9 }, (e2, gz) => { if (!e2 && gz.length < f.gz.length) f.gz = gz; setImmediate(slowZip); }); }); }
setTimeout(slowZip, 3000).unref();
function loadFile(file, type, cache) { const buf = fs.readFileSync(path.join(__dirname, 'public', file)); const packed = PACKED.test(type); const o = { type, buf, gz: packed ? null : zlib.gzipSync(buf, { level: 6 }), br: packed ? null : zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }), etag: '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"', cache }; if (!packed) SLOWZ.push(o); return o; }
const HTML = 'text/html; charset=utf-8', JS = 'text/javascript; charset=utf-8';
const GAME = loadFile('index.html', HTML, 'no-cache'), LANDING = loadFile('landing.html', HTML, 'no-cache');
STATIC['/hof'] = loadFile('hof.html', HTML, 'no-cache'); STATIC['/donate'] = loadFile('donate.html', HTML, 'no-cache'); STATIC['/updates'] = loadFile('updates.html', HTML, 'no-cache'); STATIC['/dev'] = loadFile('dev.html', HTML, 'no-cache'); STATIC['/play'] = GAME; STATIC['/terms'] = loadFile('terms.html', HTML, 'no-cache'); STATIC['/privacy'] = loadFile('privacy.html', HTML, 'no-cache'); STATIC['/fair'] = loadFile('fair.html', HTML, 'no-cache'); STATIC['/faq'] = loadFile('faq.html', HTML, 'no-cache'); STATIC['/reserve'] = loadFile('reserve.html', HTML, 'no-cache');
STATIC['/vendor/d3.min.js'] = loadFile('vendor/d3.min.js', JS, 'public, max-age=604800');
STATIC['/core.js'] = loadFile('core.js', JS, 'no-cache'); STATIC['/scenarios.js'] = loadFile('scenarios.js', JS, 'no-cache');
STATIC['/sw.js'] = loadFile('sw.js', JS, 'no-cache');
STATIC['/landing-land.js'] = loadFile('landing-land.js', JS, 'public, max-age=604800');
STATIC['/prov.js'] = loadFile('prov.js', JS, 'public, max-age=31536000, immutable'); STATIC['/prov2.js'] = loadFile('prov2.js', JS, 'public, max-age=31536000, immutable'); try { STATIC['/prov3.js'] = loadFile('prov3.js', JS, 'public, max-age=31536000, immutable'); } catch (e) {} const GAME2 = loadFile('index2.html', HTML, 'no-cache'); let GAME3 = null; try { GAME3 = loadFile('index3.html', HTML, 'no-cache'); } catch (e) {} const gameFile = () => S.map3 && GAME3 ? GAME3 : S.map2 ? GAME2 : GAME; // index2.html is index.html loading the bigger map // the URL carries a version number, so browsers keep it until the map changes
STATIC['/og.jpg'] = loadFile('og.jpg', 'image/jpeg', 'public, max-age=604800');
// the new-player tutorial video: served with byte ranges, which phones (Safari especially) need to play a video
const TUTV = (() => { try { const buf = fs.readFileSync(path.join(__dirname, 'public', 'tutorial.mp4')); return { buf, etag: '"t' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"' }; } catch (e) { return null; } })();
function serveVideo(req, res) { const v = TUTV, n = v.buf.length, h = { ...secHeaders(req), 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', ETag: v.etag };
  if (req.headers['if-none-match'] === v.etag) { res.writeHead(304, h); return res.end(); }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); if (!m) { res.writeHead(200, { ...h, 'Content-Length': n }); return res.end(v.buf); }
  let a = m[1] === '' ? Math.max(0, n - (+m[2] || 0)) : +m[1], b = m[1] !== '' && m[2] !== '' ? Math.min(+m[2], n - 1) : n - 1;
  if (!(a <= b) || a >= n) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${n}` }); return res.end(); }
  res.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }); res.end(v.buf.subarray(a, b + 1)); }
for (const f of ['banner-240x100.png', 'banner-468x60.png', 'banner-728x90.png']) STATIC['/' + f] = loadFile(f, 'image/png', 'public, max-age=86400'); // banners for voting and link sites
for (const f of ['inter-latin.woff2', 'inter-latin-ext.woff2', 'cinzel-700.woff2', 'jbmono-500.woff2']) STATIC['/fonts/' + f] = loadFile('fonts/' + f, 'font/woff2', 'public, max-age=31536000, immutable');
STATIC['/fonts/fonts.css'] = loadFile('fonts/fonts.css', 'text/css; charset=utf-8', 'public, max-age=86400');
STATIC['/robots.txt'] = { type: 'text/plain; charset=utf-8', buf: Buffer.from('User-agent: *\nAllow: /$\nAllow: /faq\nAllow: /n/\nAllow: /terms\nAllow: /privacy\nAllow: /sitemap.xml\nDisallow: /\n\nSitemap: ' + (process.env.SITE_URL || 'https://worldpowersgame.com').replace(/\/$/, '') + '/sitemap.xml\n'), cache: 'public, max-age=86400' };
Object.assign(STATIC['/robots.txt'], { gz: zlib.gzipSync(STATIC['/robots.txt'].buf), br: zlib.brotliCompressSync(STATIC['/robots.txt'].buf), etag: '"robots3"' });
const NOTFOUND = loadFile('404.html', HTML, 'no-cache');
STATIC['/manifest.webmanifest'] = loadFile('manifest.webmanifest', 'application/manifest+json', 'no-cache');
STATIC['/icon.svg'] = loadFile('icon.svg', 'image/svg+xml', 'public, max-age=604800');
const ADMIN_HTML = { ...loadFile('admin.html', HTML, 'no-store') };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://www.googletagmanager.com https://www.google.com https://www.google.ca https://googleads.g.doubleclick.net https://www.googleadservices.com https://media.giphy.com https://*.giphy.com https://media.tenor.com https://*.tenor.com https://i.imgur.com https://i.redd.it; connect-src 'self' https://www.google.com https://www.googletagmanager.com https://googleads.g.doubleclick.net https://www.googleadservices.com https://*.google-analytics.com https://*.analytics.google.com; worker-src 'self'; frame-src 'self' https://td.doubleclick.net https://www.googletagmanager.com; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";
function secHeaders(req) {
  const h = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()' /* Dec 12: microphone allowed on our own pages for chat voice messages (the browser still asks the player first) */ };
  if (isHttps(req)) h['Strict-Transport-Security'] = 'max-age=31536000';
  return h;
}
function serveStatic(req, res, f) {
  const h = { ...secHeaders(req), 'Content-Type': f.type, 'Cache-Control': f.cache, ETag: f.etag, Vary: 'Accept-Encoding, Cookie' };
  if (f.type.startsWith('text/html')) h['Content-Security-Policy'] = CSP;
  if (f === STATIC['/sw.js']) h['Service-Worker-Allowed'] = '/';
  if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, h); return res.end(); }
  const ae = req.headers['accept-encoding'] || '';
  if (f.br && /\bbr\b/.test(ae)) { res.writeHead(200, { ...h, 'Content-Encoding': 'br' }); return res.end(f.br); }
  if (f.gz && /\bgzip\b/.test(ae)) { res.writeHead(200, { ...h, 'Content-Encoding': 'gzip' }); return res.end(f.gz); }
  res.writeHead(200, h); res.end(f.buf);
}
// public nation pages: worldpowersgame.com/n/zeiro-kingdom
const slugify = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const escH = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function nationPage(req, res, slug) {
  slug = String(slug || '').toLowerCase().replace(/\/$/, ''); if (!/^[a-z0-9-]{1,60}$/.test(slug)) return notFound(req, res);
  const W = mkWorld(); const id = Object.keys(W.A).find(u => slugify(W.A[u].name) === slug); if (!id) return notFound(req, res);
  const n = W.A[id], ids = Object.keys(W.A).sort((a, b) => core.score(W, b) - core.score(W, a)), place = ids.indexOf(id) + 1;
  const rank = core.rankName(n), gov = (WP.GOV[n.gov] || {}).n || '';
  const allies = core.allies(W, id).map(v => W.A[v].name), wars = core.wars(W, id).map(v => W.A[v].name);
  const news = (n.out || []).filter(e => e.type === 'news').slice(0, 8);
  const desc = `${n.name} — #${place} of ${ids.length} nations in World Powers. ${rank}, ${gov}, ${core.hexesOf(W, id).length} provinces, GDP ${WP.moneyS(n.gdp || 0)}.${n.ai ? ' An AI nation.' : ''}`;
  const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escH(n.name)} — World Powers</title><link rel="icon" href="/icon.svg">
<meta name="description" content="${escH(desc)}"><meta property="og:type" content="website"><meta property="og:title" content="${escH(n.name)} — World Powers"><meta property="og:description" content="${escH(desc)}"><meta property="og:image" content="https://worldpowersgame.com/og.jpg"><meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/fonts/fonts.css">
<style>body{margin:0;background:#06090d;color:#e6edf3;font:16px/1.6 Inter,system-ui,sans-serif}.w{max-width:820px;margin:0 auto;padding:28px 20px 70px}a{color:#d4a64a}.top{display:flex;justify-content:space-between;align-items:center}.logo{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.22em;font-size:14px;color:#e6edf3;text-decoration:none}.logo i{width:26px;height:26px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#4c7ca5,#0d2236 70%)}.play{background:#d4a64a;color:#111;padding:9px 18px;border-radius:8px;font-weight:600;text-decoration:none;font-size:14px}
.hero{margin:34px 0 20px;display:flex;align-items:center;gap:16px}.flagsvg svg{display:block;border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.5)}.flag{width:54px;height:54px;border-radius:12px;flex:none}h1{margin:0;font-size:34px;line-height:1.1}.sub{color:#8b98a5}.tag{font-size:11px;border:1px solid #2a3542;border-radius:4px;padding:1px 6px;margin-left:8px;color:#8b98a5;vertical-align:middle}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin:18px 0}.grid div{background:#0c1218;border:1px solid #1e2833;border-radius:10px;padding:12px}.grid span{display:block;color:#8b98a5;font-size:11px;text-transform:uppercase;letter-spacing:.08em}.grid b{font-size:18px}
h2{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#d4a64a;margin:30px 0 8px}ul{padding-left:18px;color:#c5ced8}.cta{margin-top:36px;padding:22px;border:1px solid #2a3542;border-radius:12px;text-align:center;background:#0c1218}</style></head>
<body><div class="w"><div class="top"><a class="logo" href="/"><i></i>WORLD POWERS</a><a class="play" href="/play">Play free</a></div>
<div class="hero">${n.flag ? `<div class="flagsvg">${WP.flagSVG(n.flag, 81, 54)}</div>` : `<div class="flag" style="background:${escH(n.color)}"></div>`}<div><h1>${escH(n.name)}${n.ai ? '<span class="tag">AI</span>' : ''}${n.nuke ? '<span class="tag">☢ Nuclear power</span>' : ''}</h1><div class="sub">${escH(rank)} · ${escH(gov)}${n.ai ? ' · AI nation' : ''} · #${place} in the world</div>${n.motto ? `<div class="sub" style="font-style:italic;margin-top:2px">“${escH(n.motto)}”</div>` : ''}</div></div>
<div class="grid">${row('Provinces', core.hexesOf(W, id).length)}${row('GDP', WP.moneyS(n.gdp || 0))}${row('Population', WP.num(Math.round(n.pop)))}${row('Army', WP.num(n.troops || 0))}${row('Navy / Air', `${n.ships || 0} / ${n.air || 0}`)}${row('Tech level', n.tech || 0)}${row('Approval', Math.round(n.approval) + '%')}${row('Founded', new Date(n.created).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}</div>
${Object.keys(n.wonders || {}).length ? `<h2>Wonders of the world</h2><p>${Object.keys(n.wonders).map(k => '🏛 ' + escH(WP.WONDERS[k].n)).join(' · ')}</p>` : ''}${(n.laws || []).length ? `<h2>Laws in force</h2><p>${n.laws.map(k => escH((WP.LAWS[k] || {}).n || k)).join(' · ')}</p>` : ''}${Object.keys(n.ach || {}).length ? `<h2>Achievements</h2><p>${Object.keys(n.ach).filter(k => WP.ACH[k]).map(k => '🏅 ' + escH(WP.ACH[k][0])).join(' · ')}</p>` : ''}
${allies.length ? `<h2>Allies</h2><p>${allies.map(escH).join(', ')}</p>` : ''}${wars.length ? `<h2>At war with</h2><p>${wars.map(escH).join(', ')}</p>` : ''}
${news.length ? `<h2>Recent history</h2><ul>${news.map(e => `<li>${escH(e.x)}</li>`).join('')}</ul>` : ''}
<div class="cta"><b style="font-size:20px">Build your own nation</b><p class="sub" style="margin:6px 0 16px">A free real-time strategy game played with everyone at once.</p><a class="play" href="/play#signup">Found your nation — free</a></div></div></body></html>`;
  const buf = Buffer.from(html); res.writeHead(200, { ...secHeaders(req), 'Content-Type': HTML, 'Content-Security-Policy': CSP, 'Cache-Control': 'public, max-age=60' }); res.end(buf);
}
function notFound(req, res) { const h = { ...secHeaders(req), 'Content-Type': HTML, 'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache' }; if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(404, { ...h, 'Content-Encoding': 'gzip' }); return res.end(NOTFOUND.gz); } res.writeHead(404, h); res.end(NOTFOUND.buf); }

// ---------- helpers ----------
// A co-admin's read-only look at the owner's tabs (Dec 3): everything the owner sees except the Players tab, with e-mail addresses and network addresses taken out of whatever is sent.
const CO_HIDE = new Set(['email', 'ip', 'ips', 'ua', 'adminPath', 'pass', 'pw', 'hash', 'salt', 'token']);
function coScrub(o, d = 0) { if (d > 40 || o == null) return o; if (typeof o === 'string') return o.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[hidden]').replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '[hidden]'); if (Array.isArray(o)) return o.map(v => coScrub(v, d + 1)); if (typeof o !== 'object') return o;
  const out = {}; for (const k of Object.keys(o)) { if (CO_HIDE.has(k)) continue; out[k] = coScrub(o[k], d + 1); } return out; }
const CO_STRIP = { // Dec 3: a co-admin is also a player, so anything that would help them in the game is blanked: other players' money, and the timing of things that have not happened yet
  overview: ['audit', 'nextEvent', 'schedule', 'nukes', 'crisisPanel.next', 'campPanel.next', 'bossPanel.settings.target', 'bossPanel.targets', 'blocsAdmin.*.bank', 'gamesPanel.games.inv', 'gamesPanel.games.spent'],
  econ: ['econ.top'], sx: ['holders', 'tape', 'next'], casino: ['players', 'big', 'recent', 'tourBack.out'], poker: ['top'], market: ['imp'], blocs: ['blocs.*.bank'], exscn: ['list'] };
function coStrip(o, path) { if (!o || typeof o !== 'object') return; const k = path[0]; if (k === '*') { for (const x of Array.isArray(o) ? o : Object.values(o)) coStrip(x, path.slice(1)); return; } if (!(k in o)) return;
  if (path.length > 1) return coStrip(o[k], path.slice(1)); const v = o[k]; o[k] = Array.isArray(v) ? [] : typeof v === 'number' ? 0 : typeof v === 'string' ? '' : v && typeof v === 'object' ? {} : v; }
function coPlayers() { return Object.entries(S.users).filter(([, u]) => !u.guest || S.docs['nations/' + u]).map(([id, u]) => { const n = S.docs['nations/' + id]; return { id, name: u.name, guest: !!u.guest, admin: !!u.admin, coadmin: !!u.coadmin, banned: !!u.banned, mutedUntil: u.mutedUntil || 0, created: u.created, lastSeen: (S.meta[id] || {}).lastSeen || 0, nation: n ? { name: n.name, color: n.color } : null }; }); }
function send(res, code, obj, headers = {}) { if (res && res._co && obj && typeof obj === 'object') { try { obj = coScrub(JSON.parse(JSON.stringify(obj))); { const act = String((res.req && res.req.url) || '').split('?')[0].replace('/api/admin/', '').split('/')[0]; for (const path of CO_STRIP[act] || []) coStrip(obj, path.split('.')); } if (res._co === 'overview') { obj.role = 'coadmin'; obj.players = coPlayers(); obj.hd = 0; } } catch (e) { obj = { error: 'Could not prepare that view.' }; code = 500; } } res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }); res.end(JSON.stringify(obj)); }
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    let big = false;
    req.on('data', c => { size += c.length; if (size > limit) { big = true; chunks.length = 0; if (size > limit * 16) req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (big) return reject(Object.assign(new Error('That is too long.'), { status: 413 })); try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; resolve(v); } catch (e) { reject(Object.assign(new Error('Bad request.'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function cookies(req) { const out = {}; for (const p of (req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) {} } } return out; }
const isHttps = req => req.socket.encrypted || (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
const sessionCookie = (req, token, maxAge) => `wp_s=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
// Railway's edge strips any X-Forwarded-For the browser sent and puts the real client address first (per Railway support); the
// rightmost entries can be Railway/CDN hops shared by many players, so they must not be used for rate limits
const ipOf = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
// ---------- blocked networks: addresses the admin has shut out of the whole site ("1.2.3.4", or "1.2.3.*" for a whole range) ----------
S.ipBans = Array.isArray(S.ipBans) ? S.ipBans : [];
const ipNorm = ip => String(ip || '').trim().replace(/^::ffff:/i, '').toLowerCase();
const ipMatch = (ip, pat) => { ip = ipNorm(ip); pat = ipNorm(pat); return pat.endsWith('*') ? ip.startsWith(pat.slice(0, -1)) : ip === pat; };
const ipBlocked = ip => !!ip && S.ipBans.some(x => ipMatch(ip, x.ip));
const BLOCK_PAGE = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>World Powers</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#090d12;color:#c5ced8;font:16px system-ui,sans-serif;text-align:center;padding:24px"><div><h1 style="font-size:22px;color:#e6edf3">Access blocked</h1><p>Access to World Powers from your network has been blocked by the administrators.</p></div></body></html>';
function sameOrigin(req) { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch (e) { return false; } }
function auth(req) {
  const t = cookies(req).wp_s; if (!t || !/^[a-f0-9]{64}$/.test(t)) return null;
  const k = tokHash(t); let s = S.sessions[k];
  if (!s && S.sessions[t]) { s = S.sessions[t]; delete S.sessions[t]; S.sessions[k] = s; persist(); } // upgrade a session created before tokens were hashed
  if (!s) return null;
  if (s.exp < Date.now()) { delete S.sessions[k]; persist(); return null; }
  const u = S.users[s.uid]; if (!u || u.banned) return null;
  return { id: s.uid, ...u, token: t };
}
function newSession(uid) { for (const [t, s] of Object.entries(S.sessions)) if (s.exp < Date.now()) delete S.sessions[t]; const token = crypto.randomBytes(32).toString('hex'); S.sessions[tokHash(token)] = { uid, exp: Date.now() + SESSION_DAYS * 864e5 }; persist(); return token; }
const pub = u => ({ id: u.id, name: u.name, email: u.email, guest: !!u.guest, admin: !!u.admin, coadmin: !u.admin && !!u.coadmin, ...(u.admin ? { incog: !!u.incog } : {}), ...(u.admin || u.coadmin ? { adminPath: S.adminPath } : {}) });
function meta(uid) { return S.meta[uid] || (S.meta[uid] = { ips: [], lastSeen: 0 }); }
const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
function stat(key, uid) { const d = S.stats[today()] || (S.stats[today()] = { active: [], signups: 0, cmds: 0, chat: 0, mail: 0, nations: 0 }); if (key === 'active') { if (!d.active.includes(uid)) d.active.push(uid); } else d[key] = (d[key] || 0) + 1; }
function touch(uid, req) { const m = meta(uid); try { const now_ = Date.now(), gap = now_ - (m.lastSeen || 0); if (m.lastSeen && gap > 0 && gap < 5 * 60e3) { const d_ = today(now_); m.act = m.act || {}; m.act[d_] = Math.round(((m.act[d_] || 0) + gap / 60e3) * 10) / 10; const ks = Object.keys(m.act).sort(); if (ks.length > 14) for (const k of ks.slice(0, ks.length - 14)) delete m.act[k]; } } catch (e) {} /* minutes played per day (for nation fundamentals) */ if (m.lastSeen && Date.now() - m.lastSeen > 30 * 60e3) m.prevSeen = m.lastSeen; m.lastSeen = Date.now(); stat('active', uid); if (S.docs['nations/' + uid] && S.docs['nations/' + uid].idle) idleBack(uid); const ip = req && ipOf(req); if (ip && !m.ips.includes(ip)) { m.ips.unshift(ip); m.ips = m.ips.slice(0, 8); persist(); } }
// co-admins: helpers the owner (a full admin) can add from the admin page. They can moderate but never touch the
// world's history, money, settings or accounts, and everything they do is recorded in a log only the owner can read.
const COADMIN_OK = new Set(['overview', 'player', 'ipbans', 'ipblock', 'ipunblock', 'ban', 'unban', 'mute', 'kick', 'clear-chat', 'clear-user-chat', 'report-done', 'bug-done', 'announce', 'poll', 'bug-img', 'finale-preview', 'scriptcheck', 'cheatreview', 'hcrelease']); // moderation only; the World economy, Test lab and World market tabs are also open to them read-only (see adminRoute)
const isStaff = u => !!(u && (u.admin || u.coadmin));
S.coLog = Array.isArray(S.coLog) ? S.coLog : [];
// ================= HELPDESK FAQ ANSWERS (Dec 5) =================
// Free and self-contained: when a player writes to the Helpdesk, the server looks for the FAQ entries that best match the question and, when the match is good, mails them back at once.
// The question still goes to the owner exactly as before, so nobody is left with only an automatic answer. Nothing leaves the server.
let HDFAQ = null;
const hdTxt = h => String(h || '').replace(/<(br|\/p|\/li|\/tr|\/h\d)\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;|&ndash;/g, '-').replace(/&[a-z]+;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
const HD_STOP = new Set('the a an and or but of to in on for with is are was were be been it its this that these those i you my your me we our do does did can could would should how what when where why who which will not no yes if then than so as at by from have has had get got there their they them he she his her about into out up down over under more most very just also any some keep work works happen happens use using make need want way much many thing things game play player players go going know tell please help thanks thank hello hey still again now one two new'.split(' '));
const HD_SYN = { cash: 'money', treasury: 'money', gold: 'money', army: 'troops', soldiers: 'troops', military: 'troops', nuke: 'nuclear', nukes: 'nuclear', ally: 'alliance', allies: 'alliance', bloc: 'alliance', province: 'territory', provinces: 'territory', land: 'territory', fight: 'attack', invade: 'attack', battle: 'attack', pw: 'password', login: 'sign', rename: 'name', gas: 'oil', fuel: 'oil', stocks: 'stock', shares: 'stock', spies: 'spy', casino: 'slots' };
const hdTok = t => (String(t || '').toLowerCase().match(/[a-z0-9']+/g) || []).map(w => w.replace(/'s$/, '')).map(w => HD_SYN[w] || w).map(w => w.replace(/(ing|ed|es|s)$/, m => (w.length - m.length >= 3 ? '' : m))).map(w => HD_SYN[w] || w).filter(w => w.length >= 3 && !HD_STOP.has(w));
const hdStem = w => w.replace(/ies$/, 'y').replace(/(ing|ed|es|s)$/, m => (w.length - m.length >= 3 ? '' : m));
const hdTok2 = t => (String(t || '').toLowerCase().match(/[a-z0-9']+/g) || []).map(w => w.replace(/'s$/, '')).map(w => HD_SYN[w] || w).map(hdStem).map(w => HD_SYN[w] || w).filter(w => w.length >= 3 && !HD_STOP.has(w));
function hdFaqLoad() { if (HDFAQ) return HDFAQ; const list = [];
  try { const html = fs.readFileSync(path.join(__dirname, 'public', 'faq.html'), 'utf8'), re = /<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g; let m;
    while ((m = re.exec(html))) { const q = hdTxt(m[1]), a = hdTxt(m[2]); if (!q || !a) continue; const tq = hdTok2(q), ta = hdTok2(a), ft = {}, fb = {}; for (const w of tq) ft[w] = (ft[w] || 0) + 1; for (const w of ta.slice(0, 120)) fb[w] = (fb[w] || 0) + 1; list.push({ q, a, ft, fb, lt: tq.length || 1, lb: Math.min(120, ta.length) || 1 }); } } catch (e) { logErr('helpdesk FAQ: ' + (e.stack || e)); }
  const dt = {}, db = {}; for (const e of list) { for (const w in e.ft) dt[w] = (dt[w] || 0) + 1; for (const w in e.fb) db[w] = (db[w] || 0) + 1; }
  const at = list.reduce((a, e) => a + e.lt, 0) / Math.max(1, list.length), ab = list.reduce((a, e) => a + e.lb, 0) / Math.max(1, list.length);
  return HDFAQ = { list, dt, db, at, ab }; }
// The title of an entry (its question) counts three times as much as its answer, and only the opening of the answer is searched, so a passing mention deep in a long answer does not win.
// "sure" marks a match strong enough to send unasked: most of the question's meaningful words are in the entry's title.
function hdFaqFind(text, max) { const F = hdFaqLoad(), N = F.list.length, qs = [...new Set(hdTok2(text))]; if (!N || !qs.length) return [];
  const idf = (d, w) => Math.log(1 + (N - (d[w] || 0) + .5) / ((d[w] || 0) + .5)), bm = (f, l, avg) => f * 2.2 / (f + 1.2 * (.25 + .75 * l / avg));
  const known = qs.filter(w => F.dt[w] || F.db[w]), tot = known.reduce((a, w) => a + idf(F.db, w), 0) || 1;
  return F.list.map(e => { let st = 0, sb = 0, inT = 0; for (const w of known) { if (e.ft[w]) { st += idf(F.dt, w) * bm(e.ft[w], e.lt, F.at); inT += idf(F.db, w); } if (e.fb[w]) sb += idf(F.db, w) * bm(e.fb[w], e.lb, F.ab); } return { q: e.q, a: e.a, s: st * 3 + sb, title: inT / tot }; })
    .filter(x => x.s > 0).sort((a, b) => b.s - a.s).filter((x, i, A) => A.findIndex(y => y.q.toLowerCase() === x.q.toLowerCase()) === i).slice(0, max || 3).map((x, i, A) => ({ q: x.q, a: x.a, score: Math.round(x.s * 10) / 10, title: Math.round(x.title * 100), sure: x.title >= .5 && known.length >= 1 && (i > 0 || !A[1] || x.s >= A[1].s * 1.15 || A[1].title >= .5) })); }
// Helpdesk: players mail questions to 'helpdesk'; the owner answers from the admin page and the answer arrives in the player's mail. Private: never on /fair or the audit log.
S.helpdesk = S.helpdesk && typeof S.helpdesk === 'object' && !Array.isArray(S.helpdesk) ? S.helpdesk : {};
const HD = 'helpdesk', HD_MAX = 400;
function hdView() {
  return Object.entries(S.helpdesk).map(([id, T]) => { const u = S.users[id]; const n = S.docs['nations/' + id];
    return { id, name: u ? u.name : 'Deleted player', nation: n ? n.name : '', gone: !u, open: !!T.open, unread: !!T.unread, last: T.last || 0, msgs: T.msgs || [] }; })
    .sort((a, b) => (b.open && b.unread) - (a.open && a.unread) || b.open - a.open || b.last - a.last);
}
function hdIn(me, b) {
  const subj = MOD.clean(String(b.subj || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80)) || 'Question';
  const body = MOD.clean(String(b.body || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 5000)); if (!body) throw Object.assign(new Error('Write your question.'), { status: 400 });
  const t = Date.now(), T = S.helpdesk[me.id] || (S.helpdesk[me.id] = { msgs: [] });
  T.msgs = [...(T.msgs || []), { id: rid(), t, from: 'player', subj, body }].slice(-100); T.open = true; T.unread = true; T.last = t;
  const ids = Object.keys(S.helpdesk); if (ids.length > HD_MAX) { const old = ids.filter(k => !S.helpdesk[k].open).sort((x, y) => S.helpdesk[x].last - S.helpdesk[y].last); for (const k of old.slice(0, ids.length - HD_MAX)) delete S.helpdesk[k]; }
  S.mail[me.id] = [{ id: rid(), from: me.id, to: HD, t, subj, body, box: 'out', read: true }, ...(S.mail[me.id] || [])].slice(0, 200);
  for (const [id, u] of Object.entries(S.users)) if (u.admin) addNote(id, 'mail', `❓ New Helpdesk question from ${nationName(me.id)}: ${subj}. Answer it in the Helpdesk tab of the admin page.`);
  // free instant help: the best-matching FAQ answers are mailed back at once (only when the match is clear, and not for a reply in an ongoing conversation). The question stays open for the owner.
  let faq = 0; try { const prevAuto = T.msgs.slice(-6).some(m => m.auto && t - m.t < 864e5), hits = S.config.faqAuto !== false && !prevAuto && !/^re:/i.test(subj) ? hdFaqFind(subj + ' ' + body, 3).filter(x => x.sure || x.title >= 40) : [];
    if (hits.length) { const cut = x => x.length > 900 ? x.slice(0, 880).replace(/\s+\S*$/, '') + '…' : x, rs = ('Re: ' + subj).slice(0, 80), at = t + 1;
      const fb = `Thanks for your question. A person from the game staff will read it and answer here. While you wait, ${hits.length > 1 ? 'these answers from the FAQ may already help' : 'this answer from the FAQ may already help'}:\n\n${hits.map(x => `❓ ${x.q}\n${cut(x.a)}`).join('\n\n')}\n\nThe full FAQ is at worldpowersgame.com/faq. If this answered your question, you do not need to do anything.`;
      T.msgs = [...T.msgs, { id: rid(), t: at, from: 'staff', by: '📖 FAQ helper (automatic)', auto: 1, subj: rs, body: fb }].slice(-100);
      S.mail[me.id] = [{ id: rid(), from: HD, to: me.id, t: at, subj: rs, body: fb, box: 'in', read: false }, ...(S.mail[me.id] || [])].slice(0, 200); sendTo(me.id, 'mail', { unread: S.mail[me.id].filter(m => m.box === 'in' && !m.read).length }); faq = hits.length; } } catch (e) { logErr('helpdesk FAQ answer: ' + (e.stack || e)); }
  stat('mail'); persist(); return { ok: true, helpdesk: true, faq };
}
function coLog(me, p, b, ok, note) { S.coLog.unshift({ t: Date.now(), by: me.name, id: me.id, act: p.replace('/api/admin/', ''), target: b && typeof b.id === 'string' && S.users[b.id] ? S.users[b.id].name : null, detail: b ? JSON.stringify(Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'id' && k !== 'password'))).slice(0, 300) : '', ok, note: note || null }); S.coLog = S.coLog.slice(0, 2000); persist(); }
function audit(by, action, target, detail) { S.audit.unshift({ t: Date.now(), by, action, target: target || null, detail: detail || null }); S.audit = S.audit.slice(0, 500);
  if (FAIR_ACTIONS.has(action)) { S.fairlog.unshift({ t: Date.now(), action, target: privTarget(target) || null, detail: detail || null }); S.fairlog = S.fairlog.slice(0, 3000); }
  persist(); }
const buckets = new Map();
function limited(key, max, windowMs) { const now = Date.now(); let b = buckets.get(key); if (!b || now > b.reset) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); } return ++b.n > max; }
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k); const cut = Math.floor(now / 60000) - 60; for (const k of health.reqs.keys()) if (k < cut) health.reqs.delete(k); }, 60000).unref();
function flag(uid, r) { if (S.chaos && S.chaos.on) return; /* the chaos copy is meant to be wild: nothing in it is real */ if (S.flags.some(f => f.uid === uid && f.r === r && Date.now() - f.t < 10 * 60e3)) return; S.flags.unshift({ t: Date.now(), uid, r }); S.flags = S.flags.slice(0, 2000); persist(); }
// ---------- Dev corner: a forum and a chat room for ideas and talk about the game (signed-in players only) ----------
S.dev = S.dev || { threads: [], chat: [] };
const DEV_CATS = ['Ideas', 'Balance', 'Bugs', 'General'];
const devTxt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const devWho = id => { const u = S.users[id] || {}; return { by: id, name: S.users[id] ? pubName(id) : 'Leader', role: u.admin ? 'admin' : u.coadmin ? 'mod' : '' }; };
const devSum = t => ({ id: t.id, title: t.title, cat: t.cat, ...devWho(t.by), t: t.t, last: t.last, n: t.replies.length, likes: (t.likes || []).length, pinned: !!t.pinned, locked: !!t.locked, st: t.st || '', stNote: t.stNote || '', stT: t.stT || 0 });
const devFull = (t, uid) => ({ ...devSum(t), body: t.body, liked: (t.likes || []).includes(uid), replies: t.replies.map(r => ({ id: r.id, ...devWho(r.by), body: r.body, t: r.t, likes: (r.likes || []).length, liked: (r.likes || []).includes(uid) })) });
function devHandle(me, p, method, b, q) {
  const D = S.dev, mod = isStaff(me), find = id => D.threads.find(t => t.id === String(id || ''));
  if (method === 'GET') {
    if (p === '/api/dev') return { me: { id: me.id, name: me.name, mod, muted: isMuted(me.id) }, cats: DEV_CATS, threads: D.threads.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.last - a.last).slice(0, 200).map(devSum) };
    if (p === '/api/dev/t') { const t = find(q.get('id')); if (!t) throw Object.assign(new Error('That topic was removed.'), { status: 404 }); return { thread: devFull(t, me.id) }; }
    if (p === '/api/dev/chat') { const since = +q.get('since') || 0; return { msgs: D.chat.filter(m => m.t > since).slice(-100).map(m => ({ id: m.id, ...devWho(m.by), text: m.text, t: m.t })) }; }
    throw Object.assign(new Error('Not found.'), { status: 404 });
  }
  if (p === '/api/dev/mod') { if (!mod) throw Object.assign(new Error('Moderators only.'), { status: 403 }); const op = String(b.op || '');
    if (op === 'delchat') { D.chat = D.chat.filter(m => m.id !== String(b.cid)); persist(); return { ok: true }; }
    const t = find(b.id); if (!t) throw Object.assign(new Error('That topic was removed.'), { status: 404 });
    if (op === 'del') { if (b.rid) t.replies = t.replies.filter(r => r.id !== String(b.rid)); else D.threads = D.threads.filter(x => x !== t); }
    else if (op === 'pin') t.pinned = !t.pinned; else if (op === 'lock') t.locked = !t.locked;
    else if (op === 'status') { // a staff decision on a suggestion: accepted, done or rejected (or cleared), with an optional reason; the author is told and it is posted in the topic
      const st = String(b.st || ''); if (!['', 'accepted', 'done', 'rejected'].includes(st)) throw Object.assign(new Error('Unknown status.'), { status: 400 });
      const note = devTxt(b.note, 300).replace(/\n/g, ' '); t.st = st; t.stNote = st ? note : ''; t.stT = st ? Date.now() : 0;
      if (st) { const L = { accepted: '✅ Accepted', done: '🛠 Done', rejected: '❌ Rejected' }[st]; t.replies.push({ id: rid(), by: me.id, body: `${L}${note ? ': ' + note : ''}`, t: Date.now(), likes: [] }); t.last = Date.now();
        if (t.by !== me.id) addNote(t.by, 'rank', `${L}: your suggestion "${t.title.slice(0, 60)}"${note ? ' — ' + note : ''}`, '/dev#t=' + t.id); }
    }
    else throw Object.assign(new Error('Unknown action.'), { status: 400 });
    persist(); return { ok: true }; }
  if (p === '/api/dev/like') { const t = find(b.id); if (!t) throw Object.assign(new Error('That topic was removed.'), { status: 404 }); const o = b.rid ? t.replies.find(r => r.id === String(b.rid)) : t; if (!o) throw Object.assign(new Error('That reply was removed.'), { status: 404 }); o.likes = o.likes || []; const i = o.likes.indexOf(me.id); if (i >= 0) o.likes.splice(i, 1); else o.likes.push(me.id); persist(); return { ok: true, likes: o.likes.length, liked: i < 0 }; }
  if (isMuted(me.id)) throw Object.assign(new Error('You are muted by the administrators and cannot post right now.'), { status: 403 });
  if (p === '/api/dev/post') { if (limited('devpost:' + me.id, 3, 10 * 60e3)) throw Object.assign(new Error('You can start up to 3 topics every 10 minutes.'), { status: 429 });
    const title = devTxt(b.title, 100).replace(/\n/g, ' '), body = devTxt(b.body, 4000), cat = DEV_CATS.includes(b.cat) ? b.cat : 'General';
    if (title.length < 4) throw Object.assign(new Error('Give your topic a title (at least 4 characters).'), { status: 400 }); if (body.length < 2) throw Object.assign(new Error('Write something in your post.'), { status: 400 });
    const now = Date.now(), t = { id: rid(), by: me.id, title, body, cat, t: now, last: now, replies: [], likes: [] }; D.threads.unshift(t); if (D.threads.length > 300) { const keep = D.threads.filter(x => x.pinned), rest = D.threads.filter(x => !x.pinned).sort((a, b) => b.last - a.last).slice(0, 300 - keep.length); D.threads = [...keep, ...rest]; } persist(); return { ok: true, id: t.id }; }
  if (p === '/api/dev/reply') { if (limited('devrep:' + me.id, 10, 60e3)) throw Object.assign(new Error('Slow down a little.'), { status: 429 }); const t = find(b.id); if (!t) throw Object.assign(new Error('That topic was removed.'), { status: 404 }); if (t.locked && !mod) throw Object.assign(new Error('This topic is locked.'), { status: 400 });
    const body = devTxt(b.body, 3000); if (body.length < 1) throw Object.assign(new Error('Write a reply first.'), { status: 400 }); t.replies.push({ id: rid(), by: me.id, body, t: Date.now(), likes: [] }); t.replies = t.replies.slice(-300); t.last = Date.now(); persist(); return { ok: true }; }
  if (p === '/api/dev/chat') { if (limited('devchat:' + me.id, 10, 30e3)) throw Object.assign(new Error('Slow down a little.'), { status: 429 }); const text = devTxt(b.text, 500).replace(/\n/g, ' '); if (!text) throw Object.assign(new Error('Type a message first.'), { status: 400 });
    D.chat.push({ id: rid(), by: me.id, text, t: Date.now() }); D.chat = D.chat.slice(-300); persist(); return { ok: true }; }
  throw Object.assign(new Error('Not found.'), { status: 404 });
}
// ---------- human check: now and then an operation asks the player to tap one shape in a small picture ----------
// It comes at random, about once every 25-60 operations (never twice in 15 minutes), and about twice as often for accounts with
// cheat flags. The picture is drawn here and sent as an image, so a page script can't read the answer. Every answer is logged for Cheat watch.
const HC = { jailAfter: 5, min: 25, max: 60, gapMs: 15 * 60e3, susGapMs: 4 * 60e3, fastCodeMs: 1200, expireMs: 10 * 60e3, tries: 3, lockMs: 2 * 60e3, fastMs: 600, refreshes: 3, W: 300, H: 180 };
S.hc = S.hc || {};
// PER-PLAYER SENSITIVITY: the admin can turn the human check down for one player. 'low' = about three times rarer, always the easy "tap the shape" picture, never sped up by suspicion,
// and twice as many wrong answers before jail. 'off' = that player is never asked. Script detection (the automatic warning and suspension ladder) is separate and stays on.
S.hcLv = S.hcLv || {};
const HC_LOW = { mul: 3, gapMs: 45 * 60e3, jailMul: 2 };
// a player's own setting wins; without one they follow the setting for everyone (config.hcAll: 'low' relaxes the check for all players at once)
const hcLv = uid => { const x = (S.hcLv || {})[uid]; return x && (x.lv === 'low' || x.lv === 'off' || x.lv === 'normal') ? x.lv : (S.config && S.config.hcAll === 'low' ? 'low' : 'normal'); };
const hcN = uid => (HC.min + crypto.randomInt(HC.max - HC.min)) * (hcLv(uid) === 'low' ? HC_LOW.mul : 1);
for (const [u, h] of Object.entries(S.hc)) if (h && h.n > HC.max && hcLv(u) !== 'low') h.n = HC.min + crypto.randomInt(HC.max - HC.min); // countdowns set under the old, rarer schedule switch to the new one
const HC_NAMES = ['star', 'heart', 'triangle', 'circle', 'square', 'diamond', 'cross', 'moon'];
const HC_COLS = ['#e5484d', '#f5a524', '#3dd68c', '#3e9bff', '#b072ff', '#ff6fb1', '#f2e55c', '#5fd4e6'];
function hcPath(k, r) { // a shape centred on 0,0 with radius r
  const P = (pts) => 'M' + pts.map(p => p.map(v => v.toFixed(1)).join(',')).join('L') + 'Z', poly = (n, rr, off) => Array.from({ length: n }, (_, i) => { const a = off + i * 2 * Math.PI / n; return [Math.cos(a) * rr, Math.sin(a) * rr]; });
  if (k === 'star') return P(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; return [Math.cos(a) * rr, Math.sin(a) * rr]; }));
  if (k === 'triangle') return P(poly(3, r, -Math.PI / 2));
  if (k === 'square') return P(poly(4, r * 1.1, Math.PI / 4));
  if (k === 'diamond') return P([[0, -r], [r * .7, 0], [0, r], [-r * .7, 0]]);
  if (k === 'circle') return `M${-r},0a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
  if (k === 'cross') { const t = r * .35; return P([[-t, -r], [t, -r], [t, -t], [r, -t], [r, t], [t, t], [t, r], [-t, r], [-t, t], [-r, t], [-r, -t], [-t, -t]]); }
  if (k === 'heart') return `M0,${r * .9}C${-r * 1.4},${-r * .1} ${-r * .6},${-r * 1.1} 0,${-r * .35}C${r * .6},${-r * 1.1} ${r * 1.4},${-r * .1} 0,${r * .9}Z`;
  if (k === 'moon') return `M${r * .2},${-r}A${r},${r} 0 1,0 ${r * .2},${r}A${r * .75},${r * .75} 0 1,1 ${r * .2},${-r}Z`;
  return '';
}
// ---- check pictures are drawn as real images (PNG), so a script has to actually see them: there is no drawing code to read ----
const CRC_T = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = b => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function rNew(w, h, bg) { const d = Buffer.alloc(w * h * 3); for (let i = 0; i < w * h; i++) { d[i * 3] = bg[0]; d[i * 3 + 1] = bg[1]; d[i * 3 + 2] = bg[2]; } return { w, h, d }; }
function rPx(m, x, y, c, a) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= m.w || y >= m.h) return; const i = (y * m.w + x) * 3; for (let k = 0; k < 3; k++) m.d[i + k] = Math.round(m.d[i + k] * (1 - a) + c[k] * a); }
function rPoly(m, pts, c, a = 1) { let y0 = Infinity, y1 = -Infinity; for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(m.h - 1, Math.ceil(y1)); y++) { const yc = y + .5, xs = [];
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; if ((p[1] <= yc) !== (q[1] <= yc)) xs.push(p[0] + (yc - p[1]) / (q[1] - p[1]) * (q[0] - p[0])); }
    xs.sort((u, v) => u - v); for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.round(xs[i])); x < Math.min(m.w, Math.round(xs[i + 1])); x++) rPx(m, x, y, c, a); } }
function rLine(m, x0, y0, x1, y1, wd, c, a = 1, hard) { const r = wd / 2, dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
  for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - r - 1)); y <= Math.min(m.h - 1, Math.ceil(Math.max(y0, y1) + r + 1)); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - r - 1)); x <= Math.min(m.w - 1, Math.ceil(Math.max(x0, x1) + r + 1)); x++) {
    const t = Math.max(0, Math.min(1, ((x + .5 - x0) * dx + (y + .5 - y0) * dy) / L2)), ex = x0 + t * dx - x - .5, ey = y0 + t * dy - y - .5, d = Math.sqrt(ex * ex + ey * ey), cov = hard ? (d <= r ? 1 : 0) : Math.max(0, Math.min(1, r + .5 - d)); if (cov > 0) rPx(m, x, y, c, a * cov); } }
function rNoise(m, R, amt) { for (let i = 0; i < m.d.length; i++) { const v = m.d[i] + Math.round((R() - .5) * amt); m.d[i] = v < 0 ? 0 : v > 255 ? 255 : v; } }
function rPNG(m) { const rl = m.w * 3, raw = Buffer.alloc((rl + 1) * m.h); /* each row stored as the difference from the pixel to its left and the one above (PNG "Paeth" filter): many times smaller */
  for (let y = 0; y < m.h; y++) { const o = y * (rl + 1), r0 = y * rl; raw[o] = 4; for (let i = 0; i < rl; i++) { const a = i >= 3 ? m.d[r0 + i - 3] : 0, b = y ? m.d[r0 - rl + i] : 0, c = i >= 3 && y ? m.d[r0 - rl + i - 3] : 0, pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); raw[o + 1 + i] = (m.d[r0 + i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; } }
  const chunk = (t, b) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); const tb = Buffer.from(t), c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([tb, b]))); return Buffer.concat([l, tb, b, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(m.w, 0); ih.writeUInt32BE(m.h, 4); ih[8] = 8; ih[9] = 2; ih[10] = 0; ih[11] = 0; ih[12] = 0;
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]).toString('base64'); }
const hexRGB = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
function hcPoly(k, r) { const poly = (n, rr, off) => Array.from({ length: n }, (_, i) => { const a = off + i * 2 * Math.PI / n; return [Math.cos(a) * rr, Math.sin(a) * rr]; });
  if (k === 'star') return Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; return [Math.cos(a) * rr, Math.sin(a) * rr]; });
  if (k === 'triangle') return poly(3, r, -Math.PI / 2); if (k === 'square') return poly(4, r * 1.1, Math.PI / 4); if (k === 'diamond') return [[0, -r], [r * .7, 0], [0, r], [-r * .7, 0]];
  if (k === 'circle' || k === 'moon') return poly(40, r, 0);
  if (k === 'cross') { const t = r * .35; return [[-t, -r], [t, -r], [t, -t], [r, -t], [r, t], [t, t], [t, r], [-t, r], [-t, t], [-r, t], [-r, -t], [-t, -t]]; }
  if (k === 'heart') return Array.from({ length: 60 }, (_, i) => { const t = i / 60 * 2 * Math.PI; return [16 * Math.sin(t) ** 3 * r / 16, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * r / 16]; });
  return poly(6, r, 0); }
const xform = (pts, cx, cy, rot, s) => { const c = Math.cos(rot), n = Math.sin(rot); return pts.map(([x, y]) => [(cx + x * c - y * n) * s, (cy + x * n + y * c) * s]); };
// letters for the "type the code" check: none that look alike (no O/0, I/1, S/5, B/8, Z/2, G/6)
const HC_GLYPH = { A: [[[0, 1], [.5, 0], [1, 1]], [[.22, .62], [.78, .62]]], C: [[[.95, .18], [.7, 0], [.3, 0], [.05, .25], [.05, .75], [.3, 1], [.7, 1], [.95, .82]]], D: [[[0, 0], [0, 1], [.6, 1], [.95, .7], [.95, .3], [.6, 0], [0, 0]]],
  E: [[[1, 0], [0, 0], [0, 1], [1, 1]], [[0, .5], [.75, .5]]], F: [[[1, 0], [0, 0], [0, 1]], [[0, .5], [.75, .5]]], H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, .5], [1, .5]]], J: [[[1, 0], [1, .75], [.75, 1], [.25, 1], [0, .75]]],
  K: [[[0, 0], [0, 1]], [[1, 0], [0, .58]], [[.32, .42], [1, 1]]], M: [[[0, 1], [0, 0], [.5, .6], [1, 0], [1, 1]]], N: [[[0, 1], [0, 0], [1, 1], [1, 0]]], P: [[[0, 1], [0, 0], [.75, 0], [1, .2], [1, .36], [.75, .56], [0, .56]]],
  R: [[[0, 1], [0, 0], [.75, 0], [1, .2], [1, .36], [.75, .56], [0, .56]], [[.45, .56], [1, 1]]], T: [[[0, 0], [1, 0]], [[.5, 0], [.5, 1]]], U: [[[0, 0], [0, .75], [.25, 1], [.75, 1], [1, .75], [1, 0]]],
  V: [[[0, 0], [.5, 1], [1, 0]]], W: [[[0, 0], [.25, 1], [.5, .42], [.75, 1], [1, 0]]], X: [[[0, 0], [1, 1]], [[1, 0], [0, 1]]], Y: [[[0, 0], [.5, .5], [1, 0]], [[.5, .5], [.5, 1]]],
  3: [[[0, .12], [.25, 0], [.75, 0], [1, .2], [.75, .47], [.35, .47]], [[.75, .47], [1, .7], [.85, .95], [.5, 1], [.12, .95], [0, .85]]], 4: [[[.72, 1], [.72, 0], [0, .7], [1, .7]]], 7: [[[0, 0], [1, 0], [.4, 1]]],
  9: [[[1, .45], [.7, .6], [.3, .6], [0, .4], [0, .2], [.3, 0], [.7, 0], [1, .2], [1, .45], [.85, 1]]] };
const HC_CHARS = Object.keys(HC_GLYPH).filter(k => k !== '9'); // 9 is drawn but not used: in this style it looks too much like a q
const HC_SC = 1.5; // pictures are drawn at 1.5× size, so they stay sharp on phones
function hcMake(code) {
  const R = () => crypto.randomInt(1e6) / 1e6, id = crypto.randomBytes(8).toString('hex');
  if (code) { // "type the code": five letters, each tilted, sized and coloured differently, with lines through them
    const W = 300, H = 120, S = HC_SC, m = rNew(W * S, H * S, [20, 28, 38]); let txt = '';
    for (let i = 0; i < 14; i++) rLine(m, R() * W * S, R() * H * S, R() * W * S, R() * H * S, (1 + R() * 2) * S, hexRGB(HC_COLS[crypto.randomInt(8)]), .3, true);
    for (let i = 0; i < 5; i++) { const ch = HC_CHARS[crypto.randomInt(HC_CHARS.length)]; txt += ch; const cw = 30 + R() * 10, chh = 50 + R() * 16, cx = 30 + i * 54 + (R() - .5) * 10, cy = 60 + (R() - .5) * 18, rot = (R() - .5) * .8, col = hexRGB(HC_COLS[crypto.randomInt(8)]), wd = (4.5 + R() * 2.5) * S;
      for (const st of HC_GLYPH[ch]) { const pts = xform(st.map(([x, y]) => [(x - .5) * cw + (R() - .5) * 3, (y - .5) * chh + (R() - .5) * 3]), cx, cy, rot, S); for (let j = 0; j + 1 < pts.length; j++) rLine(m, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1], wd, col); } }
    for (let i = 0; i < 3; i++) { let x = 0, y = R() * H; const k = (R() - .5) * 1.2, col = hexRGB(HC_COLS[crypto.randomInt(8)]); for (let s = 0; s < 12; s++) { const nx = x + W / 12, ny = y + k * 10 + (R() - .5) * 14; rLine(m, x * S, y * S, nx * S, ny * S, 1.6 * S, col, .55); x = nx; y = ny; } }
    for (let i = 0; i < 260; i++) rPx(m, R() * W * S, R() * H * S, [255, 255, 255], R() * .4);
    return { id, type: 'code', want: txt, img: rPNG(m), t: Date.now(), tries: 0, refresh: 0 };
  }
  const pick = HC_NAMES.slice().sort(() => R() - .5).slice(0, 6), want = pick[crypto.randomInt(6)], cols = HC_COLS.slice().sort(() => R() - .5), cells = [0, 1, 2, 3, 4, 5].sort(() => R() - .5), items = [], S = HC_SC, bg = [20, 28, 38];
  const m = rNew(HC.W * S, HC.H * S, bg);
  for (let i = 0; i < 40; i++) rLine(m, R() * HC.W * S, R() * HC.H * S, R() * HC.W * S, R() * HC.H * S, (.5 + R() * 1.5) * S, hexRGB(HC_COLS[crypto.randomInt(8)]), .3, true);
  pick.forEach((k, i) => { const c = cells[i], cx = 50 + (c % 3) * 100 + (R() - .5) * 26, cy = 45 + Math.floor(c / 3) * 90 + (R() - .5) * 20, r = 20 + R() * 9, rot = (R() - .5) * .87, col = hexRGB(cols[i]);
    const pts = xform(hcPoly(k, r), cx, cy, rot, S); rPoly(m, pts, col); for (let j = 0; j < pts.length; j++) { const q = pts[(j + 1) % pts.length]; rLine(m, pts[j][0], pts[j][1], q[0], q[1], 2 * S, [11, 16, 22]); }
    if (k === 'moon') rPoly(m, xform(hcPoly('circle', r * .78), cx + r * .42 * Math.cos(rot) , cy + r * .42 * Math.sin(rot) - r * .12, rot, S), bg);
    items.push({ k, b: [cx - r - 8, cy - r - 8, cx + r + 8, cy + r + 8] }); });
  for (let i = 0; i < 6; i++) rLine(m, R() * HC.W * S, R() * HC.H * S, R() * HC.W * S, R() * HC.H * S, .8 * S, [230, 236, 242], .18);
  for (let i = 0; i < 160; i++) rPx(m, R() * HC.W * S, R() * HC.H * S, [255, 255, 255], R() * .35);
  return { id, type: 'tap', want, items, img: rPNG(m), t: Date.now(), tries: 0, refresh: 0 };
}
const hcState = uid => (S.hc[uid] = S.hc[uid] || { log: [] });
const hcPub = p => p ? (p.type === 'code' ? { id: p.id, type: 'code', img: p.img, prompt: 'Type the code' } : { id: p.id, type: 'tap', img: p.img, prompt: `Tap the ${p.want}`, want: p.want }) : null;
function hcLog(uid, r, info) { const h = hcState(uid); h.log.unshift({ t: Date.now(), r, ...(info || {}) }); h.log = h.log.slice(0, 60); }
const hcExempt = uid => !!(S.users[uid] && S.users[uid].admin); // the game's admins are never checked or jailed automatically
// clear proof of a script, from the last actions this player sent (see botRecord). Null when they play like a person.
function scriptProof(rows) {
  const Rw = rows.slice(-40); if (Rw.length < 12) return null;
  const nCode = Rw.filter(r => r[5] === 'u').length, nNoPage = Rw.filter(r => r[5] === 'x').length, nHid = Rw.filter(r => r[3] === 'h').length;
  if (nCode >= 3) return `${nCode} of its last ${Rw.length} actions were clicked by code, not by a person`;
  if (nNoPage >= 5) return `${nNoPage} of its last ${Rw.length} actions were sent straight to the server, not from the game page`;
  if (nHid >= 8) return `${nHid} of its last ${Rw.length} actions were sent while the game page was hidden`;
  const D = Rw.map(r => r[2]).filter(d => d >= 0); if (D.length >= 20) { const f = D.filter(d => d < 500).length; if (f / D.length >= .7) return `reacted within half a second of an action becoming ready ${f} times out of ${D.length}`; }
  const P = rows.slice(-60).map(r => r[8]).filter(p => p && p[2] >= 0).map(p => p[2]); if (P.length >= 30) { const mn = P.reduce((a, b) => a + b, 0) / P.length, sd = Math.sqrt(P.reduce((a, b) => a + (b - mn) ** 2, 0) / P.length); if (sd <= 3) return `held the button down for exactly the same time (${Math.round(mn)} ms, ±${sd.toFixed(1)}) on ${P.length} clicks in a row`; }
  const byK = {}; for (const r of rows) (byK[r[1]] = byK[r[1]] || []).push(r[0]);
  for (const [k, ts] of Object.entries(byK)) { let run = 1; for (let i = 2; i < ts.length; i++) { const g1 = ts[i] - ts[i - 1], g0 = ts[i - 1] - ts[i - 2]; if (g1 > 20e3 && Math.abs(g1 - g0) <= 800) { run++; if (run >= 15) return `ran "${k}" ${run + 1} times in a row at exactly the same interval (every ${Math.round(g1 / 1000)} s, within 0.8 s)`; } else run = 1; } }
  return null;
}
// softer signs: not proof, but such a player gets checked every few minutes until it's clear
function scriptLean(uid) { const rows = ((S.botsig || {})[uid] || {}).a || [], Rw = rows.slice(-40); if (Rw.length < 10) return false;
  if (Rw.some(r => r[5] === 'u' || r[5] === 'x') || Rw.filter(r => r[3] === 'h').length >= 2) return true;
  const D = Rw.map(r => r[2]).filter(d => d >= 0); if (D.length >= 15 && D.filter(d => d < 1000).length / D.length >= .25) return true;
  const P = Rw.map(r => r[8]).filter(p => p && p[2] >= 0).map(p => p[2]); if (P.length >= 20) { const mn = P.reduce((a, b) => a + b, 0) / P.length; if (Math.sqrt(P.reduce((a, b) => a + (b - mn) ** 2, 0) / P.length) <= 8) return true; }
  const byK = {}; for (const r of rows) (byK[r[1]] = byK[r[1]] || []).push(r[0]); for (const ts of Object.values(byK)) { let run = 1; for (let i = 2; i < ts.length; i++) { const g1 = ts[i] - ts[i - 1], g0 = ts[i - 1] - ts[i - 2]; if (g1 > 20e3 && Math.abs(g1 - g0) <= 1500) { if (++run >= 7) return true; } else run = 1; } }
  return false; }
const hcSus = uid => (S.flags || []).some(f => f.uid === uid && Date.now() - f.t < 72 * HOUR) || ['cheat', 'watch'].includes(((S.cheatReview || {})[uid] || {}).d) || scriptLean(uid);
// cheat jail: locks the account until an admin releases it
const JAIL_MSG = 'Your account is under investigation for cheating. Our anti-cheat system stopped it after repeated failed checks. An admin will review it soon. Your nation is safe and nothing has been taken, but you can’t play until the review is done.';
const JAIL_MSG_SCRIPT = 'Your account is under investigation for cheating. Our anti-cheat system detected automated play (a script or auto-clicker). An admin will review it soon. Your nation is safe and nothing has been taken, but you can’t play until the review is done.';
const suspMsg = j => `Your account is suspended for automated play (a script or auto-clicker) until ${new Date(j.until).toUTCString().slice(5, 22)} UTC. Your nation is protected from attack while you are locked out, and nothing has been taken. You were warned first; the evidence is in your mail. If you think this is a mistake, message the Helpdesk.`;
const hcJail = uid => { const h = (S.hc || {})[uid]; if (h && h.jail && h.jail.until && Date.now() >= h.jail.until) { delete h.jail; h.streak = 0; h.pend = null; hcLog(uid, 'released', { why: 'suspension ended' }); const a = (S.acl || {})[uid]; if (a) a.from = Date.now(); persist(); }
  return h && h.jail ? { error: h.jail.until ? suspMsg(h.jail) : h.jail.script ? JAIL_MSG_SCRIPT : JAIL_MSG, jail: { t: h.jail.t, until: h.jail.until || 0 } } : null; };
function autoJail(uid, why, script, hard) { if (hcExempt(uid)) return false; if (!hard && cleanPass(uid)) return false; /* you marked them Not cheating: only hard proof jails them */ const h = hcState(uid); if (h.jail && !h.jail.until) return true; const now = Date.now();
  h.jail = { t: now, why, script: script ? 1 : 0 }; h.pend = null; h.lock = 0; hcLog(uid, 'jailed', { why }); flag(uid, `Put in cheat jail automatically: ${why}`);
  (S.cheatReview = S.cheatReview || {})[uid] = { d: 'watch', t: now, by: 'Anti-cheat', note: `Jailed automatically: ${why}.` };
  try { sendTo(uid, 'jail', { msg: script ? JAIL_MSG_SCRIPT : JAIL_MSG }); } catch (e) {}
  persist(); return true; }
// called before every operation: returns a refusal with a picture when a check is due or still open
function hcGate(uid, isAct) {
  if (S.config && S.config.humanCheck === false) return null; if (hcExempt(uid)) return null;
  { const d0 = S.docs['nations/' + uid]; if (d0 && d0.created && Date.now() - d0.created < 60 * 60e3 && !((S.hc || {})[uid] || {}).pend) return null; } // Dec 3: no quick check in a nation's first hour, so a new leader's first steps are never interrupted
  const lv = hcLv(uid); if (lv === 'off') { const h0 = (S.hc || {})[uid]; if (h0 && (h0.pend || h0.lock)) { h0.pend = null; h0.lock = 0; } return null; }
  const h = hcState(uid), now = Date.now();
  if (h.lock > now) return { error: `Too many wrong answers. Operations unlock in ${Math.ceil((h.lock - now) / 1000)} seconds.`, hc: hcPub(h.pend), lock: h.lock };
  if (h.pend) { h.pendHits = (h.pendHits || 0) + 1; if (h.pendHits >= 40 && autoJail(uid, `kept sending ${h.pendHits} actions while ignoring an open human check`, true, true)) return hcJail(uid);
    if (now - h.pend.t > HC.expireMs) { hcLog(uid, 'expired', { want: h.pend.type === 'code' ? 'code' : h.pend.want }); h.pend = hcMake(h.pend.type === 'code'); persist(); }
    return { error: h.pend.type === 'code' ? 'Quick check: type the code to carry on.' : 'Quick check: tap the right shape to carry on.', hc: hcPub(h.pend) }; }
  const low = lv === 'low', sus = !low && hcSus(uid);
  if (h.n == null) h.n = hcN(uid);
  if (isAct || sus) h.n -= sus ? 5 : 1; // every kind of action can be stopped by a check, but for an ordinary player only economy actions count down, so checks come no more often than before
  if (h.n > 0 || now - (h.last || 0) < (low ? HC_LOW.gapMs : sus ? HC.susGapMs : HC.gapMs)) return null;
  h.pend = hcMake(!low && crypto.randomInt(100) < (S.config && S.config.hcCodePct != null ? +S.config.hcCodePct : sus ? 70 : 35)); /* how often it's "type the code" rather than "tap the shape" */ h.pendHits = 0; persist();
  return { error: h.pend.type === 'code' ? 'Quick check: type the code to carry on.' : 'Quick check: tap the right shape to carry on.', hc: hcPub(h.pend) };
}
function hcAnswer(uid, b) {
  const h = hcState(uid), p = h.pend, now = Date.now(); if (h.jail) return { ok: false, jail: { t: h.jail.t }, msg: h.jail.script ? JAIL_MSG_SCRIPT : JAIL_MSG }; if (!p) return { ok: true, done: true };
  if (b.refresh) { if (p.refresh >= HC.refreshes) return { ok: false, msg: p.type === 'code' ? 'No more new codes. Type this one.' : 'No more new pictures. Pick a shape in this one.', hc: hcPub(p) }; hcLog(uid, 'new picture', { want: p.type === 'code' ? 'code' : p.want }); const n = hcMake(p.type === 'code'); n.refresh = p.refresh + 1; n.tries = p.tries; h.pend = n; persist(); return { ok: false, hc: hcPub(n) }; }
  if (String(b.id || '') !== p.id) return { ok: false, msg: 'That picture changed. Try this one.', hc: hcPub(p) };
  if (h.lock > now) return { ok: false, lock: h.lock, msg: `Wait ${Math.ceil((h.lock - now) / 1000)} seconds, then try again.`, hc: hcPub(p) };
  const isCode = p.type === 'code';
  if (isCode && b.code == null) { const n = hcMake(false); n.tries = p.tries; h.pend = n; persist(); return { ok: false, msg: 'Tap the shape it asks for.', hc: hcPub(n) }; } // a page from before this update cannot show a code box
  const info = { want: isCode ? 'code' : p.want, ms: Math.max(0, Math.min(6e5, Math.round(+b.ms || 0))), mv: Math.max(-1, Math.min(1e5, Math.round(b.mv == null ? -1 : +b.mv))), press: Math.max(-1, Math.min(9999, Math.round(b.press == null ? -1 : +b.press))), pt: ['m', 't', 'p', 'k'].includes(b.pt) ? b.pt : 'x', trusted: b.tr === 1 ? 1 : 0 };
  let right;
  if (isCode) { const got = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); info.pick = got || '(empty)'; info.keys = Math.max(0, Math.min(999, Math.round(+b.keys || 0))); right = got === p.want; }
  else { const W = +b.w, H = +b.h, x = +b.x / W * HC.W, y = +b.y / H * HC.H; const hit = isFinite(x) && isFinite(y) && W > 0 && H > 0 ? p.items.find(it => x >= it.b[0] && x <= it.b[2] && y >= it.b[1] && y <= it.b[3]) : null; info.pick = hit ? hit.k : 'empty space'; right = !!(hit && hit.k === p.want); }
  if (right) {
    const odd = [], fast = info.ms < (isCode ? HC.fastCodeMs : HC.fastMs); if (fast) odd.push(`solved in ${info.ms} ms`); if (!isCode && info.pt === 'm' && info.mv === 0) odd.push('mouse never moved');
    const byCode = isCode ? info.keys === 0 || !info.trusted : !info.trusted; if (byCode) odd.push(isCode ? 'code filled in by a program, not typed' : 'click made by code');
    hcLog(uid, odd.length ? 'pass (odd)' : 'pass', { ...info, odd: odd.join(', ') });
    if (byCode && autoJail(uid, isCode ? 'the human check was answered by a program (the code was never typed)' : 'the human check was clicked by code, not by a person', true, true)) return { ok: false, jail: { t: now }, msg: JAIL_MSG_SCRIPT };
    if (fast) { const prev = h.log.slice(1).filter(x => x.r === 'pass (odd)' && /solved in/.test(x.odd || '') && now - x.t < 48 * HOUR).length; if (prev >= 1 && autoJail(uid, `solved the human check faster than a person can, twice (${info.ms} ms)`, true)) return { ok: false, jail: { t: now }, msg: JAIL_MSG_SCRIPT }; }
    if (odd.length) flag(uid, `Human check passed oddly: ${odd.join(', ')}`);
    h.pend = null; h.pendHits = 0; h.last = now; h.streak = 0; h.n = hcN(uid); persist(); return { ok: true, msg: 'Thanks! Carry on.' };
  }
  p.tries++; h.streak = (h.streak || 0) + 1; hcLog(uid, 'miss', info);
  if (h.streak >= HC.jailAfter * (hcLv(uid) === 'low' ? HC_LOW.jailMul : 1) && !hcExempt(uid) && !cleanPass(uid)) { h.jail = { t: now, why: `Answered the human check wrong ${h.streak} times in a row` }; h.pend = null; h.lock = 0; hcLog(uid, 'jailed', { want: info.want }); flag(uid, `Put in cheat jail automatically: ${h.jail.why}`); (S.cheatReview = S.cheatReview || {})[uid] = S.cheatReview[uid] || { d: 'watch', t: now, by: 'Anti-cheat', note: 'Jailed automatically after failing the human check.' }; persist(); return { ok: false, jail: { t: now }, msg: JAIL_MSG }; }
  if (p.tries >= HC.tries) { hcLog(uid, 'fail', { want: info.want }); flag(uid, `Failed the human check ${HC.tries} times in a row`); h.lock = now + HC.lockMs; h.pend = hcMake(isCode); persist(); return { ok: false, lock: h.lock, msg: `Three wrong answers. Operations are paused for ${HC.lockMs / 60e3} minutes.`, hc: hcPub(h.pend) }; }
  persist(); return { ok: false, msg: isCode ? `That's not the code. ${HC.tries - p.tries} ${HC.tries - p.tries === 1 ? 'try' : 'tries'} left.` : `That's not the ${p.want}. ${HC.tries - p.tries} ${HC.tries - p.tries === 1 ? 'try' : 'tries'} left.`, hc: hcPub(p) };
}
// a summary of one player's human checks over the last 48 hours, for Cheat watch
// iPhone taps used to be recorded as mouse clicks, so they were marked "mouse never moved". Checks from before this version are not held against anyone for that.
if (!S.hcTouchFixT) S.hcTouchFixT = Date.now();
const hcRes = x => x.r === 'pass (odd)' && x.t < S.hcTouchFixT && x.odd === 'mouse never moved' ? 'pass' : x.r;
function hcSummary(uid, from) { const L = ((S.hc[uid] || {}).log || []).filter(x => Date.now() - x.t < 48 * HOUR && (!from || x.t >= from)); if (!L.length && !(S.hc[uid] || {}).pend) return null; const c = k => L.filter(x => hcRes(x) === k).length, ms = L.filter(x => /^pass/.test(x.r)).map(x => x.ms).sort((a, b) => a - b);
  return { pass: c('pass'), odd: c('pass (odd)'), miss: c('miss'), fail: c('fail'), expired: c('expired'), pics: c('new picture'), medMs: ms.length ? ms[Math.floor(ms.length / 2)] : null, open: !!(S.hc[uid] || {}).pend, last: L.slice(0, 12) }; }
// same network = a home connection both accounts used. An address many players share (satellite internet like Starlink, mobile carriers,
// schools: one public address for thousands of people) says nothing about who owns an account, so it doesn't count.
let ipUseT = 0, ipUse = new Map();
const ipUsers = ip => { if (Date.now() - ipUseT > 60e3) { ipUse = new Map(); for (const m of Object.values(S.meta)) for (const x of new Set((m && m.ips) || [])) ipUse.set(x, (ipUse.get(x) || 0) + 1); ipUseT = Date.now(); } return ipUse.get(ip) || 0; };
const SHARED_IP = 4;
const sharesNetwork = (a, b) => { const A = (S.meta[a] || {}).ips || [], B = (S.meta[b] || {}).ips || []; return A.some(ip => B.includes(ip) && ipUsers(ip) < SHARED_IP); };
// the owner's own accounts: the owner, plus every account that has used one of the owner's connections. They never appear as duplicates anywhere in the admin pages.
let ownGrpT = 0, ownGrp = new Set();
const ownerGroup = () => { if (Date.now() - ownGrpT < 30e3) return ownGrp; const own = Object.keys(S.users).filter(id => S.users[id] && S.users[id].admin), ips = new Set(); for (const id of own) for (const ip of (S.meta[id] || {}).ips || []) ips.add(ipNorm(ip));
  ownGrp = new Set(own); for (const [id, m] of Object.entries(S.meta)) if (S.users[id] && ((m && m.ips) || []).some(ip => ips.has(ipNorm(ip)))) ownGrp.add(id); ownGrpT = Date.now(); return ownGrp; };
const isMuted = uid => (S.users[uid] && S.users[uid].mutedUntil || 0) > Date.now();
const nationName = uid => uid === 'helpdesk' ? 'Helpdesk' : (S.docs['nations/' + uid] || {}).name || (S.users[uid] ? 'New leader' : 'Unknown');
// Leader (account) names are private. Other players only ever see the nation name, or "New leader" before someone founds one.
// You see your own leader name; the admin pages still show everyone's for moderation.
const pubName = uid => (S.docs['nations/' + uid] || {}).name || 'New leader';
const privTarget = t => { if (!t || typeof t !== 'string') return t; for (const [k, d] of Object.entries(S.docs)) if (k.startsWith('nations/') && d && d.name === t) return t; for (const [id, u] of Object.entries(S.users)) if (u && u.name === t) return pubName(id); return t; };
const noLeaders = o => JSON.parse(JSON.stringify(o, (k, v) => k === 'leader' && (typeof v === 'string' || v === null) ? undefined : v)); // older records stored leader names: hide them, the files are untouched

// ---------- what other players may see ----------
function publicView(n) {
  return { idle: n.idle || undefined, honor: n.honor || undefined, protOff: n.protOff || undefined, cur: n.cur ? { v: n.cur.v, nm: n.cur.nm, d24: n.cur.d24 || 0, coin: n.cur.coin || undefined } : undefined, accord: n.accord || undefined, green: n.green || undefined, border: n.border || undefined, refC: n.refC ? Math.round(n.refC) : undefined, port: n.port || undefined, anthem: n.anthem || undefined, pterms: n.pterms && Object.keys(n.pterms).length ? n.pterms : undefined, demil: n.demil > Date.now() ? n.demil : undefined, repar: n.repar && n.repar.length ? n.repar : undefined, rOff: n.rOff && Object.keys(n.rOff).length ? n.rOff : undefined, wgz: n.wgz || undefined, name: n.name, color: n.color, gov: n.gov, created: n.created, cap: n.cap, hexes: n.hexes, xp: n.xp, pop: n.pop, troops: n.troops, ships: n.ships, air: n.air, tech: n.tech, train: n.train, infra: n.infra, fort: n.fort,
    approval: n.approval, stability: n.stability, aggr: n.aggr, bloc: n.bloc || null, bat: n.bat && Object.keys(n.bat).length ? Object.fromEntries(Object.entries(n.bat).filter(([, o]) => o && o.t > Date.now())) : undefined, joint: n.joint || 0, jcd: (n.cd && n.cd.joint) || 0, merc: n.merc && n.merc.until > Date.now() ? { k: n.merc.k, until: n.merc.until } : undefined, space: n.space || 0, spaceFirst: n.spaceFirst || 0, pu: n.pu && Object.keys(n.pu).length ? n.pu : undefined /* prestige units are parked in plain sight on the globe */, up: n.up && (n.up.routes || []).length ? { routes: n.up.routes } : undefined /* only the list of trade routes: a partner must be able to see a route opened to them */, dev: n.dev || {}, tp: S.config.popTerr === true && n.tp && Object.keys(n.tp).length ? n.tp : undefined, prestige: n.prestige || 0, rs: n.rs, blocT: n.blocT, tally: n.tally ? { pwins: n.tally.pwins || 0, aidV: n.tally.aidV || 0, wins: n.tally.wins || 0 /* Dec 9: the Battles won board read this for every nation, but only your own was sent, so everyone else showed 0 */ } : undefined, medals: n.medals || null, regroup: n.regroup, lastStand: n.lastStand || 0, overlord: n.overlord || null, vassalT: n.vassalT || 0, office: n.office || 0, outposts: n.outposts || null, titles: n.titles || null, badges: n.badges || null, shield: n.shield || 0, gens: (n.gens || []).map(g => ({ name: g.name, type: g.type, stars: g.stars })), laws: n.laws || [], wonders: n.wonders || {}, proj: n.proj ? { k: n.proj.k, stage: n.proj.stage } : null, uwon: n.uwon || null, uw: n.uw ? Object.fromEntries(Object.entries(n.uw).map(([k, x]) => [k, { stage: x.stage, next: x.next }])) : null, gpdone: n.gpdone || null, gpn: n.gpn || null, gp: n.gp ? Object.fromEntries(Object.entries(n.gp).map(([k, x]) => [k, { until: x.until }])) : null, pu: n.pu || null, cos: n.cos || null, flag: n.flag || null, motto: n.motto || '', ach: n.ach || {}, nuke: n.nuke || 0, warhead: n.warhead ? (n.warhead.ready <= Date.now() ? 2 : 1) : 0, nuked: n.nuked || null, dome: n.dome ? { t: n.dome.t, ready: n.dome.ready, lvl: n.dome.lvl || 1, off: (n.cash || 0) < 0, emp: (n.empT || 0) > Date.now() ? n.empT : 0 } : null, rads: (n.rads || []).filter(r => r.until > Date.now()).map(r => ({ h: r.h, t: r.t, until: r.until })), rad: n.rad && n.rad.until > Date.now() ? { h: n.rad.h, t: n.rad.t, until: n.rad.until } : undefined, fallout: n.fallout || 0, winter: n.winter || 0, rogue: n.rogue || 0, armsEmb: n.armsEmb || 0, condemned: n.condemned || 0, ceasefire: n.ceasefire || 0, guarantee: n.guarantee || 0, inspected: n.inspected || 0, frozen: n.frozen ? { amt: n.frozen.amt, until: n.frozen.until } : null, conqN: Object.keys(n.conq || {}).length, rel: n.rel, trades: n.trades, res: { oil: n.res && n.res.oil > 0 ? 1 : 0 }, ai: n.ai ? { p: n.ai.p, boss: !!n.ai.boss, ...(n.ai.defX ? { defX: n.ai.defX } : {}), ...(n.ai.atkX ? { atkX: n.ai.atkX } : {}) } : undefined,
    vac: n.vac > Date.now() ? n.vac : undefined, /* Dec 7: on vacation, cannot be attacked */
    xo: n.exped && n.exped.end > Date.now() && n.exped.k ? { k: n.exped.k, t: n.exped.t || 0, end: n.exped.end, w: n.exped.with || undefined } : undefined, /* Dec 7: has a team out, so allies do not invite them */
    xb: n.exped && n.exped.jt && n.exped.jt.open && !n.exped.with && n.exped.trek && n.exped.end > Date.now() ? { k: n.exped.k, risk: n.exped.risk, t: n.exped.t, end: n.exped.end, on: n.exped.jt.on || [], st: n.exped.trek.st.length, roles: n.exped.trek.roles || {}, night: n.exped.night || 0 } : undefined, /* Dec 7: an expedition on the alliance board */
    gdp: n.gdp, gdpHist: (n.gdpHist || []).map(({ c, ...x }) => x) /* the hourly history holds the treasury too: other players never get it */, debt: n.debt, unemp: n.unemp, infl: n.infl, morale: n.morale, defaulted: n.defaulted, embargo: n.embargo, blockade: n.blockade || 0, blockH: n.blockH == null ? null : n.blockH, nextElection: n.nextElection, lastElection: n.lastElection,
    out: (n.out || []).filter(e => e.type === 'news' || e.type === 'battle').slice(0, 30).map(e => e.type === 'battle' ? { id: e.id, t: e.t, type: e.type, to: e.to, h: e.h, X: e.X, win: e.win, lossA: e.lossA, lossD: e.lossD, sea: e.sea, vassal: e.vassal || 0, plan: e.plan || undefined /* the attacker's battle plan; the defender's stance stays private */ } : e) };
}

// ---------- live stream ----------
const clients = new Set();
function write(c, event, data) { if (c.res.writableEnded || c.res.destroyed) { clients.delete(c); return; } try { (c.out || c.res).write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch (e) {} }
function writeRaw(c, str) { if (c.res.writableEnded || c.res.destroyed) { clients.delete(c); return; } try { (c.out || c.res).write(str); } catch (e) {} }
function endStream(c) { try { if (c.out) c.out.end(); else c.res.end(); } catch (e) {} }
function broadcast(event, data) { if (!clients.size) return; const str = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) writeRaw(c, str); }
// ---- polls: questions the admin sends to every player; each player sees the pop-up once (answer or skip) ----
// ---- mission votes: players thumb up/down each intelligence mission; the admin sees totals under Polls ----
S.opVotes = S.opVotes || {};
const OPV = () => (S.opVotes = S.opVotes || {});
const opVotesFor = uid => { const o = {}; for (const k in OPV()) if (S.opVotes[k][uid]) o[k] = S.opVotes[k][uid]; return o; };
const opVoteTotals = () => Object.keys(WP.COVERT).map(k => { const v = Object.values(OPV()[k] || {}); return { op: k, name: WP.COVERT[k].n, up: v.filter(x => x > 0).length, down: v.filter(x => x < 0).length }; });
const pollOpen = q => q && q.active && (!q.ends || q.ends > Date.now());
const pollPublic = q => ({ id: q.id, title: q.title, intro: q.intro, questions: q.questions, ends: q.ends || 0 });
const pollFor = uid => S.polls.filter(q => pollOpen(q) && !(q.answers || {})[uid] && !(q.skips || {})[uid]).slice(0, 3).map(pollPublic);
function sendTo(uid, event, data) { for (const c of clients) if (c.uid === uid) write(c, event, data); }
const isOnline = uid => [...clients].some(c => c.uid === uid);
// serialize once per nation (one copy for its owner, one public copy for everyone else) instead of once per connected player
// a nation's owner gets its own update at once; everyone else gets other nations' updates bundled, at most one per nation every 0.7 s
// (a busy nation can change several times a second, and every copy goes to every player: on phones that was a lot of data and redrawing)
const PUBQ = new Set(); let pubT = null;
// the bulky parts of a nation (GDP history, recent news and battles, trade deals) rarely change: pages that understand it get them only when they did, and keep their previous copy otherwise
const SLIMK = ['gdpHist', 'out', 'trades'], lastBig = new Map();
function flushPub() { pubT = null; if (!clients.size) { PUBQ.clear(); return; } const ids = [...PUBQ]; PUBQ.clear();
  for (const id of ids) { const n = S.docs['nations/' + id]; const pv = n == null ? null : publicView(n); const pub = `event: doc\ndata: ${JSON.stringify({ col: 'nations', id, data: pv })}\n\n`;
    let slim = pub; if (pv) { const prev = lastBig.get(id) || {}, now = {}, keep = []; const sv = { ...pv }; for (const k of SLIMK) { now[k] = JSON.stringify(pv[k] === undefined ? null : pv[k]); if (prev[k] === now[k]) { delete sv[k]; keep.push(k); } } lastBig.set(id, now); if (keep.length) { sv._k = keep; slim = `event: doc\ndata: ${JSON.stringify({ col: 'nations', id, data: sv })}\n\n`; } } else lastBig.delete(id);
    for (const c of clients) if (!(c.uid === id && n != null) && !(c.uid && wgOf(c.uid))) writeRaw(c, c.slim ? slim : pub); } }
function sendNation(id, now) {
  if (!clients.size) return; const n = S.docs['nations/' + id];
  if (n != null && !wgOf(id)) { let own = null; for (const c of clients) if (c.uid === id) { own = own || `event: doc\ndata: ${JSON.stringify({ col: 'nations', id, data: n })}\n\n`; writeRaw(c, own); } }
  PUBQ.add(id); if (now || n == null) { clearTimeout(pubT); flushPub(); } else if (!pubT) pubT = setTimeout(flushPub, 700);
}
function setDoc(col, id, data) { const key = col + '/' + id; if (data == null) delete S.docs[key]; else S.docs[key] = data; persist(); if (col === 'nations') sendNation(id); else broadcast('doc', { col, id, data: data == null ? null : data }); }
const playerVotes = v => Object.fromEntries(Object.entries(v || {}).filter(([u]) => !BOTS.isBot(u)));
const anonVotes = p => { const v = { ...(p.votes || {}) }; if (v[p.by] != null) { v['anon:' + p.id] = v[p.by]; delete v[p.by]; } return v; }; // the secret proposer's vote still counts, without their name
const councilView = () => ({ props: S.council.props.slice(0, 40).map(({ debts, net, ...p }) => (p.anon ? { ...p, by: null, votes: playerVotes(anonVotes(p)) } : { ...p, votes: playerVotes(p.votes) })), active: S.council.active, pacts: (S.council.pacts || []).filter(x => x.until > Date.now()), decl: (S.council.decl || []).filter(x => x.until > Date.now()) });
// the secret proposer of an anonymous resolution still has to see their own vote: they alone get a copy with their vote under their own name
const councilViewFor = uid => { const v = councilView(); S.council.props.slice(0, 40).forEach((p, i) => { if (p.anon && p.by === uid && v.props[i]) { const k = 'anon:' + p.id, x = v.props[i]; if (x.votes[k] != null) { x.votes = { ...x.votes, [uid]: x.votes[k] }; delete x.votes[k]; } x.mine = true; } }); return v; };
function councilCast() { if (!clients.size) return; const own = new Set(S.council.props.slice(0, 40).filter(p => p.anon).map(p => p.by)), pub = `event: council\ndata: ${JSON.stringify(councilView())}\n\n`; for (const c of clients) { if (own.has(c.uid)) write(c, 'council', councilViewFor(c.uid)); else writeRaw(c, pub); } }
// alliances: everyone sees names, flags, members, projects and treasuries; only members read their own message board
// one team per player: if old data ever lists someone in two teams, keep the team their nation points to
function blocRepair() { let fixed = 0; const blocs = S.blocs || {};
  for (const [id, b] of Object.entries(blocs)) b.members = (b.members || []).filter(m => { const n = S.docs['nations/' + m]; if (n && n.bloc && n.bloc !== id && blocs[n.bloc] && (blocs[n.bloc].members || []).includes(m)) { fixed++; return false; } return true; });
  if (fixed) { console.log('Removed', fixed, 'duplicate alliance memberships'); persist(); } }
// a wiretap is a poor line: the listener catches only some messages, with words missing. Which ones is fixed per listener and message, so re-reading never reveals more.
function tapHear(uid, wall, since) { const T = core.TAP, h = x => crypto.createHash('sha1').update('tap:' + since + ':' + uid + ':' + x).digest().readUInt32BE(0) / 4294967296, out = [];
  for (const m of wall) { if ((m.t || 0) < since) continue; const key = (m.t || 0) + ':' + (m.u || ''); if (h(key) >= T.hear) continue;
    const words = String(m.x || '').split(/(\s+)/); let kept = 0; const x = words.map((w, i) => { if (!w.trim()) return w; if (h(key + ':' + i) < T.drop) return '▒'.repeat(Math.min(6, Math.max(2, w.length))); kept++; return w; }).join('');
    out.push({ t: m.t, u: m.u, x, tap: 1 }); } return out; }
function blocsView(uid) { const me = S.docs['nations/' + uid], tap = me && me.tap && me.tap.until > Date.now() ? me.tap.b : null, tapSince = tap ? (me.tap.since || me.tap.until - core.TAP.h * HOUR) : 0; const out = {}; for (const [id, b] of Object.entries(S.blocs)) { const mem = (b.members || []).includes(uid); out[id] = { ...b, wall: mem ? (b.wall || []) : tap === id ? tapHear(uid, b.wall || [], tapSince) : [], /* a wiretap lets a spy read only what is said after the bug was planted, nothing else */ log: mem ? (b.log || []) : [], coSent: mem ? (b.coSent || {}) : {} }; } return out; }
const crisisView = () => S.crisis ? { ...S.crisis } : null;
const disView = () => S.dis.filter(d => Date.now() < d.until + 6 * HOUR);
function sendBlocs() { for (const c of clients) write(c, 'blocs', blocsView(c.uid)); }
function snapshot(uid) {
  const cols = {}; for (const c of COLS) cols[c] = {};
  for (const [p, d] of Object.entries(S.docs)) { const [c, id] = p.split('/'); if (!cols[c]) continue; cols[c][id] = c === 'nations' && id !== uid ? publicView(d) : d; }
  const wg_ = wgOf(uid); if (wg_) { cols.nations = {}; for (const u of [wg_.a, wg_.b]) if (wg_.A[u]) cols.nations[u] = u === uid ? wg_.A[u] : publicView(wg_.A[u]); } // in war games you see only the two of you
  const users = {}; for (const [id, u] of Object.entries(S.users)) if (!u.banned) users[id] = id === uid ? u.name : pubName(id); // others: nation name only
  const chaosRecapV = (() => { const l = S.chaosLast; if (!l || !l.recap || l.hide || Date.now() - l.end > 24 * 36e5 || meta(uid).czSeen === l.end) return null; /* each player sees the results once */ const i = (l.rank || []).findIndex(r => r.u === uid); return { end: l.end, mins: l.mins, ...l.recap, rows: (l.recap.rows || []).map(({ u, ...r }) => ({ ...r, me: u === uid })), me: i >= 0 ? { place: i + 1, gain: l.rank[i].gain } : null }; })();
  return { chaosRecap: chaosRecapV, seasonPend: (meta(uid).seasonPending || []).map(g => ({ lines: (g.lines || []).slice(0, 6), cash: g.cash || 0, xp: g.xp || 0 })).slice(-5), lastSeason: (HOF[HOF.length - 1] || {}).name || '', voteAt: meta(uid).voteT || 0, voteS: meta(uid).voteS || {}, cols, users, config: (({ boss, ...c }) => c)(effCfg()), awaySince: meta(uid).prevSeen || 0, council: councilViewFor(uid), polls: pollFor(uid), nukes: S.nukes.filter(x => Date.now() - x.t < 12 * HOUR), blocs: blocsView(uid), crisis: crisisView(), games: S.games, dis: disView(), real: realView(), camps: wg_ ? [] : S.camps, pirates: wg_ || S.config.pirates === false ? [] : S.pirates, pirNext: S.config.pirates === false ? 0 : S.nextPir || 0, wex: S.wex || null, merch: merchView(uid), ghost: gHostView(uid), cn: (() => { try { return cnLite(); } catch (e) { return null; } })(), resv: resvFor(uid), gnext: (() => { try { const G = S.games, c = gamesCfg(); if ((G && !G.over) || !c.auto || S.fresh || S.config.chaos) return 0; return S.nextGames || 0; } catch (e) { return 0; } })(), ww: S.ww, wg: wg_ ? { id: wg_.id, v: wg_.a === uid ? wg_.b : wg_.a, start: wg_.start, end: wg_.end } : null, wgSum: S.wgSum[uid] && Date.now() - (S.wgSum[uid].t || 0) < 12 * HOUR ? S.wgSum[uid] : null, mkt: mktView(true), duels: duelsView(), event: S.event, notes: (S.notes[uid] || []).slice(0, 60), mailUnread: (S.mail[uid] || []).filter(m => m.box === 'in' && !m.read).length, prefs: prefsOf(uid), muted: meta(uid).muted || [], vapid: PUSH.vapidPublic(S.vapid), pushOn: (S.push[uid] || []).length > 0, fallen: S.docs['nations/' + uid] ? null : (meta(uid).fallen || null), fallenList: fallenPub(), sup: SUPP ? SUPP.badges() : {}, tbCerts: ((S.tb && S.tb.certs && S.tb.certs[uid]) || []).filter(x => !x.seen).slice(0, 3), strikes: S.strikes.filter(x => Date.now() - x.t < 20 * 60e3), ver: gameFile().etag, burn: burnList(), ntests: S.ntests.filter(x => Date.now() - (x.fired || x.t) < 3 * 60e3 && !x.missed), ntestPending: S.ntestPending, finale: FIN && !FIN.preview && Date.now() < FIN.end + 20000 ? { ...FIN, now: Date.now() } : null, finaleReplay: finaleReplayFor(uid), spyOpt: spyOptList(), opVotes: opVotesFor(uid) };
}
// a visible heartbeat every 20 seconds: browsers that hear nothing for a while know their stream has stalled and reconnect
setInterval(() => { const hb = `event: hb\ndata: ${Date.now()}\n\n`; for (const c of clients) writeRaw(c, hb); }, 20000).unref();
// the Rising Power: a loud announcement when one rises (however it rose), and a reminder every few hours while it stands
const BOSS_REMIND_H = 3;
function bossAnnounce(W, id) { const n = W.A[id]; if (!n) return; S.bossAnn = id; S.bossRem = Date.now();
  systemMessage(`⚠️ WORLD THREAT: ${n.name} has become the RISING POWER, an AI superpower armed by foreign backers. It will grow, go nuclear and attack players. ⚔️ Attacking it costs NO aggression, and a war with it is FREE: no war upkeep, no GDP or stability hit. Every nation should fight it: declare war, hit its provinces and take its capital to bring it down. The whole world wins when it falls!`);
  broadcast('announce', { text: `⚠️ ${n.name} is the Rising Power! Attacking it costs no aggression. The whole world should fight it.` }); }
function bossWatch(W) { const id = Object.keys(W.A).find(k => BOTS.isBot(k) && W.A[k].ai && W.A[k].ai.boss); if (!id) { if (S.bossAnn) S.bossAnn = null; return; }
  if (S.bossAnn !== id) return bossAnnounce(W, id);
  if (Date.now() - (S.bossRem || 0) < BOSS_REMIND_H * HOUR) return; S.bossRem = Date.now(); const n = W.A[id], prov = core.hexesOf(W, id).length, fighting = Object.keys(W.A).filter(u => !BOTS.isBot(u) && core.atWar(W, u, id)).length;
  systemMessage(`⚔️ The Rising Power ${n.name} still stands with ${prov} province${prov === 1 ? '' : 's'}. ${fighting ? `${fighting} nation${fighting === 1 ? ' is' : 's are'} at war with it.` : 'No one is fighting it yet!'} Attacking it costs NO aggression. Join the fight and bring it down together.`); }
function systemMessage(text) { const doc = S.docs['chat/_system'] || { m: [] }; doc.m = [{ t: Date.now(), x: String(text).slice(0, 2000) }, ...(doc.m || [])].slice(0, 40); setDoc('chat', '_system', doc); }

// ---------- notifications (in-game bell + phone/desktop push) ----------
const prefsOf = uid => ({ ...DEFAULT_PREFS, ...(meta(uid).prefs || {}) });
function addNote(uid, kind, text, url) {
  if (!S.users[uid]) return; // AI nations have no inbox
  const n = { id: rid(), t: Date.now(), kind, text: String(text).slice(0, 1000), read: false };
  S.notes[uid] = [n, ...(S.notes[uid] || [])].slice(0, 100); persist();
  sendTo(uid, 'note', n);
  if (prefsOf(uid)[kind] !== false && !isOnline(uid)) pushTo(uid, { title: 'World Powers', body: n.text, url: url || '/play', tag: kind });
}
async function pushTo(uid, data) {
  const subs = S.push[uid] || []; if (!subs.length) return;
  for (const sub of subs.slice()) { const code = await PUSH.send(S.vapid, sub, data, 'mailto:admin@world-powers.game'); health.pushes++; if (code === 404 || code === 410) { S.push[uid] = (S.push[uid] || []).filter(s => s.endpoint !== sub.endpoint); persist(); } }
}

// ---------- the game world ----------
function nationsMap() { const A = Object.create(null); /* no prototype: ids like "__proto__" can never match a nation */ for (const [k, d] of Object.entries(S.docs)) if (k.startsWith('nations/')) A[k.slice(8)] = core.normalize(d); return A; }
// game settings as they apply right now, including any scheduled boost (double XP, double income, faster timers)
const BOOSTS = { xp2: 'Double XP', income2: 'Double income', cd50: 'Operations twice as fast' };
function effCfg() {
  const c = { ...S.config }, now = Date.now(); const on = S.schedule.filter(x => BOOSTS[x.type] && x.start <= now && now < x.end);
  for (const x of on) { if (x.type === 'xp2') c.xp *= 2; if (x.type === 'income2') c.income *= 2; if (x.type === 'cd50') c.cd *= .5; }
  if (on.length) c.boost = { label: on.map(x => x.label || BOOSTS[x.type]).join(' + '), end: Math.min(...on.map(x => x.end)) };
  if (S.map2) { c.map2 = 1; c.tall = 1; } if (S.map3) c.map3 = 1; // the bigger map, and the build-tall bonus that came with it
  if (S.chaosTimer && S.chaosTimer.at > now && !(S.chaos && S.chaos.on)) c.chaosAt = S.chaosTimer.at; // a heads-up countdown the owner set
  if (S.chaos && S.chaos.on) { const o = S.chaos.o || {}; const sd = !!S.chaos.sd, sp = (o.speed || 10) * (sd ? 2 : 1); c.chaos = { end: S.chaos.end, speed: sp, meter: Math.round(S.chaos.meter || 0), sd: sd ? S.chaos.sd : 0, sdAt: S.chaos.end - chaosSdMs(S.chaos), lead: sd ? S.chaos.lead || null : null }; c.tm = 1 / sp; c.income *= 3; c.protectH = o.noShield || sd ? 0 : c.protectH; c.boost = { label: `💥 Chaos world: weapons unlocked, timers ${o.speed || 10}× faster. Everything resets when it ends`, end: S.chaos.end }; }
  c.overPause = S.overPause || 0;
  c.season = S.seasons && S.seasons.cur && S.seasons.cur.status === 'live' ? S.seasons.cur.id : null;
  c.noAdmin = !!S.fresh; // no province limit inside a fresh-start season world
  if (S.fresh) { c.protectH = Math.min(c.protectH || 48, 24); c.electionH = Math.min(c.electionH || 72, 48); c.lastStandH = Math.min(c.lastStandH || 24, 12); if (now - (S.fresh.t || 0) < 48 * HOUR) c.aiBoss = false; } // season: 24 h new-nation protection, no Rising Power in the first 2 days
  { const se = S.seasons && S.seasons.cur; c.fresh = S.fresh && se && se.fresh ? { name: se.name, end: se.end || 0, n: se.n } : S.fresh ? { name: 'Season', end: 0 } : null; }
  c.reserve = resvCfg();
  c.countdown = S.countdown && S.countdown.at + 2 * HOUR > now ? { id: S.countdown.id, text: S.countdown.text, at: S.countdown.at } : null;
  c.bossPause = (S.bossFell || 0) + bossBreatherH() * HOUR > now; // a breather after the Rising Power falls
  return c;
}
const bossBreatherH = () => { const h = +((S.config.boss || {}).breatherH); return isFinite(h) && h >= 0 ? h : 48; };
// ===== SEASON SPOT RESERVATIONS (Dec 11, owner). While a fresh-start season is scheduled, anyone with an account can reserve the province they will
// start in at /reserve. Reservations live on the season (se.resv = { uid: { h, t, n } }), never sit within RESV.dist steps of each other, and once the
// season world opens each one is held for RESV.holdH hours: nobody else can found there or beside it, or settle it. Who reserved where is never sent out.
const RESV = { holdH: 72, dist: 2, changes: 40 };
const resvSe = () => { const se = S.seasons && S.seasons.cur; return se && se.fresh ? se : null; };
const resvOpen = () => { const se = resvSe(); return !!(se && se.status === 'scheduled' && !S.fresh && S.config.reserveOn !== false); };
function resvExt() { const se = resvSe(); if (!se || se.status !== 'live' || !S.fresh || S.fresh.id !== se.id || !se.resv) return null; const t = se.start + RESV.holdH * HOUR; if (Date.now() >= t) return null;
  const m = {}; let k = 0; for (const [u, r] of Object.entries(se.resv)) if (r && !S.docs['nations/' + u]) { m[r.h] = u; k++; } return k ? { m, t } : null; }
const resvFor = uid => { const x = resvExt(); if (!x) return null; const m = {}; for (const [h, u] of Object.entries(x.m)) m[h] = u === uid ? uid : '~'; return { m, t: x.t }; };
const resvCfg = () => { const se = resvSe(); if (resvOpen()) return { open: 1, n: se.n, name: se.name, at: se.start }; return null; };
const extW = () => ({ nct: ncTourExt(), resv: resvExt(), games: S.games, dis: S.dis, mkt: S.mkt, camps: S.camps, wild: S.wild, real: S.real, pir: S.config.pirates === false ? [] : S.pirates, ww: S.ww, wex: S.wex || null });
// ---------- THE REAL WORLD (Dec 5): refugees, pandemics, climate, currencies (each behind its own admin switch; core.js holds the rules) ----------
S.real = S.real && typeof S.real === 'object' ? S.real : {}; S.real.ref = Array.isArray(S.real.ref) ? S.real.ref : []; S.real.panHist = Array.isArray(S.real.panHist) ? S.real.panHist : []; if (S.real.pan === undefined) S.real.pan = null; if (S.real.clim === undefined) S.real.clim = null;
const REAL_FLAGS = ['realRes', 'fxOn', 'seasons', 'refugees', 'pandemic', 'climate'];
// ---------- NATION FUNDAMENTALS (Dec 5): one measure of how a nation is really doing, used by its currency and by its company on the exchange.
// Each part compares the nation with the world's middle nation (so it rises when a nation outgrows the rest). Hours played count: a nation whose leader is
// active is run better. Supporter status counts only a little (at most +3%), so money can never buy a strong currency or a soaring share price.
const FUND = { w: { gdp: .16, grow: .1, land: .1, dev: .07, mil: .12, pop: .07, gov: .08, pres: .05, act: .12, cash: .04, war: .05, sup: 0 }, supMax: .03, n: { gdp: 'Economy size', grow: 'Economic growth', land: 'Land', dev: 'Development', mil: 'Military power', pop: 'Population', gov: 'Stability and approval', pres: 'Prestige and medals', act: 'Leader activity (hours played)', cash: 'Treasury reserves', war: 'War record (last 24 hours)', sup: 'Supporter' } };
const hoursPlayed = (u, days) => { const m = S.meta[u] || {}, A_ = m.act || {}; let t = 0; for (let i = 0; i < (days || 3); i++) t += A_[today(Date.now() - i * 864e5)] || 0; return t / 60; };
// Dec 6 fix: economic growth is the GDP growth over the last 24 hours, on a log scale (so doubling counts the same for a small and a large nation). It used to compare
// today's GDP with the very first point on record, so a nation that started from almost nothing showed growth of thousands of percent a day and every established
// nation sat at the bottom of the scale. Nations with under 3 hours of history or a GDP under $100M at the start of the window count as average.
function gdpGrow(n) { const H = n.gdpHist || []; if (H.length < 2) return null; const last = H[H.length - 1], cut = last.t - 24 * HOUR; let then = H[0]; for (const h of H) { if (h.t <= cut) then = h; else break; }
  const hrs = (last.t - then.t) / HOUR; if (hrs < 3 || !(then.v >= 1e8) || !((n.gdp || 0) > 0)) return null; return Math.log((n.gdp || 0) / then.v) / hrs * 24; }
function fundAll(W) { const ids = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss)), now = Date.now(); if (!ids.length) return {};
  const WL = {}; const wl = u => WL[u] || (WL[u] = [0, 0]); for (const [k, d] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !d || !d.out) continue; const a_ = k.slice(8); for (const e of d.out) { if (e.type !== 'battle' || now - (e.t || 0) > 864e5) continue; if (e.win) { wl(a_)[0]++; wl(e.to)[1]++; } else { wl(a_)[1]++; wl(e.to)[0]++; } } }
  const raw = {}; for (const u of ids) { const n = W.A[u], H = n.gdpHist || [], gp = gdpGrow(n), wins = (WL[u] || [0, 0])[0], losses = (WL[u] || [0, 0])[1];
    raw[u] = { gdp: n.gdp || 0, grow: gp, land: core.hexesOf(W, u).length, dev: core.devTotal(W, u), mil: core.power(W, u), pop: n.pop || 0, gov: ((n.stability || 0) + (n.approval || 0)) / 2, pres: (n.prestige || 0) + ((n.medals || {}).g || 0) * 3 + ((n.medals || {}).s || 0) * 2 + ((n.medals || {}).b || 0), act: BOTS.isBot(u) || n.ai ? null : hoursPlayed(u, 3), cash: (n.cash || 0) / Math.max(1, n.gdp || 1), war: wins - losses, sup: !n.ai && SUPP ? (() => { try { return SUPP.tierOf(u) || 0; } catch (e) { return 0; } })() : 0 }; }
  const hum = ids.filter(u => !(W.A[u].ai || BOTS.isBot(u)) && now - ((S.meta[u] || {}).lastSeen || 0) < 3 * 864e5), base = hum.length >= 5 ? hum : ids; // compared with the human nations that played in the last 3 days, when there are enough of them
  const med = k => { const a = base.map(u => raw[u][k]).filter(x => x != null && isFinite(x)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; }, M = {}; for (const k of Object.keys(FUND.w)) M[k] = med(k);
  const lg = (x, m) => Math.max(-1.5, Math.min(1.5, Math.log((Math.max(0, x) + 1) / (Math.max(0, m) + 1)) / 2)), /* 20 times the middle nation is the top of the scale */ out = {};
  for (const u of ids) { const r = raw[u], p = {};
    p.gdp = lg(r.gdp, M.gdp); p.grow = r.grow == null ? 0 : Math.max(-1.5, Math.min(1.5, (r.grow - M.grow) * 5)); p.land = lg(r.land, M.land); p.dev = lg(r.dev, M.dev); p.mil = lg(r.mil, M.mil); p.pop = lg(r.pop, M.pop); p.gov = Math.max(-1.5, Math.min(1.5, (r.gov - M.gov) / 25));
    p.pres = lg(r.pres, M.pres); p.act = r.act == null || !(M.act > 0) ? 0 : lg(r.act, Math.max(.5, M.act)); p.cash = Math.max(-1, Math.min(1, (r.cash - M.cash) * 2)); p.war = Math.max(-1.5, Math.min(1.5, r.war / 4));
    let z = 0; for (const [k, w] of Object.entries(FUND.w)) z += (p[k] || 0) * w; z += Math.min(FUND.supMax, (r.sup || 0) * .01);
    out[u] = { z: Math.round(z * 1e4) / 1e4, p: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v * 1000) / 1000])), sup: r.sup || 0, hrs: r.act == null ? null : Math.round(r.act * 10) / 10, t: now }; }
  return out; }
function fundRun() { try { const W = mkWorld(), F = fundAll(W); if (!S.fundGrowV2) { S.fundGrowV2 = Date.now(); /* one-time: the growth fix moves every nation's score of fundamentals, so each company's starting point moves by the same amount and no share price jumps */ for (const [id, c] of Object.entries((S.pc && S.pc.co) || {})) { const n = W.A[id]; if (n && n.fund && isFinite(n.fund.z) && F[id] && c.zb != null) c.zb = Math.round((c.zb + F[id].z - n.fund.z) * 1e4) / 1e4; } } for (const [u, f] of Object.entries(F)) { const n = W.A[u]; if (!n) continue; n.fund = f; W.changed.add(u); } commit(W); } catch (e) { logErr('fundamentals: ' + (e.stack || e)); } }
setInterval(fundRun, 30 * 60e3).unref(); setTimeout(fundRun, 25e3).unref();
const realAny = () => REAL_FLAGS.some(k => S.config[k] === true);
function realView() { const R_ = S.real || {}, cfg = S.config || {}, v = { on: Object.fromEntries(REAL_FLAGS.map(k => [k, cfg[k] === true])) };
  if (cfg.refugees === true) v.ref = (R_.ref || []).slice(0, 20).map(w => ({ id: w.id, from: w.from, name: w.name, n: w.n, left: w.left, home: w.home || 0, why: w.why, t: w.t, acc: w.acc }));
  if (cfg.pandemic === true) { const p = R_.pan; v.pan = p ? { id: p.id, name: p.name, origin: p.origin, start: p.start, R0: p.R0, ifr: p.ifr, inf: p.inf, vac: p.vac, dead: p.dead, vax: p.vax, ok: p.ok, vaxBy: p.vaxBy, vaxT: p.vaxT, hist: (p.hist || []).slice(-120), pol: Object.fromEntries(Object.entries(S.docs).filter(([k, n]) => k.startsWith('nations/') && n && n.panP).map(([k, n]) => [k.slice(8), n.panP])) } : null; v.panHist = (R_.panHist || []).slice(0, 5); }
  if (cfg.climate === true) { const c = R_.clim || {}; v.clim = { T: c.T || core.CLIM.T0, hist: (c.hist || []).slice(-168), acc: c.acc || {}, em: c.em || {}, t: c.t || 0, cc: c.cc ? { round: c.cc.round || 0, goal: c.cc.goal, pool: c.cc.pool || 0, by: c.cc.by || {}, done: c.cc.done || 0, last: c.cc.last || null } : null }; } // Dec 12 fix: the carbon capture fund was never sent to players, so everyone saw $0 (0%)
  return v; }
function realLoop(W) { if (!realAny()) return; const now = Date.now(), R_ = S.real; let ch = false;
  if (!R_.t5 || now - R_.t5 >= 5 * 60e3) { const dtH = Math.min(1, R_.t5 ? (now - R_.t5) / HOUR : 5 / 60); R_.t5 = now; W.REAL = R_;
    if (S.config.refugees === true) { try { // new wars and nuclear strikes push people out
        const since = R_.bT || now - 10 * 60e3; for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n || !n.out) continue; for (const e of n.out) { if (e.type !== 'battle' || !e.win || !(e.t > since) || !W.A[e.to]) continue; const d = W.A[e.to]; core.refAdd(W, e.to, Math.min(3e5, (d.pop || 0) * .004), 'the fighting'); } }
        for (const x of S.nukes || []) if (x.t > since && W.A[x.to]) core.refAdd(W, x.to, Math.min(2e6, (W.A[x.to].pop || 0) * .02), 'a nuclear strike');
        R_.bT = now; core.refStep(W, dtH); } catch (e) { logErr('refugees: ' + (e.stack || e)); } }
    if (S.config.pandemic === true && R_.pan) { try { core.panStep(W, dtH, rng); } catch (e) { logErr('pandemic: ' + (e.stack || e)); } }
    ch = true; }
  if (!R_.tH || now - R_.tH >= HOUR) { R_.tH = now; W.REAL = R_;
    if (S.config.fxOn === true) try { for (const u of Object.keys(W.A)) core.curStep(W, u, rng); } catch (e) { logErr('currencies: ' + (e.stack || e)); }
    if (S.config.climate === true) try { const c = core.climStep(W); if (c.T >= 2.2 && S.config.refugees === true && (!R_.climRefT || now - R_.climRefT >= 12 * HOUR)) { R_.climRefT = now; // rising seas drive people inland and abroad
        for (const u of Object.keys(W.A)) { const n = W.A[u], hs = core.hexesOf(W, u); if (!n || !hs.length) continue; const risk = hs.filter(core.seaRisk).length / hs.length; if (risk >= .2) core.refAdd(W, u, (n.pop || 0) * .002 * core.seaLoss(c.T) * 2, 'the rising seas'); } } } catch (e) { logErr('climate: ' + (e.stack || e)); }
    if (S.config.refugees === true) try { for (const u of Object.keys(W.A)) { const n = W.A[u]; if (!n || n.cap == null || n.ai || BOTS.isBot(u) || (n.res && n.res.food >= 1)) continue; if (n.famT && now - n.famT < 6 * HOUR) continue; n.famT = now; core.refAdd(W, u, (n.pop || 0) * .003, 'famine'); } } catch (e) { logErr('famine: ' + (e.stack || e)); }
    if (S.config.pandemic === true && !R_.pan && humans(W).length >= 2 && now - ((R_.panHist[0] || {}).end || R_.panHist0 || 0) > 10 * 864e5 && rng() < 1 / 240) { try { core.panStart(W, null, rng); } catch (e) { logErr('pandemic start: ' + (e.stack || e)); } }
    ch = true; }
  if (ch || W.realch) { W.realch = false; R_.dirty = (R_.dirty || 0) + 1; if (now - (R_.sent || 0) > 20e3 || W.realBig) { R_.sent = now; try { broadcast('real', realView()); } catch (e) {} } } }
// FAIR SCORING: every 10 minutes each nation's score is sampled; rankings use the average of the last 12 hours (core.score reads it as n.rs)
S.scoreHist = S.scoreHist || {};
// one-time: Season 2 began with the real world's score history still in place, so the 12-hour average mixed real-world scores into the season rankings. Keep only what was sampled in the season.
if (!S.migSeasonRS && S.fresh) { S.migSeasonRS = 1; try { const t0 = (S.seasons && S.seasons.cur && S.seasons.cur.start) || S.fresh.t || Date.now(); for (const u of Object.keys(S.scoreHist)) { S.scoreHist[u] = (S.scoreHist[u] || []).filter(x => x[0] >= t0); if (!S.scoreHist[u].length) delete S.scoreHist[u]; }
  for (const [k, d] of Object.entries(S.docs)) if (k.startsWith('nations/') && d) { const h = S.scoreHist[k.slice(8)]; d.rs = h && h.length ? Math.round(h.reduce((a, x) => a + x[1], 0) / h.length) : null; } } catch (e) { logErr('Season score fix: ' + (e.stack || e)); } }
// one-time (Nov 29): the new season rule (development counts more, land past 20 provinces a little less) applies to the last 12 hours too.
// Every nation's stored samples move by the same amount the rule changes its score now, so the rankings switch over at once and the same way for everyone.
setTimeout(() => { try { if (S.migSeasScore1 || !S.fresh) return; S.migSeasScore1 = 1; const W = mkWorld(), out = [];
  for (const u of Object.keys(W.A)) { const h = S.scoreHist[u]; if (!h || !h.length) continue; const d = core.seasRuleDelta(W, u); if (!d) continue; for (const x of h) x[1] = Math.max(0, x[1] + d); const avg = Math.round(h.reduce((a, x) => a + x[1], 0) / h.length); if (W.A[u].rs !== avg) { W.A[u].rs = avg; W.changed.add(u); } if (!W.A[u].ai) out.push({ name: W.A[u].name, d }); }
  commit(W); S.seasScoreFix = { t: Date.now(), out }; audit('System', 'Season score rule applied to the 12-hour history', `${out.length} nations`); persist(true); } catch (e) { logErr('Season score history fix: ' + (e.stack || e)); } }, 8000);
// CONSTRUCTION BOOM: now and then (about once a day for an active player) a crew finishes early and the waiting upgrade is ready at once.
// Only for players online in the last 10 minutes, so they get to enjoy it, and only while they are actually waiting.
setInterval(() => { try { if (SHUTTING || chaosOn()) return; const now = Date.now(), W = mkWorld(); let any = false;
  for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai || !S.users[u] || !n.cd || !(n.cd.dev > now + 20e3)) continue; if (now - ((S.meta[u] || {}).lastSeen || 0) > 10 * 60e3) continue; if (rng() >= WP.DEV.boomP) continue;
    n.cd.dev = now; (n.log = n.log || []).unshift({ t: now, x: '🏗 Construction boom! A crew finished early: your next province upgrade is ready now.' }); n.log = n.log.slice(0, 120); W.changed.add(u); any = true;
    addNote(u, 'economy', '🏗 Construction boom! A crew finished early: your next province upgrade is ready now.'); sendTo(u, 'boom', { t: now }); }
  if (any) { commit(W); persist(); } } catch (e) { logErr('Construction boom: ' + (e.stack || e)); } }, 60e3).unref();
function fairSample() { try { S.scoreHist = S.scoreHist || {}; const W = mkWorld(); if (!core.fairOn(W)) return; const now = Date.now(), cut = now - core.FAIR.avgH * HOUR;
  for (const u of Object.keys(S.scoreHist)) if (!W.A[u]) delete S.scoreHist[u];
  for (const u of Object.keys(W.A)) { const h = S.scoreHist[u] = (S.scoreHist[u] || []).filter(x => x[0] >= cut); h.push([now, core.liveScore(W, u)]); const avg = Math.round(h.reduce((a, x) => a + x[1], 0) / h.length); if (W.A[u].rs !== avg) { W.A[u].rs = avg; W.changed.add(u); } }
  commit(W); persist(); } catch (e) { logErr('Fair score sample failed: ' + e.message); } }
// note when each nation joined its current bloc (from this update on), so bloc-mates kept for a day count as alliances in the fair score
function blocSince() { try { const now = Date.now(); for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n) continue; const id = k.slice(8); if (!n.bloc) { if (n.blocT) { delete n.blocT; delete n.blocId; } continue; } if (n.blocId !== n.bloc) { n.blocId = n.bloc; n.blocT = now; try { sendNation(id); } catch (e) {} } } } catch (e) { logErr('Bloc tracking failed: ' + e.message); } }
// SCORE BY THE HOUR (Dec 3): every nation's score, once an hour, kept for the whole season (and the last 30 days of the permanent world), so a season's race can be charted afterwards.
// Separate from scoreHist above, which is the 12-hour average the rankings use and is not touched.
function scoreHourly() { try { const now = Date.now(), key = S.fresh ? 's:' + ((S.seasons && S.seasons.cur && S.seasons.cur.id) || S.fresh.id) : 'world'; S.scoreHr = S.scoreHr || {}; const H = S.scoreHr[key] = S.scoreHr[key] || { t0: now, name: S.fresh ? ((S.seasons && S.seasons.cur && S.seasons.cur.name) || 'Season') : 'Permanent world', pts: [], names: {} };
  const last = H.pts[H.pts.length - 1]; if (last && now - last[0] < 55 * 60e3) return; const W = mkWorld(), row = {}; for (const u of Object.keys(W.A)) { if (W.A[u].ai) continue; row[u] = Math.round(core.liveScore(W, u)); H.names[u] = W.A[u].name; }
  H.pts.push([now, row]); if (H.pts.length > 720) H.pts = H.pts.slice(-720); const ks = Object.keys(S.scoreHr).filter(k => k !== 'world'); while (ks.length > 4) delete S.scoreHr[ks.shift()]; persist(); } catch (e) { try { logErr('Hourly score: ' + (e.stack || e)); } catch (x) {} } }
setInterval(scoreHourly, 5 * 60e3).unref(); setTimeout(scoreHourly, 40e3).unref();
// Dec 4: an alliance headquarters catches up by itself when its pool already covers a level (prices follow the members' income, which can fall in a war)
// one-time clean-up (Dec 4): take the catch-up announcements out of World Chat
if (!S.migHqMsg1) { S.migHqMsg1 = 1; const d_ = S.docs['chat/_system']; if (d_ && Array.isArray(d_.m)) { const n0 = d_.m.length; d_.m = d_.m.filter(x => !/alliance headquarters reached level/.test(x.x || '')); if (d_.m.length !== n0) S.docs['chat/_system'] = { ...d_ }; } }
function hqCatch() { try { if (!S.blocs) return; let W = null, any = false; for (const bl of Object.values(S.blocs)) { const hq = bl && bl.hq; if (!hq || !(hq.pool > 0) || (hq.lv || 0) >= core.HQ.levels) continue; W = W || mkWorld(); const need = hqNeed(W, bl), lv = Math.max(hq.lv || 0, need.filter(x => hq.pool >= x).length);
  if (lv > (hq.lv || 0)) { hq.lv = lv; any = true; /* quiet: only the members are told */ for (const m of bl.members || []) if (S.users[m]) addNote(m, 'diplo', `🏛 Your alliance headquarters reached level ${lv}.`); } }
  if (any) { persist(); try { sendBlocs(); } catch (e) {} } } catch (e) { try { logErr('HQ catch-up: ' + (e.stack || e)); } catch (x) {} } }
setInterval(hqCatch, 10 * 60e3).unref(); setTimeout(hqCatch, 30e3).unref();
/* Dec 12: a limited war for a province ends once that province is no longer the defender's, however that happened (for example the attacker was at its land limit and the land was freed instead) */
function goalSweep() { try { if (SHUTTING) return; const W = mkWorld(); const k = core.goalSweep(W); if (k) { commit(W); persist(); console.log('Limited wars ended by the sweep: ' + k); } } catch (e) { logErr('Goal sweep: ' + (e.stack || e)); } }
setInterval(goalSweep, 5 * 60e3).unref(); setTimeout(goalSweep, 45e3).unref();
setInterval(() => { blocSince(); fairSample(); }, 10 * 60e3).unref(); setTimeout(() => { blocSince(); fairSample(); }, 20e3).unref();
const mkWorld = () => { const W = core.world(nationsMap(), effCfg(), Date.now(), S.event, S.council, S.blocs, S.crisis, extW()); if (S.casino) { W.czJ = S.casino.jp; W.czT = S.casino.tourOff ? null : S.casino.tour; W.czJ2 = S.casino.jp2; } return W; };
// how long a nuclear missile takes to reach its target on everyone's globe (the client uses the same formula), plus the camera's lead-in
function nukeFlightMs(fx) { const a = core.P[fx.from], b = core.P[fx.h]; if (!a || !b) return 4000; const r = Math.PI / 180, s2 = Math.sin((b.c[1] - a.c[1]) * r / 2) ** 2 + Math.cos(a.c[1] * r) * Math.cos(b.c[1] * r) * Math.sin((b.c[0] - a.c[0]) * r / 2) ** 2, d = 2 * Math.asin(Math.min(1, Math.sqrt(s2))); return Math.round(Math.max(26000, Math.min(48000, 26000 + d * 9000)) + 1500); }
function commit(W) {
  for (const f of W.fallen || []) {
    { const was = S.docs['nations/' + f.id]; if (was && was.ai && was.ai.boss) { S.bossFell = Date.now(); systemMessage(`🎉 The Rising Power ${f.name} has fallen to ${f.byName}! The world is safe — for now. Another power may rise in ${bossBreatherH()} hours.`); broadcast('announce', { text: `The Rising Power ${f.name} has fallen!` }); } }
    try { if (!BOTS.isBot(f.id)) for (const A_ of [S.tb.acc, S.tb.sacc]) for (const B_ of (A_ && A_[f.id]) || []) if (B_.perk === 'insure' && !B_.adm && (!!B_.season) === !!S.fresh && Date.now() - B_.t >= (B_.end - B_.t) / 4 && !(((S.meta[f.id] || {}).ips || []).some(ip => ((S.meta[f.by] || {}).ips || []).includes(ip)))) { B_.r = 1; B_.end = Date.now(); B_.adm = 'ins'; } } catch (e) {} /* war insurance (not for a capital taken from the same network, or a bond bought moments before) */
    delete S.docs['nations/' + f.id];
    const rec = { t: f.t, id: f.id, name: f.name, color: f.color, by: f.by, byName: f.byName, days: Math.round(f.days * 10) / 10, rank: f.peakRank, leader: BOTS.isBot(f.id) ? null : (S.users[f.id] || {}).name || null, ai: BOTS.isBot(f.id), deadHand: f.deadHand || null };
    S.fallen.unshift(rec); S.fallen = S.fallen.slice(0, 100);
    try { if (S.config.cine !== false && !BOTS.isBot(f.id)) broadcast('cine', { k: 'capital', a: f.byName, b: f.name, t: Date.now() }); } catch (e) {}
    if (!BOTS.isBot(f.id)) { meta(f.id).fallen = rec; sendTo(f.id, 'fallen', rec); addNote(f.id, 'attack', `${f.name} has fallen. ${f.byName} captured your capital. You can found a new nation at any time.`); }
    sendNation(f.id);
    broadcast('announce', { text: `${f.name} has fallen to ${f.byName}.` }); broadcast('fallenlist', fallenPub());
  }
  rebelSpawn(W);
  for (const u of W.changed) { if (W.A[u]) S.docs['nations/' + u] = W.A[u]; sendNation(u); }
  if (W.bch) { W.bch = false; persist(); sendBlocs(); }
  if (W.crch) { W.crch = false; persist(); broadcast('crisis', crisisView()); }
  if (W.gch) { W.gch = false; persist(); broadcast('games', S.games); }
  if (W.disch) { W.disch = false; persist(); broadcast('dis', disView()); }
  if (W.realch) { W.realch = false; persist(); try { broadcast('real', realView()); } catch (e) {} }
  if (W.campch) { W.campch = false; persist(); broadcast('camps', S.camps); }
  if (W.wildch) { W.wildch = false; persist(); }
  if (W.pirch) { W.pirch = false; persist(); broadcast('pirates', S.config.pirates === false ? [] : S.pirates); }
  if (W.wexch) { W.wexch = false; persist(); broadcast('wex', S.wex || null); }
  if (W.mkch) { const full_ = W.mkch === 2; W.mkch = 0; persist(); broadcast('mkt', mktView(full_)); }
  if (W.changed.size) persist();
  for (const nt of W.notes) addNote(nt.u, nt.kind, nt.text);
  // nuclear tests: everyone online watches it happen
  for (const fx of W.ntestFx || []) {
    S.ntestPending.push(fx); if (fx.delay) broadcast('ntestwarn', fx);
    for (const id of Object.keys(S.users)) if (id !== fx.by && S.docs['nations/' + id]) addNote(id, 'war', fx.delay ? `☢ ${fx.byName} will conduct a nuclear test in ${oceanPhrase(fx.ocean)} in ${fx.delay} minutes. Watch it live on the globe.` : `☢ ${fx.byName} is conducting a nuclear test in ${oceanPhrase(fx.ocean)} right now. Watch the globe.`);
    armTest(fx);
  }
  W.ntestFx = [];
  if ((W.armFx || []).length) { for (const fx of W.armFx) broadcast('armor', fx); W.armFx = null; }
  if ((W.strikeFx || []).length) { const now = Date.now(); for (const fx of W.strikeFx) { broadcast('strike', fx); S.strikes.unshift(fx); S.strikeLog.unshift({ t: now, by: fx.by, byName: fx.byName, to: fx.to, toName: fx.toName, kind: fx.kind, n: fx.n, hits: fx.hits, lost: fx.lost, place: fx.place, target: fx.target }); if (!fx.dirty && !fx.noburn) { const b = S.burn[fx.h]; S.burn[fx.h] = { t: now, n: Math.min(20, (b && now - b.t < BURN_MS ? b.n : 0) + 1) }; } } S.strikes = S.strikes.filter(x => now - x.t < 20 * 60e3).slice(0, 80); S.strikeLog = S.strikeLog.slice(0, 400); burnList(); }
  try { if (S.config.cine !== false) for (const c of W.cine || []) broadcast('cine', { ...c, t: Date.now() }); W.cine = []; } catch (e) {}
  for (const fx of W.nukeFx || []) {
    try { if (S.config.cine !== false && !fx.intercepted && !(S.nukes || []).some(x => !x.intercepted)) broadcast('cine', { k: 'nuke', a: fx.byName, b: fx.toName, x: fx.place, h: fx.h, wait: nukeFlightMs(fx), t: Date.now() }); } catch (e) {}
    const t = fx.intercepted ? `🛡 NUCLEAR MISSILE INTERCEPTED: ${fx.toName}'s Golden Dome destroyed the missile ${fx.byName} fired at ${fx.place}.` : `☢ NUCLEAR DETONATION: ${fx.byName} ${fx.retaliation ? 'retaliated against' : 'struck'} ${fx.toName} at ${fx.place}. Fallout is spreading.`;
    // the chat line lands after the missile's flight, which everyone is watching
    const fl = nukeFlightMs(fx); setTimeout(() => systemMessage(t), fl); broadcast('nuke', fx); S.nukes.unshift(fx); S.nukes = S.nukes.slice(0, 50); try { chaosNukeHit(fx); } catch (e) { logErr('chaosNukeHit: ' + e.message); }
    if (!fx.intercepted) S.burn[fx.h] = { t: Date.now() + fl, n: 20 }; // ground zero burns for a day
    persist();
  }
  if (W.welcome) { systemMessage(W.welcome); broadcast('announce', { text: W.welcome }); }
}
const humans = W => Object.keys(W.A).filter(u => !BOTS.isBot(u));
// provinces that broke away become small AI nations (a few at most; beyond that the land is simply free to settle)
function rebelSpawn(W) {
  const list = W.breakaways || []; W.breakaways = []; if (!list.length) return;
  // provinces that went free are announced together (one message, not one per province)
  const freed = list.filter(b => b.free); if (freed.length) { S.freedQ = (S.freedQ || 0) + freed.length; S.freedLast = freed.slice(-3).map(b => core.pname(b.h)); }
  if (S.freedQ && Date.now() - (S.freedAt || 0) > 6 * 36e5) { systemMessage(`🏴 ${S.freedQ === 1 ? `${S.freedLast[0]} broke away from its empire and is` : `${S.freedQ} provinces broke away from empires recently (${S.freedLast.join(', ')}…) and are`} now free land anyone can settle.`); S.freedQ = 0; S.freedAt = Date.now(); }
  for (const b of list) {
    if (b.free) continue;
    if (S.config.noAI) { S.freedQ = (S.freedQ || 0) + 1; S.freedLast = [...(S.freedLast || []), core.pname(b.h)].slice(-3); continue; } // all AI off: the province simply becomes free land
    const rebels = Object.values(W.A).filter(n => n.ai && n.ai.rebel).length; if (rebels >= WP.REBEL.maxNations) { S.freedQ = (S.freedQ || 0) + 1; S.freedLast = [...(S.freedLast || []), core.pname(b.h)].slice(-3); continue; }
    const id = 'ai_' + crypto.randomBytes(5).toString('hex'), from = W.A[b.from]; const name = core.foundRebel(W, id, b.h, { color: BOTS.distinctColor(W), dev: b.dev, from: b.from, fromName: b.fromName, tech: from ? from.tech : 2 });
    if (name) { W.changed.add(id); systemMessage(`🏴 ${core.pname(b.h)} has declared independence from ${b.fromName} as ${name}. Its land is up for grabs.`); }
  }
}

// AI nations: keep the configured number, retiring the weakest as real players join.
function botTarget(W) { const real = humans(W).length; const want = Math.max(0, Math.min(30, +S.config.bots || 0)); return S.config.botRetire ? Math.max(0, want - Math.floor(real / 3)) : want; }
function removeBot(W, u, why) { const n = W.A[u]; if (!n) return; delete W.A[u]; W.changed.delete(u); for (const v of Object.keys(W.A)) if (W.A[v].rel && W.A[v].rel[u]) { delete W.A[v].rel[u]; W.changed.add(v); } setDoc('nations', u, null); W.OWN = core.computeOwn(W.A); void why /* Dec 12 (owner): AI nations leave quietly; nothing is posted in World Chat */; }
function manageBots(W) {
  if (S.config.noAI) { const ai = Object.keys(W.A).filter(u => BOTS.isBot(u)); for (const u of ai) removeBot(W, u); return; } // all AI off: any AI nation that appears (breakaway, Rising Power, anything) is removed and its land freed
  const bots = Object.keys(W.A).filter(u => BOTS.isBot(u) && !(W.A[u].ai && W.A[u].ai.rebel)); const target = botTarget(W); // breakaway nations don't count: they exist until someone conquers them
  if (bots.length < target) for (let i = 0; i < target - bots.length; i++) BOTS.spawn(W);
  else if (bots.length > target) { const weakest = bots.filter(b => !(W.A[b].ai && W.A[b].ai.boss)).sort((a, b) => core.score(W, a) - core.score(W, b))[0]; if (weakest) removeBot(W, weakest, 'retire'); } // the Rising Power is never quietly retired: it has to be beaten
}

// ---------- world crises ----------
const CRISIS_DEF = { auto: true, everyD: 4, hours: 24, diff: 'normal', types: ['pandemic', 'asteroid', 'aliens'] };
const crisisCfg = () => { const c = { ...CRISIS_DEF, ...(S.config.crisis || {}) }; c.types = (Array.isArray(c.types) ? c.types : CRISIS_DEF.types).filter(k => WP.CRISES[k]); return c; };
const crisisLive = () => !!(S.crisis && !S.crisis.over && Date.now() < S.crisis.end + 60e3);
function crisisStart(key, hours, diff, by) {
  const K = WP.CRISES[key]; if (!K) throw Object.assign(new Error('Unknown crisis.'), { status: 400 });
  if (crisisLive()) throw Object.assign(new Error('A world crisis is already under way. End it first.'), { status: 400 });
  hours = Math.max(2, Math.min(96, Math.round(+hours || crisisCfg().hours))); diff = WP.CRISIS.diff[diff] ? diff : 'normal';
  let W = mkWorld(); const now = Date.now(); let boss = null;
  if (key === 'boss') {
    if (S.config.noAI) throw Object.assign(new Error('All AI is turned off, so there is no Rising Power. Turn AI back on first.'), { status: 400 });
    boss = Object.keys(W.A).find(u => W.A[u].ai && W.A[u].ai.boss) || null;
    if (!boss) { if (!Object.keys(W.A).some(k => BOTS.isBot(k))) throw Object.assign(new Error('There are no AI nations to become the Rising Power.'), { status: 400 });
      S.bossFell = 0; W = mkWorld(); boss = BOTS.raiseBoss(W, W.cfg, '', true); if (!boss) throw Object.assign(new Error('Could not raise a Rising Power right now.'), { status: 400 }); commit(W); W = mkWorld(); }
  }
  S.crisis = { id: rid(), key, diff, start: now, end: now + hours * HOUR, goal: core.crisisGoal(W, diff), pool: 0, botPool: 0, contrib: {}, choice: {}, by: by || null };
  if (boss) { S.crisis.boss = boss; S.crisis.bossName = W.A[boss].name; S.crisis.bossProv0 = core.hexesOf(W, boss).length; }
  const t = `${K.ic} WORLD CRISIS — ${K.n}: ${K.d} ${key === 'boss' ? `Bring down ${S.crisis.bossName}` : `The world needs ${WP.moneyS(S.crisis.goal)}`} within ${hours} hours. Cooperate or exploit: choose on your Overview page.`;
  systemMessage(t); broadcast('announce', { text: `World crisis: ${K.n}` }); broadcast('crisis', crisisView());
  for (const u of Object.keys(S.users)) if (S.docs['nations/' + u]) addNote(u, 'event', t);
  persist(); return S.crisis;
}
function crisisFinish(W, ok, why) {
  const cr = S.crisis; if (!cr || cr.over) return; W.CR = cr; const K = WP.CRISES[cr.key];
  let line;
  if (ok === null) { cr.over = Date.now(); cr.ok = null; line = `${K.ic} The world crisis "${K.n}" was called off${why ? ` (${why})` : ''}.`; }
  else { line = core.crisisEnd(W, ok, rng); if (W.impact != null) { S.burn[W.impact] = { t: Date.now(), n: 20 }; burnList(); broadcast('firesout'); } }
  cr.result = line; S.crisisHist.unshift({ id: cr.id, key: cr.key, start: cr.start, over: cr.over, ok: cr.ok, goal: cr.goal, pool: cr.pool, top: cr.top || [], coop: Object.values(cr.choice || {}).filter(x => x === 'coop').length, exploit: Object.values(cr.choice || {}).filter(x => x === 'exploit').length, result: line });
  S.crisisHist = S.crisisHist.slice(0, 30); const c = crisisCfg(); S.nextCrisis = Date.now() + c.everyD * 864e5 * (.8 + rng() * .4);
  W.crch = true; systemMessage(line); broadcast('announce', { text: line.slice(0, 140) }); persist();
}
// AI nations take part: most cooperate and chip in a little now and then (never more than 45% of the goal in total, so players decide the outcome)
function crisisBots(W) {
  const cr = S.crisis; if (!core.crisisOn(W)) return;
  for (const u of Object.keys(W.A)) { if (!BOTS.isBot(u)) continue; const n = W.A[u]; if (n.ai && n.ai.boss) continue; const ch = (cr.choice || {})[u];
    if (!ch) { if (rng() < .03) { const ex = n.ai && n.ai.p === 'warlord' ? .6 : .12; try { core.exec(W, u, { c: 'crisis', op: rng() < ex ? 'exploit' : 'coop' }, rng); } catch (e) { if (!e.user) throw e; } } continue; }
    if (ch === 'coop' && cr.key !== 'boss' && (cr.botPool || 0) < cr.goal * WP.CRISIS.botShare && rng() < 1 / 40) { const a = Math.floor(Math.min((n.cash || 0) * .006, cr.goal * WP.CRISIS.botShare - (cr.botPool || 0))); if (a >= WP.CRISIS.minGive) try { core.exec(W, u, { c: 'crisis', op: 'give', amt: a }, rng); } catch (e) { if (!e.user) throw e; } }
  }
}
function crisisCheck(W) {
  const cr = S.crisis; if (!cr || cr.over) return; const now = Date.now(); W.CR = cr;
  if (cr.key === 'boss') { const b = W.A[cr.boss]; if (!b) return crisisFinish(W, true); if (!(b.ai && b.ai.boss)) return crisisFinish(W, null, 'its backers pulled out'); }
  else if ((cr.pool || 0) >= cr.goal) return crisisFinish(W, true);
  if (now >= cr.end) return crisisFinish(W, false);
}
function crisisLoop(W) {
  const now = Date.now(), c = crisisCfg();
  if (S.crisis && !S.crisis.over) { crisisBots(W); crisisCheck(W); return; }
  if (S.crisis && S.crisis.over && now - S.crisis.over > 12 * HOUR) { S.crisis = null; W.crch = true; }
  if (c.auto && c.types.length && now >= S.nextCrisis && !crisisLive() && humans(W).length >= 2) {
    const last = (S.crisisHist[0] || {}).key, pool = c.types.filter(k => k !== last); const key = (pool.length ? pool : c.types)[Math.floor(rng() * (pool.length || c.types.length))];
    S.nextCrisis = now + HOUR; setTimeout(() => { try { crisisStart(key, c.hours, c.diff, null); } catch (e) { S.nextCrisis = Date.now() + 6 * HOUR; } }, 0); // after this world update has been saved
  }
}
// ---------- the World Games ----------
const GAMES_DEF = { auto: true, everyD: 3, hours: 24 };
const gamesCfg = () => ({ ...GAMES_DEF, ...(S.config.games || {}) });
// Dec 8: HOSTING. Before each World Games one active nation at a time is offered the chance to host (a few hours each, then it passes on). The host's capital becomes the Games city everyone sees,
// and the host is paid when the Games end (core GHOST.pay tax collections + prestige). Nobody accepting means a neutral Games park. S.gHost = { offer: { u, until }, tried: [u], host: { u, h, name, city } }.
function gHostPub(n, u) { const h = n.cap, P_ = core.P || {}, city = (P_[h] && P_[h].n ? String(P_[h].n).split(',')[0].replace(/\s*\(.*?\)\s*/g, '').trim() : n.name); return { u, h, name: n.name, city, col: n.color || '#c9a24a' }; }
// ===== HOST'S GAMES STUDIO (Dec 11, owner). The nation hosting the World Games decorates its own land for everyone to see: venues on its provinces,
// a colour theme with border lights, banners and coastal flags, a name, motto, medal and mascot for the Games, a torch relay route, and an opening
// ceremony. All of it is for show only: nothing here changes any number in the game. It lives on the host record (host.deco), before and during the Games.
const GDECO = { themes: ['nation', 'gold', 'aurora', 'sunset', 'ocean', 'garden', 'festival'], venues: ['stadium', 'village', 'aqua', 'fan', 'barge'], mascots: ['fox', 'owl', 'bear', 'otter', 'hare', 'lynx', 'heron', 'turtle'],
  medals: ['laurel', 'sun', 'star', 'wave'], cers: ['fireworks', 'drones', 'parade'], dress: ['lights', 'banners', 'flags'], torchMax: 12, name: 28, motto: 60, welcome: 140 };
function gDecoHost(uid) { const G = S.games, H = S.gHost || {}; if (G && !G.over && G.host && G.host.u === uid) return { host: G.host, live: true }; if (H.host && H.host.u === uid && !(G && !G.over)) return { host: H.host, live: false }; return null; }
function gDecoSet(me, b) { if (S.config.gdecoOff) throw Object.assign(new Error('The Games studio is switched off right now.'), { status: 403 }); const X_ = gDecoHost(me.id); if (!X_) throw Object.assign(new Error('Only the nation hosting the World Games can decorate for them.'), { status: 403 });
  const n = S.docs['nations/' + me.id]; if (!n) throw Object.assign(new Error('Found a nation first.'), { status: 400 }); const host = X_.host, d = host.deco = host.deco && typeof host.deco === 'object' ? host.deco : {}, D = GDECO, bad = m => { throw Object.assign(new Error(m), { status: 400 }); };
  const own = h => Number.isInteger(h) && core.P[h] && n.hexes && n.hexes[h] != null, txt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  if (b.theme != null) { if (!D.themes.includes(b.theme)) bad('Choose one of the colour themes.'); d.theme = b.theme; }
  if (b.mascot != null) { if (b.mascot !== '' && !D.mascots.includes(b.mascot)) bad('Choose one of the mascots.'); d.mascot = b.mascot; }
  if (b.medal != null) { if (!D.medals.includes(b.medal)) bad('Choose one of the medal designs.'); d.medal = b.medal; }
  if (b.cer != null) { if (!D.cers.includes(b.cer)) bad('Choose one of the ceremonies.'); d.cer = b.cer; }
  for (const [k, max] of [['name', D.name], ['motto', D.motto], ['welcome', D.welcome], ['mname', 16]]) if (b[k] != null) { const t = txt(b[k], max); if (t && MOD.isProfane(t)) bad('Please choose different wording.'); d[k] = t; }
  if (b.dress && typeof b.dress === 'object') { d.dress = d.dress || {}; for (const k of D.dress) if (b.dress[k] != null) d.dress[k] = !!b.dress[k]; }
  if (b.venue != null) { const k = String(b.venue); if (!D.venues.includes(k)) bad('That is not one of the venues.'); d.venues = d.venues || {}; if (b.h == null || b.h === '') delete d.venues[k]; else { const h = Number(b.h); if (!own(h)) bad('Venues can only be placed on your own provinces.'); for (const o of D.venues) if (o !== k && d.venues[o] === h) delete d.venues[o]; d.venues[k] = h; } }
  if (b.torch != null) { if (X_.live) bad('The flame has already arrived. The route cannot change during the Games.'); const L = Array.isArray(b.torch) ? b.torch.map(Number) : []; if (L.length > D.torchMax) bad(`A relay can have up to ${D.torchMax} stops.`); if (L.some(h => !own(h))) bad('The relay can only run through your own provinces.'); if (L.some((h, i) => i && h === L[i - 1])) bad('Two stops in a row are the same province.');
    if (L.length < 2) delete d.torch; else d.torch = { r: L, t0: (d.torch && d.torch.t0) || Date.now() }; }
  d.t = Date.now(); persist();
  if (X_.live) broadcast('games', S.games); else for (const c of clients) write(c, 'ghost', gHostView(c.uid));
  return { ok: true, deco: d, ghost: gHostView(me.id) }; }
function gDecoPush() { const G = S.games; if (G && !G.over && G.host) broadcast('games', S.games); for (const c of clients) write(c, 'ghost', gHostView(c.uid)); }
function gHostView(uid) { const H = S.gHost || {}, W = null; void W; const o = H.offer && H.offer.u === uid && H.offer.until > Date.now() ? H.offer.until : 0; return { offer: o, host: H.host || null, pay: core.GHOST.pay, prestige: core.GHOST.prestige, studioOff: !!S.config.gdecoOff }; }
function gHostLoop(W) { const now = Date.now(), G = S.games, c = gamesCfg(), HC = core.GHOST; if ((G && !G.over) || !c.auto || !S.nextGames || S.fresh || S.config.chaos) return; const H = S.gHost = S.gHost || { tried: [] }; H.tried = H.tried || [];
  if (H.host) { if (!W.A[H.host.u]) H.host = null; return; } if (now < S.nextGames - HC.leadH * HOUR) return;
  if (H.offer) { if (H.offer.until > now && W.A[H.offer.u]) return; H.offer = null; }
  const last = (S.gamesHist[0] || {}).host, pool = Object.keys(W.A).filter(u => { const n = W.A[u]; return n && !n.ai && !BOTS.isBot(u) && S.users[u] && !S.users[u].banned && !S.users[u].guest && n.cap != null && !H.tried.includes(u) && u !== last && now - ((S.meta[u] || {}).lastSeen || 0) < HC.seenD * 864e5; });
  if (!pool.length) return; const u = pool[Math.floor(rng() * pool.length)]; H.tried.push(u); H.offer = { u, until: Math.min(now + HC.offerH * HOUR, Math.max(now + 30 * 60e3, S.nextGames - 5 * 60e3)) };
  addNote(u, 'event', `🏟 ${W.A[u].name} has been chosen to host the next World Games! Say yes within ${HC.offerH} hours on the World Games page: your capital becomes the Games city everyone sees, and you are paid ${HC.pay} tax collections and ${HC.prestige} prestige when the Games end.`); sendTo(u, 'ghost', gHostView(u)); persist(); }
function gHostAnswer(me, yes) { const H = S.gHost || {}, now = Date.now(); if (!H.offer || H.offer.u !== me.id || H.offer.until <= now) throw Object.assign(new Error('That offer is no longer open.'), { status: 400 }); const n = S.docs['nations/' + me.id]; if (!n) throw Object.assign(new Error('Found a nation first.'), { status: 400 });
  H.offer = null; if (!yes) { persist(); sendTo(me.id, 'ghost', gHostView(me.id)); return { msg: 'You passed on hosting. The offer goes to another nation.', ghost: gHostView(me.id) }; }
  H.host = gHostPub(n, me.id); audit(n.name, 'Agreed to host the World Games', n.name, H.host.city); systemMessage(`🏟 ${n.name} will host the next World Games, in ${H.host.city}!`); for (const c of clients) write(c, 'ghost', gHostView(c.uid)); persist();
  return { msg: `🏟 ${H.host.city} will host the next World Games! You are paid when they end.`, ghost: gHostView(me.id) }; }
function gamesStart(hours, by) {
  if (S.games && !S.games.over) throw Object.assign(new Error('The World Games are already on.'), { status: 400 });
  hours = Math.max(2, Math.min(96, Math.round(+hours || gamesCfg().hours))); const now = Date.now();
  let vet_ = {}; try { if (S.games && S.games.v2 && S.games.res) vet_ = core.gVets(S.games); } catch (e) { logErr('games vets: ' + (e.stack || e)); } // medal winners of the Games that just ended come back in form
  S.games = { id: rid(), v2: 1, order: core.GM2.order.slice(), start: now, end: now + hours * HOUR, ent: {}, tr: {}, res: {}, spent: {}, by: by || null, vet: vet_ };
  { const H = S.gHost || {}, hn = H.host && S.docs['nations/' + H.host.u]; if (hn && hn.cap != null) { S.games.host = gHostPub(hn, H.host.u); if (H.host.deco) S.games.host.deco = H.host.deco; } S.gHost = { tried: [] }; }
  const GO_ = core.gOrd(S.games), first = core.GM2.ev[GO_[0]], ft = Math.round((S.games.end - now) / (GO_.length + 1) / 60e3);
  const t = `🏅 THE WORLD GAMES HAVE BEGUN! ${GO_.length} events over ${hours} hours: ${GO_.map(k => core.GM2.ev[k].ic + ' ' + core.GM2.ev[k].n).join(', ')}.${S.games.host ? ` This time they are held in ${S.games.host.city}, hosted by ${S.games.host.name}.${S.games.host.deco && S.games.host.deco.name ? ` Welcome to ${S.games.host.deco.name}!` : ''}${S.games.host.deco && S.games.host.deco.welcome ? ` ${S.games.host.name} says: “${S.games.host.deco.welcome}”` : ''}` : ''} Every nation has a squad of six athletes: train them, pick who competes and how hard they go. The first event, the ${first.n}, starts in ${ft >= 60 ? Math.round(ft / 60) + ' hours' : ft + ' minutes'}. Open the Games on your Overview page.`;
  systemMessage(t); broadcast('announce', { text: 'The World Games have begun!' }); broadcast('games', S.games); for (const u of Object.keys(S.users)) if (S.docs['nations/' + u]) addNote(u, 'event', t); persist();
}
function gamesFinish(W) { const G = S.games; if (!G || G.over) return; W.G = G; const line = core.gamesEnd(W); S.gamesHist.unshift({ id: G.id, start: G.start, over: G.over, results: G.results, host: G.host ? G.host.u : null, champ: G.champ || null }); S.gamesHist = S.gamesHist.slice(0, 20); S.nextGames = Date.now() + gamesCfg().everyD * 864e5 * (.85 + rng() * .3); W.gch = true; systemMessage(line); broadcast('announce', { text: line.slice(0, 140) }); persist(); }
function gamesLoop(W) {
  const now = Date.now(), c = gamesCfg(), G = S.games;
  if (G && !G.over) {
    if (now >= G.end && !G.v2) return gamesFinish(W);
    if (G.v2) { // second edition: run each event at its time; computer nations put in their best athlete for it
      try { W.G = G; core.gStoryTick(W, G, rng, .5); } catch (e) { logErr('athlete stories: ' + (e.stack || e)); }
      for (const ev of core.gOrd(G)) { if ((G.res || {})[ev] || now < core.gEvT(G, ev)) continue; W.G = G; G.ent = G.ent || {}; G.ent[ev] = G.ent[ev] || {};
        for (const u of Object.keys(W.A)) { const n = W.A[u]; if (!n || !(n.ai || BOTS.isBot(u)) || n.cap == null || (n.ai && n.ai.boss) || G.ent[ev][u] || rng() > .7) continue; const sq = core.gSquad(G, u); let best = null, bv = -1; for (const a of sq) { if (core.gUses(G, u, a.i).length >= core.GM2.twoEv || !core.gAvail(G, u, a.i, now)) continue; const v = core.gBase(a, ev); if (v > bv) { bv = v; best = a.i; } } if (best != null) G.ent[ev][u] = { a: best, tac: rng() < .2 ? 'allout' : rng() < .3 ? 'safe' : 'steady', t: now, bot: 1 }; }
        const r = core.gamesRun(W, ev, rng); if (r) { const E = core.GM2.ev[ev], top = r.rows.filter(x => !x.dnf).slice(0, 3); void top; systemMessage(`${E.ic} WORLD GAMES · The ${E.n} final is over. Watch it on the World Games page to see who took the medals.`); /* Dec 12 (owner): no spoilers in chat */ broadcast('games', S.games); persist(); } }
      if (now >= G.end) return gamesFinish(W);
      return; }
    const tot = Object.values(G.spent || {}).reduce((a, b) => a + b, 0);
    for (const u of Object.keys(W.A)) { if (!BOTS.isBot(u) || rng() > 1 / 60) continue; const n = W.A[u]; if (n.ai && n.ai.boss) continue; if ((G.botSpent || 0) > Math.max(5e7, tot * WP.GAMES.botShare)) break;
      const cat = Object.keys(WP.GAMES.cats)[Math.floor(rng() * 3)], a = Math.floor((n.cash || 0) * .004); if (a >= WP.GAMES.minGive) try { core.exec(W, u, { c: 'games', cat, amt: a }, rng); } catch (e) { if (!e.user) throw e; } }
    return;
  }
  if (G && G.over && G.cards && Object.keys(G.cards).length) { G.cards = {}; W.gch = true; } /* stories left over from before the fix */
  if (G && G.over && now - G.over > 12 * HOUR) { S.games = null; W.gch = true; }
  try { gHostLoop(W); } catch (e) { logErr('gHostLoop: ' + (e.stack || e)); }
  if (c.auto && now >= S.nextGames && humans(W).length >= 2) { S.nextGames = now + HOUR; setTimeout(() => { try { gamesStart(c.hours, null); } catch (e) {} }, 0); }
}
// ---------- natural disasters ----------
const DIS_DEF = { auto: true, everyH: 6 };
const disCfg = () => ({ ...DIS_DEF, ...(S.config.dis || {}) });
function disasterStrike(W, u, kind, catIn) {
  const ids = u ? [u] : Object.keys(W.A).filter(v => core.hexesOf(W, v).length && !(W.A[v].ai && W.A[v].ai.boss)); if (!ids.length) return null;
  const v = ids[Math.floor(rng() * ids.length)], hs = core.hexesOf(W, v), h = hs[Math.floor(rng() * hs.length)], p = core.P[h], lat = p.c ? Math.abs(p.c[1]) : 0;
  // the land decides what can happen there: mountains shake and erupt, coasts take storms and waves, the cold gets blizzards, plains get tornadoes, dry land burns and parches
  const pick = L => { const t = L.reduce((a, b) => a + b[1], 0); let r = rng() * t; for (const [k, w] of L) { r -= w; if (r <= 0) return k; } return L[0][0]; };
  const opts = lat > 58 || p.t === 'D' && lat > 60 ? [['blizzard', 6], ['quake', 1]] : p.m ? [['quake', 4], ['volcano', 3], ['blizzard', lat > 40 ? 1 : 0], ['fire', 1]] : p.co ? [['storm', 4], ['tsunami', 2], ['flood', 2], ['quake', 1]] : p.t === 'D' ? [['drought', 4], ['fire', 2], ['quake', 1]] : p.t === 'P' || p.t === 'F' ? [['tornado', 3], ['fire', 2], ['flood', p.r ? 3 : 1], ['drought', 2]] : [['fire', 3], ['flood', p.r ? 3 : 1], ['quake', 1]];
  kind = WP.DISASTER[kind] && kind.length < 9 && WP.DISASTER[kind].n ? kind : pick(opts.filter(x => x[1] > 0));
  const cat = catIn >= 1 && catIn <= 5 ? Math.round(catIn) : (() => { let r = rng(); for (let i = 0; i < 5; i++) { r -= WP.DISASTER.catW[i]; if (r <= 0) return i + 1; } return 1; })();
  const rec = core.disasterHit(W, v, h, kind, cat); if (!rec) return null; if (S.config.refugees === true && cat >= 3) { W.REAL = S.real; try { core.refAdd(W, v, (rec.lost || 0) * 2 + (W.A[v].pop || 0) * .002 * cat, 'the ' + (WP.DISASTER[kind] || { n: 'disaster' }).n.toLowerCase()); } catch (e) {} } S.dis.unshift(rec); S.dis = S.dis.filter(d => Date.now() < d.until + 24 * HOUR).slice(0, 30); W.disch = true;
  if (['fire', 'quake', 'volcano'].includes(kind)) { S.burn[h] = { t: Date.now(), n: kind === 'fire' ? 4 + cat * 2 : kind === 'volcano' ? 6 + cat * 2 : 2 + cat }; for (const k of rec.spill || []) S.burn[k] = { t: Date.now(), n: 2 + cat }; try { burnList(); } catch (e) {} }
  const K = WP.DISASTER[kind]; if (false) systemMessage(`${K.ic} DISASTER: ${/^[aeiou]/i.test(K.n) ? 'an' : 'a'} ${K.n.toLowerCase()} (${rec.mag}) has struck ${rec.place} in ${rec.name}. ${WP.num(rec.lost)} people lost. Send relief from your Overview page to earn prestige.`);
  const fx = { id: rec.id, kind, cat, mag: rec.mag, h, c: rec.c, place: rec.place, name: rec.name, u: v, lost: rec.lost, hs: [h, ...(rec.spill || [])], n: 1 + (rec.spill || []).length, t: Date.now() };
  if (['quake', 'volcano', 'tsunami'].includes(kind) && rec.c) broadcast('cata', { ...fx, dis: 1 }); broadcast('disfx', fx); return rec;
}
// ===================== WAR GAMES: a private one-hour battle between two players =====================
// When both agree, their real nations are frozen exactly as they are (nothing ticks, nobody can attack them) and the two fight
// on copies in a world that holds only the two of them. When the hour is up, or either side ends it, both get a detailed
// summary and their real nations carry on from the frozen point, with every timer moved on by the time the battle took.
const WG_OK = new Set(['act', 'decide', 'attack', 'strike', 'heavy', 'mun', 'tax', 'budget', 'autofire', 'autobuy', 'dome', 'domeup', 'domefix', 'outpost', 'outpostrm', 'pu', 'reserve', 'standby', 'upg', 'program', 'develop', 'refine', 'office', 'hideguide', 'market', 'law', 'gov']);
const WG_NUKE = new Set(['nuke', 'ntest', 'warhead', 'launch', 'dirty', 'disarm']);
const wgClone = o => JSON.parse(JSON.stringify(o));
function wgWorld(g) { const cfg = { ...effCfg(), weakRule: false, protectH: 0, war: true, conquest: true, chaos: undefined, fresh: null, boost: undefined }; return core.world(g.A, cfg, Date.now(), null, null, {}, null, { games: null, dis: [], mkt: null, camps: [] }); }
function wgBegin(a, b) {
  const da = S.docs['nations/' + a], db = S.docs['nations/' + b]; if (!da || !db || wgOf(a) || wgOf(b) || S.fresh || chaosOn()) return false;
  const now = Date.now(), end = now + WP.WARGAME.h * HOUR, id = crypto.randomBytes(5).toString('hex');
  const g = { id, a, b, start: now, end, snap: { [a]: wgClone(da), [b]: wgClone(db) }, A: {}, log: [] };
  for (const [u, v] of [[a, b], [b, a]]) { const n = wgClone(S.docs['nations/' + u]); n.rel = { [v]: { war: now - 3 * HOUR } }; // already at war and mobilized: the fighting can start at once
    for (const k of ['bloc', 'overlord', 'vassalT', 'shield', 'exped', 'exinv', 'wg', 'wgin', 'wgz', 'embargo', 'trades', 'tap', 'lastStand', 'regroup']) delete n[k]; n.cd = { ...(n.cd || {}) }; delete n.cd.attack; n.lastTick = now; g.A[u] = n; }
  S.wgs[id] = g; da.wgz = end; db.wgz = end; // the real nations: frozen
  for (const u of [a, b]) { sendNation(u, true); addNote(u, 'war', `🎯 War games with ${(u === a ? db : da).name} have begun: one hour, just the two of you. Your real nation is frozen and comes back exactly as it was.`); }
  persist(); for (const u of [a, b]) sendTo(u, 'reload', { t: now }); return true;
}
function wgSend(g) { for (const c of clients) { if (c.uid !== g.a && c.uid !== g.b) continue; for (const u of [g.a, g.b]) { const n = g.A[u]; if (n) write(c, 'doc', { col: 'nations', id: u, data: u === c.uid ? n : publicView(n) }); } } }
function wgCommit(g, W) {
  for (const nt of W.notes || []) if (nt.u === g.a || nt.u === g.b) sendTo(nt.u, 'wgnote', { text: nt.text });
  for (const fx of W.strikeFx || []) { for (const u of [g.a, g.b]) sendTo(u, 'strike', fx); g.log.push({ t: Date.now(), by: fx.by, k: 'strike', kind: fx.kind, n: fx.n || 0, hits: fx.hits || 0, icept: fx.icept || 0, place: fx.place || '' }); }
  for (const fx of W.armFx || []) for (const u of [g.a, g.b]) sendTo(u, 'armor', fx);
  g.log = g.log.slice(-200); persist(); wgSend(g);
  if ((W.fallen || []).length) wgFinish(g, 'A capital fell.');
}
function wgCmd(g, me, b, res) {
  const c = String(b && b.c || '');
  if (c === 'wargame' && b.op === 'end') { wgFinish(g, `${(g.A[me.id] || {}).name || 'One side'} ended the battle early.`); return send(res, 200, { ok: true, msg: 'War games ended.' }); }
  if (WG_NUKE.has(c)) return send(res, 400, { error: 'No nuclear weapons in war games: conventional forces only.' });
  if (!WG_OK.has(c)) return send(res, 400, { error: 'That is not available during war games. End the battle to go back to the normal game.' });
  if (Date.now() >= g.end) { wgFinish(g, 'Time is up.'); return send(res, 400, { error: 'The war games are over.' }); }
  const W = wgWorld(g); let r;
  try { r = core.exec(W, me.id, b, rng); } catch (e) { if (e.user) return send(res, 400, { error: e.message }); throw e; }
  if (r.battle) { const x = r.battle; g.log.push({ t: Date.now(), by: me.id, k: 'battle', h: x.h, place: core.pname(x.h), win: !!x.win, X: x.X || 0, air: x.air || 0, lossA: x.lossA || 0, lossD: x.lossD || 0, airA: x.airLostA || 0, airD: x.airLostD || 0, atk: x.atk || 0, def: x.def || 0, mode: x.mode, naval: x.naval ? { win: !!x.naval.win, lostA: x.naval.lostA, lostD: x.naval.lostD } : undefined }); }
  else if (c === 'heavy' && !(W.strikeFx || []).length) g.log.push({ t: Date.now(), by: me.id, k: 'heavy', msg: String(r.msg || '').slice(0, 200) });
  wgCommit(g, W);
  return send(res, 200, { ok: true, msg: r.msg, battle: r.battle, promoted: null, selHex: W.selHex != null ? W.selHex : null, me: g.A[me.id] || null });
}
function wgFinish(g, why) {
  if (!S.wgs[g.id]) return; delete S.wgs[g.id]; const now = Date.now(), d = now - g.start;
  const side = u => { const s0 = g.snap[u], e = g.A[u] || s0, h0 = Object.keys(s0.hexes || {}), h1 = Object.keys(e.hexes || {}); const f = k => ({ start: Math.round(s0[k] || 0), end: Math.round(e[k] || 0) });
    return { id: u, name: s0.name, color: s0.color, troops: f('troops'), air: f('air'), ships: f('ships'), tanks: f('tanks'), cash: f('cash'), prov: { start: h0.length, end: h1.length }, took: h1.filter(h => !h0.includes(h)).map(h => core.pname(+h)), lost: h0.filter(h => !h1.includes(h)).map(h => core.pname(+h)),
      attacks: g.log.filter(x => x.by === u && x.k === 'battle').length, wins: g.log.filter(x => x.by === u && x.k === 'battle' && x.win).length, strikes: g.log.filter(x => x.by === u && x.k !== 'battle').length }; };
  const A_ = side(g.a), B_ = side(g.b), lossShare = s => s.troops.start > 0 ? Math.max(0, s.troops.start - s.troops.end) / s.troops.start : 0;
  let win = null; if (A_.took.length !== B_.took.length) win = A_.took.length > B_.took.length ? g.a : g.b; else if (g.log.length && Math.abs(lossShare(A_) - lossShare(B_)) > .005) win = lossShare(A_) < lossShare(B_) ? g.a : g.b;
  const sum = { id: g.id, t: now, mins: Math.max(1, Math.round(d / 60e3)), why, win, sides: [A_, B_], log: g.log.slice(-80) };
  for (const u of [g.a, g.b]) { const sn = g.snap[u]; if (!sn || !S.users[u]) continue;
    chaosShift(sn, g.start, g.start + 400 * 864e5, d, false); if (typeof sn.lastTick === 'number') sn.lastTick += d; if (typeof sn.nextCard === 'number' && sn.nextCard <= g.start) sn.nextCard += d; delete sn.wgz; if (sn.wgin) { delete sn.wgin[g.a]; delete sn.wgin[g.b]; }
    S.docs['nations/' + u] = sn; S.wgSum[u] = sum; sendNation(u, true);
    addNote(u, 'war', `🎯 War games with ${(u === g.a ? B_ : A_).name} are over${win ? (win === u ? ': you won' : ': they won') : ': a draw'}. Your nation is back exactly as you left it. The full summary is on your screen.`); }
  persist(); for (const u of [g.a, g.b]) sendTo(u, 'reload', { t: now });
}
function wgLoop() { const now = Date.now(); for (const g of Object.values(S.wgs)) { try { if (now >= g.end || !S.users[g.a] || !S.users[g.b] || !g.A[g.a] || !g.A[g.b]) { wgFinish(g, now >= g.end ? 'Time is up.' : 'One side is gone.'); continue; }
    const W = wgWorld(g); let ch = false; for (const u of [g.a, g.b]) if (core.tick(W, u, true, rng)) ch = true; if (ch || W.changed.size) wgCommit(g, W); } catch (e) { logErr('War games: ' + (e.stack || e)); try { wgFinish(g, 'The battle was stopped.'); } catch (e2) {} } } }
const wgFinishAll = why => { for (const g of Object.values(S.wgs)) try { wgFinish(g, why); } catch (e) { logErr(e.stack || e); } };
// ===================== WORLD STOCK EXCHANGE =====================
// Prices live on the server only. A price step uses fresh randomness drawn at that moment, so the next price cannot be known by anyone
// in advance (it is not stored anywhere, not even in a backup). Orders fill at the NEXT step, never at the price on screen. Nobody's
// trades move a price. Every step is chained to the one before by a fingerprint, so the record cannot be quietly rewritten.
const SX = WP.SX, SXK = WP.SXK, SX_ALL = [...SXK, SX.idx.k], SX_TICK = SX.tickMin * 60e3, SX_STEP = SX.stepS * 1e3, SX_REC = 5 /* the tamper-proof record keeps every 5th one-second step */, SX_LIVE = Math.round(3600 / (SX.stepS * SX_REC));
let SXTK = []; // the last 20 minutes of one-second prices, for the live chart (kept in memory only, so the save file does not grow)
if (!S.sx || !S.sx.p) S.sx = { p: Object.fromEntries(SXK.map(k => [k, SX.base])), F: {}, comp: {}, bud: {}, n: 0, log: [], m5: [], hr: [], news: [], fees: 0, vol: 0, chain: '', next: 0, last: Date.now(), mk: null };
// one-time: the exchange used to step every 5 minutes. Keep that day of prices for the charts, and shrink the running event average to the new small steps.
if (!S.sx.m5) { S.sx.m5 = (S.sx.log || []).map(x => ({ t: x.t, p: x.p })); for (const k of Object.keys(S.sx.comp || {})) S.sx.comp[k] /= SX_TICK / 5e3; }
// one-time (Nov 29): steps went from every 5 seconds to every second, so the running event average shrinks to match
if (!S.migSxCalm1) { S.migSxCalm1 = 1; if (S.sx && S.sx.vr) for (const k of Object.keys(S.sx.vr)) S.sx.vr[k] = Math.min(S.sx.vr[k], S.sx.vt || 1); } // Dec 3: every company was stuck at its stormiest; start them from today's normal
if (!S.migSx1s) { S.migSx1s = 1; for (const k of Object.keys(S.sx.comp || {})) S.sx.comp[k] /= 5; }
// one-time: the exchange reported the last Chaos world's strikes and nukes as market news. Take those lines out.
if (!S.migSxChaos) { S.migSxChaos = 1; const c = S.chaosLast; if (c && c.t && c.end) S.sx.news = (S.sx.news || []).filter(x => x.split || !(x.t >= c.t && x.t <= c.end + 90e3)); }
// one-time: the strikes on Kingdom of Varn on Nov 27 (6:30 to 8:15 PM Mountain) were meant for the Rising Power. Take their lines out of the market news.
if (!S.migSxVarn) { S.migSxVarn = 1; const a = Date.parse('2026-11-28T01:30:00Z'), b = Date.parse('2026-11-28T03:15:00Z'); S.sx.news = (S.sx.news || []).filter(x => x.split || !(x.t >= a && x.t <= b && (x.ev || []).every(e => ['strike', 'war', 'nuke'].includes(e[0])))); }
// one-time: also the "Peace signed" lines from that evening (6:30 to 10:30 PM Mountain), which came from Frogland's accidental war
if (!S.migSxPeace) { S.migSxPeace = 1; const a = Date.parse('2026-11-28T01:30:00Z'), c = Date.parse('2026-11-28T05:30:00Z'); S.sx.news = (S.sx.news || []).filter(x => x.split || !(x.t >= a && x.t <= c && (x.ev || []).every(e => e[0] === 'peace'))); }
// one-time (owner's decision): undo the Build Tanks that ran for County of Sin at 8:53 AM on Nov 28 in Season 2 although Tanks was locked out of Run all
if (!S.migTankRefund && S.fresh) { S.migTankRefund = 1; try { const id = Object.keys(S.users).find(k => /stunningsteve/i.test(S.users[k].name || '')), d = id && S.docs['nations/' + id];
  if (d && (d.tanks || 0) >= 8) { d.tanks -= 8; d.cash = (d.cash || 0) + 8e5; d.res = d.res || {}; d.res.steel = (d.res.steel || 0) + 160; d.res.oil = (d.res.oil || 0) + 80; S.docs['nations/' + id] = d; addNote(id, 'economy', '🔒 Refund: the Build Tanks order that ran at 8:53 AM while Tanks was locked has been undone. The 8 tanks were returned and you got back $800,000, 160 steel and 80 oil. Your locks are now saved with your account, so they work on every device.'); audit('System', 'Refund', d.name, 'Build Tanks at 8:53 AM undone: 8 tanks returned, $800,000, 160 steel and 80 oil given back'); } } catch (e) { logErr('Tank refund: ' + (e.stack || e)); } }
const sxOn = () => S.config.sxOn !== false;
const SX_DEF = { fee: SX.fee, cap: SX.capGdp };
if (S.config.sx && S.config.sx.fee) { S.config.sx.fee = 0; } // one-time: an old saved fee (1.25%) no longer applies
function sxApply() { const c = S.config.sx || {}; SX.fee = 0; /* the exchange has no trading fees */ SX.capGdp = c.cap >= .05 && c.cap <= 1 ? c.cap : SX_DEF.cap; S.sx.v = c.vol >= .5 && c.vol <= 2 ? c.vol : 1; }
// Dec 5 fix: the operation locks were saved in the same field as outpost levels (n.opl), so setting a lock wiped every outpost back to level 1.
// The locks now live in n.oplk. Outpost levels are rebuilt from each nation's log where the upgrade is still recorded.
if (!S.oplFixV1) { S.oplFixV1 = Date.now(); let fixed = 0, rebuilt = 0; try { for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n) continue;
  if (Array.isArray(n.opl)) { if (!n.oplk) n.oplk = n.opl; n.opl = {}; fixed++; } const L = n.opl && typeof n.opl === 'object' ? n.opl : (n.opl = {});
  for (const h of Object.keys(n.outposts || {})) { const nm = core.pname(+h); let best = 0; for (const e of n.log || []) { const m = /Outpost at (.+?) upgraded to level (\d)/.exec(String(e && e.x || '')); if (m && m[1] === nm) best = Math.max(best, +m[2]); } if (best > (L[h] || 1)) { L[h] = best; rebuilt++; } } }
  if (fixed) console.log(`Outpost levels: ${fixed} nations repaired, ${rebuilt} levels restored from their logs.`); } catch (e) { logErr('oplFix: ' + e.message); } }
if (!S.sxRealV1) { S.sxRealV1 = 1; S.config.sx = { ...(S.config.sx || {}), vol: .7 }; try { const F = S.sx.fd; if (F && F.anc && F.e) for (const k of SXK) if (F.e[k] > 0 && S.sx.p[k] > 0) F.anc[k] = S.sx.p[k] / F.e[k]; if (S.sx.an) S.sx.an = {}; } catch (e) {} /* fair value starts from today's prices, so the faster pull does not cause a one-off slide or jump on the day it arrives */ } // Dec 5: realistic swings. Prices were moving 20 to 30% a day, which drowned out everything a careful investor can know. A typical day is now about 5 to 7%. The owner can still change this on the Economy tab.
sxApply();
const sxBanned = uid => !!(S.config.sxBan && S.config.sxBan[uid]);
function sxChainOk() { let prev = null, n = 0; for (const st of S.sx.log) { if (prev != null && crypto.createHash('sha256').update(prev + JSON.stringify([st.n, st.t, st.p])).digest('hex') !== st.h) return { ok: false, at: st.n }; prev = st.h; n++; } return { ok: true, n }; }
function sxAdminView() { const W = mkWorld(), X = S.sx, day = X.m5.length ? X.m5[0].p : null;
  const holders = Object.entries(W.A).filter(([u, n]) => n.sx && (sxVal(n) > 0 || n.sx.real || n.sx.fee)).map(([u, n]) => { const x = n.sx, held = Object.keys(x.h || {}).reduce((t, k) => t + (x.h[k] || 0) * sxBase(k), 0), cost = Object.values(x.cost || {}).reduce((a, b) => a + b, 0); return { id: u, name: n.name, val: Math.round(sxVal(n)), pl: Math.round(held - cost), real: Math.round(x.real || 0), fee: Math.round(x.fee || 0), pend: (x.o || []).length, cap: Math.round(sxCap(n)), ban: sxBanned(u), what: Object.keys(x.h || {}).filter(k => x.h[k] > 0).join(' ') }; }).sort((a, b) => b.val - a.val);
  return { on: sxOn(), k: SX_ALL, p: SX_ALL.map(k => Math.round(sxShow(k) * 100) / 100), d: SX_ALL.map((k, i) => day && day[i] > 0 ? Math.round((sxShow(k) / day[i] - 1) * 1e4) / 100 : 0), fees: Math.round(X.fees), vol: Math.round(X.vol), n: X.n, next: X.next, held: holders.reduce((t, h) => t + h.val, 0), holders, tape: (X.tape || []).slice(0, 60), set: { fee: SX.fee, cap: SX.capGdp, vol: X.v || 1 }, def: SX_DEF, chain: sxChainOk(), news: X.news.slice(0, 8) }; }
function sxAdmin(me, b) { const op = String(b.op || '');
  if (op === 'set') { const fee = 0, cap = +b.cap / 100, vol = +b.vol; if (!(cap >= .05 && cap <= 1)) return { err: 'The limit must be between 5% and 100% of GDP.' }; if (!(vol >= .5 && vol <= 2)) return { err: 'Choose calm (0.5) to wild (2).' };
    const was = JSON.stringify(S.config.sx || {}); S.config.sx = { fee, cap, vol }; sxApply(); audit(me.name, 'Stock exchange', 'settings', `${was} → limit ${Math.round(cap * 100)}% of GDP, swings ×${vol}`); broadcast('config', effCfg()); }
  else if (op === 'open' || op === 'close') { S.config.sxOn = op === 'open'; if (op === 'close') sxCancelAll(); audit(me.name, 'Stock exchange', op === 'open' ? 'opened' : 'closed'); broadcast('config', effCfg()); }
  else if (op === 'cancelall') { sxCancelAll(); audit(me.name, 'Stock exchange', 'all waiting orders handed back'); }
  else if (op === 'ban' || op === 'unban') { const id = String(b.id || ''); if (!S.docs['nations/' + id]) return { err: 'Unknown nation.' }; S.config.sxBan = S.config.sxBan || {}; if (op === 'ban') S.config.sxBan[id] = Date.now(); else delete S.config.sxBan[id]; audit(me.name, 'Stock exchange', op === 'ban' ? 'blocked from buying' : 'allowed to buy again', nationName(id)); }
  else if (op === 'liquidate') { const id = String(b.id || ''), W = mkWorld(), n = W.A[id]; if (!n || !n.sx) return { err: 'That nation holds nothing.' }; const x = n.sx; let back = 0; for (const o of x.o || []) { if (o.side === 'buy' || o.side === 'short') back += o.amt + o.fee; else if (o.side !== 'cover') { x.h[o.s] = (x.h[o.s] || 0) + o.u; x.cost[o.s] = (x.cost[o.s] || 0) + (o.cost || 0); } } x.o = []; for (const k of Object.keys(x.sh || {})) { const v_ = Math.floor(sxShortVal(x.sh[k], k)); back += v_; x.real = (x.real || 0) + v_ - x.sh[k].n; } x.sh = {};
    let worth = 0, cost = 0; for (const k of Object.keys(x.h || {})) { worth += (x.h[k] || 0) * sxBase(k); cost += (x.cost || {})[k] || 0; } worth = Math.floor(worth); x.h = {}; x.cost = {}; x.dm = {}; x.real = (x.real || 0) + worth - cost; lateGive(W, n, worth + back, 'stocks'); core.touch(W, id); commit(W);
    addNote(id, 'economy', `📈 The administrators sold all your shares at today's price, with no fee: ${WP.moneyS(worth)} is back in your treasury.`); audit(me.name, 'Stock exchange', 'sold out a nation at the current price', `${n.name}: ${WP.moneyS(worth)}`); }
  else return { err: 'Unknown action.' };
  persist(); return { ok: true }; }
const sxNorm = () => { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const sxBase = k => WP.sxPrice(S.sx.p, k);                        // what one unit is worth (units never change in a split)
const sxShow = k => sxBase(k) / (S.sx.F[k] || 1);                  // the price players see
// a short position: u units sold short for n dollars in total (the same n is held as the stake). Worth 2n - u x price; it is closed by itself before that reaches zero.
const sxShortVal = (q, k) => q ? Math.max(0, 2 * q.n - q.u * sxBase(k)) : 0;
const sxVal = n => { const x = n && n.sx; if (!x) return 0; let v = 0; for (const k of Object.keys(x.sh || {})) if (SX_ALL.includes(k)) v += sxShortVal(x.sh[k], k); for (const k of Object.keys(x.h || {})) if (SX_ALL.includes(k)) v += (x.h[k] || 0) * sxBase(k); for (const o of x.o || []) v += o.side === 'buy' || o.side === 'short' ? o.amt : o.side === 'cover' ? 0 : (o.u || 0) * sxBase(o.s); return v; };
// taxes and reforms that take a share of a treasury take the same share of the shares held (so stocks are not a tax shelter)
function sxSeize(n, amount) { const x = n && n.sx; if (!x || !(amount > 0)) return 0; let v = 0; for (const k of Object.keys(x.h || {})) v += (x.h[k] || 0) * sxBase(k); for (const k of Object.keys(x.sh || {})) v += sxShortVal(x.sh[k], k); if (!(v > 0)) return 0; const f = Math.min(1, amount / v); for (const k of Object.keys(x.h || {})) { x.h[k] *= 1 - f; if (x.cost && x.cost[k]) x.cost[k] *= 1 - f; if (x.dm && x.dm[k]) x.dm[k] *= 1 - f; } for (const k of Object.keys(x.sh || {})) { x.sh[k].u *= 1 - f; x.sh[k].n *= 1 - f; } return v * f; }
const sxCap = n => Math.max(SX.capFloor, (n.gdp || 0) * SX.capGdp);
// what happened in the world since the last step (each kind with how many times, and a random size)
function sxEvents(W, from, to) { const ev = [], add = (k, c) => { if (c > 0) ev.push([k, c, .5 + rng()]); }, inW = t => t > from && t <= to;
  try { let wars = 0, peace = 0; const seen = new Set(); for (const [u, n] of Object.entries(W.A)) for (const [v, r] of Object.entries(n.rel || {})) { const key = u < v ? u + '|' + v : v + '|' + u; if (inW(r.war || 0) && !seen.has('w' + key)) { seen.add('w' + key); wars++; } if (inW(r.peace || 0) && !seen.has('p' + key)) { seen.add('p' + key); peace++; } } add('war', wars); add('peace', peace); } catch (e) {}
  try { add('strike', (S.strikeLog || []).filter(x => inW(x.t)).length); add('nuke', (S.nukes || []).filter(x => inW(x.t)).length); add('dis', (S.dis || []).filter(x => inW(x.t)).length); } catch (e) {}
  try { add('ntest', (S.ntests || []).filter(x => !x.missed && inW(x.fired || 0)).length); } catch (e) {}
  try { if (S.crisis && inW(S.crisis.start || 0)) add(S.crisis.key === 'boss' ? 'boss' : 'crisis', 1); if (S.games && inW(S.games.start || 0)) add('games', 1); add('space', ((S.late && S.late.hof) || []).filter(x => x.kind === 'space' && inW(x.t)).length); } catch (e) {}
  try { const M = S.mkt, X = S.sx; if (M && M.on && M.stock && M.ref) { const cur = {}; for (const [r, kk] of [['oil', 'oil'], ['steel', 'steel'], ['food', 'food']]) { const f = M.ref[r] > 0 ? (M.stock[r] || 0) / M.ref[r] : null; if (f == null) continue; cur[r] = f; const was = X.mk && X.mk[r]; if (was > 0) { const ch = f / was; if (ch < .96) add(kk + 'Up', 1); else if (ch > 1.04) add(kk + 'Dn', 1); else cur[r] = was; } } X.mk = { ...(X.mk || {}), ...cur }; } } catch (e) {}
  return ev; }
function sxFill(W, now) { let any = false;
  for (const [u, n] of Object.entries(W.A)) { const x = n.sx; if (!x || !(x.o || []).length || (n.wgz || 0) > now) continue; const keep = [];
    for (const o of x.o) { if (!(o.t < now) || !SX_ALL.includes(o.s)) { keep.push(o); continue; } const P = sxBase(o.s); x.h = x.h || {}; x.cost = x.cost || {}; let line;
      if (o.side === 'short') { x.sh = x.sh || {}; const q = x.sh[o.s] = x.sh[o.s] || { u: 0, n: 0 }; q.u += o.amt / P; q.n += o.amt; S.sx.fees += o.fee; S.sx.vol += o.amt; x.fee = (x.fee || 0) + o.fee; x.shFee = (x.shFee || 0) + o.fee; line = { t: now, s: o.s, side: 'short', sh: o.amt / P * (S.sx.F[o.s] || 1), px: sxShow(o.s), amt: o.amt + o.fee, fee: o.fee }; }
      else if (o.side === 'cover') { const q = (x.sh || {})[o.s]; if (!q || !(q.u > 0)) continue; const f = Math.min(1, o.f), cu = q.u * f, cn = q.n * f, gross = Math.max(0, 2 * cn - cu * P), fee = Math.min(gross, Math.ceil(cu * P * SX.fee)), net = Math.floor(gross - fee);
        q.u -= cu; q.n -= cn; if (q.dm != null) q.dm = Math.min(q.dm, q.u); if (f >= 1 || !(q.u > 1e-9)) delete x.sh[o.s]; lateGive(W, n, net, 'stocks'); S.sx.fees += fee; S.sx.vol += cu * P; x.fee = (x.fee || 0) + fee; x.real = (x.real || 0) + net - cn;
        line = { t: now, s: o.s, side: 'cover', sh: cu * (S.sx.F[o.s] || 1), px: sxShow(o.s), amt: net, fee, pl: Math.round(net - cn) }; }
      else if (o.side === 'buy') { const units = o.amt / P; x.h[o.s] = (x.h[o.s] || 0) + units; x.cost[o.s] = (x.cost[o.s] || 0) + o.amt + o.fee; S.sx.fees += o.fee; S.sx.vol += o.amt; x.fee = (x.fee || 0) + o.fee; line = { t: now, s: o.s, side: 'buy', sh: units * (S.sx.F[o.s] || 1), px: sxShow(o.s), amt: o.amt + o.fee, fee: o.fee }; }
      else { const gross = Math.floor(o.u * P), fee = Math.ceil(gross * SX.fee), net = Math.max(0, gross - fee); lateGive(W, n, net, 'stocks'); S.sx.fees += fee; S.sx.vol += gross; x.fee = (x.fee || 0) + fee; x.real = (x.real || 0) + net - (o.cost || 0); line = { t: now, s: o.s, side: 'sell', sh: o.u * (S.sx.F[o.s] || 1), px: sxShow(o.s), amt: net, fee, pl: Math.round(net - (o.cost || 0)) }; }
      x.done = [line, ...(x.done || [])].slice(0, 12); any = true; S.sx.tape = [{ t: now, u, name: n.name, s: o.s, side: o.side, amt: Math.round(line.amt), px: Math.round(line.px * 100) / 100, pl: line.pl }, ...(S.sx.tape || [])].slice(0, 150); }
    x.o = keep; for (const k of Object.keys(x.h || {})) if (!(x.h[k] > 1e-9)) { delete x.h[k]; if (x.cost) delete x.cost[k]; } core.touch(W, u); }
  // a short that has lost 90% of its stake is closed by itself, so it can never owe more than was put in
  for (const [u, n] of Object.entries(W.A)) { const x = n.sx; if (!x || !x.sh) continue; for (const k of Object.keys(x.sh)) { const q = x.sh[k]; if (!SX_ALL.includes(k) || !(q.u > 0)) { delete x.sh[k]; core.touch(W, u); continue; } const P = sxBase(k); if (q.u * P < 1.9 * q.n) continue;
      const gross = Math.max(0, 2 * q.n - q.u * P), fee = Math.min(gross, Math.ceil(q.u * P * SX.fee)), net = Math.floor(gross - fee); lateGive(W, n, net, 'stocks'); S.sx.fees += fee; x.fee = (x.fee || 0) + fee; x.real = (x.real || 0) + net - q.n;
      x.done = [{ t: now, s: k, side: 'cover', sh: q.u * (S.sx.F[k] || 1), px: sxShow(k), amt: net, fee, pl: Math.round(net - q.n), why: 'mc' }, ...(x.done || [])].slice(0, 12); delete x.sh[k]; any = true; core.touch(W, u);
      addNote(u, 'economy', `📉 Your short on ${k} was closed automatically: the price nearly doubled against you. ${WP.moneyS(net)} of the stake came back.`); } }
  // standing sell orders ("sell if the price reaches X"): the shares stay in the portfolio until the price is reached, then they sell at that step's real price
  for (const [u, n] of Object.entries(W.A)) { const x = n.sx; if (!x || !(x.c || []).length || (n.wgz || 0) > now) continue; const keep = []; let ch = false;
    for (const c of x.c) { if (!SX_ALL.includes(c.s)) { ch = true; continue; } const have = (x.h || {})[c.s] || 0; if (!(have > 1e-9)) { ch = true; continue; } const P = sxBase(c.s); if (!(c.t < now) || !(c.dir === 'up' ? P >= c.pb : P <= c.pb)) { keep.push(c); continue; }
      const su = Math.min(c.u, have), all = su >= have * .9999, cost = (x.cost[c.s] || 0) * (all ? 1 : su / have), gross = Math.floor(su * P), fee = Math.ceil(gross * SX.fee), net = Math.max(0, gross - fee);
      if (all) { delete x.h[c.s]; delete x.cost[c.s]; } else { x.h[c.s] = have - su; x.cost[c.s] = (x.cost[c.s] || 0) - cost; } if (x.dm && x.dm[c.s] != null) x.dm[c.s] = Math.min(x.dm[c.s], x.h[c.s] || 0);
      lateGive(W, n, net, 'stocks'); S.sx.fees += fee; S.sx.vol += gross; x.fee = (x.fee || 0) + fee; x.real = (x.real || 0) + net - cost;
      const line = { t: now, s: c.s, side: 'sell', sh: su * (S.sx.F[c.s] || 1), px: sxShow(c.s), amt: net, fee, pl: Math.round(net - cost), why: c.dir === 'up' ? 'tp' : 'sl' };
      x.done = [line, ...(x.done || [])].slice(0, 12); ch = true; any = true; S.sx.tape = [{ t: now, u, name: n.name, s: c.s, side: 'sell', amt: Math.round(net), px: Math.round(line.px * 100) / 100, pl: line.pl }, ...(S.sx.tape || [])].slice(0, 150);
      addNote(u, 'economy', `📈 ${c.dir === 'up' ? 'Take-profit' : 'Stop-loss'} order filled: sold ${c.s} at $${line.px.toFixed(2)} for ${WP.moneyS(net)} (${line.pl >= 0 ? 'a gain of ' : 'a loss of '}${WP.moneyS(Math.abs(line.pl))}).`); }
    if (ch) { x.c = keep; core.touch(W, u); } }
  return any; }
// ===== TREASURY BONDS: park cash at a bank for a fixed term and get it back with interest =====
// Two separate markets, each with its own settings: the MAIN GAME market (bonds on the player's account, paid into their real nation) and the
// SEASON market (short terms, paid into the season nation, every term must end before the season does; cleared when a season starts or ends).
// Each player sees 4 banks picked at random, each with random rates and fees for 3 months, 6 months, 1 year and 5 years of game time. The sheet
// is drawn on the server with crypto randomness, lasts a set time, and each offer on it can be taken once, so nobody can reroll or predict a rate.
// Money in a bond is out of the treasury: it can't be stolen, looted in a war or taxed. Cashing out early returns the money minus a penalty,
// without interest. A bribe to the banker may raise the rate, or be caught: the bribe is lost but the bond goes ahead at the normal rate.
const TB_DEF = { supAmt: 5e8, supR: .5, supH: 168, supPer: 20, supMax: 5, on: true, capOn: false, capF: 1, floor: 2.5e7, min: 1e6, maxN: 5, rateX: 1, bribeCost: .03, bribeP: .6, bribeX: 1.5, penalty: .05, sheetMin: 15 };
const TB_DEF_S = { on: true, capOn: false, capF: 1, floor: 2.5e6, min: 1e5, maxN: 5, rateX: 1, bribeCost: .03, bribeP: .6, bribeX: 1.5, penalty: .05, sheetMin: 15 };
const TB_TERMS = [{ k: '3m', n: '3 months', h: 12, hS: 3, r: [.0048, .0108], fee: .003 }, { k: '6m', n: '6 months', h: 24, hS: 6, r: [.012, .024], fee: .005 }, { k: '1y', n: '1 year', h: 48, hS: 12, r: [.0264, .0528], fee: .008 }, { k: '5y', n: '5 years', h: 168, hS: 48, r: [.108, .192], fee: .02 }];
const TB_BANKS = [['Ironvault Bank', '🏦', '#8fa3b8', 'Built like a fortress'], ['Crown & Anchor Savings', '⚓', '#4c9aff', 'Steady since the old empire'], ['Northwind Federal', '🧭', '#5ec8f2', 'Your money, our compass'], ['Sable Reserve', '🦡', '#b48cff', 'Quiet money grows'], ['Atlas Mutual', '🌐', '#3ecf8e', 'We carry the weight'], ['Silverleaf Bank', '🍃', '#a3e635', 'Green on every statement'], ['Harbor Light Savings', '🗼', '#ffb36b', 'A safe port in any storm'], ['Obsidian Trust', '🖤', '#9e9e9e', 'Discreet. Very discreet.'], ['Summit Capital', '🏔', '#80deea', 'Higher, always higher'], ['Redwood Union', '🌲', '#f0635a', 'Roots that run deep'], ['Lantern Bank', '🏮', '#ffd54f', 'Lighting your way to wealth'], ['Equinox Reserve', '🌗', '#c792ea', 'Balanced in every season'], ['Cobalt Credit Union', '💠', '#7e8cff', 'Owned by its members'], ['Marigold Savings', '🌼', '#ffca28', 'Little blooms, big gardens'], ['Gryphon Royal Bank', '🦅', '#d4a373', 'By royal charter'], ['Tidewater Bank', '🌊', '#4dd0a1', 'Rising with the tide']];
// BANK PERKS: most banks come with one perk, so the highest rate is not always the best deal. rx scales the bank's rates for that perk.
const TB_PERKS = {
  free: { ic: '🔓', n: 'Free early exit', d: 'Cash out with no penalty once a quarter of the term has passed.', rx: .7 },
  insure: { ic: '🛡', n: 'War insurance', d: 'If your nation falls to another player or the AI once a quarter of the term has passed, the bond pays out double.', rx: .85 },
  bonus: { ic: '🎁', n: 'Signing bonus', d: '1% of your deposit paid to you straight away.', rx: .8 },
  xp: { ic: '⭐', n: 'XP bonus', d: 'Experience when the bond matures: more for longer terms and bigger deposits (full XP from a quarter of your bond limit).', rx: .9 },
  gamble: { ic: '🎲', n: 'Gamble bank', d: 'The rate is a surprise anywhere in the range, revealed when the bond matures.', rx: 1 },
  shady: { ic: '💀', n: 'Shady bank', d: 'Double the rate, but a 15% chance the bank collapses and returns only 80% of your money.', rx: 2 },
  bribe: { ic: '🤝', n: 'Bribe-friendly', d: 'Bribes always work here, but cost double.', rx: 1 },
  lucky: { ic: '🎰', n: 'Lucky draw', d: 'A 3% chance the bond pays ten times its interest.', rx: .75 },
  market: { ic: '📈', n: 'Market-linked', d: 'Pays its rate plus the World Powers Index\'s move over the term, up to 10% either way.', rx: .8 },
  audit: { ic: '🕵', n: 'Audit risk', d: 'A 20% chance auditors freeze the bond for half its term again, but it then pays 30% more interest.', rx: 1.15 }
};
const TB_XP = { '3m': 25, '6m': 50, '1y': 100, '5y': 250 };
const TB_STAT0 = () => ({ n: 0, amt: 0, paid: 0, fees: 0, bribes: 0, caught: 0, early: 0, pen: 0 });
S.tb = S.tb && typeof S.tb === 'object' ? S.tb : {}; S.tb.sheets = S.tb.sheets || {}; S.tb.stats = S.tb.stats || TB_STAT0(); S.tb.statsS = S.tb.statsS || TB_STAT0();
// bonds belong to the player's ACCOUNT, not the nation: they survive a restart or a fallen nation, and pay into whatever nation the player has when they mature
S.tb.acc = S.tb.acc || {}; S.tb.sacc = S.tb.sacc || {}; S.tb.certs = S.tb.certs || {};
// a matured bond earns a certificate the player can admire, print or download (the last 20 are kept)
function tbCert(u, n, B, pay, extra) { const c = { id: B.id, bank: B.bank, ic: B.ic, col: B.col, tn: B.tn, term: B.term, amt: B.amt, pay, gain: pay - B.amt, t: B.t, end: Date.now(), perk: B.perk || null, sup: !!B.sup, season: !!B.season, nation: n.name, extra: String(extra || '').trim(), seen: false }; S.tb.certs[u] = [c, ...(S.tb.certs[u] || [])].slice(0, 20); try { sendTo(u, 'tbcert', c); } catch (e) {} }
if (S.config.tb && S.config.tb.supR === .12) S.config.tb.supR = .5; // one-time: supporter bonds now pay 50% (an old saved 12% is raised)
// one-time (owner's decision, Nov 29): every bank rate up 20%: the rates the admins saved, today's offers, and every bond already running (supporter bonds keep their fixed rate)
if (!S.migTourBack1) { S.migTourBack1 = 1; try { S.casino = S.casino || {}; S.casino.tourOff = true; const T = S.casino.tour, L = T && T.last; const out = [];
  if (T) { T.top = {}; }
  if (L && L.wk === 2969 && S.fresh) for (const w of L.winners || []) { const ent = Object.entries(S.docs).find(([k, n]) => k.startsWith('nations/') && n && n.name === w.name && (n.log || []).some(e => /^Weekly slots tournament: place/.test(e.x || ''))); if (!ent) { out.push({ name: w.name, prize: w.prize, took: 0, why: 'not found' }); continue; }
    const [k, n] = ent, u = k.slice(8), paidAt = ((n.log || []).find(e => /^Weekly slots tournament: place/.test(e.x || '')) || {}).t || 0; core.finSync(null, n); const fromCash = Math.max(0, Math.min(Math.floor(w.prize), Math.floor(n.cash || 0))); n.cash = (n.cash || 0) - fromCash; let took = fromCash, bonds = 0;
    // money moved into bank bonds after the prize arrived is taken back from those bonds (principal only; the bond is cancelled and any extra goes back to the treasury)
    if (took < Math.floor(w.prize) && S.tb) for (const key of ['sacc', 'acc']) { const L_ = (S.tb[key] || {})[u]; if (!Array.isArray(L_)) continue; for (const B of L_.slice().sort((a, b) => b.t - a.t)) { if (took >= Math.floor(w.prize)) break; if (!(B.t >= paidAt) || !(B.amt > 0)) continue; const need = Math.floor(w.prize) - took, use = Math.min(need, B.amt); took += use; bonds += use; n.cash += B.amt - use; L_.splice(L_.indexOf(B), 1); } }
    core.finSync(null, n, 'rewards');
    n.log = [{ t: Date.now(), x: `Weekly slots tournament prize taken back: ${WP.moneyS(took)}${bonds ? ` (${WP.moneyS(bonds)} of it from a bank bond bought with the prize, which was cancelled)` : ''}. The tournament should have been off during the season.` }, ...(n.log || [])].slice(0, 120);
    out.push({ u, name: w.name, prize: w.prize, took, bonds, short: Math.max(0, Math.floor(w.prize) - took) });
    setTimeout(() => { try { addNote(u, 'economy', `🎰 The weekly slots tournament should have been switched off for the season, so its prize (${WP.moneyS(took)}) has been taken back. Sorry for the mix-up!`); } catch (e) {} }, 5000); }
  S.casino.tourBack = { t: Date.now(), out }; } catch (e) { console.error('migTourBack1', e); } }
// the tournament announcement and Republic of Cash's chat about it come out of the world chat
if (!S.migTourChat1) { S.migTourChat1 = 1; try { const sys = S.docs['chat/_system']; if (sys && sys.m) sys.m = sys.m.filter(m => !(/Weekly slots tournament:/.test(m.x || '') && m.t > 1795990000000 && m.t < 1796003000000));
  const k = Object.keys(S.docs).find(k => k.startsWith('nations/') && S.docs[k] && S.docs[k].name === 'Republic of Cash'); const d = k && S.docs['chat/' + k.slice(8)]; if (d && d.m) d.m = d.m.filter(m => ![1795999123911, 1795999153987, 1795999187730].includes(m.t)); } catch (e) { console.error('migTourChat1', e); } }
// one-time (Nov 30, owner's decision): the season limit on the daily nuclear inspection fee drops from $1B to $300M ($450M with an armed warhead).
// Fees already charged this season above the new limit are paid back.
if (!S.migInspRefund1 && S.fresh) { S.migInspRefund1 = 1; try { const t0 = (S.seasons && S.seasons.cur && S.seasons.cur.start) || 0, out = [];
  for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n || !n.log) continue; let back = 0;
    for (const e of n.log) { if (!(e.t >= t0) || !/^Mandatory international nuclear inspections: /.test(e.x || '') || e.refunded) continue; const m = /: \$([\d,]+) charged/.exec(e.x); if (!m) continue; const fee = +m[1].replace(/,/g, ''), lim = 3e8 * (n.warhead ? 1.5 : 1); if (fee > lim) { back += fee - lim; e.refunded = 1; } }
    if (back > 0) { back = Math.round(back); const fromDebt = Math.min(n.debt || 0, back); if (fromDebt) n.debt -= fromDebt; n.cash = (n.cash || 0) + back - fromDebt; n.log = [{ t: Date.now(), x: `Nuclear inspection fees are now capped at $300M a day in the season ($450M with an armed warhead). ${WP.moneyS(back)} of what you paid was refunded.` }, ...n.log].slice(0, 120); out.push({ name: n.name, back });
      const u = k.slice(8); setTimeout(() => { try { addNote(u, 'economy', `☢ Nuclear inspection fees are now capped at $300M a day in the season ($450M with an armed warhead). ${WP.moneyS(back)} of what you paid has been refunded.`); } catch (e) {} }, 5000); } }
  S.inspRefund = { t: Date.now(), out }; } catch (e) { console.error('migInspRefund1', e); } }
if (!S.migTbUp1) { S.migTbUp1 = 1; try { for (const cf of [S.config.tb, S.config.tbS]) if (cf && cf.terms) for (const t of Object.values(cf.terms)) { if (t.r0 >= 0) t.r0 = Math.round(t.r0 * 1.2 * 1e6) / 1e6; if (t.r1 >= 0) t.r1 = Math.round(t.r1 * 1.2 * 1e6) / 1e6; }
  const who = new Set(); for (const A_ of [S.tb.acc, S.tb.sacc]) for (const [u_, L_] of Object.entries(A_ || {})) for (const b_ of L_ || []) { if (b_.sup || b_.adm) continue; b_.r = Math.round((b_.r || 0) * 1.2 * 1e5) / 1e5; if (b_.gmax) b_.gmax = Math.round(b_.gmax * 1.2 * 1e5) / 1e5; who.add(u_); }
  S.tb.sheets = {}; for (const u_ of who) addNote(u_, 'economy', '🏦 Good news: the banks raised their rates by 20%, and that includes the bonds you already hold.'); } catch (e) {} }
const tbMode = () => (S.fresh ? 'season' : 'main');
const tbAcc = m => (m === 'season' ? S.tb.sacc : S.tb.acc);
const tbStats = m => (m === 'season' ? S.tb.statsS : S.tb.stats);
const tbOf = (uid, m = 'main') => { const A = tbAcc(m); return (A[uid] = A[uid] || []); };
const tbSrc = m => (m === 'season' ? S.config.tbS : S.config.tb) || {};
const tbCfg = (m = 'main') => ({ ...(m === 'season' ? TB_DEF_S : TB_DEF), ...tbSrc(m) });
const tbSeasonEnd = () => (S.fresh && S.seasons && S.seasons.cur && S.seasons.cur.end) || 0;
// the default term for each market (a season's terms are shorter, and its rates shrink with them, plus a fifth extra), then any admin changes
const tbTermDef = (m, T) => m === 'season' ? { h: T.hS, r: T.r.map(x => x * T.hS / T.h * 1.2), fee: T.fee * T.hS / T.h * 1.2 } : { h: T.h, r: T.r, fee: T.fee };
const tbTerms = (m = 'main') => { const o = tbSrc(m).terms || {}; return TB_TERMS.map(T => { const d = tbTermDef(m, T), x = o[T.k] || {}; return { k: T.k, n: T.n, h: x.h > 0 ? x.h : d.h, r: [x.r0 >= 0 ? x.r0 : d.r[0], x.r1 >= 0 ? x.r1 : d.r[1]], fee: x.fee >= 0 ? x.fee : d.fee }; }); };
// a season bond must be paid before the season ends (5 minutes to spare)
const tbLate = (m, T, now) => m === 'season' && tbSeasonEnd() > 0 && now + T.h * HOUR > tbSeasonEnd() - 5 * 60e3;
// SUPPORTER BONDS: every $20 in a verified donation sets up a locked bond ($500M at 50% for 7 days by default) on the donor's main-game account.
// The rate is fixed (no luck, no bribe), it can't be cashed out early, and it pays into the donor's real nation. Refunded or charged-back donations lose the bonds not yet paid.
function tbSupGrant(uid, txn, usd) { const c = tbCfg('main'), k = Math.min(c.supMax, Math.floor((+usd || 0) / c.supPer)); if (!(k > 0) || !(c.supAmt > 0)) return; const now = Date.now(), list = tbOf(uid, 'main');
  if (list.some(b => b.txn === txn)) return; for (let i = 0; i < k; i++) list.push({ id: crypto.randomBytes(5).toString('hex'), bank: 'World Powers Treasury', ic: '💛', col: '#f0c674', term: 'sup', tn: `supporter bond (${c.supH >= 24 ? c.supH / 24 + ' days' : c.supH + ' hours'})`, amt: c.supAmt, r: c.supR, fee: 0, t: now, end: now + c.supH * HOUR, sup: 1, lock: 1, txn });
  S.tb.stats.sup = (S.tb.stats.sup || 0) + k; addNote(uid, 'economy', `💛 Thank you! ${k > 1 ? k + ' supporter bonds' : 'A supporter bond'} of ${WP.moneyS(c.supAmt)} ${k > 1 ? 'each are' : 'is'} now earning ${Math.round(c.supR * 100)}% for you. ${k > 1 ? 'They pay' : 'It pays'} ${WP.moneyS(Math.floor(c.supAmt * (1 + c.supR)))}${k > 1 ? ' each' : ''} into your treasury in ${c.supH >= 24 ? c.supH / 24 + ' days' : c.supH + ' hours'}${S.fresh ? ' (into your real nation, when the season ends if that is later)' : ''}. See Banks & Bonds.`); persist(); }
function tbSupRevoke(uid, txn) { const list = S.tb.acc[uid]; if (!list) return; const was = list.length; S.tb.acc[uid] = list.filter(b => b.txn !== txn); if (S.tb.acc[uid].length !== was) { addNote(uid, 'economy', '💛 A supporter bond was removed because its donation was refunded or reversed.'); persist(); } }
// one-time: bonds kept on nations (and any waiting after a fall) move to their owners' accounts
for (const [p_, d_] of Object.entries(S.docs)) if (p_.startsWith('nations/') && d_ && (d_.tb || []).length) { tbOf(p_.slice(8)).push(...d_.tb); delete d_.tb; }
for (const [u_, m_] of Object.entries(S.meta || {})) if (m_ && (m_.tbKeep || []).length) { tbOf(u_).push(...m_.tbKeep); delete m_.tbKeep; }
const tbRnd = () => crypto.randomInt(0, 1e9) / 1e9;
const tbCapRaw = (n, m) => { const c = tbCfg(m); return Math.max(c.floor, (n.gdp || 0) * c.capF); };
const tbCap = (n, m) => (tbCfg(m).capOn ? tbCapRaw(n, m) : Infinity); /* no limit on deposits unless the admins switch the limit on */
const tbHeld = (uid, m) => (tbAcc(m)[uid] || []).reduce((t, b) => t + (b.sup ? 0 : (b.amt || 0)), 0); /* supporter bonds don't use up the limit */
function tbSheet(uid, m) { const c = tbCfg(m), now = Date.now(); let sh = S.tb.sheets[uid]; if (sh && sh.m === m && now < sh.exp) return sh;
  const pool = TB_BANKS.map((b, i) => i); for (let i = pool.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const pk = Object.keys(TB_PERKS); for (let i = pk.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [pk[i], pk[j]] = [pk[j], pk[i]]; } let pi = 0;
  const plainAt = crypto.randomInt(0, 4); const banks = pool.slice(0, 4).map((bi, bix) => { const B = TB_BANKS[bi], f = tbRnd(), terms = {}, perk = bix !== plainAt && tbRnd() < .85 ? pk[pi++] : null, rx = perk ? TB_PERKS[perk].rx : 1; /* a bank that charges more tends to pay more, but not always */
    for (const T of tbTerms(m)) { const r = (perk === 'gamble' ? T.r[1] * 2 : (T.r[0] + (T.r[1] - T.r[0]) * Math.min(1, tbRnd() * .7 + f * .45)) * rx) * c.rateX, fee = T.fee * Math.max(0, f * 1.1 - .1 + (tbRnd() - .5) * .2); terms[T.k] = { r: Math.round(r * 1e5) / 1e5, fee: fee < 5e-5 ? 0 : Math.round(fee * 1e5) / 1e5 }; /* a fee too small to show is no fee at all */ }
    return { id: crypto.randomBytes(4).toString('hex'), b: bi, name: B[0], ic: B[1], col: B[2], tag: B[3], terms, used: {}, perk }; });
  sh = S.tb.sheets[uid] = { m, t: now, exp: now + c.sheetMin * 60e3, banks }; return sh; }
function tbView(uid) { const m = tbMode(), c = tbCfg(m), n = S.docs['nations/' + uid], sh = tbSheet(uid, m), now = Date.now(), list = tbAcc(m)[uid] || [];
  const extra = m === 'season' ? (S.tb.acc[uid] || []).filter(b => b.sup).map(b => ({ ...b, real: 1 })) : []; /* a donor's supporter bonds wait for the real nation */
  const hideR = b => b.hide ? (({ r, ...x }) => x)(b) : b; return { on: c.on, mode: m, season: m === 'season', seasonEnd: tbSeasonEnd(), why: !c.on ? (m === 'season' ? 'The season banks are closed by the administrators right now.' : 'The banks are closed by the administrators right now.') : lateOff() || '',
    terms: tbTerms(m).map(T => ({ k: T.k, n: T.n, h: T.h, late: tbLate(m, T, now) })), sheet: { exp: sh.exp, banks: sh.banks.map(b => ({ id: b.id, name: b.name, ic: b.ic, col: b.col, tag: b.tag, terms: b.terms, used: b.used, perk: b.perk || null })) }, perks: TB_PERKS,
    min: c.min, maxN: c.maxN, penalty: c.penalty, bribe: { cost: c.bribeCost, p: c.bribeP, x: c.bribeX }, cap: n && c.capOn ? Math.round(tbCap(n, m)) : 0, noCap: !c.capOn, xpFull: n ? Math.round(tbCapRaw(n, m) * .25) : 0, held: Math.round(tbHeld(uid, m)), certs: (S.tb.certs[uid] || []).slice(0, 20), bonds: [...list, ...extra].map(hideR), now }; }
function tbAct(me, b) { const m = tbMode(), c = tbCfg(m), st = tbStats(m), op = String(b.op || '');
  if (op === 'certseen') { for (const x of S.tb.certs[me.id] || []) if (x.id === String(b.id) || b.all) x.seen = true; persist(); return { ok: true }; } const off = lateOff(); if (off) return { err: off }; if (finaleLock()) return { err: 'Not during the season finale.' }; if (chaosOn()) return { err: 'The banks are closed during Chaos world.' };
  const W = mkWorld(), n = W.A[me.id]; if (!n || n.ai) return { err: 'Found a nation first.' }; const mine = tbOf(me.id, m), now = Date.now(); let msg, extra = {};
  if (op === 'buy') { if (!c.on) return { err: 'The banks are closed right now.' }; const sh = S.tb.sheets[me.id]; if (!sh || sh.m !== m || now >= sh.exp) return { err: 'Those offers have expired. Here are fresh ones.', fresh: 1 };
    const bk = sh.banks.find(x => x.id === String(b.bank)), T = tbTerms(m).find(x => x.k === String(b.term)); if (!bk || !T) return { err: 'That offer is no longer available.' }; if (bk.used[T.k]) return { err: `You already took ${bk.name}'s ${T.n} offer. Each offer can be taken once.` };
    if (tbLate(m, T, now)) return { err: `A ${T.n} bond would end after the season does, so it can't be bought now. Pick a shorter term.` };
    if (mine.filter(x => !x.sup).length >= c.maxN) return { err: `You can hold ${c.maxN} bonds at once. Wait for one to mature, or cash one out.` };
    const amt = Math.floor(Number(b.amt)), min = c.min; if (!Number.isFinite(amt) || amt < min) return { err: `The smallest bond is ${WP.moneyS(min)}.` }; if (amt > 1e15) return { err: 'That is too much for one bond.' };
    const cap = tbCap(n, m), held = tbHeld(me.id, m); if (held + amt > cap) return { err: `You can keep up to ${WP.moneyS(cap)} in bonds (${Math.round(c.capF * 100)}% of your GDP). You have ${WP.moneyS(held)} in bonds, so you can add ${WP.moneyS(Math.max(0, cap - held))}.` };
    const O = bk.terms[T.k], pk = bk.perk || null, fee = Math.ceil(amt * O.fee), bribe = b.bribe ? Math.ceil(amt * c.bribeCost * (pk === 'bribe' ? 2 : 1)) : 0, total = amt + fee + bribe; if (!((n.cash || 0) >= total)) return { err: `You need ${WP.moneyS(total)} for that (${WP.moneyS(amt)}${fee ? ` + ${WP.moneyS(fee)} fee` : ''}${bribe ? ` + ${WP.moneyS(bribe)} bribe` : ''}).` };
    let r = pk === 'gamble' ? Math.round(tbRnd() * O.r * 1e5) / 1e5 : O.r, br = null; if (bribe) { br = pk === 'bribe' || tbRnd() < c.bribeP ? 'ok' : 'caught'; if (br === 'ok') r = Math.round(r * c.bribeX * 1e5) / 1e5; st.bribes += bribe; if (br === 'caught') st.caught++; }
    latePay(W, n, total, 'bonds'); bk.used[T.k] = 1; const H_ = T.h, bond = { id: crypto.randomBytes(5).toString('hex'), bank: bk.name, ic: bk.ic, col: bk.col, term: T.k, tn: T.n, amt, r, fee, bribe, br, t: now, end: now + H_ * HOUR, ...(m === 'season' ? { season: 1 } : {}), ...(pk ? { perk: pk } : {}) };
    if (pk === 'gamble') { bond.gmax = O.r * (br === 'ok' ? c.bribeX : 1); bond.hide = 1; } if (pk === 'market') bond.mk0 = sxBase(SX.idx.k); if (pk === 'xp') bond.xp = Math.max(1, Math.round((TB_XP[T.k] || 25) * Math.min(1, amt / (tbCapRaw(n, m) * .25))));
    if (pk === 'bonus') { bond.bonus = Math.floor(amt * .01); lateGive(W, n, bond.bonus, 'bonds'); }
    mine.push(bond); st.n++; st.amt += amt; st.fees += fee; core.touch(W, me.id); commit(W);
    msg = `Bond bought: ${WP.moneyS(amt)} at ${bk.name} for ${T.n}. ${pk === 'gamble' ? 'Your rate is a surprise until it matures' : pk === 'market' ? 'It pays its rate plus the index\'s move' : `You get back ${WP.moneyS(Math.floor(amt * (1 + r)))}`}${pk === 'bonus' ? ` (and ${WP.moneyS(bond.bonus)} signing bonus now)` : ''} in ${H_ >= 24 ? +(H_ / 24).toFixed(1) + ' day' + (H_ > 24 ? 's' : '') : +H_.toFixed(2) + ' hours'}.`; extra = { bond: bond.hide ? (({ r, ...x }) => x)(bond) : bond, br }; }
  else if (op === 'cash') { const i = mine.findIndex(x => x.id === String(b.id)); if (i < 0) return { err: (S.tb.acc[me.id] || []).some(x => x.id === String(b.id) && x.lock) ? 'A supporter bond is locked until it matures. It pays out in full, with its interest, at the end.' : 'That bond has already been paid out.' }; if (mine[i].lock) return { err: 'A supporter bond is locked until it matures. It pays out in full, with its interest, at the end.' };
    const B = mine[i], freeX = B.perk === 'free' && now - B.t >= (B.end - B.t) / 4, back = Math.floor(B.amt * (1 - (freeX ? 0 : c.penalty))); mine.splice(i, 1); lateGive(W, n, back, 'bonds'); st.early++; st.pen += B.amt - back; core.touch(W, me.id); commit(W);
    msg = freeX ? `Cashed out: ${WP.moneyS(back)} is back in your treasury, with no penalty (free early exit).` : `Cashed out early: ${WP.moneyS(back)} is back in your treasury (a ${Math.round(c.penalty * 100)}% early-withdrawal penalty, no interest).`; }
  else if (op === 'sheet') { /* nothing to do: the view below hands back the current sheet (a new one only once the old one expires) */ }
  else return { err: 'Unknown action.' };
  persist(); return { ok: true, msg, ...extra, tb: tbView(me.id) }; }
// bonds that reach their end pay out: principal plus interest, straight into the treasury. Main-game bonds wait while a season runs (the real nation is put away);
// season bonds pay into the season nation.
function tbRun(W) { if (chaosOn()) return; const now = Date.now(), m = tbMode(), A = tbAcc(m), st = tbStats(m); let any = false;
  for (const [u, list] of Object.entries(A)) { if (!list || !list.length) { delete A[u]; continue; } const n = W.A[u]; if (!n || n.ai) continue; /* no nation right now: the money waits */ const due = list.filter(b => b.end <= now); if (!due.length) continue; A[u] = list.filter(b => b.end > now);
    for (const B of due) {
      /* audit risk: one chance that auditors hold the bond for half its term again, for 30% more interest */
      if (B.perk === 'audit' && !B.audited && !B.adm && tbRnd() < .2) { B.audited = 1; B.end = now + Math.max(60e3, (B.end - B.t) / 2); B.r = Math.round((B.r || 0) * 1.3 * 1e5) / 1e5; A[u].push(B); addNote(u, 'economy', `🕵 Auditors froze your ${B.tn} bond at ${B.bank} for a while longer. When it's released it pays 30% more interest (${(B.r * 100).toFixed(2)}%).`); continue; }
      let r = B.r || 0, extra = '';
      if (!B.adm) { if (B.perk === 'market' && B.mk0 > 0) { const ch = Math.max(-.1, Math.min(.1, sxBase(SX.idx.k) / B.mk0 - 1)); r = r + ch; extra = ` The index ${ch >= 0 ? 'gained' : 'lost'} ${(Math.abs(ch) * 100).toFixed(1)}% over the term.`; }
        if (B.perk === 'lucky' && tbRnd() < .03) { r *= 10; extra = ' 🎰 LUCKY DRAW: ten times the interest!'; }
        if (B.perk === 'shady' && tbRnd() < .15) { r = -.2; extra = ' 💀 The bank collapsed: only 80% of your money came back.'; }
        if (B.perk === 'gamble') extra = ` 🎲 Your surprise rate was ${(r * 100).toFixed(2)}%.`;
        if (B.xp) { try { core.gainXP(W, u, B.xp); extra += ` ⭐ +${B.xp} XP.`; } catch (e) {} } }
      const pay = Math.max(0, Math.floor(B.amt * (1 + r))); lateGive(W, n, pay, 'bonds'); st.paid += pay - B.amt; if (B.adm !== 'refund') tbCert(u, n, B, pay, extra);
      if (extra || B.adm === 'ins') { addNote(u, 'economy', B.adm === 'ins' ? `🛡 War insurance: your ${B.tn} bond at ${B.bank} paid out double, ${WP.moneyS(pay)}, after your nation fell.` : `🏦 Your ${B.tn} bond at ${B.bank} matured: ${WP.moneyS(pay)} is in your treasury.${extra}`); continue; }
      addNote(u, 'economy', B.adm === 'refund' ? `🏦 The administrators returned the ${WP.moneyS(pay)} in your ${B.tn} bond at ${B.bank}, without interest.` : `🏦 ${B.adm === 'pay' ? 'The administrators paid out your' : 'Your'} ${B.tn} bond at ${B.bank}${B.adm === 'pay' ? ' early, in full' : ' matured'}: ${WP.moneyS(pay)} is in your treasury (${WP.moneyS(B.amt)} plus ${WP.moneyS(pay - B.amt)} interest).`); }
    core.touch(W, u); any = true; }
  for (const k of Object.keys(S.tb.sheets)) if (now > S.tb.sheets[k].exp + 6 * HOUR) delete S.tb.sheets[k];
  return any; }
const tbAdmM = b => (b && b.m === 'season' ? 'season' : 'main');
function tbAdminView(m) { const all = []; let held = 0, owed = 0; for (const [u, list] of Object.entries(tbAcc(m))) { const d = S.docs['nations/' + u]; for (const b of list || []) { all.push({ u, nation: d ? d.name : (m === 'main' && S.fresh ? 'real nation (back after the season)' : 'no nation yet'), ...b }); held += b.amt; owed += Math.floor(b.amt * (b.r || 0)); } }
  all.sort((a, b) => a.end - b.end); return { m, live: tbMode() === m, cfg: tbCfg(m), def: m === 'season' ? TB_DEF_S : TB_DEF, terms: tbTerms(m), defTerms: TB_TERMS.map(T => { const d = tbTermDef(m, T); return { k: T.k, n: T.n, h: d.h, r: d.r, fee: d.fee }; }), banks: TB_BANKS.map(b => b[1] + ' ' + b[0]), season: !!S.fresh, seasonEnd: tbSeasonEnd(), bonds: all, held, owed, stats: tbStats(m), sheets: Object.values(S.tb.sheets).filter(x => x.m === m).length }; }
function tbAdmin(me, b) { const op = String(b.op || ''), m = tbAdmM(b), A = tbAcc(m), L = m === 'season' ? 'Season bonds' : 'Treasury bonds'; const find = () => { for (const [u, list] of Object.entries(A)) { const i = (list || []).findIndex(x => x.id === String(b.id)); if (i >= 0) return [u, i]; } return [null, -1]; };
  if (op === 'set') { const v = b.cfg || {}, nc = {}, num_ = (k, lo, hi) => { const x = Number(v[k]); if (!Number.isFinite(x) || x < lo || x > hi) throw new Error(`${k} must be between ${lo} and ${hi}.`); nc[k] = x; };
    try { nc.on = !!v.on; nc.capOn = !!v.capOn; num_('capF', 0, 10); num_('floor', 0, 1e12); num_('min', 0, 1e12); num_('maxN', 1, 20); num_('rateX', 0, 5); num_('bribeCost', 0, .5); num_('bribeP', 0, 1); num_('bribeX', 1, 5); num_('penalty', 0, .5); num_('sheetMin', 1, 1440);
      if (m === 'main') { num_('supAmt', 0, 1e13); num_('supR', 0, 2); num_('supH', 1, 2000); num_('supPer', 1, 1000); num_('supMax', 0, 20); }
      if (v.terms && typeof v.terms === 'object') { nc.terms = {}; for (const T of TB_TERMS) { const x = v.terms[T.k] || {}, h = +x.h, r0 = +x.r0, r1 = +x.r1, fee = +x.fee;
        if (!(h >= .05 && h <= 2000)) throw new Error(`${T.n}: the length must be between 0.05 and 2000 hours.`); if (!(r0 >= 0 && r0 <= 1) || !(r1 >= r0 && r1 <= 2)) throw new Error(`${T.n}: the lowest rate must be 0–100% and the highest at least the lowest.`); if (!(fee >= 0 && fee <= .5)) throw new Error(`${T.n}: the top fee must be 0–50%.`);
        nc.terms[T.k] = { h, r0, r1, fee }; } } } catch (e) { return { err: e.message }; }
    if (m === 'season') S.config.tbS = nc; else S.config.tb = nc; for (const k of Object.keys(S.tb.sheets)) if (S.tb.sheets[k].m === m) delete S.tb.sheets[k]; /* new rules apply to fresh offers at once; bonds already bought keep theirs */ audit(me.name, L, 'settings', JSON.stringify(nc)); }
  else if (op === 'pay' || op === 'refund') { const [u, i] = find(); if (!u) return { err: 'That bond is gone.' }; const B = A[u][i]; B.end = Date.now(); B.adm = op; if (op === 'refund') B.r = 0;
    audit(me.name, L, op === 'pay' ? 'paid out early in full' : 'refunded without interest', `${(S.docs['nations/' + u] || {}).name || 'a player'}: ${WP.moneyS(B.amt)}${m === 'main' && S.fresh ? ' (pays when the season ends)' : ''}`); }
  else if (op === 'refundall') { let k = 0, tot = 0; const now = Date.now(); for (const list of Object.values(A)) for (const B of list || []) { B.end = now; B.r = 0; B.adm = 'refund'; k++; tot += B.amt; } audit(me.name, L, 'all bonds refunded', `${k} bonds, ${WP.moneyS(tot)}`); }
  else if (op === 'newsheets') { for (const k of Object.keys(S.tb.sheets)) if (S.tb.sheets[k].m === m) delete S.tb.sheets[k]; audit(me.name, L, 'new bank offers for everyone'); }
  else return { err: 'Unknown action.' };
  persist(); return { ok: true }; }
// DIVIDENDS: every payout period, shares held for the whole period earn a share of their price (see WP.SX.div). Yields follow the world.
const sxDivH = () => (S.fresh ? SX.div.hS : SX.div.h);
function sxDivRates(W) { const D = SX.div, mk = S.sx.mk || {}, cl = v => Math.max(D.lo, Math.min(D.hi, v)), scarce = r => cl(1 + (.8 - (mk[r] > 0 ? Math.min(1.5, mk[r]) : .8)) * 1.2);
  let wars = 0; try { const seen = new Set(); for (const u of Object.keys(W.A)) for (const v of core.wars(W, u)) { const k_ = u < v ? u + '|' + v : v + '|' + u; if (!seen.has(k_)) { seen.add(k_); wars++; } } } catch (e) {}
  const space = (((S.late && S.late.hof) || []).filter(x => x.kind === 'space' && Date.now() - (x.t || 0) < 864e5)).length, gamesOn = !!(S.games && Date.now() < (S.games.end || 0));
  const f = { MOIL: scarce('oil'), TITN: scarce('steel'), HRVS: scarce('food'), AEGS: cl(.6 + .15 * wars), NOVA: cl(1 + (gamesOn ? .4 : 0) + .25 * space) };
  const why = { MOIL: mk.oil > 0 ? (mk.oil < .65 ? 'oil is scarce' : mk.oil > 1 ? 'oil is plentiful' : 'oil supply is normal') : '', TITN: mk.steel > 0 ? (mk.steel < .65 ? 'steel is scarce' : mk.steel > 1 ? 'steel is plentiful' : 'steel supply is normal') : '', HRVS: mk.food > 0 ? (mk.food < .65 ? 'food is scarce' : mk.food > 1 ? 'food is plentiful' : 'food supply is normal') : '', AEGS: wars ? `${wars} war${wars > 1 ? 's' : ''} going on` : 'the world is at peace', NOVA: gamesOn ? 'the World Games are on' : space ? 'a space milestone today' : '' };
  const x = S.fresh ? D.seasonX : 1, day = {}; for (const k of SXK) day[k] = D.day[k] * f[k] * x; day[SX.idx.k] = SXK.reduce((t, k) => t + day[k], 0) / SXK.length;
  const per = {}; for (const k of SX_ALL) per[k] = day[k] * sxDivH() / 24; return { day, per, why, everyH: sxDivH() }; }
let sxRC = null;
function sxDiv(W) { try { sxRC = sxDivRates(W); } catch (e) {} const X = S.sx, now = Date.now(), H_ = sxDivH() * HOUR; if (!X.divNext || X.divNext > now + H_) X.divNext = now + H_; if (now < X.divNext) return; X.divNext = now + H_;
  if (!sxOn() || chaosOn() || (S.fresh && S.fresh.wait)) return; const R_ = sxDivRates(W); let tot = 0;
  for (const [u, n] of Object.entries(W.A)) { const x = n.sx; if (!x || n.ai) continue; x.dm = x.dm || {}; let got = 0, owe = 0; const parts = [];
    for (const k of Object.keys(x.h || {})) { if (!SX_ALL.includes(k)) continue; const el = Math.min(x.dm[k] || 0, x.h[k] || 0), amt = Math.floor(el * sxBase(k) * R_.per[k]); if (amt > 0) { got += amt; parts.push(`${k} ${WP.moneyS(amt)}`); } }
    for (const k of Object.keys(x.sh || {})) { const q = x.sh[k]; if (!q || !SX_ALL.includes(k)) continue; const el = Math.min(q.dm || 0, q.u || 0); owe += Math.floor(el * sxBase(k) * R_.per[k]); q.dm = q.u; }
    const dm = {}; for (const k of Object.keys(x.h || {})) if (x.h[k] > 0) dm[k] = x.h[k]; x.dm = dm;
    if (got > 0) { lateGive(W, n, got, 'stocks'); x.divT = (x.divT || 0) + got; x.divL = { t: now, amt: got }; tot += got; }
    let pay = 0; if (owe > 0) { pay = Math.min(owe, Math.max(0, Math.floor(n.cash || 0))); if (pay > 0) { latePay(W, n, pay, 'stocks'); x.divOwe = (x.divOwe || 0) + pay; } }
    if (got > 0 || pay > 0) { core.touch(W, u); addNote(u, 'economy', `💰 Dividends: ${got > 0 ? `${WP.moneyS(got)} from your shares (${parts.join(', ')})` : ''}${got > 0 && pay > 0 ? '. ' : ''}${pay > 0 ? `Your shorts paid ${WP.moneyS(pay)} in dividends on the shares they owe` : ''}.`); } }
  X.divPaid = (X.divPaid || 0) + tot; X.divLast = { t: now, amt: tot }; persist(); }
// one-time: shares and shorts already held when dividends began count as held for the first payout
if (!S.migSxDiv) { S.migSxDiv = 1; for (const d of Object.values(S.docs)) { const x = d && d.sx; if (!x) continue; x.dm = {}; for (const k of Object.keys(x.h || {})) if (x.h[k] > 0) x.dm[k] = x.h[k]; for (const q of Object.values(x.sh || {})) if (q) q.dm = q.u; } }
// the world loop notes what happened in the world; the next price step uses it
let sxEvQ = [];
function sxGather(W) { const now = Date.now(), X = S.sx; if (chaosOn()) { X.last = now; return; } /* Chaos world is a separate pretend world: its wars, strikes and nukes are not news for the exchange */ const ev = sxEvents(W, X.last || now - 30e3, now); X.last = now; if (ev.length) sxEvQ.push(...ev); try { sxFund(W); } catch (e) { logErr('Market fundamentals: ' + (e.stack || e)); } }
// ===== A REALISTIC MARKET (Nov 29): every company has a FAIR VALUE set by the state of the world, and its price drifts toward it.
// Earnings are reported on a schedule against a published consensus; analysts post targets and ratings; a fear & greed gauge sums up
// the mood; prices swing harder in stormy spells. The every-few-seconds coin flip stays, so luck still matters, but reading the world
// (shortages, wars, growth, research, disasters) gives a real edge. No single player can move a fundamental far: every input is a whole-world
// figure, smoothed over hours, and clamped.
const SXR = { tick: 60e3, pe: 15, consAhead: 3 * HOUR, anaH: 2 * HOUR, momN: 1800, momA: .06 };
const sxHalfH = () => S.fresh ? 24 : 48;      // hours for prices to close half the gap to fair value (Dec 5: was 72 and 120, so slow that noise drowned it; now a share bought well below fair value really does tend to recover)
const sxEarnH = () => S.fresh ? 8 : 24;      // each company reports every this many hours (staggered)
const sxGauss = () => sxNorm();
function sxWorldStats(W) { const now = Date.now(), A = Object.values(W.A).filter(Boolean), hum = A.filter(n => !n.ai), sum = f => A.reduce((t, n) => t + (+f(n) || 0), 0);
  let wars = 0; try { const seen = new Set(); for (const u of Object.keys(W.A)) for (const v of core.wars(W, u)) { const k_ = u < v ? u + '|' + v : v + '|' + u; if (!seen.has(k_)) { seen.add(k_); wars++; } } } catch (e) {}
  const mk = S.sx.mk || {}, inH = (arr, h, f) => (arr || []).filter(x => now - (+f(x) || 0) < h * HOUR).length;
  return { wars, gdp: sum(n => n.gdp), mil: sum(n => (n.troops || 0) + (n.ships || 0) * 20 + (n.air || 0) * 15), pop: sum(n => n.pop), tech: hum.length ? hum.reduce((t, n) => t + (n.tech || 0), 0) / hum.length : 0,
    oil: mk.oil > 0 ? mk.oil : .85, steel: mk.steel > 0 ? mk.steel : .85, food: mk.food > 0 ? mk.food : .85,
    strikes: inH(S.strikeLog, 6, x => x.t), nukes: inH(S.nukes, 24, x => x.t), dis: inH(S.dis, 24, x => x.t), space: (((S.late && S.late.hof) || []).filter(x => x.kind === 'space' && now - (x.t || 0) < 864e5)).length,
    crisis: !!(S.crisis && !S.crisis.over && now < (S.crisis.end || 0) && S.crisis.key !== 'boss'), boss: !!(S.crisis && !S.crisis.over && now < (S.crisis.end || 0) && S.crisis.key === 'boss'), games: !!(S.games && now < (S.games.end || 0)) }; }
// what each company would earn in this world, relative to normal (1 = normal), and the reasons, in words
function sxEarnPower(st, tr) { const cl = (v, a, b) => Math.max(a, Math.min(b, v)), scar = s => cl(1 + (.85 - Math.min(1.6, s)) * .55, .72, 1.4), w = Math.min(6, st.wars);
  const E = {
    MOIL: scar(st.oil) * (1 + .025 * w) * (st.nukes ? .96 : 1) * (st.crisis ? .95 : 1),
    TITN: scar(st.steel) * (1 + .6 * (tr.gdp - 1)) * (1 + .015 * w) * (st.dis ? 1.02 : 1) * (st.crisis ? .95 : 1),
    AEGS: (1 + .055 * w + .02 * Math.min(6, st.strikes) + (st.boss ? .12 : 0) + (st.nukes ? .04 : 0)) * (1 + .5 * (tr.mil - 1)),
    NOVA: (1 + .8 * (tr.tech - 1) + .05 * Math.min(3, st.space) + (st.games ? .05 : 0) - (st.crisis ? .07 : 0) - .015 * w - (st.nukes ? .04 : 0)) * (1 + .3 * (tr.gdp - 1)),
    HRVS: scar(st.food) * (1 + .4 * (tr.pop - 1)) * (1 - .03 * Math.min(4, st.dis)) * (st.games ? 1.02 : 1) * (st.crisis ? .96 : 1) };
  for (const k of Object.keys(E)) E[k] = cl(E[k], .6, 1.6);
  const lvl = (s, nm) => s < .65 ? [1, `${nm} is scarce`] : s > 1.05 ? [-1, `${nm} is plentiful`] : [0, `${nm} supply is normal`], pct = v => Math.abs(v - 1) < .01 ? 'steady' : `${v >= 1 ? '+' : '−'}${Math.abs(Math.round((v - 1) * 100))}% vs normal`;
  const D = { MOIL: [lvl(st.oil, 'Oil'), w ? [1, `${w} war${w > 1 ? 's' : ''} on`] : [0, 'No wars'], st.crisis ? [-1, 'World crisis'] : null],
    TITN: [lvl(st.steel, 'Steel'), [tr.gdp > 1.01 ? 1 : tr.gdp < .99 ? -1 : 0, `World GDP ${pct(tr.gdp)}`], w ? [1, 'War rebuilding'] : null],
    AEGS: [w ? [1, `${w} war${w > 1 ? 's' : ''} on`] : [-1, 'The world is at peace'], st.strikes ? [1, `${st.strikes} strike${st.strikes > 1 ? 's' : ''} in 6 h`] : null, st.boss ? [1, 'A Rising Power threatens the world'] : null, [tr.mil > 1.01 ? 1 : tr.mil < .99 ? -1 : 0, `World armies ${pct(tr.mil)}`]],
    NOVA: [[tr.tech > 1.005 ? 1 : tr.tech < .995 ? -1 : 0, `Research ${pct(tr.tech)}`], st.space ? [1, 'Space milestone today'] : null, st.games ? [1, 'World Games on'] : null, st.crisis ? [-1, 'World crisis'] : null, w ? [-1, 'Wars hurt trade'] : null],
    HRVS: [lvl(st.food, 'Food'), [tr.pop > 1.005 ? 1 : tr.pop < .995 ? -1 : 0, `Population ${pct(tr.pop)}`], st.dis ? [-1, `${st.dis} disaster${st.dis > 1 ? 's' : ''} today`] : null] };
  for (const k of Object.keys(D)) D[k] = D[k].filter(Boolean);
  return { E, D }; }
function sxHL(text, k, kind) { const X = S.sx; X.news = [{ t: Date.now(), hl: String(text).slice(0, 220), k: k || null, kind: kind || 'news' }, ...(X.news || [])].slice(0, 40); }
function sxFund(W) { const X = S.sx, now = Date.now(); if (X.fdT && now - X.fdT < SXR.tick) return; X.fdT = now; if (chaosOn() || (S.fresh && S.fresh.wait)) return;
  const st = sxWorldStats(W), F = X.fd = X.fd || { base: null, e: {}, anc: {} }, bh = (S.fresh ? 24 : 72) * HOUR, a = 1 - Math.exp(-SXR.tick / bh);
  if (!F.base) F.base = { gdp: st.gdp || 1, mil: st.mil || 1, pop: st.pop || 1, tech: st.tech || 1 };
  const tr = {}; for (const k of ['gdp', 'mil', 'pop', 'tech']) { const b = F.base[k] || 1; tr[k] = Math.max(.8, Math.min(1.25, (st[k] || b) / b)); F.base[k] = b + ((st[k] || b) - b) * a; } // a slowly moving "normal" for each world figure
  const { E, D } = sxEarnPower(st, tr), sm = 1 - Math.exp(-SXR.tick / (2 * HOUR)); // earnings power follows the world over about two hours
  for (const k of SXK) { const p = WP.sxPrice(X.p, k); F.e[k] = F.e[k] ? F.e[k] + (E[k] - F.e[k]) * sm : E[k]; if (!(F.anc[k] > 0)) F.anc[k] = p / F.e[k]; // at launch, fair value starts at today's price: no jump
    F.anc[k] *= Math.exp(Math.log(p / (F.anc[k] * F.e[k])) * (SXR.tick / (21 * 864e5))); } // the market slowly re-rates its idea of normal toward where trading has taken the price
  F.D = D; F.st = { wars: st.wars, crisis: st.crisis, boss: st.boss };
  const halfSteps = sxHalfH() * 3600 / SX.stepS, th = Math.LN2 / halfSteps; X.pull = {}; for (const k of SXK) { const fv = F.anc[k] * F.e[k], p = WP.sxPrice(X.p, k); X.pull[k] = th * Math.log(fv / p); }
  // stormy spells: wars and crises make every price swing harder
  X.vt = 1 + .06 * Math.min(6, st.wars) + (st.crisis ? .3 : 0) + (st.boss ? .2 : 0) + (st.nukes ? .25 : 0);
  // earnings: a consensus is published three hours ahead; the report compares what the company actually earned over the period with it
  const P = sxEarnH() * HOUR; X.er = X.er || {};
  SXK.forEach((k, i) => { const R = X.er[k] = X.er[k] || {}; if (!R.next || R.next > now + 2 * P) { R.next = now + P * (i + 1) / SXK.length; R.acc = [0, 0]; R.cons = null; }
    R.acc = R.acc || [0, 0]; R.acc[0] += F.e[k]; R.acc[1]++; const eps = v => Math.round(F.anc[k] * v / SXR.pe / (X.F[k] || 1) * 100) / 100, avg = R.acc[0] / R.acc[1];
    if (!R.cons && now >= R.next - SXR.consAhead) { const guess = avg * Math.pow(F.e[k] / avg, .5) * (1 + sxGauss() * .03); R.cons = eps(guess); R.consE = guess; R.consT = now; sxHL(`${SX.secs[k].n} reports in 3 hours. Analysts expect earnings of $${R.cons.toFixed(2)} a share.`, k, 'cons'); }
    if (now >= R.next) { const act = avg * (1 + sxGauss() * .012), ce = R.consE || avg, surp = act / ce - 1, guide = F.e[k] / avg - 1, g = guide > .02 ? 1 : guide < -.02 ? -1 : 0;
      const jump = Math.max(-.06, Math.min(.06, 1.5 * surp + .01 * g)); X.jump = X.jump || {}; X.jump[k] = (X.jump[k] || 0) + jump; F.anc[k] *= 1 + .25 * Math.max(-.1, Math.min(.1, surp));
      R.last = { t: now, act: eps(act), cons: R.cons != null ? R.cons : eps(ce), surp: Math.round(surp * 1000) / 10, g, jump: Math.round(jump * 1000) / 10 }; R.hist = [R.last, ...(R.hist || [])].slice(0, 6);
      sxHL(`${SX.secs[k].n} earned $${R.last.act.toFixed(2)} a share against $${R.last.cons.toFixed(2)} expected: ${Math.abs(surp) < .004 ? 'in line' : surp > 0 ? `a ${R.last.surp}% beat` : `a ${Math.abs(R.last.surp)}% miss`}${g > 0 ? ', and it raised its outlook' : g < 0 ? ', and it lowered its outlook' : ''}.`, k, surp >= 0 ? 'beat' : 'miss');
      // a board decides on a split at its report, like a real company: a strong business with a share price gone high splits to keep shares affordable;
      // a weak one with a share price gone low combines shares (a reverse split). Announced two hours ahead. Nobody gains or loses: holders get more (or fewer) shares at a matching price.
      try { const show = sxShow(k), pend = (X.spl || {})[k]; if (!pend) { let x = 0; if (show >= 250 && F.e[k] >= 1.03 && surp >= 0) x = show >= 450 ? 4 : show >= 350 ? 3 : 2; else if (show <= 25 && F.e[k] <= .95) x = show <= 12 ? 1 / 4 : 1 / 3;
        if (x) { X.spl = X.spl || {}; X.spl[k] = { x, at: now + 2 * HOUR, t: now }; const nm = SX.secs[k].n, pos = /s$/.test(nm) ? nm + "'" : nm + "'s"; sxHL(x > 1 ? `${pos} board approves a ${x}-for-1 stock split after a strong report: in 2 hours every share becomes ${x}, each at ${x === 2 ? 'half the price' : x === 3 ? 'a third of the price' : 'a quarter of the price'}.` : `${pos} board approves a 1-for-${Math.round(1 / x)} reverse split to lift its low share price: in 2 hours every ${Math.round(1 / x)} shares become 1, at ${Math.round(1 / x)} times the price.`, k, 'split'); } } } catch (e) {}
      R.next = now + P; R.acc = [0, 0]; R.cons = null; R.consE = null; } });
  // analysts: a price target near fair value (they are not always right) and a rating, refreshed every two hours
  X.an = X.an || {}; for (const k of SXK) { const A_ = X.an[k] = X.an[k] || {}; if (A_.t && now - A_.t < SXR.anaH) continue; A_.b = (A_.b || 0) * .9 + sxGauss() * .044; /* analysts have a lasting bias, often 5 to 10% off, like real ones */ const fv = F.anc[k] * F.e[k], tgt = fv * (1 + Math.max(-.25, Math.min(.25, A_.b + sxGauss() * .03))), p = WP.sxPrice(X.p, k), up = tgt / p - 1;
    const r = A_.r === 'Buy' ? (up < .03 ? (up < -.07 ? 'Sell' : 'Hold') : 'Buy') : A_.r === 'Sell' ? (up > -.03 ? (up > .07 ? 'Buy' : 'Hold') : 'Sell') : up > .07 ? 'Buy' : up < -.07 ? 'Sell' : 'Hold'; /* a rating only changes on a clear move, so they do not flip back and forth */ if (A_.r && A_.r !== r) sxHL(`Analysts ${({ Buy: 3, Hold: 2, Sell: 1 })[r] > ({ Buy: 3, Hold: 2, Sell: 1 })[A_.r] ? 'upgrade' : 'downgrade'} ${SX.secs[k].n} to ${r}, with a target of $${(tgt / (X.F[k] || 1)).toFixed(2)}.`, k, 'ana');
    A_.t = now; A_.tgt = tgt; A_.r = r; }
  // fear & greed
  try { const m = X.m5 || [], ix = SX_ALL.length - 1, old = m.length > 72 ? m[m.length - 73] : m[0], cur = m[m.length - 1], r6 = old && cur && old.p[ix] > 0 ? cur.p[ix] / old.p[ix] - 1 : 0, d0 = m[0];
    const breadth = d0 && cur ? SXK.filter((k, i) => cur.p[i] > d0.p[i]).length / SXK.length : .5; X.fg = Math.round(Math.max(0, Math.min(100, 50 + 150 * r6 + 30 * (breadth - .5) - 3 * Math.min(6, st.wars) - (st.crisis ? 12 : 0) - (st.nukes ? 10 : 0) - 25 * ((X.vt || 1) - 1)))); } catch (e) {} }
function sxResearch() { const X = S.sx, F = X.fd; if (!F || !F.e) return null; const out = {};
  for (const k of SXK) { const R = (X.er || {})[k] || {}, A_ = (X.an || {})[k] || {}, f = X.F[k] || 1, ttm = (R.hist || []).slice(0, 3); const epsY = ttm.length ? ttm.reduce((t, h) => t + h.act, 0) / ttm.length : null;
    out[k] = { e: Math.round(F.e[k] * 1000) / 1000, why: (F.D || {})[k] || [], r: A_.r || null, tgt: A_.tgt ? Math.round(A_.tgt / f * 100) / 100 : null, next: R.next || 0, cons: R.cons, last: R.last || null, hist: (R.hist || []).slice(0, 4), pe: epsY ? Math.round(sxShow(k) / epsY * 10) / 10 : null, eps: epsY ? Math.round(epsY * 100) / 100 : null, vq: Math.round(((X.vr || {})[k] || 1) * 100) / 100, spl: (X.spl || {})[k] ? { x: X.spl[k].x, at: X.spl[k].at } : null }; }
  return { co: out, fg: X.fg == null ? 50 : X.fg, earnH: sxEarnH(), halfH: sxHalfH() }; }
// a price step, every few seconds
function sxFast() { if (SHUTTING) return; const now = Date.now(), X = S.sx, ev = sxEvQ; sxEvQ = [];
  X.vr = X.vr || {}; X.mom = X.mom || {}; const pull0 = X.pull || {}; X.pull = {}; for (const k of SXK) X.pull[k] = (pull0[k] || 0) + SXR.momA * (X.mom[k] || 0); /* a little short-term momentum, as in real markets */
  try { finJumpFeed(X); } catch (e) {}
  const r = WP.sxStep(X, [sxNorm(), ...SXK.map(sxNorm)], ev), news = []; X.pull = pull0; X.jump = {};
  { const sig = SX.sm * Math.sqrt(SX.stepS / (SX.tickMin * 60)); for (const k of SXK) { const v = r.mv[k] || 0, cur = X.vr[k] || 1, tgt = X.vt || 1; X.vr[k] = Math.max(.6, Math.min(2.5, cur + (tgt - cur) / 7200 + (Math.abs(v) > 6 * sig * (SX.secs[k].s / SX.sm) * cur * Math.max(.25, Math.min(3, X.v || 1)) ? .12 : 0))); /* Dec 3: a 'big move' is measured against the swings the company is having right now. Before, a wild market setting made ordinary steps count as big, so every company stayed stuck at its stormiest and prices sank */ X.mom[k] = (X.mom[k] || 0) + (v - (X.mom[k] || 0)) / SXR.momN; } }
  for (const k of SXK) { const sp = (X.spl || {})[k]; if (sp && now >= sp.at) { X.F[k] = (X.F[k] || 1) * sp.x; news.push({ t: now, split: k, x: sp.x }); delete X.spl[k]; continue; } }
  for (const k of SXK) { if ((X.spl || {})[k]) continue; const d = sxShow(k); if (d > SX.splitHi) { X.F[k] = (X.F[k] || 1) * SX.splitX; news.push({ t: now, split: k, x: SX.splitX }); } else if (d < SX.splitLo) { X.F[k] = (X.F[k] || 1) / SX.splitX; news.push({ t: now, split: k, x: 1 / SX.splitX }); } }
  const p = SX_ALL.map(k => Math.round(sxShow(k) * 1e4) / 1e4); SXTK.push([now, p]); if (SXTK.length > 1300) SXTK = SXTK.slice(-1200);
  const rec = X.n % SX_REC === 0 || news.length; if (rec) { X.chain = crypto.createHash('sha256').update(X.chain + JSON.stringify([X.n, now, p])).digest('hex'); X.log.push({ t: now, n: X.n, p, h: X.chain }); if (X.log.length > SX_LIVE + 60) X.log = X.log.slice(-SX_LIVE); }
  const b5 = Math.floor(now / SX_TICK); if (!X.m5.length || Math.floor(X.m5[X.m5.length - 1].t / SX_TICK) !== b5) { X.m5.push({ t: now, p }); X.m5 = X.m5.slice(-288); }
  const hr = Math.floor(now / HOUR); if (!X.hr.length || Math.floor(X.hr[X.hr.length - 1].t / HOUR) !== hr) { X.hr.push({ t: now, p }); X.hr = X.hr.slice(-720); }
  if (r.why.length) { const mv = SXK.map(k => [k, r.mv[k]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]); const fx = SXK.filter(k => Math.abs(r.fx[k] || 0) >= 5e-5).map(k => [k, Math.round(r.fx[k] * 1e4) / 1e4]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])); news.push({ t: now, ev: ev.map(e => [e[0], e[1]]), mv, fx }); }
  if (news.length) X.news = [...news.reverse(), ...X.news].slice(0, 40);
  X.next = now + SX_STEP;
  if (sxOn() && !chaosOn() && !(S.fresh && S.fresh.wait) && Object.values(S.docs).some(d => d && d.sx && ((d.sx.o && d.sx.o.length) || (d.sx.sh && Object.keys(d.sx.sh).some(k => !SX_ALL.includes(k) || d.sx.sh[k].u * sxBase(k) >= 1.9 * d.sx.sh[k].n)) || (d.sx.c && d.sx.c.some(c => !SX_ALL.includes(c.s) || !((d.sx.h || {})[c.s] > 1e-9) || (c.t < now && (c.dir === 'up' ? sxBase(c.s) >= c.pb : sxBase(c.s) <= c.pb))))))) { const W = mkWorld(); if (sxFill(W, now)) commit(W); }
  if (news.length || X.n % 30 === 0) persist(); broadcast('sx', { t: now, p, next: X.next, news: news.length ? X.news.slice(0, news.length) : null, h: rec ? X.chain : undefined, F: X.n % 10 === 0 || news.length ? X.F : undefined }); return true; }
setInterval(() => { try { sxFast(); } catch (e) { logErr('Exchange: ' + (e.stack || e)); } }, SX_STEP);
function sxView(uid) { const X = S.sx, n = S.docs['nations/' + uid], now = Date.now();
  return { on: sxOn(), why: !sxOn() ? 'The exchange is closed by the administrators.' : lateOff() || '', k: SX_ALL, p: SX_ALL.map(k => Math.round(sxShow(k) * 1e4) / 1e4), F: X.F, log: X.m5.map(x => [x.t, x.p]), live: (() => { const t0 = SXTK.length ? SXTK[0][0] : Infinity; return [...X.log.slice(-SX_LIVE).filter(x => x.t > now - HOUR && x.t < t0).map(x => [x.t, x.p]), ...SXTK]; })(), hr: X.hr.map(x => [x.t, x.p]), news: X.news, next: X.next, now, chain: X.chain, n: X.n, fees: Math.round(X.fees), vol: Math.round(X.vol),
    top: Object.values(S.docs).filter(d => d && d.sx && d.name && (d.sx.real || 0) > 0).map(d => ({ name: d.name, real: Math.round(d.sx.real) })).sort((a, b) => b.real - a.real).slice(0, 5), fee: SX.fee, cap: SX.capGdp,
    div: (() => { try { const R_ = sxRC || (sxRC = sxDivRates(mkWorld())); return { next: X.divNext || 0, everyH: R_.everyH, day: SX_ALL.map(k => Math.round(R_.day[k] * 1e5) / 1e5), why: SX_ALL.map(k => R_.why[k] || ''), paid: Math.round(X.divPaid || 0) }; } catch (e) { return null; } })(),
    rs: (() => { try { return sxResearch(); } catch (e) { return null; } })(),
    me: n ? { cap: Math.round(sxCap(n)), val: Math.round(sxVal(n)) } : null }; }
function sxOrder(me, b) { const off = lateOff(); if (off) return { err: off }; if (!sxOn()) return { err: 'The exchange is closed right now.' }; if (finaleLock()) return { err: 'Not during the season finale.' };
  const W = mkWorld(), n = W.A[me.id]; if (!n || n.ai) return { err: 'Found a nation first.' }; if (core.rankOf(n.xp) < SX.rank) return { err: 'The exchange opens at the rank of Elder.' }; if ((n.wgz || 0) > Date.now()) return { err: 'Not during war games.' };
  const x = n.sx = n.sx || {}; x.h = x.h || {}; x.cost = x.cost || {}; x.o = x.o || []; const op = String(b.op || ''), now = Date.now(); let msg;
  if (op === 'cancel') { const i = x.o.findIndex(o => o.id === String(b.id)); if (i < 0) return { err: 'That order has already been filled or cancelled.' }; const o = x.o[i]; x.o.splice(i, 1);
    if (o.side === 'buy' || o.side === 'short') lateGive(W, n, o.amt + o.fee, 'stocks'); else if (o.side !== 'cover') { x.h[o.s] = (x.h[o.s] || 0) + o.u; x.cost[o.s] = (x.cost[o.s] || 0) + (o.cost || 0); } msg = 'Order cancelled. Nothing was charged.'; }
  else if (op === 'buy' || op === 'sell') { const s = String(b.s || ''); if (!SX_ALL.includes(s)) return { err: 'Unknown company.' };
    x.rl = (x.rl || []).filter(t => t > now - HOUR); if (x.rl.length >= SX.perHour) return { err: `You can place ${SX.perHour} orders an hour. Try again a little later.` }; if (x.o.length >= SX.maxOrders) return { err: `You can have ${SX.maxOrders} orders waiting at once.` };
    if (op === 'buy' && sxBanned(me.id)) return { err: 'The administrators have stopped your nation from buying shares. You can still sell what you hold.' };
    if (op === 'buy') { const amt = Math.floor(Number(b.amt)); if (!Number.isFinite(amt) || amt < SX.min) return { err: `The smallest order is ${WP.moneyS(SX.min)}.` }; if (amt > 1e15) return { err: 'That is too much for one order.' }; if (!(n.cash >= amt)) return { err: 'Your treasury does not hold that much.' };
      const cap = sxCap(n), have = sxVal(n); if (have + amt > cap) return { err: `A nation can hold shares worth up to ${Math.round(SX.capGdp * 100)}% of its GDP (${WP.moneyS(cap)} for you). You hold ${WP.moneyS(have)}, so you can buy ${WP.moneyS(Math.max(0, cap - have))} more.` };
      const fee = Math.ceil(amt * SX.fee); latePay(W, n, amt, 'stocks'); x.o.push({ id: crypto.randomBytes(5).toString('hex'), s, side: 'buy', amt: amt - fee, fee, t: now }); msg = `Order placed: ${WP.moneyS(amt)} of ${s}. It fills at the next price.`; }
    else { const have = x.h[s] || 0; if (!(have > 0)) return { err: 'You hold no shares of that.' }; let f = Number(b.pct); if (!Number.isFinite(f) || !(f > 0)) return { err: 'Choose how much to sell.' }; f = Math.min(1, f); if (f > .995) f = 1; const u = have * f, worth = u * sxBase(s);
      if (f < 1 && worth < SX.min) return { err: `The smallest order is ${WP.moneyS(SX.min)}. Sell everything, or a bigger part.` }; const cost = (x.cost[s] || 0) * f; x.h[s] = have - u; x.cost[s] = (x.cost[s] || 0) - cost; if (f === 1) { delete x.h[s]; delete x.cost[s]; } if (x.dm && x.dm[s] != null) x.dm[s] = Math.min(x.dm[s], x.h[s] || 0);
      x.o.push({ id: crypto.randomBytes(5).toString('hex'), s, side: 'sell', u, cost, t: now }); msg = `Order placed: sell ${f === 1 ? 'all' : Math.round(f * 100) + '%'} of your ${s}. It fills at the next price.`; }
    x.rl.push(now); }
  else if (op === 'short' || op === 'cover') { const s = String(b.s || ''); if (!SX_ALL.includes(s)) return { err: 'Unknown company.' }; x.sh = x.sh || {};
    x.rl = (x.rl || []).filter(t => t > now - HOUR); if (x.rl.length >= SX.perHour) return { err: `You can place ${SX.perHour} orders an hour. Try again a little later.` }; if (x.o.length >= SX.maxOrders) return { err: `You can have ${SX.maxOrders} orders waiting at once.` };
    if (op === 'short') { if (sxBanned(me.id)) return { err: 'The administrators have stopped your nation from opening new positions. You can still close what you hold.' };
      const amt = Math.floor(Number(b.amt)); if (!Number.isFinite(amt) || amt < SX.min) return { err: `The smallest order is ${WP.moneyS(SX.min)}.` }; if (amt > 1e15) return { err: 'That is too much for one order.' }; if (!(n.cash >= amt)) return { err: 'Your treasury does not hold that much.' };
      const cap = sxCap(n), have = sxVal(n); if (have + amt > cap) return { err: `A nation can hold shares and shorts worth up to ${Math.round(SX.capGdp * 100)}% of its GDP (${WP.moneyS(cap)} for you). You hold ${WP.moneyS(have)}, so you can add ${WP.moneyS(Math.max(0, cap - have))} more.` };
      const fee = Math.ceil(amt * SX.fee); latePay(W, n, amt, 'stocks'); x.o.push({ id: crypto.randomBytes(5).toString('hex'), s, side: 'short', amt: amt - fee, fee, t: now }); msg = `Short placed: ${WP.moneyS(amt)} against ${s}. It opens at the next price.`; }
    else { const q = x.sh[s]; if (!q || !(q.u > 0)) return { err: 'You have no short on that.' }; if (x.o.some(o => o.side === 'cover' && o.s === s)) return { err: 'A close order for that short is already waiting.' }; let f = Number(b.pct); if (!Number.isFinite(f) || !(f > 0)) return { err: 'Choose how much to close.' }; f = Math.min(1, f); if (f > .995) f = 1;
      x.o.push({ id: crypto.randomBytes(5).toString('hex'), s, side: 'cover', f, t: now }); msg = `Order placed: close ${f === 1 ? 'all' : Math.round(f * 100) + '%'} of your short on ${s}. It fills at the next price.`; }
    x.rl.push(now); }
  else if (op === 'limit') { const s = String(b.s || ''), dir = b.dir === 'dn' ? 'dn' : 'up'; if (!SX_ALL.includes(s)) return { err: 'Unknown company.' }; x.c = x.c || [];
    const have = x.h[s] || 0; if (!(have > 0)) return { err: 'You hold no shares of that.' }; if (x.c.length >= SX.maxOrders) return { err: `You can have ${SX.maxOrders} standing sell orders at once.` };
    x.rl = (x.rl || []).filter(t => t > now - HOUR); if (x.rl.length >= SX.perHour) return { err: `You can place ${SX.perHour} orders an hour. Try again a little later.` };
    let f = Number(b.pct); if (!Number.isFinite(f) || !(f > 0)) return { err: 'Choose how much to sell.' }; f = Math.min(1, f); if (f > .995) f = 1;
    const px = Number(b.px), cur = sxShow(s); if (!Number.isFinite(px) || !(px > 0)) return { err: 'Type the price to sell at.' }; if (px > cur * 5 || px < cur / 5) return { err: 'Choose a price between a fifth of and five times the current price.' };
    if (dir === 'up' && !(px > cur)) return { err: `A take-profit price must be above the current price ($${cur.toFixed(2)}). To sell now, use Sell now.` }; if (dir === 'dn' && !(px < cur)) return { err: `A stop-loss price must be below the current price ($${cur.toFixed(2)}). To sell now, use Sell now.` };
    x.c.push({ id: crypto.randomBytes(5).toString('hex'), s, dir, u: have * f, pb: px * (S.sx.F[s] || 1), t: now }); x.rl.push(now);
    msg = `${dir === 'up' ? 'Take-profit' : 'Stop-loss'} order set: sell ${f === 1 ? 'all' : Math.round(f * 100) + '%'} of your ${s} if the price ${dir === 'up' ? 'rises to' : 'falls to'} $${px.toFixed(2)}.`; }
  else if (op === 'climit') { x.c = x.c || []; const i = x.c.findIndex(c => c.id === String(b.id)); if (i < 0) return { err: 'That order has already been filled or cancelled.' }; x.c.splice(i, 1); msg = 'Standing order cancelled.'; }
  else return { err: 'Unknown order.' };
  core.touch(W, me.id); commit(W); return { msg, me: S.docs['nations/' + me.id] || null, view: sxView(me.id) }; }
// closing the exchange hands every waiting order back untouched
function sxCancelAll() { const W = mkWorld(); for (const [u, n] of Object.entries(W.A)) { const x = n.sx; if (!x || !(x.o || []).length) continue; for (const o of x.o) { if (o.side === 'buy' || o.side === 'short') lateGive(W, n, o.amt + o.fee, 'stocks'); else if (o.side === 'cover') continue; else { x.h = x.h || {}; x.cost = x.cost || {}; x.h[o.s] = (x.h[o.s] || 0) + o.u; x.cost[o.s] = (x.cost[o.s] || 0) + (o.cost || 0); } } x.o = []; core.touch(W, u); } commit(W); }
// rebel camps: a new one appears on unclaimed land every couple of hours (up to the cap); old ones pack up after two days
// rebel camp settings, from the admin World events tab
const CAMP_DEF = { max: 12, perPlayer: true, everyMin: 60, lifeH: 48 };
const campCfg = () => ({ on: S.config.camps !== false, ...CAMP_DEF, ...(S.config.campCfg || {}) });
function campApply() { const c = campCfg(); WP.CAMP.max = c.max; WP.CAMP.perPlayer = c.perPlayer; WP.CAMP.everyH = c.everyMin / 60; WP.CAMP.lifeH = c.lifeH; }
campApply();
function campLoop(W) { campApply(); const now = Date.now(); if (S.config.camps === false) { if (S.camps.length) { S.camps.length = 0; W.campch = true; } return; }
  for (let i = S.camps.length - 1; i >= 0; i--) if (S.camps[i].until <= now || W.OWN[S.camps[i].h]) { S.camps.splice(i, 1); W.campch = true; }
  if (now < (S.nextCamp || 0) && S.migCamps2) return; const first = !S.nextCamp; S.nextCamp = now + WP.CAMP.everyH * HOUR * (.6 + rng() * .8); for (let i = 0; i < (first ? 3 : !S.migCamps2 ? 20 : 1); i++) if (core.campSpawn(W, rng)) W.campch = true; S.migCamps2 = 1; } // one-time after the update: six more at once, placed near the players who have none // the first time, three camps appear at once so there is something to fight straight away
// Dec 6: pirate fleets off the coasts (admin switch: config.pirates), and the World War watch (config.ww)
function pirLoop(W) { if (S.config.pirates === false) { if (S.pirates.length) { S.pirates.length = 0; W.pirch = true; } return; } const now = Date.now();
  if (now >= (S.nextPir || 0)) { S.nextPir = now + core.PIRATE.everyH * HOUR * (.6 + rng() * .8); const had = new Set(S.pirates.map(p => p.id)); core.pirSpawn(W, rng);
    // Dec 6: a new fleet is announced in World Chat, and the nation whose shore it sits off is told
    for (const p of S.pirates) if (!had.has(p.id)) { const L = core.PIRATE.lv[p.lv] || core.PIRATE.lv[0], o = core.owner(W, p.h), on = o && W.A[o]; systemMessage(`🏴‍☠️ A ${L.n.toLowerCase()} (${L.ships} ships) was sighted off ${core.pname(p.h)}${on ? `, ${on.name}'s coast` : ''}. Any nation with a navy can hunt it for its bounty: Military page → Pirate fleets.`); } }
  core.pirRaid(W, rng);
  if (S.nextPir !== S._pirNextSent) { S._pirNextSent = S.nextPir; broadcast('pirnext', S.nextPir || 0); } } // Dec 7: players can see when the next fleet is due
// Dec 7: the weekly world expedition. One goal for the whole server; every finished trip adds its guild points. When the goal is reached, everyone who helped is paid.
// ---------- Dec 7: official gear. Players at the top rank buy a real World Powers mug or T-shirt with money they earned (net casino winnings never count).
// A few each month, one of each per player, and the owner approves every claim before asking for an address by email (addresses never go in the game).
S.merch = S.merch || { claims: [] };
const MERCH = { mug: { ic: '☕', n: 'World Powers mug', price: 25e12, cap: 2 }, shirt: { ic: '👕', n: 'World Powers T-shirt', price: 65e12, cap: 1 }, xp: 100000, ageD: 30 };
const merchMonth = t => { const d = new Date((t || Date.now()) - 7 * 36e5); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }; // months on Denver time
const merchNext = () => { const d = new Date(Date.now() - 7 * 36e5); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) + 7 * 36e5; };
const merchSpendable = n => Math.max(0, Math.floor((n.cash || 0) - Math.max(0, (n.casino && n.casino.net) || 0)));
const merchLive = c => c.st !== 'refused';
function merchView(uid) { const m = merchMonth(), items = {}; for (const k of Object.keys(MERCH).filter(q => MERCH[q].price)) { const used = S.merch.claims.filter(c => c.item === k && merchLive(c) && merchMonth(c.t) === m).length; items[k] = { ic: MERCH[k].ic, n: MERCH[k].n, price: MERCH[k].price, cap: MERCH[k].cap, left: Math.max(0, MERCH[k].cap - used) }; }
  const n = uid && S.docs['nations/' + uid]; return { items, xp: MERCH.xp, ageD: MERCH.ageD, next: merchNext(), mine: uid ? S.merch.claims.filter(c => c.u === uid).map(c => ({ item: c.item, no: c.no, st: c.st, t: c.t })) : [], spend: n ? merchSpendable(n) : 0, owner: !!(uid && S.users[uid] && S.users[uid].admin) }; }
function merchBuy(me, item) { const n = S.docs['nations/' + me.id], M = MERCH[item]; if (!M || !M.price) throw Object.assign(new Error('Unknown item.'), { status: 400 });
  const no = e => { throw Object.assign(new Error(e), { status: 400 }); };
  if (!n) no('Found a nation first.'); if ((S.users[me.id] || {}).admin) no('The owner cannot claim gear.'); if ((n.xp || 0) < MERCH.xp) no('Official gear needs the rank of World Power.');
  if (Date.now() - (n.created || Date.now()) < MERCH.ageD * 864e5) no(`Your nation must be at least ${MERCH.ageD} days old.`); if (hcJail(me.id)) no('Not while you are held for a human check.');
  if (S.merch.claims.some(c => c.u === me.id && c.item === item && merchLive(c))) no(`You already have a ${M.n}. One of each per player.`);
  const v = merchView(me.id); if (!v.items[item].left) no(`This month's ${M.n}s are gone. New stock on the 1st.`);
  const sp = merchSpendable(n); if (sp < M.price) no(`You need ${WP.moneyS(M.price)} of earned money on hand. You have ${WP.moneyS(sp)}${(n.casino && n.casino.net) > 0 ? ' (your net casino winnings do not count)' : ''}.`);
  core.finSync(null, n); n.cash -= M.price; core.finSync(null, n, 'merch');
  const nr = S.merch.claims.filter(c => c.item === item && merchLive(c)).length + 1, id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  S.merch.claims.unshift({ id, u: me.id, name: n.name, item, no: nr, price: M.price, t: Date.now(), st: 'pending' });
  n.badges = [...(n.badges || []).filter(b => b.k !== 'merch-' + item), { s: 'merch', k: 'merch-' + item, ic: M.ic, t: `Official ${M.n} #${nr}` }];
  (n.log = n.log || []).unshift({ t: Date.now(), x: `${M.ic} You bought an official ${M.n} (#${nr}) for ${WP.moneyS(M.price)}. The owner will email you to arrange delivery.` }); n.log = n.log.slice(0, 60); setDoc('nations', me.id, n);
  const own = Object.keys(S.users).find(q => S.users[q].admin); if (own) addNote(own, 'rank', `${M.ic} ${n.name} bought an official ${M.n} (#${nr}). Approve it on the admin page (Casino → Official gear) and email them for an address.`);
  audit(n.name, 'Bought official gear', n.name, `${M.n} #${nr}`); persist(); broadcast('merch', merchView(null).items);
  return { msg: `${M.ic} You bought official ${M.n} #${nr}! The owner will email you at your account address to arrange delivery. The badge is on your nation.`, merch: merchView(me.id) }; }
function wexLoop(W) { if (S.config.wex === false) return; const now = Date.now(), L = core.WEXLIST;
  if (!S.wex || now >= S.wex.end) { const i = S.wex ? ((S.wex.i || 0) + 1) % L.length : 0, act = Object.values(W.A).filter(n => n && !n.ai && now - (n.lastTick || 0) < 3 * 864e5).length;
    S.wex = { i, k: L[i].k, goal: Math.max(core.WEX.min, act * core.WEX.per), prog: 0, by: {}, start: now, end: now + core.WEX.days * 864e5, done: 0 }; W.WEX = S.wex; W.wexch = true; return; }
  W.WEX = S.wex; if (!S.wex.done && S.wex.prog >= S.wex.goal) { S.wex.done = now; const k = core.wexPay(W); W.wexch = true; const E = L.find(q => q.k === S.wex.k) || {}; systemMessage(`${E.ic || '🌍'} WORLD EXPEDITION COMPLETE: "${E.n}"! ${k} nation${k === 1 ? '' : 's'} helped, and every one of them has been rewarded.`); } }
function wwLoop(W) { const now = Date.now(); if (now - (S.wwAt || 0) < 60e3) return; S.wwAt = now; const was = !!(S.ww && S.ww.on), st = S.config.ww === false ? { on: false, blocs: [], n: 0 } : core.wwOf(W);
  if (st.on && !was) { S.ww = { on: true, since: now, blocs: st.blocs, n: st.n }; const txt = `🌍 WORLD WAR! ${st.blocs.join(', ')} are at war. Until it ends, every battle and strike earns double experience and captured provinces yield 50% more loot.`; systemMessage(txt); broadcast('announce', { text: txt }); broadcast('ww', S.ww); persist(); audit('System', 'World War', 'started', st.blocs.join(', ')); }
  else if (!st.on && was) { const hrs = Math.max(0, Math.round((now - (S.ww.since || now)) / 36e5)); S.ww = { on: false, ended: now, blocs: S.ww.blocs || [] }; const txt = `🕊 The World War is over${hrs ? ` after ${hrs} hour${hrs === 1 ? '' : 's'}` : ''}. Battles are back to normal rewards.`; systemMessage(txt); broadcast('announce', { text: txt }); broadcast('ww', S.ww); persist(); }
  else if (st.on && was && JSON.stringify(st.blocs) !== JSON.stringify(S.ww.blocs)) { S.ww = { ...S.ww, blocs: st.blocs, n: st.n }; broadcast('ww', S.ww); } }
function disLoop(W) {
  const now = Date.now(), c = disCfg();
  for (const d of S.dis) { if (d.until <= now || d.done || !W.A[d.u] || BOTS.isBot(d.u) && rng() > .5) continue; // AI nations chip in for others now and then (up to 40% of the appeal)
    for (const u of Object.keys(W.A)) { if (!BOTS.isBot(u) || u === d.u || rng() > 1 / 90) continue; const bot = Object.keys(d.aid).filter(BOTS.isBot).reduce((s, x) => s + d.aid[x], 0); if (bot >= d.need * .4) break; const a = Math.floor(Math.min((W.A[u].cash || 0) * .003, d.need * .4 - bot)); if (a >= WP.DISASTER.minGive) try { core.exec(W, u, { c: 'relief', id: d.id, amt: a }, rng); } catch (e) { if (!e.user) throw e; } } }
  if (c.auto && now >= S.nextDis && humans(W).length >= 1) { S.nextDis = now + c.everyH * HOUR * (.5 + rng()) / core.climDisF(W); /* a warmer world has more disasters (climate switch) */ disasterStrike(W, null, null); }
}
// nuclear accidents: rare and random for nations with a nuclear program (about once a month each, never twice in a week)
function nukeAccLoop(W) {
  const now = Date.now(), K = WP.NUKEACC; if (S.config.nukeAcc === false) return;
  for (const [u, n] of Object.entries(W.A)) { if (!n.nuke || now - (n.nukeAcc || 0) < K.gapD * 864e5) continue;
    if (rng() < K.perDay * (n.warhead ? K.warheadX : 1) / 2880) nukeAccidentNow(W, u); }
}
function nukeAccidentNow(W, u) {
  const r = core.nukeAccident(W, u, rng); if (!r) return null; S.burn[r.h] = { t: Date.now(), n: 12 }; burnList();
  systemMessage(`☢ NUCLEAR ACCIDENT in ${r.name}: a reactor failure at ${r.place} has released radiation. ${WP.num(r.lost)} people lost; crops in the area are contaminated.`); broadcast('announce', { text: `☢ Nuclear accident in ${r.name}` }); return r;
}
// one world law a day goes to the Council, so world politics never sleeps
const DAILY_LAWS = ['climate', 'arms', 'freetrade', 'science', 'food', 'health', 'peacekeeping', 'nonukes', 'tariffs', 'freemarket', 'truce'];
// some world laws can only be voted on now and then, so a group can't re-pass them every time they run out (hours between votes)
const LAW_CD = { truce: 7 * 24, nonukes: 72, npt: 96 };
const LAW_WHAT = { truce: 'a world truce', nonukes: 'a nuclear weapons ban', npt: 'a non-proliferation treaty' };
if (S.council) { S.council.lastLaw = S.council.lastLaw || {}; if (S.council.lastTruce && !S.council.lastLaw.truce) S.council.lastLaw.truce = S.council.lastTruce;
  for (const k of Object.keys(LAW_CD)) if (S.council.lastLaw[k] == null) S.council.lastLaw[k] = (S.council.props || []).filter(p => p.type === k && p.status !== 'cancelled').reduce((m, p) => Math.max(m, p.t || 0), 0); }
const lawWait = k => LAW_CD[k] ? LAW_CD[k] * HOUR - (Date.now() - ((S.council.lastLaw || {})[k] || 0)) : 0;
// comeback support was retired on Nov 17: take back everything it handed out since 11:27 AM Mountain (18:27 UTC) that day, once.
// Cash comes back from the treasury first and any shortfall becomes debt; troops, stability, approval and the protection shield are taken back too.
setTimeout(() => { if (!S.nukeRogue1) { const W = mkWorld(), now = Date.now(), hit = []; for (const [id, n] of Object.entries(W.A)) if (n && !n.nukeRogue && core.rogue(W, n)) { const x = (S.nukes || []).filter(k => k.by === id && !k.retaliation && now - k.t < 7 * 864e5).sort((a, b) => b.t - a.t)[0]; if (x) { n.nukeRogue = x.t; W.changed.add(id); hit.push(n.name); } } S.nukeRogue1 = { t: now, who: hit }; if (hit.length) { commit(W); logErr('Nuclear rogue lock applied to: ' + hit.join(', ')); } persist(); } }, 2500);
setTimeout(() => { if (!S.cbkRevert1) { const cut = Date.UTC(2026, 10, 17, 18, 27), done = [];
  for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n || !n.cbk || n.cbk.revoked || !(n.cbk.t >= cut)) continue; const c = n.cbk;
    const fromCash = Math.max(0, Math.min(n.cash || 0, c.cash || 0)), owed = Math.max(0, (c.cash || 0) - fromCash); n.cash = (n.cash || 0) - fromCash; if (owed) n.debt = (n.debt || 0) + owed;
    const tr = Math.min(n.troops || 0, c.troops || 0); n.troops = (n.troops || 0) - tr; n.stability = Math.max(0, (n.stability || 0) - 15); n.approval = Math.max(0, (n.approval || 0) - 10);
    if (n.shield && n.shield <= (c.until || 0) + 1000) delete n.shield; c.revoked = Date.now();
    const msg = `Comeback support has been retired, so the help sent ${new Date(c.t).toUTCString().slice(17, 22)} UTC was taken back: ${WP.moneyS(c.cash || 0)}${owed ? ` (${WP.moneyS(owed)} of it was already spent and was added to your debt)` : ''}, ${tr.toLocaleString('en-US')} troops, 15 stability, 10 approval and the protection shield.`;
    (n.log = n.log || []).unshift({ t: Date.now(), x: msg }); n.log = n.log.slice(0, 60); const id = k.slice(8); if (S.users[id]) addNote(id, 'war', '🛡 ' + msg); done.push(`${n.name} (${WP.moneyS(c.cash || 0)})`); }
  S.cbkRevert1 = { t: Date.now(), n: done.length, who: done }; if (done.length) logErr('Comeback support taken back from: ' + done.join(', ')); for (const [k] of Object.entries(S.docs)) if (k.startsWith('nations/') && S.docs[k] && S.docs[k].cbk && S.docs[k].cbk.revoked) sendNation(k.slice(8)); persist(); } }, 2000);
function councilDaily(W) {
  if (S.config.councilAuto === false) return; const now = Date.now(); if (now - (S.council.lastDaily || 0) < 24 * HOUR) return;
  if (S.council.props.some(p => p.status === 'open' && WP.RESOLUTIONS[p.type] && WP.RESOLUTIONS[p.type].kind === 'global')) return;
  const pool = DAILY_LAWS.filter(k => !((S.council.active[k] || 0) > now) && !(lawWait(k) > 0) && !(bonusWait(k) > 0)); if (!pool.length) return; const type = pool[Math.floor(rng() * pool.length)]; if (LAW_CD[type]) (S.council.lastLaw = S.council.lastLaw || {})[type] = now;
  S.council.lastDaily = now; S.council.props.unshift({ id: rid(), by: null, auto: true, why: 'The law of the day: every nation may vote.', type, target: null, t: now, end: now + COUNCIL_H * HOUR, votes: {}, status: 'open' }); S.council.props = S.council.props.slice(0, 60);
  systemMessage(`⚖ World Council — law of the day: “${WP.RESOLUTIONS[type].n}”. ${WP.RESOLUTIONS[type].d} Vote within ${COUNCIL_H} hours on the World Council page.`); councilCast();
}
// ---------- world events ----------
function startEvent(key, W) {
  const e = WP.EVENTS[key]; if (!e) return false;
  const now = Date.now(); S.event = { key, start: now, end: now + e.h * HOUR }; S.lastEventKey = key;
  W = W || mkWorld(); W.ev = S.event; W.m = core.mods(S.event, S.council, now); core.startEvent(W, key); commit(W);
  systemMessage(`WORLD EVENT — ${e.n}: ${e.d}`); broadcast('event', S.event); broadcast('announce', { text: `World event: ${e.n}` });
  for (const u of Object.keys(S.users)) addNote(u, 'event', `World event: ${e.n}. ${e.d}`);
  persist(); return true;
}
function endEvent(silent) { if (!S.event) return; const e = WP.EVENTS[S.event.key]; S.event = null; S.nextEvent = Date.now() + (10 + rng() * 8) * HOUR; broadcast('event', null); if (!silent && e) systemMessage(`The ${e.n} has ended.`); persist(); }

// ---------- World Council ----------
const RES_KEYS = Object.keys(WP.RESOLUTIONS);
const isTargeted = type => ['punish', 'protect'].includes(WP.RESOLUTIONS[type].kind);
const PACT_SCOPE = { ai: 'against AI attackers', all: 'against any attacker' };
const resLabel = (type, name, p) => p && p.plea ? `${name || 'A nation'}'s petition to have its sanctions lifted` : type === 'custom' && p ? `Custom resolution: “${p.text}”` : WP.RESOLUTIONS[type].n + (type === 'pact' && p ? ` (${PACT_SCOPE[p.scope] || ''})` : '') + (name ? (WP.RESOLUTIONS[type].kind === 'protect' ? ' for ' : ' against ') + name : '');
const nukedRecently = (u, now) => S.nukes.some(x => x.by === u && !x.retaliation && now - x.t < 72 * HOUR);
// why a resolution cannot be put to the vote against/for this nation right now (null = fine)
function resBlocked(W, type, v) {
  const n = W.A[v], now = Date.now(), M = k => core.measure(W, n, k);
  if (type === 'inspect' && !n.nuke) return `${n.name} has no nuclear program to inspect.`;
  if (type === 'ceasefire' && !core.wars(W, v).length) return `${n.name} is not at war with anyone.`;
  if ((type === 'aid' || type === 'guarantee') && core.rogue(W, n)) return `${n.name} is a rogue state. The Council will not support it until sanctions are lifted.`;
  if (type === 'lift') { if (!(M('embargo') || M('armsEmb') || M('frozen') || M('condemned') || core.rogue(W, n) || core.sanctioned(n))) return `${n.name} is not under any sanctions.`; if (core.nukeRogue(W, n)) return `${n.name} is a rogue state because it launched a nuclear strike. That status cannot be voted away; it ends on its own.`; if (nukedRecently(v, now)) return `${n.name} launched a nuclear strike less than 72 hours ago. Its sanctions cannot be lifted yet.`; }
  return null;
}
// paying off the Council: lifts sanctions, rogue status and Council measures at once, announced to the whole world. The money is simply gone.
// ---------- black market ----------
// Anyone can list food, oil, steel or goods anonymously at their own price; only nations shut out of the world market
// (rogue states, World Council trade embargoes, naval blockades) can buy. Listing and buying both carry a risk of being caught:
// the goods are seized, the nation is fined and named in World Chat. Sellers stay anonymous unless they are the one caught.
const BM = { maxListings: 5, hours: 48, maxQ: 1e6, maxPrice: 1e5, sellRisk: .04, sellRiskMax: .09, buyRisk: .06, buyRiskMax: .125, riskValue: 5e8, fine: .5, fineMin: 1e6, fineMax: 5e8 };
const bmErr = (m, st = 400) => Object.assign(new Error(m), { status: st });
const bmRisk = (base, max, value) => base + (max - base) * Math.min(1, value / BM.riskValue);
const bmFine = value => Math.round(Math.max(BM.fineMin, Math.min(BM.fineMax, value * BM.fine)));
function bmShut(W, n) { if (!n) return ''; if (core.rogue(W, n)) return 'rogue'; if ((n.embargo || 0) > W.now) return 'embargo'; if ((n.blockade || 0) > W.now) return 'blockade'; return ''; }
function bmCharge(n, amt) { const pay = Math.min(amt, Math.max(0, n.cash || 0)); core.finSync(null, n); n.cash = (n.cash || 0) - pay; core.finSync(null, n, 'council'); if (amt > pay) n.debt = (n.debt || 0) + (amt - pay); return amt > pay ? amt - pay : 0; } // a fine larger than the treasury becomes debt
function bmView(uid) {
  const W = mkWorld(), n = W.A[uid], now = Date.now(), why = bmShut(W, n);
  return { listings: S.bm.list.filter(x => x.exp > now && x.q > 0).sort((a, b) => a.price / WP.RES[a.r].p - b.price / WP.RES[b.r].p).map(x => ({ id: x.id, r: x.r, q: x.q, price: x.price, t: x.t, exp: x.exp, mine: x.seller === uid })),
    canBuy: !!why, why, prices: Object.fromEntries(Object.keys(WP.RES).map(k => [k, Math.round(WP.RES[k].p * ((W.m.price || {})[k] || 1))])), mine: S.bm.list.filter(x => x.seller === uid && x.exp > now && x.q > 0).length, rules: BM };
}
function bmCast() { broadcast('bm', { n: S.bm.list.length, t: Date.now() }); }
function bmPost(uid, b) {
  const W = mkWorld(), n = W.A[uid], now = Date.now(); if (!n) throw bmErr('Found a nation first.');
  const r = String(b.r || ''); if (!WP.RES[r]) throw bmErr('Choose food, oil, steel, goods or munitions.');
  const q = Math.floor(+b.q), price = Math.round(+b.price);
  if (!(q >= 1 && q <= BM.maxQ)) throw bmErr(`List between 1 and ${BM.maxQ.toLocaleString('en-US')} units.`);
  if (!(price >= 1 && price <= BM.maxPrice)) throw bmErr(`Set a price between $1 and $${BM.maxPrice.toLocaleString('en-US')} per unit.`);
  if ((n.res[r] || 0) < q) throw bmErr(`You only have ${Math.floor(n.res[r] || 0).toLocaleString('en-US')} ${r}.`);
  if (S.bm.list.filter(x => x.seller === uid && x.exp > now && x.q > 0).length >= BM.maxListings) throw bmErr(`You can have at most ${BM.maxListings} listings at a time.`);
  const value = q * price, risk = bmRisk(BM.sellRisk, BM.sellRiskMax, value);
  n.res[r] -= q; W.changed.add(uid); // the goods leave your stockpile either way: listed, or seized
  if (Math.random() < risk) {
    const fine = bmFine(value), owed = bmCharge(n, fine); n.aggr = Math.min(100, (n.aggr || 0) + 5);
    core.log(n, `🕶 Caught on the black market: ${q.toLocaleString('en-US')} ${r} seized and a ${WP.money(fine)} fine${owed ? ` (${WP.money(owed)} added to your debt)` : ''}.`, W);
    commit(W); persist(); systemMessage(`🚨 Customs agents caught ${n.name} trying to sell ${q.toLocaleString('en-US')} ${r} on the black market. The goods were seized and ${n.name} was fined ${WP.moneyS(fine)}.`);
    addNote(uid, 'economy', `🚨 You were caught listing ${q.toLocaleString('en-US')} ${r} on the black market. The goods were seized and you were fined ${WP.money(fine)}.`);
    return { ok: false, caught: true, msg: `Caught! Customs seized your ${q.toLocaleString('en-US')} ${r} and fined you ${WP.money(fine)}${owed ? ` (${WP.money(owed)} went on your debt)` : ''}. The world has been told.` };
  }
  const x = { id: rid(), seller: uid, r, q, price, t: now, exp: now + BM.hours * HOUR }; S.bm.list.unshift(x); S.bm.list = S.bm.list.slice(0, 400);
  commit(W); persist(); bmCast();
  return { ok: true, msg: `Listed ${q.toLocaleString('en-US')} ${r} at ${WP.money(price)} each, anonymously. It stays up for ${BM.hours} hours; unsold goods come back to you.` };
}
function bmCancel(uid, b) {
  const x = S.bm.list.find(y => y.id === String(b.id || '') && y.seller === uid); if (!x || !(x.q > 0)) throw bmErr('That listing is gone.');
  const W = mkWorld(), n = W.A[uid]; if (n) { n.res[x.r] = (n.res[x.r] || 0) + x.q; W.changed.add(uid); }
  S.bm.list = S.bm.list.filter(y => y !== x); commit(W); persist(); bmCast(); return { ok: true, msg: `Listing withdrawn: ${x.q.toLocaleString('en-US')} ${x.r} back in your stockpile.` };
}
function bmBuy(uid, b) {
  const W = mkWorld(), n = W.A[uid], now = Date.now(); if (!n) throw bmErr('Found a nation first.');
  if (!bmShut(W, n)) throw bmErr('Only nations shut out of the world market (rogue states, trade embargoes or naval blockades) deal on the black market. Use the world market on the Economy page.');
  const x = S.bm.list.find(y => y.id === String(b.id || '')); if (!x || !(x.q > 0) || x.exp <= now) throw bmErr('That listing is gone.');
  if (x.seller === uid) throw bmErr('That is your own listing.');
  if (S.fresh && sharesNetwork(uid, x.seller)) throw bmErr('You can\'t buy this listing during the season.'); // no feeding a second account through the black market
  const q = Math.min(x.q, Math.floor(+b.q || x.q)); if (!(q >= 1)) throw bmErr('Enter how many units to buy.');
  const value = q * x.price; if ((n.cash || 0) < value) throw bmErr(`That costs ${WP.money(value)}; your treasury doesn't cover it.`);
  const seller = W.A[x.seller], risk = bmRisk(BM.buyRisk, BM.buyRiskMax, value);
  x.q -= q; if (x.q <= 0) S.bm.list = S.bm.list.filter(y => y !== x);
  if (Math.random() < risk) {
    const fine = bmFine(value), owed = bmCharge(n, fine); W.changed.add(uid);
    core.log(n, `🕶 Caught buying on the black market: the ${q.toLocaleString('en-US')} ${x.r} shipment was seized and you were fined ${WP.money(fine)}.`, W);
    commit(W); persist(); bmCast(); systemMessage(`🚨 A black-market shipment of ${q.toLocaleString('en-US')} ${x.r} bound for ${n.name} was intercepted. ${n.name} was fined ${WP.moneyS(fine)}.`);
    if (seller) addNote(x.seller, 'economy', `🕶 A buyer of your black-market ${x.r} was caught: ${q.toLocaleString('en-US')} ${x.r} was seized and you were not paid. You were not identified.`);
    return { ok: false, caught: true, msg: `Intercepted! The shipment was seized and you were fined ${WP.money(fine)}${owed ? ` (${WP.money(owed)} went on your debt)` : ''}. The world has been told.` };
  }
  core.finSync(W, n); n.cash -= value; core.finSync(W, n, 'market'); n.res[x.r] = (n.res[x.r] || 0) + q; W.changed.add(uid);
  if (seller) { core.finSync(W, seller); seller.cash = (seller.cash || 0) + value; core.finSync(W, seller, 'market'); W.changed.add(x.seller); core.log(seller, `🕶 Black market: sold ${q.toLocaleString('en-US')} ${x.r} for ${WP.money(value)} to an unnamed buyer.`, W); }
  commit(W); persist(); bmCast(); if (seller) addNote(x.seller, 'economy', `🕶 Your black-market listing sold ${q.toLocaleString('en-US')} ${x.r} for ${WP.money(value)}.`);
  return { ok: true, msg: `Bought ${q.toLocaleString('en-US')} ${x.r} for ${WP.money(value)}. It slipped past customs.` };
}
setInterval(() => { // expired listings: unsold goods go back to the seller
  const now = Date.now(), old = S.bm.list.filter(x => x.exp <= now); if (!old.length) return; const W = mkWorld();
  for (const x of old) { const n = W.A[x.seller]; if (n && x.q > 0) { n.res[x.r] = (n.res[x.r] || 0) + x.q; W.changed.add(x.seller); addNote(x.seller, 'economy', `🕶 Your black-market listing of ${x.q.toLocaleString('en-US')} ${x.r} expired unsold and was returned to you.`); } }
  S.bm.list = S.bm.list.filter(x => x.exp > now); commit(W); persist(); bmCast(); }, 60e3).unref();
function councilBribe(uid) {
  const W = mkWorld(), n = W.A[uid], now = Date.now(); if (!n) throw Object.assign(new Error('Found a nation first.'), { status: 400 });
  if (!core.bribeNeeded(W, n)) throw Object.assign(new Error('Your nation is not under sanctions, rogue status or Council measures.'), { status: 400 });
  if (core.nukeRogue(W, n)) throw Object.assign(new Error(`Rogue status from a nuclear strike cannot be bought off. It lasts at least ${core.WARHEAD.rogueH} hours after the strike, then ends on its own once your aggression falls below 50.`), { status: 400 });
  if (nukedRecently(uid, now)) throw Object.assign(new Error('No amount of money will buy the Council within 72 hours of a nuclear strike.'), { status: 400 });
  const price = core.bribePrice(W, n); if ((n.cash || 0) < price) throw Object.assign(new Error(`The Council's price is ${WP.money(price)}. Your treasury doesn't cover it.`), { status: 400 });
  const wasRogue = core.rogue(W, n);
  core.finSync(null, n); n.cash -= price; n.bribes = [...core.bribeRecent(n, now), now];
  const back = n.frozen ? n.frozen.amt || 0 : 0; n.cash += back; core.finSync(null, n, 'council'); n.frozen = null; n.embargo = 0; n.armsEmb = 0; n.condemned = 0;
  if (wasRogue) { n.rogue = 0; delete n.rogueT; } n.aggr = Math.min(n.aggr || 0, 30); W.changed.add(uid);
  for (const pr of (S.council && S.council.props) || []) if (pr.status === 'open' && pr.type === 'lift' && pr.target === uid) { pr.status = 'failed'; pr.result = 'withdrawn: they paid the Council instead'; pr.end = now; } // its own petition is no longer needed
  core.news(W, uid, `💰 ${n.name} bribed the World Council to lift its ${wasRogue ? 'rogue-state status' : 'sanctions'} (${WP.moneyS(price)}).`);
  commit(W); persist();
  systemMessage(`💰 ${n.name} paid the World Council ${WP.moneyS(price)} to make its ${wasRogue ? 'rogue-state status' : 'sanctions'} disappear.`);
  return { msg: `Paid ${WP.money(price)}. ${wasRogue ? 'Your rogue status' : 'Your sanctions'} and all Council measures are lifted${back ? `, and ${WP.money(back)} in frozen assets is back in your treasury` : ''}. Your aggression is now ${Math.round(n.aggr)}.` };
}
// penalties players can vote on, and the proof a target must have given first (attacking a real player, nuclear weapons, or spies caught in the last 48 hours, or high aggression)
const PUNISH = ['sanction', 'embargo', 'armsEmb', 'freeze', 'condemn'];
const PUNISH_DAILY = [...PUNISH, 'inspect']; // penalty votes a target can face at most once a day (inspections only need a nuclear program, so they skip the aggression check)
function punishEvidence(W, v) {
  const n = W.A[v], now = Date.now(); if (!n || n.ai) return null; // AI nations are never penalised by the Council
  if ((n.aggr || 0) >= 35) return 'aggression';
  if ((n.out || []).some(e => e.type === 'battle' && e.to && e.to !== v && S.users[e.to] && !BOTS.isBot(e.to) && W.A[e.to] && now - e.t < 48 * HOUR && !((W.A[e.to].out || []).some(x => x.type === 'battle' && x.to === v && x.t < e.t && e.t - x.t < 24 * HOUR)))) return 'attacked a player'; // striking back at someone who hit you first doesn't count
  if ((n.dirtyAt && now - n.dirtyAt < 48 * HOUR) || (typeof n.nuke === 'number' && now - n.nuke < 48 * HOUR) || (S.nukes || []).some(x => x.by === v && !x.retaliation && now - (x.t || 0) < 48 * HOUR) || (S.strikeLog || []).some(x => x.by === v && S.users[x.to] && now - (x.t || 0) < 48 * HOUR)) return 'weapons';
  for (const [u, m] of Object.entries(W.A)) if (u !== v && m.cb && (m.cb[v] || 0) > now) return 'spies';
  if (core.rogue(W, n)) return 'rogue';
  return null;
}
function councilPropose(uid, b) {
  const W = mkWorld(), n = W.A[uid]; if (!n) throw Object.assign(new Error('Found a nation first.'), { status: 400 });
  const type = typeof b.type === 'string' ? b.type : ''; if (!RES_KEYS.includes(type)) throw Object.assign(new Error('Unknown resolution.'), { status: 400 });
  const plea = type === 'lift' && b.target === uid; // a nation under sanctions petitioning for its own sanctions to be lifted
  if (!plea && core.rankOf(n.xp) < 2) throw Object.assign(new Error('You must be at least a Mayor to propose resolutions.'), { status: 400 });
  if (plea && Date.now() - ((S.council.plea || {})[uid] || 0) < 12 * HOUR) { const h = Math.ceil((12 * HOUR - (Date.now() - S.council.plea[uid])) / HOUR); throw Object.assign(new Error(`You can petition the Council once every 12 hours. Try again in ${h} hour${h === 1 ? '' : 's'}.`), { status: 400 }); }
  const R = WP.RESOLUTIONS[type]; let target = null;
  if (isTargeted(type)) {
    target = typeof b.target === 'string' ? b.target : ''; if (!Object.prototype.hasOwnProperty.call(W.A, target) || (target === uid && !plea)) throw Object.assign(new Error('Choose another nation as the target.'), { status: 400 });
    const why = resBlocked(W, type, target); if (why) throw Object.assign(new Error(why), { status: 400 });
    // the Council only punishes nations that did something: a group of players can't vote penalties onto a peaceful nation
    if (PENALTY_TYPES.includes(type) && (W.A[target].ai || BOTS.isBot(target))) throw Object.assign(new Error('The World Council does not vote penalties on AI nations.'), { status: 400 });
    if (PUNISH.includes(type)) { const ev = punishEvidence(W, target); if (!ev) throw Object.assign(new Error(`${W.A[target].name} hasn't attacked another player, used nuclear weapons or been caught spying recently. The Council only punishes aggression.`), { status: 400 }); }
    // a nation can face a player-proposed penalty vote at most once a day, so a group can't keep piling on the same target
    if (PUNISH_DAILY.includes(type)) { const last = S.council.props.filter(p => !p.auto && PUNISH_DAILY.includes(p.type) && p.target === target).sort((a, b) => b.t - a.t)[0]; const gap = last && last.status === 'failed' ? 48 : 24; if (last && Date.now() - last.t < gap * HOUR) { const h = Math.ceil((gap * HOUR - (Date.now() - last.t)) / HOUR); throw Object.assign(new Error(`${W.A[target].name} ${gap === 48 ? 'just survived a penalty vote, so it is protected from new ones for 2 days' : 'already faced a penalty vote today'}. Another can be proposed in ${h} hour${h === 1 ? '' : 's'}.`), { status: 400 }); } }
  }
  if (LAW_CD[type]) { const wait = lawWait(type); if (wait > 0) { const tH = Math.ceil(wait / HOUR), d = Math.floor(tH / 24), h = tH % 24, when = [d ? `${d} day${d > 1 ? 's' : ''}` : '', h ? `${h} hour${h > 1 ? 's' : ''}` : ''].filter(Boolean).join(' '), every = LAW_CD[type] % 24 === 0 ? (LAW_CD[type] === 168 ? 'once a week' : `once every ${LAW_CD[type] / 24} days`) : `once every ${LAW_CD[type]} hours`; throw Object.assign(new Error(`The World Council votes on ${LAW_WHAT[type]} only ${every}. The next one can be proposed in ${when}.`), { status: 400 }); } }
  const open = S.council.props.filter(p => p.status === 'open');
  if (open.some(p => p.by === uid)) throw Object.assign(new Error('You already have a resolution under vote.'), { status: 400 });
  if (open.filter(p => !p.auto).length >= 4) throw Object.assign(new Error('The Council agenda is full. Try again after a vote closes.'), { status: 400 });
  if (type !== 'custom' && open.some(p => p.type === type && p.target === target && (type !== 'pact' || p.scope === b.scope))) throw Object.assign(new Error('That resolution is already being voted on.'), { status: 400 });
  if (type === 'debt' && core.debtRatio(n) >= WP.DEBT_PROPOSE_MAX) throw Object.assign(new Error(`Only nations with debt under ${Math.round(WP.DEBT_PROPOSE_MAX * 100)}% of GDP can propose debt relief. Yours is ${Math.round(core.debtRatio(n) * 100)}%.`), { status: 400 }); // no voting yourself out of your own debt
  if (type === 'debt' && Date.now() - ((S.council.passed || {}).debt || 0) < 72 * HOUR) throw Object.assign(new Error(`Debt relief can only pass once every 72 hours. It can be proposed again in ${Math.ceil((72 * HOUR - (Date.now() - S.council.passed.debt)) / HOUR)} hours.`), { status: 400 });
  { const bw = bonusWait(type); if (bw > 0) { const tH = Math.ceil(bw / HOUR), d = Math.floor(tH / 24), h = tH % 24; throw Object.assign(new Error(`“${R.n}” can pass at most once every ${Math.max(72, (R.h || 24) + 48) / 24} days. It can be proposed again in ${[d ? `${d} day${d > 1 ? 's' : ''}` : '', h ? `${h} hour${h > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ')}.`), { status: 400 }); } }
  if (WP.RESOLUTIONS[type].kind === 'global' && (S.council.active[type] || 0) > Date.now()) { const h = Math.ceil((S.council.active[type] - Date.now()) / HOUR); throw Object.assign(new Error(`“${R.n}” is already in force for another ${h} hour${h === 1 ? '' : 's'}.`), { status: 400 }); }
  let scope = null, text = null, hours = null;
  if (type === 'pact') { scope = b.scope === 'all' ? 'all' : b.scope === 'ai' ? 'ai' : null; if (!scope) throw Object.assign(new Error('Choose who the pact defends against.'), { status: 400 }); }
  if (type === 'custom') {
    text = typeof b.text === 'string' ? b.text.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, ' ').replace(/\s+/g, ' ').trim() : '';
    if (text.length < 10) throw Object.assign(new Error('Write the resolution (at least 10 characters).'), { status: 400 });
    if (text.length > 500) throw Object.assign(new Error('Keep it under 500 characters.'), { status: 400 });
    if (MOD.isProfane(text)) throw Object.assign(new Error('Please reword your resolution.'), { status: 400 });
    hours = [24, 48, 72].includes(+b.hours) ? +b.hours : 48;
  }
  let fee = 0;
  if (!plea) { const cost = b.anon ? 1e7 : 1e6; fee = PENALTY_TYPES.includes(type) ? Math.max(0, Math.round((n.cash - cost) * PENALTY_FEE)) : 0; if (n.cash < cost) throw Object.assign(new Error(b.anon ? 'An anonymous resolution costs $10,000,000.' : 'Submitting a resolution costs $1,000,000.'), { status: 400 }); core.finSync(null, n); n.cash -= cost + fee; core.finSync(null, n, 'council'); W.changed.add(uid); commit(W); } // $1M, or $10M to stay anonymous
  else (S.council.plea = S.council.plea || {})[uid] = Date.now();
  const p = { id: rid(), by: uid, type, target, t: Date.now(), end: Date.now() + COUNCIL_H * HOUR, votes: { [uid]: 'y' }, status: 'open' }; if (fee) p.fee = fee;
  if (LAW_CD[type]) (S.council.lastLaw = S.council.lastLaw || {})[type] = p.t; // starts that law's cooldown
  if (b.anon && !plea) p.anon = true; // proposer stays secret: never sent to players (kept only in the saved game data)
  if (scope) p.scope = scope; if (text) { p.text = text; p.hours = hours; } if (plea) p.plea = true;
  if (type === 'debt') p.debts = Object.fromEntries(Object.entries(W.A).filter(([, x]) => (x.debt || 0) > 0).map(([u, x]) => [u, Math.round(x.debt)]));
  S.council.props.unshift(p); S.council.props = S.council.props.slice(0, 60); persist(); councilCast();
  const txt = plea ? `${n.name} petitions the World Council to lift its sanctions and welcome it back. Vote now.` : `${p.anon ? 'An anonymous nation' : n.name} proposes to the World Council: ${resLabel(type, target && W.A[target].name, p)}.`;
  systemMessage(txt); for (const u of Object.keys(S.users)) if (u !== uid) addNote(u, 'council', txt + ` Voting closes in ${COUNCIL_H} hours.`);
  return p;
}
function councilVote(uid, b) {
  if (!S.docs['nations/' + uid]) throw Object.assign(new Error('Found a nation first.'), { status: 400 });
  const p = S.council.props.find(x => x.id === b.id && x.status === 'open'); if (!p || Date.now() >= p.end) throw Object.assign(new Error('That vote has closed.'), { status: 400 });
  if (!['y', 'n'].includes(b.vote)) throw Object.assign(new Error('Vote yes or no.'), { status: 400 });
  if (!p.votes[uid]) { const twins = Object.keys(p.votes).filter(o => o !== uid && S.users[o] && sharesNetwork(uid, o)); if (twins.length) { flag(uid, `Voted on the same World Council resolution as ${twins.map(o => S.users[o].name).join(', ')}, from the same network (possible second account)`); (p.net = p.net || []).push(uid); } }
  p.votes[uid] = b.vote; { const W = mkWorld(); if (decideEarly(W, p)) { councilResolve(W); commit(W); } } persist(); councilCast(); return p;
}
// who could still vote: players active in the last 3 days who have a nation (AI nations don't vote)
function canStillVote(W, p) { const now = Date.now(); let n = 0; for (const u of Object.keys(W.A)) { if (p.votes[u] || BOTS.isBot(u)) continue; if (S.users[u] && now - ((S.meta[u] || {}).lastSeen || 0) < 72 * HOUR) n++; } return n; }
// a vote closes early once the outcome is certain: it passes when yes leads by more than the votes still out (and has at least 3), and fails when yes can no longer win
function decideEarly(W, p) {
  if (p.status !== 'open' || Date.now() >= p.end) return false;
  const pv = netVotes(p), ys = pv.filter(v => v === 'y').length, ns = pv.filter(v => v === 'n').length, left = canStillVote(W, p);
  const need = minYes(p.type), sure = p.type === 'sanction' ? ys >= need && ys * 3 >= (ys + ns + left) * 2 : ys >= need && ys > ns + left, lost = p.type === 'sanction' ? (ys + left) * 3 < (ys + left + ns) * 2 || ys + left < need : ys + left <= ns || ys + left < need;
  if (sure || lost) { p.end = Date.now(); p.early = true; return true; }
  return false;
}
// players on the same network count as one voter: only the first of them to vote counts
function netVotes(p) { const kept = []; for (const [u, v] of Object.entries(playerVotes(p.votes))) { if (kept.some(([k]) => sharesNetwork(u, k))) continue; kept.push([u, v]); } return kept.map(x => x[1]); }
function councilResolve(W) {
  const now = Date.now(); let changed = false;
  for (const p of S.council.props) { if (decideEarly(W, p)) changed = true; }
  for (const p of S.council.props) {
    if (p.status !== 'open' || now < p.end) continue;
    const pv = netVotes(p), ys = pv.filter(v => v === 'y').length, ns = pv.filter(v => v === 'n').length;
    const R = WP.RESOLUTIONS[p.type], tn = p.target && W.A[p.target];
    if (p.target && !tn) { p.status = 'failed'; changed = true; continue; }
    p.status = passes(p.type, ys, ns) ? 'passed' : 'failed'; p.result = `${ys}–${ns}${p.early ? ', decided early' : ''}`; changed = true;
    const label = resLabel(p.type, tn && tn.name, p);
    if (p.status === 'passed' && p.target && resBlocked(W, p.type, p.target)) { p.status = 'failed'; p.result += ', no longer applies'; }
    if (p.status === 'passed') {
      const until = now + (p.hours || R.h) * HOUR, extra = enactResolution(W, p, tn, until); (S.council.passed = S.council.passed || {})[p.type] = now;
      if (p.fee && p.by && W.A[p.by]) { core.finSync(W, W.A[p.by]); W.A[p.by].cash += p.fee; core.finSync(W, W.A[p.by], 'council'); W.changed.add(p.by); if (S.users[p.by]) addNote(p.by, 'council', `Your ${WP.moneyS(p.fee)} penalty deposit was refunded because the vote passed.`); }
      systemMessage(`World Council resolution PASSED (${p.result}): ${label}.${extra ? ' ' + extra : ''}`);
      if (p.target && S.users[p.target]) addNote(p.target, 'council', R.kind === 'protect' ? `The World Council passed a resolution in your favor: ${R.n}.${extra ? ' ' + extra : ''}` : `The World Council passed a resolution against you: ${R.n}.${extra ? ' ' + extra : ''}`);
    } else systemMessage(`World Council resolution failed (${p.result}): ${label}.`);
    if (S.users[p.by]) addNote(p.by, 'council', `Your resolution "${label}" ${p.status} (${p.result}).`);
  }
  for (const [k, until] of Object.entries(S.council.active)) if (until < now) { delete S.council.active[k]; changed = true; }
  for (const k of ['pacts', 'decl']) if ((S.council[k] || []).some(x => x.until < now)) { S.council[k] = S.council[k].filter(x => x.until >= now); changed = true; }
  if (changed) { persist(); councilCast(); }
}
// what a passed resolution actually does. Returns a short note for the announcement.
function enactResolution(W, p, tn, until) {
  const now = Date.now(), v = p.target, ch = x => W.changed.add(x);
  switch (p.type) {
    case 'sanction': tn.aggr = Math.max(tn.aggr || 0, 80); core.rogueCheck(W, v); ch(v); return '';
    case 'embargo': tn.embargo = Math.max(tn.embargo || 0, until); ch(v); return '';
    case 'armsEmb': tn.armsEmb = Math.max(tn.armsEmb || 0, until); ch(v); return '';
    case 'freeze': { const amt = Math.max(0, Math.floor((tn.cash || 0) * .25)); core.finSync(null, tn); tn.cash -= amt; core.finSync(null, tn, 'council'); tn.frozen = { amt: ((tn.frozen && tn.frozen.amt) || 0) + amt, until: Math.max((tn.frozen && tn.frozen.until) || 0, until) }; ch(v); return `${WP.moneyS(amt)} of ${tn.name}'s treasury is frozen for ${R_H(p)} hours.`; }
    case 'condemn': tn.approval = Math.max(0, tn.approval - 10); tn.stability = Math.max(0, tn.stability - 8); tn.aggr = Math.min(100, (tn.aggr || 0) + 20); tn.condemned = Math.max(tn.condemned || 0, until); core.rogueCheck(W, v); ch(v); return '';
    case 'inspect': { const had = tn.warhead && !core.warheadReady(W, tn); if (had) tn.warhead = null; tn.inspected = Math.max(tn.inspected || 0, until); ch(v); const hrs = Math.round((until - Date.now()) / HOUR); // say plainly what the nation has left, so nobody thinks it can still launch
      return had ? `Inspectors dismantled the warhead ${tn.name} was assembling, before it could be armed. ${tn.name} keeps its nuclear program (which only defends its capital) but now has NO warhead and cannot launch a nuclear strike. It cannot start a new warhead for ${hrs} hours.`
        : tn.warhead ? `${tn.name}'s warhead was already armed, so inspectors could not remove it: it can still be launched. ${tn.name} cannot start another warhead for ${hrs} hours.`
        : `${tn.name} has no warhead, so it cannot launch a nuclear strike. Inspectors will stop it from starting one for ${hrs} hours.`; }
    case 'ceasefire': { tn.ceasefire = Math.max(tn.ceasefire || 0, until); ch(v); const foes = core.wars(W, v); for (const f of foes) if (S.users[f]) addNote(f, 'council', `A World Council ceasefire with ${tn.name} is in force for ${R_H(p)} hours. No battles or strikes until it ends.`); return `No fighting between ${tn.name} and ${foes.map(f => W.A[f].name).join(', ')} for ${R_H(p)} hours.`; }
    case 'guarantee': tn.guarantee = Math.max(tn.guarantee || 0, until); ch(v); return '';
    case 'aid': {
      let cash = 0, food = 0, donors = 0;
      for (const [u, vote] of Object.entries(p.votes)) {
        const d = W.A[u]; if (vote !== 'y' || u === v || !d || core.rogue(W, d)) continue;
        if (S.users[u] && S.users[v] && sharesNetwork(u, v)) { flag(u, `Voted for World Council aid to ${tn.name}, which uses the same network (possible second account); no aid was sent from this account`); continue; }
        const c = Math.max(0, Math.min(2e6, Math.floor((d.cash || 0) * .01))), f = Math.max(0, Math.min(300, Math.floor(((d.res || {}).food || 0) * .05)));
        if (!c && !f) continue; core.finSync(null, d); d.cash -= c; core.finSync(null, d, 'council'); d.res.food -= f; cash += c; food += f; donors++; ch(u);
        if (S.users[u]) addNote(u, 'council', `Your nation sent ${WP.moneyS(c)} and ${f} food in humanitarian aid to ${tn.name}.`);
      }
      core.finSync(null, tn); tn.cash += cash; core.finSync(null, tn, 'council'); tn.res.food = (tn.res.food || 0) + food; tn.health = Math.min(100, (tn.health || 50) + 10); tn.stability = Math.min(100, tn.stability + 6); ch(v);
      return `${donors} nation${donors === 1 ? '' : 's'} sent ${WP.moneyS(cash)} and ${WP.num(food)} food.`;
    }
    case 'lift': {
      const back = tn.frozen ? tn.frozen.amt || 0 : 0; tn.cash += back; tn.frozen = null; tn.embargo = 0; tn.armsEmb = 0; tn.condemned = 0;
      if (core.rogue(W, tn)) tn.rogue = 0; tn.aggr = Math.min(tn.aggr || 0, 30); ch(v);
      return back ? `${WP.moneyS(back)} in frozen assets was returned.` : '';
    }
    case 'debt': {
      let total = 0; for (const [u, n] of Object.entries(W.A)) if ((n.debt || 0) > 0) { const f = Math.min(n.debt, (p.debts ? p.debts[u] || 0 : n.debt)) * .2; if (!(f > 0)) continue; n.debt -= f; total += f; ch(u); if (S.users[u]) addNote(u, 'council', `Debt relief: ${WP.moneyS(f)} of your national debt was forgiven.`); }
      S.council.active.debt = until; return `${WP.moneyS(total)} of debt was forgiven worldwide.`;
    }
    case 'health': { for (const [u, n] of Object.entries(W.A)) { const c = Math.max(0, Math.floor((n.cash || 0) * .005)); core.finSync(null, n); n.cash -= c; core.finSync(null, n, 'council'); ch(u); } S.council.active.health = until; return 'Every nation contributed 0.5% of its treasury.'; }
    case 'pact': {
      const members = Object.keys(p.votes).filter(u => p.votes[u] === 'y' && W.A[u]);
      (S.council.pacts = S.council.pacts || []).push({ id: p.id, scope: p.scope, members, until, t: now });
      for (const u of members) if (S.users[u]) addNote(u, 'council', `You are a member of the Collective Defense Pact (${PACT_SCOPE[p.scope]}) for 72 hours. If anyone attacks a member, you will automatically be at war with them.`);
      return `Members: ${members.map(u => W.A[u].name).join(', ')}.`;
    }
    case 'custom': (S.council.decl = S.council.decl || []).push({ id: p.id, text: p.text, by: p.anon ? null : p.by, anon: !!p.anon, yes: Object.keys(p.votes).filter(u => p.votes[u] === 'y' && !(p.anon && u === p.by)), until, t: now }); return 'It is now in force.';
    default: S.council.active[p.type] = until; return '';
  }
}
const R_H = p => WP.RESOLUTIONS[p.type].h;
// collective defense: when anyone attacks a pact member, every other member goes to war with the attacker
function pactCheck(W) {
  const hits = W.hits || []; W.hits = []; const pacts = (S.council.pacts || []).filter(x => x.until > Date.now()); if (!hits.length || !pacts.length) return;
  const said = new Set();
  for (const h of hits) for (const pc of pacts) {
    const a = W.A[h.u], v = W.A[h.v]; if (!a || !v || !pc.members.includes(h.v)) continue;
    if (pc.scope === 'ai' && !BOTS.isBot(h.u)) continue; // this pact only covers attacks by AI nations
    if (core.defending(W, h.u, h.v)) continue; // fighting back against a member is not aggression: the pact only answers real aggressors
    if (pc.members.includes(h.u)) { pc.members = pc.members.filter(m => m !== h.u); systemMessage(`🛡 ${a.name} attacked a fellow member of the Collective Defense Pact and has been expelled from it.`); }
    const joined = pc.members.filter(m => m !== h.v && m !== h.u && W.A[m] && core.pactWar(W, m, h.u, h.v));
    const key = pc.id + h.u; if (joined.length && !said.has(key)) { said.add(key); systemMessage(`🛡 Collective Defense Pact invoked: ${a.name} attacked ${v.name}. ${joined.map(m => W.A[m].name).join(', ')} ${joined.length === 1 ? 'is' : 'are'} now at war with ${a.name}.`); }
  }
}
// ---------- the World Council takes notice on its own ----------
// Bad behaviour puts a resolution to the vote automatically. Players vote (AI nations don't); nothing passes without a majority.
const AUTO_RULES = [
  // [type, test(nation, recent attacks, W, id) -> reason or null]
  ['sanction', (n, atk, W, u) => !core.rogue(W, n) && ((n.aggr || 0) >= 60 || atk.victims >= 3) ? (atk.victims >= 3 ? `attacked ${atk.victims} different nations in 12 hours` : `pushed its aggression to ${Math.round(n.aggr)}`) : null],
  ['condemn', (n, atk, W, u) => !core.rogue(W, n) && ((n.aggr || 0) >= 35 || atk.n >= 3) ? `${atk.n >= 3 ? `launched ${atk.n} attacks in 6 hours` : `pushed its aggression to ${Math.round(n.aggr)}`}` : null],
  ['aid', (n, atk, W, u) => n.nuked && Date.now() - n.nuked.t < 6 * HOUR && !core.rogue(W, n) ? 'was struck by a nuclear weapon' : null],
  ['condemn', (n, atk, W, u) => n.nuke && Date.now() - n.nuke < 3 * HOUR ? 'tested a nuclear weapon' : null],
  ['condemn', (n, atk, W, u) => n.dirtyAt && Date.now() - n.dirtyAt < 3 * HOUR ? 'detonated a dirty bomb on another nation' : null]
];
function councilWatch(W) {
  if (S.config.councilAuto === false) return; const now = Date.now(); S.council.watch = S.council.watch || {};
  for (const [k, t] of Object.entries(S.council.watch)) if (now - t > 48 * HOUR) delete S.council.watch[k];
  const open = () => S.council.props.filter(p => p.status === 'open');
  if (open().filter(p => p.auto).length >= 3) return;
  for (const [u, n] of Object.entries(W.A)) {
    if (open().some(p => p.target === u)) continue; if (n.ai || BOTS.isBot(u)) continue; // AI nations are never put to a penalty vote
    const battles = (n.out || []).filter(e => e.type === 'battle' && e.to && e.to !== u && W.A[e.to] && !BOTS.isBot(e.to) /* only attacks on real players count: fighting AI nations is part of the game */ && !((W.A[e.to].out || []).some(x => x.type === 'battle' && x.to === u && x.t < e.t && e.t - x.t < 24 * HOUR)) && !core.defending(W, u, e.to));
    const atk = { n: battles.filter(e => now - e.t < 6 * HOUR).length, victims: new Set(battles.filter(e => now - e.t < 12 * HOUR).map(e => e.to)).size };
    for (const [type, test] of AUTO_RULES) {
      const why = test(n, atk, W, u); if (!why || resBlocked(W, type, u)) continue; const key = type + ':' + u;
      if (S.council.watch[key] && now - S.council.watch[key] < 24 * HOUR) continue;
      S.council.watch[key] = now; const R = WP.RESOLUTIONS[type];
      S.council.props.unshift({ id: rid(), by: null, auto: true, why, type, target: u, t: now, end: now + COUNCIL_H * HOUR, votes: {}, status: 'open' }); S.council.props = S.council.props.slice(0, 60);
      const txt = `The World Council has taken notice: ${n.name} ${why}. A vote on "${resLabel(type, n.name)}" is now open.`;
      systemMessage('🏛 ' + txt); const hit = new Set(battles.map(e => e.to)), nuclear = /nuclear/.test(why);
      for (const v of Object.keys(S.users)) if (v !== u && (nuclear || hit.has(v))) addNote(v, 'council', txt + ` Voting closes in ${COUNCIL_H} hours.`);
      if (S.users[u]) addNote(u, 'council', R.kind === 'protect' ? `The World Council is voting on "${R.n}" for your nation because it ${why}.` : `The World Council is voting on "${R.n}" against your nation because it ${why}. You have 6 hours to make your case in chat.`);
      persist(); councilCast();
      if (open().filter(p => p.auto).length >= 3) return;
      break; // at most one new resolution per nation at a time
    }
  }
}
// AI nations cast votes according to their personality and relations
function botVotes(W) {
  return; // AI nations no longer vote in the World Council (players decide everything); the old voting logic is kept below in case it is wanted again
  for (const p of S.council.props) {
    if (p.status !== 'open') continue;
    for (const u of Object.keys(W.A)) {
      if (!BOTS.isBot(u) || p.votes[u] || rng() > .15 || p.type === 'custom') continue;
      const me = W.A[u], per = (me.ai || {}).p, R = WP.RESOLUTIONS[p.type]; let yes = .5;
      if (p.type === 'pact') yes = ({ isolationist: .65, merchant: .55, warlord: .35, expansionist: .45 })[per] || .5;
      else if (R.kind !== 'global') {
        const t = W.A[p.target]; if (!t) continue;
        const bad = Math.min(.9, (t.aggr || 0) / 70) + (core.rogue(W, t) ? .3 : 0), war = core.atWar(W, u, p.target), ally = core.pact(W, u, p.target, 'ally'), trade = core.pact(W, u, p.target, 'trade');
        const victim = (t.nuked && Date.now() - t.nuked.t < 48 * HOUR ? .35 : 0) + (core.wars(W, p.target).length ? .15 : 0) + ((t.aggr || 0) < 20 ? .1 : 0);
        if (p.target === u) yes = R.kind === 'protect' ? 1 : 0;
        else if (R.kind === 'punish') {
          if (t.ai && t.ai.boss && !war) yes = .2; // the Rising Power has friends (and money): AI nations rarely vote against it unless at war with it
          else if (war) yes = .95; else if (ally) yes = Math.min(.05, bad); else { yes = Math.max(.05, bad); if (trade) yes *= .5; }
          if (p.type === 'inspect' && !ally && !(t.ai && t.ai.boss)) yes = Math.max(yes, per === 'warlord' ? .35 : .7); // non-proliferation is popular
          if (p.type === 'freeze' && per === 'merchant') yes *= .7; // bankers dislike seizing deposits
        } else { // support for a nation
          if (war) yes = p.type === 'aid' ? .25 : .03; else if (ally) yes = .95;
          else if (p.type === 'lift' && p.plea) { // a petition: judged on whether it has stopped fighting
            const since = Date.now() - 12 * HOUR, fought = (t.out || []).some(e => e.type === 'battle' && e.t > since) || Object.values(W.A).some(x => x.hitBy && (x.hitBy[p.target] || 0) > since);
            yes = fought ? .05 : Math.min(.9, .6 + ((t.aggr || 0) < 60 ? .15 : 0) + (per === 'merchant' ? .1 : per === 'warlord' ? -.15 : 0));
          }
          else if (p.type === 'lift') yes = Math.max(.05, .8 - bad);
          else if (p.type === 'aid') yes = Math.min(.95, .35 + victim + (per === 'merchant' || per === 'isolationist' ? .1 : 0) - bad * .5);
          else if (p.type === 'ceasefire') yes = Math.min(.9, .45 + victim + (per === 'warlord' ? -.25 : per === 'isolationist' ? .15 : 0));
          else yes = Math.max(.05, Math.min(.9, .3 + victim - bad + (trade ? .2 : 0)));
        }
      }
      else yes = ({ climate: { isolationist: .8, merchant: .6, warlord: .3, expansionist: .4 }, arms: { isolationist: .8, merchant: .6, warlord: .1, expansionist: .3 }, freetrade: { merchant: .95, expansionist: .6, warlord: .4, isolationist: .3 }, peacekeeping: { isolationist: .85, merchant: .7, warlord: .1, expansionist: .3 },
        npt: { isolationist: .85, merchant: .7, warlord: me.nuke ? .5 : .2, expansionist: .45 }, health: { isolationist: .7, merchant: .55, warlord: .35, expansionist: .5 }, science: { isolationist: .7, merchant: .75, warlord: .5, expansionist: .7 },
        food: { isolationist: .75, merchant: .4, warlord: .55, expansionist: .6 }, debt: { isolationist: .5, merchant: .25, warlord: .6, expansionist: .6 }, nonukes: { isolationist: .85, merchant: .75, warlord: me.nuke ? .15 : .4, expansionist: .5 }, tariffs: { isolationist: .7, merchant: .1, warlord: .5, expansionist: .35 }, freemarket: { merchant: .95, expansionist: .65, warlord: .4, isolationist: .25 }, truce: { isolationist: .85, merchant: .7, warlord: .1, expansionist: .3 } }[p.type] || {})[per] || .5;
      if (p.type === 'debt') yes = Math.min(.95, yes + ((me.debt || 0) > (me.gdp || 1) * .3 ? .35 : 0)); // nations in debt want relief
      p.votes[u] = rng() < yes ? 'y' : 'n';
    }
  }
}

// ---------- passive simulation, events, council, reminders, backups. Runs every 30 seconds. ----------
// AI nations show in the online list while they are awake (they sleep about 9 hours a day, like people do)
function botPresence(W) {
  const now = Date.now(), hour = new Date(now).getUTCHours();
  for (const [u, n] of Object.entries(W.A)) {
    if (!BOTS.isBot(u) || !n.ai) continue;
    const awake = (hour - (n.ai.sleep != null ? n.ai.sleep : 0) + 24) % 24 >= 9;
    const cur = S.docs['online/' + u];
    if (awake && (!cur || now - (cur.t || 0) > 150e3)) setDoc('online', u, { t: now, ai: 1 });
  }
}

// ===================== SEASONS & HALL OF FAME =====================
// A season ranks nations by what they achieve between its start and end. When it ends, the result is written to the Hall of Fame:
// an append-only file (one line per season). Nothing in the game or the admin page can edit or delete those lines.
const HOF_FILE = path.join(DATA_DIR, 'halloffame.jsonl'); let HOF = [];
try { HOF = fs.readFileSync(HOF_FILE, 'utf8').split('\n').filter(Boolean).map(l => { try { return Object.freeze(JSON.parse(l)); } catch (e) { return null; } }).filter(Boolean); } catch (e) { HOF = []; }
const SEASON_METRICS = { score: { n: 'Score gained', title: 'Grand Strategist', fmt: v => Math.round(v).toLocaleString('en-US') }, land: { n: 'Provinces gained', title: 'Conqueror', fmt: v => (v > 0 ? '+' : '') + Math.round(v) }, gdp: { n: 'GDP growth', title: 'Tycoon', fmt: v => (v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%' }, wins: { n: 'Score wins', title: 'Warlord', fmt: v => String(Math.round(v)) }, relief: { n: 'Relief sent', title: 'Philanthropist', fmt: v => '$' + Math.round(v).toLocaleString('en-US') },
  // fresh-start seasons: everyone began from nothing on the same day, so the totals themselves are fair
  final: { n: 'Final score', title: 'Grand Strategist', fresh: 1, fmt: v => Math.round(v).toLocaleString('en-US') }, prov: { n: 'Provinces held', title: 'Conqueror', fresh: 1, fmt: v => String(Math.round(v)) }, econ: { n: 'Largest economy', title: 'Tycoon', fresh: 1, fmt: v => '$' + Math.round(v).toLocaleString('en-US') }, tech: { n: 'Highest tech', title: 'Innovator', fresh: 1, fmt: v => 'Tech ' + Math.floor(v) }, power: { n: 'Military power', title: 'Supreme Commander', fresh: 1, fmt: v => Math.round(v).toLocaleString('en-US') } };
const FRESH_AWARDS = ['prov', 'econ', 'tech', 'power', 'wins', 'relief'], NORMAL_AWARDS = ['score', 'land', 'gdp', 'wins', 'relief'];
S.seasons = S.seasons || { cur: null, n: HOF.length };
S.countdown = S.countdown || null;
S.bm = S.bm && Array.isArray(S.bm.list) ? S.bm : { list: [] }; // black market listings (seller ids never leave the server)
// ---------- poker: Texas Hold'em tables where nations play each other ----------
const PK = require('./poker.js');
const PK_TABLES = [['emb1', 'Embassy Table I', 5e4, 1e5, 2e6, 1e7], ['emb2', 'Embassy Table II', 5e4, 1e5, 2e6, 1e7], ['tre1', 'Treasury Table I', 5e5, 1e6, 2e7, 1e8], ['tre2', 'Treasury Table II', 5e5, 1e6, 2e7, 1e8], ['imp1', 'Imperial Table I', 5e6, 1e7, 2e8, 1e9], ['imp2', 'Imperial Table II', 5e6, 1e7, 2e8, 1e9], ['sov1', 'Sovereign Table', 2.5e7, 5e7, 1e9, 5e9]];
// players-only tables: anyone can start one at the same stakes as the house tables; no house players ever sit there
const PK_STAKES = { emb: ['Embassy', 5e4, 1e5, 2e6, 1e7], tre: ['Treasury', 5e5, 1e6, 2e7, 1e8], imp: ['Imperial', 5e6, 1e7, 2e8, 1e9], sov: ['Sovereign', 2.5e7, 5e7, 1e9, 5e9] }, PK_PMAX = 12, PK_EMPTY_MS = 10 * 60e3;
S.poker = S.poker && S.poker.tables ? S.poker : { tables: {}, stats: {}, rake: 0, hands: 0 };
for (const [id, name, sb, bb, mn, mx] of PK_TABLES) { const t = S.poker.tables[id]; if (!t) S.poker.tables[id] = PK.newTable(id, name, sb, bb, mn, mx); else Object.assign(t, { name, sb, bb, min: mn, max: mx }); }
const PK_WATCH = new Map(); // uid -> { t, at }: who is looking at which table, for live updates
const pkSeatOf = uid => { for (const t of Object.values(S.poker.tables)) { const i = t.seats.findIndex(s => s && s.u === uid); if (i >= 0) return { t, i }; } return null; };
const pkCard = c => c ? { v: c.v === 14 ? 1 : c.v, s: c.s } : null;
function pkView(t, uid) {
  const H = t.hand, now = Date.now(), done = H && H.done;
  const seats = t.seats.map((s, i) => { if (!s) return null; const n = S.docs['nations/' + s.u] || {}, P = H && H.p[i] && H.p[i].u === s.u ? H.p[i] : null;
    const show = P && (s.u === uid || (done && done.shown[i])); return { u: s.u, bot: !!s.bot, name: s.bot ? s.name : n.name || (S.users[s.u] ? 'New leader' : '?'), color: s.bot ? '#6b7a8c' : n.color || '#888', stack: s.stack, sitOut: !!s.sitOut, leaving: !!s.leaving,
      inHand: !!P, folded: !!(P && P.folded), allin: !!(P && P.allin), bet: P && !done ? P.bet : 0, cards: P ? (show ? P.hole.map(pkCard) : P.folded ? [] : [null, null]) : [], won: done ? done.won[i] || 0 : 0, hand: done ? done.names[i] || null : null, last: H && !done ? (H.log.filter(x => x[0] === i).slice(-1)[0] || null) : null }; });
  const me = t.seats.findIndex(s => s && s.u === uid), L = me >= 0 ? PK.legal(t, me) : null;
  return { id: t.id, name: t.name, sb: t.sb, bb: t.bb, min: t.min, max: t.max, btn: t.btn, seats, me, board: H ? H.board.map(pkCard) : [], pot: H ? PK.potTotal(H) : 0, street: H ? (done ? 'done' : H.street) : null, toAct: H && !done ? H.toAct : -1, deadline: H && !done ? H.deadline : 0, now,
    legal: L, no: H ? H.no : t.handNo, result: done ? { pot: done.pot, rake: done.rake, ranOut: !!H.ranOut } : null, next: !H || done ? t.next : 0, hist: t.hist.slice(0, 8).map(h => ({ ...h, board: h.board.map(pkCard), win: h.win.map(w => ({ ...w, name: pkName(w.u) })), shown: Object.fromEntries(Object.entries(h.shown).map(([u, c]) => [pkName(u), c.map(pkCard)])) })) };
}
function pkLobby(uid) { const mine = pkSeatOf(uid); return { stakes: Object.entries(PK_STAKES).map(([k, x]) => ({ k, n: x[0], sb: x[1], bb: x[2], min: x[3], max: x[4] })), pmax: PK_PMAX, tables: Object.values(S.poker.tables).sort((a, b) => (a.players ? 1 : 0) - (b.players ? 1 : 0) || (a.made || 0) - (b.made || 0)).map(t => ({ id: t.id, name: t.name, players: !!t.players, host: t.players ? (S.docs['nations/' + t.own] || {}).name || null : null, sb: t.sb, bb: t.bb, min: t.min, max: t.max, seated: t.seats.filter(Boolean).length, seats: PK.SEATS, playing: t.hand && !t.hand.done ? Object.keys(t.hand.p).length : 0, pot: t.hand && !t.hand.done ? PK.potTotal(t.hand) : 0 })), mine: mine ? mine.t.id : null, stats: S.poker.stats[uid] || { hands: 0, won: 0, net: 0 } }; }
const pkName = u => String(u).startsWith('house:') ? PK_HOUSE[+String(u).split(':')[2] % PK_HOUSE.length] + ' (house)' : (S.docs['nations/' + u] || {}).name || '?';
// house players: computer opponents that fill empty seats, so one player at a table always has a game. They play with the house's chips:
// what they win is gone, what they lose is paid by the house. They leave when no player is seated.
const PK_HOUSE = ['The Ambassador', 'The Banker', 'The General', 'The Envoy', 'The Admiral', 'The Senator'];
function pkHouse(t, now) { if (t.players) return false; let ch = false; const idle = !t.hand || t.hand.done, bots = t.seats.filter(s => s && s.bot).length, humans = t.seats.filter(s => s && !s.bot && !s.leaving && !s.sitOut).length;
  if (idle) {
    if (!humans && bots) { for (let i = 0; i < t.seats.length; i++) if (t.seats[i] && t.seats[i].bot) { t.seats[i] = null; ch = true; } }
    else if (humans && humans + bots < 3) { const i = t.seats.findIndex(s => !s); if (i >= 0) { t.seats[i] = { u: 'house:' + t.id + ':' + i, bot: true, name: PK_HOUSE[i % PK_HOUSE.length] + ' (house)', stack: Math.min(t.max, t.min * 3), sitOut: false, missed: 0, joined: now }; ch = true; if (now >= t.next - 500) t.next = now + 2500; } }
    for (const s of t.seats) if (s && s.bot) { if (s.stack < t.bb * 15) { s.stack = Math.min(t.max, t.min * 3); ch = true; } s.sitOut = false; s.missed = 0; } }
  const H = t.hand; if (H && !H.done && H.toAct >= 0 && t.seats[H.toAct] && t.seats[H.toAct].bot) { const i = H.toAct, key = i + ':' + H.log.length + ':' + H.street;
    if (H.botK !== key) { H.botK = key; H.botAt = now + 1200 + Math.random() * 2200; }
    else if (now >= H.botAt) { try { pkBotAct(t, i, now); } catch (e) { try { PK.act(t, i, 'fold', 0, now); } catch (x) {} } ch = true; } }
  return ch; }
function pkBotAct(t, i, now) { const H = t.hand, L = PK.legal(t, i), P = H.p[i], s = t.seats[i], r = Math.random(); if (!L) return;
  const a = P.hole[0], b = P.hole[1], hi = Math.max(a.v, b.v), lo = Math.min(a.v, b.v); let st;
  if (H.board.length < 3) st = a.v === b.v ? .55 + hi / 14 * .45 : (hi + lo) / 28 * .55 + (a.s === b.s ? .08 : 0) + (hi - lo <= 2 ? .06 : 0) + (hi >= 13 ? .12 : 0);
  else { const rk = PK.best([...P.hole, ...H.board]), cat = rk[0], bd = PK.best(H.board.length >= 5 ? H.board : [...H.board, { v: 0, s: 'x' }, { v: -1, s: 'y' }].slice(0, 5))[0];
    st = [.12, .42, .68, .8, .88, .92, .96, .99, 1][cat] || .1; if (cat === bd) st -= .25; /* the board itself makes that hand: no real strength */ if (cat === 1 && hi >= 12) st += .08; if (cat === 0 && hi >= 13) st += .1; }
  const odds = L.toCall / Math.max(1, L.pot + L.toCall), raiseTo = f => Math.max(L.minTo, Math.min(L.maxTo, Math.floor((L.curBet + Math.max(t.bb, L.pot * f)) / t.sb) * t.sb));
  if (L.check) { if (L.canRaise && ((st > .7 && r < .75) || (st > .45 && r < .3) || r < .06)) return PK.act(t, i, 'raise', raiseTo(st > .7 ? .6 : .4), now); return PK.act(t, i, 'check', 0, now); }
  if (st > .86 && L.canRaise && r < .6) return PK.act(t, i, 'raise', raiseTo(.8), now);
  if (L.toCall > s.stack * .5 && st < .8) return PK.act(t, i, 'fold', 0, now);
  if (st > odds + .14 || (L.toCall <= t.bb && st > .22) || (r < .04 && L.toCall <= L.pot * .5)) return PK.act(t, i, 'call', 0, now);
  return PK.act(t, i, 'fold', 0, now); }
const pkTimers = {};
function pkPush(t) { if (pkTimers[t.id]) return; pkTimers[t.id] = setTimeout(() => { delete pkTimers[t.id]; const now = Date.now(), to = new Set(t.seats.filter(Boolean).map(s => s.u)); for (const [u, w] of PK_WATCH) if (w.t === t.id && now - w.at < 90e3) to.add(u); for (const u of to) sendTo(u, 'poker', { t: t.id, v: pkView(t, u) }); }, 40); }
// chips go back to the nation's treasury
function pkCashOut(t, i, why) { const s = t.seats[i]; if (!s) return 0; const amt = s.stack; s.stack = 0; const n = S.docs['nations/' + s.u]; if (n && amt > 0) { core.finSync(null, n); n.cash = (n.cash || 0) + amt; core.finSync(null, n, 'casino'); setDoc('nations', s.u, n); } if (why && !s.bot) addNote(s.u, 'diplo', `🃏 ${why}: ${WP.moneyS(amt)} from your chips went back to your treasury.`); return amt; }
function pkStand(t, i, why) { const s = t.seats[i]; if (!s) return; const H = t.hand, live = H && !H.done && H.p[i] && !H.p[i].folded;
  if (live && !H.p[i].allin) PK.foldOut(t, i, Date.now());
  pkCashOut(t, i, why); if (H && !H.done && H.p[i] && !H.p[i].folded) s.leaving = true; else t.seats[i] = null; }
function pkStandUser(uid, why) { const m = pkSeatOf(uid); if (m) { pkStand(m.t, m.i, why); pkPush(m.t); persist(); } }
// before the world is switched or rewound, every chip goes home and every hand stops
function pkCashAll(why) { for (const t of Object.values(S.poker.tables)) { const H = t.hand; if (H && !H.done) for (const [i, P] of Object.entries(H.p)) { const s = t.seats[i]; if (s) s.stack += P.total; } t.hand = null; for (let i = 0; i < t.seats.length; i++) if (t.seats[i]) { pkCashOut(t, i, why); t.seats[i] = null; } pkPush(t); } persist(); }
function pkStats(H) { if (!H || !H.done || H.counted) return; H.counted = true; S.poker.hands++; S.poker.rake += H.done.rake || 0; for (const [u, net] of Object.entries(H.done.net)) { if (String(u).startsWith('house:')) continue; const st = S.poker.stats[u] = S.poker.stats[u] || { hands: 0, won: 0, net: 0 }; st.hands++; if (net > 0) st.won++; st.net += net; } }
setInterval(() => { const now = Date.now();
  for (const t of Object.values(S.poker.tables)) { let ch = false;
    try { if (pkHouse(t, now)) ch = true; } catch (e) { logErr('poker house: ' + e.message); }
    try { if (PK.tick(t, now)) ch = true; } catch (e) { logErr('poker tick: ' + e.message); }
    if (t.hand && t.hand.done && !t.hand.counted) { cnPokerHand(t.hand, t); pkStats(t.hand); ch = true; }
    if (!t.hand || t.hand.done) for (let i = 0; i < t.seats.length; i++) { const s = t.seats[i]; if (!s) continue;
      if (s.leaving) { pkCashOut(t, i, null); t.seats[i] = null; ch = true; continue; }
      if (s.bot) continue;
      if (!S.docs['nations/' + s.u]) { t.seats[i] = null; ch = true; continue; }
      if (s.sitOut) { s.outSince = s.outSince || now; if (now - s.outSince > 10 * 60e3) { pkCashOut(t, i, `You were away from ${t.name} for 10 minutes and were stood up`); t.seats[i] = null; ch = true; } } else s.outSince = 0; }
    if (t.players) { if (!t.seats.some(Boolean) && (!t.hand || t.hand.done)) { t.emptyAt = t.emptyAt || now; if (now - t.emptyAt > PK_EMPTY_MS) { delete S.poker.tables[t.id]; persist(); continue; } } else t.emptyAt = 0; }
    if (ch) { pkPush(t); persist(); } }
  for (const [u, w] of PK_WATCH) if (now - w.at > 120e3) PK_WATCH.delete(u);
}, 500).unref();
// ---------- Dec 10: CASINO NIGHTS. A scheduled casino event with one global start time, so everyone sits down together. Blackjack Night and Poker Night alternate, one a day.
// Everyone pays the same entry fee and the whole pot goes to the top three (60/30/10). Money cannot buy a better result:
//   Blackjack Night (Dec 11): everyone sits at a shared table with one dealer and one multi-deck shoe, starts with the same tournament chips and bets what they like; the biggest stack after CN_.kinds.bj.min minutes wins.
//   Poker Night: play at any poker table during the event; the score is what you win measured in big blinds, so the stakes you can afford make no difference.
// Fewer than two entrants: everyone is refunded. Admin switch: config.casinoNights (false = off). State: S.cnight = { n, next, cur, hist }.
const CN_ = { fee: 25e6, hourUTC: 2 /* 7 pm Denver */, leadH: 6, split: [.6, .3, .1], warnMin: [60, 15], kinds: { bj: { n: 'Blackjack Night', ic: '🃏', min: 20, chips: 100000, minBet: 100, minHands: 8, seats: 7, decks: 6, cut: .75, betS: 14, actS: 14, showS: 6 }, poker: { n: 'Poker Night', ic: '♠️', min: 30, minHands: 5 } }, order: ['bj', 'poker'] };
// Dec 10 (owner): the World Council voted The Republic of Pyrusia the world's peacekeeping nation. One-time grant: the honor, its colour and a note.
if (!S.migPeace1) { const pid = 'Iaw6kDmp1O4W', pn = S.docs['nations/' + pid]; if (pn) { pn.honor = 'peace'; if (pn.color !== WP.HONORS.peace.color) pn.honorC = pn.color; pn.color = WP.HONORS.peace.color; S.docs['nations/' + pid] = pn; S.migPeace1 = Date.now(); setTimeout(() => { try { addNote(pid, 'event', '🕊 The World Council has named your nation the World Peacekeeper. You now have a peacekeeper frame on your profile, a dove on the map, and Peacekeeper blue, a colour only you can use.'); systemMessage(`🕊 By resolution of the World Council, ${pn.name} is now the World Peacekeeper. Pyrusia will work to mediate disputes and keep the peace.`); } catch (e) {} }, 15e3); } }
// Dec 10: taking the honor gave Pyrusia the next free colour (purple) instead of its own dark red. One-time repair.
if (!S.migPyrC1) { const pn = S.docs['nations/Iaw6kDmp1O4W']; if (pn && !pn.honor && pn.color === '#c77dff') { pn.color = '#9d0208'; S.docs['nations/Iaw6kDmp1O4W'] = pn; } S.migPyrC1 = Date.now(); }
S.cnight = S.cnight && typeof S.cnight === 'object' && !Array.isArray(S.cnight) ? S.cnight : { n: 0, next: null, cur: null, hist: [] }; S.cnight.hist = Array.isArray(S.cnight.hist) ? S.cnight.hist : [];
const cnOn = () => !S.fresh && S.config.casinoNights !== false && S.config.casino !== false && !S.config.chaos;
const cnName = u => (S.docs['nations/' + u] || {}).name || 'A nation';
function cnMoney(u, d, why) { const n = S.docs['nations/' + u]; if (!n || !d) return false; core.finSync(null, n); n.cash = (n.cash || 0) + d; core.finSync(null, n, 'casino'); n.casino = n.casino || { played: 0, net: 0, best: 0, hist: [], wagered: 0 }; n.casino.net = (n.casino.net || 0) + d; setDoc('nations', u, n); try { sendNation(u); } catch (e) {} return true; }
function cnSchedule(now) { const C = S.cnight, hr = S.config.cnHourUTC != null ? Math.max(0, Math.min(23, +S.config.cnHourUTC || 0)) : CN_.hourUTC; const d = new Date(now); let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hr, 0, 0); while (t < now + CN_.leadH * HOUR) t += 864e5;
  const kind = CN_.order[(C.n || 0) % CN_.order.length]; C.next = { id: 'cn' + t.toString(36), kind, start: t, fee: CN_.fee, ent: {}, warned: [] }; persist(); cnPush(); }
const cnScore = (K, e) => K === 'bj' ? Math.round(e.chips + (e.open || 0)) : Math.round((e.bb || 0) * 10) / 10;
function cnBoard(c) { const K = c.kind, min = K === 'poker' ? CN_.kinds.poker.minHands : (CN_.kinds.bj.minHands || 1); return Object.entries(c.ent).map(([u, e]) => ({ u, name: cnName(u), score: cnScore(K, e), hands: e.hands || 0, ok: (e.hands || 0) >= min, at: e.at || 0 })).sort((a, b) => (b.ok - a.ok) || (b.score - a.score) || (a.hands - b.hands) || (a.at - b.at)); }
const cnLite = () => { const C = S.cnight; if (!cnOn()) return null; const c = C.cur, x = C.next; return { cur: c ? { kind: c.kind, start: c.start, end: c.end, count: Object.keys(c.ent).length } : null, next: x ? { kind: x.kind, start: x.start, count: Object.keys(x.ent).length } : null }; };
function cnPush() { try { broadcast('cnight', cnLite()); } catch (e) {} }
function cnView(uid) { const C = S.cnight, c = C.cur, x = C.next, on = cnOn(), K = CN_.kinds; const out = { on, fee: CN_.fee, split: CN_.split, kinds: K, now: Date.now(), hist: C.hist.slice(0, 6) };
  if (x) out.next = { id: x.id, kind: x.kind, start: x.start, fee: x.fee, count: Object.keys(x.ent).length, pot: Object.keys(x.ent).length * x.fee, in: !!x.ent[uid], names: Object.keys(x.ent).slice(0, 30).map(cnName) };
  if (c) { const b = cnBoard(c), e = c.ent[uid]; out.cur = { id: c.id, kind: c.kind, start: c.start, end: c.end, fee: c.fee, pot: c.pot, count: b.length, in: !!e, board: b.slice(0, 20).map(r => ({ name: r.name, score: r.score, hands: r.hands, ok: r.ok, me: r.u === uid })) };
    if (c.kind === 'bj') { if (e) out.cur.me = { chips: e.chips, hands: e.hands || 0, minBet: K.bj.minBet, need: K.bj.minHands }; out.cur.table = cnBjView(c, uid);
    } else if (e) out.cur.me = { bb: Math.round((e.bb || 0) * 10) / 10, hands: e.hands || 0, need: K.poker.minHands }; }
  return out; }
// ---------- Dec 11 (owner): BLACKJACK NIGHT AT A SHARED TABLE. Up to CN_.kinds.bj.seats players sit round one table with one dealer and one shoe of
// CN_.kinds.bj.decks decks (more players: more tables, each with its own dealer and shoe). Each round: everyone bets, the dealer deals to every player in
// seat order, players act one at a time, then the dealer draws to 17 and pays. Tournament chips only: nothing here touches a treasury.
// Fairness: the shoe is shuffled with the operating system's secure random source. Before a card is dealt the table shows a SHA-256 fingerprint of the
// whole shoe order (with a secret salt); when the shoe is finished the order and salt are published, so anyone can check the fingerprint and every card.
const CNR = 'A23456789TJQK', CNSU = 'shdc';
const cnVal = cs => { let t = 0, a = 0; for (const c of cs) { const i = CNR.indexOf(c[0]); if (i === 0) { t += 11; a++; } else t += Math.min(10, i + 1); } while (t > 21 && a > 0) { t -= 10; a--; } return t; };
function cnShoe(K) { const cs = []; for (let d = 0; d < K.decks; d++) for (const su of CNSU) for (const r of CNR) cs.push(r + su); for (let i = cs.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); const t = cs[i]; cs[i] = cs[j]; cs[j] = t; }
  const c = cs.join(''), salt = crypto.randomBytes(16).toString('hex'); return { c, pos: 0, n: cs.length, cut: Math.floor(cs.length * K.cut), salt, commit: crypto.createHash('sha256').update(salt + ':' + c).digest('hex') }; }
function cnNewShoe(T) { const o = T.shoe; if (o) T.prev = { commit: o.commit, salt: o.salt, c: o.c, used: o.pos, n: T.shoeN || 1 }; T.shoe = cnShoe(CN_.kinds.bj); T.shoeN = (T.shoeN || 0) + 1; }
const cnDraw = T => { if (T.shoe.pos >= T.shoe.n) cnNewShoe(T); const c = T.shoe.c.substr(T.shoe.pos * 2, 2); T.shoe.pos++; return c; };
function cnBjSeat(c) { const K = CN_.kinds.bj, us = Object.keys(c.ent); for (let i = us.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); const t = us[i]; us[i] = us[j]; us[j] = t; }
  const nT = Math.max(1, Math.ceil(us.length / K.seats)), now = Date.now(); c.tables = Array.from({ length: nT }, (_, i) => { const T = { id: i, seats: [], ph: 'bet', until: now + (K.betS + 6) * 1000, round: 1, hands: {}, d: [], turn: null, v: 1 }; cnNewShoe(T); return T; });
  us.forEach((u, i) => c.tables[i % nT].seats.push(u)); c.chat = c.chat || []; for (const e of Object.values(c.ent)) e.open = e.open || 0; }
const cnBjTable = (c, uid) => (c.tables || []).find(T => T.seats.includes(uid)) || null;
function cnBjSettle(c, T, now) { const K = CN_.kinds.bj, dv = cnVal(T.d), dNat = T.d.length === 2 && dv === 21;
  for (const u of T.seats) { const h = T.hands[u], e = c.ent[u]; if (!h || !e || h.res) continue; const pv = cnVal(h.c), nat = h.c.length === 2 && pv === 21 && !h.dbl; let res, pay = 0;
    if (pv > 21) res = 'bust'; else if (nat) { if (dNat) { res = 'push'; pay = h.bet; } else { res = 'blackjack'; pay = Math.floor(h.bet * 2.5); } } else if (dNat) res = 'lose'; else if (dv > 21 || pv > dv) { res = 'win'; pay = h.bet * 2; } else if (pv === dv) { res = 'push'; pay = h.bet; } else res = 'lose';
    e.chips += pay; e.open = 0; e.hands = (e.hands || 0) + 1; e.at = now; h.res = res; h.win = pay - h.bet; }
  T.ph = 'done'; T.turn = null; T.until = now + K.showS * 1000; }
function cnBjDealer(c, T, now) { const live = T.seats.some(u => T.hands[u] && T.hands[u].st === 'stand'); if (live) while (cnVal(T.d) < 17) T.d.push(cnDraw(T)); cnBjSettle(c, T, now); }
function cnBjNext(c, T, now) { const u = T.seats.find(x => T.hands[x] && T.hands[x].st === 'play'); if (!u) return cnBjDealer(c, T, now); T.turn = u; T.until = now + CN_.kinds.bj.actS * 1000; }
function cnBjDeal(c, T, now) { const ord = T.seats.filter(u => T.hands[u]); T.d = []; for (const u of ord) T.hands[u].c = [cnDraw(T)]; T.d.push(cnDraw(T)); for (const u of ord) T.hands[u].c.push(cnDraw(T)); T.d.push(cnDraw(T));
  for (const u of ord) T.hands[u].st = cnVal(T.hands[u].c) === 21 ? 'bj' : 'play'; T.ph = 'act'; T.dealt = now; if (cnVal(T.d) === 21) return cnBjSettle(c, T, now); /* the dealer checks for blackjack before anyone plays */ cnBjNext(c, T, now); }
function cnBjStep(c, T, now) { const K = CN_.kinds.bj; if (T.ph === 'over') return false;
  if (T.ph === 'bet') { const n = Object.keys(T.hands).length, can = T.seats.filter(u => c.ent[u] && (c.ent[u].chips >= K.minBet || T.hands[u]));
    if (now >= c.end || !can.length) { for (const u of Object.keys(T.hands)) { const e = c.ent[u]; if (e) { e.chips += T.hands[u].bet; e.open = 0; } } T.hands = {}; T.ph = 'over'; T.turn = null; return true; }
    if (n && now >= T.until) { cnBjDeal(c, T, now); return true; } if (!n && now >= T.until) { T.until = now + K.betS * 1000; return true; } return false; }
  if (T.ph === 'act') { if (now >= T.until && T.turn) { const h = T.hands[T.turn]; if (h) h.st = 'stand'; cnBjNext(c, T, now); return true; } return false; }
  if (T.ph === 'done' && now >= T.until) { if (T.shoe.pos >= T.shoe.cut) cnNewShoe(T); T.hands = {}; T.d = []; T.turn = null; T.round = (T.round || 1) + 1; T.ph = now >= c.end ? 'over' : 'bet'; T.until = now + K.betS * 1000; return true; }
  return false; }
function cnBjView(c, uid, ti) { const K = CN_.kinds.bj; if (!c.tables) return null; const T = cnBjTable(c, uid) || c.tables[Math.max(0, Math.min(c.tables.length - 1, ti | 0))]; if (!T) return null; const show = T.ph === 'done' || T.ph === 'over';
  return { t: T.id, nT: c.tables.length, seated: T.seats.includes(uid), ph: T.ph, until: T.until, now: Date.now(), round: T.round, turn: T.turn, v: T.v, minBet: K.minBet, betS: K.betS, actS: K.actS,
    seats: T.seats.map(u => { const e = c.ent[u] || {}, h = T.hands[u], n = S.docs['nations/' + u] || {}; return { u, name: n.name || 'A nation', col: n.color || '#888', chips: e.chips || 0, me: u === uid, hand: h ? { c: h.c, bet: h.bet, st: h.st, v: h.c.length ? cnVal(h.c) : 0, res: h.res || null, win: h.win || 0, dbl: !!h.dbl } : null }; }),
    d: T.d.length ? (show ? T.d : [T.d[0], '??']) : [], dv: T.d.length ? (show ? cnVal(T.d) : cnVal([T.d[0]])) : 0,
    shoe: { left: T.shoe.n - T.shoe.pos, total: T.shoe.n, decks: K.decks, cutIn: Math.max(0, T.shoe.cut - T.shoe.pos), commit: T.shoe.commit, n: T.shoeN || 1 }, prev: T.prev ? { n: T.prev.n, commit: T.prev.commit } : null, chat: (c.chat || []).slice(-40) }; }
function cnBjPush(c, T) { T.v = (T.v || 0) + 1; for (const u of T.seats) sendTo(u, 'cnbj', cnBjView(c, u)); }
function cnBjTick() { try { const c = S.cnight.cur; if (!c || c.kind !== 'bj') return; if (!c.tables) { cnBjSeat(c); persist(); } const now = Date.now(); let any = false; for (const T of c.tables) if (cnBjStep(c, T, now)) { any = true; cnBjPush(c, T); } if (any) persist(); } catch (e) { logErr('cnBjTick: ' + (e.stack || e)); } }
setInterval(cnBjTick, 400).unref();
const cnBjIdle = c => !c.tables || c.tables.every(T => T.ph === 'over');
function cnBj(uid, op, b) { const c = S.cnight.cur, K = CN_.kinds.bj, now = Date.now(); if (!c || c.kind !== 'bj') return 'Blackjack Night is not running.'; if (!c.tables) cnBjSeat(c);
  if (op === 'fair') return { fair: (c.tables[Math.max(0, Math.min(c.tables.length - 1, b.t | 0))] || {}).prev || null };
  const e = c.ent[uid]; if (!e) return 'You are not entered in this event.';
  if (op === 'chat') { if (isMuted(uid)) return 'You are muted by the administrators and cannot post right now.'; if (limited('cnchat:' + uid, 4, 8e3)) return 'Slow down a little.'; const x = MOD.cleanChat(String(b.x || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)); if (!x) return 'Write a message.';
    c.chat = c.chat || []; c.chat.push({ u: uid, n: cnName(uid), x, t: now }); if (c.chat.length > 80) c.chat.splice(0, c.chat.length - 80); for (const T of c.tables) cnBjPush(c, T); return null; }
  const T = cnBjTable(c, uid); if (!T) return 'You do not have a seat.';
  if (op === 'bet' || op === 'unbet') { if (T.ph !== 'bet' || now >= c.end) return 'Betting is closed for this hand.'; const old = T.hands[uid]; if (old) { e.chips += old.bet; e.open = 0; delete T.hands[uid]; }
    if (op === 'bet') { const bet = Math.floor(+b.bet); if (!(bet >= K.minBet) || bet > e.chips) { if (old) { e.chips -= old.bet; e.open = old.bet; T.hands[uid] = old; } return e.chips < K.minBet ? 'You are out of chips.' : `Bet between ${K.minBet} and ${e.chips} chips.`; } e.chips -= bet; e.open = bet; T.hands[uid] = { c: [], bet, st: 'wait' };
      const can = T.seats.filter(u => c.ent[u] && (c.ent[u].chips >= K.minBet || T.hands[u])); if (can.every(u => T.hands[u])) T.until = Math.min(T.until, now + 1500); }
    cnBjPush(c, T); return null; }
  if (T.ph !== 'act' || T.turn !== uid) return 'It is not your turn.'; const h = T.hands[uid];
  if (op === 'hit') { h.c.push(cnDraw(T)); const v = cnVal(h.c); if (v > 21) h.st = 'bust'; else if (v === 21) h.st = 'stand'; if (h.st !== 'play') cnBjNext(c, T, now); else T.until = now + K.actS * 1000; }
  else if (op === 'stand') { h.st = 'stand'; cnBjNext(c, T, now); }
  else if (op === 'dbl') { if (h.c.length !== 2) return 'You can only double on your first two cards.'; if (e.chips < h.bet) return 'Not enough chips to double.'; e.chips -= h.bet; h.bet *= 2; e.open = h.bet; h.dbl = 1; h.c.push(cnDraw(T)); h.st = cnVal(h.c) > 21 ? 'bust' : 'stand'; cnBjNext(c, T, now); }
  else return 'Unknown move.';
  cnBjPush(c, T); return null; }
// Poker Night: every finished hand at any table counts, in big blinds
function cnPokerHand(H, t) { try { const c = S.cnight.cur; if (!c || c.kind !== 'poker' || !H || !H.done || !t || !(t.bb > 0)) return; const now = Date.now(); if (now < c.start || now >= c.end) return; for (const [u, net] of Object.entries(H.done.net || {})) { const e = c.ent[u]; if (!e) continue; e.bb = (e.bb || 0) + net / t.bb; e.hands = (e.hands || 0) + 1; e.at = now; } } catch (e) { logErr('cnPokerHand: ' + (e.stack || e)); } }
function cnFinish(now) { const C = S.cnight, c = C.cur; if (!c) return; const K = CN_.kinds[c.kind]; if (c.kind === 'bj') for (const T of c.tables || []) for (const [u, h] of Object.entries(T.hands || {})) if (!h.res && c.ent[u]) { c.ent[u].chips += h.bet; c.ent[u].open = 0; } /* an unfinished hand is returned */
  const b = cnBoard(c), ranked = b.filter(r => r.ok), n = ranked.length, sp = n >= 3 ? CN_.split : n === 2 ? [.7, .3] : [1], top = [];
  if (!n) { for (const u of Object.keys(c.ent)) cnMoney(u, c.fee); systemMessage(`${K.ic} ${K.n} ended with no qualifying players. Entry fees were refunded.`); }
  else { let paid = 0; ranked.slice(0, sp.length).forEach((r, i) => { const prize = i === sp.length - 1 ? c.pot - paid : Math.floor(c.pot * sp[i]); paid += prize; cnMoney(r.u, prize); top.push({ name: r.name, score: r.score, prize }); addNote(r.u, 'event', `${K.ic} ${K.n}: you finished ${['1st', '2nd', '3rd'][i]} and won ${WP.moneyS(prize)}!`);
      if (i === 0) { const nn = S.docs['nations/' + r.u]; if (nn) { nn.badges = [...(nn.badges || []).filter(x => !(x.k === 'cnight' && x.t === `${K.n} champion`)), { k: 'cnight', ic: K.ic, t: `${K.n} champion` }].slice(-60); setDoc('nations', r.u, nn); } } });
    const unit = c.kind === 'bj' ? ' chips' : ' big blinds'; systemMessage(`${K.ic} ${K.n.toUpperCase()} RESULTS: ${top.map((x, i) => `${['🥇', '🥈', '🥉'][i]} ${x.name} (${WP.num ? WP.num(x.score) : x.score}${unit}, ${WP.moneyS(x.prize)})`).join(' · ')}. ${b.length} played for a pot of ${WP.moneyS(c.pot)}.`); }
  if (c.kind === 'bj' && c.tables) C.fair = c.tables.map(T => ({ n: T.shoeN || 1, commit: T.shoe.commit, salt: T.shoe.salt, c: T.shoe.c, used: T.shoe.pos })); /* the last shoe of every table is published when the event ends */
  C.hist.unshift({ id: c.id, kind: c.kind, t: c.start, count: b.length, pot: c.pot, top }); C.hist = C.hist.slice(0, 20); C.cur = null; C.n = (C.n || 0) + 1; try { audit('System', 'Casino Night finished', `${K.n}: ${top.map(x => x.name).join(', ') || 'no result'}`); } catch (e) {} cnSchedule(now); }
function cnLoop() { try { const C = S.cnight, now = Date.now(); if (!cnOn()) { if (C.next && Object.keys(C.next.ent).length) { for (const u of Object.keys(C.next.ent)) cnMoney(u, C.next.fee); C.next.ent = {}; persist(); } return; }
  if (C.cur) { if (now >= C.cur.end && (C.cur.kind !== 'bj' || cnBjIdle(C.cur) || now > C.cur.end + 120e3)) { cnFinish(now); persist(); cnPush(); for (const c2 of clients) write(c2, 'cnbj', null); } return; } if (!C.next) return cnSchedule(now);
  const x = C.next, K = CN_.kinds[x.kind], left = x.start - now; if (left < -6 * HOUR) { for (const u of Object.keys(x.ent)) cnMoney(u, x.fee); return cnSchedule(now); } /* the server was down across the start: refund and move on */
  for (const m of CN_.warnMin) if (left <= m * 60e3 && left > 0 && !x.warned.includes(m)) { x.warned.push(m); const tx = `${K.ic} ${K.n} starts in ${m} minutes at the World Casino. Entry ${WP.moneyS(x.fee)}, same for everyone; the pot goes to the top three.`; if (m === CN_.warnMin[0]) systemMessage(tx + ' Sign up on the casino page.'); for (const u of Object.keys(x.ent)) addNote(u, 'event', `${K.ic} ${K.n} starts in ${m} minutes. Be at the casino!`); persist(); }
  if (left > 0) return; const us = Object.keys(x.ent).filter(u => S.docs['nations/' + u]);
  if (us.length < 2) { for (const u of Object.keys(x.ent)) { cnMoney(u, x.fee); addNote(u, 'event', `${K.ic} ${K.n} was called off: it needs at least two players. Your entry fee was refunded.`); } C.n = (C.n || 0) + 1; cnSchedule(now); return; }
  const ent = {}; for (const u of us) ent[u] = x.kind === 'bj' ? { chips: K.chips, hands: 0, open: 0, at: now } : { bb: 0, hands: 0, at: now };
  C.cur = { id: x.id, kind: x.kind, start: now, end: now + K.min * 60e3, fee: x.fee, pot: us.length * x.fee, ent }; if (x.kind === 'bj') cnBjSeat(C.cur); C.next = null; persist(); cnPush();
  const t = `${K.ic} ${K.n.toUpperCase()} HAS BEGUN! ${us.length} players, ${K.min} minutes, a pot of ${WP.moneyS(C.cur.pot)}.${x.kind === 'bj' ? ' Players: tap the gold "Take your seat" bar at the top of the screen. The normal blackjack game does not count.' : ''}`; systemMessage(t); broadcast('announce', { text: `${K.n} has begun!` }); for (const u of us) addNote(u, 'event', x.kind === 'bj' ? `${K.ic} ${K.n} has begun! Tap the gold "Take your seat" bar at the top of any page. It is a separate table from the normal blackjack game. You have ${K.min} minutes.` : `${K.ic} ${K.n} has begun! Play at any poker table now: you have ${K.min} minutes.`);
  } catch (e) { logErr('cnLoop: ' + (e.stack || e)); } }
setInterval(cnLoop, 5e3).unref(); setTimeout(cnLoop, 20e3).unref();
async function cnRoute(req, res, me) { if (req.method === 'GET') { const v = cnView(me.id), ti = +(new URL(req.url, 'http://x').searchParams.get('t') || 0); if (ti && v.cur && v.cur.kind === 'bj' && v.cur.table && !v.cur.table.seated) v.cur.table = cnBjView(S.cnight.cur, me.id, ti); return send(res, 200, v); } if (limited('cn:' + me.id, 60, 10e3)) return send(res, 429, { error: 'Slow down a little.' });
  const b = await readBody(req, 512), op = String(b.op || ''), C = S.cnight, n = S.docs['nations/' + me.id], fail_ = m => send(res, 400, { error: m }), now = Date.now();
  if (!cnOn()) return fail_('Casino Nights are switched off.'); if (!n) return fail_('Found a nation first.'); if (S.users[me.id] && S.users[me.id].banned) return fail_('Your account is suspended.');
  if (op === 'join') { const x = C.next; if (!x) return fail_(C.cur ? 'This event has already started. Sign up for the next one when it is announced.' : 'No event is scheduled yet.'); if (x.ent[me.id]) return fail_('You are already signed up.'); if (now >= x.start) return fail_('Sign-up has closed.');
    if ((n.cash || 0) < x.fee) return fail_(`The entry fee is ${WP.moneyS(x.fee)}.`); x.ent[me.id] = { t: now }; cnMoney(me.id, -x.fee); persist(); cnPush(); return send(res, 200, { ...cnView(me.id), msg: `You are in! Be at the casino when ${CN_.kinds[x.kind].n} starts.` }); }
  if (op === 'leave') { const x = C.next; if (!x || !x.ent[me.id]) return fail_('You are not signed up.'); if (now >= x.start - 60e3) return fail_('It is too late to withdraw.'); delete x.ent[me.id]; cnMoney(me.id, x.fee); persist(); cnPush(); return send(res, 200, { ...cnView(me.id), msg: 'You withdrew. Your entry fee was refunded.' }); }
  if (op === 'fair' && !(C.cur && C.cur.kind === 'bj')) return send(res, 200, { fair: (C.fair || [])[Math.max(0, b.t | 0)] || null });
  if (['bet', 'unbet', 'hit', 'stand', 'dbl', 'chat', 'fair'].includes(op)) { const err = cnBj(me.id, op, b); if (err && typeof err === 'object') return send(res, 200, err); if (err) return fail_(err); if (op !== 'chat') persist(); return send(res, 200, cnView(me.id)); }
  return fail_('Unknown request.'); }
// ===================== Dec 11 (owner): NATION CASINOS =====================
// Any nation can buy a licence and run its own casino on one of its provinces. The owner stocks a VAULT from its treasury: players bet from their own
// treasuries, losses go into the vault and wins are paid out of it, so a casino is a real business with real risk. The owner sets the games and house
// rules (within fair limits, always shown to players as return-to-player), the name, theme and décor, promotions (happy hours, cashback, first-bet
// insurance, a progressive jackpot) and staff (pit boss: bigger bets; security: stops cheats; VIP host: rewards regulars). Casinos are neutral ground:
// they cannot be robbed or seized. Owners cannot play at their own casino, nor can anyone on the same connection. All results use the secure random source.
// State: S.ncas = { c: { owner: casino }, hands: { player: blackjack hand } }. Admin switch: config.ncas (false = off); licence price: config.ncLic.
S.ncas = S.ncas && typeof S.ncas === 'object' ? S.ncas : {}; S.ncas.c = S.ncas.c || {}; S.ncas.hands = S.ncas.hands || {};
const NC = { licence: 25e9, minVault: 10e9, startVault: 10e9, baseUp: 1e8, drinks: 2e7, decorUp: 1e7, maxCas: 1, nameMax: 32, sloganMax: 90,
  share: [.02, .035, .05, .075], pit: [0, 5e7, 1.5e8, 4e8], sec: [0, 4e7, 1.2e8, 3e8], host: [0, 3e7, 9e7, 2.5e8], catchP: [.1, .5, .75, .95],
  rtp: [.88, .99], dEdge: [.01, .06], cbMax: .02, vipCb: .005, vipN: 25, fbiMax: 1e9, hhH: [1, 3], hhGap: 6, jpCut: .01, bigChat: 5e9,
  themes: { vegas: ['Vegas Strip', '#ffcf5a', '#3a0f2a', ['🍒', '🍋', '🔔', '⭐', '7️⃣', '💎']], monte: ['Monte Carlo', '#e8d9a8', '#0f2233', ['♠️', '♥️', '🥂', '🎩', '👑', '💎']], desert: ['Desert Palace', '#f2b25c', '#3b200c', ['🐪', '🌴', '🏺', '🌙', '🦂', '💎']],
    tokyo: ['Neon Tokyo', '#ff5fd2', '#12062a', ['🍣', '🎎', '🏮', '⛩️', '🐉', '💎']], river: ['Riverboat', '#d9a35b', '#1b140c', ['⚓', '🎲', '🃏', '🎺', '🛶', '💎']], alpine: ['Alpine Lodge', '#bfe3ff', '#0d1f2e', ['🏔️', '🧀', '⛷️', '🔔', '🦌', '💎']],
    pirate: ['Pirate Cove', '#ffd36e', '#06212a', ['🦜', '💰', '🗺️', '⚓', '☠️', '💎']], deco: ['Art Deco', '#e5c07b', '#101418', ['🍸', '🎷', '💃', '🎩', '🌃', '💎']] },
  decor: { chand: ['Crystal chandeliers', 2e8, '💡'], fount: ['Lobby fountain', 3e8, '⛲'], band: ['Live jazz band', 1.5e8, '🎷'], neon: ['Giant neon sign', 1e8, '🌟'], carpet: ['Gold carpet', 2.5e8, '🟨'], aqua: ['Shark aquarium', 4e8, '🦈'], pool: ['Rooftop pool', 6e8, '🏊'], art: ['Art gallery', 3.5e8, '🖼'] },
  games: { bj: 'Blackjack', rl: 'Roulette', sl: 'Slots', dc: 'Dice' },
  first: ['Rosa', 'Marco', 'Ines', 'Theo', 'Ama', 'Kenji', 'Lena', 'Omar', 'Priya', 'Sven', 'Yara', 'Diego', 'Mei', 'Felix', 'Noor', 'Arlo', 'Zuri', 'Hugo', 'Sasha', 'Luca'],
  last: ['Vance', 'Moreau', 'Okafor', 'Silva', 'Tanaka', 'Novak', 'Haddad', 'Reyes', 'Lindqvist', 'Costa', 'Adeyemi', 'Brennan', 'Kaur', 'Duval', 'Ivanova', 'Marsh'] };
// slots: three reels of six symbols (weights below); three of a kind pays P3, the first two matching pays P2. The owner's return-to-player scales every pay.
const NCS = { w: [30, 25, 20, 14, 8, 3], p3: [5, 8, 12, 20, 40, 60], p2: [1, 1.5, 2, 2.5, 4, 6] };
NCS.base = (() => { const W = NCS.w, T = W.reduce((a, b) => a + b, 0); let e = 0; for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) for (let c = 0; c < 6; c++) { const p = W[a] * W[b] * W[c] / T ** 3; e += p * (a === b && b === c ? NCS.p3[a] : a === b ? NCS.p2[a] : 0); } return e; })();
const ncOn = () => S.config.ncas !== false && !S.fresh && !S.config.chaos && S.config.casino !== false;
const ncLic = () => S.config.ncLic != null ? Math.max(0, +S.config.ncLic || 0) : NC.licence;
const ncRnd = n => crypto.randomInt(n), ncF = () => crypto.randomInt(1e9) / 1e9;
const ncTxt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
function ncDealers(seed) { const h = crypto.createHash('sha256').update(String(seed)).digest(), out = []; for (let i = 0; i < 4; i++) out.push(NC.first[h[i] % NC.first.length] + ' ' + NC.last[h[i + 8] % NC.last.length]); return out; }
function ncNew(u, name, theme, h) { const now = Date.now(); return { u, id: 'nc' + now.toString(36), name, slogan: '', theme, col: NC.themes[theme][1], h, t: now, vault: 0, open: true,
  g: { bj: { on: 1, pay: '3:2', s17: 1, dbl: 'any', sur: 0, min: 1e5, max: 5e9 }, rl: { on: 1, zero: 'single', part: 0, min: 1e5, max: 5e9 }, sl: { on: 1, rtp: .95, min: 1e5, max: 5e9 }, dc: { on: 1, edge: .02, min: 1e5, max: 5e9 } },
  pr: { hh: null, hhAt: 0, cb: 0, fbi: 0, fbiCap: 1e8, jp: 0, drinks: 0 }, st: { pit: 0, sec: 0, host: 0 }, dealers: ncDealers(u + now), decor: [], s: { wag: 0, net: 0, plays: 0, days: {}, big: [] }, vis: {}, log: [], up: now }; }
function ncChatScrub() { if (S.migNcChatWins1 || !S.ncas) return; S.migNcChatWins1 = 1; try { for (const c of Object.values(S.ncas.c || {})) { const x = c && c.x; if (x && Array.isArray(x.chat)) x.chat = x.chat.filter(m => !(m && (m.sys === 'win' || m.sys === 'jp'))); } } catch (e) {} }
function ncLog(c, k, x) { c.log.unshift({ t: Date.now(), k, x }); c.log = c.log.slice(0, 60); if (k === 'promo' && !/^Sent /.test(x)) ncSay(c, x, k); } // Dec 12 (owner): wins and jackpots are no longer posted in the casino chat (they stay in the owner's log)
// Dec 12 (owner): every casino has its own chat room. Big wins, jackpots, tournaments and happy hours are announced there (not in World Chat).
const NCVIEW = {}; // casino -> { player: last time they had the floor open }, kept in memory only
const ncSeen = (c, u) => { (NCVIEW[c.u] = NCVIEW[c.u] || {})[u] = Date.now(); };
const ncChatV = (c, viewer) => { const x = c.x || {}; return (x.chat || []).slice(-50).map(m => ({ id: m.id, t: m.t, sys: m.sys || null, name: m.name, col: m.col, x: m.x, own: !!m.own, me: m.u === viewer, u: viewer === c.u ? m.u : undefined })); };
function ncChatPush(c) { const now = Date.now(), V = NCVIEW[c.u] || {}, to = new Set([c.u]); for (const [u, t] of Object.entries(V)) { if (now - t < 5 * 60e3) to.add(u); else delete V[u]; } for (const u of to) { try { sendTo(u, 'ncchat', { c: c.u, m: ncChatV(c, u) }); } catch (e) {} } }
function ncSay(c, text, k) { const x = ncX(c); x.chat = x.chat || []; x.chat.push({ id: rid(), t: Date.now(), sys: k || 'sys', x: String(text).slice(0, 220) }); x.chat = x.chat.slice(-80); ncChatPush(c); }
const ncHH = (c, g) => !!(c.pr.hh && c.pr.hh.g === g && c.pr.hh.until > Date.now());
// the rules a game plays by right now (happy hour improves them for players)
function ncRules(c, g, hi) { const r = { ...c.g[g] }; if (!ncHH(c, g) && !hi) return r;
  if (g === 'sl') r.rtp = Math.min(.99, r.rtp + .02); else if (g === 'dc') r.edge = Math.max(.005, r.edge - .01); else if (g === 'rl') { r.zero = 'single'; r.part = 1; } else if (g === 'bj') { r.pay = '3:2'; r.s17 = 1; r.sur = 1; r.dbl = 'any'; } return r; }
// house edge (shown to players as return to player)
const ncEdge = (c, g) => ncEdge2(c, g, false);
function ncEdge2(c, g, hi) { const r = ncRules(c, g, hi); if (g === 'sl') return 1 - r.rtp; if (g === 'dc') return r.edge; if (g === 'rl') return r.zero === 'double' ? (r.part ? .0263 : .0526) : (r.part ? .0135 : .027);
  let e = .005; if (r.pay === '6:5') e += .0139; if (!r.s17) e += .002; if (r.dbl === '911') e += .0011; if (r.sur) e -= .0008; return e; }
const ncCb = (c, u) => { const v = c.vis[u], t = ncTier(c, u); return Math.min(.035, (c.pr.cb || 0) + (v && v.n >= NC.vipN ? NC.vipCb * (c.st.host || 0) : 0) + (t >= 0 ? ncX(c).tcb[t] || 0 : 0)); };
function ncRating(c) { const now = Date.now(), on = Object.keys(NC.games).filter(g => c.g[g].on), av = on.length ? on.reduce((t, g) => t + ncEdge(c, g), 0) / on.length : .05;
  let r = 1 + (av <= .02 ? 1.5 : av <= .035 ? 1 : av <= .05 ? .5 : 0) + c.st.host * .35 + c.decor.length * .15 + (c.pr.hh && c.pr.hh.until > now ? .3 : 0) + (c.pr.cb > 0 ? .2 : 0) + (c.pr.fbi ? .2 : 0) + (c.pr.jp >= 1e9 ? .3 : 0) + (c.pr.drinks ? .15 : 0);
  const v7 = Object.values(c.vis).filter(v => now - v.t < 7 * 864e5).length; r += v7 >= 10 ? .5 : v7 >= 3 ? .25 : 0; r += ncX(c).lvl * .1; r = Math.max(1, Math.min(5, r)); const st = ncStars(c); if (st.n >= 3) r = (r + st.avg) / 2; /* three or more guest reviews count for half the score */ return Math.max(1, Math.min(5, Math.round(r * 2) / 2)); }
const ncShare = c => NC.share[c.st.pit || 0] + NCX.lvl[ncX(c).lvl][3];
const ncSlotK = (c, hi) => ncRules(c, 'sl', hi).rtp / NCS.base;
// Dec 12 (owner): the owner sets each game's biggest bet, up to $50B. Normally a single payout is also held to a share of the vault (pit boss, building, loyalty tier). An owner who switches on 'own risk' drops that share: any bet the vault can pay in full is taken.
const ncCover = (c, u) => ncX(c).risk ? 1 : Math.min(1, ncShare(c) * ncBetK(c, u));
function ncMaxBet(c, g, n, mult, u) { const r = c.g[g]; return Math.max(0, Math.floor(Math.min(r.max, c.vault * ncCover(c, u) / Math.max(1, mult), n ? Math.max(0, n.cash || 0) : Infinity))); }
// a casino whose vault has just dropped under the minimum shuts its tables until the owner tops it up
// Dec 12 (owner): a casino that runs out of money loses its gaming licence. It disappears from the Casinos page until the owner pays the city a reinstatement fee and restocks the vault.
const ncReFee = () => Math.max(1e9, Math.floor(ncLic() * .2)); // 20% of the licence price, at least $1B
function ncLapse(c, why) { const x = ncX(c); if (x.lapsed) return; x.lapsed = { t: Date.now(), why: why || 'The vault ran out of money.' }; if (x.tour) { x.tour.end = Date.now(); ncTourEnd(c); }
  for (const [u, cu] of Object.entries(S.ncas.at)) if (cu === c.u && !ncOpenRound(S.docs['nations/' + u])) delete S.ncas.at[u];
  ncLog(c, 'warn', `Gaming licence suspended: ${x.lapsed.why} The casino is off the Casinos page until the reinstatement fee is paid.`);
  addNote(c.u, 'economy', `🏛 ${c.name} ran out of money and its gaming licence has been suspended. It is no longer listed on the Casinos page. To reopen, pay the city's reinstatement fee of ${WP.moneyS(ncReFee())} and restock the vault to at least ${WP.moneyS(NC.minVault)}, from your casino office.`); ncPush(); }
function ncShutCheck(c, wasOpen) { if (wasOpen && c.open && c.vault < NC.minVault) ncLapse(c, `The vault fell to ${WP.moneyS(Math.max(0, c.vault))}, below the ${WP.moneyS(NC.minVault)} minimum.`); }
const ncMult = { bj: 4, rl: 36, sl: () => 1, dc: 50 };
const ncOpenNow = c => c.open && c.vault >= NC.minVault && !!S.docs['nations/' + c.u] && !(c.x && c.x.lapsed);
function ncUpkeepD(c) { return NC.baseUp + NC.pit[c.st.pit] + NC.sec[c.st.sec] + NC.host[c.st.host] + (c.pr.drinks ? NC.drinks : 0) + c.decor.length * NC.decorUp + ncX(c).lvl * NCX.lvlUp; }
function ncPlayerMoney(u, n, d, bet, gname, detail, cas) { core.finSync(null, n); n.cash = (n.cash || 0) + d; core.finSync(null, n, 'casino'); const cs = n.casino = n.casino || { played: 0, wagered: 0, net: 0, best: 0, hist: [] };
  if (bet != null) { cs.played = (cs.played || 0) + 1; cs.wagered = (cs.wagered || 0) + bet; const net = d - bet; /* Dec 12 fix: this used to record the money paid back, not the result, so every losing bet looked like a win */ cs.net = (cs.net || 0) + net; if (net > (cs.best || 0)) cs.best = net; cs.hist = [{ t: Date.now(), g: '🏛 ' + gname, bet, net, d: `${cas} · ${detail}` }, ...(cs.hist || [])].slice(0, 12); }
  setDoc('nations', u, n); try { sendNation(u); } catch (e) {} }
function ncOwnerMoney(u, d) { const n = S.docs['nations/' + u]; if (!n) return false; core.finSync(null, n); n.cash = (n.cash || 0) + d; core.finSync(null, n, 'casino'); setDoc('nations', u, n); try { sendNation(u); } catch (e) {} return true; }
// one finished bet: the stake already left the player's treasury; pay is what comes back. Updates the vault, cashback, insurance, stats and the big-win feed.
function ncSettle(c, u, n, g, bet, pay, detail, comp) { const now = Date.now(), v = c.vis[u] = c.vis[u] || { n: 0, w: 0, net: 0, t: now, first: now }; let back = pay, extra = '';
  if (comp) { /* a free bet from the house: the stake was the casino's own money (set aside when the gift was made), so only the winnings are paid */ back = Math.max(0, pay - bet); c.vault += bet - back; c.s.net += bet - back; ncPlayerMoney(u, n, back, 0, NC.games[g], detail + ' (free bet)', c.name); v.n++; v.net += back; v.t = now; c.s.plays++;
    const dk0 = new Date(now).toISOString().slice(0, 10), D0 = c.s.days[dk0] = c.s.days[dk0] || { w: 0, net: 0, p: 0, v: [] }; D0.net += bet - back; D0.p++; if (!D0.v.includes(u)) D0.v.push(u); if (back > 0) { D0.paid = (D0.paid || 0) + back; } return { net: back, back, extra: back > 0 ? ' Your free bet won: you keep the winnings.' : ' Your free bet did not win.' }; }
  if (pay < bet) { if (c.pr.fbi && !v.ins && v.n === 0) { const ref = Math.min(bet - pay, c.pr.fbiCap || 0); if (ref > 0) { back += ref; v.ins = 1; extra = ` First-bet insurance returned ${WP.moneyS(ref)}.`; } }
    else { const cb = Math.floor((bet - pay) * ncCb(c, u)); if (cb > 0) { back += cb; extra = ` Cashback ${WP.moneyS(cb)}.`; } } }
  if (back - bet > c.vault) { extra += ` ${c.name} could only pay what its vault held.`; back = Math.max(0, Math.floor(c.vault + bet)); } /* a casino can never pay more than its vault holds */
  const wasOpen_ = ncOpenNow(c); c.vault += bet - back; const net = back - bet; ncPlayerMoney(u, n, back, bet, NC.games[g], detail, c.name); ncShutCheck(c, wasOpen_);
  v.n++; v.w += bet; v.net += net; v.t = now; c.s.wag += bet; c.s.net -= net; c.s.plays++; const dk = new Date(now).toISOString().slice(0, 10), D = c.s.days[dk] = c.s.days[dk] || { w: 0, net: 0, p: 0, v: [] }; D.w += bet; D.net -= net; D.p++; if (!D.v.includes(u)) D.v.push(u); ncDayStat(c, u, n.name, g, net, now);
  const ks = Object.keys(c.s.days).sort(); for (const k of ks.slice(0, Math.max(0, ks.length - 21))) delete c.s.days[k];
  if (net >= 1e9 || (bet >= 1e7 && back >= bet * 20)) { c.s.big.unshift({ t: now, u, name: n.name, g, bet, win: net }); c.s.big = c.s.big.slice(0, 15); ncLog(c, 'win', `${n.name} won ${WP.moneyS(net)} at ${NC.games[g]}.`); if (net >= NC.bigChat) ncQuiet(`🏛 BIG WIN at ${c.name}: ${n.name} won ${WP.moneyS(net)} at ${NC.games[g]}!`); }
  return { net, back, extra }; }
function ncLight(c, viewer) { const n = S.docs['nations/' + c.u] || {}, now = Date.now(), vn = viewer ? S.docs['nations/' + viewer] : null;
  return { u: c.u, name: c.name, slogan: c.slogan, theme: c.theme, col: c.col, h: c.h, pn: (core.P[c.h] || {}).n || '', owner: n.name || 'A nation', ownerCol: n.color || '#888', open: ncOpenNow(c), rating: ncRating(c), t: c.t,
    games: Object.fromEntries(Object.keys(NC.games).map(g => [g, c.g[g].on ? { rtp: Math.round((1 - ncEdge(c, g)) * 1000) / 10, max: ncMaxBet(c, g, vn, g === 'sl' ? 60 * ncSlotK(c) : g === 'rl' ? 2 : g === 'dc' ? 2 : 4, viewer), min: c.g[g].min } : null])),
    hh: c.pr.hh && c.pr.hh.until > now ? c.pr.hh : null, oddsAt: ((c.x && c.x.odds) || [])[0] ? { t: c.x.odds[0].t, dir: c.x.odds[0].dir } : null, cb: Math.round(ncCb(c, viewer) * 1000) / 10, fbi: c.pr.fbi ? c.pr.fbiCap : 0, jp: c.pr.jp || 0, drinks: !!c.pr.drinks, decor: c.decor, vaultTier: c.vault >= 1e11 ? 4 : c.vault >= 2e10 ? 3 : c.vault >= 5e9 ? 2 : 1,
    v7: Object.values(c.vis).filter(v => now - v.t < 7 * 864e5).length, plays: c.s.plays, mine: c.u === viewer,
    ...(() => { const x = ncX(c), T = x.tour, cp = viewer && x.comps[viewer], mh = viewer && x.sh.held[viewer]; return { lvl: x.lvl, lvlN: NCX.lvl[x.lvl][0], decorMax: NCX.lvl[x.lvl][2], tier: ncTier(c, viewer), comp: cp ? cp.amt : 0, hr: x.hr.on && c.vault >= NCX.hr.vault ? x.hr.min : 0, stars: ncStars(c), tourism: ncTourism(c), since: c.t,
      tour: T ? { g: T.g, pot: T.pot, end: T.end, n: Object.keys(T.sc).length, top: Object.entries(T.sc).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([u, sc]) => ({ name: T.nm[u] || 'A nation', sc, me: u === viewer })), mine: viewer && T.sc[viewer] != null ? T.sc[viewer] : null } : null,
      sh: { offer: x.sh.offer, price: x.sh.price, issued: ncIssued(c), mine: mh ? mh.n : 0 } }; })(),
    wg: (() => { const w = ncWg(c); return { games: Object.keys(NCW.g).filter(g => w[g]), nm: Object.keys(core.CASINO.machines).filter(m => !w.off[m]).length, off: w.off, max: Object.fromEntries(Object.keys(NCW.mult).map(g => [g, ncWMax(c, g, null, viewer)])), slotMax: ncWMax(c, 'slots', null, viewer) }; })() }; }
function ncDetail(c, viewer) { const L = ncLight(c, viewer), v = c.vis[viewer], h = S.ncas.hands[viewer];
  return { ...L, dealers: c.dealers, symbols: NC.themes[c.theme][3], themeN: NC.themes[c.theme][0], bg: NC.themes[c.theme][2], rules: Object.fromEntries(Object.keys(NC.games).map(g => [g, ncRules(c, g)])), slotK: ncSlotK(c), p3: NCS.p3, p2: NCS.p2,
    big: c.s.big.slice(0, 8).map(b => ({ t: b.t, name: b.name, g: b.g, gn: b.gn, win: b.win })), me: v ? { n: v.n, w: v.w, net: v.net, vip: v.n >= NC.vipN } : null, hand: h && h.c === c.u ? ncHandView(h, false) : null, share: ncShare(c), vault: viewer === c.u ? c.vault : undefined, blocked: ncBlocked(c, viewer),
    ...(() => { const x = ncX(c), mh = viewer && x.sh.held[viewer], mr = x.gb.find(r => r.u === viewer); return { tiers: NCX.tiers.map((t, i) => ({ n: t[0], need: t[1], ic: t[2], cb: x.tcb[i] || 0, bet: x.tbet[i] || 0 })), rlh: (x.rlh || []).slice(0, 30), odds: (x.odds || []).slice(0, 8), chat: ncChatV(c, viewer), mutedHere: !!(viewer && (x.mute || {})[viewer] > Date.now()), myW: v ? v.w || 0 : 0, gb: x.gb.slice(0, 20).map(r => ({ name: r.name, s: r.s, x: r.x, t: r.t, me: r.u === viewer })), canReview: !!(v && v.n >= NCX.gb.plays && viewer !== c.u), myReview: mr ? { s: mr.s, x: mr.x } : null, gbNeed: NCX.gb.plays,
      tourH: x.tourH, myShares: mh ? { n: mh.n, paid: mh.paid, div: mh.div || 0, back: Math.floor(mh.paid * NCX.sh.back) } : null, shMax: NCX.sh.max, shPer: NCX.sh.per, hrRules: x.hr.on && c.vault >= NCX.hr.vault ? Object.fromEntries(Object.keys(NC.games).filter(g => c.g[g].on).map(g => [g, Math.round((1 - ncEdge2(c, g, true)) * 1000) / 10])) : null }; })() }; }
function ncFull(c) { const now = Date.now(); return { ...ncDetail(c, c.u), vault: c.vault, g: c.g, pr: c.pr, st: c.st, open0: c.open, s: { wag: c.s.wag, net: c.s.net, plays: c.s.plays, days: c.s.days }, log: c.log.slice(0, 40), upkeep: ncUpkeepD(c), minVault: NC.minVault,
  visitors: Object.entries(c.vis).sort((a, b) => b[1].t - a[1].t).slice(0, 30).map(([u, v]) => ({ u, name: (S.docs['nations/' + u] || {}).name || 'A nation', n: v.n, w: v.w, net: v.net, t: v.t, vip: v.n >= NC.vipN, tier: ncTier(c, u), comp: (ncX(c).comps[u] || {}).amt || 0 })),
  x: (() => { const x = ncX(c); return { mutes: Object.entries(x.mute || {}).filter(([, t]) => t > Date.now()).map(([u, t]) => ({ u, name: (S.docs['nations/' + u] || {}).name || 'A nation', until: t })), lapsed: x.lapsed || null, reFee: ncReFee(), risk: !!x.risk, wmax: Object.fromEntries(Object.keys(NCW.g).map(g => [g, ncWSet(c, g)])), lvl: x.lvl, tcb: x.tcb, tbet: x.tbet, hr: x.hr, hrOk: c.vault >= NCX.hr.vault, tour: x.tour ? { g: x.tour.g, pot: x.tour.pot, end: x.tour.end, n: Object.keys(x.tour.sc).length } : null, reps: x.reps, comps: Object.entries(x.comps).map(([u, cp]) => ({ name: (S.docs['nations/' + u] || {}).name || 'A nation', amt: cp.amt, exp: cp.exp })),
    sh: { offer: x.sh.offer, price: x.sh.price, issued: ncIssued(c), held: Object.entries(x.sh.held).map(([u, h]) => ({ name: (S.docs['nations/' + u] || {}).name || 'A nation', n: h.n, paid: h.paid, div: h.div || 0 })) } }; })(), tourism: ncTourism(c), pn: (core.P[c.h] || {}).n || '', hhReady: !c.pr.hhAt || now - c.pr.hhAt >= NC.hhGap * HOUR ? 0 : c.pr.hhAt + NC.hhGap * HOUR }; }
function ncBlocked(c, u) { if (!u) return 'Sign in to play.'; if (u === c.u) return 'You cannot play at your own casino.'; if (sharesNetwork(u, c.u)) return 'You share a connection with the owner, so you cannot play here.'; if (c.x && c.x.lapsed) return 'This casino has lost its gaming licence until the owner pays the city to reinstate it.'; if (!ncOpenNow(c)) return c.open ? 'The tables are closed for now: the vault is too low to cover the bets.' : 'The owner has closed the doors for now.'; return null; }
// blackjack: an infinite six-deck shoe (every card drawn from a full set), dealer peeks for blackjack
const ncCard = () => ({ v: 1 + ncRnd(13), s: '♠♥♦♣'[ncRnd(4)] });
const ncVal = cs => { let t = 0, a = 0; for (const x of cs) { if (x.v === 1) { t += 11; a++; } else t += Math.min(10, x.v); } while (t > 21 && a) { t -= 10; a--; } return t; };
const ncSoft = cs => { let t = 0, a = 0; for (const x of cs) { if (x.v === 1) { t += 11; a++; } else t += Math.min(10, x.v); } while (t > 21 && a) { t -= 10; a--; } return a > 0; };
// Dec 12 (owner: "100% realistic"): house blackjack with splitting (up to four hands, aces get one card each), insurance and even money when the dealer shows an ace,
// the dealer peeking for blackjack, late surrender, and doubling after a split. Cards come from a continuous shuffler (every card is drawn from a full six-deck set).
const ncV10 = x => Math.min(10, x.v);
const ncBjN = h => { if (!h.hands) { h.hands = [{ p: h.p || [], bet: h.bet, dbl: h.dbl ? 1 : 0 }]; h.cur = 0; } return h; }; // hands dealt before this update
const ncBjStaked = h => ncBjN(h).hands.reduce((t, x) => t + (x.bet || 0), 0) + (h.insAmt || 0);
const ncBjCover = (c, u, h, extra) => (ncBjStaked(h) + extra) * 2 <= c.vault * ncCover(c, u);
function ncHandView(h, done) { ncBjN(h); const fin = done || h.done, cur = !fin && h.hands[h.cur], r = h.rules || {}, two = cur && cur.p.length === 2;
  return { bet: ncBjStaked(h), d: fin ? h.d : [h.d[0]], dv: fin ? ncVal(h.d) : ncVal([h.d[0]]), done: !!fin, res: h.res || null, win: h.win || 0, dealer: h.dealer, comp: !!h.comp, hr: !!h.hr,
    hands: h.hands.map((x, i) => ({ p: x.p, pv: ncVal(x.p), soft: ncSoft(x.p) && ncVal(x.p) < 21, bet: x.bet, dbl: !!x.dbl, done: !!x.done, res: x.res || null, cur: !fin && i === h.cur })), cur: h.cur,
    ins: !fin && h.ins === 'offer' ? (h.em ? 'em' : 'ins') : null, insAmt: h.insAmt || 0, insRes: h.insRes || null, rules: { pay: r.pay, s17: r.s17, dbl: r.dbl, sur: r.sur },
    canDbl: !!(cur && two && !h.ins && !h.comp && !cur.aces && (r.dbl === 'any' || [9, 10, 11].includes(ncVal(cur.p)))),
    canSplit: !!(cur && two && !h.ins && !h.comp && h.hands.length < 4 && !cur.aces && ncV10(cur.p[0]) === ncV10(cur.p[1])),
    canSur: !!(cur && two && !h.ins && h.hands.length === 1 && !!r.sur), p: (h.hands[0] || {}).p, pv: ncVal((h.hands[0] || {}).p || []) }; }
// settle every hand at once: the dealer draws only if some hand is still live
function ncBjSettle(c, u, n, h, extraPay) { ncBjN(h); const r = h.rules, live = h.hands.some(x => !x.res || x.res === 'stand'); let pay = extraPay || 0;
  if (live && !h.dealerDone) while (ncVal(h.d) < 17 || (!r.s17 && ncVal(h.d) === 17 && ncSoft(h.d))) h.d.push(ncCard()); h.dealerDone = 1; const dv = ncVal(h.d);
  for (const x of h.hands) { const pv = ncVal(x.p); if (x.res === 'bust' || x.res === 'lose') continue; if (x.res === 'surrender') { pay += Math.floor(x.bet / 2); continue; } if (x.res === 'blackjack' || x.res === 'evenmoney' || x.res === 'push') { pay += x.pay; continue; }
    if (dv > 21 || pv > dv) { x.res = 'win'; pay += x.bet * 2; } else if (pv === dv) { x.res = 'push'; pay += x.bet; } else x.res = 'lose'; }
  const tot = ncBjStaked(h), R = ncSettle(c, u, n, 'bj', tot, pay, `${h.hands.map(x => ncVal(x.p)).join(' / ')} vs ${dv}`, h.comp);
  h.done = 1; h.win = R.net; h.extra = (h.insRes === 'won' ? ` Insurance paid ${WP.moneyS(h.insAmt * 2)}.` : h.insRes === 'lost' ? '' : '') + R.extra; h.res = R.net > 0 ? 'win' : R.net < 0 ? 'lose' : 'push'; delete S.ncas.hands[u]; return h; }
// after the dealer's up card is known: peek for blackjack (ace or ten showing)
function ncBjPeek(c, u, n, h) { const up = h.d[0], dBJ = ncVal(h.d) === 21, H = h.hands[0], nat = ncVal(H.p) === 21; let ins = 0;
  if (h.insAmt) { if (dBJ) { ins = h.insAmt * 3; h.insRes = 'won'; } else h.insRes = 'lost'; }
  if ((up.v === 1 || up.v >= 10) && dBJ) { if (nat) { H.res = 'push'; H.pay = H.bet; } else H.res = 'lose'; h.dealerDone = 1; return ncBjSettle(c, u, n, h, ins); }
  if (nat) { H.res = 'blackjack'; H.pay = H.bet + Math.floor(H.bet * (h.rules.pay === '6:5' ? 1.2 : 1.5)); h.dealerDone = 1; return ncBjSettle(c, u, n, h, ins); }
  if (ins) return ncBjSettle(c, u, n, h, ins); h.peeked = 1; return null; }
// move on to the next hand that still needs play; deal the second card to a split hand
function ncBjNext(c, u, n, h) { for (;;) { const x = h.hands[h.cur]; if (!x) break;
    if (x.p.length === 1) { x.p.push(ncCard()); if (x.aces) { x.done = 1; x.res = 'stand'; } }
    if (!x.done && ncVal(x.p) >= 21) { x.done = 1; x.res = ncVal(x.p) > 21 ? 'bust' : 'stand'; }
    if (!x.done) return null; h.cur++; }
  return ncBjSettle(c, u, n, h, 0); }
function ncBjAuto(c, u, n, h) { ncBjN(h); if (h.ins === 'offer') { h.ins = null; if (ncBjPeek(c, u, n, h)) return h; } for (const x of h.hands) if (!x.done) { if (x.p.length === 1) x.p.push(ncCard()); x.done = 1; x.res = ncVal(x.p) > 21 ? 'bust' : 'stand'; } return h.done ? h : ncBjSettle(c, u, n, h, 0); }
const ncBjEnd = (c, u, n, h) => ncBjAuto(c, u, n, h);
// roulette: every bet on a real table. Keys: inside bets are 'i:' + the numbers covered (00 is 37), outside bets by name.
const NCRL = (() => { const RED = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36], mk = dbl => { const m = {}, R = Array.from({ length: 36 }, (_, i) => i + 1);
    const ins = (ns, ret, nm) => { const s = [...ns].sort((a, b) => a - b); m['i:' + s.join(',')] = { n: s, ret, nm }; };
    for (let k = 0; k <= 36; k++) ins([k], 36, 'Straight'); if (dbl) ins([37], 36, 'Straight');
    for (let k = 1; k <= 33; k++) ins([k, k + 3], 18, 'Split'); for (let k = 1; k <= 35; k++) if (k % 3) ins([k, k + 1], 18, 'Split');
    for (let k = 1; k <= 34; k += 3) ins([k, k + 1, k + 2], 12, 'Street'); for (let k = 1; k <= 32; k++) if (k % 3) ins([k, k + 1, k + 3, k + 4], 9, 'Corner'); for (let k = 1; k <= 31; k += 3) ins([k, k + 1, k + 2, k + 3, k + 4, k + 5], 6, 'Six line');
    if (dbl) { ins([0, 1], 18, 'Split'); ins([0, 2], 18, 'Split'); ins([37, 2], 18, 'Split'); ins([37, 3], 18, 'Split'); ins([0, 37], 18, 'Split'); ins([0, 1, 2], 12, 'Trio'); ins([0, 37, 2], 12, 'Trio'); ins([37, 2, 3], 12, 'Trio'); ins([0, 37, 1, 2, 3], 7, 'Top line'); }
    else { ins([0, 1], 18, 'Split'); ins([0, 2], 18, 'Split'); ins([0, 3], 18, 'Split'); ins([0, 1, 2], 12, 'Trio'); ins([0, 2, 3], 12, 'Trio'); ins([0, 1, 2, 3], 9, 'First four'); }
    const out = (k, ns, ret, nm) => { m[k] = { n: ns, ret, nm, even: ret === 2 }; };
    out('red', RED, 2, 'Red'); out('black', R.filter(x => !RED.includes(x)), 2, 'Black'); out('odd', R.filter(x => x % 2), 2, 'Odd'); out('even', R.filter(x => !(x % 2)), 2, 'Even'); out('low', R.slice(0, 18), 2, '1 to 18'); out('high', R.slice(18), 2, '19 to 36');
    out('d1', R.slice(0, 12), 3, '1st dozen'); out('d2', R.slice(12, 24), 3, '2nd dozen'); out('d3', R.slice(24), 3, '3rd dozen'); out('c1', R.filter(x => x % 3 === 1), 3, 'Column 1'); out('c2', R.filter(x => x % 3 === 2), 3, 'Column 2'); out('c3', R.filter(x => x % 3 === 0), 3, 'Column 3');
    for (const v of Object.values(m)) v.set = new Set(v.n); return m; }; return { RED, s: mk(false), d: mk(true) }; })();
// what a layout pays on one result (la partage: half back on even-money bets when a zero comes up)
function ncRlPay(L, bets, k, part) { let p = 0; const zero = k === 0 || k === 37; for (const [key, a] of bets) { const D = L[key]; if (D.set.has(k)) p += a * D.ret; else if (zero && part && D.even) p += Math.floor(a / 2); } return p; }
function ncPlay(me, c, b) { const n = S.docs['nations/' + me.id]; if (!n) return { err: 'Found a nation first.' }; const H0 = S.ncas.hands[me.id], mid = String(b.g) === 'bj' && String(b.op2) !== 'deal' && H0 && H0.c === c.u; /* a hand already dealt can always be finished */ const why = mid ? null : ncBlocked(c, me.id); if (why) return { err: why };
  const g = String(b.g || ''), op = String(b.op2 || ''), now = Date.now(); if (!NC.games[g] || !c.g[g].on) return { err: 'That game is not open here.' }; const x = ncX(c), hi = !b.comp && ncHr(c, Math.floor(+b.bet || 0)), r = ncRules(c, g, hi), cash = n.cash || 0;
  const stake = (mult, bet) => { if (b.comp) { const cp = x.comps[me.id]; if (!cp) return { err: 'You have no free bet waiting at this casino.' }; const mx0 = ncMaxBet(c, g, null, mult, me.id); if (cp.amt > mx0) return { err: `Your ${WP.moneyS(cp.amt)} free bet is too big for that bet right now. Try a bet with a smaller top prize.` }; delete x.comps[me.id]; return { bet: cp.amt, comp: 1 }; }
    bet = Math.floor(+bet); if (!(bet >= r.min)) return { err: `The minimum bet here is ${WP.moneyS(r.min)}.` }; const mx = ncMaxBet(c, g, n, mult, me.id); if (bet > mx) return { err: mx < r.min ? 'This casino cannot cover a bet that size right now.' : `The most this casino can take on that bet is ${WP.moneyS(mx)}.` }; if (bet > cash) return { err: 'You do not have that much in your treasury.' };
    core.finSync(null, n); n.cash -= bet; core.finSync(null, n, 'casino'); return { bet }; };
  if (g === 'bj') { const H = S.ncas.hands[me.id] && ncBjN(S.ncas.hands[me.id]), out = h => ({ hand: ncHandView(h, !!h.done), msg: h.done ? h.extra : '' }), more = (amt, why) => { if (!ncBjCover(c, me.id, H, amt)) return `The house cannot cover ${why} right now: its vault is too low for that much on one hand.`; if ((n.cash || 0) < amt) return `Not enough in your treasury to ${why}.`; core.finSync(null, n); n.cash -= amt; core.finSync(null, n, 'casino'); return null; };
    if (op === 'deal') { if (H) return { err: H.c === c.u ? 'Finish your hand first.' : 'You have a hand open at another casino.' }; const s = stake(4, b.bet); if (s.err) return s;
      const h = { c: c.u, bet: s.bet, comp: s.comp ? 1 : 0, hr: hi ? 1 : 0, hands: [{ p: [ncCard(), ncCard()], bet: s.bet }], cur: 0, d: [ncCard(), ncCard()], rules: r, t: now, dealer: c.dealers[ncRnd(c.dealers.length)] }; S.ncas.hands[me.id] = h;
      if (h.d[0].v === 1 && !h.comp) { h.ins = 'offer'; h.em = ncVal(h.hands[0].p) === 21; return out(h); } /* dealer shows an ace: insurance (or even money) is offered before the peek */
      ncBjPeek(c, me.id, n, h); return out(h); }
    if (!H || H.c !== c.u) return { err: 'Deal a hand first.' };
    if (op === 'ins') { if (H.ins !== 'offer') return { err: 'Insurance is not on offer now.' }; const yes = !!b.v; H.ins = null; const X = H.hands[0];
      if (H.em) { if (yes) { X.res = 'evenmoney'; X.pay = X.bet * 2; X.done = 1; H.dealerDone = 1; return out(ncBjSettle(c, me.id, n, H, 0)); } ncBjPeek(c, me.id, n, H); return out(H); }
      if (yes) { const amt = Math.floor(X.bet / 2), e = more(amt, 'take insurance'); if (e) { H.ins = 'offer'; return { err: e }; } H.insAmt = amt; }
      ncBjPeek(c, me.id, n, H); return out(H); }
    if (H.ins === 'offer') return { err: H.em ? 'Take even money or decline it first.' : 'Take insurance or decline it first.' };
    const V = ncHandView(H), X = H.hands[H.cur]; if (!X) return { err: 'That hand is finished.' };
    if (op === 'hit') { X.p.push(ncCard()); if (ncVal(X.p) >= 21) { X.done = 1; X.res = ncVal(X.p) > 21 ? 'bust' : 'stand'; H.cur++; ncBjNext(c, me.id, n, H); } return out(H); }
    if (op === 'stand') { X.done = 1; X.res = 'stand'; H.cur++; ncBjNext(c, me.id, n, H); return out(H); }
    if (op === 'dbl') { if (!V.canDbl) return { err: H.comp ? 'A free bet cannot be doubled.' : H.rules.dbl === '911' ? 'This casino only lets you double on 9, 10 or 11.' : 'You can only double on your first two cards.' }; const e = more(X.bet, 'double'); if (e) return { err: e };
      X.bet *= 2; X.dbl = 1; X.p.push(ncCard()); X.done = 1; X.res = ncVal(X.p) > 21 ? 'bust' : 'stand'; H.cur++; ncBjNext(c, me.id, n, H); return out(H); }
    if (op === 'split') { if (!V.canSplit) return { err: H.comp ? 'A free bet cannot be split.' : H.hands.length >= 4 ? 'You can split into four hands at most.' : 'You can only split two cards of the same value.' }; const e = more(X.bet, 'split'); if (e) return { err: e };
      const aces = X.p[0].v === 1, Y = { p: [X.p.pop()], bet: X.bet, aces: aces ? 1 : 0 }; X.aces = aces ? 1 : 0; H.hands.splice(H.cur + 1, 0, Y); H.split = 1;
      if (aces) { for (const Z of [X, Y]) { Z.p.push(ncCard()); Z.done = 1; Z.res = 'stand'; } H.cur += 2; } ncBjNext(c, me.id, n, H); return out(H); }
    if (op === 'sur') { if (!V.canSur) return { err: 'Surrender is not allowed here.' }; X.res = 'surrender'; X.done = 1; H.dealerDone = 1; return out(ncBjSettle(c, me.id, n, H, 0)); }
    return { err: 'Unknown move.' }; }
  if (g === 'rl') { const dbl = r.zero === 'double', L = dbl ? NCRL.d : NCRL.s; let B = b.bets && typeof b.bets === 'object' && !Array.isArray(b.bets) ? b.bets : null;
    if (!B) { const bt = String(b.bet2 || ''), m = /^n:(\d{1,2})$/.exec(bt); B = { [m ? 'i:' + (+m[1]) : bt]: b.bet }; } /* the old one-bet form */
    const ks = Object.keys(B); if (!ks.length) return { err: 'Place a bet on the table first.' }; if (ks.length > 80) return { err: 'That is too many bets for one spin.' }; if (b.comp && ks.length !== 1) return { err: 'A free bet goes on one spot. Clear the table and place one chip.' };
    for (const k of ks) if (!L[k]) return { err: 'One of those bets is not on this table.' };
    let bets, tot; if (b.comp) { const cp = x.comps[me.id]; if (!cp) return { err: 'You have no free bet waiting at this casino.' }; bets = [[ks[0], cp.amt]]; tot = cp.amt; }
    else { bets = []; tot = 0; for (const k of ks) { const a = Math.floor(+B[k]); if (!(a >= r.min)) return { err: `Each bet must be at least ${WP.moneyS(r.min)}.` }; if (a > r.max) return { err: `The most on any one bet here is ${WP.moneyS(r.max)}.` }; bets.push([k, a]); tot += a; } }
    const hi2 = !b.comp && ncHr(c, tot), r2 = ncRules(c, 'rl', hi2), outs = dbl ? 38 : 37; let worst = 0; for (let k = 0; k < outs; k++) worst = Math.max(worst, ncRlPay(L, bets, k === 37 ? 37 : k, r2.part));
    const cap = Math.floor(c.vault * ncCover(c, me.id)); if (worst > cap) return { err: `The house cannot cover that layout. The most it could have to pay is ${WP.moneyS(worst)}, and ${c.name} can pay at most ${WP.moneyS(cap)} on one spin.` };
    if (!b.comp && tot > cash) return { err: 'You do not have that much in your treasury.' };
    if (b.comp) delete x.comps[me.id]; else { core.finSync(null, n); n.cash -= tot; core.finSync(null, n, 'casino'); }
    const k = ncRnd(outs), z = k === 37 ? '00' : String(k), zero = k === 0 || k === 37, red = NCRL.RED.includes(k), col = zero ? 'g' : red ? 'r' : 'b', pay = ncRlPay(L, bets, k, r2.part), wins = bets.filter(([key]) => L[key].set.has(k)).map(([key]) => key), part = zero && r2.part && bets.some(([key]) => L[key].even);
    { const xx = ncX(c); xx.rlh = [{ n: z, c: col, t: now }, ...(xx.rlh || [])].slice(0, 30); }
    const R = ncSettle(c, me.id, n, 'rl', tot, pay, `${z} ${zero ? 'green' : red ? 'red' : 'black'} · ${bets.length} bet${bets.length > 1 ? 's' : ''}`, b.comp ? 1 : 0);
    return { hr: hi2, spin: { n: z, col, pay, net: R.net, part, wins, bet: tot }, msg: R.extra }; }
  if (g === 'sl') { const K = ncSlotK(c, hi), top = 60 * K, s = stake(top, b.bet); if (s.err) return s; const T = NCS.w.reduce((a, b2) => a + b2, 0), spin = () => { let x = ncRnd(T); for (let i = 0; i < 6; i++) { if (x < NCS.w[i]) return i; x -= NCS.w[i]; } return 0; };
    const R3 = [spin(), spin(), spin()], three = R3[0] === R3[1] && R3[1] === R3[2], two = !three && R3[0] === R3[1], mult = three ? NCS.p3[R3[0]] * K : two ? NCS.p2[R3[0]] * K : 0; let pay = Math.floor(s.bet * mult), jp = 0;
    const cut = Math.floor(s.bet * NC.jpCut); c.pr.jp = (c.pr.jp || 0) + cut; c.vault -= cut; if (three && R3[0] === 5 && c.pr.jp > 0) { jp = c.pr.jp; c.pr.jp = 0; pay += jp; c.vault += jp; }
    const R = ncSettle(c, me.id, n, 'sl', s.bet, pay, R3.map(i => NC.themes[c.theme][3][i]).join(''), s.comp);
    if (jp) { ncLog(c, 'jp', `${n.name} hit the progressive jackpot: ${WP.moneyS(jp)}!`); ncQuiet(`💎 JACKPOT at ${c.name}! ${n.name} hit the progressive jackpot and won ${WP.moneyS(jp)}.`); addNote(c.u, 'economy', `💎 ${n.name} hit the jackpot at ${c.name}: ${WP.moneyS(jp)} paid from the jackpot pot.`); }
    return { hr: hi, reels: R3, mult: Math.round(mult * 100) / 100, pay, net: R.net, jp, msg: R.extra }; }
  if (g === 'dc') { const ch = Math.max(.02, Math.min(.95, Math.round((+b.chance || .5) * 100) / 100)), mult = (1 - r.edge) / ch, s = stake(mult, b.bet); if (s.err) return s; const roll = ncRnd(10000) / 100, win = roll < ch * 100, pay = win ? Math.floor(s.bet * mult) : 0;
    const R = ncSettle(c, me.id, n, 'dc', s.bet, pay, `rolled ${roll.toFixed(2)} (under ${Math.round(ch * 100)} to win)`, s.comp); return { hr: hi, roll, win, mult: Math.round(mult * 1000) / 1000, pay, net: R.net, msg: R.extra }; }
  return { err: 'Unknown game.' }; }
// ---------- Dec 12 (owner): casino upgrades: loyalty tiers, expansion levels, high-roller room, tournaments, comps, shares, guest book, tourism, daily report
const NCX = { tiers: [['Bronze', 1e8, '🥉'], ['Silver', 1e9, '🥈'], ['Gold', 1e10, '🥇'], ['Diamond', 5e10, '💎']], tierCbMax: .01, tierBetMax: .5,
  lvl: [['Parlour', 0, 4, 0], ['Club', 5e9, 6, .005], ['Casino', 15e9, 8, .01], ['Grand Casino', 4e10, 12, .015], ['Resort', 1e11, 16, .025]], lvlUp: 5e7, // name, price, décor slots, extra payout share
  hr: { vault: 5e10, min: [5e7, 5e9] }, tour: { prize: [1e8, 1e11], hrs: [1, 24], split: [.5, .3, .2] }, comp: { amt: [1e6, 1e9], days: 7, max: 20 },
  sh: { max: 49, per: 20, price: [1e7, 1e10], back: .9 }, gb: { plays: 5, len: 140, keep: 60 }, tourism: { per: .005, max: .05 },
  gn: { bj: 'Blackjack', rl: 'Roulette', sl: 'House slot', dc: 'Dice', slots: 'Slot machines', bac: 'Baccarat', craps: 'Craps', vp: 'Video Poker', crash: 'Crash', any: 'Every game' } };
Object.assign(NC.decor, { valet: ['Valet parking', 2e8, '🚗'], garden: ['Palm garden', 2.5e8, '🌴'], steak: ['Steakhouse', 3e8, '🥩'], spa: ['Day spa', 4.5e8, '💆'], theatre: ['Showroom theatre', 5e8, '🎭'], sky: ['Sky bar', 5.5e8, '🍸'], gvault: ['Glass vault display', 7e8, '🏦'], heli: ['Helipad', 8e8, '🚁'] });
const ncX = c => { if (!(c.x && typeof c.x === 'object')) c.x = { lvl: c.decor.length > 6 ? 2 : c.decor.length > 4 ? 1 : 0 }; /* casinos opened before levels existed start at the class their décor already fills */ const x = c.x; x.lvl = Math.max(0, Math.min(NCX.lvl.length - 1, x.lvl | 0)); x.tcb = Array.isArray(x.tcb) ? x.tcb : [0, 0, 0, 0]; x.tbet = Array.isArray(x.tbet) ? x.tbet : [0, 0, 0, 0];
  x.hr = x.hr || { on: 0, min: 5e8 }; x.comps = x.comps || {}; x.gb = x.gb || []; x.sh = x.sh || { offer: 0, price: 1e9, held: {} }; x.reps = x.reps || []; x.tourH = x.tourH || []; return x; };
const ncTier = (c, u) => { const v = u && c.vis[u], w = v ? v.w || 0 : 0; let t = -1; for (let i = 0; i < NCX.tiers.length; i++) if (w >= NCX.tiers[i][1]) t = i; return t; };
const ncBetK = (c, u) => { const t = ncTier(c, u); return 1 + (t >= 0 ? ncX(c).tbet[t] || 0 : 0); };
const ncHr = (c, bet) => { const h = ncX(c).hr; return !!(h.on && c.vault >= NCX.hr.vault && bet >= h.min); };
const ncIssued = c => Object.values(ncX(c).sh.held).reduce((t, h) => t + (h.n || 0), 0);
const ncStars = c => { const g = ncX(c).gb; return g.length ? { n: g.length, avg: Math.round(g.reduce((t, r) => t + r.s, 0) / g.length * 10) / 10 } : { n: 0, avg: 0 }; };
const ncV7 = (c, now) => Object.values(c.vis).filter(v => now - v.t < 7 * 864e5).length;
const ncTourism = c => ncOpenNow(c) ? Math.min(NCX.tourism.max, NCX.tourism.per * ncV7(c, Date.now())) : 0;
var ncTourC = null, ncTourT = 0; function ncTourExt() { try { const now = Date.now(); if (ncTourC && now - ncTourT < 60e3) return ncTourC; const m = {}; if (ncOn()) for (const c of Object.values(S.ncas.c)) { const t = ncTourism(c); if (t > 0) m[c.h] = t; } ncTourT = now; return (ncTourC = m); } catch (e) { return null; } } // (a function, not a const: the world can be built before this part of the file has run)
const ncPay = (u, d) => ncOwnerMoney(u, d); // add to (or take from) any nation's treasury
// per-day figures for the report and the leaderboard, and the tournament score
function ncDayStat(c, u, name, gk, net, now) { const dk = new Date(now).toISOString().slice(0, 10), D = c.s.days[dk] = c.s.days[dk] || { w: 0, net: 0, p: 0, v: [] };
  if (net > 0) { D.paid = (D.paid || 0) + net; if (!D.bw || net > D.bw.w) D.bw = { n: name, w: net, g: gk }; } D.g = D.g || {}; D.g[gk] = (D.g[gk] || 0) - net;
  const T = ncX(c).tour; if (T && now < T.end && (T.g === 'any' || T.g === gk)) { T.sc[u] = (T.sc[u] || 0) + net; T.nm[u] = name; } }
function ncTourEnd(c) { const x = ncX(c), T = x.tour; if (!T) return; const rank = Object.entries(T.sc).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3); let paid = 0; const win = [];
  rank.forEach(([u, sc], i) => { const amt = Math.floor(T.pot * NCX.tour.split[i]); if (amt > 0 && ncPay(u, amt)) { paid += amt; win.push({ name: T.nm[u] || 'A nation', sc, amt }); addNote(u, 'economy', `🏆 You finished ${['1st', '2nd', '3rd'][i]} in the ${NCX.gn[T.g]} tournament at ${c.name} and won ${WP.moneyS(amt)}.`); } });
  c.vault += T.pot - paid; x.tourH.unshift({ g: T.g, pot: T.pot, end: T.end, win }); x.tourH = x.tourH.slice(0, 5); x.tour = null;
  ncLog(c, 'promo', win.length ? `Tournament over: ${win.map((w, i) => `${i + 1}. ${w.name} (${WP.moneyS(w.amt)})`).join(', ')}.${T.pot - paid > 0 ? ` ${WP.moneyS(T.pot - paid)} unclaimed went back to the vault.` : ''}` : `Tournament over: nobody finished ahead, so the ${WP.moneyS(T.pot)} prize went back to the vault.`);
  addNote(c.u, 'economy', `🏆 ${c.name}: your ${NCX.gn[T.g]} tournament has ended. ${win.length ? 'Winners: ' + win.map(w => `${w.name} ${WP.moneyS(w.amt)}`).join(', ') + '.' : 'Nobody finished ahead, so the prize went back to the vault.'}`); }
// yesterday's report for every owner, with dividends for shareholders
function ncDaily(now) { const dk = new Date(now - 864e5).toISOString().slice(0, 10), dayStart = Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z'); let any = false;
  for (const c of Object.values(S.ncas.c)) { const x = ncX(c); if (x.repD === dk) continue; x.repD = dk; any = true; if (c.t >= dayStart) continue; /* opened today: nothing to report yet */
    const D = c.s.days[dk] || { w: 0, net: 0, p: 0, v: [] }, up = ncUpkeepD(c), profit = (D.net || 0) - up, best = Object.entries(D.g || {}).sort((a, b) => b[1] - a[1])[0]; let div = 0;
    if (profit > 0) for (const [u, h] of Object.entries(x.sh.held)) { const amt = Math.floor(profit * (h.n || 0) / 100); if (amt > 0 && c.vault - amt >= NC.minVault && ncPay(u, amt)) { c.vault -= amt; div += amt; h.div = (h.div || 0) + amt; addNote(u, 'economy', `💼 Dividend: ${c.name} made ${WP.moneyS(profit)} yesterday. Your ${h.n} share${h.n > 1 ? 's' : ''} paid ${WP.moneyS(amt)}.`); } }
    const R = { d: dk, v: (D.v || []).length, w: D.w || 0, net: D.net || 0, p: D.p || 0, up, paid: D.paid || 0, bw: D.bw || null, best: best && best[1] > 0 ? { g: best[0], net: best[1] } : null, div, vault: c.vault }; x.reps.unshift(R); x.reps = x.reps.slice(0, 14);
    addNote(c.u, 'economy', `📊 ${c.name}, daily report for ${dk}: ${R.v} visitor${R.v === 1 ? '' : 's'}, ${R.p} bets, ${WP.moneyS(R.w)} wagered. Tables ${R.net >= 0 ? 'won' : 'lost'} ${WP.moneyS(Math.abs(R.net))}; upkeep ${WP.moneyS(up)}; ${profit >= 0 ? 'profit' : 'loss'} ${WP.moneyS(Math.abs(profit))}.${R.bw ? ` Biggest winner: ${R.bw.n} (${WP.moneyS(R.bw.w)} at ${NCX.gn[R.bw.g] || R.bw.g}).` : ''}${R.best ? ` Best earner: ${NCX.gn[R.best.g] || R.best.g} (${WP.moneyS(R.best.net)}).` : ''}${div ? ` Dividends paid to shareholders: ${WP.moneyS(div)}.` : ''} Vault: ${WP.moneyS(c.vault)}.`); }
  return any; }
// every minute: tournaments that have ended, comps that have expired, the daily report
function ncTick() { try { if (!S.ncas || !S.ncas.c) return; const now = Date.now(); let any = false;
  for (const c of Object.values(S.ncas.c)) { const x = ncX(c); if (x.tour && now >= x.tour.end) { ncTourEnd(c); any = true; }
    for (const [u, cp] of Object.entries(x.comps)) if (now > cp.exp) { c.vault += cp.amt; c.s.net += cp.amt; delete x.comps[u]; any = true; } }
  if (ncDaily(now)) any = true; if (any) { persist(); ncPush(); } } catch (e) { logErr('ncTick: ' + (e.stack || e)); } }
setInterval(ncTick, 60e3).unref();
// the leaderboard at the top of the Casinos page (this week)
function ncBoard() { const now = Date.now(), wk = new Date(now - 7 * 864e5).toISOString().slice(0, 10), L = Object.values(S.ncas.c).filter(c => !ncX(c).lapsed), row = (c, v) => ({ u: c.u, name: c.name, col: c.col, v }), top = (f, min) => L.map(c => row(c, f(c))).filter(r => r.v > (min || 0)).sort((a, b) => b.v - a.v).slice(0, 3);
  const wkSum = (c, k) => Object.entries(c.s.days).reduce((t, [d, D]) => d >= wk ? t + (D[k] || 0) : t, 0);
  return { visited: top(c => ncV7(c, now)), vault: top(c => Math.floor(c.vault)), paid: top(c => wkSum(c, 'paid')), bigwin: L.map(c => { const b = c.s.big.filter(b2 => now - b2.t < 7 * 864e5).sort((a, b2) => b2.win - a.win)[0]; return b ? { u: c.u, name: c.name, col: c.col, v: b.win, who: b.name } : null; }).filter(Boolean).sort((a, b) => b.v - a.v).slice(0, 3) }; }
// Dec 12 (owner): players can see when a casino changes its odds. Every change is posted in the casino chat, kept in the casino's odds history,
// and pushed to anyone at the tables so their screen updates and shows a notice.
function ncOddsNote(c, g, G0, e0) { const G = c.g[g], e1 = ncEdge(c, g), M = WP.moneyS, d = [], pct = e => ((1 - e) * 100).toFixed(1) + '%';
  if (!!G0.on !== !!G.on) d.push(G.on ? 'is now open' : 'is now closed');
  if (G.on && Math.abs(e1 - e0) >= .0004) d.push(`return to player ${pct(e0)} → ${pct(e1)}`);
  if (g === 'bj') { if (G0.pay !== G.pay) d.push(`blackjack now pays ${G.pay}`); if (G0.s17 !== G.s17) d.push(`dealer now ${G.s17 ? 'stands' : 'hits'} on soft 17`); if (G0.dbl !== G.dbl) d.push(G.dbl === 'any' ? 'double on any two cards' : 'double only on 9, 10 or 11'); if (G0.sur !== G.sur) d.push(G.sur ? 'surrender allowed' : 'no surrender'); }
  if (g === 'rl') { if (G0.zero !== G.zero) d.push(G.zero === 'double' ? 'now an American wheel (0 and 00)' : 'now a European wheel (single 0)'); if (G0.part !== G.part) d.push(G.part ? 'la partage on' : 'la partage off'); }
  if (G0.min !== G.min) d.push(`minimum bet ${M(G0.min)} → ${M(G.min)}`); if (G0.max !== G.max) d.push(`maximum bet ${M(G0.max)} → ${M(G.max)}`);
  if (!d.length) return; const x = ncX(c), worse = e1 > e0 + .0004, better = e1 < e0 - .0004, ev = { t: Date.now(), g, from: +((1 - e0) * 100).toFixed(1), to: +((1 - e1) * 100).toFixed(1), d: d.join(' · '), dir: worse ? 'down' : better ? 'up' : 'same' };
  x.odds = [ev, ...(x.odds || [])].slice(0, 20);
  ncSay(c, `House rules ${worse ? 'lowered' : better ? 'raised' : 'changed'}: ${NC.games[g]} ${ev.d}.`, 'odds');
  const now = Date.now(), V = NCVIEW[c.u] || {}; for (const [u, t] of Object.entries(V)) if (now - t < 5 * 60e3 && u !== c.u) { try { sendTo(u, 'ncodds', { c: c.u, ...ev, gn: NC.games[g] }); } catch (e) {} } }
// the owner's controls
function ncSet(me, c, b) { const n = S.docs['nations/' + me.id], k = String(b.k || ''), v = b.v, bad = m => ({ err: m }), num = (x, lo, hi) => { x = +x; return Number.isFinite(x) && x >= lo && x <= hi ? x : null; };
  if (k === 'name' || k === 'slogan') { const t = ncTxt(v, k === 'name' ? NC.nameMax : NC.sloganMax); if (k === 'name' && t.length < 3) return bad('The name needs at least 3 characters.'); if (t && MOD.isProfane(t)) return bad('Please choose different wording.'); c[k] = t; return { msg: 'Saved.' }; }
  if (k === 'theme') { if (!NC.themes[v]) return bad('Choose one of the themes.'); c.theme = v; c.col = NC.themes[v][1]; return { msg: `Your casino is now themed ${NC.themes[v][0]}.` }; }
  if (k === 'open') { c.open = !!v; ncLog(c, 'own', c.open ? 'The doors opened.' : 'The doors closed.'); return { msg: c.open ? 'The doors are open.' : 'The doors are closed. Players cannot bet until you open them again.' }; }
  if (k === 'game') { const g = String(b.g || ''), G = c.g[g]; if (!G) return bad('Unknown game.'); const o = v || {}, G0 = { ...G }, e0 = ncEdge(c, g);
    if (o.on != null) G.on = o.on ? 1 : 0; if (o.min != null) { const x = num(o.min, 1e4, 1e10); if (x == null) return bad('Minimum bet: $10K to $10B.'); G.min = Math.floor(x); } if (o.max != null) { const x = num(o.max, 1e5, 5e10); if (x == null) return bad('Maximum bet: $100K to $50B.'); G.max = Math.floor(x); } if (G.max < G.min) return bad('The maximum bet must be at least the minimum.');
    if (g === 'bj') { if (o.pay != null) { if (!['3:2', '6:5'].includes(o.pay)) return bad('Blackjack pays 3:2 or 6:5.'); G.pay = o.pay; } if (o.s17 != null) G.s17 = o.s17 ? 1 : 0; if (o.dbl != null) { if (!['any', '911'].includes(o.dbl)) return bad('Bad double rule.'); G.dbl = o.dbl; } if (o.sur != null) G.sur = o.sur ? 1 : 0; }
    if (g === 'rl') { if (o.zero != null) { if (!['single', 'double'].includes(o.zero)) return bad('Bad wheel.'); G.zero = o.zero; } if (o.part != null) G.part = o.part ? 1 : 0; }
    if (g === 'sl' && o.rtp != null) { const x = num(o.rtp, NC.rtp[0], NC.rtp[1]); if (x == null) return bad(`Slots return between ${NC.rtp[0] * 100}% and ${NC.rtp[1] * 100}%.`); G.rtp = Math.round(x * 1000) / 1000; }
    if (g === 'dc' && o.edge != null) { const x = num(o.edge, NC.dEdge[0], NC.dEdge[1]); if (x == null) return bad(`Dice house edge between ${NC.dEdge[0] * 100}% and ${NC.dEdge[1] * 100}%.`); G.edge = Math.round(x * 1000) / 1000; }
    ncOddsNote(c, g, G0, e0); return { msg: `${NC.games[g]} rules saved. Players see a return of ${((1 - ncEdge(c, g)) * 100).toFixed(1)}%.` }; }
  if (k === 'staff') { const r = String(b.r || ''), lv = Math.floor(+v); if (!['pit', 'sec', 'host'].includes(r) || !(lv >= 0 && lv <= 3)) return bad('Bad staff level.'); c.st[r] = lv; ncLog(c, 'own', `${({ pit: 'Pit boss', sec: 'Security', host: 'VIP host' })[r]} set to level ${lv}.`); return { msg: 'Staff updated. Salaries come out of the vault every hour.' }; }
  if (k === 'decor') { const d = NC.decor[v]; if (!d) return bad('Unknown décor.'); if (c.decor.includes(v)) return bad('You already have that.'); { const L = NCX.lvl[ncX(c).lvl]; if (c.decor.length >= L[2]) return bad(`A ${L[0]} has room for ${L[2]} décor pieces. Expand the building to add more.`); } if (c.vault - d[1] < NC.minVault) return bad(`That costs ${WP.moneyS(d[1])} from the vault, and the vault must keep at least ${WP.moneyS(NC.minVault)}.`); c.vault -= d[1]; c.decor.push(v); ncLog(c, 'own', `Installed: ${d[0]} (${WP.moneyS(d[1])}).`); return { msg: `${d[2]} ${d[0]} installed.` }; }
  if (k === 'cb') { const x = num(v, 0, NC.cbMax); if (x == null) return bad(`Cashback from 0% to ${NC.cbMax * 100}%.`); c.pr.cb = Math.round(x * 1000) / 1000; return { msg: 'Cashback saved.' }; }
  if (k === 'fbi') { c.pr.fbi = v && v.on ? 1 : 0; if (v && v.cap != null) { const x = num(v.cap, 1e6, NC.fbiMax); if (x == null) return bad(`Insurance cap from $1M to ${WP.moneyS(NC.fbiMax)}.`); c.pr.fbiCap = Math.floor(x); } return { msg: 'First-bet insurance saved.' }; }
  if (k === 'drinks') { c.pr.drinks = v ? 1 : 0; return { msg: v ? 'Complimentary drinks are flowing.' : 'Drinks are no longer free.' }; }
  if (k === 'hh') { const g = String(b.g || ''), hrs = Math.floor(+v); if (!c.g[g] || !c.g[g].on) return bad('Choose a game that is open.'); if (!(hrs >= NC.hhH[0] && hrs <= NC.hhH[1])) return bad('A happy hour lasts 1 to 3 hours.'); if (c.pr.hhAt && Date.now() - c.pr.hhAt < NC.hhGap * HOUR) return bad(`You can start a happy hour once every ${NC.hhGap} hours.`);
    c.pr.hh = { g, until: Date.now() + hrs * HOUR }; c.pr.hhAt = Date.now(); ncLog(c, 'promo', `Happy hour on ${NC.games[g]} for ${hrs} hour${hrs > 1 ? 's' : ''}.`);
    ncQuiet(`🍸 HAPPY HOUR at ${c.name} (${n ? n.name : 'a nation'}'s casino): better ${NC.games[g]} odds for ${hrs} hour${hrs > 1 ? 's' : ''}! Find it on the Casinos page.`); ncPush(); return { msg: 'Happy hour started. It shows on your casino\'s card and is announced in your casino chat.' }; }
  if (k === 'jp') { const x = num(v, 1e6, 1e12); if (x == null) return bad('Seed between $1M and $1T.'); if (c.vault - x < NC.minVault) return bad(`The vault must keep at least ${WP.moneyS(NC.minVault)}.`); c.vault -= x; c.pr.jp = (c.pr.jp || 0) + Math.floor(x); ncLog(c, 'promo', `Seeded the progressive jackpot with ${WP.moneyS(x)}.`); return { msg: `The jackpot is now ${WP.moneyS(c.pr.jp)}.` }; }
  if (k === 'deposit' || k === 'withdraw') { const x = Math.floor(+v); if (!(x >= 1e6)) return bad('Enter at least $1M.'); if (k === 'deposit') { if ((n.cash || 0) < x) return bad('Your treasury does not have that much.'); ncOwnerMoney(me.id, -x); c.vault += x; ncLog(c, 'own', `Deposited ${WP.moneyS(x)} into the vault.`); return { msg: `${WP.moneyS(x)} moved into the vault.` }; }
    if (S.ncas.hands && Object.values(S.ncas.hands).some(h => h.c === c.u)) return bad('Wait until the hands in play are finished.'); if (x > c.vault) return bad('The vault does not hold that much.'); if (!ncX(c).lapsed && c.vault - x < NC.minVault) return bad(`The vault must keep at least ${WP.moneyS(NC.minVault)} while the casino is licensed. To take everything out, close the casino.`); c.vault -= x; ncOwnerMoney(me.id, x); ncLog(c, 'own', `Withdrew ${WP.moneyS(x)} to the treasury.`); return { msg: `${WP.moneyS(x)} moved to your treasury.` }; }
  if (k === 'mute') { const x = ncX(c), to = String(b.to || ''), hrs = Math.floor(+v); x.mute = x.mute || {}; if (to === c.u) return bad('You cannot mute yourself.'); if (!(hrs >= 0 && hrs <= 168)) return bad('Mute for 0 to 168 hours.'); const nm = (S.docs['nations/' + to] || {}).name || 'That nation';
    if (!hrs) { delete x.mute[to]; return { msg: `${nm} can talk in your casino again.` }; } x.mute[to] = Date.now() + hrs * HOUR; ncLog(c, 'own', `Muted ${nm} in the casino chat for ${hrs} hour${hrs > 1 ? 's' : ''}.`); return { msg: `${nm} is muted in your casino chat for ${hrs} hour${hrs > 1 ? 's' : ''}.` }; }
  if (k === 'chatdel') { const x = ncX(c), id = String(b.id || ''), before = (x.chat || []).length; x.chat = (x.chat || []).filter(m => m.id !== id); if (x.chat.length === before) return bad('That message is already gone.'); ncChatPush(c); return { msg: 'Message removed.' }; }
  if (k === 'reinstate') { const x = ncX(c); if (!x.lapsed) return bad('Your licence is in good standing.'); const fee = ncReFee(), dep = Math.max(0, Math.floor(+v || 0)), need = Math.max(0, Math.ceil(NC.minVault - c.vault));
    if (dep < need) return bad(`Restock the vault with at least ${WP.moneyS(need)} so it holds ${WP.moneyS(NC.minVault)}.`); if ((n.cash || 0) < fee + dep) return bad(`You need ${WP.moneyS(fee + dep)}: the ${WP.moneyS(fee)} reinstatement fee and ${WP.moneyS(dep)} for the vault.`);
    ncOwnerMoney(me.id, -(fee + dep)); c.vault += dep; delete x.lapsed; x.reinst = (x.reinst || 0) + 1; ncSay(c, `${c.name} is open again. Welcome back!`); ncLog(c, 'own', `Licence reinstated: paid the city ${WP.moneyS(fee)} and restocked the vault with ${WP.moneyS(dep)}.`); audit(n.name, 'Reinstated a casino licence', c.name, WP.moneyS(fee)); ncPush();
    return { msg: `${c.name} is licensed again and back on the Casinos page. The city's fee was ${WP.moneyS(fee)}.` }; }
  if (k === 'risk') { ncX(c).risk = v ? 1 : 0; ncLog(c, 'own', v ? 'Own-risk betting switched on: bets are limited only by your own maximums and what the vault can pay.' : 'Own-risk betting switched off: the payout share limit is back.'); return { msg: v ? 'Own-risk betting is on. Any bet up to your maximums is taken as long as the vault can pay it in full. One big win can empty the vault and close your tables.' : 'Own-risk betting is off. Single payouts are held to a share of the vault again.' }; }
  if (k === 'wmax') { const g = String(b.g || ''), x = num(v, 1e5, 5e10); if (!NCW.g[g]) return bad('Unknown game.'); if (x == null) return bad('Maximum bet: $100K to $50B.'); ncWSet(c, g); ncWg(c).max[g] = Math.floor(x); return { msg: `${NCW.g[g][1]}: biggest bet set to ${WP.moneyS(x)}.` }; }
  if (k === 'wgame') { const g = String(b.g || ''); if (!NCW.g[g]) return bad('Unknown game.'); ncWg(c)[g] = v ? 1 : 0; return { msg: `${NCW.g[g][1]} ${v ? 'is on the floor' : 'has been taken off the floor'}.` }; }
  if (k === 'wmach') { const m = String(b.g || ''); if (!core.CASINO.machines[m]) return bad('Unknown machine.'); const w = ncWg(c); if (v) delete w.off[m]; else w.off[m] = 1; return { msg: `${core.CASINO.machines[m].n} ${v ? 'is on the floor' : 'has been removed'}.` }; }
  { const x = ncX(c), now = Date.now();
    if (k === 'tier') { const i = Math.floor(+b.i), cb = num((v || {}).cb, 0, NCX.tierCbMax), bt = num((v || {}).bet, 0, NCX.tierBetMax); if (!(i >= 0 && i < NCX.tiers.length) || cb == null || bt == null) return bad(`Tier perks: up to ${NCX.tierCbMax * 100}% extra cashback and up to ${NCX.tierBetMax * 100}% higher bet limit.`); x.tcb[i] = Math.round(cb * 10000) / 10000; x.tbet[i] = Math.round(bt * 100) / 100; return { msg: `${NCX.tiers[i][0]} perks saved.` }; }
    if (k === 'hr') { const o = v || {}; if (o.min != null) { const m = num(o.min, NCX.hr.min[0], NCX.hr.min[1]); if (m == null) return bad(`The high-roller minimum bet runs from ${WP.moneyS(NCX.hr.min[0])} to ${WP.moneyS(NCX.hr.min[1])}.`); x.hr.min = Math.floor(m); } if (o.on != null) { if (o.on && c.vault < NCX.hr.vault) return bad(`A high-roller room needs at least ${WP.moneyS(NCX.hr.vault)} in the vault.`); x.hr.on = o.on ? 1 : 0; ncLog(c, 'own', x.hr.on ? `High-roller room opened (bets from ${WP.moneyS(x.hr.min)}).` : 'High-roller room closed.'); } return { msg: x.hr.on ? `The high-roller room is open for bets of ${WP.moneyS(x.hr.min)} or more.` : 'The high-roller room is closed.' }; }
    if (k === 'lvlup') { const nx = NCX.lvl[x.lvl + 1]; if (!nx) return bad('Your casino is already a Resort, the top level.'); if (c.vault - nx[1] < NC.minVault) return bad(`Expanding to a ${nx[0]} costs ${WP.moneyS(nx[1])} from the vault, and the vault must keep at least ${WP.moneyS(NC.minVault)}.`); c.vault -= nx[1]; x.lvl++; ncLog(c, 'own', `Expanded to a ${nx[0]} (${WP.moneyS(nx[1])}).`); return { msg: `Your casino is now a ${nx[0]}: room for ${nx[2]} décor pieces and a bigger payout share.` }; }
    if (k === 'tour') { if (x.tour) return bad('A tournament is already running.'); const o = v || {}, g = String(o.g || ''), prize = num(o.prize, NCX.tour.prize[0], NCX.tour.prize[1]), hrs = num(o.hrs, NCX.tour.hrs[0], NCX.tour.hrs[1]);
      if (g !== 'any' && !(c.g[g] && c.g[g].on) && !(NCW.g[g] && ncWg(c)[g])) return bad('Choose a game that is open on your floor.'); if (prize == null) return bad(`The prize runs from ${WP.moneyS(NCX.tour.prize[0])} to ${WP.moneyS(NCX.tour.prize[1])}.`); if (hrs == null) return bad('A tournament lasts 1 to 24 hours.'); if (c.vault - prize < NC.minVault) return bad(`The prize comes out of the vault, and the vault must keep at least ${WP.moneyS(NC.minVault)}.`);
      c.vault -= Math.floor(prize); x.tour = { g, pot: Math.floor(prize), start: now, end: now + Math.floor(hrs) * HOUR, sc: {}, nm: {} }; ncLog(c, 'promo', `Tournament started: ${NCX.gn[g]}, ${WP.moneyS(prize)} prize, ${Math.floor(hrs)} hour${hrs > 1 ? 's' : ''}.`); ncPush(); return { msg: `The tournament is on. The ${WP.moneyS(prize)} prize is set aside and will be paid to the top three when it ends.` }; }
    if (k === 'tourcancel') { const T = x.tour; if (!T) return bad('No tournament is running.'); if (Object.keys(T.sc).length) return bad('Players have already joined, so the tournament must run to the end.'); c.vault += T.pot; x.tour = null; ncLog(c, 'promo', 'Tournament cancelled before anyone played.'); ncPush(); return { msg: 'Tournament cancelled. The prize is back in the vault.' }; }
    if (k === 'comp') { const to = String(b.to || ''), amt = num(v, NCX.comp.amt[0], NCX.comp.amt[1]); if (!c.vis[to] || !S.docs['nations/' + to]) return bad('You can only send a free bet to a nation that has played here.'); if (amt == null) return bad(`A free bet runs from ${WP.moneyS(NCX.comp.amt[0])} to ${WP.moneyS(NCX.comp.amt[1])}.`); if (sharesNetwork(to, c.u)) return bad('That nation shares a connection with you.');
      if (x.comps[to]) return bad('That nation already has a free bet waiting.'); if (Object.keys(x.comps).length >= NCX.comp.max) return bad(`You can have ${NCX.comp.max} free bets outstanding at a time.`); if (c.vault - amt < NC.minVault) return bad(`The free bet comes out of the vault, and the vault must keep at least ${WP.moneyS(NC.minVault)}.`);
      c.vault -= Math.floor(amt); c.s.net -= Math.floor(amt); x.comps[to] = { amt: Math.floor(amt), exp: now + NCX.comp.days * 864e5 }; const tn = S.docs['nations/' + to].name; ncLog(c, 'promo', `Sent ${tn} a free ${WP.moneyS(amt)} bet.`); addNote(to, 'economy', `🎁 ${c.name} has given you a free ${WP.moneyS(amt)} bet. Step inside the casino within ${NCX.comp.days} days to use it: you keep whatever it wins.`); return { msg: `${tn} has been sent a free ${WP.moneyS(amt)} bet.` }; }
    if (k === 'shoffer') { const o = v || {}, nsh = Math.floor(+o.n), price = num(o.price, NCX.sh.price[0], NCX.sh.price[1]); if (!(nsh >= 0) || ncIssued(c) + nsh > NCX.sh.max) return bad(`You can sell up to ${NCX.sh.max} of the casino's 100 shares in total. ${ncIssued(c)} are already held by investors.`); if (price == null) return bad(`Price per share: ${WP.moneyS(NCX.sh.price[0])} to ${WP.moneyS(NCX.sh.price[1])}.`); x.sh.offer = nsh; x.sh.price = Math.floor(price); ncLog(c, 'own', nsh ? `Offered ${nsh} share${nsh > 1 ? 's' : ''} at ${WP.moneyS(price)} each.` : 'Share offer withdrawn.'); return { msg: nsh ? `${nsh} share${nsh > 1 ? 's are' : ' is'} on offer at ${WP.moneyS(price)} each.` : 'No shares are on offer.' }; } }
  if (k === 'dealers') { c.dealers = ncDealers(c.u + Date.now()); return { msg: 'A new shift of dealers is on the floor.' }; }
  return bad('Unknown setting.'); }
function ncClose(c, why) { for (const [u, cu] of Object.entries(S.ncas.at)) if (cu === c.u) delete S.ncas.at[u]; for (const [u, h] of Object.entries(S.ncas.hands)) if (h.c === c.u) { const n = S.docs['nations/' + u]; if (n && !h.comp) ncPlayerMoney(u, n, ncBjStaked(ncBjN(h)), null); delete S.ncas.hands[u]; } /* hands in play are returned */
  { const x = ncX(c); if (x.tour) { c.vault += x.tour.pot; x.tour = null; } for (const cp of Object.values(x.comps)) c.vault += cp.amt; x.comps = {}; /* investors get back what they paid before the owner gets the rest */ let pool = Math.max(0, c.vault + (c.pr.jp || 0)); for (const [u, h] of Object.entries(x.sh.held)) { const amt = Math.min(pool, Math.floor(h.paid || 0)); if (amt > 0 && ncPay(u, amt)) { pool -= amt; addNote(u, 'economy', `💼 ${c.name} has closed. Your ${h.n} share${h.n > 1 ? 's were' : ' was'} bought back for ${WP.moneyS(amt)}.`); } } x.sh.held = {}; c.vault = pool; c.pr.jp = 0; }
  const back = Math.max(0, Math.floor(c.vault + (c.pr.jp || 0))); if (back) ncOwnerMoney(c.u, back); delete S.ncas.c[c.u]; ncPush(); return back; }
function ncPush() { try { broadcast('ncas', Object.values(S.ncas.c).filter(c => !(c.x && c.x.lapsed)).map(c => ({ u: c.u, h: c.h, name: c.name, col: c.col, open: ncOpenNow(c) }))); } catch (e) {} }
// every few minutes: upkeep and salaries out of the vault, security incidents, stale hands, owners whose nation is gone
let ncLast = Date.now(); function ncLoop() { try { const now = Date.now(), dt = now - ncLast; if (dt < 5 * 60e3) return; ncLast = now; let any = false;
  for (const [u, h] of Object.entries(S.ncas.hands)) if (now - h.t > 15 * 60e3) { const c = S.ncas.c[h.c], n = S.docs['nations/' + u]; if (c && n) { ncBjEnd(c, u, n, h); any = true; } else { if (n && !h.comp) ncPlayerMoney(u, n, ncBjStaked(ncBjN(h)), null); delete S.ncas.hands[u]; } }
  for (const c of Object.values(S.ncas.c)) { if (ncX(c).lapsed) { c.up = now; continue; } if (c.open && c.vault < NC.minVault) { ncLapse(c); any = true; continue; } const hrs = (now - (c.up || now)) / HOUR; if (hrs <= 0) continue; c.up = now; const cost = Math.floor(ncUpkeepD(c) * hrs / 24); const wasOpen = ncOpenNow(c); c.vault = Math.max(0, c.vault - cost); any = true;
    if (wasOpen && c.vault < NC.minVault) ncLapse(c, 'Upkeep and salaries emptied the vault.');
    if (c.vault >= NC.minVault && ncOpenNow(c) && ncF() < .01 * hrs) { const loss = Math.floor(c.vault * (.003 + ncF() * .009)), caught = ncF() < NC.catchP[c.st.sec || 0], who = ['a card counter', 'a team with a hidden camera', 'a dealer on the take', 'a slot-machine cheat', 'a ring of past-posters at roulette'][ncRnd(5)];
      if (caught) ncLog(c, 'sec', `Security caught ${who} before they could cash out.`); else { c.vault -= loss; ncLog(c, 'sec', `${who[0].toUpperCase() + who.slice(1)} got away with ${WP.moneyS(loss)} from the vault.`); addNote(c.u, 'economy', `🕵 ${c.name}: ${who} got away with ${WP.moneyS(loss)}. Better security catches more of them.`); } } }
  if (any) persist(); } catch (e) { logErr('ncLoop: ' + (e.stack || e)); } }
setInterval(ncLoop, 60e3).unref();
// ---------- Dec 11 (owner): every World Casino game at nation casinos. A player takes a seat at a casino (S.ncas.at[player] = owner) and then plays the
// World Casino's own slot machines, baccarat, craps, video poker and crash there, on the same engine and with the same odds, untouched. The only difference
// is who is the house: stakes go into the casino's vault and wins come out of it. No shared jackpots, tournament or free spins at a nation casino.
const ncQuiet = () => {}; // Dec 11 (owner): only casino openings and closings go to World Chat; wins, jackpots and happy hours stay inside the casino
S.ncas.at = S.ncas.at || {};
// Dec 12: one-time repair. Until today a nation-casino bet added the money paid back to the player's casino total instead of the result (paid back minus the stake), so each player's total was too high by the stakes they placed there. Take those stakes back out.
/* Dec 12: standing-defence locks set under the old 2-hour rule become what the 15-minute rule would have set: the time they were set plus 15 minutes. (Capping the lock at "15 minutes from now" kept restarting the countdown.) Safe to run on every start: a lock from the new rule is never more than 15 minutes away. */
try { const now = Date.now(); let k = 0; for (const [key, n] of Object.entries(S.docs)) { if (!key.startsWith('nations/') || !n || !n.cd || !(n.cd.stance > now + 15 * 60e3 + 5e3)) continue; n.cd.stance = n.cd.stance - 105 * 60e3; k++; } if (k) { console.log(`Standing-defence locks moved to the 15-minute rule: ${k}`); persist(); } } catch (e) { logErr('Stance lock fix: ' + (e.stack || e)); }
ncChatScrub(); if (!S.migNcNet1) { for (const c of Object.values(S.ncas.c || {})) for (const [u, v] of Object.entries(c.vis || {})) { const n = S.docs['nations/' + u]; if (n && n.casino && v.w > 0) n.casino.net = (n.casino.net || 0) - v.w; } S.migNcNet1 = 1; try { persist(); } catch (e) {} }
const wcOff = () => !S.config.wcOn; // the World Casino's own tables are closed unless the owner switches them back on
const NCW = { g: { slots: ['🎰', 'Slot machines'], bac: ['🂡', 'Baccarat'], craps: ['🎲', 'Craps'], vp: ['🃏', 'Video Poker'], crash: ['📈', 'Crash'] }, mult: { bac: 9, craps: 8, vp: 250, crash: 100 } };
const ncWg = c => (c.wg = c.wg && typeof c.wg === 'object' ? c.wg : { slots: 1, bac: 1, craps: 1, vp: 1, crash: 1, off: {} });
const ncWShare = c => Math.min(1, ncShare(c) * 10);
const ncWMult = (g, m) => { if (g !== 'slots') return NCW.mult[g] || 100; const M = core.CASINO.machines[m]; return M && M.kind !== 'video' ? Math.max(...M.three) : core.CASINO.slotMax; };
const ncWSet = (c, g) => { const w = ncWg(c); w.max = w.max && typeof w.max === 'object' ? w.max : {}; return w.max[g] > 0 ? w.max[g] : core.CASINO.maxAbs; }; // the owner's own limit for each of these games ($5B unless they change it)
const ncWMax = (c, g, m, u) => Math.max(0, Math.min(ncWSet(c, g), Math.floor(c.vault * (ncX(c).risk ? 1 : Math.min(1, ncWShare(c) * ncBetK(c, u))) / ncWMult(g, m)))); // never above the engine's own $5B table limit
const ncVenue = uid => { const cu = S.ncas.at[uid], c = cu && S.ncas.c[cu]; if (cu && !c) delete S.ncas.at[uid]; return c || null; };
const ncOpenRound = n => !!(n && (n.bj || n.vp || n.crash || n.craps));
function ncAtView(uid) { const c = ncVenue(uid); if (!c) return null; const w = ncWg(c), ms = Object.keys(core.CASINO.machines).filter(m => !w.off[m]); return { u: c.u, name: c.name, col: c.col, theme: c.theme, open: ncOpenNow(c), games: Object.keys(NCW.g).filter(g => w[g]), mach: ms, max: Object.fromEntries([...Object.keys(NCW.mult).map(g => [g, ncWMax(c, g, null, uid)]), ...ms.map(m => ['slots:' + m, ncWMax(c, 'slots', m, uid)])]), tier: ncTier(c, uid) }; }
// before a World Casino command runs for a seated player: is it allowed here, and can the vault cover it?
function ncWPre(c, me, b, W) { const n = W.A[me.id], g = String(b.g || ''), w = ncWg(c), a = String(b.a || ''); if (!n) return 'Found a nation first.';
  const cont = (g === 'vp' && a === 'draw') || (g === 'crash' && a && a !== 'start') || (g === 'craps' && n.craps && a !== 'field'); /* finishing a round already paid for is always allowed */
  if (!NCW.g[g]) return `${c.name} runs that game at its own house table. Go back to the casino floor to play it.`; if (!cont) { const why = ncBlocked(c, me.id); if (why) return why; if (!w[g]) return `${NCW.g[g][1]} is not open at ${c.name}.`; }
  if (g === 'slots') { const m = String(b.m || ''); if (!core.CASINO.machines[m] || w.off[m]) return `That machine is not on the floor at ${c.name}.`; if (b.free) return 'Prize free spins are paid by the world bank, not by this casino. Leave the casino and use them from the Casinos page.'; }
  if (!cont && b.bet != null) { const mx = ncWMax(c, g, b.m, me.id), bet = Math.floor(+b.bet || 0); if (bet > mx) return mx < core.CASINO.min ? `${c.name} cannot cover that game right now: its vault is too low.` : `The most ${c.name} can take on this game is ${WP.moneyS(mx)} (its vault must cover the biggest possible win).`; }
  W.czJ = null; W.czJ2 = null; W._nc0 = n.cash || 0; W._ncMax = ncWMax(c, g, b.m, me.id); return null; } // (Dec 12: W.czT stays, so slot spins at nation casinos count for the weekly slot tournament)
// after it ran: whatever left or reached the player's treasury came from or went to the vault
function ncWPost(c, me, W, b) { const n = W.A[me.id]; if (!n || W._nc0 == null) return; let d = Math.round((n.cash || 0) - W._nc0); W._nc0 = null; W.casinoEv = null; if (!d) return; const now = Date.now(), g = String(b.g || '');
  if (d > c.vault) { n.cash -= d - Math.floor(c.vault); d = Math.floor(c.vault); } /* a casino can never pay out more than its vault holds */
  const wasOpen_ = ncOpenNow(c); c.vault = Math.max(0, c.vault - d); ncShutCheck(c, wasOpen_); const v = c.vis[me.id] = c.vis[me.id] || { n: 0, w: 0, net: 0, t: now, first: now }; if (d < 0) { v.n++; v.w += -d; c.s.wag += -d; c.s.plays++; } v.net += d; v.t = now; c.s.net -= d;
  const dk = new Date(now).toISOString().slice(0, 10), D = c.s.days[dk] = c.s.days[dk] || { w: 0, net: 0, p: 0, v: [] }; if (d < 0) { D.w += -d; D.p++; } D.net -= d; if (!D.v.includes(me.id)) D.v.push(me.id); ncDayStat(c, me.id, n.name, g, d, now);
  if (d >= 1e9) { const gn = g === 'slots' ? ((core.CASINO.machines[b.m] || {}).n || 'slots') : NCW.g[g] ? NCW.g[g][1] : g; c.s.big.unshift({ t: now, u: me.id, name: n.name, g: 'w', gn, bet: 0, win: d }); c.s.big = c.s.big.slice(0, 15); ncLog(c, 'win', `${n.name} won ${WP.moneyS(d)} at ${gn}.`); if (d >= NC.bigChat) ncQuiet(`🏛 BIG WIN at ${c.name}: ${n.name} won ${WP.moneyS(d)} at ${gn}!`); } }
async function ncRoute(req, res, me) { const url = new URL(req.url, 'http://x');
  if (req.method === 'GET') { const cu = url.searchParams.get('c'); const on = ncOn(); if (cu) { const c = S.ncas.c[cu]; if (!c || (ncX(c).lapsed && c.u !== me.id)) return send(res, 404, { error: c ? 'That casino has lost its gaming licence for now.' : 'That casino has closed.' }); ncSeen(c, me.id); return send(res, 200, { on, cas: ncDetail(c, me.id) }); }
    const mine = S.ncas.c[me.id]; return send(res, 200, { on, licence: ncLic(), startVault: NC.startVault, minVault: NC.minVault, themes: Object.fromEntries(Object.entries(NC.themes).map(([k, t]) => [k, { n: t[0], col: t[1], bg: t[2], sym: t[3] }])), decor: NC.decor, staff: { pit: NC.pit, sec: NC.sec, host: NC.host, share: NC.share, catchP: NC.catchP }, lim: { rtp: NC.rtp, dEdge: NC.dEdge, cbMax: NC.cbMax, fbiMax: NC.fbiMax, hhH: NC.hhH, hhGap: NC.hhGap, vipN: NC.vipN, vipCb: NC.vipCb }, base: { up: NC.baseUp, drinks: NC.drinks, decorUp: NC.decorUp },
      at: ncAtView(me.id), board: ncBoard(), xc: { tiers: NCX.tiers, tierCbMax: NCX.tierCbMax, tierBetMax: NCX.tierBetMax, lvl: NCX.lvl, lvlUp: NCX.lvlUp, hr: NCX.hr, tour: NCX.tour, comp: NCX.comp, sh: NCX.sh, gb: NCX.gb, tourism: NCX.tourism, gn: NCX.gn }, wcOff: wcOff(), wgames: NCW.g, machines: Object.fromEntries(Object.entries(core.CASINO.machines).map(([k, M]) => [k, M.n])),
      list: Object.values(S.ncas.c).filter(c => !ncX(c).lapsed || c.u === me.id).map(c => ncLight(c, me.id)).sort((a, b) => (b.open - a.open) || (b.rating - a.rating) || (b.plays - a.plays)), mine: mine ? ncFull(mine) : null }); }
  if (limited('nc:' + me.id, 40, 10e3)) return send(res, 429, { error: 'Slow down a little.' }); const b = await readBody(req, 4096), op = String(b.op || ''), n = S.docs['nations/' + me.id], fail_ = m => send(res, 400, { error: m });
  if (!ncOn()) return fail_('Nation casinos are closed right now.'); if (!n) return fail_('Found a nation first.'); if (S.users[me.id] && S.users[me.id].banned) return fail_('Your account is suspended.');
  if (op === 'open') { if (S.ncas.c[me.id]) return fail_('Your nation already runs a casino.'); const name = ncTxt(b.name, NC.nameMax), th = String(b.theme || ''), h = Number(b.h), lic = ncLic(), vault = Math.floor(+b.vault || 0);
    if (name.length < 3) return fail_('Give your casino a name of at least 3 characters.'); if (MOD.isProfane(name)) return fail_('Please choose a different name.'); if (!NC.themes[th]) return fail_('Choose a theme.'); if (!(n.hexes && n.hexes[h] != null)) return fail_('Build it on one of your own provinces.');
    if (Object.values(S.ncas.c).some(c => c.h === h)) return fail_('There is already a casino in that province.'); if (!(vault >= NC.startVault)) return fail_(`Stock the vault with at least ${WP.moneyS(NC.startVault)}.`); if ((n.cash || 0) < lic + vault) return fail_(`You need ${WP.moneyS(lic + vault)}: the licence (${WP.moneyS(lic)}) and the vault (${WP.moneyS(vault)}).`);
    ncOwnerMoney(me.id, -(lic + vault)); const c = ncNew(me.id, name, th, h); c.vault = vault; S.ncas.c[me.id] = c; ncLog(c, 'own', `${name} opened its doors in ${(core.P[h] || {}).n || 'its province'}.`); audit(n.name, 'Opened a casino', name, WP.moneyS(lic)); persist(); ncPush();
    systemMessage(`🏛 GRAND OPENING: ${n.name} has opened ${name}, a ${NC.themes[th][0]} casino in ${((core.P[h] || {}).n || '').split(',')[0]}. Find it on the Casinos page.`); return send(res, 200, { ok: true, msg: `${name} is open! The licence cost ${WP.moneyS(lic)}.`, mine: ncFull(c) }); }
  if (op === 'enter' || op === 'leave') { if (ncOpenRound(n)) return fail_('Finish the round you have open first.'); if (op === 'leave') { delete S.ncas.at[me.id]; persist(); return send(res, 200, { ok: true, at: null }); }
    const c = S.ncas.c[String(b.c || '')]; if (!c) return fail_('That casino has closed.'); const why = ncBlocked(c, me.id); if (why) return fail_(why); S.ncas.at[me.id] = c.u; persist(); return send(res, 200, { ok: true, at: ncAtView(me.id) }); }
  if (op === 'chat') { const c = S.ncas.c[String(b.c || '')]; if (!c || (ncX(c).lapsed && c.u !== me.id)) return fail_('That casino is not open.'); const x = ncX(c), now = Date.now();
    if (isMuted(me.id)) return fail_('You are muted by the administrators and cannot post right now.'); if ((x.mute || {})[me.id] > now) return fail_(`The owner of ${c.name} has muted you in this room for now.`);
    if (limited('ncchat:' + me.id, 5, 10e3)) return fail_('Slow down a little.'); const t = MOD.cleanChat(String(b.x || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)); if (!t) return fail_('Write a message.');
    x.chat = x.chat || []; x.chat.push({ id: rid(), t: now, u: me.id, name: n.name, col: n.color || '#ccc', x: t, own: me.id === c.u ? 1 : 0 }); x.chat = x.chat.slice(-80); ncSeen(c, me.id); ncChatPush(c); persist(); return send(res, 200, { ok: true, chat: ncChatV(c, me.id) }); }
  if (op === 'shbuy' || op === 'shsell' || op === 'review') { const c = S.ncas.c[String(b.c || '')]; if (!c) return fail_('That casino has closed.'); const x = ncX(c); if (c.u === me.id) return fail_(op === 'review' ? 'You cannot review your own casino.' : 'These are your own shares.');
    if (op === 'review') { const v = c.vis[me.id]; if (!(v && v.n >= NCX.gb.plays)) return fail_(`Play at least ${NCX.gb.plays} bets here before you sign the guest book.`); const st = Math.floor(+b.s), txt = ncTxt(b.x, NCX.gb.len); if (!(st >= 1 && st <= 5)) return fail_('Give one to five stars.'); if (txt && MOD.isProfane(txt)) return fail_('Please choose different wording.');
      x.gb = x.gb.filter(r => r.u !== me.id); x.gb.unshift({ u: me.id, name: n.name, s: st, x: txt, t: Date.now() }); x.gb = x.gb.slice(0, NCX.gb.keep); persist(); return send(res, 200, { ok: true, msg: 'Thank you. Your review is in the guest book.', cas: ncDetail(c, me.id) }); }
    if (sharesNetwork(me.id, c.u)) return fail_('You share a connection with the owner, so you cannot invest here.'); const k = Math.floor(+b.n), cur = x.sh.held[me.id];
    if (op === 'shbuy') { if (!(k >= 1) || k > x.sh.offer) return fail_(x.sh.offer ? `Only ${x.sh.offer} share${x.sh.offer > 1 ? 's are' : ' is'} on offer.` : 'No shares are on offer right now.'); if ((cur ? cur.n : 0) + k > NCX.sh.per) return fail_(`One nation can hold at most ${NCX.sh.per} shares of a casino.`); const cost = k * x.sh.price; if ((n.cash || 0) < cost) return fail_(`That costs ${WP.moneyS(cost)}. Your treasury does not have that much.`);
      ncPay(me.id, -cost); c.vault += cost; x.sh.offer -= k; x.sh.held[me.id] = { n: (cur ? cur.n : 0) + k, paid: (cur ? cur.paid : 0) + cost, div: cur ? cur.div || 0 : 0 }; ncLog(c, 'own', `${n.name} bought ${k} share${k > 1 ? 's' : ''} for ${WP.moneyS(cost)}.`); addNote(c.u, 'economy', `💼 ${n.name} bought ${k} share${k > 1 ? 's' : ''} of ${c.name} for ${WP.moneyS(cost)}. The money is in your vault.`); persist();
      return send(res, 200, { ok: true, msg: `You own ${x.sh.held[me.id].n} share${x.sh.held[me.id].n > 1 ? 's' : ''} of ${c.name}. Each share earns 1% of every profitable day.`, cash: Math.floor((S.docs['nations/' + me.id] || {}).cash || 0), cas: ncDetail(c, me.id) }); }
    if (!cur || !(k >= 1) || k > cur.n) return fail_('You do not hold that many shares.'); const part = Math.floor(cur.paid * k / cur.n), refund = Math.floor(part * NCX.sh.back); if (c.vault - refund < NC.minVault) return fail_('The casino\'s vault is too low to buy your shares back right now. Try again later.');
    c.vault -= refund; ncPay(me.id, refund); cur.n -= k; cur.paid -= part; if (cur.n <= 0) delete x.sh.held[me.id]; ncLog(c, 'own', `${n.name} sold ${k} share${k > 1 ? 's' : ''} back for ${WP.moneyS(refund)}.`); persist();
    return send(res, 200, { ok: true, msg: `Sold ${k} share${k > 1 ? 's' : ''} back to ${c.name} for ${WP.moneyS(refund)}.`, cash: Math.floor((S.docs['nations/' + me.id] || {}).cash || 0), cas: ncDetail(c, me.id) }); }
  if (op === 'play') { const c = S.ncas.c[String(b.c || '')]; if (!c) return fail_('That casino has closed.'); ncSeen(c, me.id); const r = ncPlay(me, c, b); if (r.err) return fail_(r.err); persist(); return send(res, 200, { ...r, cash: Math.floor((S.docs['nations/' + me.id] || {}).cash || 0), cas: ncDetail(c, me.id) }); }
  const c = S.ncas.c[me.id]; if (!c) return fail_('Your nation does not run a casino.');
  if (op === 'set') { const r = ncSet(me, c, b); if (r.err) return fail_(r.err); persist(); if (['name', 'theme', 'open'].includes(String(b.k))) ncPush(); return send(res, 200, { ok: true, msg: r.msg, mine: ncFull(c) }); }
  if (op === 'close') { const nm = c.name, back = ncClose(c); audit(n.name, 'Closed a casino', nm, WP.moneyS(back)); systemMessage(`🏛 ${nm} has closed its doors.`); persist(); return send(res, 200, { ok: true, msg: `${nm} is closed. ${WP.moneyS(back)} from the vault and jackpot went back to your treasury.`, mine: null }); }
  return fail_('Unknown request.'); }
async function pokerRoute(p, req, res, me) {
  const url = new URL(req.url, 'http://x'), now = Date.now();
  if (req.method === 'GET') { const tid = url.searchParams.get('t'), t = tid && Object.prototype.hasOwnProperty.call(S.poker.tables, tid) ? S.poker.tables[tid] : null; if (t) PK_WATCH.set(me.id, { t: t.id, at: now }); else PK_WATCH.delete(me.id); return send(res, 200, { lobby: pkLobby(me.id), table: t ? pkView(t, me.id) : null }); }
  if (limited('poker:' + me.id, 40, 10e3)) return send(res, 429, { error: 'Slow down a little.' });
  const b = await readBody(req, 1024), op = String(b.op || ''), tid = String(b.t || ''), t = Object.prototype.hasOwnProperty.call(S.poker.tables, tid) ? S.poker.tables[tid] : null;
  if (op === 'create') { // start a players-only table and sit at it
    const n = S.docs['nations/' + me.id], fail_ = m => send(res, 400, { error: m }); if (!n) return fail_('Found a nation first.');
    if (S.users[me.id] && S.users[me.id].banned) return fail_('Your account is suspended.');
    const mine = pkSeatOf(me.id); if (mine) return fail_(`You are already sitting at ${mine.t.name}. Leave it first.`);
    const st = Object.prototype.hasOwnProperty.call(PK_STAKES, String(b.lv)) ? PK_STAKES[String(b.lv)] : null; if (!st) return fail_('Pick the stakes.');
    const P = Object.values(S.poker.tables).filter(x => x.players); if (P.some(x => x.own === me.id)) return fail_('You already have a table open. Players can join it from the poker room.');
    if (P.length >= PK_PMAX) return fail_('All player tables are in use. Join one of them, or try again soon.');
    const buy = Math.floor(+b.buy); if (!(buy >= st[3] && buy <= st[4])) return fail_(`The buy-in at ${st[0]} stakes is ${WP.moneyS(st[3])} to ${WP.moneyS(st[4])}.`);
    if ((n.cash || 0) < buy) return fail_('You do not have that much in your treasury.');
    let id; do { id = 'u' + crypto.randomBytes(4).toString('hex'); } while (S.poker.tables[id]);
    const nt = PK.newTable(id, `${String(n.name || 'Players').slice(0, 40)}'s table`, st[1], st[2], st[3], st[4]); Object.assign(nt, { players: true, own: me.id, made: now, emptyAt: 0 });
    core.finSync(null, n); n.cash -= buy; core.finSync(null, n, 'casino'); setDoc('nations', me.id, n); nt.seats[0] = { u: me.id, stack: buy, sitOut: false, missed: 0, joined: now };
    S.poker.tables[id] = nt; PK_WATCH.set(me.id, { t: id, at: now }); audit(me.name, 'poker table', nt.name + ' · ' + st[0]); persist();
    return send(res, 200, { lobby: pkLobby(me.id), table: pkView(nt, me.id) }); }
  if (!t) return send(res, 404, { error: 'That table does not exist.' });
  const n = S.docs['nations/' + me.id], mine = pkSeatOf(me.id), i = mine && mine.t === t ? mine.i : -1, fail_ = (m, c = 400) => send(res, c, { error: m });
  const done = () => { pkPush(t); persist(); return send(res, 200, { lobby: pkLobby(me.id), table: pkView(t, me.id) }); };
  switch (op) {
    case 'sit': {
      if (!n) return fail_('Found a nation first.'); if (mine) return fail_(mine.t === t ? 'You are already at this table.' : `You are already sitting at ${mine.t.name}. Leave it first.`);
      if (S.users[me.id] && S.users[me.id].banned) return fail_('Your account is suspended.');
      const seat = Math.floor(+b.seat), buy = Math.floor(+b.buy); if (!(seat >= 0 && seat < PK.SEATS) || t.seats[seat]) return fail_('That seat is taken. Pick another.');
      if (!(buy >= t.min && buy <= t.max)) return fail_(`The buy-in at this table is ${WP.moneyS(t.min)} to ${WP.moneyS(t.max)}.`);
      if ((n.cash || 0) < buy) return fail_('You do not have that much in your treasury.');
      const mate = t.seats.find(s => s && sharesNetwork(me.id, s.u)); if (mate) return fail_('Someone on your network is already at this table. Friends on the same connection cannot play at the same table.');
      core.finSync(null, n); n.cash -= buy; core.finSync(null, n, 'casino'); setDoc('nations', me.id, n); t.seats[seat] = { u: me.id, stack: buy, sitOut: false, missed: 0, joined: now };
      if (!t.hand && t.next < now + 2500) t.next = now + 2500; return done(); }
    case 'act': { if (i < 0) return fail_('You are not at this table.'); try { PK.act(t, i, String(b.a), b.amt, now); t.seats[i].missed = 0; } catch (e) { return fail_(e.message); } return done(); }
    case 'leave': { if (i < 0) return fail_('You are not at this table.'); pkStand(t, i, null); return done(); }
    case 'topup': { if (i < 0) return fail_('You are not at this table.'); const s = t.seats[i], H = t.hand; if (H && !H.done && H.p[i] && !H.p[i].folded) return fail_('Add chips between hands.');
      const amt = Math.floor(+b.amt); if (!(amt > 0)) return fail_('Enter an amount.'); if (s.stack + amt > t.max) return fail_(`You can have at most ${WP.moneyS(t.max)} at this table.`); if ((n.cash || 0) < amt) return fail_('You do not have that much in your treasury.');
      core.finSync(null, n); n.cash -= amt; core.finSync(null, n, 'casino'); setDoc('nations', me.id, n); s.stack += amt; return done(); }
    case 'sitout': { if (i < 0) return fail_('You are not at this table.'); const s = t.seats[i]; if (b.on) s.sitOut = true; else { if (s.stack < t.bb) return fail_('Add chips first: you need at least the big blind.'); s.sitOut = false; s.missed = 0; s.outSince = 0; if (!t.hand && t.next < now + 2500) t.next = now + 2500; } return done(); }
    default: return fail_('Unknown poker action.');
  }
}
setTimeout(() => { try { blocRepair(); } catch (e) { console.error('blocRepair', e); } }, 0); // admin countdown banner: { id, text, at } shown to every player until 2 hours after it reaches zero
if (S.seasons.n < HOF.length) S.seasons.n = HOF.length;
function seasonVal(W, se, u, m) { const n = W.A[u]; if (!n) return 0; const b = se.base[u] || { score: 0, prov: 0, gdp: n.gdp || 0 }; const ss = n.ss && n.ss.id === se.id ? n.ss : {};
  const sc = (se.start || 0) < core.FAIR_FROM ? core.oldScore(W, u) : core.score(W, u); // a season that began under the old scoring is finished under it
  if (m === 'score') return sc - b.score; if (m === 'land') return core.hexesOf(W, u).length - b.prov; if (m === 'gdp') return b.gdp > 0 ? (n.gdp || 0) / b.gdp - 1 : 0; if (m === 'wins') return ss.wins || 0; if (m === 'relief') return ss.relief || 0;
  if (m === 'final') return sc; if (m === 'prov') return core.hexesOf(W, u).length; if (m === 'econ') return n.gdp || 0; if (m === 'tech') return n.tech || 0; if (m === 'power') return core.power(W, u); return 0; }
function seasonEligible(W, se, u) { const n = W.A[u]; if (!n) return false; if (n.ai && n.ai.boss) return false; return se.who === 'all' || !n.ai; }
function seasonTable(W, se, m, max) { m = m || se.metric; return Object.keys(W.A).filter(u => seasonEligible(W, se, u)).map(u => ({ u, v: seasonVal(W, se, u, m) })).sort((a, b) => b.v - a.v).slice(0, max || 1e9); }
function seasonView(W, se, uid) { if (!se) return null; const live = se.status === 'live', t = live ? seasonTable(W, se) : [], M = SEASON_METRICS[se.metric]; const row = (x, i) => ({ r: i + 1, name: W.A[x.u].name, color: W.A[x.u].color, flag: W.A[x.u].flag || null, ai: !!W.A[x.u].ai, v: x.v, f: M.fmt(x.v), me: x.u === uid });
  const mi = t.findIndex(x => x.u === uid);
  return { id: se.id, n: se.n, name: se.name, msg: se.msg || '', resv: se.fresh && se.status === 'scheduled' && resvOpen() ? { open: 1, mine: uid && se.resv && se.resv[uid] && core.P[se.resv[uid].h] ? core.P[se.resv[uid].h].n : '' } : null, status: se.status, start: se.start, end: se.end, metric: se.metric, metricName: M.n, who: se.who, prizes: se.prizes, xp: se.xp, cats: se.cats, award: se.award || {}, catInfo: (se.cats || []).filter(k => SEASON_METRICS[k] && k !== se.metric).map(k => ({ k, n: SEASON_METRICS[k].n, title: SEASON_METRICS[k].title })), titleTop: (SEASON_METRICS[se.metric] || {}).title, top: t.slice(0, 20).map(row), me: mi >= 0 ? row(t[mi], mi) : null, count: t.length }; }
// ===== SEASON NEWS: everyone gets an in-game notice (and a phone push if they turned notifications on) when a season starts or ends;
// players who opted in also get an email. Email goes out through Resend once RESEND_API_KEY is set in the server's environment (never in the page).
S.mailKey = S.mailKey || crypto.randomBytes(24).toString('hex'); S.mailLog = S.mailLog || [];
const MAIL_FROM = () => process.env.MAIL_FROM || 'World Powers <news@worldpowersgame.com>';
const SITE = () => (process.env.SITE_URL ? String(process.env.SITE_URL).replace(/\/+$/, '') : 'https://worldpowersgame.com');
const unsubKey = uid => crypto.createHmac('sha256', S.mailKey).update('unsub:' + uid).digest('hex').slice(0, 32);
const mailOn = () => !!process.env.RESEND_API_KEY;
const seasonMailers = () => Object.entries(S.users).filter(([u, x]) => x && !x.banned && !x.guest && x.email && EMAIL_RE.test(x.email) && prefsOf(u).seasonMail === true).map(([u, x]) => ({ u, email: x.email }));
async function sendMail(to, subject, html, text, unsubUrl) { const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: MAIL_FROM(), to: [to], subject, html, text, headers: unsubUrl ? { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined }) }); if (!r.ok) throw new Error('Email service said ' + r.status + ': ' + (await r.text()).slice(0, 200)); return true; }
function mailHtml(title, lines, cta, unsubUrl, foot) { const esc_ = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!doctype html><html><body style="margin:0;background:#0b1015;font-family:Georgia,'Times New Roman',serif;color:#e6edf3"><table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1015;padding:28px 12px"><tr><td align="center"><table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#121a22;border:1px solid #3a2f14;border-radius:14px;overflow:hidden">
  <tr><td style="background:linear-gradient(90deg,#2a2008,#121a22);padding:22px 26px;border-bottom:1px solid #3a2f14"><div style="font-size:13px;letter-spacing:5px;color:#d4a64a">WORLD POWERS</div><div style="font-size:26px;font-weight:bold;color:#f4ecd8;margin-top:6px">${esc_(title)}</div></td></tr>
  <tr><td style="padding:22px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#c9d3dc">${lines.map(l => `<p style="margin:0 0 12px">${esc_(l)}</p>`).join('')}
  <p style="margin:22px 0 6px"><a href="${esc_(cta.url)}" style="display:inline-block;background:#d4a64a;color:#1a1406;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:9px">${esc_(cta.label)}</a></p></td></tr>
  <tr><td style="padding:14px 26px 20px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6f7d8a;border-top:1px solid #1f2a35">${unsubUrl ? `You get this because you asked for game news from World Powers. <a href="${esc_(unsubUrl)}" style="color:#9aa7b4">Unsubscribe</a> with one click, or change it on your Account page.` : esc_(foot || '')}</td></tr></table></td></tr></table></body></html>`; }
let mailBusy = false;
async function seasonEmails(subject, title, lines, cta) { if (!mailOn()) return { sent: 0, skipped: 'no email key' }; const list = seasonMailers(); let sent = 0, failed = 0; mailBusy = true; try {
  for (const { u, email } of list) { const un = `${SITE()}/unsub?u=${encodeURIComponent(u)}&k=${unsubKey(u)}`; try { await sendMail(email, subject, mailHtml(title, lines, cta || { url: SITE() + '/play', label: 'Play World Powers' }, un), `${title}\n\n${lines.join('\n\n')}\n\nPlay: ${SITE()}/play\nUnsubscribe: ${un}`, un); sent++; } catch (e) { failed++; if (failed <= 3) logErr('Season email: ' + e.message); } await new Promise(r => setTimeout(r, 650)); /* the free plan allows about 2 emails a second */ }
  } finally { mailBusy = false; }
  S.mailLog.unshift({ t: Date.now(), subject, sent, failed, of: list.length }); S.mailLog = S.mailLog.slice(0, 20); persist(); return { sent, failed }; }
function seasonNews(kind, se) { try { if (!se) return; const when = t => new Date(t).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Denver', timeZoneName: 'short' });
  const title = kind === 'start' ? `${se.name} has begun!` : `${se.name} is over`;
  const lines = kind === 'start' ? [se.fresh ? 'A fresh start for everyone: found your season nation now and race to the top. Your real nation is saved and comes back when the season ends, with any prizes you win.' : `Nations are ranked by ${(SEASON_METRICS[se.metric] || { n: 'score' }).n.toLowerCase()} for the whole season.`, se.end ? `It runs until ${when(se.end)}.` : 'Good luck!'] : [se.fresh ? 'The season world is closed and your real nation is back, with any prizes you won added.' : 'The final standings are in.', 'See the results and the Hall of Fame in the game.'];
  for (const [u, x] of Object.entries(S.users)) if (x && !x.banned && !BOTS.isBot(u)) addNote(u, 'event', `🏆 ${title} ${lines[0]}`);
  seasonEmails(`World Powers: ${title}`, title, lines).catch(e => logErr('Season emails: ' + (e.stack || e))); } catch (e) { logErr('Season news: ' + (e.stack || e)); } }
function seasonBegin(W) { S.finaleLast = null; /* the replay of the last finale is only shown until the next season starts */ const se = S.seasons.cur; if (se.fresh && !S.fresh) { try { freshBegin(W, se); } catch (e) { logErr('Fresh season could not start: ' + (e.stack || e)); se.status = 'failed'; se.err = String(e.message || e); persist(true); return; } }
  se.status = 'live'; se.start = Date.now(); se.base = {};
  if (S.late) { S.late.space = { firsts: {} }; for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n && (n.space || n.spaceT)) { delete n.space; delete n.spaceT; } } // a new season, a new Space Race (badges, titles and the Hall of Fame keep the old firsts)
  if (S.mkt && S.mkt.on && !se.fresh) { S.mkt.stock = null; S.mkt.hist = []; } // every season starts with a freshly primed world market
  if (S.countdown) { audit('System', 'Removed the countdown banner', 'the season has started'); S.countdown = null; } // the "starts in" banner must not keep counting once the season is on
  for (const u of Object.keys(W.A)) se.base[u] = { score: core.score(W, u), prov: core.hexesOf(W, u).length, gdp: W.A[u].gdp || 0 };
  const t = se.fresh ? `🏆 ${se.name} has begun! Everyone starts fresh in a brand-new world: found your season nation now. Your real nation is saved and comes back${se.end ? ` on ${new Date(se.end).toUTCString().slice(0, 22)} UTC` : ' when the season ends'}, with your prizes.` : `🏆 ${se.name} has begun! Nations are ranked by ${SEASON_METRICS[se.metric].n.toLowerCase()}${se.end ? ` until ${new Date(se.end).toUTCString().slice(0, 22)} UTC` : ''}.${se.prizes && se.prizes[0] ? ` The champion wins $${Math.round(se.prizes[0]).toLocaleString('en-US')}.` : ''} See Rankings for the live standings.`;
  if (se.announce) { systemMessage(t); broadcast('announce', { text: t }); }
  setTimeout(() => seasonNews('start', se), 4000); /* everyone hears about it: a notice, a push, and email for those who asked */
  persist(); broadcast('config', effCfg()); }
function seasonFinish(W, by) { const se = S.seasons.cur; if (!se || se.status !== 'live') return null; setTimeout(() => seasonNews('end', se), 8000); if (se.fresh) return seasonFinishFresh(W, by); const M = SEASON_METRICS[se.metric], table = seasonTable(W, se), now = Date.now();
  const pick = x => { const n = W.A[x.u]; return { name: n.name, leader: n.ai ? 'AI' : '', color: n.color, flag: n.flag || null, ai: !!n.ai, value: x.v, shown: M.fmt(x.v) }; };
  const ranked = table.filter(x => x.v > 0 || se.metric === 'gdp'), top = ranked.slice(0, 10);
  try { const t3_ = top.slice(0, 3).map(x => W.A[x.u] && W.A[x.u].name).filter(Boolean); broadcast('finaleEnd', { name: se.name, top: t3_ }); if (S.finaleLast) S.finaleLast.top = t3_; } catch (e) {}
  const cats = (se.cats || []).filter(k => SEASON_METRICS[k] && k !== se.metric).map(k => { const best = seasonTable(W, se, k, 1)[0]; return best && best.v > 0 ? { k, award: SEASON_METRICS[k].title, metric: SEASON_METRICS[k].n, ...pick(best), shown: SEASON_METRICS[k].fmt(best.v), u: best.u } : null; }).filter(Boolean);
  // prizes for the top 10, permanent titles and badges, and a badge for everyone who took part
  const ord = i => ['1st', '2nd', '3rd'][i] || `${i + 1}th`, place = ['Champion', '2nd place', '3rd place'];
  const badge = (n, b) => { n.badges = [...(n.badges || []).filter(x => !(x.s === se.n && x.k === b.k && x.t === b.t)), { s: se.n, ...b }].slice(-60); };
  top.slice(0, 10).forEach((x, i) => { const n = W.A[x.u]; if (!n) return; const cash = Math.max(0, +((se.prizes || [])[i]) || 0), xp = Math.max(0, +((se.xp || [])[i]) || 0); if (cash) { core.finSync(W, n); n.cash += cash; core.finSync(W, n, 'rewards'); } if (xp) n.xp = (n.xp || 0) + xp;
    if (se.titles !== false && i < 3) n.titles = [...(n.titles || []), { s: se.n, t: `${se.name} ${place[i]}`, r: i + 1 }].slice(-30);
    badge(n, i === 0 ? { k: 'champion', ic: '🏆', t: `${se.name} Champion` } : i === 1 ? { k: 'second', ic: '🥈', t: `${se.name} 2nd place` } : i === 2 ? { k: 'third', ic: '🥉', t: `${se.name} 3rd place` } : { k: 'top10', ic: '🎖', t: `${se.name} top 10 (${ord(i)})` });
    n.log = [{ t: now, x: `🏆 ${se.name} is over: you finished ${ord(i)}!${cash ? ` Prize: $${Math.round(cash).toLocaleString('en-US')}.` : ''}${xp ? ` +${xp} XP.` : ''}${i === 0 ? ' You can now use the champion\'s gold flag frame and the champion map colours (Government page → Flag).' : ''}` }, ...(n.log || [])].slice(0, 120); W.changed.add(x.u);
    if (S.users[x.u]) addNote(x.u, 'event', `🏆 ${se.name}: you finished ${ord(i)}!${cash ? ` +$${Math.round(cash).toLocaleString('en-US')}` : ''}${xp ? ` +${xp} XP` : ''}${i === 0 ? '. Champion rewards unlocked: gold flag frame and champion map colours.' : '.'}`); });
  for (const c of cats) { const n = W.A[c.u]; if (!n) continue; if (se.titles !== false) n.titles = [...(n.titles || []), { s: se.n, t: `${c.award} of ${se.name}` }].slice(-30); badge(n, { k: 'award', ic: '🏅', t: `${c.award} of ${se.name}` });
    const aw = (se.award || {})[c.k] || {}; if (aw.cash) { core.finSync(W, n); n.cash += aw.cash; core.finSync(W, n, 'rewards'); } if (aw.xp) n.xp = (n.xp || 0) + aw.xp; if ((aw.cash || aw.xp) && S.users[c.u]) addNote(c.u, 'event', `🏅 ${c.award} of ${se.name}!${aw.cash ? ` +$${Math.round(aw.cash).toLocaleString('en-US')}` : ''}${aw.xp ? ` +${aw.xp} XP` : ''}`); W.changed.add(c.u); }
  // everyone who played during the season gets the participation badge
  let veterans = 0; for (const u of Object.keys(W.A)) { const n = W.A[u]; if (!seasonEligible(W, se, u) || n.ai || !S.users[u]) continue; if (((S.meta[u] || {}).lastSeen || 0) < se.start) continue; badge(n, { k: 'played', ic: '🎗', t: `Played ${se.name}` }); veterans++; W.changed.add(u); }
  const entry = { season: se.n, name: se.name, start: se.start, end: now, metric: se.metric, metricName: M.n, who: se.who, champion: top[0] ? pick(top[0]) : null, top: top.map((x, i) => ({ r: i + 1, ...pick(x) })), awards: cats.map(({ u, ...c }) => c), players: table.length, veterans, prizes: (se.prizes || []).slice(0, 10), recorded: now };
  try { fs.appendFileSync(HOF_FILE, JSON.stringify(entry) + '\n'); } catch (e) { logErr('Could not write the Hall of Fame: ' + e.message); }
  HOF.push(Object.freeze(entry)); S.seasons.cur = null; audit(by || 'System', 'Season ended', se.name);
  const t = top[0] ? `🏆 ${se.name} is over! Champion: ${top[0] && W.A[top[0].u].name} (${M.fmt(top[0].v)}).${top[1] ? ` 2nd: ${W.A[top[1].u].name}.` : ''}${top[2] ? ` 3rd: ${W.A[top[2].u].name}.` : ''} They're now in the Hall of Fame forever.` : `${se.name} is over. No nation qualified this time.`;
  if (se.announce) { systemMessage(t); broadcast('announce', { text: t }); }
  persist(); broadcast('config', effCfg()); return entry; }
let SW = null; const seasonW = () => { if (!SW || Date.now() - SW.t > 15e3) SW = { t: Date.now(), W: mkWorld() }; return SW.W; };
function seasonTick(W) { const se = S.seasons.cur; if (!se) return; const now = Date.now();
  if (se.status === 'scheduled' && now >= se.start) seasonBegin(W);
  else if (se.status === 'failed') return;
  else if (se.status === 'live') { for (const u of Object.keys(W.A)) if (!se.base[u]) se.base[u] = { score: core.score(W, u), prov: core.hexesOf(W, u).length, gdp: W.A[u].gdp || 0 }; // nations founded mid-season start from zero
    if (se.end && now >= se.end) seasonFinish(W); } }

// ---------- SPY MINI-GAMES ----------
// "Crack the treasury vault" and "Intercept and decode" are played, not rolled. Starting one pays the cost and starts the cooldown at once
// (so a bad game cannot be retried for free). The server keeps the answer, scores what the player sends back (0 to 1) and rolls the
// result with odds set mostly by that score. A game left unfinished counts as a score of 0 after 3 minutes.
const SPYG = new Map(); const SPY_TTL = 3 * 60e3;
const spyOptList = () => Object.keys(S.meta).filter(u => S.meta[u] && S.meta[u].prefs && S.meta[u].prefs.spygames === false);
const MG = require('./minigames.js'); // puzzle generation and scoring for the duel mini-games (seeded, so two players or a ghost get the same puzzle)
const mgSeed = () => crypto.randomInt(1, 2147483647);
const mgLvl = l => MG.LVLS.includes(l) ? l : 'medium';
function spyPuzzle(op, lvl, seed) { return MG.make(op, mgLvl(lvl), seed); }
function spyScore(g, b, t0) { return MG.score(g.op, g.secret, b, (Date.now() - (t0 || g.t0)) / 1000); }
// ---------- DUEL RATINGS, GHOSTS ----------
// Ratings: every player starts at 1000 in each game and gains or loses points in live duels and ghost duels (Elo). The same two players
// only move each other's rating three times a day. Ghosts: every honest scored run is kept (as a seed and a score), so anyone can race it later.
S.duels = S.duels && typeof S.duels === 'object' ? S.duels : {}; S.ghosts = S.ghosts && typeof S.ghosts === 'object' ? S.ghosts : {}; S.ghostSeen = S.ghostSeen && typeof S.ghostSeen === 'object' ? S.ghostSeen : {};
const duelRec = u => S.duels[u] || (S.duels[u] = { r: {}, w: {}, l: {} });
const duelR = (u, op) => (S.duels[u] && S.duels[u].r[op]) || 1000;
function duelsView() { const o = {}; for (const [u, d] of Object.entries(S.duels)) if (S.docs['nations/' + u]) o[u] = { r: d.r, w: d.w, l: d.l }; return o; }
let duelsDirty = false; setInterval(() => { if (duelsDirty) { duelsDirty = false; try { broadcast('duels', duelsView()); } catch (e) {} } }, 3000).unref();
function duelRate(a, b, op, res, K, oneSided) { // res: 1 = a won, 0 = a lost, .5 = tie. b may be a ghost owner (oneSided: only a moves)
  const ra = duelR(a, op), rb = b && S.duels[b] ? duelR(b, op) : 1000, ea = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  const A_ = duelRec(a); A_.r[op] = Math.round(ra + K * (res - ea)); if (res === 1) A_.w[op] = (A_.w[op] || 0) + 1; else if (res === 0) A_.l[op] = (A_.l[op] || 0) + 1;
  if (!oneSided && b) { const B_ = duelRec(b); B_.r[op] = Math.round(rb + K * ((1 - res) - (1 - ea))); if (res === 0) B_.w[op] = (B_.w[op] || 0) + 1; else if (res === 1) B_.l[op] = (B_.l[op] || 0) + 1; }
  duelsDirty = true; persist(); return { before: ra, after: A_.r[op] }; }
function duelPairOk(a, b) { const day = Math.floor(Date.now() / 864e5), A_ = duelRec(a); if (!A_.d || A_.d.day !== day) A_.d = { day, p: {} }; if ((A_.d.p[b] || 0) >= 3) return false; A_.d.p[b] = (A_.d.p[b] || 0) + 1; const B_ = duelRec(b); if (!B_.d || B_.d.day !== day) B_.d = { day, p: {} }; B_.d.p[a] = (B_.d.p[a] || 0) + 1; return true; }
const ghostKey = (op, lvl) => op + ':' + lvl;
function ghostSave(u, op, lvl, seed, sc) { if (!(sc.skill >= .3) || !S.users[u] || BOTS.isBot(u)) return; const k = ghostKey(op, lvl), L = S.ghosts[k] || (S.ghosts[k] = []); if (L.some(x => x.seed === seed && x.u === u)) return; L.unshift({ seed, skill: Math.round(sc.skill * 1000) / 1000, why: String(sc.why || '').slice(0, 120), u, t: Date.now() }); S.ghosts[k] = L.slice(0, 16); const seen = S.ghostSeen[u] || (S.ghostSeen[u] = []); seen.unshift(seed); S.ghostSeen[u] = seen.slice(0, 300); }
function ghostPick(u, op, lvl) { const seen = new Set(S.ghostSeen[u] || []), L = (S.ghosts[ghostKey(op, lvl)] || []).filter(x => x.u !== u && S.docs['nations/' + x.u] && !sharesNetwork(u, x.u) && !seen.has(x.seed));
  if (L.length) { const x = L[crypto.randomInt(0, L.length)]; return { seed: x.seed, skill: x.skill, why: x.why, u: x.u, name: (S.docs['nations/' + x.u] || {}).name || 'A rival', leader: null }; }
  return { seed: mgSeed(), skill: Math.round((.42 + crypto.randomInt(0, 2600) / 10000) * 1000) / 1000, why: '', u: null, name: 'Academy instructor', leader: null, house: true }; }
const MGM = v => '$' + Math.round(v).toLocaleString('en-US');
const mgName = u => (S.docs['nations/' + u] || {}).name || 'They';
// settle one finished round. mode: 'solo' (the opponent never played), 'win' / 'lose' / 'tie' against a live opponent, 'gwin' / 'glose' / 'gtie' against a ghost.
// A friendly round moves ratings only: no fee was taken and nothing is paid.
function spyResolve(uid, g, sc, mode) {
  const W = mkWorld(), N = WP.COVERT[g.op].n, opp = g.ghost ? (g.ghost.house ? 'the Academy instructor' : `${g.ghost.name}'s ghost`) : mgName(g.v), need = core.MGAME.need; let r;
  const pay = floor => g.friendly ? { won: 0, xp: 0 } : core.mgPay(W, uid, g.op, g.prize || 0, sc.skill, floor), got = p_ => p_.won ? ` You won ${MGM(p_.won)}${p_.xp ? ` and ${p_.xp} experience` : ''}.` : '';
  if (mode === 'solo') { const p_ = pay(0); r = { ok: p_.won > 0 || (g.friendly && sc.skill >= need), won: p_.won, xp: p_.xp, msg: `${opp} did not play, so you played alone.${g.friendly ? ' It was a friendly round.' : p_.won ? got(p_) : ' You needed a score of 30 or more to win a prize.'}` }; }
  else if (mode === 'win' || mode === 'gwin') { const p_ = pay(sc.skill >= need ? .5 : 0); r = { ok: true, won: p_.won, xp: p_.xp, msg: `You beat ${opp}.${g.friendly ? ' It was a friendly round, so there is no prize.' : p_.won ? got(p_) : ' A score of 30 or more is needed to win a prize.'}` }; }
  else if (mode === 'tie' || mode === 'gtie') r = { ok: false, won: 0, xp: 0, msg: `You and ${opp} tied${g.friendly ? '.' : ', so nobody wins the prize.'}` };
  else if (mode === 'glose') r = { ok: false, won: 0, xp: 0, msg: `${opp} beat your score.${g.friendly ? '' : ' You win nothing this time.'}` };
  else { const dsk = (g.duel && g.duel.score && g.duel.score.skill) || 0; g.defWon = !g.friendly && W.A[g.v] && dsk >= need ? core.mgPay(W, g.v, g.op, core.mgPrize(W, g.v, g.op, g.lvl || 'medium'), dsk, .5) : { won: 0, xp: 0 }; r = { ok: false, won: 0, xp: 0, msg: `${opp} beat your score.${g.friendly ? '' : ' You win nothing this time.'}` }; }
  commit(W); return r; }
// SPY DUELS: a challenge goes to a player who is online; if they accept, both play the same puzzle at the same time and the better score wins.
const DUEL_ANSWER = 20e3, SPYR = new Map(), DUELBY = new Map(); const SPYPR = new Map(); // practice rounds, one per player
// a duel against a player who is online waits for them to accept: 30 seconds, then it is called off (and costs the challenger nothing)
const DUEL_WAIT = 30e3, SPYP = new Map(); // invite id -> { by, v, op, lvl, friendly, at }
const spyPubOf = g => g.pub || null;
const spyOnline = v => [...clients].some(c => c.uid === v) && S.users[v] && !BOTS.isBot(v);
function spyCallOff(id, why) { const P = SPYP.get(id); if (!P) return; SPYP.delete(id); sendTo(P.by, 'spyno', { id, msg: why }); sendTo(P.v, 'spyduelgone', { id }); }
setInterval(() => { const now = Date.now(); for (const [id, P] of SPYP) if (now - P.at > DUEL_WAIT) spyCallOff(id, `${(S.docs['nations/' + P.v] || {}).name || 'They'} did not accept within 30 seconds. The challenge was called off and cost you nothing.`); }, 2000).unref();
const duelNames = MG.DUEL_NAMES;
const mgOut = (uid, g, sc, r) => ({ ok: true, success: !!r.ok, msg: r.msg, score: Math.round(sc.skill * 100), why: sc.why, won: r.won || 0, friendly: !!g.friendly, duel: r.duel || null, rating: r.rating || null, op: g.op, lvl: g.lvl, v: g.ghost ? 'ghost' : g.v, ...MG.reveal(g.op, g.secret), own: S.docs['nations/' + uid] });
function duelSettle(uid, g) { // both scores are in (or the other player never showed up): decide and tell both sides
  const att = g.attScore, def = g.duel && g.duel.score; let r;
  ghostSave(uid, g.op, g.lvl, g.seed, att);
  if (def && g.duel.state === 'done') { const tie = Math.round(att.skill * 100) === Math.round(def.skill * 100), won = !tie && att.skill > def.skill; ghostSave(g.v, g.op, g.lvl, g.seed, def);
    r = spyResolve(uid, g, att, tie ? 'tie' : won ? 'win' : 'lose'); const rated = duelPairOk(uid, g.v), rt = rated ? duelRate(uid, g.v, g.op, tie ? .5 : won ? 1 : 0, 24) : null;
    const cn = mgName(uid), a100 = Math.round(att.skill * 100), d100 = Math.round(def.skill * 100), dw = g.defWon || { won: 0, xp: 0 }, dr = rated ? duelR(g.v, g.op) : null;
    sendTo(g.v, 'spyduelres', { win: !won && !tie, own: S.docs['nations/' + g.v], op: g.op, lvl: g.lvl, v: uid, you: d100, them: a100, rating: dr,
      msg: won ? `${cn} won the duel (their score ${a100}, yours ${d100}). It cost you nothing.` : tie ? `You tied with ${cn} (${d100} each)${g.friendly ? '.' : ', so nobody wins the prize.'}` : `You won the duel against ${cn}! Your score ${d100} beat theirs (${a100}).${g.friendly ? ' It was a friendly round.' : dw.won ? ` Prize: ${MGM(dw.won)}${dw.xp ? ` and ${dw.xp} experience` : ''}.` : ' A score of 30 or more is needed to win a prize.'}` });
    r.duel = { you: a100, them: d100, won, tie, name: mgName(g.v) }; if (rt) r.rating = rt; }
  else r = spyResolve(uid, g, att, 'solo');
  DUELBY.delete(g.id); SPYG.delete(uid); SPYR.set(uid, { id: g.id, at: Date.now(), out: mgOut(uid, g, att, r) }); }
function ghostSettle(uid, g, sc) { const gh = g.ghost, a100 = Math.round(sc.skill * 100), g100 = Math.round(gh.skill * 100), tie = a100 === g100, won = !tie && sc.skill > gh.skill;
  ghostSave(uid, g.op, g.lvl, g.seed, sc); { const seen = S.ghostSeen[uid] || (S.ghostSeen[uid] = []); if (!seen.includes(g.seed)) { seen.unshift(g.seed); S.ghostSeen[uid] = seen.slice(0, 300); } }
  const r = spyResolve(uid, g, sc, tie ? 'gtie' : won ? 'gwin' : 'glose'); r.rating = duelRate(uid, gh.u, g.op, tie ? .5 : won ? 1 : 0, 12, true);
  r.duel = { you: a100, them: g100, won, tie, name: gh.house ? 'Academy instructor' : `${gh.name}'s ghost`, ghost: true };
  if (gh.u && won === false && !tie && S.users[gh.u] && limited('ghostnote:' + gh.u, 3, 6 * HOUR) === false) addNote(gh.u, 'covert', `Your ghost beat ${mgName(uid)} at ${WP.COVERT[g.op].n} (${g100} to ${a100}).`);
  SPYG.delete(uid); return mgOut(uid, g, sc, r); }
setInterval(() => { const now = Date.now(); for (const [uid, g] of SPYG) { if (!g.attScore) continue; const d = g.duel; if (!d) continue;
    if (d.state === 'invited' && now - d.at > DUEL_ANSWER) { d.state = 'gone'; duelSettle(uid, g); } else if (d.state === 'playing' && now - d.t0 > (g.pubTime + 8) * 1000) { d.state = 'gone'; duelSettle(uid, g); } }
  for (const [u, x] of SPYR) if (now - x.at > 10 * 60e3) SPYR.delete(u); }, 1000).unref();
setInterval(() => { const now = Date.now(); for (const [uid, g] of SPYG) if (now - g.t0 > SPY_TTL + (g.pubTime || 0) * 1000) { if (g.duel && g.duel.state === 'done' && !g.attScore) { g.attScore = { skill: 0, why: 'did not finish' }; try { duelSettle(uid, g); } catch (e) {} continue; } SPYG.delete(uid); DUELBY.delete(g.id); try { addNote(uid, 'covert', 'Your duel timed out before you finished, so it ended with no prize.'); } catch (e) {} } }, 15000).unref();
async function spyRoute(p, req, res, me) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (finaleLock()) return send(res, 423, FINALE_LOCK_MSG); { const jl = hcJail(me.id); if (jl) return send(res, 423, jl); }
  const b = await readBody(req, 8192); touch(me.id, req);
  const isOp = op => MG.OPS.includes(op), busy = () => { const old = SPYG.get(me.id); return old && Date.now() - old.t0 < SPY_TTL; };
  // PRACTICE: the same puzzles, free, against nobody. Nothing is spent, nothing happens in the world, and no cooldown starts.
  if (p === '/api/spy/practice') { if (limited('spyp:' + me.id, 12, 60e3)) return send(res, 429, { error: 'Take a short break, then practice again.' });
    const op = String(b.op || ''); if (!isOp(op)) return send(res, 400, { error: 'Unknown game.' }); const lvl = mgLvl(b.lvl);
    if (!S.docs['nations/' + me.id]) return send(res, 400, { error: 'Found a nation first.' });
    const pz = spyPuzzle(op, lvl, mgSeed()), id = rid();
    SPYPR.set(me.id, { id, op, lvl, secret: pz.secret, t0: Date.now() }); return send(res, 200, { ok: true, id, game: pz.pub, practice: true }); }
  if (p === '/api/spy/practicedone') { const g = SPYPR.get(me.id); if (!g || g.id !== String(b.id || '')) return send(res, 400, { error: 'That practice round is over.' }); SPYPR.delete(me.id);
    const sc = spyScore(g, b, g.t0); return send(res, 200, { ok: true, practice: true, score: Math.round(sc.skill * 100), why: sc.why, op: g.op, lvl: g.lvl, ...MG.reveal(g.op, g.secret) }); }
  // GHOST DUEL: race another player's recorded run of the same puzzle (or the Academy instructor when there is none you haven't seen). Half the usual prize.
  if (p === '/api/spy/ghost') { if (limited('spy:' + me.id, 8, 60e3)) return send(res, 429, { error: 'Slow down.' });
    const op = String(b.op || ''); if (!isOp(op)) return send(res, 400, { error: 'Unknown game.' }); const lvl = mgLvl(b.lvl), friendly = !!b.friendly;
    if (busy()) return send(res, 400, { error: 'Finish the game you already started first.' });
    if (prefsOf(me.id).spygames === false) return send(res, 400, { error: 'You opted out of duels. Turn them back on from your Intelligence page to play.' });
    if (!S.docs['nations/' + me.id]) return send(res, 400, { error: 'Found a nation first.' });
    { const g_ = hcGate(me.id, false); if (g_) return send(res, g_.jail ? 423 : 428, g_); }
    const W = mkWorld(); let st = { prize: 0, fee: 0 }; if (!friendly) { try { st = core.mgBegin(W, me.id, op, lvl, null, true); } catch (e) { if (e.user) return send(res, 400, { error: e.message }); throw e; } commit(W); }
    const gh = ghostPick(me.id, op, lvl), pz = spyPuzzle(op, lvl, gh.seed), id = crypto.randomBytes(6).toString('hex');
    SPYG.set(me.id, { id, op, v: null, lvl, seed: gh.seed, prize: st.prize, friendly, ghost: gh, t0: Date.now(), secret: pz.secret, pubTime: pz.pub.time, pub: pz.pub }); SPYR.delete(me.id);
    return send(res, 200, { ok: true, id, game: pz.pub, ghost: { name: gh.name, leader: gh.leader, score: Math.round(gh.skill * 100), house: !!gh.house }, friendly, prize: st.prize, own: S.docs['nations/' + me.id] }); }
  if (p === '/api/spy/start') { if (limited('spy:' + me.id, 8, 60e3)) return send(res, 429, { error: 'Slow down.' });
    const op = String(b.op || ''), v = String(b.v || ''); if (!isOp(op)) return send(res, 400, { error: 'Unknown game.' }); const lvl = mgLvl(b.lvl), friendly = !!b.friendly;
    if (busy()) return send(res, 400, { error: 'Finish the game you already started first.' });
    if (prefsOf(me.id).spygames === false) return send(res, 400, { error: 'You opted out of spy duels. Turn them back on from your Intelligence page to challenge anyone.' });
    if (S.users[v] && prefsOf(v).spygames === false) return send(res, 400, { error: `${mgName(v)} has opted out of spy duels, so you cannot challenge them.` });
    if (v === me.id || !S.docs['nations/' + v] || !S.docs['nations/' + me.id]) return send(res, 400, { error: 'Choose another nation to challenge.' });
    if (!(spyOnline(v) && Date.now() - ((S.docs['online/' + v] || {}).t || 0) < 2 * 60e3)) return send(res, 400, { error: `${mgName(v)} is not online right now. You can only challenge players who were online in the last 2 minutes. Try a ghost duel instead.` });
    if (sharesNetwork(me.id, v)) return send(res, 400, { error: 'You can\'t challenge an account on the same network as yours.' });
    { const g_ = hcGate(me.id, false); if (g_) return send(res, g_.jail ? 423 : 428, g_); }
    for (const [id, P] of SPYP) if (P.by === me.id) return send(res, 400, { error: `You are already waiting for ${mgName(P.v)} to accept.` });
    for (const [, g2] of SPYG) if (g2.v === v && g2.duel && g2.duel.state !== 'gone' && Date.now() - g2.t0 < SPY_TTL) return send(res, 400, { error: `${mgName(v)} is in another duel right now. Try again in a minute.` });
    if (limited('spyinv:' + me.id + ':' + v, 4, 5 * 60e3)) return send(res, 429, { error: 'You have challenged that nation several times just now. Try again in a few minutes.' });
    const W0 = mkWorld(); if (!friendly) { try { core.mgCheck(W0, me.id, op, v, lvl); } catch (e) { if (e.user) return send(res, 400, { error: e.message }); throw e; } }
    const id = crypto.randomBytes(6).toString('hex'); SPYP.set(id, { by: me.id, v, op, lvl, friendly, at: Date.now() });
    sendTo(v, 'spyduel', { id, op, lvl, friendly, what: duelNames[op], by: mgName(me.id), byLeader: null, prize: friendly ? 0 : core.mgPrize(W0, v, op, lvl), pending: true, answer: DUEL_WAIT });
    return send(res, 200, { ok: true, pending: true, id, wait: DUEL_WAIT, name: mgName(v) }); }
  if (p === '/api/spy/finish') { const g = SPYG.get(me.id); if (!g || g.id !== String(b.id || '')) return send(res, 400, { error: 'That game is over.' });
    if (g.attScore) return send(res, 200, { ok: true, pending: true });
    const sc0 = spyScore(g, b); try { actLog(me.id, mkWorld(), { c: 'minigame', op: g.op, lvl: g.lvl, vs: g.ghost ? 'ghost' : g.v, skill: Math.round(sc0.skill * 100) }, true, sc0.why); } catch (e) {}
    if (g.ghost) return send(res, 200, ghostSettle(me.id, g, sc0));
    g.attScore = sc0; if (!g.duel || g.duel.state === 'done' || g.duel.state === 'gone') duelSettle(me.id, g); const done = SPYR.get(me.id);
    return send(res, 200, done && done.id === g.id ? done.out : { ok: true, pending: true, score: Math.round(sc0.skill * 100), why: sc0.why }); }
  if (p === '/api/spy/result') { const x = SPYR.get(me.id); if (x && x.id === String(b.id || '')) return send(res, 200, x.out); return send(res, 200, { ok: true, pending: true }); }
  // a pending duel: the challenged player accepts or declines, the challenger can cancel or check
  if (p === '/api/spy/accept' || p === '/api/spy/decline' || p === '/api/spy/cancel' || p === '/api/spy/status') { const id = String(b.id || ''), P = SPYP.get(id);
    if (p === '/api/spy/status') { if (P && P.by === me.id) return send(res, 200, { ok: true, state: 'pending', left: Math.max(0, DUEL_WAIT - (Date.now() - P.at)) }); const g = SPYG.get(me.id); if (g && g.id === id) return send(res, 200, { ok: true, state: 'go', game: spyPubOf(g), own: S.docs['nations/' + me.id] }); return send(res, 200, { ok: true, state: 'off' }); }
    if (p === '/api/spy/cancel') { if (P && P.by === me.id) spyCallOff(id, 'You called the challenge off.'); return send(res, 200, { ok: true }); }
    if (!P || P.v !== me.id || Date.now() - P.at > DUEL_WAIT) return send(res, 400, { error: 'Too late: that challenge is over.' });
    if (p === '/api/spy/decline') { spyCallOff(id, `${mgName(me.id)} declined. The challenge was called off and cost you nothing.`); return send(res, 200, { ok: true }); }
    if (SPYG.get(me.id) && Date.now() - SPYG.get(me.id).t0 < SPY_TTL) return send(res, 400, { error: 'Finish the game you already started first.' });
    SPYP.delete(id); sendTo(P.v, 'spyduelgone', { id });
    const W = mkWorld(); let st = { prize: 0 }; if (!P.friendly) { try { st = core.mgBegin(W, P.by, P.op, P.lvl, P.v); } catch (e) { const why = e && e.user ? e.message : 'Something went wrong.'; sendTo(P.by, 'spyno', { id, msg: 'Your challenge could not start: ' + why }); return send(res, 400, { error: 'The challenge was called off.' }); } commit(W); }
    const seed = mgSeed(), pz = spyPuzzle(P.op, P.lvl, seed), now = Date.now();
    const g = { id, op: P.op, v: P.v, lvl: P.lvl, seed, prize: st.prize, friendly: !!P.friendly, t0: now, secret: pz.secret, pubTime: pz.pub.time, pub: pz.pub, duel: { state: 'playing', at: now, t0: now } }; SPYG.set(P.by, g); SPYR.delete(P.by); DUELBY.set(id, P.by);
    sendTo(P.by, 'spygo', { id, game: pz.pub, own: S.docs['nations/' + P.by] });
    return send(res, 200, { ok: true, id, game: pz.pub, op: P.op, lvl: P.lvl, friendly: !!P.friendly }); }
  // the challenged player's side of a duel
  if (p === '/api/spy/defend') { const uid = DUELBY.get(String(b.id || '')), g = uid && SPYG.get(uid); if (!g || g.v !== me.id || !g.duel) return send(res, 400, { error: 'Too late: that duel is already over.' });
    if (g.duel.state !== 'playing') return send(res, 400, { error: 'Too late: that duel is already over.' }); g.duel.score = spyScore(g, b, g.duel.t0); g.duel.state = 'done'; if (g.attScore) duelSettle(uid, g);
    return send(res, 200, { ok: true, score: Math.round(g.duel.score.skill * 100), why: g.duel.score.why, ...MG.reveal(g.op, g.secret) }); }
  return send(res, 404, { error: 'Not found.' });
}

// ---------- SEASON FINALE ----------
// A purely visual show in the last minute of a season: a countdown, then every nation with a nuclear program fires missiles at random
// targets in four waves, so the world is exploding as the season ends. Nothing in the game changes (no damage, no stats, no rogue status).
// The season then finishes on the exact second instead of at the next world update, and players see a congratulations screen before
// their page switches back to the real world.
let FIN = null, finDone = null, PRE = null;
// THE BRINK (Dec 4): the 30 seconds before the finale. Purely for show, nothing in the game changes: nations "declare war" on each other in World Chat (only on screen, never saved),
// stealth bombers take off and cross the globe, and the earth shakes a few times. Then the finale's last minute begins.
// everyone who took part in the season, for the roll of names beside the globe during the ending (nation names only; players first, by size)
function finaleNames(W, se) { try { const A = W.A, out = [], seen = new Set(), add = (u, n) => { n = String(n || '').trim(); if (!n || seen.has(n.toLowerCase())) return; seen.add(n.toLowerCase()); out.push({ n, u }); };
    for (const u of Object.keys(A).filter(u => A[u] && A[u].name && !A[u].ai && S.users[u]).sort((a, b) => core.hexesOf(W, b).length - core.hexesOf(W, a).length)) add(u, A[u].name);
    for (const f of S.fallen || []) if (f && f.name && f.u && (se.played || {})[f.u] && S.users[f.u]) add(f.u, f.name);
    return out.slice(0, 150); } catch (e) { return []; } }
function preludeBuild(se, preview) { const W = mkWorld(), A = W.A, start = preview ? Date.now() : se.end - 90000, rnd = n => Math.floor(Math.random() * n);
  const ids = Object.keys(A).filter(u => A[u] && A[u].name && A[u].cap != null && P_OK(A[u].cap) && !(A[u].ai && A[u].ai.boss)).sort((a, b) => (A[a].ai ? 1 : 0) - (A[b].ai ? 1 : 0) || core.hexesOf(W, b).length - core.hexesOf(W, a).length).slice(0, 18);
  const wars = [], flights = [], owned = Object.keys(W.OWN).map(Number); if (ids.length < 2) return { id: 'pre-' + (preview ? 'preview-' : '') + se.id, name: se.name || 'Season', start, wars, flights, shakes: [] };
  const seen = new Set(), order = ids.slice().sort(() => Math.random() - .5);
  for (let i = 0; i < 16; i++) { const a = order[i % order.length]; let b = ids[rnd(ids.length)], g = 0; while ((b === a || seen.has(a + '|' + b)) && g++ < 12) b = ids[rnd(ids.length)]; if (b === a) continue; seen.add(a + '|' + b); seen.add(b + '|' + a);
    wars.push({ at: start + 1500 + i * 1700 + rnd(700), a: A[a].name, b: A[b].name }); }
  for (let i = 0; i < Math.min(12, ids.length * 2); i++) { const u = ids[i % ids.length], pool = owned.filter(h => W.OWN[h].u !== u); if (!pool.length) continue; const h = pool[rnd(pool.length)];
    flights.push({ id: `pre-${se.id}-${i}-${rnd(1e6)}`, from: A[u].cap, h, by: u, to: W.OWN[h].u, at: start + 2500 + i * 1900 + rnd(900) }); }
  return { id: 'pre-' + (preview ? 'preview-' : '') + se.id, name: se.name || 'Season', start, wars, flights, shakes: [5000, 12500, 20000, 26500].map(x => start + x), preview: !!preview, names: finaleNames(W, se) }; }
function finaleBuild(se, preview, addMs) {
  const W = mkWorld(), A = W.A, end = preview ? Date.now() + 60000 + (addMs || 0) : se.end;
  let shooters = Object.keys(A).filter(u => A[u] && A[u].nuke && A[u].cap != null && P_OK(A[u].cap));
  if (!shooters.length) shooters = Object.keys(A).filter(u => A[u] && A[u].cap != null).sort((a, b) => core.hexesOf(W, b).length - core.hexesOf(W, a).length).slice(0, 6); // no nuclear nations: the biggest six put on the show
  const owned = Object.keys(W.OWN).map(Number), L = [];
  for (const u of shooters) [30, 24, 18, 13].forEach((w, i) => { const pool = owned.filter(h => W.OWN[h].u !== u); if (!pool.length) return; const h = pool[Math.floor(Math.random() * pool.length)];
    L.push({ id: `fin-${se.id}-${u}-${i}`, from: A[u].cap, h, by: u, to: W.OWN[h].u, at: end - w * 1000 + Math.floor(Math.random() * 3500) }); });
  let lead = null; if (preview) { try { lead = S.seasons.cur ? seasonTable(W, S.seasons.cur).slice(0, 3).map(x => W.A[x.u] && W.A[x.u].name).filter(Boolean) : null; } catch (e) {} }
  return { id: (preview ? 'preview-' : '') + se.id, name: se.name || 'Season', end, launches: L, preview: !!preview, lead, names: finaleNames(W, se) };
}
// during the ending (The Brink and the final minute) the game is frozen: no more actions, everyone just watches the season end
const finaleLock = () => { const se = S.seasons && S.seasons.cur, now = Date.now(); return !!(se && se.status === 'live' && se.end && now >= se.end - 90000); }; // from the first second of The Brink (90 s before the end)
const FINALE_LOCK_MSG = { error: 'The season is ending. Everything is locked while the finale plays.' };
// a player who was not online for the finale sees it once, as a replay, the next time they open the game (until the next season starts)
function finaleReplayFor(uid) { const F = S.finaleLast, now = Date.now(); if (!F || !uid || F.seen[uid] || now < F.end + 20000) return null; const u = S.users[uid]; if (!u || (u.created && u.created > F.end)) return null;
  const end = now + 62000; return { id: 'replay-' + F.id, rid: F.id, name: F.name, end, now, replay: true, top: F.top || null, launches: F.launches.map(L => ({ ...L, at: end + L.rel })) }; }
function P_OK(h) { return Number.isInteger(+h) && +h >= 0 && +h < core.P.length; }
setInterval(() => { const se = S.seasons && S.seasons.cur, now = Date.now(); if (!se || se.status !== 'live' || !se.end) return;
  if (PRE !== se.id && now >= se.end - 90000 && now < se.end - 62000) { PRE = se.id; try { broadcast('prelude', { ...preludeBuild(se, false), now }); } catch (e) { logErr('Finale prelude could not start: ' + (e.stack || e)); } }
  if ((!FIN || FIN.id !== se.id) && now >= se.end - 60000 && now < se.end) { try { FIN = finaleBuild(se, false); broadcast('finale', { ...FIN, now }); S.finaleLast = { id: FIN.id, name: FIN.name, end: FIN.end, top: null, launches: FIN.launches.map(L => ({ ...L, rel: L.at - FIN.end })), seen: Object.fromEntries([...clients].map(c => [c.uid, 1])) }; } catch (e) { logErr('Season finale could not start: ' + (e.stack || e)); } }
  if (now >= se.end && finDone !== se.id) { finDone = se.id; if (S.finaleLast && S.finaleLast.id === se.id) for (const c of clients) S.finaleLast.seen[c.uid] = 1; try { const W = mkWorld(); seasonTick(W); W.welcome = null; commit(W); } catch (e) { logErr('Season finish at the end of the finale failed: ' + (e.stack || e)); } }
}, 1000).unref();

// ---------- FRESH-START SEASONS ----------
// The real world is saved to a file and set aside; everyone founds a new nation in an empty world for the season; when it ends,
// the real world comes back exactly as it was saved and the prizes are paid into each player's real nation.
// Accounts, chat, mail, notes, the Hall of Fame, casino records and admin data are never touched.
const FRESH_FILE = path.join(DATA_DIR, 'season-realworld.json');
const FRESH_KEYS = ['real', 'fin', 'pc', 'council', 'blocs', 'crisis', 'crisisHist', 'games', 'gamesHist', 'dis', 'camps', 'nextCamp', 'pirates', 'nextPir', 'wex', 'ww', 'nextGames', 'nextDis', 'nextCrisis', 'event', 'nextEvent', 'lastEventKey', 'fallen', 'nukes', 'strikes', 'strikeLog', 'ntests', 'ntestPending', 'burn', 'bm', 'freedQ', 'freedLast', 'freedAt', 'bossFell', 'bossAnn', 'bossRem', 'overPause', 'overPauseSet', 'mkt', 'scoreHist'];
// Things that live outside the nations but must not leak between the real world and a season: the Space Race firsts, the two casino jackpot pots and the share prices.
function freshSepSnap() { try { return { space: (S.late && S.late.space) || null, jp: S.casino && S.casino.jp ? S.casino.jp.pot : null, jp2: S.casino && S.casino.jp2 ? S.casino.jp2.pot : null, sx: S.sx && S.sx.p ? { p: { ...S.sx.p }, F: { ...(S.sx.F || {}) } } : null }; } catch (e) { return null; } }
// An auction or Mystery Box that is still open when the world changes is closed with no winner. Bids made with real money go back first (refund); season bids end with the season nation.
function lateVoid(refund, why) { try { pmVoid(refund, why); } catch (e) {} try { if (!S.late) return; const now = Date.now(), out = [];
    for (const [key, ic, nm_, nx] of [['auc', '🔨', 'World Auction', 'aucNext'], ['box', '🎁', 'Mystery Box auction', 'boxNext'], ['pkt', '🪙', 'Pocket Auction', 'pktNext']]) { const a = S.late[key]; if (!a) continue; const top = a.top, d = top && S.docs['nations/' + top.u];
      if (refund && top && d) { applyGrant(d, { cash: top.amt, log: `${ic} The ${nm_} was closed because ${why}. Your bid of ${WP.moneyS(top.amt)} is back in your treasury.` }); if (S.users[top.u]) addNote(top.u, 'economy', `${ic} The ${nm_} was closed because ${why}. Your bid of ${WP.moneyS(top.amt)} is back in your treasury.`); }
      S.late[key] = null; if (!(S.late[nx] > now + 6 * HOUR)) S.late[nx] = now + 6 * HOUR; out.push(`${nm_}${top ? ` (top bid ${WP.moneyS(top.amt)}${refund ? ', refunded' : ''})` : ''}`); }
    if (out.length) audit('System', 'Open auctions closed with no winner', `${why}: ${out.join('; ')}`); } catch (e) { logErr('lateVoid: ' + (e.stack || e)); } }
function freshSepRestore(snap) { const now = Date.now(), did = [];
  try { if (!snap.keys || !snap.keys.pc || !snap.keys.pc.co) S.pc = { co: {} }; } catch (e) {}
  try { if (!snap.keys || !snap.keys.fin) S.fin = finNew(); finFix(); } catch (e) {}
  try { lateVoid(false, 'the season ended'); } catch (e) {}
  try { const sp = snap.sep && snap.sep.space; if (S.late) { if (sp && sp.firsts) { S.late.space = sp; did.push('Space Race firsts restored'); } else { const F = {}, SP = core.SPACE; SP.stages.forEach((St, i) => { const c = Object.entries(S.docs).filter(([k, n]) => k.startsWith('nations/') && n && (n.space || 0) > i && (n.badges || []).some(b => b && b.k === 'space' + i)).sort((x, y) => (y[1].spaceFirst || 0) - (x[1].spaceFirst || 0))[0]; if (c) F[i] = { u: c[0].slice(8), name: c[1].name, t: c[1].spaceT || snap.t || now }; }); S.late.space = { firsts: F }; did.push(`Space Race firsts rebuilt from the real nations (${Object.keys(F).length})`); } } } catch (e) { logErr('sep space: ' + (e.stack || e)); }
  try { const seed = core.CASINO.jp.seed, q = snap.sep || {}; if (S.casino) { if (S.casino.jp) S.casino.jp.pot = q.jp > 0 ? q.jp : seed; if (S.casino.jp2) S.casino.jp2.pot = q.jp2 > 0 ? q.jp2 : seed; did.push('jackpots back to their real-world size'); } } catch (e) { logErr('sep jackpots: ' + (e.stack || e)); }
  try { const X = S.sx; if (X && X.p) { let P = null, F = null; if (snap.sep && snap.sep.sx && snap.sep.sx.p) { P = snap.sep.sx.p; F = snap.sep.sx.F || {}; } else { const h = (X.hr || []).filter(x => x && x.t <= (snap.t || 0) && Array.isArray(x.p)).pop(); if (h) { P = {}; SXK.forEach((k, i) => { if (h.p[i] > 0) P[k] = h.p[i] * ((X.F || {})[k] || 1); }); } }
      if (P && SXK.every(k => P[k] > 0)) { for (const k of SXK) X.p[k] = P[k]; if (F) X.F = { ...F }; X.mom = {}; X.pull = {}; X.jump = {}; try { const fd = X.fd; if (fd && fd.anc && fd.e) for (const k of SXK) if (fd.e[k] > 0) fd.anc[k] = X.p[k] / fd.e[k]; X.an = {}; X.er = {}; } catch (e) {} /* Dec 5: fair values go back with the prices. Before, the real prices came back but fair value stayed where the season had left it, which is why every company showed as far too expensive */ did.push('share prices back to where the real world left them'); } } } catch (e) { logErr('sep prices: ' + (e.stack || e)); }
  if (did.length) audit('System', 'Season kept separate from the real world', did.join('; ')); }
function freshSave(se) { wgFinishAll('The world changed.');
  const nations = {}; for (const [k, v] of Object.entries(S.docs)) if (k.startsWith('nations/')) nations[k.slice(8)] = v;
  const meta_ = {}; for (const [u, m] of Object.entries(S.meta)) if (m && (m.fallen || m.rem)) meta_[u] = { fallen: m.fallen || null, rem: m.rem || null };
  const snap = { v: 1, map2: !!S.map2, map3: !!S.map3, t: Date.now(), season: se.id, name: se.name, nations, keys: Object.fromEntries(FRESH_KEYS.map(k => [k, S[k] === undefined ? null : S[k]])), meta: meta_, rh: RH , sep: freshSepSnap() };
  const txt = JSON.stringify(snap), tmp = FRESH_FILE + '.tmp';
  fs.writeFileSync(tmp, txt); fs.renameSync(tmp, FRESH_FILE);
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); fs.writeFileSync(path.join(BACKUP_DIR, `season-realworld-${se.id}.json`), txt); } catch (e) { logErr('Could not write the second copy of the real world: ' + e.message); }
  // read it back before anything is cleared: the real world is only set aside once its copy is proven good
  const back = JSON.parse(fs.readFileSync(FRESH_FILE, 'utf8'));
  if (!back || back.season !== se.id || Object.keys(back.nations || {}).length !== Object.keys(nations).length) throw new Error('The saved copy of the real world did not read back correctly.');
  return Object.keys(nations).length;
}
function freshClear() {
  const now = Date.now();
  for (const k of Object.keys(S.docs)) if (k.startsWith('nations/')) delete S.docs[k];
  S.council = { props: [], active: {} }; S.blocs = Object.create(null); S.crisis = null; S.crisisHist = []; S.games = null; S.gamesHist = []; S.wild = {}; S.dis = []; S.camps = []; S.nextCamp = 0; S.pirates = []; S.nextPir = 0; S.ww = null;
  S.nextGames = now + 12 * HOUR; S.nextDis = now + 3 * HOUR; S.nextCrisis = now + 36 * HOUR; S.event = null; S.nextEvent = now + 6 * HOUR; S.lastEventKey = null;
  S.scoreHist = {}; /* a season ranks only what is done in the season: the real world's score history is saved with it and comes back at the end */ S.fallen = []; S.nukes = []; S.strikes = []; S.strikeLog = []; S.ntests = []; S.ntestPending = []; S.burn = {}; S.bm = { list: [] }; S.freedQ = 0; S.freedLast = []; S.freedAt = 0; S.bossFell = 0; S.overPause = 0; S.overPauseSet = 1;
  for (const m of Object.values(S.meta)) if (m) { m.fallen = null; m.rem = {}; }
  S.mkt = { on: !!(S.mkt && S.mkt.on), sup: S.mkt ? S.mkt.sup : undefined }; // a fresh world gets a freshly primed market
  S.pc = { co: {} }; // player companies belong to their own world
  S.fin = finNew(); // and so do new listings, funds, options, bonds between players and term deposits
  RH = []; rhGz = null; try { fs.writeFileSync(RANK_FILE, '[]'); } catch (e) {} if (S.tb) { S.tb.sheets = {}; S.tb.sacc = {}; }
  try { const seed = core.CASINO.jp.seed; if (S.casino) { if (S.casino.jp) S.casino.jp.pot = seed; if (S.casino.jp2) S.casino.jp2.pot = seed; } } catch (e) {} // the season gets its own jackpots; the real ones are saved with the real world
}
// the world loop's copy of the old world must never be written back after the switch
function freshDropW(W) { if (!W) return; W.changed = new Set(); for (const k of Object.keys(W.A)) delete W.A[k]; W.OWN = {}; W.fallen = []; W.strikeFx = []; W.armFx = null; W.nukeFx = []; W.ntestFx = []; W.casinoEv = null; W.welcome = null; } // nothing from the old world (a missile, a test, a strike) may land in the new one
function freshBegin(W, se) {
  pkCashAll('A season is starting'); // chips go home to the real nations before the real world is saved
  lateVoid(true, 'a season is starting'); // real bids go home too
  const n = freshSave(se); freshClear(); freshDropW(W); SW = null; publicCache = null;
  S.fresh = { id: se.id, t: Date.now(), nations: n }; S.moneyLog = []; persist(true); // the check-up compares money with a day ago: a different world must not look like a 98% crash
  audit('System', 'Fresh season world started', `${se.name}: real world (${n} nations) saved to ${path.basename(FRESH_FILE)}`);
  setTimeout(() => broadcast('reload', { t: Date.now() }), 200);
}
// A fresh season gives everyone a brand-new nation, but past champions keep their champion perks (gold flag frame, champion colours):
// their "Champion" badges and 1st-place titles are copied from the saved real world onto their season nation.
let REAL_CH = null;
function realChamps() { if (!S.fresh) return null; if (REAL_CH && REAL_CH.id === S.fresh.id) return REAL_CH.m; const m = {}; let snap = null;
  try { snap = JSON.parse(fs.readFileSync(FRESH_FILE, 'utf8')); } catch (e) { try { const alt = path.join(BACKUP_DIR, `season-realworld-${S.fresh.id}.json`); snap = JSON.parse(fs.readFileSync(alt, 'utf8')); } catch (e2) {} }
  for (const [id, n] of Object.entries((snap && snap.nations) || {})) { const b = (n.badges || []).filter(x => x && x.k === 'champion'), t = (n.titles || []).filter(x => x && x.r === 1); if (b.length || t.length) m[id] = { b, t }; }
  REAL_CH = { id: S.fresh.id, m }; return m; }
function champCarry(n, u) { const m = realChamps(), c = m && m[u]; if (!n || !c) return false; let ch = false;
  for (const b of c.b) if (!(n.badges || []).some(x => x.k === 'champion' && x.t === b.t)) { n.badges = [...(n.badges || []), b].slice(-60); ch = true; }
  for (const t of c.t) if (!(n.titles || []).some(x => x.r === 1 && x.t === t.t)) { n.titles = [...(n.titles || []), t].slice(-30); ch = true; }
  return ch; }
setImmediate(() => { try { if (!S.fresh) return; let k = 0; for (const [key, n] of Object.entries(S.docs)) if (key.startsWith('nations/') && champCarry(n, key.slice(8))) k++; if (k) { audit('System', 'Champion perks carried into the season', `${k} past champion${k > 1 ? 's' : ''}`); persist(); } } catch (e) { logErr('Champion carry: ' + (e.stack || e)); } });
// Trade routes and alliance project stages cost a fifth in a fresh-start season (Nov 29). Whatever was paid this season before that gets 80% back.
setTimeout(() => { try { if (S.migSeasCost1 || !S.fresh) return; S.migSeasCost1 = 1; const W = mkWorld(), out = { routes: [], blocs: [] }, parse = x => { const m = /\(\$([\d,.]+)\s*([KMBT])?\)/.exec(x || ''); return m ? Math.round(+m[1].replace(/,/g, '') * ({ K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2]] || 1)) : 0; };
  for (const [u, n] of Object.entries(W.A)) { if (n.ai) continue; for (const v of ((n.up || {}).routes || [])) { if (!W.A[v]) continue; const lg = (n.log || []).find(e => (e.x || '').startsWith(`Trade route opened with ${W.A[v].name} (`)); let paid = lg ? parse(lg.x) : 0; if (!paid) { try { paid = Math.min(15e6, Math.round(core.routeCost(W, u, v) / .2)); } catch (e) { paid = 0; } } /* no saved price: most routes opened early in the season near the $10M floor, so the estimate is capped */
      const back = Math.round(paid * .8); if (back <= 0) continue; const d = S.docs['nations/' + u]; core.finSync(null, d); d.cash = (d.cash || 0) + back; core.finSync(null, d, 'rewards'); d.log = [{ t: Date.now(), x: `Trade routes now cost a fifth during the season: ${WP.moneyS(back)} back for your route with ${W.A[v].name}.` }, ...(d.log || [])].slice(0, 120); out.routes.push({ name: n.name, to: W.A[v].name, back, est: !lg });
      addNote(u, 'economy', `🚢 Trade routes now cost a fifth during the season, so you got ${WP.moneyS(back)} back for your route with ${W.A[v].name}.`); } }
  for (const b of Object.values(S.blocs || {})) { if (!b || !b.log) continue; const st = b.log.filter(e => /built stage \d+ of \d+ of the/.test(e.x || '')); let paid = st.reduce((a, e) => a + parse(e.x), 0); const fin = b.log.filter(e => / completed! /.test(e.x || '')).length; const last = st.length ? parse(st[0].x) : 25e6; paid += fin * Math.max(25e6, last);
    const back = Math.round(paid * .8); if (back <= 0) continue; b.bank = (b.bank || 0) + back; b.log = [{ t: Date.now(), x: `Alliance projects now cost a fifth during the season: ${WP.moneyS(back)} was paid back into the alliance treasury.` }, ...b.log].slice(0, 30); out.blocs.push({ name: b.name, back });
    for (const m of b.members || []) addNote(m, 'diplo', `🏛 Alliance projects now cost a fifth during the season, and stages take 1 hour. ${WP.moneyS(back)} was paid back into your alliance treasury.`); }
  S.seasCostBack = { t: Date.now(), ...out }; audit('System', 'Season prices for trade routes and alliance projects', `refunded ${out.routes.length} routes and ${out.blocs.length} alliances`); persist(true); } catch (e) { logErr('Season cost refund: ' + (e.stack || e)); } }, 6000);
function freshRestore(by, why) {
  try { pkCashAll(null); } catch (e) {}
  let snap = null, src = FRESH_FILE;
  try { snap = JSON.parse(fs.readFileSync(FRESH_FILE, 'utf8')); } catch (e) { const id = S.fresh && S.fresh.id; const alt = id && path.join(BACKUP_DIR, `season-realworld-${id}.json`); if (alt && fs.existsSync(alt)) { snap = JSON.parse(fs.readFileSync(alt, 'utf8')); src = alt; } }
  if (!snap || snap.v !== 1 || !snap.nations) throw Object.assign(new Error('The saved real world could not be found or read. Nothing was changed.'), { status: 500 });
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); fs.writeFileSync(path.join(BACKUP_DIR, `season-world-final-${snap.season}-${Date.now()}.json`), JSON.stringify(gameState())); } catch (e) {}
  const now = Date.now();
  for (const k of Object.keys(S.docs)) if (k.startsWith('nations/')) delete S.docs[k];
  const gone = Object.keys(snap.nations).filter(id => !S.users[id] && !BOTS.isBot(id)); // players who deleted their account during the season
  for (const [id, n] of Object.entries(snap.nations)) { if (gone.includes(id)) continue; n.lastTick = now; if (n.nextCard && n.nextCard < now) n.nextCard = now + 10 * 60e3; if (gone.length && n.rel) for (const g of gone) delete n.rel[g]; S.docs['nations/' + id] = n; }
  for (const k of FRESH_KEYS) S[k] = snap.keys[k] === null || snap.keys[k] === undefined ? (k === 'scoreHist' ? {} : k === 'blocs' ? Object.create(null) : k === 'mkt' ? { on: !!(S.mkt && S.mkt.on), sup: S.mkt ? S.mkt.sup : undefined } : S[k]) : snap.keys[k];
  S.blocs = Object.assign(Object.create(null), S.blocs || {}); if (gone.length) for (const [bid, b] of Object.entries(S.blocs)) { b.members = (b.members || []).filter(m => !gone.includes(m)); if (!b.members.length) { delete S.blocs[bid]; continue; } b.co = (b.co || []).filter(m => !gone.includes(m) && b.members.includes(m)); if (gone.includes(b.leader)) { b.leader = b.co[0] || b.members[0]; b.co = b.co.filter(m => m !== b.leader); } } if (!S.council) S.council = { props: [], active: {} }; if (!S.bm || !Array.isArray(S.bm.list)) S.bm = { list: [] }; if (!S.burn) S.burn = {};
  for (const m of Object.values(S.meta)) if (m) { m.fallen = null; m.rem = {}; }
  for (const [u, x] of Object.entries(snap.meta || {})) { const m = meta(u); m.fallen = x.fallen || null; m.rem = x.rem || {}; }
  RH = Array.isArray(snap.rh) ? snap.rh : []; rhGz = null; try { fs.writeFileSync(RANK_FILE, JSON.stringify(RH)); } catch (e) {} if (S.tb) { S.tb.sheets = {}; S.tb.sacc = {}; }
  try { freshSepRestore(snap); } catch (e) { logErr('Season separation: ' + (e.stack || e)); }
  S.fresh = null; SW = null; publicCache = null; S.moneyLog = []; persist(true); // the restored world is on disk before the save file is retired
  try { if (!S.map2) map2Switch('the real world came back'); else if (!snap.map2) { map2GrantAll(); persist(true); } } catch (e) { logErr('Bigger map switch failed: ' + (e.stack || e)); }
  try { if (S.map3 && !snap.map3) { const d_ = {}; for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n) d_[k.slice(8)] = n; map3Move(d_); map3World(); persist(true); } } catch (e) { logErr('Real-border map move after the season failed: ' + (e.stack || e)); }
  try { blocRepair(); } catch (e) {}
  try { ntestSweep(); } catch (e) {}
  try { fs.renameSync(src, path.join(DATA_DIR, `season-realworld-restored-${snap.season}-${now}.json`)); } catch (e) {}
  audit(by || 'System', 'Real world restored', `${snap.name || 'season'}: ${Object.keys(snap.nations).length - gone.length} nations back${gone.length ? `, ${gone.length} skipped (account deleted)` : ''}${why ? ' (' + why + ')' : ''}`);
  setTimeout(() => broadcast('reload', { t: Date.now() }), 200);
  return snap;
}
// ---------- CHAOS WORLD ----------
// The admin can switch the game into a temporary "chaos" copy of the world at any time, even mid-season: the real world is saved to a
// file first (and read back to prove it's good), then everyone keeps playing their own nation with every weapon unlocked, a huge war
// chest and timers 90% faster. When the time runs out the saved real world comes back exactly as it was, and its timers are moved on
// by the length of the event so nothing ran out while it was set aside. Accounts, chat, mail, Helpdesk, donations, moderation and
// Cheat watch are never touched.
const CHAOS_FILE = path.join(DATA_DIR, 'chaos-realworld.json');
const CHAOS_KEYS = [...FRESH_KEYS, 'casino'];
const CHAOS_OPT = { army: { troops: 5e5, air: 2000, ships: 300 }, mins: [15, 30, 60, 120, 180], speed: [4, 10, 20, 30], nukes: [1, 2, 3], nukeMax: 3, chest: { small: 5e11, big: 5e12, huge: 5e13 }, res: { small: 2e5, big: 2e6, huge: 2e7 } };
const CHAOS_XP = 12000; // the highest rank any weapon needs (Sovereign)
const chaosOn = () => !!(S.chaos && S.chaos.on);
const CHAOS_LOCK = { error: 'Chaos world is running. Anything changed in the world now would be lost when the real world comes back. End Chaos world first (Admin → Chaos world).' };
function chaosMaxEnd() { const se = S.seasons && S.seasons.cur; return se && se.status === 'live' && se.end ? se.end - 15 * 60e3 : Infinity; } // must be over well before a season's finale
// timers in the saved world are moved on by the length of the event, so a shield or a cooldown has the same time left afterwards
const CHAOS_TKEY = /^(t|until|end|ready|next|exp|at|go|since)$|T$|At$|Until$|^next|shield|regroup|blockade|Ban$|rogue|Warn$|Hit$|winter|fallout|nuked|nukeTax|iaea/;
function chaosShift(o, from, to, d, all, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 6) return;
  for (const k of Object.keys(o)) { const v = o[k];
    if (typeof v === 'number') { if (v > from && v < to && (all || CHAOS_TKEY.test(k))) o[k] = v + d; }
    else if (v && typeof v === 'object') chaosShift(v, from, to, d, all || k === 'cd' || k === 'unrest' || k === 'gpfail' || k === 'cb', depth + 1);
  }
}
function chaosSave() { wgFinishAll('The world changed.');
  const nations = {}; for (const [k, v] of Object.entries(S.docs)) if (k.startsWith('nations/')) nations[k.slice(8)] = v;
  const meta_ = {}; for (const [u, m] of Object.entries(S.meta)) if (m) meta_[u] = { fallen: m.fallen || null, rem: m.rem || null };
  const snap = { v: 1, map2: !!S.map2, map3: !!S.map3, t: Date.now(), nations, keys: Object.fromEntries(CHAOS_KEYS.map(k => [k, S[k] === undefined ? null : S[k]])), meta: meta_, rh: RH, fresh: S.fresh || null };
  const txt = JSON.stringify(snap), tmp = CHAOS_FILE + '.tmp';
  fs.writeFileSync(tmp, txt); fs.renameSync(tmp, CHAOS_FILE);
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); fs.writeFileSync(path.join(BACKUP_DIR, `chaos-realworld-${snap.t}.json`), txt); } catch (e) { logErr('Could not write the second copy of the world before Chaos world: ' + e.message); }
  const back = JSON.parse(fs.readFileSync(CHAOS_FILE, 'utf8'));
  if (!back || back.t !== snap.t || Object.keys(back.nations || {}).length !== Object.keys(nations).length) throw new Error('The saved copy of the world did not read back correctly. Chaos world was not started.');
  return { t: snap.t, n: Object.keys(nations).length, file: path.join(BACKUP_DIR, `chaos-realworld-${snap.t}.json`) };
}
function chaosNukes(n, k) { const now = Date.now(); if (!n.nuke) n.nuke = now - 30 * 864e5; let armed = n.warhead && (n.warhead === 2 || n.warhead.ready <= now) ? 1 : 0; const room = Math.max(0, CHAOS_OPT.nukeMax - armed - (n.whStock || 0)); k = Math.min(k, room); if (k <= 0) return; if (!armed) { n.warhead = { t: now, ready: now }; k--; } n.whStock = (n.whStock || 0) + Math.max(0, k); n.nukeBan = 0; } // never more than 3 warheads per nation in Chaos world (Dec 6: was 2) // k more launchable warheads: one armed, the rest in the stockpile
function chaosArm(n, o) { // what every nation gets in the chaos copy
  if (o.unlock) { n.tech = Math.max(n.tech || 0, 400); n.xp = Math.max(n.xp || 0, CHAOS_XP); }
  n.cash = Math.max(n.cash || 0, CHAOS_OPT.chest[o.chest]); n.res = n.res || {}; for (const r of ['food', 'oil', 'steel', 'goods']) n.res[r] = Math.max(n.res[r] || 0, CHAOS_OPT.res[o.chest]);
  n.spies = Math.max(n.spies || 0, 200); n.cd = {}; n.regroup = 0; n.debt = 0;
  const A = CHAOS_OPT.army; n.troops = Math.max(n.troops || 0, A.troops); n.air = Math.max(n.air || 0, A.air); n.ships = Math.max(n.ships || 0, A.ships); // a minimum army, so a new nation is not left with nothing (bigger armies are kept as they are)
  if (o.nukes > 0) chaosNukes(n, o.nukes);
  if (o.noShield) n.shield = 0;
}
function chaosBegin(W, by, o) {
  if (chaosOn()) throw Object.assign(new Error('Chaos world is already running.'), { status: 400 });
  const se = S.seasons && S.seasons.cur; if (se && se.status !== 'live' && se.start && se.start < Date.now() + o.mins * 60e3 + 10 * 60e3) throw Object.assign(new Error('A season is about to start. Run Chaos world after it has started.'), { status: 400 });
  const end = Date.now() + o.mins * 60e3; if (end > chaosMaxEnd()) throw Object.assign(new Error(`The season ends at ${new Date(se.end).toLocaleString('en-US', { timeZone: 'America/Denver' })} Mountain. Chaos world must finish at least 15 minutes before that: choose a shorter time.`), { status: 400 });
  try { pkCashAll('Chaos world is starting'); } catch (e) {}
  const sv = chaosSave(); freshDropW(W);
  const start = {}; const W0 = mkWorld();
  for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n) continue; const u = k.slice(8); start[u] = { provs: core.hexesOf(W0, u).length, name: n.name }; chaosArm(n, o); }
  S.chaos = { on: true, t: sv.t, end, by, o, start, nations: sv.n, lastDrop: Date.now(), drops: 0 };
  if (S.testLab && S.testLab.on) { S.chaos.lab = true; S.testLab.on = false; try { labStop(); } catch (e) {} }
  SW = null; publicCache = null; S.moneyLog = []; persist(true);
  audit(by, 'Chaos world started', `${o.mins} min, timers ×${o.speed} faster, ${o.chest} war chest. Real world (${sv.n} nations) saved to ${path.basename(sv.file)}`);
  systemMessage(`💥 CHAOS WORLD for ${o.mins >= 60 ? (o.mins / 60) + ' hour' + (o.mins > 60 ? 's' : '') : o.mins + ' minutes'}! Every weapon is unlocked, everyone has a huge war chest and timers run ${o.speed}× faster. Nothing here is permanent: when it ends the real world comes back exactly as it was.${o.nukes ? ` Every nation starts with ${o.nukes} nuclear warhead${o.nukes > 1 ? 's' : ''}.` : ''}`);
  broadcast('config', effCfg()); setTimeout(() => broadcast('reload', { t: Date.now() }), 300);
}
function chaosStandings(W) {
  const st = S.chaos.start || {}; return Object.keys(W.A).filter(u => !W.A[u].ai && S.users[u] && !S.users[u].test).map(u => { const p = core.hexesOf(W, u).length, s = st[u]; const bty = ((S.chaos.bounty || {})[u]) || 0; return { u, name: W.A[u].name, color: W.A[u].color, provs: p, gain: p - (s ? s.provs : 0) + bty, bounty: bty, power: Math.round(core.power(W, u)), joined: !s }; })
    .sort((a, b) => b.gain - a.gain || b.power - a.power);
}
function chaosEnd(by, why) {
  if (!S.chaos || !S.chaos.on) return null;
  let snap = null; try { snap = JSON.parse(fs.readFileSync(CHAOS_FILE, 'utf8')); } catch (e) {}
  if (!snap || snap.v !== 1 || !snap.nations || snap.t !== S.chaos.t) { const alt = path.join(BACKUP_DIR, `chaos-realworld-${S.chaos.t}.json`); try { snap = JSON.parse(fs.readFileSync(alt, 'utf8')); } catch (e) { snap = null; } }
  if (!snap || !snap.nations) { logErr('Chaos world: the saved real world could not be read'); throw Object.assign(new Error('The saved real world could not be read. Nothing was changed; Chaos world keeps running. Check the backups folder.'), { status: 500 }); }
  let rank = []; try { rank = chaosStandings(mkWorld()); } catch (e) {}
  try { pkCashAll(null); } catch (e) {}
  const now = Date.now(), d = now - snap.t, t0 = snap.t;
  for (const k of Object.keys(S.docs)) if (k.startsWith('nations/')) delete S.docs[k];
  const gone = Object.keys(snap.nations).filter(id => !S.users[id] && !BOTS.isBot(id));
  for (const [id, n] of Object.entries(snap.nations)) { if (gone.includes(id)) continue; chaosShift(n, t0, t0 + 400 * 864e5, d, false); n.lastTick = now; if (gone.length && n.rel) for (const g of gone) delete n.rel[g]; S.docs['nations/' + id] = n; }
  for (const k of CHAOS_KEYS) { const v = snap.keys[k]; S[k] = v === null || v === undefined ? (k === 'blocs' ? Object.create(null) : S[k]) : v; }
  for (const k of ['council', 'crisis', 'games', 'dis', 'event', 'nukes', 'strikes', 'ntests', 'ntestPending', 'bm']) chaosShift(S[k], t0, t0 + 400 * 864e5, d, false);
  for (const k of ['nextGames', 'nextDis', 'nextCrisis', 'nextEvent', 'overPause']) if (typeof S[k] === 'number' && S[k] > t0) S[k] += d;
  S.blocs = Object.assign(Object.create(null), S.blocs || {}); chaosShift(S.blocs, t0, t0 + 400 * 864e5, d, false);
  if (gone.length) for (const [bid, b] of Object.entries(S.blocs)) { b.members = (b.members || []).filter(m => !gone.includes(m)); if (!b.members.length) { delete S.blocs[bid]; continue; } b.co = (b.co || []).filter(m => !gone.includes(m) && b.members.includes(m)); if (gone.includes(b.leader)) { b.leader = b.co[0] || b.members[0]; b.co = b.co.filter(m => m !== b.leader); } }
  if (!S.council) S.council = { props: [], active: {} }; if (!S.bm || !Array.isArray(S.bm.list)) S.bm = { list: [] }; if (!S.burn) S.burn = {};
  for (const [u, x] of Object.entries(snap.meta || {})) { const m = meta(u); m.fallen = x.fallen || null; m.rem = x.rem || {}; }
  for (const [u, m] of Object.entries(S.meta)) if (m && !(snap.meta || {})[u]) { m.fallen = null; m.rem = {}; }
  RH = Array.isArray(snap.rh) ? snap.rh : RH; rhGz = null; try { fs.writeFileSync(RANK_FILE, JSON.stringify(RH)); } catch (e) {}
  // the chaos notifications go too: the bell shows the real world again
  for (const u of Object.keys(S.notes)) S.notes[u] = (S.notes[u] || []).filter(x => !(x.t >= t0 && x.t <= now));
  const lab = S.chaos.lab, o = S.chaos.o, mins = Math.round(d / 60e3);
  const top = rank.filter(r => S.docs['nations/' + r.u] && r.gain > 0).slice(0, 3), day = new Date(t0).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Denver' });
  let recap = null; try { recap = chaosRecap(rank); } catch (e) { logErr('chaos recap: ' + e.message); }
  S.chaosLast = { t: t0, end: now, by: S.chaos.by, endBy: by || 'System', why: why || '', mins, o, rank, top: top.map(r => r.name), recap };
  // champions keep something real: a badge on their nation page, and a little prestige when at least three players took part
  { const P3 = [5, 3, 2], IC = ['💥', '🥈', '🥉'], T = ['Chaos Champion', 'Chaos runner-up', 'Chaos third place'], real = rank.filter(r => r.gain > 0).length >= 3;
    top.forEach((r, i) => { if (!S.users[r.u]) return; seasonGrant(r.u, { cash: 0, xp: 0, titles: [], badges: [{ s: 'chaos', k: 'chaos' + (i + 1), ic: IC[i], t: `${T[i]} (${day})` }], lines: [], log: `${IC[i]} ${T[i]} of the Chaos world on ${day}.` });
      const n = S.docs['nations/' + r.u]; if (n && real) n.prestige = (n.prestige || 0) + P3[i]; if (recap && recap.top[i]) recap.top[i].prize = `${IC[i]} badge${real ? ` + ${P3[i]} prestige` : ''}`; }); }
  S.chaos = null; if (lab && S.testLab) S.testLab.on = true;
  try { if (S.map2 && !snap.map2) map2GrantAll(); else if (!S.map2 && !S.fresh) map2Switch('after Chaos world'); } catch (e) { logErr('map2 after chaos: ' + e.message); }
  try { if (S.map3 && !snap.map3) { const d_ = {}; for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n) d_[k.slice(8)] = n; map3Move(d_); map3World(); } } catch (e) { logErr('map3 after chaos: ' + e.message); }
  SW = null; publicCache = null; S.moneyLog = []; persist(true);
  try { blocRepair(); } catch (e) {} try { ntestSweep(); } catch (e) {}
  try { fs.renameSync(CHAOS_FILE, path.join(DATA_DIR, `chaos-realworld-restored-${t0}.json`)); } catch (e) {}
  for (const r of rank) if (S.users[r.u]) addNote(r.u, 'event', `💥 Chaos world is over and the real world is back. You ${r.gain > 0 ? 'gained ' + r.gain + ' province' + (r.gain === 1 ? '' : 's') : 'held on'} and finished #${rank.indexOf(r) + 1}.`);
  audit(by || 'System', 'Chaos world ended', `${mins} min${why ? ' (' + why + ')' : ''}. Real world restored: ${Object.keys(snap.nations).length - gone.length} nations. Winners: ${top.map(r => r.name).join(', ') || 'none'}`);
  systemMessage(`🌍 Chaos world is over and the real world is back exactly as it was.${top.length ? ` Winners: ${top.map((r, i) => ['🥇', '🥈', '🥉'][i] + ' ' + r.name + ' (+' + r.gain + ')').join(', ')}.` : ''}`);
  broadcast('config', effCfg()); setTimeout(() => broadcast('reload', { t: Date.now() }), 300);
  return S.chaosLast;
}
// THE PLANET FIGHTS BACK (Chaos world only): every nuclear detonation fills a fallout meter; the fuller it is, the likelier an earthquake, a volcanic eruption or a tsunami somewhere in the world.
// Nukes landing close together fill it faster. A catastrophe releases part of the pressure. Nothing here outlives the Chaos world.
const CATA = { perNuke: 12, cluster: 8, clusterKm: 1500, release: 35, onNuke: .55, ambient: .03, quakeKm: 900, quakeMax: 6, waveKm: 1300, waveMax: 8,
  n: { quake: ['🏚️', 'EARTHQUAKE'], volcano: ['🌋', 'VOLCANIC ERUPTION'], tsunami: ['🌊', 'TSUNAMI'] } };
function chaosNukeHit(fx) { const c = S.chaos; if (!c || !c.on) return; c.stat = c.stat || {}; const sx = u => (c.stat[u] = c.stat[u] || {});
  if (fx.intercepted) { if (fx.to) sx(fx.to).icp = (sx(fx.to).icp || 0) + 1; if (fx.by) sx(fx.by).nk = (sx(fx.by).nk || 0) + 1; c.icp = (c.icp || 0) + 1; return; }
  if (fx.h == null || !core.P[fx.h]) return; c.nk = c.nk || []; if (fx.to) sx(fx.to).nkIn = (sx(fx.to).nkIn || 0) + 1;
  const near = c.nk.filter(x => core.kmBetween(x.h, fx.h) <= CATA.clusterKm).length; c.nk.push({ h: fx.h, t: Date.now() }); if (fx.by) { const st = c.stat[fx.by] = c.stat[fx.by] || {}; st.nk = (st.nk || 0) + 1; }
  c.meter = Math.min(100, (c.meter || 0) + CATA.perNuke + Math.min(4, near) * CATA.cluster); broadcast('cmeter', { m: Math.round(c.meter) });
  const p = c.meter / 100 * CATA.onNuke + (near >= 2 ? .25 : 0); if (rng() < p) setTimeout(() => { try { chaosCata(near >= 2 ? fx.h : null); } catch (e) { logErr('chaosCata: ' + (e.stack || e)); } }, nukeFlightMs(fx) + 9000); persist(); }
function chaosCata(nearH, forceKind) { const c = S.chaos; if (!c || !c.on) return null; const W = mkWorld(), P = core.P, owned = Object.keys(W.OWN).map(Number).filter(h => P[h]); if (!owned.length) return null;
  let pool = owned; if (nearH != null) { const nb = owned.filter(h => core.kmBetween(h, nearH) <= 2500); if (nb.length) pool = nb; } // heavy nuking of one area: the ground gives way nearby
  const kind = CATA.n[forceKind] ? forceKind : (() => { const r = rng(); return r < .4 ? 'quake' : r < .7 ? 'volcano' : 'tsunami'; })();
  let h = pool[Math.floor(rng() * pool.length)]; if (kind === 'tsunami') { const co = pool.filter(x => P[x].co); const src = co.length ? co : owned.filter(x => P[x].co); if (!src.length) return chaosCata(nearH, 'quake'); h = src[Math.floor(rng() * src.length)]; }
  if (kind === 'volcano') { const mt = pool.filter(x => P[x].m); if (mt.length && rng() < .7) h = mt[Math.floor(rng() * mt.length)]; }
  const hit = [], owners = {}, wreck = (x, lv) => { const o = W.OWN[x]; if (!o) return; const n = W.A[o.u]; if (!n) return; const was = (n.dev && n.dev[x]) || 0, to = lv === 0 ? 0 : Math.max(0, was - 1); if (was !== to) { n.dev = { ...(n.dev || {}), [x]: to }; if (!to) delete n.dev[x]; } hit.push(x); (owners[o.u] = owners[o.u] || { n: 0, lost: 0 }).n++; owners[o.u].lost += was - to; core.touch(W, o.u); };
  if (kind === 'quake') { const zone = owned.filter(x => x !== h && core.kmBetween(x, h) <= CATA.quakeKm).sort((a, b) => core.kmBetween(a, h) - core.kmBetween(b, h)).slice(0, CATA.quakeMax - 1); for (const x of [h, ...zone]) wreck(x, 1); for (const u of Object.keys(owners)) { const n = W.A[u]; n.troops = Math.round((n.troops || 0) * .97); } S.burn[h] = { t: Date.now(), n: 6 }; }
  else if (kind === 'volcano') { wreck(h, 0); for (const x of core.land(h)) if (W.OWN[x]) wreck(x, 1); S.burn[h] = { t: Date.now(), n: 20 }; }
  else { const zone = owned.filter(x => P[x].co && core.kmBetween(x, h) <= CATA.waveKm).sort((a, b) => core.kmBetween(a, h) - core.kmBetween(b, h)).slice(0, CATA.waveMax); for (const x of zone) wreck(x, 1); for (const u of Object.keys(owners)) { const n = W.A[u]; n.ships = Math.round((n.ships || 0) * .85); } }
  if (!hit.length) return null; commit(W); c.stat = c.stat || {}; for (const [u, o] of Object.entries(owners)) { const x = c.stat[u] = c.stat[u] || {}; x.hit = (x.hit || 0) + o.n; x.dev = (x.dev || 0) + o.lost; }
  const N = CATA.n[kind], place = core.pname(h), names = Object.keys(owners).map(u => (W.A[u] || {}).name).filter(Boolean), dev = Object.values(owners).reduce((t, o) => t + o.lost, 0);
  const rec = { id: rid(), kind, h, c: P[h].c, hs: hit, place, t: Date.now(), n: hit.length, dev, names: names.slice(0, 6), meter: 0 };
  c.meter = Math.max(0, (c.meter || 0) - CATA.release); rec.meter = Math.round(c.meter); c.cata = [rec, ...(c.cata || [])].slice(0, 30); persist();
  broadcast('cata', rec); broadcast('cmeter', { m: rec.meter });
  const what = kind === 'quake' ? `${hit.length} province${hit.length > 1 ? 's' : ''} lost a development level and their armies took losses` : kind === 'volcano' ? `everything built there was wiped out and the land around it was scorched` : `${hit.length} coastal province${hit.length > 1 ? 's were' : ' was'} flooded and fleets were smashed`;
  setTimeout(() => systemMessage(`${N[0]} ${N[1]} at ${place}! The planet is fighting back against the nuclear fallout: ${what}. Hit: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ' and more' : ''}.`), 2500);
  for (const [u, o] of Object.entries(owners)) if (S.users[u]) addNote(u, 'event', `${N[0]} ${N[1][0] + N[1].slice(1).toLowerCase()} at ${place}: ${o.n} of your provinces were hit${o.lost ? ` and lost ${o.lost} development level${o.lost > 1 ? 's' : ''}` : ''}${kind === 'tsunami' ? ', and 15% of your warships sank' : kind === 'quake' ? ', and 3% of your troops were lost' : ''}.`);
  return rec; }
// SUDDEN DEATH: the last minutes of a Chaos world. Shields drop, timers run twice as fast again, and the leader carries a bounty: every province taken from them counts double.
const chaosSdMs = c => Math.min(5, Math.max(2, Math.round(c.o.mins / 4))) * 60e3;
function chaosSudden(now) { const c = S.chaos; if (c.sd || now < c.end - chaosSdMs(c)) return false; c.sd = now; c.bounty = c.bounty || {};
  for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n) n.shield = 0;
  try { chaosRetime(c.o.speed, c.o.speed * 2); } catch (e) { logErr('sudden death retime: ' + e.message); }
  const mins = Math.round(chaosSdMs(c) / 60e3); systemMessage(`💀 SUDDEN DEATH! ${mins} minutes left. Every shield is down, timers run twice as fast, and the leader has a bounty on their head: each province you take from them counts double.`); broadcast('announce', { text: `💀 Sudden death: ${mins} minutes left!` });
  persist(); broadcast('config', effCfg()); return true; }
function chaosTrack() { const c = S.chaos, W = mkWorld(); c.stat = c.stat || {}; const st = chaosStandings(W);
  for (const r of st) { const x = c.stat[r.u] = c.stat[r.u] || {}; x.lo = x.lo == null ? r.provs : Math.min(x.lo, r.provs); x.hi = Math.max(x.hi || 0, r.provs); }
  { const own = {}; for (const h of Object.keys(W.OWN)) own[h] = W.OWN[h].u; if (c.own) for (const h of Object.keys(own)) { const was = c.own[h], now = own[h]; if (was && was !== now) { c.flips = (c.flips || 0) + 1; const a = c.stat[now] = c.stat[now] || {}, b = c.stat[was] = c.stat[was] || {}; a.cap = (a.cap || 0) + 1; b.lost = (b.lost || 0) + 1; } } c.own = own; }
  if (!c.sd) return; const lead = st[0] && st[0].gain > 0 ? st[0].u : null;
  if (c.lead && c.leadH) for (const h of c.leadH) { const o = W.OWN[h]; if (o && o.u !== c.lead && S.users[o.u] && !BOTS.isBot(o.u)) { c.bounty[o.u] = (c.bounty[o.u] || 0) + 1; addNote(o.u, 'event', `💀 Bounty! You took ${core.pname(h)} from the leader: it counts double.`); persist(); } }
  if (lead !== c.lead) { c.lead = lead; persist(); broadcast('config', effCfg()); if (lead) systemMessage(`👑 ${W.A[lead].name} leads the Chaos world and now carries the bounty. Take their land for double points!`); }
  c.leadH = lead ? core.hexesOf(W, lead) : []; }
// one-time: before Nov 25 a new timed bonus wiped out any older one of the same kind. Give back the World Games bonuses that were lost that way,
// with their original end times (gold/silver/bronze approval for 24 h, the champion's +3% GDP for 48 h). Expired ones are skipped.
if (!S.boostFix1) { S.boostFix1 = 1; try { const G = S.games, now = Date.now(), out = [];
  if (G && G.over && G.results && now - G.over < 48 * 36e5) { const CAT = { sport: 'Athletics', science: 'Science Expo', culture: 'Culture Festival' }, AP = [6, 4, 2], give = (u, src, fx, h) => { const n = S.docs['nations/' + u]; if (!n || G.over + h * 36e5 <= now) return; try { const gone = (n.boosts || []).filter(b => b.gdp != null && !(b.until > now)); if (gone.length) n.bEnd = [...(n.bEnd || []), ...gone.map(b => ({ src: b.src || '', gdp: b.gdp, until: b.until }))].filter(b => b.until > now - 25 * 36e5).slice(-12); } catch (e) {} n.boosts = (n.boosts || []).filter(b => b.until > now && b.src !== src && !(b.src === '' && b.t === G.over)); n.boosts.push({ t: G.over, until: G.over + h * 36e5, src, ...fx }); out.push(n.name + ': ' + src); };
    for (const [c, top] of Object.entries(G.results)) (top || []).slice(0, 3).forEach((r, i) => give(r.u, `World Games: ${CAT[c] || c} ${['gold', 'silver', 'bronze'][i]}`, { ap: AP[i] }, 24));
    if (G.champ && G.champ.u) give(G.champ.u, 'World Games champion', { gdp: 1.03 }, 48); }
  if (out.length) console.log('Restored World Games bonuses:', out.join('; ')); } catch (e) { console.log('boostFix1: ' + e.message); } }
if (S.chaosLast && !S.chaosHid1) { S.chaosLast.hide = true; S.chaosHid1 = 1; } // one-time: the owner took down the Nov 25 Chaos world results (a new Chaos round shows its own)
function chaosRecap(rank) { const c = S.chaos, nm = u => (rank.find(r => r.u === u) || {}).name || ((c.start || {})[u] || {}).name || '', st = c.stat || {}, best = (f) => { let b = null; for (const [u, x] of Object.entries(st)) { const v = f(u, x); if (v > 0 && nm(u) && (!b || v > b.v)) b = { name: nm(u), v }; } return b; };
  const fin = Object.fromEntries(rank.map(r => [r.u, r.provs])), worst = (c.cata || []).slice().sort((a, b) => b.dev + b.n - (a.dev + a.n))[0], kinds = { quake: 0, volcano: 0, tsunami: 0 }; for (const x of c.cata || []) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
  const top1 = f => { const r = rank.slice().sort((a, b) => f(b) - f(a))[0]; return r && f(r) > 0 ? { name: r.name, v: f(r) } : null; };
  return { nukes: best((u, x) => x.nk || 0), land: rank[0] && rank[0].gain > 0 ? { name: rank[0].name, v: rank[0].gain } : null, comeback: best((u, x) => fin[u] != null && x.lo != null ? fin[u] - x.lo : 0), bounty: best(u => (c.bounty || {})[u] || 0),
    conq: best((u, x) => x.cap || 0), nuked: best((u, x) => x.nkIn || 0), shield: best((u, x) => x.icp || 0), nature: best((u, x) => (x.dev || 0) + (x.hit || 0) / 100), collapse: best((u, x) => fin[u] != null && x.hi ? x.hi - fin[u] : 0), empire: top1(r => r.provs), army: top1(r => r.power),
    worst: worst ? { kind: worst.kind, place: worst.place, n: worst.n, dev: worst.dev } : null,
    totals: { nukes: (c.nk || []).length, icp: c.icp || 0, cata: (c.cata || []).length, kinds, flips: c.flips || 0, dev: (c.cata || []).reduce((t, x) => t + (x.dev || 0), 0), hit: (c.cata || []).reduce((t, x) => t + (x.n || 0), 0), players: rank.length, speed: (c.o || {}).speed || 0, sd: !!c.sd },
    rows: rank.slice(0, 60).map(r => { const x = st[r.u] || {}; return { u: r.u, name: r.name, color: r.color, provs: r.provs, gain: r.gain, bounty: r.bounty || 0, power: r.power, nk: x.nk || 0, nkIn: x.nkIn || 0, cap: x.cap || 0, lost: x.lost || 0, dev: x.dev || 0, hi: x.hi || r.provs }; }),
    top: rank.filter(r => r.gain > 0).slice(0, 3).map(r => ({ name: r.name, color: r.color, gain: r.gain })) }; }
// every 10 minutes during Chaos world: an airdrop for every nation (and the war chest is topped up if the admin chose unlimited money)
const CHAOS_DROPS = [['💰', 'a war chest', n => { n.cash = (n.cash || 0) + CHAOS_OPT.chest[S.chaos.o.chest] * .25; }], ['⏱', 'an instant reset: every cooldown is ready now', n => { n.cd = {}; n.regroup = 0; }], ['🕵️', '100 extra agents', n => { n.spies = (n.spies || 0) + 100; }], ['🪖', '250,000 extra troops', n => { n.troops = (n.troops || 0) + 250000; }], ['✈', '2,000 extra aircraft', n => { n.air = (n.air || 0) + 2000; }], ['🚢', '300 extra warships', n => { n.ships = (n.ships || 0) + 300; }]];
// HEADS-UP COUNTDOWN: the owner announces "Chaos world starts in N minutes". Everyone sees a countdown; reminders go out near the end;
// at zero it starts by itself with the settings saved with the timer (or just announces, if the owner chose to start it by hand).
const CHAOS_WARN = [60, 30, 15, 10, 5, 1];
const czMins = m => m >= 60 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} minute${m === 1 ? '' : 's'}`;
function chaosTimerSet(by, mins, o, auto) { const m = Math.max(1, Math.min(24 * 60, Math.round(+mins) || 0)); S.chaosTimer = { at: Date.now() + m * 60e3, by, o, auto: !!auto, said: CHAOS_WARN.filter(x => x >= m) }; persist(); broadcast('config', effCfg());
  const t = `💥 Chaos world starts in ${czMins(m)}! Every weapon unlocked, huge war chests, fast timers. Nothing in it is permanent: the real world comes back exactly as it was.`; systemMessage(t); broadcast('announce', { text: `Chaos world starts in ${czMins(m)}` }); audit(by, 'Chaos world countdown', `${czMins(m)}${auto ? ', starts by itself' : ', manual start'}`); }
function chaosTimerClear(by, tell) { if (!S.chaosTimer) return; S.chaosTimer = null; persist(); broadcast('config', effCfg()); if (tell) { systemMessage('💥 The Chaos world countdown was called off.'); audit(by, 'Chaos world countdown', 'called off'); } }
function chaosTimerLoop() { const T = S.chaosTimer; if (!T) return; const now = Date.now(); if (S.chaos && S.chaos.on) { S.chaosTimer = null; persist(); return; }
  const left = (T.at - now) / 60e3; T.said = T.said || []; for (const w of CHAOS_WARN) if (left <= w && left > 0 && !T.said.includes(w)) { T.said.push(w); if (left > w - 1) { systemMessage(`💥 Chaos world starts in ${czMins(w)}!`); broadcast('announce', { text: `Chaos world starts in ${czMins(w)}` }); } persist(); }
  if (now < T.at) return; S.chaosTimer = null; persist(); broadcast('config', effCfg());
  if (!T.auto) { systemMessage('💥 The Chaos world countdown has finished. It starts as soon as the admin presses the button.'); return; }
  try { chaosBegin(mkWorld(), T.by, T.o); } catch (e) { systemMessage('💥 Chaos world could not start just now. The admin has been told.'); audit('System', 'Chaos world countdown', 'could not start: ' + (e.message || e)); logErr('Chaos countdown start failed: ' + (e.stack || e)); } }
setInterval(chaosTimerLoop, 2000).unref();
function chaosLoop() {
  if (!S.chaos || !S.chaos.on) return;
  const now = Date.now();
  if (now >= S.chaos.end || now >= chaosMaxEnd()) { try { chaosEnd('System', now >= S.chaos.end ? 'time ran out' : 'season ending'); } catch (e) { logErr('Chaos world could not end: ' + (e.stack || e)); } return; }
  try { chaosSudden(now); chaosTrack(); if ((S.chaos.meter || 0) > 0 && rng() < Math.pow(S.chaos.meter / 100, 2) * CATA.ambient) chaosCata(null); } catch (e) { logErr('chaos extras: ' + (e.stack || e)); }
  S.chaos.armed = S.chaos.armed || {}; for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n) continue; const u = k.slice(8); if (S.chaos.start[u] || S.chaos.armed[u]) continue; S.chaos.armed[u] = 1; chaosArm(n, S.chaos.o); sendNation(u); persist(); } // nations founded during the event get armed too
  if (now - S.chaos.lastDrop < 10 * 60e3) return;
  S.chaos.lastDrop = now; S.chaos.drops++; const o = S.chaos.o;
  for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n) continue; const u = k.slice(8);
    if (o.refill) n.cash = Math.max(n.cash || 0, CHAOS_OPT.chest[o.chest]);
    if (o.drops) { const D = CHAOS_DROPS[Math.floor(rng() * CHAOS_DROPS.length)]; D[2](n); if (S.users[u]) addNote(u, 'event', `${D[0]} Chaos airdrop: you got ${D[1]}!`); }
    sendNation(u); }
  persist();
}
setInterval(chaosLoop, 5000).unref();
// the real world is loaded and still on the old map (an upload after the season ended): switch a few seconds after start
setTimeout(() => { try { map2Switch('server start'); } catch (e) { logErr('Bigger map switch failed: ' + (e.stack || e)); } }, 4000);
function chaosRetime(oldS, newS) { const now = Date.now(), f = oldS / newS, fix = v => typeof v === 'number' && v > now ? Math.round(now + (v - now) * f) : v;
  for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n) continue;
    for (const c of Object.keys(n.cd || {})) n.cd[c] = fix(n.cd[c]); n.regroup = fix(n.regroup);
    if (n.warhead && typeof n.warhead === 'object') n.warhead.ready = fix(n.warhead.ready); if (n.dome && typeof n.dome === 'object') { n.dome.ready = fix(n.dome.ready); if (n.dome.up) n.dome.up.ready = fix(n.dome.up.ready); }
    if (n.proj) n.proj.next = fix(n.proj.next); if (n.exped) n.exped.end = fix(n.exped.end); sendNation(k.slice(8)); } }
// a supporter can start one Chaos world per purchase: 15 or 30 minutes, with the same options as the admin. Starting it is all they can do:
// they can't end it, change it or hand out anything, and the real world is saved first exactly as when the admin starts one.
const CHAOS_GAP = 60 * 60e3; // at least an hour of the real world between Chaos worlds started by players
function chaosInfo() { const c = S.chaos, l = S.chaosLast, now = Date.now(), maxEnd = chaosMaxEnd(); const next = l && l.end ? l.end + CHAOS_GAP : 0;
  return { allowed: S.config.chaosBuy !== false, on: !!(c && c.on), end: c && c.on ? c.end : 0, by: c && c.on ? c.by : null, nextAt: next > now ? next : 0, maxMins: maxEnd === Infinity ? 30 : Math.max(0, Math.floor((maxEnd - now) / 60e3)) }; }
function chaosBuy(uid, b) {
  if (S.config.chaosBuy === false) return { error: 'Starting a Chaos world is switched off by the admins right now. Your purchase is kept: try again later.' };
  if (chaosOn()) return { error: 'A Chaos world is already running. Your purchase is kept: start yours after it ends.' };
  const inf = chaosInfo(); if (inf.nextAt) return { error: `The real world needs a break between Chaos worlds. You can start yours in ${Math.ceil((inf.nextAt - Date.now()) / 60e3)} minutes. Your purchase is kept.` };
  const o = { mins: [15, 30].includes(+b.mins) ? +b.mins : 15, speed: CHAOS_OPT.speed.includes(+b.speed) ? +b.speed : 10, nukes: CHAOS_OPT.nukes.includes(+b.nukes) ? +b.nukes : 2, chest: CHAOS_OPT.chest[b.chest] ? b.chest : 'big', refill: b.refill !== false, unlock: b.unlock !== false, drops: b.drops !== false, noShield: b.noShield !== false };
  const who = S.docs['nations/' + uid] ? pubName(uid) : 'A supporter';
  try { chaosBegin(mkWorld(), who, o); } catch (e) { return { error: e.message.replace('choose a shorter time', 'choose 15 minutes, or start it after the season') + ' Your purchase is kept.' }; }
  S.chaos.donor = uid; persist(); systemMessage(`💛 ${who} started this Chaos world with a donation. Thank you!`); audit(who, 'Chaos world started by a supporter', `${o.mins} min, ×${o.speed}, ${o.nukes} nukes, ${o.chest} war chest`);
  return { ok: true, mins: o.mins, msg: `💥 Chaos world is on for ${o.mins} minutes! Everyone has been told. Thank you for supporting World Powers.` };
}
const chaosView = () => { const c = S.chaos; let st = []; if (c && c.on) try { st = chaosStandings(mkWorld()).slice(0, 15); } catch (e) {} return { on: !!(c && c.on), timer: S.chaosTimer && S.chaosTimer.at > Date.now() ? { at: S.chaosTimer.at, by: S.chaosTimer.by, auto: !!S.chaosTimer.auto, mins: S.chaosTimer.o && S.chaosTimer.o.mins } : null, t: c && c.t, end: c && c.end, by: c && c.by, o: c && c.o, nations: c && c.nations, drops: c && c.drops, nukesGiven: c && c.nukesGiven, standings: st, last: S.chaosLast || null, maxEnd: chaosMaxEnd() === Infinity ? 0 : chaosMaxEnd(), saved: fs.existsSync(CHAOS_FILE), now: Date.now(), donor: c && c.donor ? (S.users[c.donor] || {}).name || '?' : null, buyOn: S.config.chaosBuy !== false, gapLeft: chaosInfo().nextAt }; };

// a prize for a real nation: paid now if it exists, otherwise kept until the player founds one
function seasonGrant(u, g) { const d = S.docs['nations/' + u]; if (!d) { const m = meta(u); m.seasonPending = [...(m.seasonPending || []), g].slice(-20); return false; } applyGrant(d, g); return true; }
function applyGrant(n, g) { if (g.cash) { core.finSync(null, n); n.cash = (n.cash || 0) + g.cash; core.finSync(null, n, 'rewards'); } if (g.xp) n.xp = (n.xp || 0) + g.xp; for (const t of g.titles || []) n.titles = [...(n.titles || []), t].slice(-30);
  for (const b of g.badges || []) n.badges = [...(n.badges || []).filter(x => !(x.s === b.s && x.k === b.k && x.t === b.t)), b].slice(-60); if (g.log) n.log = [{ t: Date.now(), x: g.log }, ...(n.log || [])].slice(0, 120); }
function seasonPendingApply(u) { const m = S.meta[u], d = S.docs['nations/' + u]; if (!m || !d || !(m.seasonPending || []).length) return; for (const g of m.seasonPending) applyGrant(d, g); const k = m.seasonPending.length; m.seasonPending = []; addNote(u, 'event', `🏆 ${k} season reward${k > 1 ? 's were' : ' was'} waiting for your new nation and ${k > 1 ? 'have' : 'has'} been added.`); sendNation(u); persist(); }
function seasonFinishFresh(W, by) {
  { const se0 = S.seasons.cur; if (se0 && se0.grants && !S.fresh) { // a restart cut the last finish short after the real world came back: only the prizes are left to pay
    for (const [u, g] of Object.entries(se0.grants)) { const paid = seasonGrant(u, g); addNote(u, 'event', `🏆 ${se0.name}: ${g.lines.length ? 'you ' + g.lines.join('; ') : 'you took part'}.${paid ? '' : ' Found a nation to receive your rewards.'}`); }
    S.seasons.cur = null; audit(by || 'System', 'Season ended', se0.name + ' (prizes paid after a restart)'); persist(true); broadcast('config', effCfg()); return null; } }
  const se = S.seasons.cur, M = SEASON_METRICS[se.metric] || SEASON_METRICS.final, table = seasonTable(W, se), now = Date.now();
  const pick = x => { const n = W.A[x.u]; return { name: n.name, leader: n.ai ? 'AI' : '', color: n.color, flag: n.flag || null, ai: !!n.ai, value: x.v, shown: M.fmt(x.v) }; };
  const ranked = table.filter(x => x.v > 0), top = ranked.slice(0, 10);
  const cats = (se.cats || []).filter(k => SEASON_METRICS[k] && k !== se.metric).map(k => { const best = seasonTable(W, se, k, 1)[0]; return best && best.v > 0 ? { k, award: SEASON_METRICS[k].title, metric: SEASON_METRICS[k].n, ...pick(best), shown: SEASON_METRICS[k].fmt(best.v), u: best.u } : null; }).filter(Boolean);
  const ord = i => ['1st', '2nd', '3rd'][i] || `${i + 1}th`, place = ['Champion', '2nd place', '3rd place'], grants = {};
  const G = u => grants[u] = grants[u] || { cash: 0, xp: 0, titles: [], badges: [], lines: [] };
  top.forEach((x, i) => { if (W.A[x.u].ai || !S.users[x.u]) return; const g = G(x.u), cash = Math.max(0, +((se.prizes || [])[i]) || 0), xp = Math.max(0, +((se.xp || [])[i]) || 0); g.cash += cash; g.xp += xp;
    if (se.titles !== false && i < 3) g.titles.push({ s: se.n, t: `${se.name} ${place[i]}`, r: i + 1 });
    g.badges.push(i === 0 ? { s: se.n, k: 'champion', ic: '🏆', t: `${se.name} Champion` } : i === 1 ? { s: se.n, k: 'second', ic: '🥈', t: `${se.name} 2nd place` } : i === 2 ? { s: se.n, k: 'third', ic: '🥉', t: `${se.name} 3rd place` } : { s: se.n, k: 'top10', ic: '🎖', t: `${se.name} top 10 (${ord(i)})` });
    g.lines.push(`finished ${ord(i)} with ${W.A[x.u].name}${cash ? ` (+$${Math.round(cash).toLocaleString('en-US')})` : ''}${xp ? ` (+${xp} XP)` : ''}`); });
  for (const c of cats) { if (W.A[c.u].ai || !S.users[c.u]) continue; const g = G(c.u), aw = (se.award || {})[c.k] || {}; g.cash += aw.cash || 0; g.xp += aw.xp || 0; if (se.titles !== false) g.titles.push({ s: se.n, t: `${c.award} of ${se.name}` }); g.badges.push({ s: se.n, k: 'award', ic: '🏅', t: `${c.award} of ${se.name}` }); g.lines.push(`${c.award} (${c.metric}: ${c.shown})${aw.cash ? ` +$${Math.round(aw.cash).toLocaleString('en-US')}` : ''}${aw.xp ? ` +${aw.xp} XP` : ''}`); }
  // everyone who founded a season nation took part, even if it was conquered before the end
  let veterans = 0; const took = new Set([...Object.keys(se.played || {}), ...Object.keys(W.A).filter(u => !W.A[u].ai && seasonEligible(W, se, u))]); for (const u of took) { if (!S.users[u]) continue; G(u).badges.push({ s: se.n, k: 'played', ic: '🎗', t: `Played ${se.name}` }); veterans++; }
  const entry = { season: se.n, name: se.name, start: se.start, end: now, metric: se.metric, metricName: M.n, who: se.who, fresh: true, champion: top[0] ? pick(top[0]) : null, top: top.map((x, i) => ({ r: i + 1, ...pick(x) })), awards: cats.map(({ u, ...c }) => c), players: table.length, veterans, prizes: (se.prizes || []).slice(0, 10), recorded: now };
  if (!HOF.some(h => h.season === se.n && h.fresh && h.start === se.start)) { try { fs.appendFileSync(HOF_FILE, JSON.stringify(entry) + '\n'); } catch (e) { logErr('Could not write the Hall of Fame: ' + e.message); } HOF.push(Object.freeze(entry)); }
  const champ = top[0] ? W.A[top[0].u].name : null, t2 = top[1] ? W.A[top[1].u].name : null, t3 = top[2] ? W.A[top[2].u].name : null;
  try { broadcast('finaleEnd', { name: se.name, top: [champ, t2, t3].filter(Boolean) }); if (S.finaleLast) S.finaleLast.top = [champ, t2, t3].filter(Boolean); } catch (e) {}
  try { tlKeepSeason(W, se); } catch (e) {}
  freshDropW(W);
  for (const [u, g] of Object.entries(grants)) { const lines = g.lines.length ? g.lines.join('; ') : 'took part'; g.log = `🏆 ${se.name} is over: you ${lines}.${g.cash || g.xp ? ' Your prizes have been added to this nation.' : ''}`; }
  se.grants = grants; // saved with the restored world, so a restart in the middle of the finish still pays exactly these prizes
  try { freshRestore(by || 'System', 'season ended'); } catch (e) { logErr('Real world restore failed at season end: ' + (e.stack || e)); se.status = 'restorefail'; persist(true); return entry; }
  // prizes go to the real nations (or wait for players who don't have one yet)
  for (const [u, g] of Object.entries(grants)) { const lines = g.lines.length ? g.lines.join('; ') : 'took part'; g.log = `🏆 ${se.name} is over: you ${lines}.${g.cash || g.xp ? ' Your prizes have been added to this nation.' : ''}`; const paid = seasonGrant(u, g); addNote(u, 'event', `🏆 ${se.name}: you ${lines}.${paid ? '' : ' Found a nation to receive your rewards.'}`); }
  S.seasons.cur = null; audit(by || 'System', 'Season ended', se.name); persist(true);
  const t = champ ? `🏆 ${se.name} is over! Champion: ${champ}.${t2 ? ` 2nd: ${t2}.` : ''}${t3 ? ` 3rd: ${t3}.` : ''} The real world is back exactly as you left it, with the prizes added. The winners are in the Hall of Fame forever.` : `${se.name} is over. The real world is back exactly as you left it.`;
  if (se.announce) { systemMessage(t); setTimeout(() => broadcast('announce', { text: t }), 2500); }
  broadcast('config', effCfg()); return entry;
}

// casino bookkeeping for the admin page: totals by game and by day, biggest wins, recent plays
S.casino = S.casino || { tot: {}, days: {}, recent: [], big: [] };
// slots extras: a shared jackpot, a weekly tournament (Monday to Monday, UTC) and per-machine results for the admin page
const czWeek = t => Math.floor(((t || Date.now()) / 864e5 + 3) / 7), czWeekEnd = wk => ((wk + 1) * 7 - 3) * 864e5;
S.casino.jp = S.casino.jp || { pot: core.CASINO.jp.seed }; S.casino.jp2 = S.casino.jp2 || { pot: core.CASINO.jp.seed }; S.casino.mach = S.casino.mach || {};
S.casino.tour = S.casino.tour || { wk: czWeek(), pool: core.CASINO.tour.seed, top: {} };
function czTourRoll() { const T = S.casino.tour, wk = czWeek(); if (T.wk === wk) return;
  if (S.casino.tourOff) { T.wk = wk; T.top = {}; persist(); return; } // switched off on the admin page: no entries, no prizes
  if (S.fresh) return; // never pay during a fresh-start season: the entries are from real nations, so the week waits and pays when the real world is back
  const rows = Object.entries(T.top || {}).filter(([u]) => S.docs['nations/' + u] && !S.docs['nations/' + u].ai).sort((a, b) => b[1].x - a[1].x || a[1].t - b[1].t).slice(0, 3), winners = [];
  rows.forEach(([u, r], i) => { const n = S.docs['nations/' + u], prize = Math.floor((T.pool || 0) * core.CASINO.tour.split[i]); core.finSync(null, n); n.cash = (n.cash || 0) + prize; core.finSync(null, n, 'rewards');
    (n.log = n.log || []).unshift({ t: Date.now(), x: `Weekly slots tournament: place ${i + 1} with a ${r.x}× win on ${r.m}. Prize ${WP.moneyS(prize)}.` }); n.log = n.log.slice(0, 60); setDoc('nations', u, n);
    addNote(u, 'economy', `🏆 You finished ${['1st', '2nd', '3rd'][i]} in the weekly slots tournament with a ${r.x}× win on ${r.m}. Prize: ${WP.moneyS(prize)}.`); winners.push({ name: n.name, x: r.x, m: r.m, prize }); });
  if (winners.length) try { systemMessage(`🏆 Weekly slots tournament: ${winners.map((w, i) => `${['1st', '2nd', '3rd'][i]} ${w.name} (${w.x}× on ${w.m}, ${WP.moneyS(w.prize)})`).join(' · ')}. A new week has started.`); } catch (e) {}
  T.last = { wk: T.wk, pool: T.pool, winners }; T.wk = wk; T.top = {}; T.pool = core.CASINO.tour.seed + (winners.length ? 0 : Math.max(0, (T.pool || 0) - core.CASINO.tour.seed)); persist(); } // an unclaimed pool rolls over
setInterval(() => { try { czTourRoll(); } catch (e) { logErr('czTourRoll: ' + e.message); } }, 60e3).unref();
function czLive(uid) { const C_ = S.casino, T = C_.tour, J = C_.jp, J2 = C_.jp2;
  const feed = (C_.recent || []).filter(r => r.net > 0 && (r.jp || r.net >= r.bet * 5) && !BOTS.isBot(r.u)).slice(0, 12).map(r => ({ t: r.t, name: r.name, g: r.g, d: r.d, net: r.net, x: Math.round((r.net + r.bet - (r.jp || 0)) / r.bet * 10) / 10, jp: r.jp || 0 }));
  const top = Object.entries(T.top || {}).sort((a, b) => b[1].x - a[1].x || a[1].t - b[1].t).slice(0, 10).map(([u, r]) => ({ name: r.name, x: r.x, m: r.m, amt: r.amt, me: u === uid }));
  return { jp: { pot: Math.floor(J.pot || 0), last: J.last ? { name: J.last.name, amt: J.last.amt, t: J.last.t, m: J.last.m } : null }, jp2: { pot: Math.floor(J2.pot || 0), last: J2.last ? { name: J2.last.name, amt: J2.last.amt, t: J2.last.t, m: J2.last.m } : null }, feed, tour: { pool: Math.floor(T.pool || 0), ends: czWeekEnd(T.wk), top, mine: (T.top || {})[uid] ? T.top[uid].x : 0, last: T.last || null, minBet: core.CASINO.tour.minBet, split: core.CASINO.tour.split, off: !!S.casino.tourOff } }; }
// the finite world market (off until the owner switches it on): its stock, foreign supply rate and hourly history
S.mkt = S.mkt && typeof S.mkt === 'object' ? S.mkt : { on: false };
function mktView(full) { const M = S.mkt || {}; const v = { on: !!M.on, stock: M.stock || null, ref: M.ref || null, sup: M.sup != null ? M.sup : core.MKT.sup, primed: M.primed || 0 }; if (full) v.hist = (M.hist || []).slice(-72); return v; }
const casinoTotals = () => Object.fromEntries(Object.entries((S.casino && S.casino.tot) || {}).map(([k, x]) => [k, { plays: x.plays, wag: x.wag, net: x.net, wins: x.wins, won: x.won || 0, lost: x.lost || 0 }])); // all-time table results, sums only
function casinoRecord(W) { const C_ = S.casino; for (const e of W.casinoEv || []) { const n = W.A[e.u] || {}, day = new Date(e.t).toISOString().slice(0, 10);
  const add = (o, k) => { const x = o[k] = o[k] || { plays: 0, wag: 0, net: 0, wins: 0 }; x.plays++; x.wag += e.bet; x.net += e.net; if (e.net > 0) { x.wins++; x.won = (x.won || 0) + e.net; } else if (e.net < 0) x.lost = (x.lost || 0) - e.net; };
  add(C_.tot, e.g); add(C_.tot, 'all'); C_.days[day] = C_.days[day] || {}; add(C_.days[day], e.g); add(C_.days[day], 'all');
  const row = { t: e.t, u: e.u, name: n.name || '?', leader: '', g: e.g, bet: e.bet, net: e.net, d: e.d }; if (e.jp) row.jp = e.jp;
  if (e.g === 'slots' && e.m) { const x = C_.mach[e.m] = C_.mach[e.m] || { plays: 0, wag: 0, paid: 0, jp: 0, wins: 0, best: 0 }, back = e.bet + e.net - (e.jp || 0); x.plays++; x.wag += e.bet; x.paid += back; x.jp += e.jp || 0; if (back > 0) x.wins++; if (back / e.bet > x.best) x.best = Math.round(back / e.bet * 100) / 100; }
  C_.recent = [row, ...C_.recent].slice(0, 200); if (e.net > 0) C_.big = [...C_.big, row].sort((a, b) => b.net - a.net).slice(0, 25); }
  const keep = Object.keys(C_.days).sort().slice(-60); C_.days = Object.fromEntries(keep.map(k => [k, C_.days[k]])); W.casinoEv = null; }


// PROVABLY FAIR CASINO. Each player has a secret server seed (only its SHA-256 hash is shown before betting), a client seed they can change,
// and a bet counter (nonce). Every random number for a bet comes from HMAC-SHA256(server seed, "client seed:nonce:block"), 8 numbers per block.
// Revealing the seed lets anyone recompute every result on the Fair play page.
S.fair = S.fair || {};
const sha256 = x => crypto.createHash('sha256').update(String(x)).digest('hex');
function fairOf(uid) { let f = S.fair[uid]; if (!f) { f = S.fair[uid] = { seed: crypto.randomBytes(32).toString('hex'), client: crypto.randomBytes(8).toString('hex'), nonce: 0, from: 0, prev: [] }; } return f; }
function fairRng(f) { let i = 0, buf = []; return () => { if (!buf.length) { const h = crypto.createHmac('sha256', f.seed).update(`${f.client}:${f.nonce}:${i++}`).digest(); for (let k = 0; k < 32; k += 4) buf.push(h.readUInt32BE(k) / 4294967296); } return buf.shift(); }; }
const fairView = f => ({ hash: sha256(f.seed), client: f.client, nonce: f.nonce, prev: (f.prev || []).slice(0, 20) });

// Dec 11 (owner): nations whose leader has not been seen for core.IDLE_D days are marked idle (n.idle = when they were last seen). Attacking them adds
// no aggression, and World Chat says so. The mark goes the moment the leader comes back (touch), and the chat is told that too.
function idleMark(W, now) { const gone = [], days = core.IDLE_D; for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai || BOTS.isBot(u) || !S.users[u]) continue; if (n.vac > now) { if (n.idle) { delete n.idle; const d0 = S.docs['nations/' + u]; if (d0) delete d0.idle; } continue; } /* on vacation: protected, never announced */ const ls = (S.meta[u] || {}).lastSeen || 0;
    if (ls && now - ls >= days * 864e5) { if (!n.idle) { n.idle = ls; const d = S.docs['nations/' + u]; if (d && d !== n) d.idle = ls; gone.push(n.name); } } }
  if (!gone.length) return; persist(); publicCache = null; SW = null;
  const list = gone.length > 8 ? gone.slice(0, 8).join(', ') + ` and ${gone.length - 8} more` : gone.length > 1 ? gone.slice(0, -1).join(', ') + ' and ' + gone[gone.length - 1] : gone[0];
  if (false) systemMessage(`💤 ${list} ${gone.length > 1 ? 'have' : 'has'} been inactive for ${days} days. ${gone.length > 1 ? 'They are' : 'It is'} fair game: attacking ${gone.length > 1 ? 'them' : 'it'} adds no aggression until ${gone.length > 1 ? 'their leaders return' : 'its leader returns'}.`); }
function idleBack(uid) { const n = S.docs['nations/' + uid]; if (!n || !n.idle) return; delete n.idle; persist(); publicCache = null; SW = null; try { if (false) systemMessage(`👋 ${n.name} is back after a long absence. Attacking ${n.name} adds aggression again.`); addNote(uid, 'event', `👋 Welcome back! While you were away for ${core.IDLE_D}+ days, other nations could attack you without gaining aggression. That protection rule is back on now.`); } catch (e) {} }
function worldLoop() {
  const t0 = process.hrtime.bigint();
  try {
    const W = mkWorld(); const now = Date.now(); try { moneySample(W); } catch (e) {} try { idleTaxRun(W); } catch (e) { logErr('idle tax: ' + (e.stack || e)); } try { idleDrainRun(W); } catch (e) { logErr('idle drain: ' + (e.stack || e)); }
    for (const u of Object.keys(W.A)) { const active = BOTS.isBot(u) || now - ((S.meta[u] || {}).lastSeen || 0) < ACTIVE_WINDOW; core.tick(W, u, active, rng); }
    try { idleMark(W, now); } catch (e) { logErr('idleMark: ' + (e.stack || e)); }
    manageBots(W);
    for (const u of Object.keys(W.A)) if (BOTS.isBot(u)) { try { BOTS.turn(W, u, W.cfg); } catch (e) { logErr('AI nation error: ' + (e.stack || e)); } }
    try { bossWatch(W); } catch (e) { logErr('bossWatch: ' + e.message); }
    try { const mk_ = core.mktTick(W); if (mk_) W.mkch = Math.max(W.mkch || 0, mk_); } catch (e) { logErr('World market update failed: ' + (e.stack || e)); }
    pactCheck(W); councilWatch(W); botVotes(W); councilResolve(W); core.blocTick(W); crisisLoop(W); gamesLoop(W); disLoop(W); try { wexLoop(W); } catch (e) { logErr('wex: ' + (e.stack || e)); } try { realLoop(W); } catch (e) { logErr('real world: ' + (e.stack || e)); } campLoop(W); try { if (!S.fresh && !S.config.chaos) core.wildStep(W, rng); } catch (e) { logErr('wild land: ' + (e.stack || e)); } try { pirLoop(W); wwLoop(W); } catch (e) { logErr('pirates/world war: ' + (e.stack || e)); } wgLoop(); try { core.whRestock(W); } catch (e) { logErr("Warhead restock: " + (e.stack || e)); } try { sxGather(W); } catch (e) { logErr('Exchange: ' + (e.stack || e)); } try { sxDiv(W); } catch (e) { logErr('Dividends: ' + (e.stack || e)); } try { tbRun(W); } catch (e) { logErr('Bonds: ' + (e.stack || e)); } councilDaily(W); nukeAccLoop(W);
    if (!RH.length || now - RH[RH.length - 1].t >= HOUR) rankPoint(W);
    if (!chaosOn()) try { seasonTick(W); } catch (e) { logErr('Season update failed: ' + (e.stack || e)); }
    W.welcome = null; commit(W);
    // world events
    if (S.event && now >= S.event.end) endEvent();
    if (!S.event && S.config.eventsOn && now >= S.nextEvent && Object.keys(W.A).length >= 2) { const keys = Object.keys(WP.EVENTS).filter(k => k !== S.lastEventKey); startEvent(keys[Math.floor(rng() * keys.length)]); }
    readyReminders(W); smartReminders(W); runSchedule();
    if (!chaosOn()) { nightlyBackup(); fullBackup(); if (now - lastSnap >= 10 * 60e3) takeSnap(); }
  } catch (e) { logErr('World update failed: ' + (e.stack || e)); }
  health.loopMs = Number(process.hrtime.bigint() - t0) / 1e6;
}
// one time: radioactive clouds now stack, one per province hit. Rebuild the clouds of dirty bombs from the last
// 24 hours (that weren't shot down) from the strike log, so bombs dropped before this update count too
if (!S.radsBackfilled) { try { const now = Date.now(), hours = core.DIRTY.h * 36e5, byName = new Map(); for (let h = 0; h < core.P.length; h++) byName.set(core.pname(h), h);
  let k = 0; for (const x of S.strikeLog || []) { if (x.target !== 'dirty' || !(x.hits > 0) || !(now - x.t < hours)) continue; const n = S.docs['nations/' + x.to], h = byName.get(x.place); if (!n || h == null) continue;
    n.rads = (n.rads || []).filter(r => r.until > now); const old = n.rads.find(r => r.h === h); if (old) { if (old.t < x.t) { old.t = x.t; old.until = x.t + hours; old.by = x.by; } continue; }
    n.rads.push({ h, t: x.t, until: x.t + hours, by: x.by }); k++; }
  for (const n of Object.values(S.docs)) if (n && Array.isArray(n.rads)) { n.rads.sort((a, b) => a.t - b.t); n.rads = n.rads.slice(-5); if (!n.rads.length) delete n.rads; }
  S.radsBackfilled = Date.now(); if (k) { console.log(`Restored ${k} radioactive cloud(s) from recent dirty bombs.`); persist(); } } catch (e) { logErr('radsBackfill: ' + e.message); } }
setInterval(worldLoop, 30000).unref(); setTimeout(worldLoop, 1000);

// ===================== TEST LAB =====================
const labView = () => ({ on: !!S.testLab.on, paused: !!S.testLab.paused, speed: S.testLab.speed || 'normal', running: !!labW, state: LAB, testId: TEST_ID });
// A separate thread plays a COPY of the world nonstop with many kinds of simulated players, looking for crashes, broken numbers and unfair
// loopholes. It never touches the real game: it only receives a snapshot and sends reports back. The "Test" account shows as online while it runs.
const { Worker } = require('worker_threads');
const TEST_ID = 'admin-test';
S.testLab = S.testLab && typeof S.testLab === 'object' ? S.testLab : { on: true, speed: 'normal', paused: false };
let LAB = (st => st && st.coverage ? { ...st, coverage: Object.fromEntries(Object.entries(st.coverage).map(([k, v]) => [k, { ...v, why: Array.isArray(v.why) ? v.why : Object.entries(v.why || {}).sort((a, b) => b[1] - a[1]).slice(0, 3) }])) } : st)(S.testLab.state) || null, labW = null, labRestart = 0, labSaveT = 0;
function ensureTestAccount() { const u = S.users[TEST_ID]; if (!u || u.name !== 'Test' || !u.test) { S.users[TEST_ID] = { id: TEST_ID, name: 'Test', test: true, created: (u && u.created) || Date.now() }; persist(); } } // no email or password: nobody can sign in as it
const labSnap = () => { const nations = {}; for (const [k, d] of Object.entries(S.docs)) if (k.startsWith('nations/') && d && !d.ai) nations[k.slice(8)] = d; return { nations, cfg: S.config, fresh: !!S.fresh }; };
function labStart() {
  if (labW || !S.testLab.on) return;
  try {
    labW = new Worker(path.join(__dirname, 'testlab.js'), { workerData: { map2: !!S.map2, map3: !!S.map3, snap: labSnap(), speed: S.testLab.speed, paused: S.testLab.paused, prev: LAB }, resourceLimits: { maxOldGenerationSizeMb: 384 } });
    labW.on('message', m => { if (m.type === 'report') { LAB = m.state; if (Date.now() - labSaveT > 120e3) { labSaveT = Date.now(); S.testLab.state = { gen: LAB.gen, stats: LAB.stats, findings: LAB.findings, coverage: Object.fromEntries(Object.entries(LAB.coverage || {}).map(([k, v]) => [k, { tries: v.tries, ok: v.ok, why: Object.fromEntries(v.why || []) }])), casino: LAB.casino, history: LAB.history }; persist(); } } else if (m.type === 'wantSnap' && labW) labW.postMessage({ type: 'snap', snap: labSnap() }); });
    labW.on('error', e => { logErr('test lab: ' + e.message); });
    labW.on('exit', code => { labW = null; if (S.testLab.on && code !== 0) { labRestart = Date.now() + 60e3; } });
  } catch (e) { labW = null; logErr('test lab start: ' + e.message); }
}
function labStop() { if (labW) { const w = labW; labW = null; w.terminate().catch(() => {}); } }
function labTick() { // keeps the Test account online while the lab runs, and restarts the lab if it ever stops
  ensureTestAccount();
  if (S.testLab.on && !labW && Date.now() > labRestart) labStart();
  const cur = S.docs['online/' + TEST_ID]; if (S.testLab.on && !S.testLab.paused) { if (!cur || Date.now() - (cur.t || 0) > 120e3) setDoc('online', TEST_ID, { t: Date.now(), test: 1 }); }
}
setTimeout(labTick, 15000); setInterval(labTick, 60e3).unref();

// a peace offer to a player who has gone inactive (not seen for a day) is signed for them after a short wait,
// so nobody stays stuck in a war against someone who is no longer playing
const PEACE_IDLE = { awayH: 24, waitH: 2 };
function peaceSweep() {
  const now = Date.now(), online = new Set([...clients].map(c => c.uid)); let changed = 0;
  for (const [key, n] of Object.entries(S.docs)) {
    if (!key.startsWith('nations/') || !n || !n.rel) continue; const u = key.slice(8);
    for (const [v, r] of Object.entries(n.rel)) {
      const o = S.docs['nations/' + v]; if (!o || !S.users[v] || BOTS.isBot(v) || online.has(v)) continue;
      const or = (o.rel && o.rel[u]) || {}, w = Math.max(r.war || 0, or.war || 0); if (!w) continue;
      const mine = r.peace || 0, theirs = or.peace || 0; if (!(mine > w) || theirs > w) continue;      // I offered, they haven't answered
      if (now - mine < PEACE_IDLE.waitH * 36e5) continue;                                           // give them a chance first
      if (now - ((S.meta[v] || {}).lastSeen || 0) < PEACE_IDLE.awayH * 36e5) continue;               // they've been around: their choice
      o.rel = o.rel || {}; o.rel[u] = { ...(o.rel[u] || {}), peace: now };
      const away = Math.floor((now - ((S.meta[v] || {}).lastSeen || 0)) / 864e5);
      (o.log = o.log || []).unshift({ t: now, x: `While you were away, peace with ${n.name} was signed on your behalf (you had been inactive ${away >= 1 ? away + ' day' + (away > 1 ? 's' : '') : 'over a day'} and they offered peace).` }); o.log = o.log.slice(0, 60);
      (n.log = n.log || []).unshift({ t: now, x: `${o.name} has been inactive, so your peace offer was accepted on their behalf. The war is over.` }); n.log = n.log.slice(0, 60);
      addNote(u, 'diplo', `${o.name} has been inactive for over a day, so your peace offer was accepted on their behalf. The war is over.`);
      addNote(v, 'diplo', `While you were away, peace with ${n.name} was signed on your behalf. The war is over.`);
      sendNation(u); sendNation(v); changed++;
    }
  }
  if (changed) persist();
}
setInterval(() => { try { peaceSweep(); } catch (e) { logErr('peaceSweep: ' + e.message); } }, 5 * 60e3).unref(); setTimeout(() => { try { peaceSweep(); } catch (e) {} }, 8000);
// remind players by push when their main operations are ready (at most once an hour, only if they were active today)
// scheduled events: announce on start and end, start world events on time
function runSchedule() {
  const now = Date.now(); let changed = false;
  for (const x of S.schedule) {
    if (!x.started && now >= x.start && now < x.end) { x.started = true; changed = true;
      if (x.type.startsWith('event:')) { const k = x.type.slice(6); if (WP.EVENTS[k]) { if (S.event) endEvent(true); startEvent(k); } }
      else { const t = `${x.label || BOOSTS[x.type]} has begun! It runs until ${new Date(x.end).toUTCString().slice(0, 22)} UTC.`; systemMessage(t); broadcast('announce', { text: t }); for (const id of Object.keys(S.users)) addNote(id, 'event', t); } }
    if (x.started && !x.ended && now >= x.end) { x.ended = true; changed = true; if (BOOSTS[x.type]) { const t = `${x.label || BOOSTS[x.type]} has ended. Thanks for playing!`; systemMessage(t); broadcast('announce', { text: t }); } }
  }
  if (changed) { S.schedule = S.schedule.filter(x => !x.ended || now - x.end < 7 * 864e5); persist(); broadcast('config', effCfg()); }
}
// reminders that matter: forces mobilized, army regrouped, election coming up
function smartReminders(W) {
  const now = Date.now();
  for (const u of Object.keys(W.A)) {
    if (BOTS.isBot(u) || !S.users[u]) continue; const n = W.A[u], m = meta(u); m.rem = m.rem || {};
    if (n.gov === 'dem' && n.nextElection && n.nextElection > now && n.nextElection - now < 2 * HOUR && m.rem.elec !== n.nextElection) {
      m.rem.elec = n.nextElection; const proj = Math.round(Math.max(3, Math.min(97, n.approval * .75 + 12 - n.unemp * .7 - Math.max(0, n.infl - 3) + (n.campaign || 0))));
      addNote(u, 'election', `Election in under 2 hours — projected vote ${proj}%.${proj < 50 ? ' Campaign now from Operations!' : ''}`);
    }
    for (const v of core.wars(W, u)) { const r = core.R(W, u, v); if (!r.war) continue; const ws = core.warSince(W, u, v), key = v + ':' + ws;
      if (now - ws >= W.m.mobilize * 60e3 && now - ws < 6 * HOUR && !m.rem[key]) { m.rem[key] = 1; addNote(u, 'war', `Your forces are mobilized against ${W.A[v].name}. Open the war planner to attack.`); } }
    if (n.regroup && n.regroup < now && now - n.regroup < 30 * 60e3 && m.rem.rg !== n.regroup) { m.rem.rg = n.regroup; addNote(u, 'ready', 'Your army has regrouped and is ready for action.'); }
    const keys = Object.keys(m.rem); if (keys.length > 60) for (const k of keys.slice(0, keys.length - 60)) delete m.rem[k];
  }
}
// ---------- ranking history: one point an hour per nation (score, GDP, military power, provinces), kept 7 days ----------
// Kept in its own file so the main save stays small. Served gzipped to the Rankings page.
const RANK_FILE = path.join(DATA_DIR, 'rankhist.json'); let RH = [], rhGz = null;
try { RH = JSON.parse(fs.readFileSync(RANK_FILE, 'utf8')); if (!Array.isArray(RH)) RH = []; } catch (e) { RH = []; }
// one-time: Season 2's first hours recorded scores inflated by real-world history (fixed around 1:30 PM Mountain on Nov 28). Drop those ranking points so the race starts clean.
if (!S.migRHFix && S.fresh && S.fresh.id === '3fe332aa04') { S.migRHFix = 1; const a_ = S.fresh.t || 0, b_ = Date.parse('2026-11-28T20:45:00Z'), was = RH.length; RH = RH.filter(p => !(p.t >= a_ && p.t <= b_)); if (RH.length !== was) { try { fs.writeFileSync(RANK_FILE, JSON.stringify(RH)); } catch (e) {} } }
// total money in the world (sums only, no single treasury is revealed)
let WCASH = null;
function worldCash(W) { let all = 0, players = 0; for (const [u, n] of Object.entries(W.A)) { const c = Math.round(n.cash || 0); all += c; if (!n.ai) players += c; } return { all, players, ai: all - players, t: Date.now() }; }
// ---------- LATE-GAME PURCHASES: the weekly World Auction, the Space Race, alliance headquarters and mercenary contracts ----------
// All four destroy money and none of them raises income. Prices are set in hours of the buyer's own tax income (with a floor), so they stay expensive as nations grow.
S.late = S.late && typeof S.late === 'object' ? S.late : {}; S.late.space = S.late.space || { firsts: {} }; S.late.hist = S.late.hist || []; S.late.hof = S.late.hof || [];
const aucMin = () => S.fresh ? AUC.minBid / 100 : AUC.minBid, boxMin = () => S.fresh ? BOX.minBid / 100 : BOX.minBid; // inside a fresh season everyone starts small, so auctions open at a hundredth
const AUC = { durH: 48, everyD: 7, minBid: 1e9, step: 1.05, snipeMin: 5, pr: 15,
  items: [{ k: 'crown', ic: '👑', n: 'The Crown Jewels', title: 'Keeper of the Crown Jewels' }, { k: 'atlas', ic: '🗺', n: 'The First Atlas', title: 'Master of the First Atlas' }, { k: 'sword', ic: '🗡', n: 'The Sword of Nations', title: 'Bearer of the Sword of Nations' },
    { k: 'star', ic: '💎', n: 'The Northern Star Diamond', title: 'Holder of the Northern Star' }, { k: 'charter', ic: '📜', n: 'The Founding Charter', title: 'Guardian of the Founding Charter' }, { k: 'orb', ic: '🔮', n: "The Oracle's Orb", title: "Seer of the Oracle's Orb" }] };
const lateOff = () => (S.chaos && S.chaos.on) ? 'Not during a Chaos world: nothing there is permanent.' : S.fresh && S.fresh.wait ? 'Not available right now.' : '';
const lateTax = (W, u) => { try { return Math.max(0, core.taxIncome(W, u)) || 0; } catch (e) { return 0; } };
const latePay = (W, n, amt, cat) => { try { core.finSync(W, n); } catch (e) {} n.cash -= amt; try { core.finAdd(W, n, cat, -amt); } catch (e) {} };
const lateGive = (W, n, amt, cat) => { try { core.finSync(W, n); } catch (e) {} n.cash = (n.cash || 0) + amt; try { core.finAdd(W, n, cat, amt); } catch (e) {} };
const spaceCost = (W, u, i) => Math.round(Math.max(core.SPACE.stages[i].floor, lateTax(W, u) * core.SPACE.stages[i].h) / 1e8) * 1e8;
// headquarters levels: total paid in must reach N hours of the members' combined tax income (never less than the floor). Worked out fresh each time; a level once reached is never lost.
const hqNeed = (W, bl) => { const pooled = (bl.members || []).reduce((t, m) => t + (W.A[m] && !W.A[m].ai ? lateTax(W, m) : 0), 0), H = core.HQ; return H.hours.map((h, i) => Math.round(Math.max(H.floor[i], pooled * h) / 1e8) * 1e8); };
const mercCost = (W, u) => Math.round(Math.max(core.MERC.floor, lateTax(W, u) * core.MERC.hours) / 1e7) * 1e7;
function aucStart(by) { const n = (S.late.aucN || 0) + 1, it = AUC.items[(n - 1) % AUC.items.length], now = Date.now(); S.late.aucN = n; S.late.auc = { id: n, k: it.k, t: now, end: now + AUC.durH * HOUR, top: null, bids: 0 }; S.late.aucNext = now + AUC.everyD * 864e5; persist();
  systemMessage(`🔨 WORLD AUCTION: ${it.ic} ${it.n} is up for sale for ${AUC.durH} hours. The highest bid wins a unique title, a badge and ${AUC.pr} prestige. Bids start at ${WP.moneyS(aucMin())}. Bid from the Projects page.`); broadcast('announce', { text: `🔨 World Auction: ${it.n} is up for sale!` }); if (by) audit(by, 'World auction started', it.n); }
function aucSettle() { const a = S.late.auc; if (!a) return; const it = AUC.items.find(x => x.k === a.k) || AUC.items[0], top = a.top, n = top && S.docs['nations/' + top.u]; S.late.auc = null;
  if (top && n) { const day = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Denver' });
    seasonGrant(top.u, { cash: 0, xp: 0, titles: [{ s: 'auction', t: it.title }], badges: [{ s: 'auction', k: 'auc' + a.id, ic: it.ic, t: `${it.n} (won at auction, ${day})` }], lines: [], log: `${it.ic} You won ${it.n} at the World Auction for ${WP.moneyS(top.amt)}.` }); n.prestige = (n.prestige || 0) + AUC.pr; sendNation(top.u);
    S.late.hist.unshift({ id: a.id, k: a.k, n: it.n, ic: it.ic, name: n.name, amt: top.amt, t: Date.now(), bids: a.bids }); S.late.hist = S.late.hist.slice(0, 30); S.late.hof.unshift({ t: Date.now(), kind: 'auction', ic: it.ic, name: n.name, what: `won ${it.n} for ${WP.moneyS(top.amt)}` }); S.late.hof = S.late.hof.slice(0, 100);
    if (S.users[top.u]) addNote(top.u, 'economy', `${it.ic} You won ${it.n} at the World Auction for ${WP.moneyS(top.amt)}: a unique title, a badge and ${AUC.pr} prestige.`);
    systemMessage(`🔨 SOLD! ${n.name} won ${it.ic} ${it.n} at the World Auction for ${WP.moneyS(top.amt)}. The money is gone from the world for good.`); broadcast('announce', { text: `🔨 ${n.name} won ${it.n} for ${WP.moneyS(top.amt)}` }); }
  else systemMessage(`🔨 The World Auction for ${it.ic} ${it.n} ended with no bids.`);
  persist(); }
function aucLoop() { try { if (lateOff()) return; const now = Date.now(), a = S.late.auc; if (a) { if (now >= a.end) aucSettle(); else if (!a.warned && a.end - now < HOUR) { a.warned = 1; const it = AUC.items.find(x => x.k === a.k) || AUC.items[0]; systemMessage(`🔨 One hour left in the World Auction for ${it.ic} ${it.n}. ${a.top ? `Top bid: ${WP.moneyS(a.top.amt)} by ${pubName(a.top.u)}.` : 'No bids yet.'}`); persist(); } return; }
    if (S.config.auctionOn === false) return; if (!S.late.aucNext) { S.late.aucNext = now + 6 * HOUR; persist(); return; } if (now >= S.late.aucNext && Object.keys(S.users).length >= 3) aucStart(null); } catch (e) { logErr('auction: ' + (e.stack || e)); } }
setInterval(aucLoop, 30e3).unref();

// ---------- Mystery Box auctions: every 2 days a prize box goes up for 24 hours, next to the weekly jewel ----------
// Each box is worth a lot: its prize is rolled the moment it is won, sized to the WINNER's own economy (hours of their tax income), and 1 box in 8 is a lucky box worth double.
const BOX = { durH: 24, everyH: 48, minBid: 5e8, step: 1.05, snipeMin: 5, lucky: 1 / 8,
  items: [
    { k: 'vault', ic: '🎰', n: 'Casino Vault', d: '50 to 150 free spins on any slot machine. Each spin is staked at half an hour of your tax income (at least $100M, at most $5B) and the house pays the stake. Every win is yours.' },
    { k: 'arsenal', ic: '🪖', n: 'Arsenal Crate', d: 'A full war chest: soldiers up to 30% of your army limit, 10–20% more warships and aircraft, tanks, 2,000–6,000 munitions, +10 training and +15 morale.' },
    { k: 'bond', ic: '📜', n: 'Treasury Bond', d: 'Pays 60 to 100 hours of your tax income: a fifth at once and the rest over the next 4 days.' },
    { k: 'harvest', ic: '🌾', n: 'Golden Harvest', d: '36 to 60 hours of your own food, oil, steel and goods production, delivered at once. Anything over your storage is sold on the world market for you.' },
    { k: 'academy', ic: '🎓', n: 'Royal Academy', d: '+3 to +5 tech levels at once, skipping the research costs.' },
    { k: 'spy', ic: '🕵', n: 'Spymaster Kit', d: '60–100% more spies (at least 60), +5 training, and your covert operations cooldown is cleared.' },
    { k: 'pardon', ic: '🕊', n: "Diplomat's Pardon", d: 'Lifts every World Council measure on your nation, returns frozen assets, cuts aggression to 0 and adds +15 approval and +15 stability. (It cannot lift rogue status from a nuclear strike.)' },
    { k: 'chest', ic: '👑', n: 'Prestige Chest', d: '+25 to +40 prestige and a rare badge only box winners can have.' }] };
S.late.boxHist = S.late.boxHist || [];
const boxItem = k => BOX.items.find(x => x.k === k) || BOX.items[0];
function boxGrant(W, uid, k, sc = 1) { const n = W.A[uid], T = lateTax(W, uid), lucky = Math.random() < BOX.lucky, x = (lucky ? 2 : 1) * sc, rr = (a, b) => a + Math.random() * (b - a), M = WP.moneyS, nf = v => Math.round(v).toLocaleString('en-US'); let out = '';
  if (k === 'vault') { const spins = Math.max(5, Math.round(rr(50, 150) * x)), bet = Math.round(Math.min(core.CASINO.maxAbs, Math.max(1e8, T * .5)) / 1e6) * 1e6; const f = n.fsp && n.fsp.n > 0 ? n.fsp : null; n.fsp = { n: (f ? f.n : 0) + spins, bet: f ? Math.max(f.bet, bet) : bet, t: Date.now() }; out = `${spins} free spins at ${M(n.fsp.bet)} each (World Casino → Slots)`; }
  else if (k === 'arsenal') { const cap = core.troopCap ? core.troopCap(n) : n.troops * 2, add = Math.max(0, Math.min(cap - n.troops, Math.round(cap * .3 * x))), sh = Math.round((n.ships || 0) * rr(.1, .2) * x), ai = Math.round((n.air || 0) * rr(.1, .2) * x), tk = Math.round(rr(100, 300) * x), mu = Math.round(rr(2000, 6000) * x);
    n.troops += add; n.ships = (n.ships || 0) + sh; n.air = (n.air || 0) + ai; n.tanks = (n.tanks || 0) + tk; n.res.mun = (n.res.mun || 0) + mu; n.train = Math.min(core.maxTrain ? core.maxTrain(n) : 100, (n.train || 0) + Math.round(10 * x)); n.morale = Math.min(100, (n.morale || 0) + 15);
    out = `${nf(add)} soldiers, ${nf(sh)} warships, ${nf(ai)} aircraft, ${nf(tk)} tanks, ${nf(mu)} munitions, +${Math.round(10 * x)} training and +15 morale`; }
  else if (k === 'bond') { const tot = Math.round(Math.max(5e8, T * rr(60, 100) * x) / 1e6) * 1e6, now = Date.now(); lateGive(W, n, Math.round(tot * .2), 'other'); n.bond = { left: 4, amt: Math.round(tot * .2), next: now + 864e5, tot: (n.bond && n.bond.left ? n.bond.amt * n.bond.left : 0) }; if (n.bond.tot) n.bond.amt += Math.round(n.bond.tot / 4); delete n.bond.tot;
    out = `a bond worth ${M(tot)}: ${M(Math.round(tot * .2))} paid now and ${M(n.bond.amt)} a day for 4 days`; }
  else if (k === 'harvest') { const p = core.production(W, uid), h = rr(36, 60) * x, got = []; for (const r of ['food', 'oil', 'steel', 'goods']) { const q = Math.round(Math.max(p[r] * 6 * h, 2000 * x)); n.res[r] = (n.res[r] || 0) + q; got.push(`${nf(q)} ${r}`); } out = got.join(', '); }
  else if (k === 'academy') { const t = Math.max(3, Math.round(rr(3, 5) * x)); /* Dec 7: tech levels don't scale with the economy, so the Pocket Auction never gives fewer than the 3 promised */ n.tech = (n.tech || 0) + t; out = `+${t} tech levels (now ${n.tech})`; }
  else if (k === 'spy') { const sp = Math.max(Math.round(rr(60, 120) * x), Math.round((n.spies || 0) * rr(.6, 1) * x)); n.spies = (n.spies || 0) + sp; if (n.cd) n.cd.covert = 0; n.train = Math.min(core.maxTrain ? core.maxTrain(n) : 100, (n.train || 0) + Math.round(5 * x)); out = `${nf(sp)} more spies, +${Math.round(5 * x)} training, and your covert cooldown is cleared`; }
  else if (k === 'pardon') { const nuke = core.nukeRogue && core.nukeRogue(W, n), back = n.frozen ? n.frozen.amt || 0 : 0; if (back) lateGive(W, n, back, 'council'); n.frozen = null; n.embargo = 0; n.armsEmb = 0; n.condemned = 0; n.sanction = 0; if (!nuke) { n.rogue = 0; delete n.rogueT; n.aggr = 0; } else n.aggr = Math.min(n.aggr || 0, 50);
    n.approval = Math.min(100, (n.approval || 0) + Math.round(15 * x)); n.stability = Math.min(100, (n.stability || 0) + Math.round(15 * x)); out = `every Council measure lifted${back ? `, ${M(back)} of frozen assets returned` : ''}, aggression ${nuke ? 'cut (nuclear rogue status stays)' : 'cleared'}, +${Math.round(15 * x)} approval and stability`; }
  else if (k === 'chest') { const pr = Math.round(rr(25, 40) * x); n.prestige = (n.prestige || 0) + pr; n.badges = [...(n.badges || []), { s: 'box', k: 'box' + Date.now(), ic: '👑', t: `Prestige Chest${lucky ? ' (lucky)' : ''}, won at the Mystery Box auction` }]; out = `+${pr} prestige and a rare badge`; }
  return { lucky, out }; }
function boxStart(by) { const n = (S.late.boxN || 0) + 1, it = BOX.items[(n - 1) % BOX.items.length], now = Date.now(); S.late.boxN = n; S.late.box = { id: n, k: it.k, t: now, end: now + BOX.durH * HOUR, top: null, bids: 0 }; S.late.boxNext = now + BOX.everyH * HOUR; persist();
  systemMessage(`🎁 MYSTERY BOX AUCTION: ${it.ic} ${it.n} is up for ${BOX.durH} hours. ${it.d} Bids start at ${WP.moneyS(boxMin())}. Bid from Projects & Prestige → World races.`); broadcast('announce', { text: `🎁 Mystery Box: ${it.n} is up for auction!` }); if (by) audit(by, 'Mystery box started', it.n); }
function boxSettle() { const a = S.late.box; if (!a) return; const it = boxItem(a.k), top = a.top; S.late.box = null;
  const W = mkWorld(), n = top && W.A[top.u];
  if (top && n) { const g = boxGrant(W, top.u, a.k); core.touch(W, top.u); commit(W);
    S.late.boxHist.unshift({ id: a.id, k: a.k, n: it.n, ic: it.ic, name: n.name, amt: top.amt, t: Date.now(), lucky: g.lucky, out: g.out }); S.late.boxHist = S.late.boxHist.slice(0, 30);
    if (S.users[top.u]) addNote(top.u, 'economy', `${it.ic} You won the ${it.n} for ${WP.moneyS(top.amt)}${g.lucky ? ' and it was a LUCKY BOX (double)' : ''}: ${g.out}.`);
    systemMessage(`🎁 SOLD! ${n.name} won the ${it.ic} ${it.n} for ${WP.moneyS(top.amt)}${g.lucky ? '. It was a LUCKY BOX: everything inside doubled!' : '.'}`); broadcast('announce', { text: `🎁 ${n.name} won the ${it.n}${g.lucky ? ' (lucky box!)' : ''}` }); }
  else systemMessage(`🎁 The Mystery Box auction for the ${it.ic} ${it.n} ended with no bids.`);
  persist(); }
// ---------- Pocket Auctions (Dec 6): small auctions anyone can win ----------
// Bids are a share of the bidder's OWN daily tax income, and the highest share wins, so a small nation that bids 40% of its income beats a giant that bids 10%.
// The winner pays their bid in cash (held while they lead, returned at once if outbid) and wins a smaller Mystery Box prize, sized to their own economy.
// A winner sits out the next two Pocket Auctions, so the prizes go round.
const PKT = { durH: 4, everyH: 8, minPct: 2, step: 1, maxPct: 300, snipeMin: 3, cool: 2, sc: .35, minAmt: 1e6 };
S.late.pktHist = S.late.pktHist || []; S.late.pktCool = S.late.pktCool || {};
// Dec 7 one-time fix: a Pocket Auction Royal Academy win paid fewer than the 3 tech levels promised. Top the latest such win up to 3, once.
setTimeout(() => { try { if (S.migAcad3) return; S.migAcad3 = 1; const h = S.late.pktHist.find(x => x && x.k === 'academy' && /^\+[12] tech levels/.test(x.out || '') && Date.now() - (x.t || 0) < 3 * 864e5);
  if (!h) { persist(); return; } const got = +h.out.match(/^\+(\d)/)[1], add = 3 - got, W = mkWorld(), u = Object.keys(W.A).find(k => W.A[k] && W.A[k].name === h.name && !W.A[k].ai);
  if (!u || add < 1) { persist(); return; } W.A[u].tech = (W.A[u].tech || 0) + add; W.changed.add(u); commit(W); h.out = `+3 tech levels (now ${W.A[u].tech}; ${add} added on Dec 7 to make up the promised 3)`;
  if (S.users[u]) addNote(u, 'economy', `🎓 Royal Academy correction: your Pocket Auction prize should have been at least 3 tech levels. We've added the missing ${add} (now ${W.A[u].tech}).`);
  audit('System', 'Royal Academy Pocket Auction correction', `${h.name} +${add} tech`); persist(true); } catch (e) { logErr('Academy fix: ' + (e.stack || e)); } }, 9000);
const pktDay = (W, u) => Math.max(0, lateTax(W, u)) * 144;
const pktAmt = (W, u, pct) => Math.max(PKT.minAmt, Math.round(pktDay(W, u) * pct / 100 / 1e5) * 1e5);
const pktCool = (u, id) => { const c = S.late.pktCool[u]; return c && id <= c ? c : 0; };
function pktStart(by) { const n = (S.late.pktN || 0) + 1, it = BOX.items[(n * 3) % BOX.items.length], now = Date.now(); S.late.pktN = n; S.late.pkt = { id: n, k: it.k, t: now, end: now + PKT.durH * HOUR, top: null, bids: 0 }; S.late.pktNext = now + PKT.everyH * HOUR; persist();
  systemMessage(`🪙 POCKET AUCTION: a small ${it.ic} ${it.n} is up for ${PKT.durH} hours. Bids are a share of your own daily income, so any nation can win. Bid from Projects & Prestige → World races.`); broadcast('announce', { text: `🪙 Pocket Auction: a small ${it.n} is up. Anyone can win!` }); if (by) audit(by, 'Pocket auction started', it.n); }
function pktSettle() { const a = S.late.pkt; if (!a) return; const it = boxItem(a.k), top = a.top; S.late.pkt = null; const W = mkWorld(), n = top && W.A[top.u];
  if (top && n) { const g = boxGrant(W, top.u, a.k, PKT.sc); core.touch(W, top.u); commit(W); S.late.pktCool[top.u] = a.id + PKT.cool;
    S.late.pktHist.unshift({ id: a.id, k: a.k, n: it.n, ic: it.ic, name: n.name, pct: top.pct, amt: top.amt, t: Date.now(), lucky: g.lucky, out: g.out }); S.late.pktHist = S.late.pktHist.slice(0, 30);
    if (S.users[top.u]) addNote(top.u, 'economy', `🪙 You won the Pocket Auction (${it.ic} ${it.n}) with ${top.pct}% of a day's income (${WP.moneyS(top.amt)})${g.lucky ? ', and it was a lucky one (double)' : ''}: ${g.out}. You can bid again from the auction after next.`);
    systemMessage(`🪙 ${n.name} won the Pocket Auction (${it.ic} ${it.n}) with a bid of ${top.pct}% of a day's income${g.lucky ? '. Lucky: everything doubled!' : '.'}`); }
  else systemMessage(`🪙 The Pocket Auction for the ${it.ic} ${it.n} ended with no bids.`);
  persist(); }
function pktLoop(now) { const a = S.late.pkt; if (a) { if (now >= a.end) pktSettle(); return; } if (S.config.pktOn === false) return; if (!S.late.pktNext) { S.late.pktNext = now + HOUR; persist(); return; } if (now >= S.late.pktNext && Object.keys(S.users).length >= 3) pktStart(null); }
function bondRun(now) { let ch = false; const W = mkWorld(); for (const [u, n] of Object.entries(W.A)) { const b = n && n.bond; if (!b || !(b.left > 0) || now < b.next) continue; lateGive(W, n, b.amt, 'other'); b.left--; b.next += 864e5; core.touch(W, u); ch = true; if (S.users[u]) addNote(u, 'economy', `📜 Treasury Bond: ${WP.moneyS(b.amt)} paid into your treasury${b.left ? ` (${b.left} payment${b.left > 1 ? 's' : ''} left)` : ' (the last payment)'}.`); if (!b.left) delete n.bond; } if (ch) { commit(W); persist(); } }
// ================= WORLD TIME-LAPSE (Dec 5) =================
// Every 30 minutes the server notes which nation owns each province (only what changed since the last note), so the world's history can be replayed as a short film.
// It lives in its own small file, starts again with every new world (a season, or the real world coming back), and the last season's film is kept for the recap.
const TL_FILE = path.join(DATA_DIR, 'timelapse.json'), TL_LAST = path.join(DATA_DIR, 'timelapse-last.json'), TL_MAX = 480;
let TL = { v: 1, id: null, start: 0, names: {}, frames: [] }, TL_CUR = {}, TL_LASTC = null;
try { const x = JSON.parse(fs.readFileSync(TL_FILE, 'utf8')); if (x && x.v === 1 && Array.isArray(x.frames)) { TL = x; for (const f of TL.frames) for (const [h, u] of Object.entries(f.d)) { if (u) TL_CUR[h] = u; else delete TL_CUR[h]; } } } catch (e) {}
// A film of Season 2 put together from the saved backups (who owned what at 17 moments since Nov 28), so that season has a recap even though filming only started at its very end.
try { const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'tl-seed.json'), 'utf8')); const key = S.fresh ? 'season-' + S.fresh.id : null;
  if (seed && seed.id && seed.id === key && !TL.seeded && (!TL.id || TL.id === key)) { const first = TL.frames.length ? TL.frames[0].t : Infinity; TL = { v: 1, id: key, start: seed.start, seeded: 1, names: { ...seed.names, ...TL.names }, frames: [...seed.frames.filter(f => f.t < first), ...TL.frames] }; TL_CUR = {}; for (const f of TL.frames) for (const [h, u] of Object.entries(f.d)) { if (u) TL_CUR[h] = u; else delete TL_CUR[h]; } } } catch (e) {}
const tlKey = () => (S.fresh ? 'season-' + S.fresh.id : S.chaos && S.chaos.on ? 'chaos-' + (S.chaos.t || 0) : 'real');
function tlSnap(force) { try { if (SHUTTING || (S.fresh && S.fresh.wait)) return; const now = Date.now(), W = mkWorld(), key = tlKey();
    if (TL.id !== key) { TL = { v: 1, id: key, start: now, names: {}, frames: [] }; TL_CUR = {}; }
    const d = {}, seen = new Set(); for (const h of Object.keys(W.OWN)) { const u = W.OWN[h] && W.OWN[h].u; if (!u || !W.A[u]) continue; seen.add(h); if (TL_CUR[h] !== u) { d[h] = u; TL_CUR[h] = u; } if (!TL.names[u] || TL.names[u].n !== W.A[u].name || TL.names[u].c !== W.A[u].color) TL.names[u] = { n: W.A[u].name, c: W.A[u].color, ai: W.A[u].ai ? 1 : undefined }; }
    for (const h of Object.keys(TL_CUR)) if (!seen.has(h)) { d[h] = 0; delete TL_CUR[h]; }
    if (!TL.frames.length || Object.keys(d).length || force) TL.frames.push({ t: now, d }); else TL.frames[TL.frames.length - 1].e = now; // nothing moved: the last picture simply lasts longer
    if (TL.frames.length > TL_MAX) { const out = []; for (let i = 0; i < TL.frames.length; i++) { if (i > 0 && i < TL_MAX / 2 && i % 2 === 1 && out.length) { const a = out[out.length - 1]; Object.assign(a.d, TL.frames[i].d); a.t = TL.frames[i].t; } else out.push(TL.frames[i]); } TL.frames = out; } // old history is thinned out, recent history stays fine
    fs.writeFile(TL_FILE + '.tmp', JSON.stringify(TL), err => { if (!err) fs.rename(TL_FILE + '.tmp', TL_FILE, () => {}); }); } catch (e) { logErr('time-lapse: ' + (e.stack || e)); } }
setInterval(tlSnap, 30 * 60e3); setTimeout(tlSnap, 45e3);
function tlRow(W, table, u) { const n = W.A[u]; if (!n) return null; const i = table.indexOf(u), t = n.tally || {}; return { name: n.name, color: n.color, rank: i + 1, of: table.length, score: Math.round(core.score(W, u)), prov: core.hexesOf(W, u).length, wins: t.wins || 0, caps: t.caps || 0, exped: t.exped || 0, tech: n.tech || 0 }; }
function tlKeepSeason(W, se) { try { tlSnap(true); const table = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss)).sort((a, b) => core.score(W, b) - core.score(W, a)), rows = {}; for (const u of table) if (!W.A[u].ai) rows[u] = tlRow(W, table, u);
    TL_LASTC = { name: se.name || 'Last season', end: Date.now(), tl: TL, rows }; fs.writeFileSync(TL_LAST, JSON.stringify(TL_LASTC)); for (const u of Object.keys(rows)) if (S.users[u]) addNote(u, 'event', `🎬 Your ${se.name || 'season'} recap film is ready: open Rankings, tap My recap, then Show ${se.name || 'last season'}.`); } catch (e) { logErr('time-lapse keep: ' + (e.stack || e)); } }
function tlView(uid, last) { if (last) { if (!TL_LASTC) { try { TL_LASTC = JSON.parse(fs.readFileSync(TL_LAST, 'utf8')); } catch (e) { TL_LASTC = { none: 1 }; } } if (TL_LASTC.none) return { none: true }; return { last: true, name: TL_LASTC.name, end: TL_LASTC.end, start: TL_LASTC.tl.start, names: TL_LASTC.tl.names, frames: TL_LASTC.tl.frames, me: (TL_LASTC.rows || {})[uid] || null, uid }; }
  const W = mkWorld(), table = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss)).sort((a, b) => core.score(W, b) - core.score(W, a));
  if (!TL_LASTC) { try { TL_LASTC = JSON.parse(fs.readFileSync(TL_LAST, 'utf8')); } catch (e) { TL_LASTC = { none: 1 }; } }
  return { name: S.fresh && S.seasons && S.seasons.cur ? S.seasons.cur.name : 'The world', start: TL.start, end: Date.now(), names: TL.names, frames: TL.id === tlKey() ? TL.frames : [], me: tlRow(W, table, uid), uid, hasLast: !TL_LASTC.none, lastName: TL_LASTC.none ? null : TL_LASTC.name }; }
// ================= PLAYER-RUN COMPANIES (Dec 5) =================
// A nation can list one national company. Its share price follows how the nation itself is doing: it starts at $100 and tracks the nation's score against the day it listed (slowly, so one good hour cannot be cashed in).
// Other nations buy and sell with treasury money. Money goes to and comes from the exchange, not the founder, so shares cannot be used to hand money to a friend; the founder only earns a 1% listing fee on purchases.
// Limits: one company per nation, no shares in your own company, at most 1% of your GDP in any one company and three companies at a time, 2% fee when selling.
S.pc = S.pc && typeof S.pc === 'object' && S.pc.co ? S.pc : { co: {} };
// Dec 5 audit: the price moves slowly (about a day to follow the nation) and stays between $25 and $300, a nation must be a week old with 10 provinces to list, shares cannot be sold within 12 hours of buying,
// and a closed company cannot be replaced for 7 days. Together these stop a group from listing a tiny nation, feeding it land, and cashing in a price that ran away.
const PC = { foundGdp: .005, foundMin: 1e7, capGdp: .01, capMin: 1e6, maxHeld: 3, fee: .02, founder: .01, minBuy: 1e5, follow: .02, wreck: .5, pMin: 25, pMax: 300, ageD: 7, minProv: 10, holdH: 12, relistD: 7 };
const pcOn = () => S.config.pcOn !== false && !lateOff();
const pcCap = n => Math.max(PC.capMin, Math.floor((n && n.gdp || 0) * PC.capGdp));
const pcFoundCost = n => Math.max(PC.foundMin, Math.floor((n && n.gdp || 0) * PC.foundGdp));
function pcPayOut(W, id, f, why) { const c = S.pc.co[id]; if (!c) return; S.pc.gone = { ...(S.pc.gone || {}), [id]: Date.now() }; for (const [u, n] of Object.entries(W.A)) { const h = n && n.pcs && n.pcs[id]; if (!h) continue; const pay = Math.floor(h.u * c.p * f); if (pay > 0) lateGive(W, n, pay, 'stocks'); n.pcs = { ...n.pcs }; delete n.pcs[id]; core.touch(W, u); if (S.users[u]) addNote(u, 'economy', `🏢 ${c.name} (${c.tick}) ${why}. Your shares were paid out at ${WP.moneyS(pay)}.`); } delete S.pc.co[id]; }
function pcLoop() { try { if (!pcOn() || SHUTTING || !Object.keys(S.pc.co).length) return; const W = mkWorld(), now = Date.now(); let ch = false;
    for (const [id, c] of Object.entries(S.pc.co)) { const n = W.A[id]; if (!n || n.cap == null) { pcPayOut(W, id, PC.wreck, 'was wound up because its nation fell'); ch = true; continue; }
      const fz = n.fund && isFinite(n.fund.z) ? n.fund.z : 0; if (c.zb == null) c.zb = fz; /* Dec 5: the price follows the nation's score and its fundamentals (economy, growth, land, development, power, people, stability, prestige, how much its leader plays, reserves, war record) */
      const sr = core.score(W, id) / Math.max(1, c.base), raw_ = 100 * Math.pow(Math.max(.01, sr), .6) * Math.exp(.8 * (fz - c.zb)); if (c.adj == null) c.adj = Math.max(.5, Math.min(2, (100 * sr) / Math.max(1, raw_))); /* companies listed before the change keep their price level */
      const tgt = Math.max(PC.pMin, Math.min(PC.pMax, raw_ * c.adj)); c.p = Math.max(PC.pMin, Math.min(PC.pMax, Math.round((c.p + (tgt - c.p) * PC.follow) * 100) / 100)); c.hist = [...(c.hist || []), [now, c.p]].slice(-144); ch = true; }
    if (ch) { commit(W); persist(); } } catch (e) { logErr('player companies: ' + (e.stack || e)); } }
setInterval(pcLoop, 10 * 60e3);
// ===================== FINANCE (Dec 5): IPO days, sector funds, options, takeovers, insider tips, bond auctions, a bond market and term savings =====================
// Everything lives in S.fin (saved and restored with its own world, like player companies). Money only moves through latePay / lateGive, so every cent shows in the ledgers.
const FNC = { ipo: { everyD: 7, everyDS: 2, bookH: 24, bookHS: 6, lockH: 1, min: 2.5e5, capGdp: .02, floatGdp: .005, fee: .005, posGdp: .02, max: 8, lo: .7, hi: 1.6, oneF: .25 },
  fund: { capGdp: .1, min: 2.5e5 },
  opt: { edge: .08, capGdp: .005, min: 1e5, maxOpen: 5, terms: [6, 24, 72], z: [-1.5, -.9, -.4, .4, .9, 1.5], multMax: 25, multMin: 1.15 },
  ma: { everyH: 72, everyHS: 24, voteH: 12, voteHS: 4, block: .25, raise: .5, cashOk: .02, cashUp: .04 },
  tip: { cdH: 6, spies: 3, pMin: .35, pPer: .01, pMax: .8, costGdp: .0004, costMin: 5e6, right: .75, winH: 12 },
  auc: { h: 12, minH: 1, min: 1e7, capGdp: .5, terms: [1, 3, 7], maxRate: 20, bidMin: 1e6, defD: 7 },
  // Dec 6 (owner's decision): savings raised from 0.7/1.0/1.3% a day so they stay a little below bonds
  sav: { terms: [{ d: 1, r: .015 }, { d: 3, r: .018 }, { d: 7, r: .02 }], capGdp: .25, min: 1e6, maxN: 6, pen: .02 } };
const FIN_IPO = [['SHIP', 'Blue Horizon Shipping', '🚢', 'Shipping', 1.1], ['AIRW', 'Skyward Airlines', '✈', 'Airlines', 1.3], ['BANK', 'Sovereign Bank', '🏦', 'Banking', 1], ['PHRM', 'Helix Pharma', '💊', 'Medicine', .6], ['ORBT', 'Orbital Dynamics', '🚀', 'Space', 1.5], ['MINE', 'Deepcore Mining', '⛏', 'Mining', 1.1],
  ['MEDI', 'Lantern Media', '📺', 'Media', .9], ['RAIL', 'Continental Rail', '🚆', 'Railways', .8], ['VOLT', 'Volt Energy', '⚡', 'Energy', .9], ['ROBO', 'Cobalt Robotics', '🤖', 'Robotics', 1.4], ['INSR', 'Bulwark Insurance', '☂', 'Insurance', .7], ['TOUR', 'Wayfarer Travel', '🧳', 'Travel', 1.2]];
const FIN_FUNDS = { WAR: { n: 'War fund', ic: '⚔', d: 'Does well when the world fights: defense, oil and steel.', w: { AEGS: .5, MOIL: .25, TITN: .25 } }, PEACE: { n: 'Peace fund', ic: '🕊', d: 'Does well in quiet times: technology, food and building.', w: { NOVA: .4, HRVS: .4, TITN: .2 } },
  CMDY: { n: 'Commodities fund', ic: '📦', d: 'Oil, steel and food: rises when the world market runs short.', w: { MOIL: .4, TITN: .3, HRVS: .3 } }, GROW: { n: 'Growth fund', ic: '📈', d: 'Mostly technology, with some defense and oil. Bigger swings.', w: { NOVA: .6, AEGS: .2, MOIL: .2 } },
  WRLD: { n: 'World fund', ic: '🌐', d: 'All five companies in equal parts. The steadiest.', w: { MOIL: .2, TITN: .2, AEGS: .2, NOVA: .2, HRVS: .2 } } };
const finNew = () => ({ ipo: { co: {}, cur: null, next: 0, pos: {} }, fund: {}, fundBase: null, opt: [], n: 0, ma: { cur: null, next: 0, hist: [] }, tip: {}, auc: [], bonds: [], sav: {}, jq: {} });
function finFix() { const d = finNew(), F = S.fin && typeof S.fin === 'object' ? S.fin : (S.fin = d); for (const k of Object.keys(d)) if (F[k] == null || typeof F[k] !== typeof d[k] || (Array.isArray(d[k]) !== Array.isArray(F[k]) && d[k] !== null)) F[k] = d[k];
  for (const k of ['co', 'pos']) if (!F.ipo[k] || typeof F.ipo[k] !== 'object') F.ipo[k] = {}; if (!Array.isArray(F.ma.hist)) F.ma.hist = []; return F; }
finFix();
const finOn = () => S.config.finOn !== false && !lateOff();
const finM = v => WP.moneyS(v), finSeason = () => !!S.fresh, finId = p => p + (S.fin.n = (S.fin.n || 0) + 1);
const finHum = W => Object.entries(W.A).filter(([u, n]) => n && !n.ai && n.cap != null && S.users[u]);
const finPhi = x => { const t = 1 / (1 + .2316419 * Math.abs(x)), d = .3989423 * Math.exp(-x * x / 2), p = d * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
// big price moves (a takeover bid) are fed into the exchange a little at a time, so the tamper-proof price record stays valid
function finJumpFeed(X) { const Q = S.fin && S.fin.jq; if (!Q) return; for (const k of Object.keys(Q)) { const left = Q[k]; if (!SXK.includes(k) || !isFinite(left) || Math.abs(left) < 1e-5) { delete Q[k]; continue; } const step = Math.max(-.02, Math.min(.02, left)); X.jump = X.jump || {}; X.jump[k] = (X.jump[k] || 0) + step; Q[k] = left - step; } }
const finJump = (k, lr) => { S.fin.jq[k] = (S.fin.jq[k] || 0) + lr; };
// ---------- IPO days
const ipoP = c => Math.round(c.p * 100) / 100;
const ipoFloat = W => Math.max(1e8, finHum(W).reduce((t, [, n]) => t + (n.gdp || 0), 0) * FNC.ipo.floatGdp), ipoMax = (W, gdp) => Math.max(FNC.ipo.min, Math.floor(Math.min(gdp * FNC.ipo.capGdp, ipoFloat(W) * FNC.ipo.oneF))); // one nation may ask for at most a quarter of an offer, so it takes several to fill it
function ipoStart(W, now) { const I = S.fin.ipo, used = new Set([...Object.keys(I.co), ...Object.values(S.pc.co || {}).map(c => c.tick), ...SX_ALL]), pool = FIN_IPO.filter(x => !used.has(x[0])); if (!pool.length) return false;
  const x = pool[Math.floor(rng() * pool.length)], h = finSeason() ? FNC.ipo.bookHS : FNC.ipo.bookH; I.cur = { tick: x[0], name: x[1], ic: x[2], sec: x[3], beta: x[4], t: now, open: now + h * HOUR, bids: {} };
  try { sxHL(`IPO announced: ${x[1]} (${x[0]}) will list in ${h} hours at $100 a share. Subscriptions are open.`, null, 'ipo'); systemMessage(`🔔 IPO day: ${x[1]} (${x[0]}, ${x[3].toLowerCase()}) lists on the stock exchange in ${h} hours at $100 a share. Subscribe on the Stock Exchange page before it opens.`); } catch (e) {} return true; }
function ipoOpen(W, now) { const I = S.fin.ipo, c = I.cur; if (!c) return; const float = Math.max(1e8, finHum(W).reduce((t, [, n]) => t + (n.gdp || 0), 0) * FNC.ipo.floatGdp), tot = Object.values(c.bids).reduce((a, b) => a + b, 0), r = tot / float, a = tot > float ? float / tot : 1;
  const open = 100 * Math.max(FNC.ipo.lo, Math.min(FNC.ipo.hi, Math.pow(Math.max(.05, r), .3) * Math.exp(sxNorm() * .1)));
  for (const [u, amt] of Object.entries(c.bids)) { const n = W.A[u]; if (!n) continue; const fill = Math.floor(amt * a), back = amt - fill; if (back > 0) lateGive(W, n, back, 'stocks'); if (fill > 0) { const P = I.pos[u] = I.pos[u] || {}; P[c.tick] = { u: fill / 100, c: fill }; }
    core.touch(W, u); addNote(u, 'economy', `🔔 ${c.name} (${c.tick}) has listed. ${fill > 0 ? `You received ${finM(fill)} of shares at $100${back > 0 ? ` and ${finM(back)} was returned (the offer was ${r.toFixed(1)} times subscribed)` : ''}. It opened at $${open.toFixed(2)}.` : 'Your subscription was returned in full.'}`); }
  I.co[c.tick] = { tick: c.tick, name: c.name, ic: c.ic, sec: c.sec, beta: c.beta, t: now, p: open, open, fv: 100 * Math.pow(Math.max(.3, Math.min(3, r || .3)), .12), ix: sxShow(SX.idx.k), hist: [[now, 100], [now + 1, open]], cover: Math.round(r * 100) / 100 };
  try { sxHL(`${c.name} (${c.tick}) opened at $${open.toFixed(2)}, ${open >= 100 ? 'up' : 'down'} ${Math.abs(open - 100).toFixed(1)}% on its $100 offer price. The offer was ${r.toFixed(1)} times subscribed.`, null, 'ipo'); systemMessage(`🔔 ${c.name} (${c.tick}) has listed at $${open.toFixed(2)} a share (offer price $100, ${r.toFixed(1)} times subscribed).`); } catch (e) {}
  I.cur = null; I.next = now + (finSeason() ? FNC.ipo.everyDS : FNC.ipo.everyD) * 864e5;
  const ks = Object.keys(I.co).sort((x, y) => I.co[x].t - I.co[y].t); while (ks.length > FNC.ipo.max) ipoBuyout(W, ks.shift(), 1.1, 'was bought by a private group at a 10% premium and left the exchange'); }
function ipoBuyout(W, tick, f, why) { const I = S.fin.ipo, c = I.co[tick]; if (!c) return; for (const [u, P] of Object.entries(I.pos)) { const h = P[tick]; if (!h) continue; const n = W.A[u], pay = Math.floor(h.u * c.p * f); if (n && pay > 0) { lateGive(W, n, pay, 'stocks'); core.touch(W, u); addNote(u, 'economy', `🏢 ${c.name} (${tick}) ${why}. Your shares were paid out at ${finM(pay)}.`); } delete P[tick]; }
  try { sxHL(`${c.name} (${tick}) ${why}.`, null, 'ipo'); } catch (e) {} delete I.co[tick]; }
function ipoWalk(now) { const I = S.fin.ipo; if (I.wt && now - I.wt < 10 * 60e3) return false; I.wt = now; const ix = sxShow(SX.idx.k); let any = false;
  for (const c of Object.values(I.co)) { const m = c.ix > 0 && ix > 0 ? Math.max(-.03, Math.min(.03, Math.log(ix / c.ix))) : 0; c.ix = ix; c.fv = Math.max(10, Math.min(1500, c.fv * Math.exp(sxNorm() * .004)));
    c.p = Math.max(5, Math.min(2000, c.p * Math.exp(c.beta * m + sxNorm() * .006 + .0035 * Math.log(c.fv / c.p)))); c.hist = [...(c.hist || []), [now, ipoP(c)]].slice(-288); any = true; } return any; }
// ---------- sector funds
function fundAccrue(W, now) { const F = S.fin; F.fundAcc = F.fundAcc || {}; const t0 = F.fundT || now, dt = Math.max(0, Math.min(HOUR, now - t0)) / 864e5; F.fundT = now; if (!(dt > 0)) return; let R_ = null; try { R_ = sxDivRates(W); } catch (e) {} if (!R_ || !R_.day) return; for (const [f, D] of Object.entries(FIN_FUNDS)) { let y = 0; for (const [k, w] of Object.entries(D.w)) y += w * (R_.day[k] || 0); F.fundAcc[f] = (F.fundAcc[f] || 1) * (1 + y * dt); } } // a fund puts its companies' dividends straight back into the fund, so its price grows by them
function fundNav(f) { const F = S.fin, D = FIN_FUNDS[f]; if (!F.fundBase || !SXK.every(k => F.fundBase[k] > 0)) { F.fundBase = {}; for (const k of SXK) F.fundBase[k] = sxBase(k); } let v = 0; for (const [k, w] of Object.entries(D.w)) v += w * sxBase(k) / F.fundBase[k]; return 100 * v * ((F.fundAcc || {})[f] || 1); }
const fundVal = uid => Object.entries(S.fin.fund[uid] || {}).reduce((t, [f, h]) => t + (FIN_FUNDS[f] ? h.u * fundNav(f) : 0), 0);
// ---------- options
function optVol(k) { const C_ = SX.secs[k], X = S.sx, v = Math.max(.25, Math.min(3, X.v || 1)), vq = Math.max(.5, Math.min(2.5, (X.vr || {})[k] || 1)); return Math.sqrt(C_.b * C_.b * SX.sm * SX.sm + C_.s * C_.s * vq * vq) * v * Math.sqrt(60 / SX.tickMin); } // how much this share moves in an hour, from the exchange's own settings and how stormy the company is right now
// How far can this share travel in h hours? Prices are pulled back toward fair value, so a long wait adds less spread than a plain random walk would; earnings reports, a live takeover bid and world events add to it.
// The figures were checked against 380,000 simulated options on the real price engine: on average an option returns 88 cents per dollar of premium, and no kind returns more than the premium.
function optSig(k, h, now) { const half = sxHalfH(), th2 = 2 * Math.LN2 / half * h, ou = th2 > 1e-6 ? (1 - Math.exp(-th2)) / th2 : 1, cal = h <= 6 ? .97 : h <= 24 ? .9 : .82, sg0 = optVol(k) * cal * Math.sqrt(h * ou), er = (S.sx.er || {})[k], P = sxEarnH() * HOUR; let reps = 0; if (er && er.next > now) for (let t = er.next; t <= now + h * HOUR; t += P) reps++;
  const M = S.fin.ma.cur, ma = M && (M.t === k || M.a === k); return { sg: Math.sqrt(sg0 * sg0 + reps * .045 * .045 * cal * cal + (ma ? .12 * .12 : 0) + .012 * .012 * h / 24), rep: reps > 0 || !!ma }; }
const optDrift = (k, h) => { const fd = S.sx.fd, fv = fd && fd.anc && fd.e && fd.anc[k] > 0 && fd.e[k] > 0 ? fd.anc[k] * fd.e[k] : 0, p = sxBase(k), gap = fv > 0 && p > 0 ? Math.max(-.5, Math.min(.5, Math.log(fv / p))) : 0; return gap * (1 - Math.pow(2, -h / sxHalfH())); }; // a share away from fair value is expected to come part of the way back
function optStrikes(k, h, now) { const sg = optSig(k, h, now).sg, dr = optDrift(k, h), seen = new Set(); return FNC.opt.z.map(z => { let x = Math.round((Math.exp(dr + z * sg) - 1) * 200) / 200; if (Math.abs(x) < .005) x = z < 0 ? -.005 : .005; while (seen.has(x)) x = Math.round((x + (z < 0 ? -.005 : .005)) * 1000) / 1000; seen.add(x); return x; }).sort((a, b) => a - b); } // the six prices on offer sit at set distances for how much this share really moves
function optQuote(k, h, x, now) { const { sg, rep } = optSig(k, h, now), dr = optDrift(k, h); // a share below fair value is expected to climb part of the way back, and the price of an option allows for it
  const d = (Math.log(1 + x) - dr) / sg, pUp = 1 - finPhi(d), pDn = 1 - pUp, mult = q => { const m = (1 - FNC.opt.edge) / Math.max(1e-6, q); return m < FNC.opt.multMin ? 0 : Math.round(Math.min(FNC.opt.multMax, m) * 100) / 100; }; return { up: mult(pUp), dn: mult(pDn), rep }; }
// ---------- takeovers
function maStart(W, now) { const M = S.fin.ma, ks = SXK.slice().sort(() => rng() - .5), a = ks[0], t = ks[1], P = .12 + rng() * .13, snap = {}; let tot = 0;
  for (const [u, n] of Object.entries(W.A)) { const q = n && n.sx && n.sx.h && n.sx.h[t]; if (q > 0 && S.users[u]) { snap[u] = q; tot += q; } }
  // the price moves first and the news follows once it has moved, so nobody can read the headline and still buy at the old price
  M.cur = { id: finId('ma'), a, t, P, t0: now, end: 0, ann: 0, snap, tot, votes: {}, px: sxShow(t) }; finJump(t, Math.log(1 + .75 * P)); finJump(a, -.015); }
function maAnnounce(W, now) { const c = S.fin.ma.cur; if (!c || c.ann || Math.abs(S.fin.jq[c.t] || 0) > 1e-4) return false; const h = finSeason() ? FNC.ma.voteHS : FNC.ma.voteH, a = c.a, t = c.t, P = c.P, bid = c.px * (1 + P); c.ann = now; c.end = now + h * HOUR;
  try { sxHL(`Takeover bid: ${SX.secs[a].n} offers $${bid.toFixed(2)} a share for ${SX.secs[t].n}, ${Math.round(P * 100)}% above the market. Shareholders vote for ${h} hours.`, t, 'ma'); systemMessage(`🤝 Takeover bid: ${SX.secs[a].n} wants to buy ${SX.secs[t].n} for $${bid.toFixed(2)} a share (${Math.round(P * 100)}% above the market). Nations that held ${t} shares before the bid have ${h} hours to vote on the Stock Exchange page.`); } catch (e) {}
  for (const u of Object.keys(c.snap)) addNote(u, 'economy', `🤝 ${SX.secs[a].n} has bid for ${SX.secs[t].n}, and you hold shares. Vote to accept or hold out for more on the Stock Exchange page.`); return true; }
function maEnd(W, now) { const M = S.fin.ma, c = M.cur; if (!c || c.res) return; let yes = 0, no = 0; for (const [u, v] of Object.entries(c.votes)) { const q = c.snap[u] || 0; if (v === 'no') no += q; else yes += q; }
  const A = SX.secs[c.a].n, T = SX.secs[c.t].n, back = -Math.log(1 + .75 * c.P), hold = no > yes; c.yes = c.tot ? Math.round(yes / c.tot * 100) : 0; c.no = c.tot ? Math.round(no / c.tot * 100) : 0; c.cash = 0;
  if (hold) { if (rng() < FNC.ma.raise) { c.res = 'raised'; finJump(c.t, Math.log(1 + .6 * c.P)); c.cash = FNC.ma.cashUp; c.txt = `${T} shareholders held out, and ${A} raised its bid. The deal is done at the higher price, with a special payment to shareholders.`; } else { c.res = 'walked'; finJump(c.t, back); c.txt = `${T} shareholders held out for more, and ${A} walked away. The bid premium is gone.`; } }
  else if (rng() < FNC.ma.block) { c.res = 'blocked'; finJump(c.t, back); c.txt = `Regulators blocked the takeover of ${T} by ${A}. The bid premium is gone.`; }
  else { c.res = 'done'; finJump(c.t, Math.log(1 + .25 * c.P)); c.cash = FNC.ma.cashOk; c.txt = `${T} shareholders accepted the bid from ${A} and regulators approved it. Shareholders receive a special payment.`; } }
function maSettle(W, now) { const M = S.fin.ma, c = M.cur; if (!c || !c.res || Math.abs(S.fin.jq[c.t] || 0) > 1e-4) return false; const T = SX.secs[c.t].n;
  if (c.cash > 0) for (const [u, q] of Object.entries(c.snap)) { const n = W.A[u], pay = Math.floor(q * sxBase(c.t) * c.cash); if (n && pay > 0) { lateGive(W, n, pay, 'stocks'); core.touch(W, u); addNote(u, 'economy', `🤝 ${T}: a special payment of ${finM(pay)} for the shares you held when the bid was made.`); } }
  try { sxHL(c.txt, c.t, 'ma'); systemMessage('🤝 ' + c.txt); } catch (e) {} M.hist = [{ t: now, a: c.a, k: c.t, P: c.P, res: c.res, yes: c.yes, no: c.no }, ...M.hist].slice(0, 8); M.cur = null; M.next = now + (finSeason() ? FNC.ma.everyHS : FNC.ma.everyH) * HOUR * (.7 + rng() * .6); return true; }
// ---------- bonds between players
const bondOwed = b => Math.max(0, b.owed != null ? b.owed : b.pay);
const bondDebt = uid => S.fin.bonds.filter(b => b.iss === uid).reduce((t, b) => t + bondOwed(b), 0);
function bondRisk(W, b) { const n = W.A[b.iss]; if (!n) return .95; let r = 0; try { r += (core.CREDIT.prem[core.rating(W, n)] || 0) / 100 * .8; } catch (e) {} try { r += core.wars(W, b.iss).length * .03; } catch (e) {} if (b.st === 'default') r += .6; return Math.max(0, Math.min(.95, r)); }
function aucClose(W, a, now, why) { const F = S.fin; F.auc = F.auc.filter(x => x !== a); const iss = W.A[a.u], bids = a.bids.slice().sort((x, y) => x.r - y.r || x.t - y.t), back = (u, amt) => { const n = W.A[u]; if (n && amt > 0) { lateGive(W, n, amt, 'trade'); core.touch(W, u); } };
  if (!iss || iss.cap == null || why === 'cancel') { for (const b of bids) back(b.u, b.amt); return; }
  let left = a.amt, rate = 0; const fills = []; for (const b of bids) { if (left <= 0) { back(b.u, b.amt); continue; } const f = Math.min(left, b.amt); fills.push([b, f]); left -= f; rate = Math.max(rate, b.r); if (b.amt > f) back(b.u, b.amt - f); }
  const got = a.amt - left; if (!(got > 0)) { addNote(a.u, 'economy', `📜 Your bond auction for ${finM(a.amt)} closed with no bids.`); return; }
  for (const [b, f] of fills) { F.bonds.push({ id: finId('b'), iss: a.u, own: b.u, face: f, rate, term: a.term, t: now, due: now + a.term * 864e5, pay: Math.round(f * (1 + rate / 100 * a.term)), ask: 0, st: 'live' }); core.touch(W, b.u); addNote(b.u, 'economy', `📜 You lent ${finM(f)} to ${iss.name} at ${rate.toFixed(1)}% a day for ${a.term} day${a.term > 1 ? 's' : ''}${b.r < rate ? ` (you bid ${b.r.toFixed(1)}%, and everyone gets the clearing rate)` : ''}.`); }
  lateGive(W, iss, got, 'loans'); core.touch(W, a.u); addNote(a.u, 'economy', `📜 Your bond auction raised ${finM(got)}${left > 0 ? ` of the ${finM(a.amt)} you asked for` : ''} at ${rate.toFixed(1)}% a day. You repay ${finM(Math.round(got * (1 + rate / 100 * a.term)))} in ${a.term} day${a.term > 1 ? 's' : ''}.`);
  try { sxHL(`${iss.name} sold ${finM(got)} of ${a.term}-day bonds at ${rate.toFixed(1)}% a day.`, null, 'bond'); } catch (e) {} }
function bondPay(W, b, now) { const F = S.fin, iss = W.A[b.iss], own = W.A[b.own], owed = bondOwed(b); if (!iss || iss.cap == null) { F.bonds = F.bonds.filter(x => x !== b); if (own) addNote(b.own, 'economy', `📜 A bond could not be repaid: the nation that issued it is gone. ${finM(owed)} is lost.`); return; }
  const pay = Math.floor(Math.max(0, Math.min(owed, iss.cash || 0))); if (pay > 0) { latePay(W, iss, pay, 'loans'); core.touch(W, b.iss); if (own) { lateGive(W, own, pay, 'bonds'); core.touch(W, b.own); } }
  if (pay >= owed) { F.bonds = F.bonds.filter(x => x !== b); if (own) addNote(b.own, 'economy', `📜 ${iss.name} repaid its bond: ${finM(pay)}${b.st === 'default' ? ' (late)' : ''}.`); addNote(b.iss, 'economy', `📜 You repaid a bond: ${finM(pay)}.`); return; }
  b.owed = owed - pay; if (b.st !== 'default') { b.st = 'default'; b.defT = now; b.ask = 0; iss.defaulted = now; core.touch(W, b.iss); if (own) addNote(b.own, 'economy', `⚠ ${iss.name} failed to repay its bond in full: ${finM(pay)} paid, ${finM(b.owed)} still owed. It is collected as soon as their treasury has money, for up to ${FNC.auc.defD} days.`); addNote(b.iss, 'economy', `⚠ You could not repay a bond in full. ${finM(b.owed)} is still owed and is taken from your treasury as money comes in. Your credit rating has been cut.`); try { sxHL(`${iss.name} has defaulted on a bond.`, null, 'bond'); } catch (e) {} }
  else if (now - b.defT > FNC.auc.defD * 864e5) { F.bonds = F.bonds.filter(x => x !== b); if (own) addNote(b.own, 'economy', `📜 The rest of ${iss.name}'s defaulted bond (${finM(b.owed)}) was written off.`); } }
// ---------- the minute loop
function finLoop() { try { if (SHUTTING || lateOff() || S.config.finOn === false) return; const F = finFix(), now = Date.now(), W = mkWorld(); let ch = false;
    try { fundAccrue(W, now); } catch (e) {}
    const I = F.ipo; if (!I.next) I.next = now + 6 * HOUR; if (!I.cur && now >= I.next) { if (ipoStart(W, now)) ch = true; else I.next = now + 864e5; } if (I.cur && now >= I.cur.open) { ipoOpen(W, now); ch = true; } if (ipoWalk(now)) ch = true;
    for (const o of F.opt.filter(o => now >= o.exp)) { const s = sxBase(o.k), win = o.dir === 'up' ? s > o.K : s < o.K, n = W.A[o.u], pay = win ? Math.floor(o.stake * o.mult) : 0; if (n && pay > 0) { lateGive(W, n, pay, 'stocks'); core.touch(W, o.u); }
      if (n) addNote(o.u, 'economy', `🎯 Option settled: ${o.k} ${o.dir === 'up' ? 'above' : 'below'} $${(o.K / (S.sx.F[o.k] || 1)).toFixed(2)} ${win ? `paid ${finM(pay)} on your ${finM(o.stake)}` : `expired worthless (it closed at $${sxShow(o.k).toFixed(2)})`}.`); F.opt = F.opt.filter(x => x !== o); ch = true; }
    const M = F.ma; if (!M.next) M.next = now + (12 + rng() * 24) * HOUR; if (!M.cur && now >= M.next && sxOn()) { maStart(W, now); ch = true; } if (M.cur && !M.cur.ann) { if (maAnnounce(W, now)) ch = true; } else if (M.cur && !M.cur.res && now >= M.cur.end) { maEnd(W, now); ch = true; } if (M.cur && M.cur.res && maSettle(W, now)) ch = true;
    for (const a of F.auc.filter(a => now >= a.end)) { aucClose(W, a, now); ch = true; }
    for (const b of F.bonds.filter(b => now >= b.due)) { const o0 = bondOwed(b); bondPay(W, b, now); if (!F.bonds.includes(b) || bondOwed(b) !== o0 || b.st === 'default') ch = true; }
    for (const [u, L] of Object.entries(F.sav)) { for (const d of L.filter(d => now >= d.due)) { const n = W.A[u], pay = Math.floor(d.amt * (1 + d.r * d.d)); if (n) { lateGive(W, n, pay, 'bonds'); core.touch(W, u); addNote(u, 'economy', `🏦 Your ${d.d}-day term deposit matured: ${finM(pay)} is back in your treasury (${finM(pay - d.amt)} interest).`); } F.sav[u] = F.sav[u].filter(x => x !== d); ch = true; } if (!F.sav[u].length) delete F.sav[u]; }
    for (const [u, t] of Object.entries(F.tip)) if (!t || (t.until || 0) < now - 6 * HOUR) delete F.tip[u];
    if (ch) { commit(W); persist(); } } catch (e) { logErr('finance: ' + (e.stack || e)); } }
setInterval(finLoop, 60e3);
// ---------- what a player sees
function finView(uid) { const F = finFix(), W = mkWorld(), n = W.A[uid], now = Date.now(), gdp = (n && n.gdp) || 0, I = F.ipo, nm = u => (W.A[u] || {}).name || 'A fallen nation';
  const ipoCap = Math.max(1e6, gdp * FNC.ipo.posGdp), pos = I.pos[uid] || {};
  const cur = I.cur ? (() => { const float = Math.max(1e8, finHum(W).reduce((t, [, x]) => t + (x.gdp || 0), 0) * FNC.ipo.floatGdp), tot = Object.values(I.cur.bids).reduce((a, b) => a + b, 0); return { tick: I.cur.tick, name: I.cur.name, ic: I.cur.ic, sec: I.cur.sec, open: I.cur.open, lock: I.cur.open - FNC.ipo.lockH * HOUR, float: Math.round(float), tot: Math.round(tot), cover: Math.round(tot / float * 100) / 100, bidders: Object.keys(I.cur.bids).length, mine: I.cur.bids[uid] || 0, max: ipoMax(W, gdp), min: FNC.ipo.min }; })() : null;
  const er = S.sx.er || {}, tip = F.tip[uid] || null;
  return { on: finOn(), now, cash: n ? Math.floor(n.cash || 0) : 0, gdp: Math.round(gdp),
    ipo: { cur, next: I.cur ? 0 : I.next, fee: FNC.ipo.fee, cap: Math.round(ipoCap), list: Object.values(I.co).sort((a, b) => b.t - a.t).map(c => { const h = pos[c.tick], H = c.hist || [], d0 = H.find(x => x[0] >= now - 864e5) || H[0]; return { tick: c.tick, name: c.name, ic: c.ic, sec: c.sec, p: ipoP(c), open: Math.round(c.open * 100) / 100, t: c.t, cover: c.cover, chg: d0 && d0[1] > 0 ? Math.round((c.p / d0[1] - 1) * 1000) / 10 : 0, spark: H.filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 32)) === 0 || i === a.length - 1).map(x => x[1]), mine: h ? { u: h.u, cost: h.c, val: Math.floor(h.u * c.p), out: Math.floor(h.u * c.p * (1 - FNC.ipo.fee)) } : null }; }) },
    fund: { cap: Math.round(Math.max(1e7, gdp * FNC.fund.capGdp)), held: Math.round(fundVal(uid)), min: FNC.fund.min, list: Object.entries(FIN_FUNDS).map(([k, D]) => { const nav = fundNav(k), h = (F.fund[uid] || {})[k], H = (S.sx.hr || []).slice(-25), old = H.length ? H[0].p : null, nav0 = old ? 100 * Object.entries(D.w).reduce((t, [s, w]) => t + w * old[SX_ALL.indexOf(s)] / F.fundBase[s], 0) * ((F.fundAcc || {})[k] || 1) : nav;
      return { k, n: D.n, ic: D.ic, d: D.d, w: D.w, nav: Math.round(nav * 100) / 100, chg: nav0 > 0 ? Math.round((nav / nav0 - 1) * 1000) / 10 : 0, mine: h ? { u: h.u, cost: h.c, val: Math.floor(h.u * nav) } : null }; }) },
    opt: { cap: Math.round(Math.max(FNC.opt.min, gdp * FNC.opt.capGdp)), min: FNC.opt.min, maxOpen: FNC.opt.maxOpen, terms: FNC.opt.terms, px: Object.fromEntries(SXK.map(k => [k, Math.round(sxShow(k) * 100) / 100])), q: Object.fromEntries(SXK.map(k => [k, FNC.opt.terms.map(h => optStrikes(k, h, now).map(x => { const q = optQuote(k, h, x, now); return [x, q.up, q.dn, q.rep ? 1 : 0]; }))])),
      mine: F.opt.filter(o => o.u === uid).map(o => ({ id: o.id, k: o.k, dir: o.dir, K: Math.round(o.K / (S.sx.F[o.k] || 1) * 100) / 100, stake: o.stake, mult: o.mult, exp: o.exp, now: Math.round(sxShow(o.k) * 100) / 100 })) },
    ma: { next: F.ma.cur && F.ma.cur.ann ? 0 : F.ma.next, cur: F.ma.cur && F.ma.cur.ann ? (() => { const c = F.ma.cur; let yes = 0, no = 0; for (const [u, v] of Object.entries(c.votes)) { if (v === 'no') no += c.snap[u] || 0; else yes += c.snap[u] || 0; } return { a: c.a, an: SX.secs[c.a].n, k: c.t, kn: SX.secs[c.t].n, ic: SX.secs[c.t].ic, P: Math.round(c.P * 100), bid: Math.round(c.px * (1 + c.P) * 100) / 100, px: Math.round(sxShow(c.t) * 100) / 100, end: c.end, closed: !!c.res || now >= c.end, holders: Object.keys(c.snap).length, yes: c.tot ? Math.round(yes / c.tot * 100) : 0, no: c.tot ? Math.round(no / c.tot * 100) : 0, mine: c.snap[uid] ? { val: Math.floor(c.snap[uid] * sxBase(c.t)), share: c.tot ? Math.round(c.snap[uid] / c.tot * 1000) / 10 : 0, vote: c.votes[uid] || null } : null, block: Math.round(FNC.ma.block * 100), raise: Math.round(FNC.ma.raise * 100), cashOk: FNC.ma.cashOk * 100, cashUp: FNC.ma.cashUp * 100 }; })() : null, hist: F.ma.hist.map(h => ({ ...h, an: SX.secs[h.a].n, kn: SX.secs[h.k].n, P: Math.round(h.P * 100) })) },
    tip: { spies: n ? n.spies || 0 : 0, need: FNC.tip.spies, cost: Math.round(Math.max(FNC.tip.costMin, gdp * FNC.tip.costGdp)), cd: tip && tip.t + FNC.tip.cdH * HOUR > now ? tip.t + FNC.tip.cdH * HOUR : 0, p: Math.round(Math.max(FNC.tip.pMin, Math.min(FNC.tip.pMax, FNC.tip.pMin + ((n && n.spies) || 0) * FNC.tip.pPer)) * 100), right: FNC.tip.right * 100, last: tip && tip.say ? { k: tip.k, say: tip.say, until: tip.until, t: tip.t } : tip && tip.fail ? { fail: tip.fail, t: tip.t } : null,
      list: SXK.map(k => ({ k, n: SX.secs[k].n, ic: SX.secs[k].ic, next: (er[k] || {}).next || 0, ok: !!(er[k] && er[k].next - now <= FNC.tip.winH * HOUR && er[k].next - now > 10 * 60e3) })) },
    auc: { terms: FNC.auc.terms, maxRate: FNC.auc.maxRate, min: FNC.auc.min, bidMin: FNC.auc.bidMin, room: Math.max(0, Math.floor(gdp * FNC.auc.capGdp - bondDebt(uid) - F.auc.filter(a => a.u === uid).reduce((t, a) => t + a.amt, 0))), minH: FNC.auc.minH, rating: n ? (() => { try { return core.rating(W, n); } catch (e) { return ''; } })() : '',
      list: F.auc.map(a => { const iss = W.A[a.u], mine = a.bids.find(b => b.u === uid), tot = a.bids.reduce((t, b) => t + b.amt, 0), best = a.bids.length ? Math.min(...a.bids.map(b => b.r)) : null; return { id: a.id, u: a.u, name: nm(a.u), color: (iss || {}).color, rating: iss ? (() => { try { return core.rating(W, iss); } catch (e) { return ''; } })() : '', wars: iss ? core.wars(W, a.u).length : 0, amt: a.amt, term: a.term, maxR: a.maxR, end: a.end, t: a.t, bids: a.bids.length, tot, best, own: a.u === uid, mine: mine ? { amt: mine.amt, r: mine.r } : null }; }).sort((a, b) => a.end - b.end) },
    bonds: { mine: F.bonds.filter(b => b.own === uid).map(b => ({ id: b.id, name: nm(b.iss), face: b.face, rate: b.rate, term: b.term, due: b.due, pay: bondOwed(b), st: b.st, ask: b.ask || 0, fair: Math.floor(bondOwed(b) * (1 - bondRisk(W, b))) })), owe: F.bonds.filter(b => b.iss === uid).map(b => ({ id: b.id, name: nm(b.own), face: b.face, rate: b.rate, due: b.due, pay: bondOwed(b), st: b.st, ask: b.ask || 0 })),
      mkt: F.bonds.filter(b => b.ask > 0 && b.own !== uid).map(b => { const iss = W.A[b.iss]; return { id: b.id, name: nm(b.iss), seller: nm(b.own), rating: iss ? (() => { try { return core.rating(W, iss); } catch (e) { return ''; } })() : '', wars: iss ? core.wars(W, b.iss).length : 0, due: b.due, pay: bondOwed(b), ask: b.ask, st: b.st, fair: Math.floor(bondOwed(b) * (1 - bondRisk(W, b))), yld: b.ask > 0 ? Math.round((bondOwed(b) / b.ask - 1) * 1000) / 10 : 0, own: b.iss === uid }; }).sort((a, b) => b.yld - a.yld) },
    sav: { terms: FNC.sav.terms, cap: Math.round(Math.max(1e7, gdp * FNC.sav.capGdp)), held: (F.sav[uid] || []).reduce((t, d) => t + d.amt, 0), min: FNC.sav.min, maxN: FNC.sav.maxN, pen: FNC.sav.pen * 100, list: (F.sav[uid] || []).map(d => ({ id: d.id, amt: d.amt, d: d.d, r: d.r, t: d.t, due: d.due, pay: Math.floor(d.amt * (1 + d.r * d.d)), brk: Math.floor(d.amt * (1 - FNC.sav.pen)) })) } }; }
// ---------- what a player can do
function finAct(uid, b) { const off = lateOff(); if (off) return { error: off }; if (S.config.finOn === false) return { error: 'This part of the market is closed right now.' }; const F = finFix(), op = String(b.op || ''), W = mkWorld(), n = W.A[uid], now = Date.now(); if (!n || n.cap == null) return { error: 'Found a nation first.' };
  const amt = Math.floor(Number(b.amt)), gdp = n.gdp || 0, need = (v, min) => !(v >= min) ? `The smallest amount is ${finM(min)}.` : v > (n.cash || 0) ? 'You do not have that much in your treasury.' : ''; let msg = '';
  const done = () => { core.touch(W, uid); commit(W); persist(); return { ok: true, msg, view: finView(uid) }; };
  if (op === 'ipobid') { const c = F.ipo.cur; if (!c || now >= c.open) return { error: 'There is no IPO open for subscriptions right now.' }; const e = need(amt, FNC.ipo.min); if (e) return { error: e }; const max = ipoMax(W, gdp), have = c.bids[uid] || 0; if (have + amt > max) return { error: `You can subscribe for up to ${finM(max)} (2% of your GDP, and never more than a quarter of the offer)${have ? `, and you already have ${finM(have)} in` : ''}.` };
    latePay(W, n, amt, 'stocks'); c.bids[uid] = have + amt; msg = `🔔 ${finM(amt)} subscribed to ${c.name}. If the offer is oversubscribed you get a share of it and the rest comes back.`; return done(); }
  if (op === 'ipocancel') { const c = F.ipo.cur, have = c && c.bids[uid]; if (!have) return { error: 'You have no subscription to withdraw.' }; if (now >= c.open - FNC.ipo.lockH * HOUR) return { error: 'Subscriptions are locked for the last hour before the listing.' }; delete c.bids[uid]; lateGive(W, n, have, 'stocks'); msg = `Your ${finM(have)} subscription was returned.`; return done(); }
  if (op === 'ipobuy' || op === 'iposell') { const c = F.ipo.co[String(b.k || '')]; if (!c) return { error: 'That company is no longer listed.' }; const P = F.ipo.pos[uid] = F.ipo.pos[uid] || {}, h = P[c.tick];
    if (op === 'ipobuy') { const e = need(amt, FNC.ipo.min); if (e) return { error: e }; const cap = Math.max(1e6, gdp * FNC.ipo.posGdp), val = h ? h.u * c.p : 0; if (val + amt > cap) return { error: `You can hold up to ${finM(cap)} of one new listing (2% of your GDP).` }; latePay(W, n, amt, 'stocks'); const u = amt * (1 - FNC.ipo.fee) / c.p; P[c.tick] = { u: (h ? h.u : 0) + u, c: (h ? h.c : 0) + amt }; msg = `Bought ${finM(amt)} of ${c.name} at $${c.p.toFixed(2)}.`; return done(); }
    if (!h || !(h.u > 0)) return { error: 'You hold no shares in that company.' }; const f = b.all ? 1 : Math.max(0, Math.min(1, Number(b.f) || 1)), u = h.u * f, pay = Math.floor(u * c.p * (1 - FNC.ipo.fee)); lateGive(W, n, pay, 'stocks'); if (f >= .999) delete P[c.tick]; else P[c.tick] = { u: h.u - u, c: h.c * (1 - f) }; msg = `Sold ${c.name} shares for ${finM(pay)}.`; return done(); }
  if (op === 'fundbuy' || op === 'fundsell') { const k = String(b.k || ''); if (!FIN_FUNDS[k]) return { error: 'Unknown fund.' }; if (!sxOn()) return { error: 'The exchange is closed right now.' }; const nav = fundNav(k), P = F.fund[uid] = F.fund[uid] || {}, h = P[k];
    if (op === 'fundbuy') { const e = need(amt, FNC.fund.min); if (e) return { error: e }; const cap = Math.max(1e7, gdp * FNC.fund.capGdp); if (fundVal(uid) + amt > cap) return { error: `You can hold up to ${finM(cap)} in funds (10% of your GDP).` }; latePay(W, n, amt, 'stocks'); P[k] = { u: (h ? h.u : 0) + amt / nav, c: (h ? h.c : 0) + amt }; msg = `Bought ${finM(amt)} of the ${FIN_FUNDS[k].n}.`; return done(); }
    if (!h || !(h.u > 0)) return { error: 'You hold nothing in that fund.' }; const f = Math.max(0, Math.min(1, Number(b.f) || 1)), u = h.u * f, pay = Math.floor(u * nav); lateGive(W, n, pay, 'stocks'); if (f >= .999) delete P[k]; else P[k] = { u: h.u - u, c: h.c * (1 - f) }; msg = `Sold ${finM(pay)} of the ${FIN_FUNDS[k].n}.`; return done(); }
  if (op === 'optbuy') { const k = String(b.k || ''), ti = Number(b.t) | 0, si = Number(b.s) | 0, dir = b.dir === 'dn' ? 'dn' : 'up'; if (!SXK.includes(k) || !(ti >= 0 && ti < FNC.opt.terms.length) || !(si >= 0 && si < 6)) return { error: 'Pick a company, a price and a time.' }; if (!sxOn()) return { error: 'The exchange is closed right now.' };
    const e = need(amt, FNC.opt.min); if (e) return { error: e }; const cap = Math.max(FNC.opt.min, gdp * FNC.opt.capGdp); if (amt > cap) return { error: `One option can cost up to ${finM(cap)} (0.5% of your GDP).` }; if (F.opt.filter(o => o.u === uid).length >= FNC.opt.maxOpen) return { error: `You can have ${FNC.opt.maxOpen} options open at a time.` };
    const h = FNC.opt.terms[ti], x = optStrikes(k, h, now)[si], q = optQuote(k, h, x, now), mult = dir === 'up' ? q.up : q.dn; if (!(mult > 0)) return { error: 'That outcome is too likely to be worth an option. Pick a price further away.' };
    { const se = S.seasons && S.seasons.cur; if (S.fresh && se && se.end && now + h * HOUR > se.end - 10 * 60e3) return { error: 'That option would run past the end of the season. Pick a shorter time.' }; }
    const Ks = Math.round(sxShow(k) * (1 + x) * 100) / 100; latePay(W, n, amt, 'stocks'); F.opt.push({ id: finId('o'), u: uid, k, dir, K: Ks * (S.sx.F[k] || 1), stake: amt, mult, t: now, exp: now + h * HOUR }); msg = `🎯 Option bought: ${k} ${dir === 'up' ? 'above' : 'below'} $${Ks.toFixed(2)} in ${h} hours pays ${finM(Math.floor(amt * mult))}. Otherwise you lose the ${finM(amt)} premium and nothing more.`; return done(); }
  if (op === 'mavote') { const c = F.ma.cur; if (!c || !c.ann || c.res || now >= c.end) return { error: 'There is no takeover vote open.' }; if (!c.snap[uid]) return { error: 'Only nations that held shares when the bid was made can vote.' }; c.votes[uid] = b.v === 'no' ? 'no' : 'yes'; msg = b.v === 'no' ? 'You voted to hold out for more.' : 'You voted to accept the bid.'; persist(); return { ok: true, msg, view: finView(uid) }; }
  if (op === 'tip') { const k = String(b.k || ''), R = (S.sx.er || {})[k], fd = S.sx.fd; if (!SXK.includes(k) || !R || !fd) return { error: 'Pick a company.' }; if ((n.spies || 0) < FNC.tip.spies) return { error: `You need at least ${FNC.tip.spies} spies. Train them on the Intelligence page.` };
    const last = F.tip[uid]; if (last && last.t + FNC.tip.cdH * HOUR > now) return { error: 'Your agents are lying low. They can try again later.' }; if (!(R.next - now <= FNC.tip.winH * HOUR && R.next - now > 10 * 60e3)) return { error: `${SX.secs[k].n} is not close enough to its next report. Agents can only get in during the last ${FNC.tip.winH} hours before it.` };
    const cost = Math.round(Math.max(FNC.tip.costMin, gdp * FNC.tip.costGdp)); if ((n.cash || 0) < cost) return { error: `The operation costs ${finM(cost)}.` }; latePay(W, n, cost, 'covert'); const p = Math.max(FNC.tip.pMin, Math.min(FNC.tip.pMax, FNC.tip.pMin + (n.spies || 0) * FNC.tip.pPer));
    if (rng() >= p) { n.spies = Math.max(0, (n.spies || 0) - 1); const seen = rng() < .5; F.tip[uid] = { t: now, k, fail: seen ? 'Your agents were caught and named. One was lost.' : 'Your agents were caught before they learned anything. One was lost.', until: now }; if (seen) { try { sxHL(`Regulators caught agents of ${n.name} trying to get hold of ${SX.secs[k].n}'s results before they were published.`, k, 'tip'); } catch (e) {} } msg = '🕵 ' + F.tip[uid].fail; return done(); }
    const avg = R.acc && R.acc[1] > 0 ? R.acc[0] / R.acc[1] : fd.e[k], est = R.consE ? avg / R.consE - 1 : Math.pow(Math.max(.5, Math.min(2, fd.e[k] / avg)), -.5) - 1; let say = est > .004 ? 'beat' : est < -.004 ? 'miss' : 'line'; if (rng() > FNC.tip.right) say = ['beat', 'miss', 'line'].filter(x => x !== say)[Math.floor(rng() * 2)];
    F.tip[uid] = { t: now, k, say, until: R.next }; msg = `🕵 Your agents got inside ${SX.secs[k].n}. They expect its report to ${say === 'beat' ? 'BEAT what analysts expect' : say === 'miss' ? 'MISS what analysts expect' : 'come in about where analysts expect'}. Sources like this are right about ${Math.round(FNC.tip.right * 100)}% of the time.`; return done(); }
  if (op === 'aucopen') { const term = Number(b.term), maxR = Math.round(Number(b.maxR) * 10) / 10; if (!FNC.auc.terms.includes(term)) return { error: 'Pick a term.' }; if (!(amt >= FNC.auc.min)) return { error: `The smallest bond sale is ${finM(FNC.auc.min)}.` }; if (!(maxR >= .1 && maxR <= FNC.auc.maxRate)) return { error: `Set the highest interest you will accept, from 0.1% to ${FNC.auc.maxRate}% a day.` };
    if (F.auc.some(a => a.u === uid)) return { error: 'You already have a bond auction running.' }; if (F.bonds.some(x => x.iss === uid && x.st === 'default')) return { error: 'You have a bond in default. Repay it before borrowing again.' }; try { if (core.defaultedRecently && core.defaultedRecently(W, n)) return { error: 'No one will lend to you so soon after a default.' }; } catch (e) {}
    const room = Math.floor(gdp * FNC.auc.capGdp - bondDebt(uid)); if (amt > room) return { error: room > 0 ? `You can borrow up to ${finM(room)} more from other nations (half your GDP in total).` : 'You already owe other nations half your GDP. Repay some bonds first.' };
    { const se = S.seasons && S.seasons.cur; if (S.fresh && se && se.end && now + FNC.auc.h * HOUR + term * 864e5 > se.end) return { error: 'That bond would run past the end of the season.' }; }
    F.auc.push({ id: finId('a'), u: uid, amt, term, maxR, t: now, end: now + FNC.auc.h * HOUR, bids: [] }); msg = `📜 Your auction is open: ${finM(amt)} for ${term} day${term > 1 ? 's' : ''}, at up to ${maxR.toFixed(1)}% a day. Lenders have ${FNC.auc.h} hours to bid.`; try { sxHL(`${n.name} is selling ${finM(amt)} of ${term}-day bonds. Bids are open.`, null, 'bond'); } catch (e) {} persist(); return { ok: true, msg, view: finView(uid) }; }
  if (op === 'aucbid') { const a = F.auc.find(x => x.id === String(b.id || '')); if (!a || now >= a.end) return { error: 'That auction has closed.' }; if (a.u === uid) return { error: 'You cannot bid in your own auction.' }; const r = Math.round(Number(b.r) * 10) / 10; if (!(r >= .1 && r <= a.maxR)) return { error: `Bid an interest rate from 0.1% to ${a.maxR.toFixed(1)}% a day (the most the borrower accepts).` };
    const old = a.bids.find(x => x.u === uid), have = old ? old.amt : 0; if (!(amt >= FNC.auc.bidMin)) return { error: `The smallest bid is ${finM(FNC.auc.bidMin)}.` }; if (amt > a.amt) return { error: `The whole sale is ${finM(a.amt)}.` }; if (amt - have > (n.cash || 0)) return { error: 'You do not have that much in your treasury.' };
    if (amt > have) latePay(W, n, amt - have, 'trade'); else if (amt < have) lateGive(W, n, have - amt, 'trade'); a.bids = [...a.bids.filter(x => x.u !== uid), { u: uid, amt, r, t: now }]; msg = `📜 Bid placed: ${finM(amt)} at ${r.toFixed(1)}% a day. The lowest rates win, and every winner is paid the same clearing rate.`; return done(); }
  if (op === 'aucunbid') { const a = F.auc.find(x => x.id === String(b.id || '')), old = a && a.bids.find(x => x.u === uid); if (!old) return { error: 'You have no bid there.' }; if (now >= a.end - 10 * 60e3) return { error: 'Bids are locked for the last ten minutes.' }; a.bids = a.bids.filter(x => x !== old); lateGive(W, n, old.amt, 'trade'); msg = 'Your bid was withdrawn and the money returned.'; return done(); }
  if (op === 'aucclose' || op === 'auccancel') { const a = F.auc.find(x => x.u === uid); if (!a) return { error: 'You have no auction running.' }; if (op === 'auccancel') { if (a.bids.length) return { error: 'There are bids already. You can close the auction early, but not cancel it.' }; F.auc = F.auc.filter(x => x !== a); msg = 'Auction cancelled.'; persist(); return { ok: true, msg, view: finView(uid) }; }
    if (!a.bids.length) return { error: 'There are no bids yet.' }; if (now - a.t < FNC.auc.minH * HOUR) return { error: `An auction must stay open for at least ${FNC.auc.minH} hour.` }; aucClose(W, a, now); msg = 'Auction closed.'; return done(); }
  if (op === 'bondredeem') { const x = F.bonds.find(y => y.id === String(b.id || '') && y.iss === uid); if (!x) return { error: 'That bond is not yours to repay.' }; const owed = bondOwed(x); if ((n.cash || 0) < owed) return { error: `Repaying it takes ${finM(owed)}.` }; bondPay(W, x, now); msg = `📜 Bond repaid: ${finM(owed)}.`; return done(); }
  if (op === 'bondask') { const x = F.bonds.find(y => y.id === String(b.id || '') && y.own === uid); if (!x) return { error: 'That bond is not yours.' }; const pr = Math.floor(Number(b.price) || 0); if (pr > 0 && pr > bondOwed(x) * 1.5) return { error: 'That asking price is far above what the bond pays.' }; x.ask = Math.max(0, pr); msg = pr > 0 ? `Listed for sale at ${finM(pr)}.` : 'Taken off the market.'; persist(); return { ok: true, msg, view: finView(uid) }; }
  if (op === 'bondbuy') { const x = F.bonds.find(y => y.id === String(b.id || '')); if (!x || !(x.ask > 0)) return { error: 'That bond is no longer for sale.' }; if (x.own === uid) return { error: 'That is your own bond.' }; if (Number(b.price) && Math.floor(Number(b.price)) !== x.ask) return { error: 'The asking price just changed. Check it and try again.' }; if ((n.cash || 0) < x.ask) return { error: 'You do not have that much in your treasury.' };
    const sel = W.A[x.own], pr = x.ask; latePay(W, n, pr, x.iss === uid ? 'loans' : 'bonds'); if (sel) { lateGive(W, sel, pr, 'bonds'); core.touch(W, x.own); addNote(x.own, 'economy', `📜 Your bond from ${(W.A[x.iss] || {}).name || 'a fallen nation'} was sold for ${finM(pr)}.`); }
    if (x.iss === uid) { F.bonds = F.bonds.filter(y => y !== x); msg = `📜 You bought back your own bond for ${finM(pr)}. It is cancelled.`; } else { x.own = uid; x.ask = 0; msg = `📜 Bond bought for ${finM(pr)}. It pays ${finM(bondOwed(x))}.`; } return done(); }
  if (op === 'savopen') { const T = FNC.sav.terms.find(t => t.d === Number(b.d)); if (!T) return { error: 'Pick a term.' }; const e = need(amt, FNC.sav.min); if (e) return { error: e }; const L = F.sav[uid] = F.sav[uid] || [], held = L.reduce((t, d) => t + d.amt, 0), cap = Math.max(1e7, gdp * FNC.sav.capGdp); if (L.length >= FNC.sav.maxN) return { error: `You can have ${FNC.sav.maxN} term deposits at a time.` }; if (held + amt > cap) return { error: `You can lock up to ${finM(cap)} in term deposits (25% of your GDP).` };
    { const se = S.seasons && S.seasons.cur; if (S.fresh && se && se.end && now + T.d * 864e5 > se.end) return { error: 'That deposit would run past the end of the season.' }; }
    latePay(W, n, amt, 'bonds'); L.push({ id: finId('s'), amt, d: T.d, r: T.r, t: now, due: now + T.d * 864e5 }); msg = `🏦 ${finM(amt)} locked for ${T.d} day${T.d > 1 ? 's' : ''}. It returns ${finM(Math.floor(amt * (1 + T.r * T.d)))}, and it cannot be looted in a war while it is locked.`; return done(); }
  if (op === 'savbreak') { const L = F.sav[uid] || [], d = L.find(x => x.id === String(b.id || '')); if (!d) return { error: 'That deposit is not open.' }; const pay = Math.floor(d.amt * (1 - FNC.sav.pen)); F.sav[uid] = L.filter(x => x !== d); if (!F.sav[uid].length) delete F.sav[uid]; lateGive(W, n, pay, 'bonds'); msg = `🏦 Deposit broken early: ${finM(pay)} returned (no interest, and a ${FNC.sav.pen * 100}% penalty).`; return done(); }
  return { error: 'Unknown action.' }; }
function pcView(uid) { const W = mkWorld(), n = W.A[uid], held = (n && n.pcs) || {};
  return { on: pcOn(), fee: PC.fee, cap: n ? pcCap(n) : 0, maxHeld: PC.maxHeld, min: PC.minBuy, cash: n ? Math.floor(n.cash || 0) : 0, mine: !!S.pc.co[uid], foundCost: n ? pcFoundCost(n) : 0,
    list: Object.entries(S.pc.co).filter(([id]) => W.A[id]).map(([id, c]) => { const h = held[id], holders = Object.values(W.A).filter(x => x && x.pcs && x.pcs[id]).length; return { id, name: c.name, tick: c.tick, nation: W.A[id].name, color: W.A[id].color, p: c.p, chg: Math.round((c.p / 100 - 1) * 1000) / 10, t: c.t, holders, own: id === uid, spark: (c.hist || []).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 24)) === 0).map(x => x[1]), fund: W.A[id].fund ? { z: W.A[id].fund.z, p: W.A[id].fund.p } : null, mine: h ? { u: h.u, cost: h.c, val: Math.floor(h.u * c.p), out: Math.floor(h.u * c.p * (1 - PC.fee)) } : null }; }).sort((a, b) => b.holders - a.holders || b.p - a.p) }; }
function pcAct(uid, b) { if (!pcOn()) return { error: 'Player companies are closed right now.' }; const op = String(b.op || ''), W = mkWorld(), n = W.A[uid], M = WP.moneyS; if (!n || n.cap == null) return { error: 'Found a nation first.' }; let msg = '';
  if (op === 'found') { if (S.pc.co[uid]) return { error: 'Your nation already has a company listed.' }; const name = String(b.name || '').replace(/\s+/g, ' ').trim(), tick = String(b.tick || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (name.length < 3 || name.length > 28) return { error: 'The company name must be 3 to 28 characters.' }; if (tick.length < 3 || tick.length > 4) return { error: 'The ticker must be 3 or 4 letters.' };
    if ((typeof SX_ALL !== 'undefined' && SX_ALL.includes(tick)) || Object.values(S.pc.co).some(c => c.tick === tick)) return { error: `The ticker ${tick} is already taken.` }; if (Object.values(S.pc.co).some(c => c.name.toLowerCase() === name.toLowerCase())) return { error: 'That company name is already taken.' };
    try { if (MOD.isProfane(name) || MOD.isProfane(tick)) return { error: 'Please choose a different name.' }; } catch (e) {}
    if (Date.now() - (n.created || 0) < PC.ageD * 864e5) return { error: `A nation must be ${PC.ageD} days old to list a company.` }; if (core.hexesOf(W, uid).length < PC.minProv) return { error: `A nation needs at least ${PC.minProv} provinces to list a company.` };
    { const g = (S.pc.gone || {})[uid] || 0; if (Date.now() - g < PC.relistD * 864e5) return { error: `Your last company was closed less than ${PC.relistD} days ago. You can list a new one in ${Math.ceil((g + PC.relistD * 864e5 - Date.now()) / 36e5)} hours.` }; }
    const cost = pcFoundCost(n); if ((n.cash || 0) < cost) return { error: `Listing a company costs ${M(cost)}.` }; latePay(W, n, cost, 'projects'); S.pc.co[uid] = { name, tick, t: Date.now(), base: Math.max(1, core.score(W, uid)), zb: (n.fund && isFinite(n.fund.z)) ? n.fund.z : 0, adj: 1, p: 100, hist: [[Date.now(), 100]] };
    systemMessage(`🏢 New listing: ${n.name} has floated ${name} (${tick}) on the stock exchange at $100 a share.`); msg = `🏢 ${name} (${tick}) is listed at $100 a share. Its price now follows how your nation does.`; }
  else if (op === 'buy') { const id = String(b.id || ''), c = S.pc.co[id]; if (!c || !W.A[id]) return { error: 'That company is no longer listed.' }; if (id === uid) return { error: 'You cannot buy shares in your own company.' };
    const amt = Math.floor(+b.amt || 0); if (!(amt >= PC.minBuy)) return { error: `The smallest purchase is ${M(PC.minBuy)}.` }; const pcs = n.pcs || {}, h = pcs[id]; if (!h && Object.keys(pcs).length >= PC.maxHeld) return { error: `You can hold shares in ${PC.maxHeld} player companies at a time. Sell one first.` };
    const cap = pcCap(n), had = h ? h.c : 0; if (had + amt > cap) return { error: had >= cap ? `You have reached your limit of ${M(cap)} in this company.` : `You can put ${M(cap - had)} more into this company (the limit is ${M(cap)}, 1% of your GDP).` }; if ((n.cash || 0) < amt) return { error: `You only have ${M(n.cash || 0)} in your treasury.` };
    latePay(W, n, amt, 'stocks'); const u = amt / c.p; n.pcs = { ...pcs, [id]: { u: (h ? h.u : 0) + u, c: had + amt, t: Date.now() } }; const f = W.A[id], cut = Math.floor(amt * PC.founder); if (cut > 0) { lateGive(W, f, cut, 'stocks'); core.touch(W, id); }
    msg = `🏢 Bought ${M(amt)} of ${c.name} (${c.tick}) at $${c.p.toFixed(2)} a share.`; }
  else if (op === 'sell') { const id = String(b.id || ''), c = S.pc.co[id], h = n.pcs && n.pcs[id]; if (!h) return { error: 'You hold no shares in that company.' }; if (!c) { n.pcs = { ...n.pcs }; delete n.pcs[id]; core.touch(W, uid); commit(W); persist(); return { error: 'That company is no longer listed.' }; }
    if (h.t && Date.now() - h.t < PC.holdH * HOUR) return { error: `Shares must be held for ${PC.holdH} hours before they can be sold. You can sell in ${Math.ceil((h.t + PC.holdH * HOUR - Date.now()) / 60e3)} minutes.` };
    const out = Math.floor(h.u * c.p * (1 - PC.fee)); lateGive(W, n, out, 'stocks'); n.pcs = { ...n.pcs }; delete n.pcs[id]; msg = `🏢 Sold your ${c.name} shares for ${M(out)} (${out >= h.c ? 'a gain of ' + M(out - h.c) : 'a loss of ' + M(h.c - out)}).`; }
  else if (op === 'close') { const c = S.pc.co[uid]; if (!c) return { error: 'You have no company listed.' }; pcPayOut(W, uid, 1, 'was taken off the exchange by its founder'); msg = `🏢 ${c.name} was taken off the exchange. Every shareholder was paid out at today's price.`; }
  else return { error: 'Unknown action.' };
  core.touch(W, uid); commit(W); persist(); return { ok: true, msg, view: pcView(uid) }; }
// ================= PREDICTION MARKET (Dec 5) =================
const pmMapKey = () => `${S.mapVersion || 0}:${S.map2 ? 1 : 0}:${S.map3 ? 1 : 0}`; // which map the province numbers belong to
// Nations stake treasury money on simple questions that settle by themselves: who leads the world by score a day from now, and which side of a war between two players takes more of the other's land in the next day.
// It is a shared pool: the winners split everything staked (less a 5% cut that leaves the world), so the payout moves as bets come in. To stop it being used to pass money between friends, each nation
// can stake at most 2% of its GDP on one question, and the two sides of a war cannot bet on their own war.
S.pm = S.pm && typeof S.pm === 'object' && Array.isArray(S.pm.m) ? S.pm : { m: [], hist: [], n: 0 };
const PM = { cut: .05, capGdp: .02, capMin: 1e6, minBet: 1e5, runH: 24, betH: 18, maxWar: 4 };
const pmOn = () => S.config.pmOn !== false && !lateOff();
const pmCap = n => Math.max(PM.capMin, Math.floor((n && n.gdp || 0) * PM.capGdp));
const pmTotal = m => Object.values(m.pool || {}).reduce((a, b) => a + b, 0);
// ---------- More questions (Dec 5): besides the leader and the wars, the market keeps a handful of other questions open, picked at random from the list below, each running 6, 12 or 24 hours.
// Every one settles by itself from the state of the world. Questions one nation could decide cheaply on its own (a war being declared, a Council vote passing) are deliberately not on the list.
const PMQ = (() => { const live = W => Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !W.A[u].ai && S.users[u]);
  const top = (W, f, n) => live(W).sort((a, b) => f(b, W) - f(a, W)).slice(0, n || 5), nm = (W, u) => (W.A[u] || {}).name || 'A fallen nation';
  const natOpts = (W, ids, extra) => [...ids.map(u => ({ id: u, n: W.A[u].name })), ...(extra || [{ id: 'field', n: 'Someone else' }])];
  const prov = (W, u) => core.hexesOf(W, u).length, sxp = k => (S.sx && S.sx.p && S.sx.p[k] ? S.sx.p[k] / ((S.sx.F || {})[k] || 1) : 0);
  // "who gains the most of X": everyone's X is noted when the question opens; the winner is whoever added the most (nobody gaining anything is its own answer)
  const gain = (label, unit, f, minGain) => ({ make: (W, h) => { const ids = top(W, f, 5); if (ids.length < 3) return null; const s = {}; for (const u of live(W)) s[u] = f(u, W); return { q: `Who will ${label} in the next ${h} hours?`, opts: natOpts(W, ids, [{ id: 'field', n: 'Someone else' }, { id: 'none', n: 'Nobody' }]), s }; },
    res: (W, m) => { let best = null, bg = minGain || 0; for (const u of live(W)) { if (m.s[u] == null) continue; const g = f(u, W) - m.s[u]; if (g > bg) { bg = g; best = u; } } if (!best) return { win: 'none', why: 'nobody gained any' }; return { win: m.opts.some(o => o.id === best) ? best : 'field', why: `${nm(W, best)} gained the most (${unit(bg)})` }; } });
  // "who will have the most X at the end"
  const most = (label, unit, f) => ({ make: (W, h) => { const ids = top(W, f, 5); return ids.length < 3 ? null : { q: `Who will ${label} in ${h} hours?`, opts: natOpts(W, ids) }; }, res: (W, m) => { const b = top(W, f, 1)[0]; return b ? { win: m.opts.some(o => o.id === b) ? b : 'field', why: `${nm(W, b)} (${unit(f(b, W))})` } : { win: null, why: 'no nations left' }; } });
  const yesno = (qf, test) => ({ make: (W, h) => ({ q: qf(h), opts: [{ id: 'yes', n: 'Yes' }, { id: 'no', n: 'No' }] }), res: (W, m) => { const r = test(W, m); return { win: r ? 'yes' : 'no', why: r ? (typeof r === 'string' ? r : 'it happened') : 'it did not happen' }; } });
  const price = r => ({ make: (W, h) => { const p0 = core.prices(W)[r]; return p0 > 0 ? { q: `World market: will ${r === 'mun' ? 'munitions' : r} cost more or less than $${p0} in ${h} hours?`, opts: [{ id: 'up', n: 'More' }, { id: 'down', n: 'Less' }, { id: 'same', n: 'Exactly the same' }], s: { p0 } } : null; }, res: (W, m) => { const p1 = core.prices(W)[r]; return { win: p1 > m.s.p0 ? 'up' : p1 < m.s.p0 ? 'down' : 'same', why: `it went from $${m.s.p0} to $${p1}` }; } });
  const M = WP.moneyS, N = v => Math.round(v).toLocaleString('en-US');
  return {
    provgain: gain('gain the most provinces', g => `${N(g)} province${g === 1 ? '' : 's'}`, (u, W) => prov(W, u)),
    scoregain: gain('add the most score', g => `${N(g)} points`, (u, W) => core.score(W, u)),
    techgain: gain('gain the most tech levels', g => `${N(g)} level${g === 1 ? '' : 's'}`, (u, W) => (W.A[u].tech || 0)),
    popgain: gain('grow its population the most', g => `${N(g)} people`, (u, W) => (W.A[u].pop || 0)),
    gdpgain: gain('grow its GDP the most', g => M(g), (u, W) => (W.A[u].gdp || 0)),
    xpgain: gain('earn the most experience', g => `${N(g)} XP`, (u, W) => (W.A[u].xp || 0)),
    army: most('have the largest army', v => `${N(v)} troops`, (u, W) => (W.A[u].troops || 0)),
    navy: most('have the largest navy', v => `${N(v)} ships`, (u, W) => (W.A[u].ships || 0)),
    air: most('have the largest air force', v => `${N(v)} aircraft`, (u, W) => (W.A[u].air || 0)),
    rich: most('have the fullest treasury', v => M(v), (u, W) => (W.A[u].cash || 0)),
    gdp: most('have the biggest economy (GDP)', v => M(v), (u, W) => (W.A[u].gdp || 0)),
    land: most('hold the most provinces', v => `${N(v)} provinces`, (u, W) => prov(W, u)),
    tech: most('be the most advanced (tech level)', v => `tech ${N(v)}`, (u, W) => (W.A[u].tech || 0)),
    happy: most('have the happiest people (approval)', v => `${Math.round(v)}% approval`, (u, W) => (W.A[u].approval || 0)),
    nuke: yesno(h => `Will a nuclear weapon be launched in the next ${h} hours?`, (W, m) => { const x = (S.nukes || []).find(n => n.t > m.t); return x ? `${x.byName} launched at ${x.toName}` : false; }),
    capital: yesno(h => `Will a player's capital fall in the next ${h} hours?`, (W, m) => { const x = (S.fallen || []).find(f => f.t > m.t && !f.ai && !BOTS.isBot(f.id)); return x ? `${x.name} fell to ${x.byName || 'an enemy'}` : false; }),
    jackpot: yesno(h => `Will the slots jackpot be won in the next ${h} hours?`, (W, m) => { const l = S.casino && S.casino.jp && S.casino.jp.last; return l && l.t > m.t ? `${l.name} won it` : false; }),
    jackpot2: yesno(h => `Will the tables jackpot be won in the next ${h} hours?`, (W, m) => { const l = S.casino && S.casino.jp2 && S.casino.jp2.last; return l && l.t > m.t ? `${l.name} won it` : false; }),
    disaster: yesno(h => `Will a natural disaster strike a nation in the next ${h} hours?`, (W, m) => { const x = (S.dis || []).find(d => d.t > m.t); return x ? `${x.name} was hit${x.place ? ' at ' + x.place : ''}` : false; }),
    bigland: yesno(h => `Will more than 10 provinces change hands between nations in the next ${h} hours?`, (W, m) => { let k = 0; for (const [h_, u] of Object.entries(m.s.own)) { const o = W.OWN[h_] && W.OWN[h_].u; if (o && o !== u) k++; } return k > 10 ? `${k} provinces changed hands` : false; }),
    oil: price('oil'), food: price('food'), steel: price('steel'), goods: price('goods'), mun: price('mun'),
    stock: { make: (W, h) => { const s = {}; for (const k of SXK) s[k] = sxp(k); return SXK.every(k => s[k] > 0) ? { q: `Stock exchange: which company's share price will rise the most in ${h} hours?`, opts: SXK.map(k => ({ id: k, n: `${k} (${(SX.secs && SX.secs[k] && SX.secs[k].n) || k})` })), s } : null; },
      res: (W, m) => { let b = null, bv = -Infinity; for (const k of SXK) { const v = m.s[k] > 0 ? sxp(k) / m.s[k] - 1 : -Infinity; if (v > bv) { bv = v; b = k; } } return { win: b, why: `${b} moved ${(bv * 100).toFixed(1)}%` }; } },
    index: { make: (W, h) => { const v = SXK.reduce((a, k) => a + sxp(k), 0); return v > 0 ? { q: `Stock exchange: will the five companies together be worth more or less in ${h} hours?`, opts: [{ id: 'up', n: 'More' }, { id: 'down', n: 'Less' }], s: { v } } : null; }, res: (W, m) => { const v = SXK.reduce((a, k) => a + sxp(k), 0); return v === m.s.v ? { win: null, why: 'it ended exactly level' } : { win: v > m.s.v ? 'up' : 'down', why: `it moved ${((v / m.s.v - 1) * 100).toFixed(2)}%` }; } },
    alliance: { make: (W, h) => { const B = Object.values(S.blocs || {}).filter(b => b && (b.members || []).filter(u => W.A[u]).length >= 2); return B.length < 2 ? null : { q: `Which alliance will hold the most provinces in ${h} hours?`, opts: B.slice(0, 6).map(b => ({ id: b.id, n: b.name })) }; },
      res: (W, m) => { let b = null, bv = -1; for (const o of m.opts) { const B = (S.blocs || {})[o.id]; if (!B) continue; const v = (B.members || []).reduce((a, u) => a + (W.A[u] ? prov(W, u) : 0), 0); if (v > bv) { bv = v; b = o.id; } } return { win: b, why: b ? `${(m.opts.find(o => o.id === b) || {}).n} holds ${bv}` : 'no alliance is left' }; } },
  }; })();
// who may not bet: anyone who could make the answer come true by themselves
const pmAtWar = (W, u) => { try { return core.wars(W, u).length > 0; } catch (e) { return false; } };
PMQ.nuke.bar = (W, u) => W.A[u] && W.A[u].nuke ? 'you have a nuclear program, so you cannot bet on this one' : '';
PMQ.capital.bar = PMQ.bigland.bar = (W, u) => pmAtWar(W, u) ? 'you are at war, so you cannot bet on this one' : '';
const pmBar = (W, uid, m) => { const t = PMQ[m.k]; if (!t || !t.bar || !W.A[uid]) return ''; try { return t.bar(W, uid) || ''; } catch (e) { return ''; } };
PMQ.bigland.make = (W, h) => { const own = {}; for (const [hx, o] of Object.entries(W.OWN)) if (o && o.u) own[hx] = o.u; return { q: `Will more than 10 provinces change hands between nations in the next ${h} hours?`, opts: [{ id: 'yes', n: 'Yes' }, { id: 'no', n: 'No' }], s: { own } }; };
const PM_RANDOM = 6; // how many of these are kept open at once
function pmPay(W, m, win) { const tot = pmTotal(m), onWin = win != null ? (m.pool[win] || 0) : 0, out = {}; if (!tot) return out;
  for (const [u, B] of Object.entries(m.bets || {})) { const n = W.A[u]; if (!n) continue; const mine = Object.values(B).reduce((a, b) => a + b, 0); let pay = 0, back = false;
    if (win == null || !onWin || onWin >= tot) { pay = mine; back = true; } // nobody on the other side: nothing to win, so nobody loses the 5% either
    // Dec 6 fix: the winners' line used to sit at the end of the comment above, so it never ran and nobody who called a market right was ever paid.
    // A winner also always gets at least their own stake back: the 5% cut comes only out of what the losers put in.
    else if (B[win]) pay = Math.max(B[win], Math.floor(B[win] + (tot - onWin) * (1 - PM.cut) * B[win] / onWin));
    if (pay > 0) { lateGive(W, n, pay, 'other'); core.touch(W, u); } out[u] = { staked: mine, pay, back, on: { ...B } };
    if (S.users[u]) addNote(u, 'economy', back ? `🔮 Prediction market: "${m.q}" ended with no winner, so your ${WP.moneyS(mine)} was returned.` : pay > 0 ? `🔮 Prediction market: you called it! "${m.q}" paid you ${WP.moneyS(pay)} for your ${WP.moneyS(B[win])} stake.` : `🔮 Prediction market: "${m.q}" did not go your way. Your ${WP.moneyS(mine)} stake is gone.`); }
  return out; }
function pmResolve(W, m, now) { let win = null, why = '';
  if (m.k === 'lead') { const top = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss)).sort((a, b) => core.score(W, b) - core.score(W, a))[0]; win = top ? (m.opts.some(o => o.id === top) ? top : 'field') : null; why = top ? `${W.A[top].name} leads the world` : 'nobody leads'; }
  else if (m.k === 'war' && m.mv !== undefined && m.mv !== pmMapKey()) { win = null; why = 'the map changed while it was running, so the question is void'; } // Dec 6: province numbers change with the map
  else if (m.k === 'war' && m.peace) { win = null; why = 'the two sides made peace before the time was up, so the question is void'; } // Dec 5 audit: a treaty (which can hand over land) never decides a bet
  else if (m.k === 'war') { /* Dec 6: only land actually captured in battle during the market counts (not land that changed hands any other way) */ const own = h => W.OWN[h] && W.OWN[h].u, cq = (h, x) => !m.capOn || (m.cap || {})[h] === x, ga = (m.hb || []).filter(h => own(h) === m.a && cq(h, m.a)).length, gb = (m.ha || []).filter(h => own(h) === m.b && cq(h, m.b)).length; win = ga > gb ? m.a : gb > ga ? m.b : null; why = win ? `${(W.A[win] || {}).name || 'The winner'} took ${Math.max(ga, gb)} province${Math.max(ga, gb) > 1 ? 's' : ''} against ${Math.min(ga, gb)}` : `it ended level (${ga} each)`; }
  if (PMQ[m.k]) { try { const r = PMQ[m.k].res(W, m) || {}; win = r.win == null ? null : r.win; why = r.why || ''; } catch (e) { win = null; why = 'it could not be settled, so every stake was returned'; logErr('prediction question ' + m.k + ': ' + (e.stack || e)); } }
  const paid = pmPay(W, m, win), tot = pmTotal(m), wn = win == null ? null : (m.opts.find(o => o.id === win) || {}).n || null;
  S.pm.hist.unshift({ id: m.id, k: m.k, ab: m.k === 'war' ? m.a + '|' + m.b : undefined, q: m.q, win: wn, why, total: tot, t: now, paid }); S.pm.hist = S.pm.hist.slice(0, 20);
  if (false && tot > 0) /* Dec 7: no longer posted in World Chat; bettors still get their own note */ systemMessage(`🔮 Prediction market: "${m.q}" is settled: ${wn ? `${wn} (${why})` : why + ', all stakes returned'}. ${WP.moneyS(tot)} was at stake.`); }
function pmVoid(refund, why) { try { if (!S.pm || !S.pm.m.length) return; for (const m of S.pm.m) if (refund) for (const [u, B] of Object.entries(m.bets || {})) { const d = S.docs['nations/' + u], amt = Object.values(B).reduce((a, b) => a + b, 0); if (d && amt > 0) { applyGrant(d, { cash: amt, log: `🔮 The prediction market closed because ${why}. Your ${WP.moneyS(amt)} stake is back in your treasury.` }); } } S.pm.m = []; } catch (e) { logErr('pmVoid: ' + (e.stack || e)); } }
function pmLoop() { try { if (!pmOn() || SHUTTING) return; if (finaleLock()) return; const now = Date.now(), W = mkWorld(); let ch = false;
    const live = u => W.A[u] && !W.A[u].ai && S.users[u] && W.A[u].cap != null;
    for (const m of S.pm.m.slice()) { const peace = m.k === 'war' && (!live(m.a) || !live(m.b) || !core.atWar(W, m.a, m.b)); if (now >= m.end || peace) { if (peace && now < m.end) m.peace = 1; pmResolve(W, m, now); S.pm.m = S.pm.m.filter(x => x !== m); ch = true; } }
    const seEnd = S.fresh && S.seasons && S.seasons.cur && S.seasons.cur.end, room = !seEnd || seEnd - now > 7 * HOUR, roomDay = !seEnd || seEnd - now > (PM.runH + 1) * HOUR; // never open a question that would outlive the season world (the shortest ones run 6 hours)
    if (room) { const mk = (o) => { S.pm.n = (S.pm.n || 0) + 1; const m = { id: 'pm' + S.pm.n, t: now, close: now + PM.betH * HOUR, end: now + PM.runH * HOUR, pool: {}, bets: {}, ...o }; S.pm.m.push(m); ch = true; return m; };
      if (roomDay && !S.pm.m.some(m => m.k === 'lead')) { const top = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && !(W.A[u].ai && W.A[u].ai.boss)).sort((a, b) => core.score(W, b) - core.score(W, a)).slice(0, 5); if (top.length >= 3) mk({ k: 'lead', q: 'Who will lead the world by score in 24 hours?', opts: [...top.map(u => ({ id: u, n: W.A[u].name })), { id: 'field', n: 'Someone else' }] }); }
      // random extra questions: never two of the same kind at once, and a kind that just settled waits 3 hours
      { const openK = new Set(S.pm.m.map(m => m.k)), recent = new Set(S.pm.hist.filter(h => now - h.t < 3 * HOUR).map(h => h.k)); let tries = 0;
        while (S.pm.m.filter(m => PMQ[m.k]).length < PM_RANDOM && tries++ < 12) { const FAM = { oil: 'price', food: 'price', steel: 'price', goods: 'price', mun: 'price', stock: 'sx', index: 'sx', jackpot: 'jp', jackpot2: 'jp' }, famOpen = new Set([...openK].map(k => FAM[k]).filter(Boolean)); /* one question per family at a time, so the list stays varied */ const pool = Object.keys(PMQ).filter(k => !openK.has(k) && !recent.has(k) && !(FAM[k] && famOpen.has(FAM[k]))); if (!pool.length) break; const k = pool[Math.floor(Math.random() * pool.length)], h = [6, 12, 12, 24][Math.floor(Math.random() * 4)]; openK.add(k);
          if (seEnd && seEnd - now <= (h + 1) * HOUR) continue; let d = null; try { d = PMQ[k].make(W, h); } catch (e) { d = null; logErr('prediction question ' + k + ' (open): ' + (e.stack || e).toString().slice(0, 300)); } if (!d || !d.opts || d.opts.length < 2) continue;
          const m = mk({ k, q: d.q, opts: d.opts, s: d.s || null }); m.close = now + Math.round(h * .75 * HOUR); m.end = now + h * HOUR; } }
      const wars = []; for (const a of Object.keys(W.A)) if (live(a)) for (const b of core.wars(W, a)) if (a < b && live(b)) wars.push([a, b]);
      wars.sort((x, y) => (core.score(W, y[0]) + core.score(W, y[1])) - (core.score(W, x[0]) + core.score(W, x[1])));
      for (const [a, b] of wars) { if (!roomDay) break; if (S.pm.m.filter(m => m.k === 'war').length >= PM.maxWar) break; if (S.pm.m.some(m => m.k === 'war' && ((m.a === a && m.b === b) || (m.a === b && m.b === a)))) continue; if (S.pm.hist.some(h => h.k === 'war' && h.ab === a + '|' + b && now - h.t < 2 * HOUR)) continue;
        mk({ k: 'war', a, b, q: `${W.A[a].name} against ${W.A[b].name}: who takes more of the other's land in 24 hours?`, opts: [{ id: a, n: W.A[a].name }, { id: b, n: W.A[b].name }], ha: core.hexesOf(W, a).map(Number), hb: core.hexesOf(W, b).map(Number), capOn: 1, cap: {}, mv: pmMapKey() }); } }
    if (ch) { commit(W); persist(); } } catch (e) { logErr('prediction market: ' + (e.stack || e)); } }
// Dec 6: one-time repair for the score-leader market settled on Dec 6 with nobody paid (the bug above). Land of Striphe (860M) and New America (100M) had called County of Sin;
// the 6.5M staked on other answers is shared between them after the 5% cut, on top of their own stakes.
function pmFixV1() { try { if (S.pmFixV1 || !S.pm || !S.pm.hist) return; S.pmFixV1 = Date.now(); const h = S.pm.hist.find(x => x.id === 'pm1' && x.k === 'lead' && x.win === 'County of Sin'); if (!h || !h.paid) return;
  const on = { 'SjBZTZ-gLzcR': 860e6, 'Od3ZQoK52jZ4': 100e6 }, onWin = 960e6, lose = Math.max(0, (h.total || 0) - onWin), out = [];
  for (const [u, st] of Object.entries(on)) { const d = S.docs['nations/' + u], p = h.paid[u]; if (!d || !p || p.pay > 0) continue; const pay = Math.floor(st + lose * (1 - PM.cut) * st / onWin);
    applyGrant(d, { cash: pay, log: `🔮 Prediction market fix: you called "${h.q}" right (County of Sin), but a bug paid nothing. You have now been paid ${WP.moneyS(pay)} for your ${WP.moneyS(st)} stake.` });
    addNote(u, 'economy', `🔮 Sorry: you called "${h.q}" right, but a bug paid nothing. You have now been paid ${WP.moneyS(pay)} for your ${WP.moneyS(st)} stake.`); p.pay = pay; p.fixed = true; try { sendNation(u); } catch (e) {} out.push(`${d.name} ${WP.moneyS(pay)}`); }
  if (out.length) { SW = null; publicCache = null; persist(true); try { audit('System', 'Prediction market winners paid after a bug', out.join(', ')); } catch (e) {} } } catch (e) { logErr('pmFixV1: ' + (e.stack || e)); } }
setInterval(pmLoop, 60e3); setTimeout(pmLoop, 20e3); setTimeout(pmFixV1, 25e3);
function pmView(uid) { const n = S.docs['nations/' + uid], now = Date.now(), W0 = mkWorld();
  return { on: pmOn(), cut: PM.cut, cap: n ? pmCap(n) : 0, min: PM.minBet, cash: n ? Math.floor(n.cash || 0) : 0,
    markets: S.pm.m.map(m => { const tot = pmTotal(m), mine = (m.bets || {})[uid] || {}; return { id: m.id, k: m.k, q: m.q, close: m.close, end: m.end, total: tot, party: m.k === 'war' && (m.a === uid || m.b === uid || [m.a, m.b].some(x => W0.A[x] && W0.A[uid] && (core.pact(W0, uid, x, 'ally') || core.sameBloc(W0, uid, x)))), bar: pmBar(W0, uid, m), staked: Object.values(mine).reduce((a, b) => a + b, 0),
      opts: m.opts.map(o => { const p = m.pool[o.id] || 0; return { id: o.id, n: o.n, pool: p, pct: tot ? Math.round(p / tot * 100) : 0, x: p > 0 ? (p >= tot ? 1 : Math.round(tot * (1 - PM.cut) / p * 100) / 100) : null, alone: p > 0 && p >= tot, mine: mine[o.id] || 0 }; }) }; }),
    hist: S.pm.hist.slice(0, 8).map(h => ({ q: h.q, win: h.win, why: h.why, total: h.total, t: h.t, mine: (h.paid || {})[uid] || null })) }; }
function pmBet(uid, b) { if (!pmOn()) return { error: 'The prediction market is closed right now.' }; const now = Date.now(), m = S.pm.m.find(x => x.id === String(b.id || '')); if (!m) return { error: 'That question has already been settled.' };
  if (now >= m.close) return { error: 'Betting on this question has closed. It settles soon.' }; const o = m.opts.find(x => x.id === String(b.opt || '')); if (!o) return { error: 'Pick one of the answers.' };
  if (m.k === 'war' && (m.a === uid || m.b === uid)) return { error: 'You cannot bet on your own war.' };
  { const why = pmBar(mkWorld(), uid, m); if (why) return { error: why.charAt(0).toUpperCase() + why.slice(1) + '.' }; }
  // Dec 5 audit: allies and alliance members of either side are also shut out, so nobody can profit from a result their own side can arrange
  if (m.k === 'war') { const Wc = mkWorld(); for (const side of [m.a, m.b]) if (Wc.A[side] && Wc.A[uid] && (core.pact(Wc, uid, side, 'ally') || core.sameBloc(Wc, uid, side))) return { error: `You are allied with ${Wc.A[side].name}, so you cannot bet on this war.` }; }
  const W = mkWorld(), n = W.A[uid]; if (!n) return { error: 'Found a nation first.' }; const amt = Math.floor(+b.amt || 0), M = WP.moneyS; if (!(amt >= PM.minBet)) return { error: `The smallest stake is ${M(PM.minBet)}.` };
  const mine = m.bets[uid] || {}, had = Object.values(mine).reduce((a, x) => a + x, 0), cap = pmCap(n); if (had + amt > cap) return { error: had >= cap ? `You have reached your limit of ${M(cap)} on this question.` : `You can stake ${M(cap - had)} more on this question (the limit is ${M(cap)}, 2% of your GDP).` };
  if ((n.cash || 0) < amt) return { error: `You only have ${M(n.cash || 0)} in your treasury.` };
  latePay(W, n, amt, 'ops'); m.bets[uid] = { ...mine, [o.id]: (mine[o.id] || 0) + amt }; m.pool[o.id] = (m.pool[o.id] || 0) + amt; core.touch(W, uid); commit(W); persist();
  return { ok: true, msg: `🔮 ${M(amt)} staked on ${o.n}.`, view: pmView(uid) }; }
// peace-treaty payments: a nation that agreed to pay money over several days pays one instalment a day (whatever it has, if it is short)
function reparRun() { try { if (!Object.values(S.docs).some(d => d && Array.isArray(d.repar) && d.repar.length)) return; const now = Date.now(); let ch = false; const W = mkWorld(); for (const [u, n] of Object.entries(W.A)) { if (!n || !Array.isArray(n.repar) || !n.repar.length) continue; const keep = [];
      for (const r of n.repar) { const to = W.A[r.to]; if (!to || !(r.left > 0)) continue; if (now < r.next) { keep.push(r); continue; } const pay = Math.min(r.amt, Math.max(0, Math.floor(n.cash || 0))); if (pay > 0) { latePay(W, n, pay, 'ops'); lateGive(W, to, pay, 'other'); }
        const left = r.left - 1; n.log = [{ t: now, x: `🕊 Peace treaty payment to ${to.name}: ${WP.moneyS(pay)}${pay < r.amt ? ` (short of the ${WP.moneyS(r.amt)} agreed)` : ''}${left ? `, ${left} more to go` : ', the last one'}.` }, ...(n.log || [])].slice(0, 120); to.log = [{ t: now, x: `🕊 Peace treaty payment from ${n.name}: ${WP.moneyS(pay)}${left ? ` (${left} more to come)` : ' (the last one)'}.` }, ...(to.log || [])].slice(0, 120);
        if (S.users[r.to]) addNote(r.to, 'economy', `🕊 ${n.name} paid ${WP.moneyS(pay)} under your peace treaty${left ? ` (${left} more payment${left > 1 ? 's' : ''} to come)` : ' (the last payment)'}.`); if (left > 0) keep.push({ ...r, left, next: r.next + 864e5 }); core.touch(W, r.to); ch = true; }
      if (keep.length) n.repar = keep; else delete n.repar; core.touch(W, u); } if (ch) { commit(W); persist(); } } catch (e) { logErr('reparations: ' + (e.stack || e)); } }
setInterval(reparRun, 60e3);
// population by territory: when the switch is on, any nation not yet split across its territories is set up straight away instead of waiting for its next game tick
function tpInitAll() { try { if (!(S.config && S.config.popTerr === true)) return 0; const W = mkWorld(); let k = 0; for (const [u, n] of Object.entries(W.A)) { if (!n || n.cap == null || (n.tp && Object.keys(n.tp).length)) continue; core.tpSync(W, u); k++; } if (k) { commit(W); persist(); } return k; } catch (e) { logErr('population by territory: ' + (e.stack || e)); return 0; } }
setInterval(tpInitAll, 60e3); setTimeout(tpInitAll, 5000);
function boxLoop() { try { const now = Date.now(); if (lateOff()) return; try { bondRun(now); } catch (e) { logErr('bond: ' + (e.stack || e)); } try { pktLoop(now); } catch (e) { logErr('pocket: ' + (e.stack || e)); } const a = S.late.box;
    if (a) { if (now >= a.end) boxSettle(); else if (!a.warned && a.end - now < HOUR) { a.warned = 1; const it = boxItem(a.k); systemMessage(`🎁 One hour left in the Mystery Box auction for the ${it.ic} ${it.n}. ${a.top ? `Top bid: ${WP.moneyS(a.top.amt)} by ${pubName(a.top.u)}.` : 'No bids yet.'}`); persist(); } return; }
    if (S.config.boxOn === false) return; if (!S.late.boxNext) { S.late.boxNext = now + 2 * HOUR; persist(); return; } if (now >= S.late.boxNext && Object.keys(S.users).length >= 3) boxStart(null); } catch (e) { logErr('box: ' + (e.stack || e)); } }
setInterval(boxLoop, 30e3).unref();

// ---------- WORLD RECORDS: achievements only one nation holds at a time. Whoever does better (or worse) takes the record, the badge and the bragging rights ----------
const RECS = [
  { k: 'highroller', ic: '🎰', n: 'High Roller', d: 'Most money wagered at the World Casino', min: 1e9, $: 1, v: n => (n.casino || {}).wagered || 0 },
  { k: 'casinoking', ic: '🤑', n: 'Casino King', d: 'Biggest total winnings at the World Casino', min: 1e8, $: 1, v: n => (n.casino || {}).net || 0 },
  { k: 'housefav', ic: '💸', n: "The House's Favorite", d: 'Biggest total losses at the World Casino', min: 1e8, $: 1, v: n => -((n.casino || {}).net || 0) },
  { k: 'luckystrike', ic: '🍀', n: 'Lucky Strike', d: 'Biggest single win at the World Casino', min: 1e8, $: 1, v: n => (n.casino || {}).best || 0 },
  { k: 'cardshark', ic: '🃏', n: 'Card Shark', d: 'Most money won at the poker tables', min: 1e7, $: 1, v: (n, u) => (S.poker.stats[u] || {}).net || 0 },
  { k: 'fish', ic: '🐟', n: 'The Fish', d: 'Most money lost at the poker tables', min: 1e7, $: 1, v: (n, u) => -((S.poker.stats[u] || {}).net || 0) },
  { k: 'warlord', ic: '⚔', n: 'Warlord', d: 'Most battles won', min: 5, v: n => (n.tally || {}).wins || 0 },
  { k: 'kingslayer', ic: '🏴', n: 'Kingslayer', d: 'Most capitals captured', min: 1, v: n => (n.tally || {}).caps || 0 },
  { k: 'explorer', ic: '🧭', n: 'Great Explorer', d: 'Most expeditions sent', min: 5, v: n => (n.tally || {}).exped || 0 },
  { k: 'merchant', ic: '🚢', n: 'Merchant Prince', d: 'Most trades on the world market', min: 50, v: n => (n.cnt || {}).trades || 0 },
  { k: 'saint', ic: '🕊', n: 'The Generous', d: 'Most aid given to other nations', min: 1e8, $: 1, v: n => (n.tally || {}).aidV || 0 },
  { k: 'taxman', ic: '🧾', n: 'The Taxman', d: 'Most tax collections', min: 100, v: n => (n.cnt || {}).tax || 0 },
  { k: 'dutiful', ic: '✅', n: 'Mission Master', d: 'Most daily missions completed', min: 10, v: n => (n.tally || {}).missions || 0 },
  { k: 'titan', ic: '🏛', n: 'Titan of Prestige', d: 'Most prestige', min: 20, v: n => n.prestige || 0 },
  { k: 'rebelhunter', ic: '🎯', n: 'Rebel Hunter', d: 'Most rebel camps raided (all kinds)', min: 5, v: n => (n.tally || {}).camps || 0 },
  { k: 'outpostraider', ic: '⛺', n: 'Outpost Raider', d: 'Most rebel outposts raided', min: 3, v: n => ((n.tally || {}).cl || {})[0] || 0 },
  { k: 'campbreaker', ic: '🏕', n: 'Camp Breaker', d: 'Most rebel camps raided', min: 3, v: n => ((n.tally || {}).cl || {})[1] || 0 },
  { k: 'stormer', ic: '🏰', n: 'Stronghold Stormer', d: 'Most rebel strongholds stormed', min: 1, v: n => ((n.tally || {}).cl || {})[2] || 0 },
  { k: 'bondbaron', ic: '📜', n: 'Bond Baron', d: 'Most money held in war bonds', min: 1e8, $: 1, v: (n, u) => { try { return tbHeld(u, tbMode()) || 0; } catch (e) { return 0; } } },
  { k: 'wallstreet', ic: '📈', n: 'Wall Street Wolf', d: 'Biggest share portfolio on the stock exchange', min: 1e8, $: 1, v: n => { try { return sxVal(n) || 0; } catch (e) { return 0; } } },
  { k: 'treasure', ic: '💎', n: 'Treasure Hunter', d: 'Most treasure brought back from expeditions', min: 1e8, $: 1, v: n => (n.tally || {}).exV || 0 },
  { k: 'legend', ic: '🌟', n: 'Legend Seeker', d: 'Most legendary finds on expeditions', min: 1, v: n => (n.tally || {}).exLeg || 0 }];
S.records = S.records && typeof S.records === 'object' ? S.records : {};
const recFmt = (R, v) => R.$ ? WP.moneyS(v) : Math.round(v).toLocaleString('en-US');
function recLoop() { try { if (lateOff()) return; const now = Date.now(), first = !S.recInit, cand = Object.entries(S.docs).filter(([k, d]) => k.startsWith('nations/') && d && !d.ai && S.users[k.slice(8)] && !S.users[k.slice(8)].banned).map(([k, d]) => [k.slice(8), d]); const moves = [];
    for (const R of RECS) { const cur = S.records[R.k], curDoc = cur && S.docs['nations/' + cur.u], curOk = curDoc && !curDoc.ai && S.users[cur.u] && !S.users[cur.u].banned, curV = curOk ? R.v(curDoc, cur.u) : -Infinity;
      let best = null, bv = Math.max(R.min, curOk && curV >= R.min ? curV : 0); for (const [u, d] of cand) { if (cur && u === cur.u) continue; const v = R.v(d, u); if (v > bv || (v >= R.min && v === bv && !(curOk && curV >= R.min) && !best)) { best = u; bv = v; } }
      if (best) moves.push([R, cur && curOk ? cur.u : null, best, bv]); else if (cur && !(curOk && curV >= R.min)) moves.push([R, cur.u, null, 0]); else if (cur) cur.v = curV; }
    if (!moves.length) { if (first) { S.recInit = 1; persist(); } return; }
    const W = mkWorld();
    for (const [R, from, to, v] of moves) { const bk = 'rec_' + R.k;
      for (const [u, n] of Object.entries(W.A)) if (n && (n.badges || []).some(b => b.k === bk) && u !== to) { n.badges = n.badges.filter(b => b.k !== bk); core.touch(W, u); }
      if (!to) { delete S.records[R.k]; continue; }
      const n = W.A[to]; if (!n) continue; n.badges = [...(n.badges || []).filter(b => b.k !== bk), { s: 'rec', k: bk, ic: R.ic, t: `World record · ${R.n}: ${R.d.toLowerCase()}` }]; core.touch(W, to);
      const prev = S.records[R.k]; S.records[R.k] = { u: to, v, t: now, said: prev ? prev.said || 0 : 0 };
      if (!first) { addNote(to, 'rank', `${R.ic} World record! You now hold "${R.n}" (${R.d.toLowerCase()}: ${recFmt(R, v)}). The badge is on your nation until someone beats you.`);
        if (from && from !== to && S.users[from]) addNote(from, 'rank', `${R.ic} ${n.name} took your world record "${R.n}" with ${recFmt(R, v)}. Beat that to win it back.`);
        if (false && now - (S.records[R.k].said || 0) > 6 * HOUR) { /* Dec 7: no longer announced in World Chat (the holders still get a note and the badge) */ S.records[R.k].said = now; systemMessage(`${R.ic} WORLD RECORD: ${n.name} ${from && from !== to && W.A[from] ? `took "${R.n}" from ${W.A[from].name}` : `now holds "${R.n}"`} (${R.d.toLowerCase()}: ${recFmt(R, v)}).`); } } }
    S.recInit = 1; commit(W); persist(); } catch (e) { logErr('records: ' + (e.stack || e)); } }
// low-oil warning: a nation whose oil will run out within 12 hours is told once (at most every 12 hours), with the quickest fixes
function oilWarn() { try { if (lateOff()) return; const W = mkWorld(), now = Date.now(); let ch = false;
    for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai || n.cap == null || !S.users[u]) continue; const m = meta(u); if (now - (m.oilWarn || 0) < 12 * HOUR) continue;
      const c = core.consumption(n).oil || 0, p = core.production(W, u).oil || 0, net = (p - c) * 6; if (net >= 0 || c * 144 < 2000) continue; const hrs = (n.res.oil || 0) / -net; if (hrs > 12) continue;
      m.oilWarn = now; ch = true; addNote(u, 'economy', `⛽ Oil warning: ${hrs < 1 ? 'your oil is running out now' : `you have about ${Math.round(hrs)} hours of oil left`}. You burn ${Math.round(c * 144).toLocaleString('en-US')} a day and make ${Math.round(p * 144).toLocaleString('en-US')}. Quickest fix: Military → Stand down, and put aircraft and warships in reserve (they burn no oil there). You can also buy oil on the market or build oil wells.`); }
    if (ch) persist(); } catch (e) { logErr('oil warning: ' + (e.stack || e)); } }
setInterval(oilWarn, 10 * 60e3).unref(); setTimeout(oilWarn, 90e3).unref();
setInterval(recLoop, 60e3).unref(); setTimeout(recLoop, 8e3).unref();
const recView = uid => RECS.map(R => { const c = S.records[R.k], d = c && S.docs['nations/' + c.u], me = S.docs['nations/' + uid], mine = me ? R.v(me, uid) : 0; return { k: R.k, ic: R.ic, n: R.n, d: R.d, holder: d ? { name: d.name, v: recFmt(R, c.v), me: c.u === uid, t: c.t } : null, mine: mine >= R.min || (mine > 0 && !R.$) ? recFmt(R, Math.max(0, mine)) : null, need: recFmt(R, R.min) }; });
function lateView(uid) { const W = mkWorld(), n = W.A[uid], now = Date.now(), SP = core.SPACE, a = S.late.auc, it = a && (AUC.items.find(x => x.k === a.k) || AUC.items[0]), b = n && n.bloc && S.blocs[n.bloc] && (S.blocs[n.bloc].members || []).includes(uid) ? S.blocs[n.bloc] : null;
  const nm = u => (S.docs['nations/' + u] || {}).name || '?', stage = n ? (n.space || 0) : 0;
  return { off: lateOff(), t: now,
    space: { stage, cd: n && n.spaceT ? Math.max(0, n.spaceT + SP.cdH * HOUR - now) : 0, cost: n && stage < SP.stages.length ? spaceCost(W, uid, stage) : 0, firsts: SP.stages.map((x, i) => { const f = S.late.space.firsts[i]; return f ? { name: f.name, t: f.t, me: f.u === uid } : null; }),
      racers: Object.entries(S.docs).filter(([k, d]) => k.startsWith('nations/') && d && d.space > 0).map(([k, d]) => ({ name: d.name, stage: d.space, me: k.slice(8) === uid })).sort((x, y) => y.stage - x.stage).slice(0, 12) },
    merc: { cost: n ? mercCost(W, uid) : 0, on: n && n.merc && n.merc.until > now ? { k: n.merc.k, until: n.merc.until } : null },
    hq: b ? { name: b.name, need: hqNeed(W, b), lv: (b.hq || {}).lv || 0, pool: Math.round((b.hq || {}).pool || 0), mine: Math.round(((b.hq || {}).by || {})[uid] || 0), by: Object.entries((b.hq || {}).by || {}).map(([u, v]) => ({ name: nm(u), amt: Math.round(v), me: u === uid })).sort((x, y) => y.amt - x.amt).slice(0, 12) } : null,
    auc: a ? { id: a.id, ic: it.ic, n: it.n, title: it.title, end: a.end, bids: a.bids, top: a.top ? { name: nm(a.top.u), amt: a.top.amt, me: a.top.u === uid } : null, min: a.top ? Math.ceil(a.top.amt * AUC.step / (S.fresh ? 1e6 : 1e8)) * (S.fresh ? 1e6 : 1e8) : aucMin(), pr: AUC.pr } : null, aucNext: a ? 0 : (S.config.auctionOn === false ? -1 : S.late.aucNext || 0), aucHist: S.late.hist.slice(0, 6).map(h => ({ ic: h.ic, n: h.n, name: h.name, amt: h.amt, t: h.t })),
    box: (() => { const x = S.late.box; if (!x) return null; const bi = boxItem(x.k); return { id: x.id, ic: bi.ic, n: bi.n, d: bi.d, end: x.end, bids: x.bids, top: x.top ? { name: nm(x.top.u), amt: x.top.amt, me: x.top.u === uid } : null, min: x.top ? Math.ceil(x.top.amt * BOX.step / (S.fresh ? 1e5 : 1e7)) * (S.fresh ? 1e5 : 1e7) : boxMin() }; })(),
    boxNext: S.late.box ? 0 : (S.config.boxOn === false ? -1 : S.late.boxNext || 0), boxUp: (() => { const k = BOX.items[(S.late.boxN || 0) % BOX.items.length]; return { ic: k.ic, n: k.n, d: k.d }; })(), boxList: BOX.items.map(i => ({ ic: i.ic, n: i.n, d: i.d })),
    pkt: (() => { const x = S.late.pkt; if (!x) return null; const bi = boxItem(x.k), minPct = x.top ? x.top.pct + PKT.step : PKT.minPct; return { id: x.id, ic: bi.ic, n: bi.n, d: bi.d, end: x.end, bids: x.bids, top: x.top ? { name: nm(x.top.u), pct: x.top.pct, me: x.top.u === uid } : null, minPct, maxPct: PKT.maxPct, day: n ? Math.round(pktDay(W, uid)) : 0, cool: pktCool(uid, x.id) ? true : false, held: x.top && x.top.u === uid ? x.top.amt : 0 }; })(),
    pktNext: S.late.pkt ? 0 : (S.config.pktOn === false ? -1 : S.late.pktNext || 0), pktUp: (() => { const k = BOX.items[(((S.late.pktN || 0) + 1) * 3) % BOX.items.length]; return { ic: k.ic, n: k.n }; })(), pktHist: S.late.pktHist.slice(0, 6).map(h => ({ ic: h.ic, n: h.n, name: h.name, pct: h.pct, t: h.t, lucky: !!h.lucky })), pktSc: PKT.sc,
    boxHist: S.late.boxHist.slice(0, 6).map(h => ({ ic: h.ic, n: h.n, name: h.name, amt: h.amt, t: h.t, lucky: !!h.lucky })), records: recView(uid), fsp: n && n.fsp && n.fsp.n > 0 ? n.fsp : null, bond: n && n.bond && n.bond.left > 0 ? { left: n.bond.left, amt: n.bond.amt, next: n.bond.next } : null }; }
// one-time (Dec 1): mystery prizes for Space Race stages that were won first before mystery prizes existed (County of Sin won the first three)
setTimeout(() => { if (S.migSpaceMyst1) return; S.migSpaceMyst1 = 1; try { const cut = Date.parse('2026-12-02T02:30:00Z'), F = (S.late && S.late.space && S.late.space.firsts) || {}, out = []; const W = mkWorld();
  for (const [i, f] of Object.entries(F)) { const St = core.SPACE.stages[+i]; if (!f || !St || !(f.t < cut) || !W.A[f.u]) continue; const t = core.mysteryPrize(W, f.u, `being first to build the ${St.n} (awarded now: mystery prizes are new)`); if (t) out.push(`${W.A[f.u].name}: ${St.n}: ${t}`); }
  if (out.length) { commit(W); audit('System', 'Mystery prizes', 'Space Race firsts before Dec 1', out.join(' | ')); } persist(); } catch (e) { logErr('Space mystery prizes: ' + (e.stack || e)); } }, 20e3).unref();
function lateAct(uid, b) { const off = lateOff(); if (off) return { error: off }; const W = mkWorld(), n = W.A[uid]; if (!n) return { error: 'Found a nation first.' }; const op = String(b.op || ''), now = Date.now(), M = WP.moneyS; let msg = '';
  if (op === 'space') { const SP = core.SPACE, i = n.space || 0; if (i >= SP.stages.length) return { error: 'You have finished the Space Race.' }; if (n.spaceT && now - n.spaceT < SP.cdH * HOUR) { const tm = Math.ceil((n.spaceT + SP.cdH * HOUR - now) / 60e3), hh = Math.floor(tm / 60), mm = tm % 60; return { error: `Your space agency needs ${hh ? hh + ' h ' : ''}${mm} min before the next stage.` }; }
    const St = SP.stages[i], c = spaceCost(W, uid, i); if ((n.cash || 0) < c) return { error: `${St.n} costs ${M(c)}.` }; latePay(W, n, c, 'projects'); n.space = i + 1; n.spaceT = now; const first = !S.late.space.firsts[i]; n.prestige = (n.prestige || 0) + St.pr * (first ? SP.firstX : 1);
    if (first) { S.late.space.firsts[i] = { u: uid, name: n.name, t: now }; n.spaceFirst = (n.spaceFirst || 0) + 1; n.titles = [...(n.titles || []), { s: 'space', t: `First to build the ${St.n}` }].slice(-30); n.badges = [...(n.badges || []), { s: 'space', k: 'space' + i, ic: St.ic, t: `First nation to complete: ${St.n}` }];
      S.late.hof.unshift({ t: now, kind: 'space', ic: St.ic, name: n.name, what: `was the first nation to complete the ${St.n}` }); S.late.hof = S.late.hof.slice(0, 100); systemMessage(`${St.ic} SPACE RACE: ${n.name} is the FIRST nation to complete the ${St.n}! Their name goes in the Hall of Fame.`); broadcast('announce', { text: `${St.ic} ${n.name} wins the race to the ${St.n}!` }); try { core.mysteryPrize(W, uid, `being first to build the ${St.n}`); } catch (e) { logErr('Mystery prize failed: ' + (e.stack || e)); } }
    else systemMessage(`${St.ic} Space Race: ${n.name} completed the ${St.n}.`);
    msg = `${St.ic} ${St.n} complete: +${St.pr * (first ? SP.firstX : 1)} prestige and +${Math.round(SP.tax * 1000) / 10}% tax revenue until the Space Race restarts next season (${Math.round(SP.tax * (i + 1) * 1000) / 10}% in all)${first ? '. You were FIRST: a title, a badge, a place in the Hall of Fame and a mystery prize' : ''}.`; core.touch(W, uid); }
  else if (op === 'merc') { return { error: 'Mercenary contracts have been retired.' }; } // Dec 6: removed (almost nobody used them)
  else if (op === 'merc_old') { const k = b.k === 'def' ? 'def' : b.k === 'atk' ? 'atk' : ''; if (!k) return { error: 'Choose attack or defense.' }; if (n.merc && n.merc.until > now) return { error: 'You already have mercenaries under contract.' }; const c = mercCost(W, uid); if ((n.cash || 0) < c) return { error: `A mercenary contract costs ${M(c)}.` };
    latePay(W, n, c, 'military'); n.merc = { k, t: now, until: now + core.MERC.h * HOUR }; msg = `⚔ Mercenaries hired for ${core.MERC.h} hours: +${Math.round(core.MERC.f * 100)}% ${k === 'atk' ? 'attack strength' : 'defense in every province'}.`; core.touch(W, uid); }
  else if (op === 'hq') { const bl = n.bloc && S.blocs[n.bloc] && (S.blocs[n.bloc].members || []).includes(uid) ? S.blocs[n.bloc] : null; if (!bl) return { error: 'Join an alliance first.' }; const H = core.HQ, need = hqNeed(W, bl), amt = Math.floor(+b.amt || 0), hq = bl.hq = bl.hq || { pool: 0, lv: 0, by: {} }, cap = need[need.length - 1];
    { const was0 = hq.lv || 0, lv0 = Math.max(was0, need.filter(x => hq.pool >= x).length); if (lv0 > was0) { hq.lv = lv0; W.bch = true; core.touch(W, uid); if (hq.pool >= cap || lv0 >= H.levels) return { msg: `🏛 Your headquarters already had enough money paid in: it is now level ${lv0}.` }; } } // Dec 4: the price of each level follows the members' income, so a pool that was short can be enough later: catch up here
    if ((hq.lv || 0) >= H.levels) return { error: 'Your headquarters is at its top level.' };
    if (hq.pool >= cap) return { error: 'Your headquarters is at its top level.' }; if (!(amt >= H.min)) return { error: `The smallest contribution is ${M(H.min)}.` }; const pay = Math.min(amt, cap - hq.pool); if ((n.cash || 0) < pay) return { error: 'You do not have that much money.' };
    latePay(W, n, pay, 'projects'); hq.pool += pay; hq.by = hq.by || {}; hq.by[uid] = (hq.by[uid] || 0) + pay; const was = hq.lv || 0; hq.lv = Math.max(was, need.filter(x => hq.pool >= x).length); core.touch(W, uid); W.bch = true;
    if (hq.lv > was) { systemMessage(`🏛 The ${bl.name} alliance raised its headquarters to level ${hq.lv}: +${Math.round(H.joint * hq.lv * 100)}% joint-attack support and +${Math.round(H.def * hq.lv * 100)}% defense for every member.`); for (const m of bl.members || []) if (m !== uid && S.users[m]) addNote(m, 'diplo', `🏛 Your alliance headquarters reached level ${hq.lv} thanks to ${n.name}.`); }
    msg = `🏛 ${M(pay)} paid into the ${bl.name} headquarters${hq.lv > was ? `. It is now level ${hq.lv}!` : '.'}`; }
  else if (op === 'bid') { const a = S.late.auc; if (!a || now >= a.end) return { error: 'There is no auction running.' }; const amt = Math.floor(+b.amt || 0), min = a.top ? Math.ceil(a.top.amt * AUC.step / (S.fresh ? 1e6 : 1e8)) * (S.fresh ? 1e6 : 1e8) : aucMin(); if (!(amt >= min)) return { error: `The next bid must be at least ${M(min)}.` }; if (amt > 1e16) return { error: 'That is too much.' };
    const mine = a.top && a.top.u === uid ? a.top.amt : 0, need = amt - mine; if ((n.cash || 0) < need) return { error: `You need ${M(need)} in your treasury for that bid.` };
    if (a.top && a.top.u !== uid) { const o = W.A[a.top.u]; if (o) { lateGive(W, o, a.top.amt, 'other'); core.touch(W, a.top.u); if (S.users[a.top.u]) addNote(a.top.u, 'economy', `🔨 You were outbid at the World Auction by ${n.name} (${M(amt)}). Your ${M(a.top.amt)} is back in your treasury.`); } }
    latePay(W, n, need, 'ops'); a.top = { u: uid, amt, t: now }; a.bids = (a.bids || 0) + 1; if (a.end - now < AUC.snipeMin * 60e3) a.end = now + AUC.snipeMin * 60e3; core.touch(W, uid); const it = AUC.items.find(x => x.k === a.k) || AUC.items[0];
    // no chat message per bid: World Chat only hears when an auction opens, when an hour is left, and who won
    msg = `🔨 You are the top bidder with ${M(amt)}. The money is held until the auction ends; if someone outbids you, you get it back at once.`; }
  else if (op === 'pktbid') { const a = S.late.pkt; if (!a || now >= a.end) return { error: 'There is no Pocket Auction running.' }; if (pktCool(uid, a.id)) return { error: 'You won a Pocket Auction recently. You can bid again from the auction after next.' };
    const pct = Math.round(+b.pct || 0), minPct = a.top ? a.top.pct + PKT.step : PKT.minPct; if (!(pct >= minPct)) return { error: `The next bid must be at least ${minPct}% of your daily income.` }; if (pct > PKT.maxPct) return { error: `Bids go up to ${PKT.maxPct}% of a day's income.` };
    const amt = pktAmt(W, uid, pct), mine = a.top && a.top.u === uid ? a.top.amt : 0, need = Math.max(0, amt - mine); if ((n.cash || 0) < need) return { error: `${pct}% of your daily income is ${M(amt)}. You need ${M(need)} in your treasury for that bid.` };
    if (a.top && a.top.u !== uid) { const o = W.A[a.top.u]; if (o) { lateGive(W, o, a.top.amt, 'other'); core.touch(W, a.top.u); if (S.users[a.top.u]) addNote(a.top.u, 'economy', `🪙 You were outbid in the Pocket Auction by ${n.name} (${pct}% of their daily income). Your ${M(a.top.amt)} is back in your treasury.`); } }
    else if (mine > amt) lateGive(W, n, mine - amt, 'other');
    if (need > 0) latePay(W, n, need, 'ops'); a.top = { u: uid, pct, amt, t: now }; a.bids = (a.bids || 0) + 1; if (a.end - now < PKT.snipeMin * 60e3) a.end = now + PKT.snipeMin * 60e3; core.touch(W, uid);
    msg = `🪙 You lead the Pocket Auction with ${pct}% of your daily income (${M(amt)}). If someone outbids you, it comes straight back.`; }
  else if (op === 'boxbid') { const a = S.late.box; if (!a || now >= a.end) return { error: 'There is no Mystery Box auction running.' }; const amt = Math.floor(+b.amt || 0), min = a.top ? Math.ceil(a.top.amt * BOX.step / (S.fresh ? 1e5 : 1e7)) * (S.fresh ? 1e5 : 1e7) : boxMin(); if (!(amt >= min)) return { error: `The next bid must be at least ${M(min)}.` }; if (amt > 1e16) return { error: 'That is too much.' };
    const mine = a.top && a.top.u === uid ? a.top.amt : 0, need = amt - mine; if ((n.cash || 0) < need) return { error: `You need ${M(need)} in your treasury for that bid.` };
    if (a.top && a.top.u !== uid) { const o = W.A[a.top.u]; if (o) { lateGive(W, o, a.top.amt, 'other'); core.touch(W, a.top.u); if (S.users[a.top.u]) addNote(a.top.u, 'economy', `🎁 You were outbid on the Mystery Box by ${n.name} (${M(amt)}). Your ${M(a.top.amt)} is back in your treasury.`); } }
    latePay(W, n, need, 'ops'); a.top = { u: uid, amt, t: now }; a.bids = (a.bids || 0) + 1; if (a.end - now < BOX.snipeMin * 60e3) a.end = now + BOX.snipeMin * 60e3; core.touch(W, uid);
    msg = `🎁 You are the top bidder with ${M(amt)}. If someone outbids you, your money comes straight back.`; }
  else return { error: 'Unknown action.' };
  commit(W); persist(); return { ok: true, msg, late: lateView(uid) }; }
// ---------- WORLD ECONOMY (admin): how much money exists, where it comes from, where it goes, who holds it, and the brakes against inflation ----------
// Brakes: the income multiplier (config.income), the trade route multiplier (config.routePay), a holding tax on idle treasuries (config.idleOver / idlePct, charged every hour),
// and a one-time removal of a share of every large treasury.
S.econ = S.econ && typeof S.econ === 'object' ? S.econ : { idleT: 0, idleTaken: 0, burns: [] };
function idleTaxRun(W) { const over = +S.config.idleOver || 0, pct = +S.config.idlePct || 0, now = Date.now(); if (!(over > 0 && pct > 0)) return 0; if (S.chaos && S.chaos.on) return 0; if (now - (S.econ.idleT || 0) < 59 * 60e3) return 0;
  const hrs = Math.min(6, S.econ.idleT ? Math.max(1, Math.floor((now - S.econ.idleT) / HOUR)) : 1); S.econ.idleT = now; let took = 0;
  for (const [u, n] of Object.entries(W.A)) { const ex = (n.cash || 0) + sxVal(n) - over; if (!(ex > 0)) continue; const t = Math.floor(ex * (1 - Math.pow(1 - Math.min(50, pct) / 100, hrs))); if (t < 1) continue; try { core.finSync(W, n); } catch (e) {} { const c_ = Math.min(t, Math.max(0, n.cash || 0)); n.cash -= c_; if (t > c_) sxSeize(n, t - c_); } try { core.finAdd(W, n, 'tax', -t); } catch (e) {} took += t; core.touch(W, u);
    if (!n.ai && S.users[u]) { const m = meta(u), day = Math.floor(now / 864e5); if (m.idleDay !== day) { m.idleDay = day; addNote(u, 'economy', `🏦 World Bank holding tax: money in your treasury above ${WP.moneyS(over)} is taxed ${pct}% an hour. Spend or invest it to avoid the tax.`); } } }
  S.econ.idleTaken = (S.econ.idleTaken || 0) + took; S.econ.idleLast = { t: now, took }; return took; }
// IDLE RELEASE (Dec 5): a player nation with only 1–3 provinces whose leader has been away for more than 7 days is released, so its land opens up for new players.
// Nothing else is lost: the treasury, research, army and titles are kept on the account and come back when the player founds a nation again. Admin switch: config.idleRelease.
const IDLE_KEEP = ['cash', 'res', 'tech', 'xp', 'train', 'infra', 'fort', 'troops', 'spies', 'air', 'ships', 'titles', 'badges', 'ach', 'prestige'], IDLE_MAXP = 3, IDLE_DAYS = 7;
function releaseIdle() { try { if (S.fresh || S.config.idleRelease === false) return []; const now = Date.now(), D = 864e5, W = mkWorld(), out = [];
  for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai || BOTS.isBot(u) || !S.users[u]) continue; const pc = Object.keys(n.hexes || {}).length; if (n.vac > now) continue; /* Dec 12 (owner): every inactive nation is released on day 7, whatever its size (it used to be only nations of 3 provinces or fewer) */
    const seen = (S.meta[u] || {}).lastSeen || n.created || 0; if (now - seen < IDLE_DAYS * D || now - (n.created || 0) < IDLE_DAYS * D) continue; if ([...clients].some(c => c.uid === u)) continue;
    const d = { t: now, name: n.name }; for (const k of IDLE_KEEP) if (n[k] != null) d[k] = JSON.parse(JSON.stringify(n[k])); meta(u).dormant = d;
    delete W.A[u]; delete S.docs['nations/' + u]; for (const [v2, m] of Object.entries(W.A)) if (m.rel && m.rel[u]) { delete m.rel[u]; W.changed.add(v2); }
    for (const bl of Object.values(S.blocs || {})) if (bl && Array.isArray(bl.members) && bl.members.includes(u)) { bl.members = bl.members.filter(x => x !== u); if (Array.isArray(bl.co)) bl.co = bl.co.filter(x => x !== u); if (bl.leader === u) bl.leader = bl.co && bl.co[0] || bl.members[0] || null; W.bch = true; }
    { const days = Math.max(0, (now - (n.created || now)) / D), rec = { t: now, id: u, name: n.name, color: n.color, idle: 1, by: null, byName: null, days: Math.round(days * 10) / 10, rank: (WP.RANKS[core.rankOf(n.xp)] || [])[1] || null, leader: (S.users[u] || {}).name || null, ai: false, pc };
      meta(u).fallen = rec; sendTo(u, 'fallen', rec); /* the player sees the fallen screen when they come back, as after a conquest */ }
    addNote(u, 'event', `🌍 ${n.name} was released because you were away for more than ${IDLE_DAYS} days, so its ${pc} province${pc === 1 ? '' : 's'} could go to new players. Your treasury, research, army and titles are kept: found a nation again and they come back with you.`);
    out.push(n.name); sendNation(u); }
  if (!out.length) return out; for (const [id, bl] of Object.entries(S.blocs || {})) if (bl && Array.isArray(bl.members) && !bl.members.length) delete S.blocs[id];
  W.OWN = core.computeOwn(W.A); commit(W); SW = null; publicCache = null; persist(true); try { audit('System', 'Released idle nations', out.join(', ')); } catch (e) {} console.log('Released idle nations: ' + out.join(', ')); return out; } catch (e) { logErr('releaseIdle: ' + (e.stack || e)); return []; } }
setInterval(releaseIdle, 60 * 60e3).unref(); setTimeout(releaseIdle, 90e3).unref();
// Dec 7: INACTIVE LAND FADE. A leader away more than 7 days loses 15% of their provinces each day (at least one), least developed and farthest first.
// The land goes back to unclaimed. The capital is never lost and nothing else is touched. A warning goes out on day 5. It stops the moment they come back,
// and vacation mode pauses it. Admin switch: config.idleFade.
const FADE = { warnD: 5, startD: 7, pct: .35, everyH: 1 }; // Dec 12 (owner): fast. From day 7, 35% of the remaining provinces every hour (capital kept); the small-nation release then frees the capital
function fadeIdle() { try { if (S.fresh || S.config.idleFade === false) return; const now = Date.now(), D = 864e5, W = mkWorld(); let ch = false; const hit = [];
  for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai || BOTS.isBot(u) || !S.users[u] || !n.hexes) continue; if ([...clients].some(c => c.uid === u)) continue; if (n.vac > now) continue;
    const m = meta(u), seen = m.lastSeen || n.created || 0, away = now - seen; if (away < FADE.warnD * D) continue;
    if (m.fadeWarn !== seen) { m.fadeWarn = seen; addNote(u, 'attack', `⚠ You have been away ${Math.floor(away / D)} days. On day ${FADE.startD} your nation will be released and all its land goes back to the map. Log in before then to keep it, and turn on vacation mode (Account page) before your next long break.`); }
    continue; /* Dec 12 (owner): no hourly fade any more: the whole nation is released on day 7 (releaseIdle) */
    if (away < FADE.startD * D || now - (m.fadeAt || 0) < FADE.everyH * HOUR - 10 * 60e3) continue;
    const cap = n.cap, hs = Object.keys(n.hexes).map(Number).filter(h => h != cap); if (!hs.length) continue;
    const pct = FADE.pct, k = Math.max(1, Math.round(hs.length * pct)), /* Dec 8 (owner): the longer you're gone, the faster it goes: 15% a day from day 7, 30% from day 14, 50% from day 21 */ dist = h => { try { return cap != null ? core.kmBetween(cap, h) : 0; } catch (e) { return 0; } };
    const drop = hs.sort((a, b) => (core.devLvl(n, a) - core.devLvl(n, b)) || (dist(b) - dist(a))).slice(0, k); let lost = 0; for (const h of drop) if (core.idleDrop(W, u, h)) lost++;
    if (!lost) continue; m.fadeAt = now; m.fadeLost = (seen > (m.fadeSeen || 0) ? 0 : (m.fadeLost || 0)) + lost; m.fadeSeen = seen; ch = true; hit.push(`${n.name} −${lost}`);
    (n.log = n.log || []).unshift({ t: now, x: `While you were away (${Math.floor(away / D)} days), ${lost} province${lost > 1 ? 's' : ''} went back to unclaimed land.` }); n.log = n.log.slice(0, 60);
    addNote(u, 'attack', `🏚 You have been away ${Math.floor(away / D)} days: ${lost} province${lost > 1 ? 's' : ''} went back to unclaimed land (${m.fadeLost} so far). Log in to stop it.`); W.changed.add(u); }
  if (ch) { commit(W); persist(); try { audit('System', 'Inactive land faded', hit.join(', ')); } catch (e) {} } } catch (e) { logErr('fadeIdle: ' + (e.stack || e)); } }
setInterval(fadeIdle, 30 * 60e3).unref(); setTimeout(fadeIdle, 120e3).unref();
// Dec 8 (owner's decision): UNUSED LAND FADES for every nation over 30 provinces: land left at development level 0 for 5 days drifts back to unclaimed, oldest first,
// at most 10% of those provinces a day. Players get one warning a day the day before. Admin switch: config.bareFade (false = off). Rules live in core.bareFade.
function bareLoop() { try { if (S.fresh || S.config.bareFade === false || S.config.chaos) return; const now = Date.now(), W = mkWorld(), first = !S.bareStart; let ch = false; const hit = []; if (first) { S.bareStart = now; ch = true; }
  for (const [u, n] of Object.entries(W.A)) { if (!n || n.ai || BOTS.isBot(u) || !S.users[u] || !n.hexes) continue; const r = core.bareFade(W, u, now, first); if (W.changed.has(u)) ch = true;
    const m = meta(u), day = Math.floor(now / 864e5);
    if (r.warn && m.bareWarn !== day) { m.bareWarn = day; const pl = r.warn > 1, them = pl ? 'them' : 'it', they = pl ? 'they' : 'it';
      addNote(u, 'economy', first ? `🏚 New rule: in nations with more than ${core.BARE.minP} provinces, land with no development slowly goes back to unclaimed land. You have ${r.warn} undeveloped province${pl ? 's' : ''}. Develop ${them} to at least level 1 within a day, or ${they} will start going back, a few a day. The Territories page shows which ones.`
        : `🏚 ${r.warn} of your provinces ${pl ? 'have' : 'has'} had no development for ${core.BARE.warnD} days. Develop ${them} to at least level 1 within a day, or ${they} will start going back to unclaimed land, a few a day.`); ch = true; }
    if (r.gone.length) { hit.push(`${n.name} −${r.gone.length}`); (n.log = n.log || []).unshift({ t: now, x: `Undeveloped land went back to unclaimed: ${r.gone.join(', ')}.` }); n.log = n.log.slice(0, 60);
      if (m.bareNote !== day) { m.bareNote = day; addNote(u, 'economy', `🏚 Land with no development for ${core.BARE.days} days is going back to unclaimed: ${r.gone.join(', ')}. Develop a province to level 1 to keep it.`); } W.changed.add(u); ch = true; } }
  if (ch) { commit(W); persist(); if (hit.length) try { audit('System', 'Undeveloped land faded', hit.join(', ')); } catch (e) {} } } catch (e) { logErr('bareLoop: ' + (e.stack || e)); } }
setInterval(bareLoop, 30 * 60e3).unref(); setTimeout(bareLoop, 150e3).unref();
// Dec 8 (owner's decision): great-power upkeep now starts at 80 provinces instead of 100 (admin can still change it under World economy).
setTimeout(() => { try { if (S.migBig80) return; S.migBig80 = 1; if (S.config.bigFrom == null || +S.config.bigFrom === 100) { S.config.bigFrom = 80; try { audit('System', 'World economy · great powers start at', '100 → 80 provinces'); } catch (e) {} } persist(); } catch (e) { logErr('migBig80: ' + (e.stack || e)); } }, 6000);
// IDLE DRAIN: money above $1B in a nation whose leader has not been online for 7+ days slowly drains away (2% a day by default), so abandoned treasuries do not sit in the economy for good. Admin switch: config.idleDrain / idleDrainPct.
const DRAIN = { days: 7, floor: 1e9, pct: 2 };
// Dec 6: the great-power upkeep and tax start from now, phased in over 48 hours (core.bigRamp)
if (S.config.bigSince == null) S.config.bigSince = Date.now();
const drainOn = () => S.config.idleDrain !== false, drainPct = () => (S.config.idleDrainPct != null ? +S.config.idleDrainPct : DRAIN.pct);
function idleDrainRun(W) { const now = Date.now(), pct = drainPct(); if (!drainOn() || !(pct > 0)) return 0; if (S.chaos && S.chaos.on) return 0; if (now - (S.econ.drainT || 0) < 59 * 60e3) return 0;
  const hrs = Math.min(6, S.econ.drainT ? Math.max(1, Math.floor((now - S.econ.drainT) / HOUR)) : 1); S.econ.drainT = now; let took = 0, who = 0;
  for (const [u, n] of Object.entries(W.A)) { if (n.ai || !S.users[u]) continue; const seen = meta(u).lastSeen || 0; if (!seen || now - seen < DRAIN.days * 864e5) continue; const ex = (n.cash || 0) + sxVal(n) - DRAIN.floor; if (!(ex > 0)) continue;
    const t = Math.floor(ex * (1 - Math.pow(1 - Math.min(50, pct) / 100, hrs / 24))); if (t < 1) continue; try { core.finSync(W, n); } catch (e) {} { const c_ = Math.min(t, Math.max(0, n.cash || 0)); n.cash -= c_; if (t > c_) sxSeize(n, t - c_); } try { core.finAdd(W, n, 'other', -t); } catch (e) {} took += t; who++; core.touch(W, u);
    const m = meta(u); m.drained = (m.drained || 0) + t; if (!m.drainNote || now - m.drainNote > 7 * 864e5) { m.drainNote = now; addNote(u, 'economy', `🏦 Your nation has been without a leader for over ${DRAIN.days} days, so money above ${WP.moneyS(DRAIN.floor)} in its treasury drains away at ${pct}% a day. Log in to stop it.`); } }
  S.econ.drainTaken = (S.econ.drainTaken || 0) + took; S.econ.drainLast = { t: now, took, who }; return took; }
function econView() { const W = mkWorld(), now = Date.now(), ids = Object.keys(W.A), pl = ids.filter(u => !W.A[u].ai && S.users[u]), cash = worldCash(W), day = Math.floor(now / 864e5);
  const sorted = pl.map(u => ({ id: u, name: W.A[u].name, cash: Math.round(W.A[u].cash || 0), gdp: Math.round(W.A[u].gdp || 0), debt: Math.round(W.A[u].debt || 0), tax: (() => { try { return Math.round(core.taxIncome(W, u)); } catch (e) { return 0; } })(), seen: (S.meta[u] || {}).lastSeen || 0 })).sort((a, b) => b.cash - a.cash);
  const tot = sorted.reduce((t, x) => t + Math.max(0, x.cash), 0) || 1, med = sorted.length ? sorted[Math.floor(sorted.length / 2)].cash : 0;
  let routeH = 0; for (const u of pl) { try { for (const v of core.routeTop(W, u)) routeH += core.routePay(W, u, v); } catch (e) {} }
  const flows = []; for (let d = day - 7; d <= day; d++) { const I = {}, O = {}; for (const u of pl) { const f = ((W.A[u].fin || {}).d || {})[d]; if (!f) continue; for (const [k, v] of Object.entries(f.i || {})) I[k] = (I[k] || 0) + v; for (const [k, v] of Object.entries(f.o || {})) O[k] = (O[k] || 0) + v; } const si = Object.values(I).reduce((a, b) => a + b, 0), so = Object.values(O).reduce((a, b) => a + b, 0); if (si || so) flows.push({ d, i: I, o: O, si: Math.round(si), so: Math.round(so) }); }
  const past = S.moneyLog.find(x => now - x.t <= 26 * HOUR && now - x.t >= 22 * HOUR), first = S.moneyLog[0], ch24 = past && past.players > 0 ? (cash.players - past.players) / past.players * 100 : null;
  const hist = (S.mkt && S.mkt.hist) || [], pNow = hist.length ? hist[hist.length - 1].p : null, pDay = hist.find(x => now - x.t <= 25 * HOUR) || hist[0], p0 = hist[0];
  const idx = h => { if (!h || !p0) return null; let t = 0, n = 0; for (const k of Object.keys(p0.p)) if (p0.p[k] > 0 && h.p[k] > 0) { t += h.p[k] / p0.p[k]; n++; } return n ? t / n * 100 : null; };
  const J = S.casino || {};
  return { t: now, cash, log: S.moneyLog.slice(-240), ch24, since: first ? first.t : 0, players: pl.length, avg: Math.round(tot / Math.max(1, pl.length)), med, top: sorted.slice(0, 12).map(x => ({ ...x, share: x.cash / tot * 100 })), top1: sorted[0] ? sorted[0].cash / tot * 100 : 0, top5: sorted.slice(0, 5).reduce((t, x) => t + x.cash, 0) / tot * 100,
    gdp: sorted.reduce((t, x) => t + x.gdp, 0), debt: sorted.reduce((t, x) => t + x.debt, 0), taxH: sorted.reduce((t, x) => t + x.tax, 0), routeH: Math.round(routeH), flows, labels: { i: core.FIN.i, o: core.FIN.o },
    prices: pNow ? { now: pNow, day: pDay ? pDay.p : null, first: p0 ? p0.p : null, t0: p0 ? p0.t : 0, idx: idx(hist[hist.length - 1]), idxDay: idx(pDay), series: hist.slice(-200).map(h => ({ t: h.t, v: idx(h) })) } : null, mktOn: !!(S.mkt && S.mkt.on),
    drain: (() => { const idle = pl.filter(u => { const sn = meta(u).lastSeen || 0; return sn && now - sn >= DRAIN.days * 864e5; }); return { on: drainOn(), pct: drainPct(), days: DRAIN.days, floor: DRAIN.floor, taken: Math.round(S.econ.drainTaken || 0), last: S.econ.drainLast || null, idle: idle.length, held: Math.round(idle.reduce((t, u) => t + Math.max(0, (W.A[u].cash || 0) - DRAIN.floor), 0)) }; })(),
    jackpots: { slots: Math.round((J.jp || {}).pot || 0), tables: Math.round((J.jp2 || {}).pot || 0) }, late: { auc: S.late.auc ? { n: (AUC.items.find(x => x.k === S.late.auc.k) || {}).n, end: S.late.auc.end, top: S.late.auc.top ? { name: pubName(S.late.auc.top.u), amt: S.late.auc.top.amt } : null, bids: S.late.auc.bids } : null, aucNext: S.late.aucNext || 0, aucOn: S.config.auctionOn !== false, hist: S.late.hist.slice(0, 8), firsts: Object.keys(S.late.space.firsts).length, hq: Object.values(S.blocs || {}).filter(x => x.hq && x.hq.pool > 0).map(x => ({ name: x.name, lv: x.hq.lv || 0, pool: Math.round(x.hq.pool) })) },
    set: { income: S.config.income == null ? 1 : S.config.income, routePay: S.config.routePay == null ? 1 : S.config.routePay, legacyYield: S.config.legacyYield == null ? .75 : S.config.legacyYield, idleOver: +S.config.idleOver || 0, idlePct: +S.config.idlePct || 0, bigFrom: S.config.bigFrom ?? core.BIGUP.from, bigMult: S.config.bigMult ?? core.BIGUP.mult, richTaxAt: S.config.richTaxAt ?? core.RICHTAX.at, richTaxF: S.config.richTaxF ?? core.RICHTAX.f, catchX: S.config.catchX ?? 1, bigSince: S.config.bigSince || 0 }, idle: { taken: Math.round(S.econ.idleTaken || 0), last: S.econ.idleLast || null }, burns: (S.econ.burns || []).slice(-5), sx: { on: sxOn(), fees: Math.round(S.sx.fees || 0), vol: Math.round(S.sx.vol || 0), held: Math.round(Object.values(W.A).reduce((t, n) => t + sxVal(n), 0)), holders: Object.values(W.A).filter(n => sxVal(n) > 0).length } }; }
// ---------- game check-up: a wide scan for anything the admins may want to look at ----------
S.moneyLog = Array.isArray(S.moneyLog) ? S.moneyLog : [];
function moneySample(W) { const last = S.moneyLog[S.moneyLog.length - 1]; if (last && Date.now() - last.t < 55 * 60e3) return; const c = worldCash(W); S.moneyLog.push({ t: c.t, all: c.all, players: c.players }); if (S.moneyLog.length > 240) S.moneyLog.splice(0, S.moneyLog.length - 240); }
function gameAudit() {
  const W = mkWorld(), now = Date.now(), out = [], M = WP.moneyS, nm = u => (W.A[u] || {}).name || (S.users[u] || {}).name || '?';
  const add = (sev, cat, title, detail, fix, items) => out.push({ sev, cat, title, detail: detail || '', fix: fix || '', items: (items || []).slice(0, 25) });
  const seen = u => (S.meta[u] || {}).lastSeen || 0, human = Object.keys(W.A).filter(u => !W.A[u].ai && S.users[u]), active = human.filter(u => now - seen(u) < 24 * HOUR);
  const it = (u, extra) => ({ id: S.users[u] ? u : null, name: nm(u), extra });
  // --- money ---
  const cash = worldCash(W), past = S.moneyLog.find(x => now - x.t <= 26 * HOUR && now - x.t >= 22 * HOUR) || S.moneyLog[0];
  if (past && past.players > 0) { const ch = (cash.players - past.players) / past.players * 100;
    if (ch < -25) add('amber', 'Economy', `Players' money fell ${Math.round(-ch)}% since ${new Date(past.t).toLocaleString('en-US', { weekday: 'short', hour: 'numeric' })}`, `${M(past.players)} → ${M(cash.players)}.`, 'Usually big prestige purchases (wonder stages, cosmetics, grand projects); check the news feed. If purchases don’t explain it, look at war costs and prestige-unit upkeep below.');
    else if (ch > 60 && S.fresh) add('info', 'Economy', `Players' money rose ${Math.round(ch)}% in about a day`, `${M(past.players)} → ${M(cash.players)}. Normal in a fresh-start season: every nation started from almost nothing and is growing fast.`, '');
    else if (ch > 60) add('amber', 'Economy', `Players' money rose ${Math.round(ch)}% since ${new Date(past.t).toLocaleString('en-US', { weekday: 'short', hour: 'numeric' })}`, `${M(past.players)} → ${M(cash.players)}. Fast growth leads to inflation of prices players think are "cheap".`, 'Check the biggest earners below and recent gifts in the Activity log.');
    else add('ok', 'Economy', `Players' money is steady (${ch >= 0 ? '+' : ''}${Math.round(ch)}% in about a day)`, `${M(cash.players)} held by players, ${M(cash.ai)} by AI nations.`); }
  else add('info', 'Economy', 'Money trend not available yet', 'The check-up starts recording total money every hour from now on; the trend shows after a day.');
  const pc = active.map(u => [u, W.A[u].cash || 0]).sort((a, b) => b[1] - a[1]), totA = pc.reduce((a, x) => a + Math.max(0, x[1]), 0);
  if (pc.length >= 3 && totA > 0) { const share = Math.max(0, pc[0][1]) / totA; if (share > .5) add(share > .75 ? 'red' : 'amber', 'Economy', `One player holds ${Math.round(share * 100)}% of all active players' money`, `${nm(pc[0][0])} has ${M(pc[0][1])}.`, 'Not a bug by itself, but check how they earned it (casino, poker, gifts, trades) in their timeline.', [it(pc[0][0], M(pc[0][1]))]); }
  const med = pc.length ? pc[Math.floor(pc.length / 2)][1] : 0, rich = pc.filter(([u, c]) => c > 5e11 && c > med * 25);
  if (rich.length) add('info', 'Economy', `${rich.length} player${rich.length > 1 ? 's are' : ' is'} far richer than everyone else`, `More than 25 times the typical active player (${M(med)}).`, 'Worth a look in their timeline; the Prestige page gives them things to spend on.', rich.map(([u, c]) => it(u, M(c))));
  if (cash.all > 0 && cash.ai / cash.all > .7) add('info', 'Economy', `AI nations hold ${Math.round(cash.ai / cash.all * 100)}% of all money`, '', 'Normal when few players are online; AI money never reaches players unless they trade or conquer.');
  // --- players in trouble ---
  const broke = active.filter(u => (W.A[u].cash || 0) < 1e6 && (W.A[u].debt || 0) > 0); if (broke.length) add('amber', 'Players', `${broke.length} active player${broke.length > 1 ? 's are' : ' is'} broke and in debt`, 'Treasury under $1M with debt.', 'Their timeline shows why (war costs, upkeep, casino). Players → Fix problems / Give a gift can help.', broke.map(u => it(u, `${M(W.A[u].cash || 0)}, debt ${M(W.A[u].debt || 0)}`)));
  const nearDef = human.filter(u => (W.A[u].debt || 0) > (W.A[u].gdp || 1) * 1.6); if (nearDef.length) add('red', 'Players', `${nearDef.length} nation${nearDef.length > 1 ? 's are' : ' is'} close to bankruptcy`, 'Debt above 1.6× GDP; at 2× they default (−30 stability, −20 approval, GDP −15%).', 'Warn them, or lower their debt in Players → edit the nation.', nearDef.map(u => it(u, `debt ${M(W.A[u].debt)} vs GDP ${M(W.A[u].gdp || 0)}`)));
  const def = human.filter(u => W.A[u].defaulted && now - W.A[u].defaulted < 48 * HOUR); if (def.length) add('amber', 'Players', `${def.length} nation${def.length > 1 ? 's' : ''} defaulted in the last 48 hours`, '', 'Check what drove them there.', def.map(u => it(u, 'defaulted ' + Math.round((now - W.A[u].defaulted) / HOUR) + 'h ago')));
  const warDrain = human.map(u => [u, core.warCostH(W, u)]).filter(([u, c]) => c > 0 && c * 24 > Math.max(1, W.A[u].cash || 0)); if (warDrain.length) add('amber', 'Players', `${warDrain.length} player${warDrain.length > 1 ? 's are' : ' is'} being drained by war costs`, 'A day of war costs is more than their whole treasury.', 'Their war will push them into debt. Make peace, or ease the cost (Repair → Fix a nation → End all of its wars).', warDrain.map(([u, c]) => it(u, `${M(c)}/h, treasury ${M(W.A[u].cash || 0)}`)));
  const puDrain = human.map(u => [u, core.puUpkeepH(W, W.A[u])]).filter(([u, c]) => c > 0 && (W.A[u].cash || 0) < c * 6); if (puDrain.length) add('amber', 'Players', `${puDrain.length} player${puDrain.length > 1 ? 's' : ''} will lose prestige units soon`, 'Their treasury covers less than 6 hours of upkeep; units are scrapped when it runs out.', '', puDrain.map(([u, c]) => it(u, `upkeep ${M(c)}/h, treasury ${M(W.A[u].cash || 0)}`)));
  const crisis = active.filter(u => { const n = W.A[u]; return n.approval < 20 || n.stability < 15 || n.infl > 25 || n.unemp > 25; }); if (crisis.length) add('info', 'Players', `${crisis.length} active nation${crisis.length > 1 ? 's are' : ' is'} in a domestic crisis`, 'Approval under 20, stability under 15, inflation over 25% or unemployment over 25%.', 'Usually their own choices; Fix problems → raise approval and stability if something unfair caused it.', crisis.map(u => { const n = W.A[u]; return it(u, `approval ${Math.round(n.approval)}, stability ${Math.round(n.stability)}, inflation ${Math.round(n.infl)}%, unemployment ${Math.round(n.unemp)}%`); }));
  const casinoWin = human.filter(u => ((W.A[u].casino || {}).net || 0) > 2e10); if (casinoWin.length) add('amber', 'Casino', `${casinoWin.length} player${casinoWin.length > 1 ? 's have' : ' has'} won over $20B from the casino`, 'Possible with luck, but worth checking.', 'Casino tab shows every player’s plays; the Provably fair page lets you verify results.', casinoWin.map(u => it(u, '+' + M(W.A[u].casino.net))));
  const CT = casinoTotals(), hNet = Object.values(CT).reduce((a, x) => a - (x.net || 0), 0); if (Object.keys(CT).length && hNet < 0) add('amber', 'Casino', 'The house is losing money overall', `Players are ahead by ${M(-hNet)} across all games.`, 'Fine over short periods; if it lasts, look at which game in the Casino tab.');
  // --- poker ---
  let atTables = 0, stuck = [], away = 0; for (const t of Object.values(S.poker.tables)) { for (const s of t.seats) if (s) { atTables += s.stack; if (s.sitOut) away++; } if (t.hand && !t.hand.done) { atTables += PK.potTotal(t.hand); if (t.hand.deadline && now - t.hand.deadline > 120e3) stuck.push(t.name); } }
  if (S.fresh) { const se_ = S.seasons && S.seasons.cur; add('info', 'Season', `${se_ ? se_.name : 'A fresh-start season'} is running`, se_ && se_.end ? `It ends by itself on ${new Date(se_.end).toUTCString().slice(0, 22)} UTC; the real world then comes back with the prizes added.` : 'The real world is saved and set aside until it ends.', ''); const alt_ = path.join(BACKUP_DIR, `season-realworld-${S.fresh.id}.json`); if (!fs.existsSync(FRESH_FILE)) add(fs.existsSync(alt_) ? 'amber' : 'red', 'Season', fs.existsSync(alt_) ? 'The main saved copy of the real world is missing (the backup copy is fine)' : 'Both saved copies of the real world are missing', fs.existsSync(alt_) ? 'The season will still end normally using the backup copy.' : 'The real world cannot come back automatically at the end of the season.', fs.existsSync(alt_) ? '' : 'Do not end or cancel the season; ask for help first.'); else add('ok', 'Season', 'The saved real world is safe', 'Two copies are on disk.', ''); }
  if (stuck.length) add('red', 'Poker', `${stuck.length} poker hand${stuck.length > 1 ? 's look' : ' looks'} stuck`, stuck.join(', '), 'Casino tab → Cash out every table returns all chips safely.');
  if (atTables > 0) add('info', 'Poker', `${M(atTables)} in chips is at the poker tables`, `${away} player${away === 1 ? '' : 's'} sitting out.`, 'This money is not in any treasury until they leave the table.');
  // --- alliances ---
  const lostLead = Object.values(S.blocs || {}).filter(b => now - seen(b.leader) > 7 * 864e5 && (b.members || []).some(m => now - seen(m) < 3 * 864e5)); if (lostLead.length) add('amber', 'Alliances', `${lostLead.length} alliance${lostLead.length > 1 ? 's have' : ' has'} a leader who hasn’t played for a week`, 'Active members can’t start projects or use the treasury beyond co-leader limits.', 'Alliances tab → make an active member the leader.', lostLead.map(b => ({ name: `${b.name} [${b.tag}]`, extra: `leader ${nm(b.leader)} last seen ${Math.round((now - seen(b.leader)) / 864e5)}d ago` })));
  const bigBank = Object.values(S.blocs || {}).filter(b => (b.bank || 0) > 1e11 && !b.proj); if (bigBank.length) add('info', 'Alliances', `${bigBank.length} alliance${bigBank.length > 1 ? 's are' : ' is'} sitting on a big unused treasury`, '', 'Nothing to fix; their next projects will spend it.', bigBank.map(b => ({ name: b.name, extra: M(b.bank) })));
  // --- land and wars ---
  const idleLand = human.filter(u => now - seen(u) > 14 * 864e5 && core.hexesOf(W, u).length >= 20); if (idleLand.length) add('info', 'World', `${idleLand.length} inactive player${idleLand.length > 1 ? 's hold' : ' holds'} a lot of land`, 'Not seen for 2 weeks, 20+ provinces each. Their land is locked away from active players.', 'If they don’t return, Players → Reset nation frees the land.', idleLand.map(u => it(u, `${core.hexesOf(W, u).length} provinces, last seen ${Math.round((now - seen(u)) / 864e5)}d ago`)));
  const longWars = []; const sw = new Set(); for (const u of Object.keys(W.A)) for (const v of core.wars(W, u)) { const k = [u, v].sort().join('|'); if (sw.has(k)) continue; sw.add(k); const r1 = (W.A[u].rel || {})[v] || {}, r2 = (W.A[v].rel || {})[u] || {}, since = Math.max(r1.war || 0, r2.war || 0); if (now - since > 72 * HOUR) longWars.push({ name: `${nm(u)} vs ${nm(v)}`, extra: Math.round((now - since) / 864e5) + ' days' }); }
  if (longWars.length) add('info', 'World', `${longWars.length} war${longWars.length > 1 ? 's have' : ' has'} lasted more than 3 days`, 'Both sides keep paying war costs.', 'War room → Force peace if a war is stuck or one-sided.', longWars);
  const rog = Object.keys(W.A).filter(u => core.rogue(W, W.A[u])); if (rog.length) add('info', 'World', `${rog.length} rogue state${rog.length > 1 ? 's' : ''}`, '', 'War room → Clear if one is stuck that way unfairly.', rog.map(u => it(u, W.A[u].ai ? 'AI' : '')));
  const slowW = []; for (const u of human) for (const [k, x] of Object.entries(W.A[u].uw || {})) if (now - seen(u) > 2 * 864e5) slowW.push(it(u, `${(WP.UWONDERS[k] || {}).n || k}: stage ${x.stage}/4`)); if (slowW.length) add('info', 'World', 'World Wonders left half-built by inactive players', 'They don’t block anyone; others can still race and finish first.', '', slowW);
  // --- votes ---
  const vt = (S.stats[today()] || {}).votes || 0; if (active.length && vt / active.length > 10) add('amber', 'Economy', `${vt} vote bonuses claimed today (${Math.round(vt / active.length)} per active player)`, 'Each pays 1% of GDP ($1M–$25M).', 'If it’s too much money, the wait between bonuses can go from 6 to 12 hours.');
  // --- server ---
  const mem = Math.round(process.memoryUsage().rss / 1048576), errs = health.errors.filter(e => now - e.t < 864e5).length;
  if (health.saveError) add('red', 'Server', 'Saving the game is failing', health.saveError, 'Download a backup now (Game settings) and check the Railway volume.');
  if ((health.loopMs || 0) > 1500) add('amber', 'Server', `The world update takes ${Math.round(health.loopMs)} ms`, 'It runs every 30 seconds; over a few seconds players notice lag.', '');
  if (mem > 450) add('amber', 'Server', `The server is using ${mem} MB of memory`, '', 'A restart (redeploy) clears it if it keeps growing.');
  if (errs > 20) add('amber', 'Server', `${errs} server errors in the last 24 hours`, '', 'Activity log → Server errors shows them.');
  const lb = S.lastBackupT || 0; if (now - lb > 30 * HOUR) add('amber', 'Server', 'No nightly backup in over 30 hours', lb ? 'Last one ' + Math.round((now - lb) / HOUR) + ' hours ago.' : 'None recorded yet.', 'Download one manually from Game settings → Backups.');
  if (!listSnaps().length) add('amber', 'Server', 'No rollback snapshots yet', 'A snapshot is saved every 10 minutes after a restart.', '');
  let fileMB = 0; try { fileMB = fs.statSync(FILE).size / 1048576; } catch (e) {} if (fileMB > 25) add('amber', 'Server', `The save file is ${Math.round(fileMB)} MB`, 'Large saves slow every save and backup.', '');
  if (S.fresh && !fs.existsSync(FRESH_FILE)) add('red', 'Server', 'A fresh season is running but the saved real world file is missing', '', 'There is a backup copy in the backups folder; contact support before ending the season.');
  if (!out.some(x => x.cat === 'Server')) add('ok', 'Server', 'Server healthy', `Memory ${mem} MB, world update ${Math.round(health.loopMs || 0)} ms, ${errs} errors today, save file ${fileMB.toFixed(1)} MB.`);
  // --- moderation ---
  const reps = (S.reports || []).filter(r => !r.done).length, fl = (S.flags || []).filter(f => now - f.t < 864e5).length, bugs = (S.bugs || []).filter(b => !b.done && b.kind !== 'idea').length;
  if (reps) add('amber', 'Moderation', `${reps} player report${reps > 1 ? 's' : ''} waiting`, '', 'Moderation tab.'); if (fl) add('info', 'Moderation', `${fl} cheat flag${fl > 1 ? 's' : ''} in the last 24 hours`, '', 'Cheat watch tab.'); if (bugs) add('info', 'Moderation', `${bugs} open bug report${bugs > 1 ? 's' : ''}`, '', 'Bugs tab.');
  const order = { red: 0, amber: 1, info: 2, ok: 3 }; out.sort((a, b) => order[a.sev] - order[b.sev]);
  return { t: now, items: out, players: human.length, active: active.length };
}
// WAR MONITOR (Dec 4): a live scoreboard for everyone. Every 5 minutes (and at most once a minute while someone is watching) it records each real nation's score, provinces and power, the same figures the Rankings page shows.
// Kept 12 hours, in memory only; after a restart it starts again from the hourly ranking points. Only nations active in the last 6 hours are sent, and only whether they were, never when.
let LIVE = [], liveGz = null, liveAt = 0, liveGzT = 0;
function liveSample(force) { try { const now = Date.now(); if (!force && now - liveAt < 5 * 60e3) return; if (now - liveAt < 60e3) return; liveAt = now; const W = mkWorld(), row = {};
  for (const u of Object.keys(W.A)) { if (W.A[u].ai || u === 'admin-test') continue; row[u] = [Math.round(core.score(W, u)), core.hexesOf(W, u).length, Math.round(core.power(W, u))]; }
  if (!LIVE.length) for (const pt of RH) if (now - pt.t <= 12 * HOUR && now - pt.t > 10 * 60e3) { const r = {}; for (const u of Object.keys(row)) if (pt.n[u]) r[u] = [pt.n[u][0], pt.n[u][3], pt.n[u][2]]; LIVE.push([pt.t, r]); }
  LIVE.push([now, row]); LIVE = LIVE.filter(x => now - x[0] <= 12 * HOUR); liveGz = null; } catch (e) { try { logErr('War monitor: ' + (e.stack || e)); } catch (x) {} } }
setInterval(() => liveSample(false), 60e3).unref();
// WAR MONITOR, second edition (Dec 5): besides the chart, the monitor gets every war with its start time, the nations in them (active or not), and a feed of the last
// 12 hours of battles and strikes between them. Rebuilt at most every 10 seconds, so an open monitor sees a battle within seconds of it happening.
function liveBody() { const now = Date.now(); if (liveGz && now - liveGzT < 10e3) return liveGz; let W = null; try { W = mkWorld(); } catch (e) {}
  const last = (LIVE[LIVE.length - 1] || [0, {}])[1], wars = [], inWar = new Set();
  if (W) { const ids = Object.keys(W.A).filter(u => W.A[u] && W.A[u].cap != null && u !== 'admin-test'); for (let i = 0; i < ids.length; i++) for (let k = i + 1; k < ids.length; k++) { const a = ids[i], b = ids[k]; if (!core.atWar(W, a, b)) continue; const ai = !!(W.A[a].ai || W.A[b].ai); wars.push([a, b, Math.round(core.warSince(W, a, b) || 0), ai ? 1 : 0]); if (!W.A[a].ai) inWar.add(a); if (!W.A[b].ai) inWar.add(b); } }
  const act = [...new Set([...Object.keys(last).filter(u => now - ((S.meta[u] || {}).lastSeen || 0) <= 6 * HOUR), ...[...inWar].filter(u => last[u])])];
  const names = {}; for (const u of new Set([...act, ...wars.flat().filter(x => typeof x === 'string')])) { const n = S.docs['nations/' + u]; if (n) names[u] = [n.name, n.color || '#8b98a5', n.ai ? 1 : 0]; }
  const pts = LIVE.map(([t, r]) => [t, Object.fromEntries(act.filter(u => r[u]).map(u => [u, r[u]]))]);
  const pair = new Set(wars.map(w => w[0] + '|' + w[1])), warOf = (a, b) => pair.has(a + '|' + b) || pair.has(b + '|' + a), feed = [];
  for (const [k, n] of Object.entries(S.docs)) { if (!k.startsWith('nations/') || !n || !n.out) continue; const u = k.slice(8); for (const e of n.out) { if (e.type !== 'battle' || now - (e.t || 0) > 12 * HOUR) continue; const v = e.to; if (!warOf(u, v) && !(names[u] && names[v])) continue;
    feed.push({ k: 'b', t: e.t, a: u, d: v, h: e.h, win: e.win ? 1 : 0, X: Math.round(e.X || 0), la: Math.round(e.lossA || 0), ld: Math.round(e.lossD || 0), sea: e.sea ? 1 : 0, air: e.air ? 1 : 0, armor: e.armor ? 1 : 0, vas: e.vassal ? 1 : 0 }); } }
  for (const x of S.strikeLog || []) { if (now - (x.t || 0) > 12 * HOUR) break; feed.push({ k: 's', t: x.t, a: x.by, d: x.to, kind: x.kind, n: x.n || 1, hits: x.hits || 0, lost: Math.round(x.lost || 0), place: x.place || '' }); }
  for (const x of S.nukes || []) if (now - (x.t || 0) <= 12 * HOUR) feed.push({ k: 'n', t: x.t, a: x.by, d: x.to, place: x.place || '' });
  for (const f of feed) for (const u of [f.a, f.d]) if (u && !names[u]) { const n = S.docs['nations/' + u]; if (n) names[u] = [n.name, n.color || '#8b98a5', n.ai ? 1 : 0]; }
  feed.sort((a, b) => b.t - a.t);
  liveGzT = now; return liveGz = zlib.gzipSync(JSON.stringify({ t: now, act, names, pts, wars, feed: feed.slice(0, 160) })); }
function rankPoint(W) {
  const n = {}; for (const u of Object.keys(W.A)) n[u] = [core.score(W, u), Math.round(W.A[u].gdp || 0), Math.round(core.power(W, u)), core.hexesOf(W, u).length];
  const now = Date.now(), wc = worldCash(W); RH.push({ t: now, n, c: wc.all, cp: wc.players }); /* world money totals only: each treasury stays private */ RH = RH.filter(p => now - p.t <= 7 * 24 * HOUR); rhGz = null;
  try { fs.writeFileSync(RANK_FILE + '.tmp', JSON.stringify(RH)); fs.renameSync(RANK_FILE + '.tmp', RANK_FILE); } catch (e) { logErr('Could not save ranking history: ' + e.message); }
}
function rankHistBody() { if (!rhGz) rhGz = zlib.gzipSync(JSON.stringify({ v: 1, fields: ['score', 'gdp', 'power', 'prov'], points: RH })); return rhGz; }

function readyReminders(W) {
  const now = Date.now();
  for (const u of Object.keys(S.push)) {
    const n = W.A[u], m = S.meta[u]; if (!n || !m || !(S.push[u] || []).length || prefsOf(u).ready === false || isOnline(u)) continue;
    if (now - (m.lastSeen || 0) > 24 * HOUR || now - (m.lastReady || 0) < HOUR || now - (m.lastSeen || 0) < 10 * 60e3) continue;
    const readyOps = WP.ACTS.filter(a => !a.dem && !core.left(W, n, a.k)).length;
    if (readyOps >= 4) { m.lastReady = now; pushTo(u, { title: 'World Powers', body: `${n.name}: taxes and ${readyOps - 1} other operations are ready.`, url: '/play', tag: 'ready' }); }
  }
}
// votes opened under the old rules: drop AI votes and close them within 3 hours
{ const lim = Date.now() + COUNCIL_H * HOUR; for (const p of (S.council && S.council.props) || []) if (p.status === 'open') { p.votes = playerVotes(p.votes); if (p.end > lim) p.end = lim; } }
// ---------- rollback snapshots: the game world (nations, council, events) every 10 minutes, kept 26 hours ----------
const SNAP_DIR = path.join(DATA_DIR, 'snaps'); let lastSnap = 0;
function gameState() { const nations = {}; for (const [k, v] of Object.entries(S.docs)) if (k.startsWith('nations/')) nations[k.slice(8)] = v; return { t: Date.now(), map2: !!S.map2, map3: !!S.map3, world: S.fresh ? S.fresh.id : 'real', nations, council: S.council, blocs: S.blocs, crisis: S.crisis, games: S.games, dis: S.dis, event: S.event, nextEvent: S.nextEvent, lastEventKey: S.lastEventKey, fallen: S.fallen }; }
function takeSnap(tag) {
  try {
    fs.mkdirSync(SNAP_DIR, { recursive: true }); const t = Date.now(); lastSnap = t;
    const name = `snap-${t}${tag ? '-' + tag : ''}.json.gz`; fs.writeFileSync(path.join(SNAP_DIR, name), zlib.gzipSync(JSON.stringify(gameState())));
    for (const f of fs.readdirSync(SNAP_DIR)) { const m = f.match(/^snap-(\d+)(-manual)?/); if (m && !m[2] && t - +m[1] > 50 * HOUR) fs.unlinkSync(path.join(SNAP_DIR, f)); }
    { const man = fs.readdirSync(SNAP_DIR).filter(f => /-manual\.json\.gz$/.test(f)).sort(); while (man.length > 12) { const f = man.shift(); fs.unlinkSync(path.join(SNAP_DIR, f)); if (S.snapLabels) delete S.snapLabels[f]; } } /* Dec 12: snapshots you save by hand stay until you have more than 12 */
    return name;
  } catch (e) { logErr('Snapshot failed: ' + e.message); return null; }
}
function listSnaps() { try { return fs.readdirSync(SNAP_DIR).map(f => { const m = f.match(/^snap-(\d+)(?:-([a-z]+))?\.json\.gz$/); return m && { name: f, t: +m[1], tag: m[2] || '', size: fs.statSync(path.join(SNAP_DIR, f)).size }; }).filter(Boolean).sort((a, b) => b.t - a.t); } catch (e) { return []; } }
function rollback(name, by) {
  try { pkCashAll('The world was rolled back'); } catch (e) {}
  const snaps = listSnaps(), sn = snaps.find(x => x.name === name); if (!sn) throw Object.assign(new Error('That snapshot no longer exists.'), { status: 404 });
  const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(SNAP_DIR, sn.name))));
  if ((st.world || 'real') !== (S.fresh ? S.fresh.id : 'real')) throw Object.assign(new Error(S.fresh ? 'That snapshot is from the real world, and a fresh-start season is running. To bring the real world back, use Seasons → Restore the real world.' : 'That snapshot is from a fresh-start season world, not the real world, so it cannot be rolled back to.'), { status: 400 });
  takeSnap('undo'); const now = Date.now();
  for (const k of Object.keys(S.docs)) if (k.startsWith('nations/')) delete S.docs[k];
  if (S.map3 && !st.map3) { try { map3Move(st.nations); } catch (e) { logErr('map3 import: ' + e.message); } }
  for (const [id, n] of Object.entries(st.nations)) { n.lastTick = now; if (S.map2 && !st.map2) map2Grant(n); S.docs['nations/' + id] = n; }
  S.council = st.council || { props: [], active: {} }; if (st.blocs) S.blocs = Object.assign(Object.create(null), st.blocs); if (st.crisis !== undefined) S.crisis = st.crisis; if (st.games !== undefined) S.games = st.games; if (Array.isArray(st.dis)) S.dis = st.dis; S.event = st.event || null; S.nextEvent = st.nextEvent || now + 6 * HOUR; S.lastEventKey = st.lastEventKey; S.fallen = st.fallen || [];
  persist(true); const when = new Date(sn.t).toLocaleTimeString('en-US', { timeZone: 'America/Denver', hour: 'numeric', minute: '2-digit' });
  systemMessage(`⏪ The world has been rolled back to ${when} (Mountain time) by the administrators.`);
  broadcast('reload', { t: now }); audit(by, 'Rolled back the world', null, `to ${new Date(sn.t).toISOString()} (${Math.round((now - sn.t) / 60000)} min ago)`);
  return sn;
}
let lastFull = 0;
function fullBackup() { // everything (accounts, mail, donations and the world), compressed, every 3 hours; the last 16 are kept (2 days)
  const t = Date.now(); if (t - lastFull < 3 * HOUR) return; lastFull = t;
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); const tmp = path.join(BACKUP_DIR, `full-${t}.json.gz.tmp`); fs.writeFileSync(tmp, zlib.gzipSync(JSON.stringify(S))); fs.renameSync(tmp, path.join(BACKUP_DIR, `full-${t}.json.gz`)); S.lastFullT = t;
    const files = fs.readdirSync(BACKUP_DIR).filter(f => /^full-\d+\.json\.gz$/.test(f)).sort(); for (const f of files.slice(0, Math.max(0, files.length - 16))) fs.unlinkSync(path.join(BACKUP_DIR, f));
    const cz = fs.readdirSync(BACKUP_DIR).filter(f => /^chaos-realworld-\d+\.json$/.test(f)).sort(); for (const f of cz.slice(0, Math.max(0, cz.length - 10))) fs.unlinkSync(path.join(BACKUP_DIR, f)); // copies of the real world from before each Chaos world: the last 10
  } catch (e) { logErr('Full backup failed: ' + e.message); }
}
function nightlyBackup() {
  const now = new Date(); if (now.getUTCHours() < 9) return; // after ~3 AM US Mountain time
  const day = today(); if (S.lastBackup === day) return;
  try {
    fs.writeFileSync(path.join(BACKUP_DIR, `world-${day}.json`), JSON.stringify(S)); S.lastBackup = day; S.lastBackupT = Date.now(); persist();
    const files = fs.readdirSync(BACKUP_DIR).filter(f => /^world-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - 14))) fs.unlinkSync(path.join(BACKUP_DIR, f));
    // trim analytics to 60 days
    const keys = Object.keys(S.stats).sort(); for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete S.stats[k];
    for (const [id, u] of Object.entries(S.users)) if (u.guest && Date.now() - ((S.meta[id] || {}).lastSeen || u.created || 0) > 7 * 864e5) wipeUser(id); // guest accounts unused for a week
  } catch (e) { logErr('Nightly backup failed: ' + e.message); }
}

// ---------- validation ----------
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const NAME_RE = /^[A-Za-z0-9_ .-]{2,20}$/;
function cleanChat(d) { const m = Array.isArray(d.m) ? d.m : []; return { m: m.slice(0, 40).filter(x => x && typeof x.x === 'string' && Number.isFinite(x.t)).map(x => ({ t: Math.min(Math.max(0, x.t), Date.now() + 5000), x: MOD.cleanChat(x.x.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').slice(0, 1000)) })).filter(x => x.x.trim()) }; }


// ---------- Dec 12 (owner): voice messages and uploaded GIFs in world chat ----------
// A clip or GIF is stored as a file under data/media; the chat message itself only carries a short token ([[voice:v…]] or [[gif:g…]]).
// Only nations at least CMEDIA.ageD days old can upload. Voice clips are deleted after CMEDIA.voiceD days, GIFs after CMEDIA.gifD days.
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const CMEDIA = { ageD: 3, voiceMax: 700 * 1024, gifMax: 3 * 1024 * 1024, voiceD: .25, gifD: .25, maxFiles: 4000 }; // Dec 13 (owner): clips and GIFs stay 6 hours
const CMEDIA_TYPE = { webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4', gif: 'image/gif' };
function readRaw(req, limit) { return new Promise((resolve, reject) => { let size = 0, big = false; const chunks = []; req.on('data', c => { size += c.length; if (size > limit) { big = true; chunks.length = 0; if (size > limit * 4) req.destroy(); } else chunks.push(c); }); req.on('end', () => big ? reject(Object.assign(new Error('That file is too big.'), { status: 413 })) : resolve(Buffer.concat(chunks))); req.on('error', reject); }); }
function cmediaSweep() { try { const M = S.cmedia || {}, now = Date.now(); let ch = false; const L = Object.entries(M).sort((a, b) => a[1].t - b[1].t); const over = Math.max(0, L.length - CMEDIA.maxFiles);
  L.forEach(([id, x], i) => { if (i < over || now - x.t > (x.k === 'voice' ? CMEDIA.voiceD : CMEDIA.gifD) * 864e5) { try { fs.unlinkSync(path.join(MEDIA_DIR, id + '.' + x.ext)); } catch (e) {} delete M[id]; ch = true; } }); if (ch) persist(); } catch (e) { logErr('cmediaSweep: ' + e.message); } }
setInterval(cmediaSweep, 10 * 60e3).unref(); setTimeout(cmediaSweep, 90e3).unref();

// ---------- mail ----------
function mailSend(me, b) {
  if (String(b.to || '') === HD) return hdIn(me, b); // anyone can ask the Helpdesk, even guests, muted or jailed players
  if (String(b.to || '') === 'admin-test') throw Object.assign(new Error('Test is an admin test account that plays in a separate test world. It cannot receive mail.'), { status: 400 });
  if ((S.users[me.id] || {}).guest) throw Object.assign(new Error('Save your account (Account page) to send mail.'), { status: 403 });
  const to = String(b.to || ''); if (!S.users[to] || to === me.id) throw Object.assign(new Error(BOTS.isBot(to) ? 'This nation is run by the computer and does not read mail.' : 'Choose a leader to write to.'), { status: 400 });
  if (isMuted(me.id)) throw Object.assign(new Error('You are muted by the administrators and cannot send mail right now.'), { status: 403 });
  const subj = MOD.clean(String(b.subj || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80)) || 'No subject';
  const body = MOD.clean(String(b.body || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 5000)); if (!body) throw Object.assign(new Error('Write a message.'), { status: 400 });
  const t = Date.now(), id = rid();
  const msg = { id, from: me.id, to, t, subj, body };
  S.mail[me.id] = [{ ...msg, box: 'out', read: true }, ...(S.mail[me.id] || [])].slice(0, 200);
  const blocked = (meta(to).muted || []).includes(me.id);
  if (!blocked) { S.mail[to] = [{ ...msg, box: 'in', read: false }, ...(S.mail[to] || [])].slice(0, 200); sendTo(to, 'mail', { unread: S.mail[to].filter(m => m.box === 'in' && !m.read).length }); addNote(to, 'mail', `New mail from ${nationName(me.id)}: ${subj}`, '/play#mail'); }
  stat('mail'); persist(); return { ok: true };
}

// Only real browser push services (Chrome/Android, Firefox, Edge/Windows, Safari/iPhone) — never arbitrary servers
const PUSH_HOST = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com)\//;
// remove an account and everything tied to it; other nations forget it too
function wipeUser(id) {
  try { pkStandUser(id, null); } catch (e) {}
  const W = mkWorld(); if (W.A[id]) { delete W.A[id]; for (const [u, n] of Object.entries(W.A)) if (n.rel && n.rel[id]) { delete n.rel[id]; W.changed.add(u); } commit(W); }
  for (const c of COLS) if (S.docs[c + '/' + id]) setDoc(c, id, null);
  for (const [t, s] of Object.entries(S.sessions)) if (s.uid === id) delete S.sessions[t];
  for (const c of clients) if (c.uid === id) endStream(c);
  for (const k of Object.keys(S.mail)) S.mail[k] = (S.mail[k] || []).filter(m => m.from !== id && m.to !== id);
  delete S.users[id]; delete S.meta[id]; delete S.actlog[id]; delete S.botsig[id]; delete S.mail[id]; delete S.notes[id]; delete S.push[id]; broadcast('user', { id, name: null }); persist();
}
// per-player action history for the admin "what happened" timeline (last 150 commands, including refused ones)
const ACT_SKIP = new Set(['seen', 'ping', 'readlog']);
function actLog(uid, W, b, ok, msg) {
  if (!b || typeof b.c !== 'string' || ACT_SKIP.has(b.c)) return;
  const tv = typeof b.v === 'string' && W.A[b.v] ? W.A[b.v].name : null;
  const brief = x => { try { return JSON.stringify(x).slice(0, 80); } catch (e) { return '?'; } };
  const extra = ['k', 'kind', 'op', 'r', 'q', 'buy', 'h', 'x', 'air', 'i', 'on', 't', 'g', 'amt', 'repay', 'give', 'want', 'b'].filter(k => b[k] != null && b[k] !== '').map(k => `${k}=${typeof b[k] === 'object' ? brief(b[k]) : String(b[k]).slice(0, 24)}`).join(' ');
  const L = S.actlog[uid] = S.actlog[uid] || [];
  L.unshift({ t: Date.now(), c: b.c.slice(0, 24), v: tv, x: extra || null, ok, m: String(msg || '').replace(/<[^>]*>/g, '').slice(0, 180) });
  if (L.length > 150) L.length = 150;
}
// ---------- script check: signs that a program, not a person, is playing ----------
// For every action: when it happened, which one, how long after the operation became ready it was run, whether the game page was open, and whether its tab was visible.
function botRecord(uid, b, readyAt, req, cdLen) {
  const now = Date.now(), s = S.botsig[uid] = S.botsig[uid] || { a: [] };
  const vis = String(req.headers['x-wp-vis'] || '') === 'v' ? 'v' : String(req.headers['x-wp-vis'] || '') === 'h' ? 'h' : 'n';
  let live = 0; for (const c of clients) if (c.uid === uid) { live = 1; break; }
  const ch = String(req.headers['x-wp-c'] || ''), click = ch === 't' || ch === 'u' || ch === 'n' ? ch : 'x', inp = req.headers['x-wp-in'] != null ? Math.max(0, Math.min(99999, +req.headers['x-wp-in'] || 0)) : -1;
  let pt = null; { const m = String(req.headers['x-wp-p'] || '').match(/^(-?\d{1,5}),(-?\d{1,5}),(-?\d{1,4}),(\d{1,5}),([mtpk]),(\d{10,14})$/); if (m) pt = [+m[1], +m[2], +m[3], +m[4], m[5], +m[6]]; } // the click behind this action: x, y, press ms, mouse travel, pointer type, click time
  s.a.push([now, b.c === 'act' ? String(b.k).slice(0, 16) : String(b.c).slice(0, 16), readyAt > 0 && readyAt <= now ? now - readyAt : -1, vis, live, click, inp, cdLen || 0, pt]);
  const cut = now - 72 * HOUR; while (s.a.length && (s.a.length > 600 || s.a[0][0] < cut)) s.a.shift();
  if (!hcExempt(uid) && !(S.hc[uid] || {}).jail) { const why = scriptProof(s.a); if (why) autoJail(uid, why, true); } // clear signs of a script: straight to cheat jail
}
// other warnings about a player from the last 7 days (shared networks, aid between them, speed flags), for the verdict box
function netWarn(uid) { const from = Date.now() - 7 * 864e5, f = (S.flags || []).filter(x => x.uid === uid && x.t >= from); const kinds = {}; for (const x of f) { const k = /same network|second ac/i.test(x.r) ? 'Shares a network with another account' : /faster than a person|bot|script/i.test(x.r) ? 'Sent actions faster than a person can click' : /charged back/i.test(x.r) ? 'Charged back a donation' : 'Other flag'; kinds[k] = (kinds[k] || 0) + 1; } return Object.entries(kinds).map(([k, n]) => `${k} (${n}×)`); }
S.cheatReview = S.cheatReview || {};
// ANTI-CHEAT LADDER (automatic). A player whose case reaches "act" (red) is 1) warned by mail with the evidence; if the signs continue in what they do AFTER the warning,
// 2) suspended 24 hours, 3) 72 hours, 4) jailed until an admin reviews. Strikes expire after 14 days. "Not cheating" protects for 7 days. Admins are told of every step.
S.acl = S.acl || {};
// ONE-TIME REPAIR: a trade route pays both nations, so when both sides had each bought one with the other, the second purchase added nothing.
// The later buyer (or, when the log no longer says, the one with more routes of their own) gets the money back and the slot freed. New double purchases are refused (core.routeSet).
function routeDupFix() { if (S.routeDupFix) return; if (S.chaos && S.chaos.on) return; /* wait for the real world */ const done = [], when = (n, vName) => { const l = (n.log || []).find(x => x && typeof x.x === 'string' && x.x.startsWith(`Trade route opened with ${vName} (`)); return l ? { t: l.t || 0, paid: +(l.x.match(/\(\$([\d,]+)\)/) || [])[1]?.replace(/,/g, '') || 0 } : null; };
  let W = null; const ids = Object.keys(S.docs).filter(k => k.startsWith('nations/')).map(k => k.slice(8));
  for (const u of ids) for (const v of ids) { if (u >= v) continue; const a = S.docs['nations/' + u], b = S.docs['nations/' + v]; if (!a || !b || !((a.up || {}).routes || []).includes(v) || !((b.up || {}).routes || []).includes(u)) continue;
    const la = when(a, b.name), lb = when(b, a.name); let loser = la && lb ? (la.t > lb.t ? u : v) : la ? u : lb ? v : (a.up.routes.length >= b.up.routes.length ? u : v);
    const n = S.docs['nations/' + loser], other = loser === u ? v : u, o = S.docs['nations/' + other], lg = loser === u ? la : lb; let back = lg && lg.paid > 0 ? lg.paid : 0;
    if (!back) { try { W = W || mkWorld(); back = core.routeCost(W, loser, other); } catch (e) { back = 0; } }
    n.up = { ...n.up, routes: n.up.routes.filter(x => x !== other) }; n.cash = (n.cash || 0) + back; done.push(`${n.name} ↔ ${o.name}: ${n.name} refunded ${Math.round(back)}`);
    if (S.users[loser]) addNote(loser, 'economy', `🚢 Refund: you and ${o.name} had each bought a trade route with the other, but one route already pays you both, so yours added nothing. It was closed, $${Math.round(back).toLocaleString('en-US')} is back in your treasury and the slot is free. ${o.name}'s route still pays you both.`);
    sendNation(loser); }
  S.routeDupFix = Date.now(); if (done.length) audit('System', 'Trade routes repaired', null, done.join(' · ').slice(0, 480)); persist(); }
setTimeout(() => { try { routeDupFix(); } catch (e) { logErr('routeDupFix: ' + (e.stack || e)); } }, 8000).unref();
const ACL = { graceH: 12, s1H: 24, s2H: 72, memD: 14, everyMin: 10 };
function aclMail(uid, subj, body) { const t = Date.now(); S.mail[uid] = [{ id: rid(), from: HD, to: uid, t, subj, body, box: 'in', read: false }, ...(S.mail[uid] || [])].slice(0, 200); try { sendTo(uid, 'mail', { unread: S.mail[uid].filter(m => m.box === 'in' && !m.read).length }); } catch (e) {} addNote(uid, 'mail', `Anti-cheat: ${subj}`); }
function aclTell(text) { for (const [id, u] of Object.entries(S.users)) if (u.admin) addNote(id, 'event', `🛡 Anti-cheat: ${text}`); }
const aclEvidence = r => [...(r.case.strong || []), ...(r.why || [])].slice(0, 6).map(x => '• ' + x).join('\n');
function aclSuspend(uid, hours, r, strike) { const h = hcState(uid), now = Date.now(), until = now + hours * HOUR, nm = nationName(uid);
  h.jail = { t: now, until, script: 1, why: `Suspended ${hours} hours automatically: kept playing with a script after a warning` }; h.pend = null; h.lock = 0; hcLog(uid, 'jailed', { why: h.jail.why });
  const n = S.docs['nations/' + uid]; if (n) { n.shield = Math.max(n.shield || 0, until); setDoc('nations', uid, n); } // nobody can attack a nation whose owner is locked out
  aclMail(uid, `Suspended for ${hours} hours`, `Our anti-cheat system found that the signs of automated play continued after your warning:\n\n${aclEvidence(r)}\n\nYour account is suspended for ${hours} hours. Your nation is protected from attack during that time and nothing has been taken.\n\n${strike >= 2 ? 'This is your second suspension. If it happens again your account will be locked until an admin reviews it.' : 'If it happens again the suspension will be 72 hours.'}\n\nIf this is a mistake, reply to the Helpdesk and an admin will look at it.`);
  try { sendTo(uid, 'jail', { msg: suspMsg(h.jail) }); } catch (e) {}
  flag(uid, `Suspended ${hours} hours automatically (strike ${strike}): script signs continued after a warning`); audit('Anti-cheat', 'Suspended player automatically', nm, `${hours} hours, strike ${strike}`);
  S.fairlog.unshift({ t: now, action: 'Anti-cheat suspended a player', target: null, detail: `${hours} hours for automated play, after a warning` }); S.fairlog = S.fairlog.slice(0, 3000);
  aclTell(`${nm} was suspended for ${hours} hours (strike ${strike}). Release them from Cheat watch if this is wrong.`); }
function aclRun() { if (S.config.acAuto === false || (S.chaos && S.chaos.on)) return; const now = Date.now(); let ch = false;
  for (const [u, a] of Object.entries(S.acl)) { a.strikes = (a.strikes || []).filter(t => now - t < ACL.memD * 864e5); if (!a.strikes.length && now - (a.warn || 0) > ACL.memD * 864e5) { delete S.acl[u]; ch = true; } }
  for (const [u, h] of Object.entries(S.hc || {})) if (h && h.jail && h.jail.until && now >= h.jail.until) hcJail(u); // finished suspensions end on their own
  const base = scriptCheck().filter(r => r.case.level === 'act' && !r.jail && !hcExempt(r.id) && !cleanPass(r.id) && S.users[r.id] && !S.users[r.id].banned);
  for (const r of base) { const uid = r.id, a = S.acl[uid]; hcJail(uid);
    if (!a || !a.warn) { S.acl[uid] = { warn: now, from: now, strikes: (a && a.strikes) || [] }; ch = true;
      aclMail(uid, 'Warning: signs of automated play', `Our anti-cheat system noticed patterns in how your account plays that look like a script, macro or auto-clicker:\n\n${aclEvidence(r)}\n\nAutomated play is not allowed: it is unfair to everyone who plays by hand. Nothing has been done to your account. If these signs continue, your account will be suspended for 24 hours automatically.\n\nIf you are not using any automation, reply to the Helpdesk and an admin will review it.`);
      flag(uid, 'Warned automatically: signs of automated play'); audit('Anti-cheat', 'Warned player automatically', nationName(uid), (r.case.strong || []).join('; ').slice(0, 300)); aclTell(`${nationName(uid)} was sent an automatic warning (${r.case.conf.toLowerCase()} evidence). Mark them "Not cheating" on Cheat watch to stop the ladder for 7 days.`); continue; }
    if (now - a.from < ACL.graceH * HOUR) continue; // give them time to read the warning and stop
    const again = scriptCheck({ [uid]: a.from }).find(x => x.id === uid); if (!again || again.case.level !== 'act') continue; // judged only on what they did since the warning or the last suspension
    const k = a.strikes.length + 1; a.strikes.push(now); a.from = now; ch = true;
    if (k >= 3) { autoJail(uid, 'kept playing with a script after a warning and two suspensions', true, true); aclMail(uid, 'Account locked for review', 'The signs of automated play continued after two suspensions. Your account is locked until an admin reviews it. Your nation is safe. You can message the Helpdesk.'); aclTell(`${nationName(uid)} was locked in cheat jail after a warning and two suspensions. It needs your review.`); }
    else aclSuspend(uid, k === 1 ? ACL.s1H : ACL.s2H, again, k); }
  if (ch) persist(); }
setInterval(() => { try { aclRun(); } catch (e) { logErr('aclRun: ' + (e.stack || e.message)); } }, ACL.everyMin * 60e3).unref(); setTimeout(() => { try { aclRun(); } catch (e) { logErr('aclRun: ' + (e.stack || e.message)); } }, 45e3).unref();
const CLEAN_H = 168; // hours (7 days) a "Not cheating" decision protects a player: green on Cheat watch, and no automatic warnings, suspensions or jail except on hard proof
const cleanPass = uid => { const r = (S.cheatReview || {})[uid]; return !!(r && r.d === 'clean' && Date.now() - r.t < CLEAN_H * HOUR); };
function scriptCheck(since) { // since: optional { uid: time } to judge a player only on what they did after that time (used after a warning)
  const now = Date.now(), from0 = now - 48 * HOUR, out = [], sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); }, med = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };
  for (const [uid, s] of Object.entries(S.botsig)) {
    const u = S.users[uid]; if (!u) continue; const from = Math.max(from0, (since && since[uid]) || 0); const L = (s.a || []).filter(x => x[0] >= from); if (L.length < 10) continue;
    const why = []; let score = 0;
    // 1. reaction time: how soon after an operation was ready it was run (only when they were around: within 10 minutes)
    const D = L.filter(x => x[2] >= 0 && x[2] <= 10 * 60e3).map(x => x[2]), fast = D.filter(d => d < 1500).length, fp = D.length ? fast / D.length : 0;
    if (D.length >= 15) { if (fp >= .8) score += 3; else if (fp >= .5) score += 2; else if (fp >= .25) score += 1;
      if (fp >= .25) why.push(`Ran operations within 1.5 seconds of them becoming ready ${Math.round(fp * 100)}% of the time (${fast} of ${D.length}; a typical delay of ${(med(D) / 1000).toFixed(1)} s)`); }
    const quick = D.filter(d => d < 15000); if (quick.length >= 15 && sd(quick) < 400) { score += 2; why.push(`Almost exactly the same reaction time every time (${(med(quick) / 1000).toFixed(2)} s, varying by only ${Math.round(sd(quick))} ms); people vary by seconds`); }
    // 2. the same operation at a perfectly regular rhythm
    const byK = {}; for (const x of L) (byK[x[1]] = byK[x[1]] || []).push(x[0]);
    for (const [k, ts] of Object.entries(byK)) { if (ts.length < 10) continue; const iv = []; for (let i = 1; i < ts.length; i++) iv.push(ts[i] - ts[i - 1]); const m = iv.reduce((a, b) => a + b, 0) / iv.length; if (m > 0 && sd(iv) / m < .04) { score += 2; why.push(`Ran "${k}" ${ts.length} times at an almost perfectly even rhythm (every ${m < 60e3 ? (m / 1000).toFixed(1) + ' s' : (m / 60e3).toFixed(1) + ' min'})`); break; } }
    // 3. no game page open, or a hidden tab
    const off = L.filter(x => !x[4]).length, hid = L.filter(x => x[3] === 'h').length;
    if (off / L.length >= .3) { score += 3; why.push(`${Math.round(off / L.length * 100)}% of actions were sent with no game page open (straight to the server)`); }
    if (hid / L.length >= .3) { score += 2; why.push(`${Math.round(hid / L.length * 100)}% of actions came from a hidden browser tab (a person can't click a tab they can't see)`); }
    // 4. no sleep
    const span = L[L.length - 1][0] - L[0][0]; let gap = 0; for (let i = 1; i < L.length; i++) gap = Math.max(gap, L[i][0] - L[i - 1][0]); gap = Math.max(gap, now - L[L.length - 1][0] < HOUR ? 0 : 0);
    const hrs = new Set(L.map(x => Math.floor(x[0] / HOUR))).size;
    if (span >= 30 * HOUR && gap < 3 * HOUR) { score += 2; why.push(`No break longer than ${(gap / HOUR).toFixed(1)} hours in ${Math.round(span / HOUR)} hours of play (active in ${hrs} different hours)`); }
    // 6. no real person behind the action: no real mouse, finger or keyboard (only pages updated after this check was added send these signs)
    const H = L.filter(x => x[5] && x[5] !== 'x'), uC = H.filter(x => x[5] === 'u').length, nC = H.filter(x => x[5] === 'n' && x[4]).length, idle = H.filter(x => x[6] >= 120).length;
    if (H.length >= 10) {
      if (uC / H.length >= .2) { score += 4; why.push(`${Math.round(uC / H.length * 100)}% of actions came from buttons pressed by code, not a real mouse, finger or keyboard`); }
      if (nC / H.length >= .3) { score += 3; why.push(`${Math.round(nC / H.length * 100)}% of actions were sent by code without any button being pressed`); }
      if (idle / H.length >= .3) { score += 3; why.push(`${Math.round(idle / H.length * 100)}% of actions happened after 2+ minutes without any mouse, touch or keyboard use`); }
    }
    // 7. always on time: ran within 10 seconds of being ready nearly every time, and never slower than a short limit
    const D10 = D.filter(d => d <= 10000).length, srt = D.slice().sort((a, b) => a - b), p95 = srt.length ? srt[Math.floor(srt.length * .95)] : 0;
    if (D.length >= 30 && D10 / D.length >= .85) { score += 2; why.push(`Ran operations within 10 seconds of them becoming ready ${Math.round(D10 / D.length * 100)}% of the time (${D10} of ${D.length}); people get distracted`); }
    if (D.length >= 40 && p95 <= 15000) { score += 1; why.push(`95% of reactions were under ${Math.max(1, Math.round(p95 / 1000))} seconds over ${D.length} operations: never slow, never distracted`); }
    // 8. never missing a cycle: the same operation run every time it came ready, for hours on end
    let streak = { h: 0, k: '' };
    for (const [k, ts] of Object.entries(byK)) { const rows = L.filter(x => x[1] === k); for (let i = 0, st = 0; i < rows.length; i++) { const cd = rows[i][7] || 0; if (!cd) { st = i + 1; continue; } const nx = rows[i + 1]; if (nx && nx[0] - rows[i][0] <= cd * 1.25 + 30e3) continue; const dur = rows[i][0] - rows[st][0]; if (dur > streak.h && i - st + 1 >= 12) streak = { h: dur, k, n: i - st + 1 }; st = i + 1; } }
    if (streak.n < 12) streak = { h: 0, k: '', n: streak.n }; // a long-cooldown operation run on time two or three times in a row proves nothing
    if (streak.h >= 6 * HOUR) { score += 3; why.push(`Ran "${streak.k}" every time it was ready for ${(streak.h / HOUR).toFixed(1)} hours straight (${streak.n} times in a row)`); }
    else if (streak.h >= 3 * HOUR) { score += 2; why.push(`Ran "${streak.k}" every time it was ready for ${(streak.h / HOUR).toFixed(1)} hours straight (${streak.n} times in a row)`); }
    // 9. one long session with no real breaks
    let sess = 0, run0 = L[0][0]; for (let i = 1; i <= L.length; i++) { if (i === L.length || L[i][0] - L[i - 1][0] > 20 * 60e3) { sess = Math.max(sess, L[i - 1][0] - run0); if (i < L.length) run0 = L[i][0]; } }
    if (sess >= 8 * HOUR) { score += 1; why.push(`Played ${(sess / HOUR).toFixed(1)} hours in one go without a break of 20 minutes`); }
    // 10-12. auto-clickers press the real mouse button, so the browser trusts the click; they give themselves away by
    // clicking the exact same pixel every time, never moving the mouse between clicks, and holding the button for almost no time
    const seen = new Set(), CL = []; for (const x of L) { const q = x[8]; if (!q || q[4] === 'k' || seen.has(q[5])) continue; seen.add(q[5]); CL.push(q); } // one entry per click (Run all sends many actions from one click)
    const MC = CL.filter(q => q[4] === 'm'), spots = {}; for (const q of CL) { const k = q[0] + ',' + q[1]; spots[k] = (spots[k] || 0) + 1; }
    const top = Object.entries(spots).sort((a, b) => b[1] - a[1])[0], same = top ? top[1] / CL.length : 0;
    const still = MC.length ? MC.filter(q => q[3] === 0).length / MC.length : 0, timed = CL.filter(q => q[2] >= 0), quickP = timed.length ? timed.filter(q => q[2] <= 15).length / timed.length : 0, medP = timed.length ? med(timed.map(q => q[2])) : null;
    if (CL.length >= 12 && same >= .6) { score += 3; why.push(`${Math.round(same * 100)}% of clicks (${top[1]} of ${CL.length}) landed on exactly the same pixel; a hand is never that precise`); }
    if (MC.length >= 12 && still >= .7) { score += 2; why.push(`The mouse didn't move at all before ${Math.round(still * 100)}% of mouse clicks (${MC.filter(q => q[3] === 0).length} of ${MC.length}): the cursor stays parked while something clicks`); }
    if (timed.length >= 12 && quickP >= .6) { score += 3; why.push(`The button was held down for 15 milliseconds or less on ${Math.round(quickP * 100)}% of clicks (typical ${medP} ms); people hold a click for about 60 to 150 ms`); }
    // 13. the human check: failed it, kept tapping the wrong shape, or solved it too fast / without moving the mouse / with a click made by code
    const hs = hcSummary(uid, from); if (hs) {
      if (hs.fail) { score += Math.min(6, hs.fail * 3); why.push(`Failed the human check ${hs.fail} time${hs.fail > 1 ? 's' : ''} (three wrong shapes in a row)`); }
      else if (hs.miss >= 3) { score += 1; why.push(`Tapped the wrong shape ${hs.miss} times on human checks`); }
      const oddShare = hs.odd / Math.max(1, (hs.pass || 0) + hs.odd); hs.oddReal = hs.odd >= 2 && oddShare >= .4; // the right shape is sometimes already under the cursor (about 1 in 6), so a few odd passes among many normal ones are luck
      if (hs.oddReal) { score += 2; why.push(`Passed ${hs.odd} human checks in a way a person rarely does (instantly, without moving the mouse, or with a click made by code)`); }
      if (hs.expired >= 2) { score += 1; why.push(`Left ${hs.expired} human checks unanswered for over 10 minutes`); }
    }
    // 5. the existing speed flag
    const sf = (S.flags || []).filter(f => f.uid === uid && f.t >= from && /faster than a person/.test(f.r)).length; if (sf) { score += Math.min(2, sf); why.push(`Flagged ${sf} time${sf > 1 ? 's' : ''} for sending actions faster than a person can click`); }
    const n = S.docs['nations/' + uid];
    out.push({ id: uid, name: u.name, nation: n ? n.name : '', acts: L.length, react: D.length ? { n: D.length, fastPct: Math.round(fp * 100), med: Math.round(med(D)) } : null, offPct: Math.round(off / L.length * 100), hidPct: Math.round(hid / L.length * 100), hrs, gapH: Math.round(gap / HOUR * 10) / 10, real: H.length ? Math.round((H.length - uC - nC) / H.length * 100) : null, onTime: D.length ? Math.round(D10 / D.length * 100) : null, streakH: Math.round(streak.h / HOUR * 10) / 10, streakN: streak.n || 0, clicks: CL.length, samePct: CL.length >= 5 ? Math.round(same * 100) : null, stillPct: MC.length >= 5 ? Math.round(still * 100) : null, pressMs: timed.length >= 5 ? medP : null, net: netWarn(uid), hc: hs, jail: ((S.hc || {})[uid] || {}).jail || null, hourly: (() => { const H = new Array(48).fill(0); for (const x of L) { const i = Math.floor((x[0] - from0) / HOUR); if (i >= 0 && i < 48) H[i]++; } return H; })(), review: (S.cheatReview || {})[uid] || null, score, verdict: score >= 6 ? 'red' : score >= 3 ? 'amber' : 'ok', why });
  }
  for (const r of out) { r.case = caseFile(r); { const a = (S.acl || {})[r.id]; if (a) r.acl = { warn: a.warn || 0, strikes: (a.strikes || []).length, until: (r.jail && r.jail.until) || 0 }; }
    // you marked them "Not cheating": they stay green for 24 hours (unless locked in cheat jail), then are judged normally again
    const rv = r.review; if (rv && rv.d === 'clean' && now - rv.t < CLEAN_H * HOUR && !r.jail) { r.okUntil = rv.t + CLEAN_H * HOUR; r.verdict = 'ok'; r.case = { ...r.case, level: 'clear', tone: 'green', conf: 'None', action: `You marked them as not cheating, so they are protected for 7 days: they stay green and get no automatic warnings or suspensions (only hard proof, like a human check answered by code, can still jail them). After that they are judged normally again.` }; } }
  return out.sort((a, b) => (a.okUntil ? 1 : 0) - (b.okUntil ? 1 : 0) || b.score - a.score || b.acts - a.acts);
}
// turns one player's numbers into a decision: how worried to be, how sure, what to do, and evidence worded so it can be shown to them
function caseFile(r) {
  const strong = [], ev = [];
  const hc = r.hc || {};
  if (r.jail) strong.push('locked in cheat jail after five wrong answers in a row on the human check');
  if (hc.fail) strong.push(`failed the human check ${hc.fail} time${hc.fail > 1 ? 's' : ''}`);
  if (hc.oddReal) strong.push(`passed ${hc.odd} of ${(hc.pass || 0) + hc.odd} human checks in a way a person rarely does (instantly, with no mouse movement, or with a click made by code)`);
  if (r.samePct != null && r.samePct >= 60 && r.stillPct != null && r.stillPct >= 70) strong.push(`an auto-clicker pattern: ${r.samePct}% of clicks on the exact same pixel with the mouse not moving ${r.stillPct}% of the time`);
  else if (r.pressMs != null && r.pressMs <= 15) strong.push(`clicks held for only ${r.pressMs} ms (people hold a click 60–150 ms)`);
  if (r.real != null && r.real < 70) strong.push(`only ${r.real}% of actions came from a real click; the rest were sent by code`);
  if (r.streakH >= 6 && (r.streakN || 0) >= 20) strong.push(`ran the same operation every time it was ready for ${r.streakH} hours straight`);
  for (const w of r.why) ev.push(w);
  const n = strong.length, net = (r.net || []).length;
  let level, conf, action, tone;
  if (r.jail) { level = 'act'; conf = n >= 2 ? 'Strong' : 'Moderate'; action = n >= 2 ? 'Keep them locked. The jail plus other script signs make a strong case. Message them with the evidence, then suspend them for 72 hours or ban them for the rest of the season if they have been warned before.' : 'Open their human-check log first. If their taps were slow (a few seconds each) and the mouse moved normally, they were probably just clumsy: release them. If the answers were instant or made by code, keep them locked and message them with the evidence.'; tone = 'red'; }
  else if (r.verdict === 'red' && n >= 2) { level = 'act'; conf = 'Strong'; action = 'Suspend them for 24–72 hours and take back what they gained while scripting (resources, money). Send them the evidence below. If it happens again, ban them for the season.'; tone = 'red'; }
  else if (r.verdict === 'red') { level = 'act'; conf = 'Moderate'; action = 'Send a private warning with the evidence below and give them a chance to explain. They already get the human check twice as often. If the pattern continues over the next day, suspend them for 24 hours.'; tone = 'red'; }
  else if (r.verdict === 'amber') { level = 'watch'; conf = 'Weak'; action = 'Do not punish yet. One sign alone can be innocent (a fast player, a mouse resting on a button). Check again in 24 hours; if more signs appear, send a warning.'; tone = 'amber'; }
  else { level = 'clear'; conf = n ? 'Weak' : 'None'; action = 'No action needed: they play like a person.'; tone = 'green'; }
  if (net && level !== 'clear') action += ' They also share a network with another account: ask whether someone else in their home plays, and check whether the accounts send each other aid.';
  else if (net) { level = 'watch'; tone = 'amber'; conf = 'Weak'; action = 'No sign of a script, but they share a network with another account. Ask whether a family member or roommate plays; if the accounts trade aid, that is not allowed during a season.'; }
  return { level, tone, conf, action, strong, evidence: ev, net: r.net || [] };
}
// a light summary of one nation in each snapshot, for the admin timeline chart (cached; snapshots never change)
const snapCache = new Map(), provCount = n => new Set([...Object.keys(n.hexes || {}), String(n.cap)]).size;
// strikes from before the launch history existed: rebuild them from the ruins they left
if (!S.nukesBackfilled) {
  for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n && n.nuked && n.nuked.h != null && !S.nukes.some(x => x.t === n.nuked.t)) {
    const by = S.docs['nations/' + n.nuked.by]; S.nukes.push({ by: n.nuked.by, byName: n.nuked.byName, to: k.slice(8), toName: n.name, from: by ? by.cap : null, h: n.nuked.h, place: core.pname(n.nuked.h), retaliation: false, t: n.nuked.t });
  }
  S.nukes.sort((a, b) => b.t - a.t); S.nukesBackfilled = true;
}
function snapSummary(sn) {
  if (snapCache.has(sn.name)) return snapCache.get(sn.name);
  let out = null;
  try {
    const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(SNAP_DIR, sn.name)))); out = {};
    for (const [id, n] of Object.entries(st.nations || {})) out[id] = { name: n.name, cash: Math.round(n.cash || 0), debt: Math.round(n.debt || 0), prov: provCount(n), troops: n.troops || 0, ships: n.ships || 0, air: n.air || 0, pop: Math.round(n.pop || 0), ap: Math.round(n.approval || 0), st: Math.round(n.stability || 0), food: Math.round((n.res || {}).food || 0), oil: Math.round((n.res || {}).oil || 0), steel: Math.round((n.res || {}).steel || 0), goods: Math.round((n.res || {}).goods || 0) };
  } catch (e) { out = null; }
  snapCache.set(sn.name, out); if (snapCache.size > 200) snapCache.delete(snapCache.keys().next().value);
  return out;
}
function timeline(id) {
  const u = S.users[id], n = S.docs['nations/' + id], names = new Set([u && u.name, n && n.name].filter(Boolean)), ev = [];
  for (const a of S.actlog[id] || []) ev.push({ t: a.t, k: a.ok ? 'action' : 'refused', x: `${a.c}${a.v ? ' → ' + a.v : ''}${a.x ? ' (' + a.x + ')' : ''}${a.m ? ': ' + a.m : ''}` });
  for (const l of (n && n.log) || []) ev.push({ t: l.t, k: 'game', x: String(l.x) });
  for (const o of S.notes[id] || []) ev.push({ t: o.t, k: 'note', x: `[${o.kind}] ${o.text}` });
  for (const f of S.flags) if (f.uid === id) ev.push({ t: f.t, k: 'flag', x: f.r });
  for (const r of S.reports) if (r.about === id) ev.push({ t: r.t, k: 'report', x: `Reported by ${r.byName || '?'}: ${r.reason}` });
  for (const a of S.audit) if (a.target && names.has(a.target)) ev.push({ t: a.t, k: 'admin', x: `${a.by}: ${a.action}${a.detail ? ' — ' + a.detail : ''}` });
  for (const x of S.nukes) if (x.by === id || x.to === id) ev.push({ t: x.t, k: 'nuke', x: `${x.byName} ${x.retaliation ? 'retaliated against' : 'struck'} ${x.toName} at ${x.place}` });
  for (const m of (S.docs['chat/' + id] || {}).m || []) ev.push({ t: m.t, k: 'chat', x: String(m.x || '') });
  ev.sort((a, b) => b.t - a.t);
  // one point per hour from the rollback snapshots
  const snaps = listSnaps().filter(x => x.tag !== 'undo'), hist = []; let lastH = -1;
  for (const sn of snaps.slice().reverse()) { const hr = Math.floor(sn.t / HOUR); if (hr === lastH) continue; lastH = hr; const sm = snapSummary(sn); if (sm) hist.push({ t: sn.t, snap: sn.name, ...(sm[id] || { gone: true }) }); }
  if (n) hist.push({ t: Date.now(), now: true, cash: Math.round(n.cash || 0), debt: Math.round(n.debt || 0), prov: provCount(n), troops: n.troops || 0, ships: n.ships || 0, air: n.air || 0, pop: Math.round(n.pop || 0), ap: Math.round(n.approval || 0), st: Math.round(n.stability || 0) });
  return { events: ev.slice(0, 600), hist, snaps: snaps.map(x => ({ name: x.name, t: x.t })) };
}
// put one nation back the way it was in a snapshot without touching anyone else. Its relations, open deals, laws, wonders and
// warhead stay as they are now (those involve other nations); provinces another nation holds now are left with that nation.
const RESTORE_FIELDS = ['cash', 'pop', 'troops', 'ships', 'air', 'spies', 'xp', 'tech', 'train', 'infra', 'fort', 'tax', 'approval', 'stability', 'aggr', 'debt', 'unemp', 'infl', 'health', 'edu', 'morale', 'gdp', 'gdpHist', 'budget', 'cards', 'nextCard', 'cnt', 'laws', 'exped', 'mis', 'proj', 'gov', 'nextElection'];
function restoreNation(id, snapName, by) {
  const sn = listSnaps().find(x => x.name === snapName); if (!sn) throw Object.assign(new Error('That snapshot no longer exists.'), { status: 404 });
  const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(SNAP_DIR, sn.name)))), old = (st.nations || {})[id];
  if ((st.world || 'real') !== (S.fresh ? S.fresh.id : 'real')) throw Object.assign(new Error(S.fresh ? 'That snapshot is from the real world; this player\'s nation right now is their season nation.' : 'That snapshot is from the season world, not the real world.'), { status: 400 });
  if (!old) throw Object.assign(new Error('This player had no nation at that time.'), { status: 400 });
  const W = mkWorld(), cur = W.A[id], OWN = core.computeOwn(W.A), mine = h => !OWN[h] || OWN[h].u === id;
  if (cur && cur.created !== old.created) throw Object.assign(new Error(`They founded ${cur.name} after that time, so that is a different nation. To bring the old one back, reset their current nation first, then restore.`), { status: 400 });
  if (!cur && !mine(old.cap)) throw Object.assign(new Error(`Their old capital now belongs to ${W.A[OWN[old.cap].u].name}, so the nation cannot be brought back. Try an earlier snapshot or reset them.`), { status: 400 });
  takeSnap('undo');
  let kept = 0, skipped = 0; const hexes = {};
  for (const [h, v] of Object.entries(old.hexes || {})) { if (mine(h)) { hexes[h] = v; kept++; } else skipped++; }
  if (cur) for (const [h, v] of Object.entries(cur.hexes || {})) if (!(h in hexes)) hexes[h] = v; // never take away land they hold now
  let n;
  if (cur) { // offers made after the snapshot hold goods the snapshot's stockpiles still include: drop them without a refund
    const had = new Set((old.offOut || []).map(o => o.id));
    for (const o of [...(cur.offOut || [])]) if (!had.has(o.id)) { cur.offOut = cur.offOut.filter(x => x.id !== o.id); const t = W.A[o.to]; if (t) { t.offIn = (t.offIn || []).filter(x => x.id !== o.id); W.changed.add(o.to); } }
  }
  if (cur) { n = cur; for (const k of RESTORE_FIELDS) if (old[k] !== undefined) n[k] = JSON.parse(JSON.stringify(old[k])); n.res = { ...(old.res || {}) }; n.frozen = old.frozen || null; n.hexes = hexes; } // a freeze holds treasury money, so it goes back with the cash
  else {
    n = JSON.parse(JSON.stringify(old)); n.hexes = hexes; n.rel = {}; n.offOut = []; n.offIn = []; n.warhead = null;
    for (const [v, x] of Object.entries(W.A)) if (x.rel && x.rel[id]) { delete x.rel[id]; W.changed.add(v); } // a clean diplomatic slate: no leftover wars
    const held = new Set(); for (const x of Object.values(W.A)) for (const k of Object.keys(x.wonders || {})) held.add(k);
    for (const k of Object.keys(n.wonders || {})) if (held.has(k)) delete n.wonders[k];
    S.fallen = S.fallen.filter(f => !(f.id === id && f.t >= sn.t)); delete meta(id).fallen;
  }
  if (n.proj && core.wonderHolder(W, n.proj.k) && core.wonderHolder(W, n.proj.k) !== id) n.proj = null; // someone else finished that wonder since
  n.cd = {}; n.lastTick = Date.now(); W.A[id] = n; W.changed.add(id); W.OWN = core.computeOwn(W.A); commit(W);
  const when = new Date(sn.t).toLocaleString('en-US', { timeZone: 'America/Denver', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (!cur) sendTo(id, 'reload', { t: Date.now() });
  addNote(id, 'admin', `An administrator restored your nation to how it was at ${when} (Mountain time).`);
  audit(by, 'Restored nation from snapshot', (S.users[id] || {}).name, `${n.name} to ${when}${skipped ? `; ${skipped} province(s) now held by others were left with them` : ''}`);
  return { kept, skipped, revived: !cur };
}

// invite rewards: both players gain when an invited friend founds a nation (not for the same network, max 20 per inviter)
// Invite rewards. The new player gets a welcome bonus. The inviter is paid in two parts: some when the friend founds a nation,
// and most of it when the friend reaches Governor, so the reward is for bringing someone who actually plays. Never paid on a shared network.
const INVITE = { welcome: 25e6, found: 10, foundMin: 10e6, rank: 3, rankX: 40, rankMin: 50e6, max: 20 };
const rankIdx = xp => { let r = 0; for (let i = 0; i < WP.RANKS.length; i++) if ((xp || 0) >= WP.RANKS[i][0]) r = i; return r; };
const invitePay = (W, inv) => { const t = W.A[inv] ? core.taxIncome(W, inv) : 0; return { found: Math.round(Math.max(INVITE.foundMin, t * INVITE.found) / 1e5) * 1e5, rank: Math.round(Math.max(INVITE.rankMin, t * INVITE.rankX) / 1e5) * 1e5 }; };
function inviteReward(W, id) {
  const u = S.users[id]; if (!u || !u.ref || u.refDone) return; u.refDone = true; const inv = u.ref, im = meta(inv);
  if (sharesNetwork(id, inv)) { flag(id, `Invited by ${(S.users[inv] || {}).name} from the same network — no invite reward given`); return; }
  if ((im.invites || 0) >= INVITE.max || !W.A[id]) return;
  core.finSync(W, W.A[id]); W.A[id].cash += INVITE.welcome; core.finSync(W, W.A[id], 'rewards'); addNote(id, 'economy', `Welcome bonus: ${WP.moneyS(INVITE.welcome)} for joining through ${S.docs['nations/' + inv] ? pubName(inv) : 'a friend'}'s invite.`);
  im.invites = (im.invites || 0) + 1; u.refPaid = true;
  if (W.A[inv]) { const amt = invitePay(W, inv).found; core.finSync(W, W.A[inv]); W.A[inv].cash += amt; core.finSync(W, W.A[inv], 'rewards'); W.changed.add(inv); addNote(inv, 'economy', `A new leader joined through your invite and founded ${W.A[id].name}. You received ${WP.moneyS(amt)}. A bigger bonus follows when they reach ${WP.RANKS[INVITE.rank][1]}.`); }
}
function inviteRank(W, id) { // second part: the invited player has reached Governor
  const u = S.users[id]; if (!u || !u.ref || !u.refPaid || u.refRank || !W.A[id] || rankIdx(W.A[id].xp) < INVITE.rank) return; u.refRank = true; const inv = u.ref;
  if (!W.A[inv] || sharesNetwork(id, inv)) return; const amt = invitePay(W, inv).rank; core.finSync(W, W.A[inv]); W.A[inv].cash += amt; core.finSync(W, W.A[inv], 'rewards'); W.changed.add(inv);
  addNote(inv, 'economy', `${W.A[id].name}, who joined through your invite, reached ${WP.RANKS[INVITE.rank][1]}. You received ${WP.moneyS(amt)}.`); persist();
}
// ---------- admin ----------
function analytics() {
  const days = []; for (let i = 13; i >= 0; i--) { const d = today(Date.now() - i * 864e5); const s = S.stats[d] || {}; days.push({ d, active: (s.active || []).length, signups: s.signups || 0, votes: s.votes || 0, cmds: s.cmds || 0, chat: s.chat || 0, mail: s.mail || 0, nations: s.nations || 0 }); }
  // day-1 retention: of the people who signed up on a day, how many came back the next day
  const ret = []; for (let i = 13; i >= 1; i--) { const d = today(Date.now() - i * 864e5), nx = today(Date.now() - (i - 1) * 864e5); const cohort = Object.entries(S.users).filter(([, u]) => u.created && today(u.created) === d).map(([id]) => id); const back = cohort.filter(id => ((S.stats[nx] || {}).active || []).includes(id)).length; ret.push({ d, cohort: cohort.length, back }); }
  const totalC = ret.reduce((a, r) => a + r.cohort, 0), totalB = ret.reduce((a, r) => a + r.back, 0);
  return { days, ret, d1: totalC ? Math.round(totalB / totalC * 100) : null };
}
function backups() { try { return fs.readdirSync(BACKUP_DIR).filter(f => /\.json$/.test(f)).sort().reverse().map(f => ({ name: f, size: fs.statSync(path.join(BACKUP_DIR, f)).size })); } catch (e) { return []; } }
function bossPanel(W) {
  const now = Date.now(), ids = Object.keys(W.A), hum = ids.filter(k => !BOTS.isBot(k)), id = ids.find(k => BOTS.isBot(k) && W.A[k].ai && W.A[k].ai.boss);
  const topPow = hum.length ? Math.max(...hum.map(h => core.power(W, h))) : 0, br = bossBreatherH();
  const out = { settings: { ...BOTS.BOSS_DEF, ...(S.config.boss || {}), breatherH: br }, auto: S.config.aiBoss !== false, pause: (S.bossFell || 0) + br * HOUR > now ? S.bossFell + br * HOUR : 0, fell: S.bossFell || 0, topPow: Math.round(topPow), ranks: WP.RANKS.map(r => r[1]),
    candidates: ids.filter(k => BOTS.isBot(k)).map(k => ({ id: k, name: W.A[k].name, p: (BOTS.PERS[W.A[k].ai.p] || {}).n || '', score: core.score(W, k) })).sort((a, b) => b.score - a.score),
    targets: ids.filter(k => k !== id).map(k => ({ id: k, name: W.A[k].name, ai: BOTS.isBot(k), score: core.score(W, k), war: id ? core.atWar(W, id, k) : false })).sort((a, b) => b.score - a.score) };
  if (id) { const n = W.A[id], foes = core.wars(W, id);
    out.boss = { id, name: n.name, color: n.color, p: (BOTS.PERS[n.ai.p] || {}).n || '', power: Math.round(core.power(W, id)), score: core.score(W, id), provinces: core.hexesOf(W, id).length, cash: Math.round(n.cash), troops: n.troops, air: n.air || 0, ships: n.ships || 0, fort: n.fort || 0, tech: n.tech || 0, rank: core.rankOf(n.xp),
      aggr: Math.round(n.aggr || 0), rogue: core.rogue(W, n), nuke: !!n.nuke, warhead: n.warhead ? (core.warheadReady(W, n) ? 'ready' : 'building') : '', isolated: !!n.ai.isolated, missiles: core.maxMissiles(n),
      wars: foes.map(v => ({ id: v, name: (W.A[v] || {}).name, ai: BOTS.isBot(v), since: core.warSince(W, id, v) })), log: (n.log || []).slice(0, 25), cd: Object.fromEntries(Object.entries(n.cd || {}).filter(([, t]) => t > now)), regroup: n.regroup > now ? n.regroup : 0 }; }
  return out;
}
function overview() {
  const now = Date.now();
  const nations = {}; for (const [k, d] of Object.entries(S.docs)) if (k.startsWith('nations/')) nations[k.slice(8)] = d;
  const W = core.world(Object.fromEntries(Object.entries(nations).map(([k, v]) => [k, core.normalize(v)])), effCfg(), now, S.event, S.council, S.blocs, S.crisis, extW());
  const online = Object.entries(S.docs).filter(([k, d]) => k.startsWith('online/') && !d.ai && !d.test && now - (d.t || 0) < 5 * 60e3).length;
  let reqs5 = 0; const m = Math.floor(now / 60000); for (let i = 0; i < 5; i++) reqs5 += health.reqs.get(m - i) || 0;
  const flagCount = {}, OG0 = ownerGroup(); for (const f of S.flags) if (!(OG0.has(f.uid) && /same network|second account|same connection/i.test(f.r || ''))) flagCount[f.uid] = (flagCount[f.uid] || 0) + 1;
  const byIp = {}; for (const [id, mt] of Object.entries(S.meta)) if (S.users[id]) for (const ip of mt.ips || []) (byIp[ip] = byIp[ip] || []).push(id);
  const OG = ownerGroup(); const shared = Object.entries(byIp).map(([ip, ids]) => [ip, ids.filter(x => !OG.has(x))]).filter(([, ids]) => ids.length > 1).map(([ip, ids]) => ({ ip, ids }));
  const players = Object.entries(S.users).map(([id, u]) => {
    const n = nations[id], mt = S.meta[id] || {};
    return { id, name: u.name, email: u.email, guest: !!u.guest, invitedBy: u.ref ? (S.users[u.ref] || {}).name || null : null, admin: !!u.admin, banned: !!u.banned, mutedUntil: u.mutedUntil || 0, created: u.created, lastSeen: mt.lastSeen || 0, ips: mt.ips || [], flags: flagCount[id] || 0, push: (S.push[id] || []).length,
      nation: n ? { name: n.name, color: n.color, gov: n.gov, xp: n.xp, rank: core.rankOf(n.xp), cash: n.cash, pop: n.pop, troops: n.troops, provinces: core.hexesOf(W, id).length, tech: n.tech, approval: n.approval, stability: n.stability, aggr: n.aggr, created: n.created, score: core.score(W, id), gdp: n.gdp, debt: n.debt } : null,
      shared: shared.some(s => s.ids.includes(id)) };
  });
  const bots = Object.entries(nations).filter(([id]) => BOTS.isBot(id)).map(([id, n]) => ({ id, name: n.name, color: n.color, p: (BOTS.PERS[(n.ai || {}).p] || {}).n || '?', rank: core.rankOf(n.xp), provinces: core.hexesOf(W, id).length, troops: n.troops, score: core.score(W, id), wars: core.wars(W, id).map(v => (nations[v] || {}).name) }));
  const volume = process.env.RAILWAY_VOLUME_MOUNT_PATH || null;
  let dataBytes = 0; try { dataBytes = fs.statSync(FILE).size; } catch (e) {}
  /* Dec 12 (owner): the latest world news across all nations, newest first, for the dashboard's live feed */
  const feed = []; for (const [id, n] of Object.entries(nations)) for (const e of (n.out || [])) if (e && e.type === 'news' && e.t > now - 48 * HOUR && typeof e.x === 'string') feed.push({ t: e.t, x: e.x.slice(0, 220), u: id }); feed.sort((a, b) => b.t - a.t);
  const extra = { feed: feed.slice(0, 40), hist: health.hist.slice(-288), notes: S.adminNotes || { text: '', t: 0 }, nudged: Object.fromEntries(Object.entries(S.meta).filter(([, m]) => m && m.nudgeT).map(([u, m]) => [u, m.nudgeT])), vac: Object.fromEntries(Object.entries(nations).filter(([, n]) => n && n.vac > now).map(([u, n]) => [u, n.vac])) };
  return {
    ...extra,
    health: { uptime: now - START, memoryMB: Math.round(process.memoryUsage().rss / 1048576), heapMB: Math.round(process.memoryUsage().heapUsed / 1048576), dataBytes, lastSave: health.lastSave, loopMs: health.loopMs, saveMs: health.saveMs, saveError: health.saveError, dataDir: DATA_DIR,
      onVolume: volume ? path.resolve(DATA_DIR).startsWith(path.resolve(volume)) : null, volume, streams: clients.size, online, reqs5, cmds: health.cmds, pushes: health.pushes, errors24: health.errors.filter(e => now - e.t < 864e5).length,
      node: process.version, load: os.loadavg()[0], accounts: Object.keys(S.users).length, nations: Object.keys(nations).length, sessions: Object.keys(S.sessions).length, scenarios: SCENARIOS.length, lastBackup: S.lastBackupT || (S.lastBackup ? Date.parse(S.lastBackup + 'T09:00:00Z') : null), pushSubs: Object.values(S.push).reduce((a, s) => a + s.length, 0) },
    players, bots, botTarget: botTarget(W), bossPanel: bossPanel(W), monPanel: (() => { const seen = new Set(); for (const c of clients) if (c.uid) seen.add(c.uid); return [...seen].filter(u => W.A[u]).map(u => [u, W.A[u].name]).sort((x, y) => x[1].localeCompare(y[1])); })(), pirPanel: { on: S.config.pirates !== false, next: S.nextPir || 0, list: (S.pirates || []).map(p => { const o = core.owner(W, p.h); return { id: p.id, lv: p.lv, where: core.pname(p.h), shore: o && W.A[o] ? W.A[o].name : null, until: p.until, hoard: p.hoard || 0 }; }), coasts: Object.entries(W.A).filter(([u, n]) => n && !n.ai && n.cap != null && core.hasCoast(W, u)).map(([u, n]) => [u, n.name]).sort((a, b) => a[1].localeCompare(b[1])) }, gamesPanel: { games: S.games, hist: S.gamesHist.slice(0, 10), cfg: gamesCfg(), next: S.nextGames }, campPanel: { cfg: campCfg(), now: S.camps.length, next: S.nextCamp || 0, lv: S.camps.reduce((o, c) => (o[c.lv] = (o[c.lv] || 0) + 1, o), {}) }, disPanel: { list: S.dis.slice(0, 15), cfg: disCfg(), next: S.nextDis }, crisisPanel: { crisis: S.crisis, hist: S.crisisHist.slice(0, 15), cfg: crisisCfg(), next: S.nextCrisis, types: Object.fromEntries(Object.entries(WP.CRISES).map(([k, v]) => [k, { n: v.n, ic: v.ic, d: v.d }])), goals: Object.fromEntries(Object.keys(WP.CRISIS.diff).map(d => [d, core.crisisGoal(W, d)])), names: Object.fromEntries(Object.entries(W.A).map(([k, v]) => [k, v.name])) }, blocsAdmin: Object.values(S.blocs).map(b => ({ id: b.id, name: b.name, tag: b.tag, members: (b.members || []).map(m => (W.A[m] || {}).name || m), leader: (W.A[b.leader] || {}).name || '', bank: b.bank || 0, done: Object.keys(b.done || {}).length, created: b.created })), flags: S.flags.filter(f => !(OG.has(f.uid) && /same network|second account|same connection/i.test(f.r || ''))).slice(0, 300), audit: S.audit.slice(0, 200), errors: health.errors.slice(0, 50), shared, config: S.config, nukes: S.nukes.slice(0, 50), resNames: Object.fromEntries(Object.entries(WP.RESOLUTIONS).map(([k, r]) => [k, r.n])),
    analytics: analytics(), reports: S.reports.slice(0, 100), bugs: S.bugs.filter(x => x.kind !== 'idea').slice(0, 100), ideas: S.bugs.filter(x => x.kind === 'idea').slice(0, 150), schedule: S.schedule, boosts: BOOSTS, backups: backups(), snaps: listSnaps().map(({ name, t, tag }) => ({ name, t, tag, label: tag === 'manual' ? ((S.snapLabels || {})[name] || '') : undefined })), alerts: { cfg: alertCfg(), log: (S.alertLog || []).slice(0, 15), push: Object.entries(S.users).filter(([, u]) => u && u.admin).some(([id]) => (S.push[id] || []).length > 0), mail: !!process.env.RESEND_API_KEY }, usage: usageView(), event: S.event, nextEvent: S.nextEvent, events: Object.fromEntries(Object.entries(WP.EVENTS).map(([k, e]) => [k, e.n])), council: councilView(), war: warRoom(W, nations)
  };
}
// the admin's war room: every war, who started it, aggression, strikes, fires, pacts
function warRoom(W, nations) {
  const now = Date.now(), nm = id => (nations[id] || {}).name || (S.users[id] || {}).name || '?', seen = new Set(), wars = [];
  for (const id of Object.keys(nations)) for (const v of core.wars(W, id)) {
    const key = [id, v].sort().join('|'); if (seen.has(key)) continue; seen.add(key);
    const ra = ((nations[id] || {}).rel || {})[v] || {}, rb = ((nations[v] || {}).rel || {})[id] || {}, since = Math.max(ra.war || 0, rb.war || 0), by = (ra.war || 0) >= (rb.war || 0) ? id : v, other = by === id ? v : id;
    const hits = k => (nations[k] && nations[k].out || []).filter(e => e.type === 'battle' && e.to === (k === by ? other : by) && now - e.t < 864e5).length;
    wars.push({ by, byName: nm(by), byAI: BOTS.isBot(by), vs: other, vsName: nm(other), vsAI: BOTS.isBot(other), since, aggrBy: Math.round((nations[by] || {}).aggr || 0), aggrVs: Math.round((nations[other] || {}).aggr || 0), battlesBy: hits(by), battlesVs: hits(other), pact: !!(ra.def || rb.def), offer: [id, v].filter(x => ((((nations[x] || {}).rel || {})[x === id ? v : id] || {}).peace || 0) > since) });
  }
  wars.sort((a, b) => b.since - a.since);
  const hot = Object.entries(nations).filter(([, n]) => (n.aggr || 0) >= 20).map(([id, n]) => ({ id, name: n.name, ai: BOTS.isBot(id), boss: !!(n.ai && n.ai.boss), aggr: Math.round(n.aggr), sanctioned: core.sanctioned(n), rogue: core.rogue(W, n), wars: core.wars(W, id).length })).sort((a, b) => b.aggr - a.aggr);
  const boss = Object.entries(nations).find(([, n]) => n.ai && n.ai.boss);
  return { wars, hot, ntests: S.ntests.slice(0, 20), strikes: S.strikeLog.slice(0, 150), fires: burnList().length, pacts: (S.council.pacts || []).filter(x => x.until > now).map(x => ({ scope: x.scope, until: x.until, members: x.members.map(nm) })), bossPause: !boss && (S.bossFell || 0) + bossBreatherH() * HOUR > now ? (S.bossFell + bossBreatherH() * HOUR) : 0, boss: boss ? { id: boss[0], name: boss[1].name, aggr: Math.round(boss[1].aggr || 0), provinces: core.hexesOf(W, boss[0]).length } : null };
}
const NUM_FIELDS = ['cash', 'pop', 'troops', 'ships', 'air', 'spies', 'xp', 'tech', 'train', 'infra', 'fort', 'tax', 'approval', 'stability', 'aggr', 'debt', 'unemp', 'infl'];
async function adminRoute(p, req, res, me) {
  if (!isStaff(me)) return send(res, 403, { error: 'Admins only.' });
  // the owner burns money from their own treasury, to help the economy (owner only, never a co-admin, never another nation)
  if (p === '/api/admin/mail') { if (!me.admin) { if (!(me.coadmin && req.method === 'GET')) return send(res, 403, { error: 'Only the owner can do that.' }); res._co = 1; /* a co-admin may look, never change */ } const st = () => ({ connected: mailOn(), from: MAIL_FROM(), site: SITE(), optedIn: seasonMailers().length, withEmail: Object.values(S.users).filter(x => x && !x.guest && x.email).length, asked: Object.keys(S.users).filter(u => prefsOf(u).seasonMail !== undefined).length, log: S.mailLog.slice(0, 8), busy: mailBusy });
    if (req.method === 'GET') return send(res, 200, st()); const b = await readBody(req, 12000);
    if (b && (b.op === 'send' || b.op === 'preview')) { if (!mailOn()) return send(res, 400, { error: 'No email key yet: add RESEND_API_KEY in the server settings (Railway → Variables) first.' });
      const subj = String(b.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120), body = String(b.body || '').replace(/\r/g, '').trim().slice(0, 5000); if (subj.length < 3) return send(res, 400, { error: 'Write a subject first.' }); if (body.length < 5) return send(res, 400, { error: 'Write a message first.' });
      const lines = body.split(/\n\s*\n/).map(x => x.replace(/\n/g, ' ').trim()).filter(Boolean).slice(0, 40);
      if (b.op === 'preview') { const to = (S.users[me.id] || {}).email; if (!to) return send(res, 400, { error: 'Your account has no email address.' }); const un = `${SITE()}/unsub?u=${encodeURIComponent(me.id)}&k=${unsubKey(me.id)}`;
        try { await sendMail(to, '[Preview] World Powers: ' + subj, mailHtml(subj, lines, { url: SITE() + '/play', label: 'Play World Powers' }, un), `${subj}\n\n${lines.join('\n\n')}\n\nPlay: ${SITE()}/play\nUnsubscribe: ${un}`, un); return send(res, 200, { ok: true, msg: 'Preview sent to your own address. Check your inbox.', ...st() }); } catch (e) { return send(res, 400, { error: e.message }); } }
      if (mailBusy) return send(res, 400, { error: 'An email is still being sent. Wait a minute and try again.' }); const n = seasonMailers().length; if (!n) return send(res, 400, { error: 'Nobody has said yes to game emails yet.' });
      audit(me.name, 'Game news email', `sent "${subj}" to ${n} players who opted in`); seasonEmails('World Powers: ' + subj, subj, lines).catch(e => logErr('Game news email: ' + (e.stack || e)));
      return send(res, 200, { ok: true, msg: `Sending to ${n} player${n === 1 ? '' : 's'}. It takes about ${Math.max(1, Math.ceil(n * 0.7))} seconds.`, ...st(), busy: true }); }
    if (b && b.op === 'test') { if (!mailOn()) return send(res, 400, { error: 'No email key yet: add RESEND_API_KEY in the server settings (Railway → Variables) first.' }); const to = (S.users[me.id] || {}).email; if (!to) return send(res, 400, { error: 'Your account has no email address.' }); const un = `${SITE()}/unsub?u=${encodeURIComponent(me.id)}&k=${unsubKey(me.id)}`;
      try { await sendMail(to, 'World Powers: test email', mailHtml('Test email', ['This is a test of the season emails. If you can read this, email is working.'], { url: SITE() + '/play', label: 'Play World Powers' }, un), 'This is a test of the season emails from World Powers.', un); audit(me.name, 'Season emails', 'sent a test email to themselves'); return send(res, 200, { ok: true, msg: 'Test email sent to your own address. Check your inbox (and spam folder).', ...st() }); } catch (e) { return send(res, 400, { error: e.message }); } }
    return send(res, 400, { error: 'Unknown action.' }); }
  if (p === '/api/admin/tb') { if (!me.admin) { if (!(me.coadmin && req.method === 'GET')) return send(res, 403, { error: 'Only the owner can do that.' }); res._co = 1; /* a co-admin may look, never change */ } if (req.method === 'GET') return send(res, 200, tbAdminView(new URL(req.url, 'http://x').searchParams.get('m') === 'season' ? 'season' : 'main')); const b = await readBody(req, 2048), r = tbAdmin(me, b || {}); if (r.err) return send(res, 400, { error: r.err }); return send(res, 200, { ok: true, tb: tbAdminView(tbAdmM(b)) }); }
  if (p === '/api/admin/sx') { if (!me.admin) { if (!(me.coadmin && req.method === 'GET')) return send(res, 403, { error: 'Only the owner can do that.' }); res._co = 1; /* a co-admin may look, never change */ } if (req.method === 'GET') return send(res, 200, sxAdminView()); const b = await readBody(req, 1024), r = sxAdmin(me, b || {}); if (r.err) return send(res, 400, { error: r.err }); return send(res, 200, { ok: true, sx: sxAdminView() }); }
  if (p === '/api/admin/exscn' && !me.admin) { if (!(me.coadmin && req.method === 'GET')) return send(res, 403, { error: 'Only the owner can do that.' }); res._co = 1; /* a co-admin may look, never change */ }
  if (p === '/api/admin/exscn' && req.method === 'POST') { const b = await readBody(req, 8 * 1024), L = Array.isArray(S.config.exScn) ? S.config.exScn : (S.config.exScn = []); const T = (x, n) => String(x == null ? '' : x).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
    if (b.op === 'del') { const i = L.findIndex(x => x.id === String(b.id)); if (i < 0) return send(res, 400, { error: 'That scenario is already gone.' }); L.splice(i, 1); }
    else { if (L.length >= 300) return send(res, 400, { error: 'There are already 300 custom scenarios. Delete some first.' }); const k = [...Object.keys(WP.EXPEDS), 'any'].includes(b.k) ? b.k : 'any', o = { id: crypto.randomBytes(4).toString('hex'), k, ic: T(b.ic, 8) || '🧭', q: T(b.q, 220), a: T(b.a, 40), b: T(b.b, 40), g: T(b.g, 200), x: T(b.x, 200), s: T(b.s, 200), t: Date.now() };
      if (!o.q || !o.a || !o.b || !o.g || !o.x || !o.s) return send(res, 400, { error: 'Fill in the situation, both orders and all three outcomes.' }); L.push(o); }
    audit(me.name, b.op === 'del' ? 'Removed an expedition situation' : 'Added an expedition situation', null); persist(); broadcast('config', effCfg()); return send(res, 200, { ok: true, list: L, msg: b.op === 'del' ? 'Scenario removed.' : 'Scenario added. Expeditions can meet it from now on.' }); }
  if (p === '/api/admin/exscn' && req.method === 'GET') return send(res, 200, { list: Array.isArray(S.config.exScn) ? S.config.exScn : [], built: Object.fromEntries(Object.entries(WP.EXSCN).map(([k, v]) => [k, v.length])) });
  if (p === '/api/admin/incog' && req.method === 'POST') { if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' }); const b = await readBody(req, 256); const uu = S.users[me.id]; uu.incog = me.incog = !!b.on; if (me.incog) setDoc('online', me.id, null); persist(); return send(res, 200, { ok: true, incog: me.incog, msg: me.incog ? 'Incognito is on: nobody sees you online.' : 'Incognito is off: you show as online again.' }); }
  if (p === '/api/admin/burnself' && req.method === 'POST') { if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' }); const b = await readBody(req, 512), amt = Math.floor(+b.amt || 0); if (!(amt >= 1e6)) return send(res, 400, { error: 'Burn at least $1M.' });
    const W = mkWorld(), n = W.A[me.id]; if (!n) return send(res, 400, { error: 'Found a nation first.' }); if ((n.cash || 0) < amt) return send(res, 400, { error: `Your treasury holds ${WP.money(Math.floor(n.cash || 0))}.` });
    core.finSync(W, n); n.cash -= amt; core.finAdd(W, n, 'other', -amt); core.touch(W, me.id); commit(W); S.econ.selfBurn = Math.round((S.econ.selfBurn || 0) + amt); (S.econ.burns = S.econ.burns || []).push({ t: Date.now(), self: 1, took: amt, hit: 1, by: me.name }); S.econ.burns = S.econ.burns.slice(-20); audit(me.name, 'Burned money', n.name, WP.moneyS(amt)); persist();
    return send(res, 200, { ok: true, msg: `🔥 ${WP.moneyS(amt)} burned. It is gone from the world for good.`, total: S.econ.selfBurn }); }
  coadm: if (!me.admin) { // a co-admin: only the allowed actions, never against an admin or another co-admin, and every request is logged
    const act = p.replace('/api/admin/', '').split('/')[0], b0 = req.method === 'POST' ? await readBody(req, 16 * 1024).catch(() => ({})) : null;
    req._body = b0;
    const view = (act === 'testlab' || act === 'market') ? req.method === 'GET' : act === 'econ' ? req.method === 'POST' && String((b0 || {}).op || 'view') === 'view' : false; // read-only tabs the owner opened to co-admins
    if (view) { res._co = 1; break coadm; } // falls through to the owner's read-only view, unchanged
    { const CO_NO = new Set(['timeline', 'player', 'players', 'supporters', 'helpdesk', 'mail', 'coadmins', 'backup', 'export', 'download', 'viewas', 'restore', 'snapshot', 'features', 'honors']), list = req.method === 'POST' && ['finance', 'season'].includes(act) && String((b0 || {}).op || '') === 'list';
      if ((req.method === 'GET' || list) && !CO_NO.has(act) && !(COADMIN_OK.has(act) && act !== 'overview')) { res._co = act === 'overview' ? 'overview' : 1; break coadm; } } // every other tab: look, never change
    if (['testlab', 'market', 'econ'].includes(act)) { coLog(me, p, b0, false, 'Blocked: view only'); return send(res, 403, { error: 'Co-admins can look at this tab but not change it.' }); }
    if (!COADMIN_OK.has(act)) { if (req.method !== 'GET') coLog(me, p, b0, false, 'Blocked: owner only'); return send(res, 403, { error: 'Only the owner can do that.' }); }
    const tgt = b0 && typeof b0.id === 'string' ? S.users[b0.id] : null;
    if (tgt && isStaff(tgt) && ['ban', 'unban', 'mute', 'kick', 'ipblock', 'clear-user-chat', 'cheatreview'].includes(act)) { coLog(me, p, b0, false, 'Blocked: target is an admin'); return send(res, 403, { error: 'Co-admins cannot act against admins.' }); }
    if (req.method !== 'GET') coLog(me, p, b0, true);
    if (p === '/api/admin/overview' && req.method === 'GET') { // names and moderation status only: nothing about anyone's nation
      const players = Object.entries(S.users).filter(([, u]) => !u.guest || S.docs['nations/' + u]).map(([id, u]) => { const n = S.docs['nations/' + id]; return { id, name: u.name, guest: !!u.guest, admin: !!u.admin, coadmin: !!u.coadmin, banned: !!u.banned, mutedUntil: u.mutedUntil || 0, created: u.created, lastSeen: (S.meta[id] || {}).lastSeen || 0, nation: n ? { name: n.name, color: n.color } : null }; });
      return send(res, 200, { role: 'coadmin', players, reports: S.reports.slice(0, 100), bugs: S.bugs.filter(x => x.kind !== 'idea').slice(0, 100), ideas: S.bugs.filter(x => x.kind === 'idea').slice(0, 150), flags: [], audit: [], bots: [], config: {}, health: {} }); }
    if (p === '/api/admin/player' && req.method === 'POST') { const u = b0 && typeof b0.id === 'string' ? S.users[b0.id] : null; if (!u) return send(res, 404, { error: 'Unknown player.' }); const n = S.docs['nations/' + b0.id];
      return send(res, 200, { lite: true, id: b0.id, name: u.name, admin: !!u.admin, banned: !!u.banned, mutedUntil: u.mutedUntil || 0, created: u.created, lastSeen: (S.meta[b0.id] || {}).lastSeen || 0, nation: n ? { name: n.name, color: n.color } : null }); }
  }
  if (p === '/api/admin/snapnow' && req.method === 'POST') { const b = req._body || await readBody(req, 4096); if (chaosOn()) return send(res, 423, CHAOS_LOCK); const label = String((b && b.label) || '').replace(/\s+/g, ' ').trim().slice(0, 80); const name = takeSnap('manual'); if (!name) return send(res, 500, { error: 'The snapshot could not be saved. See the Activity log.' }); S.snapLabels = S.snapLabels || {}; S.snapLabels[name] = label; audit(me.name, 'Saved a world snapshot', label || null); persist(); return send(res, 200, { ok: true, name }); }
  if (p === '/api/admin/alerts' && req.method === 'POST') { const b = req._body || await readBody(req, 4096); if (b && b.op === 'test') { for (const k of Object.keys(alertLast)) if (k.startsWith('err:test')) delete alertLast[k]; ownerAlert('test', 'This is a test alert from your admin page.', String(Date.now())); return send(res, 200, { ok: true, msg: 'Test alert sent. It shows in your game notifications, and on your phone if notifications are on and you are not in the game.' }); }
    const c = { ...alertCfg() }; for (const k of ['on', 'err', 'save', 'report', 'gain', 'email']) if (typeof (b || {})[k] === 'boolean') c[k] = b[k]; if (b && b.gainX != null) { const x = Math.round(Number(b.gainX)); if (!(x >= 1e6 && x <= 1e16)) return send(res, 400, { error: 'Pick an amount between $1M and $10 quadrillion.' }); c.gainX = x; }
    S.alertCfg = c; audit(me.name, 'Changed admin alerts'); persist(); return send(res, 200, { ok: true, cfg: c }); }
  if (p === '/api/admin/notes' && req.method === 'POST') { const b = req._body || await readBody(req, 24 * 1024); const text = String((b && b.text) || '').slice(0, 20000); S.adminNotes = { text, t: Date.now() }; persist(); return send(res, 200, { ok: true, t: S.adminNotes.t }); }
  if (p === '/api/admin/nudge' && req.method === 'POST') { // Dec 12 (owner): a friendly reminder to a player who is drifting away, through the game's own notification (and their phone, if they turned notifications on). Once a day per player.
    const b = req._body || await readBody(req, 4096), id = b && typeof b.id === 'string' ? b.id : '', u = S.users[id], n = S.docs['nations/' + id]; if (!u || u.guest) return send(res, 404, { error: 'Unknown player.' });
    const m = meta(id); if (m.nudgeT && Date.now() - m.nudgeT < 20 * HOUR) return send(res, 400, { error: `${u.name} was reminded ${Math.round((Date.now() - m.nudgeT) / HOUR)} hours ago. Try again tomorrow.` });
    const custom = String((b && b.text) || '').replace(/\s+/g, ' ').trim().slice(0, 400), away = Math.floor((Date.now() - (m.lastSeen || 0)) / 864e5);
    const text = custom || `👋 ${n ? n.name : 'Your nation'} misses you! You have been away ${away} day${away === 1 ? '' : 's'}. Nations that stay away for ${FADE.startD} days start losing land, so drop by soon. Going away for a while? Turn on vacation mode on the Account page.`;
    addNote(id, 'event', text); m.nudgeT = Date.now(); audit(me.name, 'Sent a reminder', u.name, custom ? 'custom message' : 'standard message'); persist();
    return send(res, 200, { ok: true, push: (S.push[id] || []).length > 0, msg: (S.push[id] || []).length ? `Reminder sent to ${u.name}, in the game and to their phone.` : `Reminder left in ${u.name}'s game notifications. They have no phone notifications turned on, so they will see it when they next log in.` }); }
  if (p === '/api/admin/overview' && req.method === 'GET') return send(res, 200, { ...overview(), role: 'owner', hd: Object.values(S.helpdesk).filter(T => T.open && T.unread).length });
  if (p === '/api/admin/market') { // owner only: the finite world market
    const view = () => { const W = mkWorld(), d = core.mktDemand(W), M = S.mkt || {}, since = Date.now() - 24 * HOUR, imp = [];
      for (const [u, n] of Object.entries(W.A)) { const q = {}; for (const t of n.mbuy || []) if (t.t > since) q[t.r] = (q[t.r] || 0) + t.q; if (Object.keys(q).length) imp.push({ name: n.name, color: n.color, q, lim: Object.fromEntries(Object.keys(q).map(r => [r, core.mkLimit(W, u, r)])) }); }
      return { on: !!M.on, live: core.mkOn(W), sup: M.sup != null ? M.sup : core.MKT.sup, primed: M.primed || 0, stock: M.stock || null, ref: d.ref, use: d.c, make: d.p, del: M.del || {}, out: M.out || {}, prices: core.prices(W), base: Object.fromEntries(Object.entries(core.RES || WP.RES).map(([k, v]) => [k, v.p])), hist: M.hist || [], imp: imp.sort((a, b) => Object.values(b.q).reduce((x, y) => x + y, 0) - Object.values(a.q).reduce((x, y) => x + y, 0)) }; };
    if (req.method === 'GET') return send(res, 200, view());
    const b = req._body || await readBody(req, 2048);
    if (b.op === 'on' || b.op === 'off') { const on = b.op === 'on'; if (on && !S.mkt.on) { S.mkt.on = true; S.mkt.stock = null; S.mkt.hist = []; } else if (!on) S.mkt.on = false; audit(me.name, on ? 'Switched on the limited world market' : 'Switched off the limited world market (back to unlimited)', on ? 'stock primed from the current world' : null); }
    else if (b.op === 'sup') { const v = Math.round(Number(b.v) * 100) / 100; if (!(v >= 0 && v <= 1.5)) return send(res, 400, { error: 'Supply must be between 0% and 150% of the world\'s shortfall.' }); S.mkt.sup = v; audit(me.name, 'Changed world market supply', `${Math.round(v * 100)}% of the world's shortfall`); }
    else if (b.op === 'prime') { if (!S.mkt.on) return send(res, 400, { error: 'Switch the limited market on first.' }); S.mkt.stock = null; S.mkt.hist = []; audit(me.name, 'Re-primed the world market', null); }
    else return send(res, 400, { error: 'Unknown action.' });
    { const W = mkWorld(); core.mktTick(W); } persist(true); broadcast('mkt', mktView(true)); return send(res, 200, { ok: true, view: view() });
  }
  if (p === '/api/admin/chaos') { // owner only: start or end Chaos world
    if (req.method === 'GET') return send(res, 200, chaosView());
    const b = req._body || await readBody(req, 4096);
    if (b.op === 'start') {
      const o = { mins: CHAOS_OPT.mins.includes(+b.mins) ? +b.mins : 60, speed: CHAOS_OPT.speed.includes(+b.speed) ? +b.speed : 10, nukes: CHAOS_OPT.nukes.includes(+b.nukes) ? +b.nukes : 2, chest: CHAOS_OPT.chest[b.chest] ? b.chest : 'big', refill: b.refill !== false, unlock: b.unlock !== false, drops: b.drops !== false, noShield: b.noShield !== false };
      if (b.confirm !== 'CHAOS') return send(res, 400, { error: 'Type CHAOS to confirm.' });
      try { chaosBegin(mkWorld(), me.name, o); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      return send(res, 200, { ok: true, view: chaosView() });
    }
    if (b.op === 'timer') { if (chaosOn()) return send(res, 400, { error: 'Chaos world is already running.' }); const mins = Math.round(+b.after); if (!(mins >= 1 && mins <= 1440)) return send(res, 400, { error: 'Choose between 1 minute and 24 hours.' });
      const o = { mins: CHAOS_OPT.mins.includes(+b.mins) ? +b.mins : 60, speed: CHAOS_OPT.speed.includes(+b.speed) ? +b.speed : 10, nukes: CHAOS_OPT.nukes.includes(+b.nukes) ? +b.nukes : 2, chest: CHAOS_OPT.chest[b.chest] ? b.chest : 'big', refill: b.refill !== false, unlock: b.unlock !== false, drops: b.drops !== false, noShield: b.noShield !== false };
      if (Date.now() + mins * 60e3 + 60e3 > chaosMaxEnd()) return send(res, 400, { error: 'That is too close to the end of the season.' });
      chaosTimerSet(me.name, mins, o, b.auto !== false); return send(res, 200, { ok: true, view: chaosView() }); }
    if (b.op === 'cata') { if (!chaosOn()) return send(res, 400, { error: 'Chaos world is not running.' }); const r = chaosCata(null, String(b.kind || '')); audit(me.name, 'Chaos world', 'triggered a ' + (r ? r.kind : 'disaster (none possible)')); return send(res, 200, { ok: true, rec: r, view: chaosView() }); }
    if (b.op === 'timeroff') { chaosTimerClear(me.name, true); return send(res, 200, { ok: true, view: chaosView() }); }
    if (b.op === 'speed') { if (!chaosOn()) return send(res, 400, { error: 'Chaos world is not running.' }); const sp = +b.speed; if (!CHAOS_OPT.speed.includes(sp)) return send(res, 400, { error: 'Choose 4, 10, 20 or 30.' });
      const old = S.chaos.o.speed || 10; if (sp !== old) { chaosRetime(old, sp); S.chaos.o.speed = sp; persist(); broadcast('config', effCfg()); systemMessage(`💥 Chaos world is now ${sp}× faster!`); audit(me.name, 'Chaos world speed', `${old}× → ${sp}×`); }
      return send(res, 200, { ok: true, view: chaosView() }); }
    if (b.op === 'nukes') { if (!chaosOn()) return send(res, 400, { error: 'Chaos world is not running.' }); const k = Math.max(1, Math.min(CHAOS_OPT.nukeMax, Math.floor(+b.n) || 1));
      for (const [key, n] of Object.entries(S.docs)) { if (!key.startsWith('nations/') || !n) continue; chaosNukes(n, k); sendNation(key.slice(8)); }
      S.chaos.o.nukes = Math.min(CHAOS_OPT.nukeMax, (S.chaos.o.nukes || 0) + k); S.chaos.nukesGiven = (S.chaos.nukesGiven || 0) + k; persist(); systemMessage(`☢ Chaos world: nuclear warheads restocked (up to ${CHAOS_OPT.nukeMax} per nation)!`); audit(me.name, 'Chaos world nukes', `+${k} for every nation`);
      return send(res, 200, { ok: true, view: chaosView() }); }
    if (b.op === 'buy') { S.config.chaosBuy = !!b.on; persist(); audit(me.name, 'Chaos world purchases', b.on ? 'players can start them' : 'switched off'); return send(res, 200, { ok: true, view: chaosView() }); }
    if (b.op === 'end') { if (!chaosOn()) return send(res, 400, { error: 'Chaos world is not running.' }); try { chaosEnd(me.name, 'ended early by the admin'); } catch (e) { return send(res, e.status || 500, { error: e.message }); } return send(res, 200, { ok: true, view: chaosView() }); }
    return send(res, 400, { error: 'Unknown action.' });
  }
  if (p === '/api/admin/testlab') { // owner only: the Test lab's results and controls
    if (req.method === 'POST') { const b = await readBody(req, 2048), op = String(b.op || ''); let msg = 'Done.';
      if (op === 'on') { S.testLab.on = !!b.on; if (S.testLab.on) { labRestart = 0; labStart(); msg = 'The Test lab is running.'; } else { labStop(); setDoc('online', TEST_ID, null); msg = 'The Test lab is stopped. The Test account is offline.'; } }
      else if (op === 'pause') { S.testLab.paused = !!b.on; if (labW) labW.postMessage({ type: 'pause', on: S.testLab.paused }); if (S.testLab.paused) setDoc('online', TEST_ID, null); msg = S.testLab.paused ? 'Paused.' : 'Running again.'; }
      else if (op === 'speed' && ['slow', 'normal', 'fast'].includes(b.speed)) { S.testLab.speed = b.speed; if (labW) labW.postMessage({ type: 'speed', speed: b.speed }); msg = `Speed set to ${b.speed}.`; }
      else if (op === 'reset') { if (labW) labW.postMessage({ type: 'snap', snap: labSnap() }); msg = 'A fresh test world was started from the current real world.'; }
      else if (op === 'clear') { if (labW) labW.postMessage({ type: 'clear' }); LAB = null; delete S.testLab.state; msg = 'Results cleared.'; }
      else if (op === 'dismiss') { if (labW) labW.postMessage({ type: 'dismiss', key: String(b.key || '') }); if (LAB) LAB.findings = (LAB.findings || []).filter(f => f.key !== b.key); msg = 'Finding dismissed.'; }
      else return send(res, 400, { error: 'Unknown action.' });
      persist(); return send(res, 200, { ok: true, msg, ...labView() }); }
    return send(res, 200, labView());
  }
  if (p === '/api/admin/fullcheck' && req.method === 'GET') { // the Dashboard's "Run full check": everything the admin would want to look at, in one list (owner only; changes nothing)
    const W = mkWorld(), now = Date.now(), out = [], add = (sev, cat, title, detail) => out.push({ sev, cat, title, detail: detail || '' }), nm = u => (W.A[u] || {}).name || (S.users[u] || {}).name || '?';
    try { const rows = scriptCheck(), act = rows.filter(r => r.case.level === 'act'), watch = rows.filter(r => r.case.level === 'watch');
      if (act.length) add('red', 'Cheat watch', `${act.length} player${act.length > 1 ? 's' : ''} to act on`, act.map(r => `${r.name} (${r.nation || 'no nation'}, score ${r.score})`).join(', '));
      else add('ok', 'Cheat watch', 'Nobody needs action', watch.length ? `Keep watching: ${watch.map(r => r.name).join(', ')}` : 'Everyone active plays like a person.');
    } catch (e) { add('amber', 'Cheat watch', 'Cheat watch could not run', e.message); }
    const jailed = Object.entries(S.hc || {}).filter(([, h]) => h && h.jail).map(([u]) => nm(u)); if (jailed.length) add('amber', 'Cheat watch', `${jailed.length} account${jailed.length > 1 ? 's' : ''} locked in cheat jail`, jailed.join(', ') + '. Review and release them on the Cheat watch tab.');
    const fl = (S.flags || []).filter(f => now - f.t < 864e5); if (fl.length) add('info', 'Cheat watch', `${fl.length} cheat flag${fl.length > 1 ? 's' : ''} in the last 24 hours`, '');
    const hd = Object.entries(S.helpdesk || {}).filter(([, T]) => T.open && T.unread); add(hd.length ? 'amber' : 'ok', 'Helpdesk', hd.length ? `${hd.length} question${hd.length > 1 ? 's' : ''} waiting for your answer` : 'No Helpdesk questions waiting', hd.map(([u]) => nm(u)).join(', '));
    const reps = (S.reports || []).filter(r => !r.done), bugs = (S.bugs || []).filter(b => !b.done && b.kind !== 'idea'), ideas = (S.bugs || []).filter(b => !b.done && b.kind === 'idea');
    add(reps.length ? 'amber' : 'ok', 'Moderation', reps.length ? `${reps.length} player report${reps.length > 1 ? 's' : ''} waiting` : 'No player reports waiting', reps.slice(0, 5).map(r => `${r.byName} reported ${r.aboutName} (${r.kind})`).join('; '));
    add(bugs.length ? 'amber' : 'ok', 'Moderation', bugs.length ? `${bugs.length} open bug report${bugs.length > 1 ? 's' : ''}` : 'No open bug reports', bugs.slice(0, 5).map(b => `${b.byName}: ${String(b.text).slice(0, 90)}`).join(' · '));
    if (ideas.length) add('info', 'Moderation', `${ideas.length} new idea${ideas.length > 1 ? 's' : ''} from players`, ideas.slice(0, 5).map(b => `${b.byName}: ${String(b.text).slice(0, 90)}`).join(' · '));
    const errs = health.errors.filter(e => now - e.t < 864e5); add(errs.length ? 'amber' : 'ok', 'Server', errs.length ? `${errs.length} server error${errs.length > 1 ? 's' : ''} in the last 24 hours` : 'No server errors in the last 24 hours', errs.slice(0, 5).map(e => String(e.msg || e.m || '').slice(0, 120)).join(' · '));
    const ai = Object.keys(W.A).filter(u => BOTS.isBot(u)); if (S.config.noAI) add(ai.length ? 'red' : 'ok', 'AI', ai.length ? `${ai.length} AI nation${ai.length > 1 ? 's' : ''} exist although all AI is off` : 'All AI is off, and no AI nations exist', ai.length ? 'They should be removed within a minute. If they stay, run the check again in a minute.' : ''); else add('info', 'AI', `AI is allowed: ${ai.length} AI nation${ai.length === 1 ? '' : 's'}`, '');
    const se = S.seasons && S.seasons.cur; if (se && se.end) { if (se.end < now - 10 * 60e3) add('red', 'Season', 'The season end time has passed but the season has not finished', new Date(se.end).toLocaleString('en-US', { timeZone: 'America/Denver' }) + ' Mountain'); else add('ok', 'Season', `${se.name || 'The season'} ends ${new Date(se.end).toLocaleString('en-US', { timeZone: 'America/Denver', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} Mountain`, ''); }
    if (S.crisis && !S.crisis.over && now > S.crisis.end + 15 * 60e3) add('red', 'World events', 'A world crisis is past its deadline but has not ended', 'End it from the World events tab.');
    const bad = Object.keys(W.A).filter(u => ['cash', 'gdp', 'pop', 'troops', 'tech', 'xp'].some(k => W.A[u][k] != null && !Number.isFinite(+W.A[u][k]))); if (bad.length) add('red', 'Data', `${bad.length} nation${bad.length > 1 ? 's have' : ' has'} broken numbers`, bad.map(nm).join(', ') + '. Run Repair → Health check → Fix everything found.');
    const lb = S.lastBackupT || 0; add(now - lb < 30 * HOUR ? 'ok' : 'amber', 'Server', now - lb < 30 * HOUR ? `Last nightly backup ${Math.round((now - lb) / HOUR)} hours ago` : 'No nightly backup in over 30 hours', '');
    return send(res, 200, { items: out, emails: Object.values(S.users).map(u => String(u.email || '').toLowerCase()).filter(e => e.includes('@')), t: now });
  }
  // Dec 5: how far each new player got before they stopped (Analytics tab), so the first minutes can be improved where players actually leave
  if (p === '/api/admin/newplayers' && req.method === 'GET') { const now = Date.now(), D = 864e5, W = mkWorld(), rows = [];
    for (const [id, u] of Object.entries(S.users)) { const n = W.A[id], m = S.meta[id] || {}, made = (n && n.created) || u.created || 0; if (!made || now - made > 14 * D || BOTS.isBot(id)) continue;
      const g = (n && n.guide) || {}, mins = Object.values(m.act || {}).reduce((a, b) => a + (+b || 0), 0), seen = m.lastSeen || made;
      rows.push({ id, name: n ? n.name : ((m.dormant && m.dormant.name) || (m.fallen && m.fallen.name) || null), guest: !!u.guest, t: made, mins: Math.round(mins), steps: core.GUIDE ? core.GUIDE.steps.filter(s => g[s.k]).length : Object.keys(g).length, fin: !!g.fin, prov: n ? Object.keys(n.hexes || {}).length : 0, seen, back: seen - made > 20 * 3600e3, status: n ? 'playing' : m.dormant ? 'released' : m.fallen ? 'fallen' : 'no nation' }); }
    rows.sort((a, b) => b.t - a.t); return send(res, 200, { rows, steps: core.GUIDE ? core.GUIDE.steps.map(s => s.n) : [] }); }
  if (p === '/api/admin/scorehr' && req.method === 'GET') return send(res, 200, { hist: S.scoreHr || {} });
  if (p === '/api/admin/honors') { // owner only (in CO_NO): give and take away HONORS (World Peacekeeper and the rest). Each honor has one holder at a time.
    if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' }); const H = WP.HONORS;
    const view = () => ({ ghost: (() => { const G = S.games, live = G && !G.over && G.host ? G.host : null, pre = (S.gHost || {}).host || null, h = live || pre; return { off: !!S.config.gdecoOff, live: !!live, host: h ? { u: h.u, name: h.name, city: h.city, deco: h.deco || null } : null, vn: h && h.deco && h.deco.venues ? Object.fromEntries(Object.entries(h.deco.venues).map(([vk, hx]) => [vk, (core.P[hx] || {}).n || '?'])) : {}, tn: h && h.deco && h.deco.torch ? h.deco.torch.r.map(hx => (core.P[hx] || {}).n || '?') : [] }; })(), defs: H, holders: Object.fromEntries(Object.keys(H).map(k => [k, (Object.entries(S.docs).find(([d, n]) => d.startsWith('nations/') && n && n.honor === k) || [])[0] || null]).map(([k, d]) => [k, d ? { u: d.slice(8), name: S.docs[d].name, since: S.docs[d].honorT || null } : null])), nations: Object.entries(S.docs).filter(([d, n]) => d.startsWith('nations/') && n && !n.ai && !BOTS.isBot(d.slice(8))).map(([d, n]) => ({ u: d.slice(8), name: n.name, honor: n.honor || null, prov: Object.keys(n.hexes || {}).length })).sort((a, b) => a.name.localeCompare(b.name)) });
    if (req.method === 'GET') return send(res, 200, view());
    const b = await readBody(req, 2048), op = String(b.op || ''), k = String(b.k || '');
    // Dec 11: tools for the World Games host's decorations (the Games studio): clear any part, switch the studio off, or take hosting away before the Games
    if (op === 'gdclear' || op === 'gdoff' || op === 'ghostdrop') { const G = S.games, live = G && !G.over && G.host ? G.host : null, pre = (S.gHost || {}).host || null, host = live || pre;
      if (op === 'gdoff') { S.config.gdecoOff = !!b.on; audit(me.name, 'Games studio', null, b.on ? 'switched off' : 'switched on'); persist(); gDecoPush(); return send(res, 200, { ...view(), msg: b.on ? 'The Games studio is off. Hosts cannot change their decorations.' : 'The Games studio is back on.' }); }
      if (!host) return send(res, 400, { error: 'Nobody is hosting right now.' });
      if (op === 'ghostdrop') { if (live) return send(res, 400, { error: 'The Games have started, so the host cannot be changed. You can still clear the decorations.' }); const nm = pre.name; S.gHost.tried = [...(S.gHost.tried || []), pre.u]; S.gHost.host = null; addNote(pre.u, 'event', '🏟 An administrator has moved the next World Games to another host.'); audit(me.name, 'Took hosting away', nm, 'World Games'); persist(); gDecoPush(); return send(res, 200, { ...view(), msg: `${nm} is no longer the host. The offer goes to another nation.` }); }
      const d = host.deco || {}, part = String(b.part || 'all'), PARTS = { text: ['name', 'motto', 'welcome', 'mname'], mascot: ['mascot', 'mname', 'medal'], dress: ['dress', 'theme'], venues: ['venues'], torch: ['torch'], cer: ['cer', 'welcome'] };
      if (part === 'all') delete host.deco; else if (PARTS[part]) { for (const f of PARTS[part]) delete d[f]; d.t = Date.now(); } else return send(res, 400, { error: 'Unknown part.' });
      if (!b.quiet) addNote(host.u, 'event', `🏟 An administrator cleared ${part === 'all' ? 'your World Games decorations' : 'part of your World Games decorations'}.`); audit(me.name, 'Cleared Games decorations', host.name, part); persist(); gDecoPush(); return send(res, 200, { ...view(), msg: 'Cleared.' }); }
    if (!Object.prototype.hasOwnProperty.call(H, k)) return send(res, 400, { error: 'Unknown honor.' });
    const strip = (u, why) => { const n = S.docs['nations/' + u]; if (!n || n.honor !== k) return; delete n.honor; delete n.honorT; if (n.color === H[k].color) n.color = (n.honorC && n.honorC !== H[k].color) ? n.honorC : (WP.COLORS.find(c => !Object.values(S.docs).some(m => m && m.color === c)) || WP.COLORS[0]); delete n.honorC; setDoc('nations', u, n); try { sendNation(u); } catch (e) {} if (why) addNote(u, 'event', why); };
    if (op === 'take') { const cur = Object.entries(S.docs).find(([d, n]) => d.startsWith('nations/') && n && n.honor === k); if (!cur) return send(res, 400, { error: 'Nobody holds that honor.' }); const u = cur[0].slice(8), nm = cur[1].name; strip(u, b.quiet ? null : `${H[k].ic} Your nation is no longer the ${H[k].n}.`); persist(); publicCache = null; audit(me.name, 'Took away an honor', nm, H[k].n); return send(res, 200, { ...view(), msg: `${nm} is no longer the ${H[k].n}.` }); }
    if (op === 'give') { const u = String(b.u || ''), n = S.docs['nations/' + u]; if (!n || n.ai) return send(res, 400, { error: 'Pick a player nation.' }); if (n.honor === k) return send(res, 400, { error: `${n.name} already holds it.` });
      for (const [d, m] of Object.entries(S.docs)) if (d.startsWith('nations/') && m && m.honor === k) strip(d.slice(8), `${H[k].ic} The ${H[k].n} honor has passed to ${n.name}.`);
      if (n.honor && H[n.honor]) strip(u, null); n.honor = k; n.honorT = Date.now(); if (b.color !== false) { if (n.color !== H[k].color) n.honorC = n.color; n.color = H[k].color; } setDoc('nations', u, n); try { sendNation(u); } catch (e) {} publicCache = null;
      addNote(u, 'event', `${H[k].ic} Your nation has been named the ${H[k].n}: ${H[k].d} You have a special frame on your profile, a ${H[k].ic} on the map and ${H[k].cn}, a colour only you can use.`);
      if (b.announce !== false) systemMessage(`${H[k].ic} ${n.name} is now the ${H[k].n}. ${H[k].d}`); persist(); audit(me.name, 'Gave an honor', n.name, H[k].n); return send(res, 200, { ...view(), msg: `${n.name} is now the ${H[k].n}.` }); }
    return send(res, 400, { error: 'Unknown request.' }); }
  if (p === '/api/admin/features') { // owner only (in CO_NO): switches and oversight for the features added in December
    const FLAGS = { gdpPrices: 'Prices that keep up with the economy', pmOn: 'Prediction market', pcOn: 'Player companies', terms: 'Peace with terms', lentCap: 'Allied-defense cap', fog: 'Fog of war', cine: 'Cinematic moments', faqAuto: 'Helpdesk FAQ answers', popTerr: 'Population by territory', realRes: 'Real world: real resources (oil, grain, iron, lithium, rare earths...)', fxOn: 'Real world: national currencies', seasons: 'Real world: seasons and terrain in battle', refugees: 'Real world: refugees and migration', pandemic: 'Real world: pandemics and the vaccine race', climate: 'Real world: climate change and the Climate Accord', allyCap: 'Clear sides (pact limit)', sizeCost: 'Size upkeep (rising cost per province)', finOn: 'New finance (IPOs, funds, options, takeovers, tips, bond auctions, term deposits)' };
    const view = () => { const W = mkWorld(), nm = u => (W.A[u] || {}).name || (S.users[u] ? 'New leader' : 'Gone'), now = Date.now();
      return { map3: { live: S.map3 || 0, ready: !!PROV3, n: PROV3 ? PROV3.p.length : 0, now: PROV.p.length }, flags: Object.entries(FLAGS).map(([k, t]) => ({ k, t, on: k === 'gdpPrices' || k === 'popTerr' || REAL_FLAGS.includes(k) ? S.config[k] === true : S.config[k] !== false })),
        pm: S.pm.m.map(m => ({ id: m.id, q: m.q, k: m.k, close: m.close, end: m.end, total: pmTotal(m), stakes: Object.entries(m.bets || {}).flatMap(([u, B]) => Object.entries(B).map(([o, a]) => ({ who: nm(u), on: (m.opts.find(x => x.id === o) || {}).n || o, amt: a }))).sort((a, b) => b.amt - a.amt) })),
        pmHist: S.pm.hist.slice(0, 12).map(h => ({ q: h.q, win: h.win, why: h.why, total: h.total, t: h.t, paid: Object.entries(h.paid || {}).map(([u, x]) => ({ who: nm(u), staked: x.staked, pay: x.pay, back: !!x.back })) })),
        pc: Object.entries(S.pc.co).map(([id, c]) => { const hold = Object.entries(W.A).filter(([, n]) => n && n.pcs && n.pcs[id]).map(([u, n]) => ({ who: n.name, cost: n.pcs[id].c, val: Math.floor(n.pcs[id].u * c.p) })); return { id, name: c.name, tick: c.tick, nation: nm(id), p: c.p, t: c.t, holders: hold.sort((a, b) => b.val - a.val), invested: hold.reduce((a, x) => a + x.cost, 0), worth: hold.reduce((a, x) => a + x.val, 0) }; }),
        treaties: Object.entries(W.A).flatMap(([u, n]) => (n && n.repar || []).map(r => ({ from: u, fromName: n.name, to: r.to, toName: nm(r.to), amt: r.amt, left: r.left, next: r.next }))),
        demil: Object.entries(W.A).filter(([, n]) => n && n.demil > now).map(([u, n]) => ({ id: u, name: n.name, until: n.demil })),
        offers: Object.entries(W.A).flatMap(([u, n]) => Object.entries(n && n.pterms || {}).map(([v, T]) => ({ from: n.name, to: nm(v), txt: core.termsTxt(T) }))),
        fin: (() => { try { const F = finFix(); return { ipo: F.ipo.cur ? `${F.ipo.cur.name}: ${Object.keys(F.ipo.cur.bids).length} subscribers, ${WP.moneyS(Object.values(F.ipo.cur.bids).reduce((a, b) => a + b, 0))}` : 'none open', ipoNext: F.ipo.next, listed: Object.keys(F.ipo.co).length, funds: Object.keys(F.fund).length, opts: F.opt.length, optStake: F.opt.reduce((t, o) => t + o.stake, 0), ma: F.ma.cur ? `${F.ma.cur.a} bids for ${F.ma.cur.t}` : 'none', maNext: F.ma.next, auc: F.auc.length, bonds: F.bonds.length, bondVal: F.bonds.reduce((t, b) => t + bondOwed(b), 0), defaults: F.bonds.filter(b => b.st === 'default').length, sav: Object.values(F.sav).reduce((t, L) => t + L.reduce((a, d) => a + d.amt, 0), 0) }; } catch (e) { return null; } })(),
        tl: { frames: TL.frames.length, start: TL.start, world: TL.id }, faq: hdFaqLoad().list.length }; };
    if (req.method === 'GET') return send(res, 200, view());
    const b = await readBody(req, 4096), op = String(b.op || ''); let msg = 'Done.';
    if (op === 'map3go') { if (S.map3) return send(res, 400, { error: 'The real-border map is already live.' }); if (!PROV3) return send(res, 400, { error: 'The real-border map files are missing from this upload.' }); if (S.fresh || (S.chaos && S.chaos.on)) return send(res, 400, { error: 'Switch maps when the real world is loaded (not during a fresh season or a Chaos world).' }); const ok = map3Switch('switched on by ' + me.name); if (!ok) return send(res, 500, { error: 'The switch did not run (the backup could not be written). Nothing was changed.' }); audit(me.name, 'Switched to the real-border map'); return send(res, 200, { ok: true, msg: `The real-border map is live: ${PROV3.p.length} provinces. Everyone was moved across and their pages reload now.` }); }
    if (op === 'flag') { const k = String(b.k || ''); if (!Object.prototype.hasOwnProperty.call(FLAGS, k)) return send(res, 400, { error: 'Unknown switch.' }); S.config = { ...S.config, [k]: !!b.on }; publicCache = null; audit(me.name, `${FLAGS[k]} switched ${b.on ? 'on' : 'off'}`); msg = `${FLAGS[k]} is now ${b.on ? 'on' : 'off'}.`; if (k === 'popTerr' && b.on) { const n = tpInitAll(); if (n) msg += ` ${n} nations were split across their territories.`; } if (REAL_FLAGS.includes(k)) { if (k === 'climate' && b.on && !S.real.clim) S.real.clim = { T: core.CLIM.T0, hist: [], acc: {}, e0: 0 }; if (k === 'pandemic' && !b.on) S.real.pan = null; S.real.tH = 0; persist(); setTimeout(() => { try { broadcast('real', realView()); } catch (e) {} }, 50); } SW = null; publicCache = null; try { broadcast('config', effCfg()); } catch (e) {} }
    else if (op === 'pmvoid') { const m = S.pm.m.find(x => x.id === String(b.id || '')); if (!m) return send(res, 404, { error: 'That question is already settled.' }); const W = mkWorld(), tot = pmTotal(m); pmPay(W, m, null); S.pm.m = S.pm.m.filter(x => x !== m); S.pm.hist.unshift({ id: m.id, k: m.k, q: m.q, win: null, why: 'cancelled by the game staff', total: tot, t: Date.now(), paid: {} }); commit(W); audit(me.name, 'Prediction question cancelled, stakes returned', m.q, WP.moneyS(tot)); msg = 'Question cancelled. Every stake was returned.'; }
    else if (op === 'pcclose') { const id = String(b.id || ''), c = S.pc.co[id]; if (!c) return send(res, 404, { error: 'That company is no longer listed.' }); const W = mkWorld(); pcPayOut(W, id, 1, 'was taken off the exchange by the game staff'); commit(W); audit(me.name, 'Player company delisted, shareholders paid out', `${c.name} (${c.tick})`); msg = 'Company delisted. Every shareholder was paid out at the current price.'; }
    else if (op === 'repcancel') { const d = S.docs['nations/' + String(b.from || '')]; if (!d || !Array.isArray(d.repar)) return send(res, 404, { error: 'No such payment plan.' }); const n0 = d.repar.length; d.repar = d.repar.filter(r => r.to !== String(b.to || '')); if (!d.repar.length) delete d.repar; if (n0 === (d.repar || []).length) return send(res, 404, { error: 'No such payment plan.' }); audit(me.name, 'Peace treaty payments cancelled', `${d.name} → ${nationName(String(b.to || ''))}`); publicCache = null; msg = 'The remaining treaty payments were cancelled.'; }
    else if (op === 'demilclear') { const d = S.docs['nations/' + String(b.id || '')]; if (!d || !(d.demil > Date.now())) return send(res, 404, { error: 'That nation is not standing down.' }); delete d.demil; audit(me.name, 'Stand-down promise lifted', d.name); publicCache = null; msg = `${d.name} may declare war again.`; }
    else if (op === 'finipo') { const W = mkWorld(), now = Date.now(); finFix(); if (S.fin.ipo.cur) { S.fin.ipo.cur.open = now; ipoOpen(W, now); commit(W); msg = 'The IPO was listed now.'; } else if (ipoStart(W, now)) msg = 'A new IPO was announced.'; else return send(res, 400, { error: 'Every company on the list is already listed.' }); audit(me.name, 'IPO moved along by hand'); persist(); }
    else if (op === 'finma') { const W = mkWorld(), now = Date.now(); finFix(); if (S.fin.ma.cur && S.fin.ma.cur.ann && !S.fin.ma.cur.res) { maEnd(W, now); commit(W); msg = 'The vote was closed. The result is published within a minute, once the price has moved.'; } else if (!S.fin.ma.cur) { maStart(W, now); msg = 'A takeover bid is on its way: the price moves first and the news follows within a minute.'; } else msg = 'A takeover step is already under way. Try again in a minute.'; audit(me.name, 'Takeover moved along by hand'); persist(); }
    else if (op === 'tlreset') { TL = { v: 1, id: tlKey(), start: Date.now(), names: {}, frames: [] }; TL_CUR = {}; tlSnap(true); audit(me.name, 'World film restarted'); msg = 'The world film was restarted from now.'; }
    else return send(res, 400, { error: 'Unknown action.' });
    persist(); return send(res, 200, { ok: true, msg, ...view() });
  }
  if (p === '/api/admin/helpdesk') { // owner only (not in COADMIN_OK); nothing here is audit-logged, so it never shows on /fair
    if (req.method === 'GET') return send(res, 200, { list: hdView() });
    const b = await readBody(req, 12 * 1024), id = String(b.id || ''), T = S.helpdesk[id];
    if (!T) return send(res, 404, { error: 'That conversation no longer exists.' });
    let msg = 'Done.';
    if (b.op === 'reply') {
      const body = String(b.body || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 5000); if (!body) return send(res, 400, { error: 'Write an answer.' });
      const t = Date.now(), last = [...T.msgs].reverse().find(m => m.from === 'player'), subj = last ? (/^re:/i.test(last.subj) ? last.subj : 'Re: ' + last.subj).slice(0, 80) : 'Helpdesk';
      T.msgs = [...T.msgs, { id: rid(), t, from: 'staff', by: me.name, subj, body }].slice(-100); T.unread = false; T.last = t; if (b.close) T.open = false;
      if (S.users[id]) { S.mail[id] = [{ id: rid(), from: HD, to: id, t, subj, body, box: 'in', read: false }, ...(S.mail[id] || [])].slice(0, 200); sendTo(id, 'mail', { unread: S.mail[id].filter(m => m.box === 'in' && !m.read).length }); addNote(id, 'mail', `❓ The Helpdesk answered your question: ${subj}`, '/play#mail'); msg = 'Answer sent to their mail.'; }
      else msg = 'Saved, but this player has deleted their account, so nobody will receive it.';
    } else if (b.op === 'seen') T.unread = false;
    else if (b.op === 'close') { T.open = false; T.unread = false; msg = 'Marked as resolved.'; }
    else if (b.op === 'reopen') { T.open = true; msg = 'Reopened.'; }
    else if (b.op === 'delete') { delete S.helpdesk[id]; msg = 'Conversation deleted.'; }
    else return send(res, 400, { error: 'Unknown action.' });
    persist(); return send(res, 200, { ok: true, msg, list: hdView() });
  }
  if (p === '/api/admin/coadmins') { // the owner adds or removes co-admins and reads everything they have done
    if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' });
    if (req.method === 'POST') { const b = (req._body || await readBody(req, 2048)), q = String(b.who || '').trim().toLowerCase();
      let id = typeof b.id === 'string' && S.users[b.id] ? b.id : null; if (!id && q) id = Object.keys(S.users).find(k => (S.users[k].name || '').toLowerCase() === q || (S.users[k].email || '').toLowerCase() === q) || null;
      if (!id) return send(res, 404, { error: 'No player with that leader name or email.' }); const u = S.users[id];
      if (u.admin) return send(res, 400, { error: `${u.name} is already a full admin.` }); if (u.banned) return send(res, 400, { error: `${u.name} is banned.` });
      u.coadmin = !!b.on; audit(me.name, b.on ? 'Added a co-admin' : 'Removed a co-admin', u.name); persist();
      for (const c of [...clients]) if (c.uid === id) endStream(c); // their page reloads with (or without) the admin link
      if (b.on) addNote(id, 'admin', 'You are now a co-admin of World Powers. Open the admin page from the menu (More → Admin page). Everything you do there is recorded.');
    }
    return send(res, 200, { list: Object.entries(S.users).filter(([, u]) => u.coadmin && !u.admin).map(([id, u]) => ({ id, name: u.name, last: (S.meta[id] || {}).lastSeen || 0, acts: S.coLog.filter(x => x.id === id).length })), log: S.coLog.slice(0, 500), allowed: [...COADMIN_OK] });
  }
  if (p === '/api/admin/supporters') { // donations, claims and the PayPal check log
    if (req.method === 'GET') return send(res, 200, SUPP.adminView());
    const sb = (req._body || await readBody(req, 4096)), r = SUPP.adminAct(sb, me.name); if (r.error) return send(res, 400, r);
    audit(me.name, 'Supporters', sb.op, sb.op === 'cfg' ? 'PayPal settings' : String(sb.u || sb.id || sb.txn || '').slice(0, 60)); return send(res, 200, { ...r, view: SUPP.adminView() });
  }
  if (p === '/api/admin/viewas' && req.method === 'GET') {
    const id = new URL(req.url, 'http://x').searchParams.get('id') || ''; const u = Object.prototype.hasOwnProperty.call(S.users, id) ? S.users[id] : null; if (!u) return send(res, 404, { error: 'Unknown player.' });
    audit(me.name, 'Viewed the game as', u.name); return send(res, 200, { snap: snapshot(id), me: pub({ id, ...u }) });
  }
  const bi = p.match(/^\/api\/admin\/bug-img\/([a-z0-9]{8,40})$/);
  if (bi && req.method === 'GET') { const f = path.join(BUG_DIR, bi[1] + '.jpg'); if (!fs.existsSync(f)) return send(res, 404, { error: 'Not found.' }); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' }); return fs.createReadStream(f).pipe(res); }
  if (p === '/api/admin/boss-now' && req.method === 'POST') { // raise the Rising Power right away (skips the 48-hour breather after one falls)
    const W0 = mkWorld(), ids = Object.keys(W0.A), cur = ids.find(k => BOTS.isBot(k) && W0.A[k].ai && W0.A[k].ai.boss);
    if (cur) return send(res, 400, { error: `${W0.A[cur].name} is already the Rising Power.` });
    if (S.config.noAI) return send(res, 400, { error: 'All AI is turned off. Turn AI back on (Game settings) first.' }); 
    if (!ids.some(k => BOTS.isBot(k))) { const Ws = mkWorld(), sp = BOTS.spawn(Ws); if (!sp) return send(res, 400, { error: 'There are no AI nations to raise, and there is no land to start a new one.' }); Ws.welcome = null; commit(Ws); } // no AI left: start one, then raise it
    if (!ids.some(k => !BOTS.isBot(k))) return send(res, 400, { error: 'There are no player nations yet.' });
    S.bossFell = 0;
    const W = mkWorld(), b = BOTS.raiseBoss(W, W.cfg, '', true); if (!b) return send(res, 400, { error: 'Could not raise a Rising Power right now.' });
    commit(W); persist(); bossAnnounce(W, b);
    audit(me.name, 'Raised the Rising Power', W.A[b].name); return send(res, 200, { ok: true, name: W.A[b].name });
  }
  if (p === '/api/admin/casinotour' && req.method === 'POST') { if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' }); const b = await readBody(req, 256); const off = !(b && b.on === true); S.casino.tourOff = off; if (off) { S.casino.tour.top = {}; S.casino.tour.wk = czWeek(); } else { S.casino.tour.wk = czWeek(); S.casino.tour.top = {}; } audit(me.name, 'Weekly slots tournament', off ? 'switched off' : 'switched on'); persist(); return send(res, 200, { ok: true, off, msg: off ? 'The weekly slots tournament is off. No entries and no prizes until you turn it back on.' : 'The weekly slots tournament is on. A new week starts now.' }); }
  if (p === '/api/admin/monster' && req.method === 'POST') { if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' }); // Dec 7: the owner's screen surprises (a giant crab and friends). Purely visual: nothing in the game changes
    const b = await readBody(req, 4096) || {}, now = Date.now(), KS = ['crab', 'octo', 'whale', 'ufo', 'ducks', 'confetti', 'fireworks', 'balloons', 'money', 'snow', 'meteor'], k = KS.includes(b.k) ? b.k : 'crab';
    if ((S._monT || 0) > now - 8e3) return send(res, 429, { error: 'Give it a few seconds before the next one.' });
    const msg = MOD.clean(String(b.msg || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80)), d = { k, by: me.name, msg: msg || '', c: Math.floor(Math.random() * 4), dir: Math.random() < .5 ? 1 : -1, say: Math.floor(Math.random() * 8), t: now }, online = new Set(); for (const c of clients) if (c.uid) online.add(c.uid);
    if (b.to === 'all') { S._monT = now; broadcast('monster', d); audit(me.name, 'Sent a screen surprise', null, `${k} to everyone online`); return send(res, 200, { ok: 1, msg: `Sent to everyone online (${online.size}).` }); }
    const list = [...new Set((Array.isArray(b.to) ? b.to : [b.to]).map(String))].filter(u => S.users[u]).slice(0, 100); if (!list.length) return send(res, 400, { error: 'Pick at least one player.' });
    const got = list.filter(u => online.has(u)); if (!got.length) return send(res, 400, { error: list.length > 1 ? 'None of them are online right now.' : 'That player isn\'t online right now.' });
    S._monT = now; for (const u of got) sendTo(u, 'monster', d); audit(me.name, 'Sent a screen surprise', got.length === 1 ? got[0] : null, `${k} to ${got.length} player${got.length === 1 ? '' : 's'}`);
    return send(res, 200, { ok: 1, msg: `Sent to ${got.length} player${got.length === 1 ? '' : 's'}${got.length < list.length ? ` (${list.length - got.length} not online)` : ''}.` }); }
  if (p === '/api/admin/pirates' && req.method === 'POST') { if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' }); // Dec 7: the owner can send in a pirate fleet (or clear them) by hand
    const b = await readBody(req, 512) || {}, W = mkWorld(); W.PIR = S.pirates;
    if (b.op === 'clear') { const k = S.pirates.length; S.pirates.length = 0; W.pirch = true; commit(W); persist(); audit(me.name, 'Cleared pirate fleets', null, String(k)); return send(res, 200, { ok: 1, msg: `${k} pirate fleet${k === 1 ? '' : 's'} removed.` }); }
    if (b.op === 'remove') { const i = S.pirates.findIndex(p => p.id === String(b.id)); if (i < 0) return send(res, 404, { error: 'That fleet is gone.' }); S.pirates.splice(i, 1); W.pirch = true; commit(W); persist(); return send(res, 200, { ok: 1, msg: 'Fleet removed.' }); }
    const lv = Math.max(0, Math.min(2, Math.floor(Number(b.lv) || 0))); let pool = [];
    if (b.to && W.A[b.to]) pool = core.coastOf(W, b.to).map(Number); else for (let h = 0; h < core.P.length; h++) if (core.P[h] && core.isCoastal(h)) pool.push(h);
    const taken = new Set(S.pirates.map(p => p.h)); pool = pool.filter(h => !taken.has(h)); if (!pool.length) return send(res, 400, { error: b.to ? 'That nation has no free coast for a fleet.' : 'No free coast found.' }); if (S.pirates.length >= 12) return send(res, 400, { error: 'There are already 12 fleets at sea.' });
    const h = pool[Math.floor(Math.random() * pool.length)], L = core.PIRATE.lv[lv], now = Date.now(); S.pirates.push({ id: now.toString(36) + Math.random().toString(36).slice(2, 6), h, lv, t: now, until: now + core.PIRATE.lifeH * HOUR, hoard: 0, next: now + core.PIRATE.raidMin * 60e3 });
    W.pirch = true; commit(W); persist(); const o = core.owner(W, h), on = o && W.A[o]; if (b.say !== false) systemMessage(`🏴‍☠️ A ${L.n.toLowerCase()} (${L.ships} ships) was sighted off ${core.pname(h)}${on ? `, ${on.name}'s coast` : ''}. Any nation with a navy can hunt it for its bounty: Military page → Pirate fleets.`);
    audit(me.name, 'Sent a pirate fleet', on ? on.name : null, `${L.n} off ${core.pname(h)}`); return send(res, 200, { ok: 1, msg: `${L.n} sent to ${core.pname(h)}.` }); }
  if (p === '/api/admin/merch') { if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' });
    if (req.method === 'GET') return send(res, 200, { claims: S.merch.claims.slice(0, 200).map(c => ({ ...c, leader: (S.users[c.u] || {}).name || '', email: (S.users[c.u] || {}).email || '' })), stock: merchView(null).items });
    const b = await readBody(req, 512), c = S.merch.claims.find(x => x.id === String((b || {}).id)); if (!c) return send(res, 404, { error: 'No such claim.' });
    if (b.op === 'approve' && c.st === 'pending') c.st = 'approved'; else if (b.op === 'shipped' && (c.st === 'approved' || c.st === 'pending')) c.st = 'shipped';
    else if (b.op === 'refuse' && c.st !== 'refused' && c.st !== 'shipped') { c.st = 'refused'; const n = S.docs['nations/' + c.u]; if (n) { core.finSync(null, n); n.cash = (n.cash || 0) + c.price; core.finSync(null, n, 'merch'); n.badges = (n.badges || []).filter(x => x.k !== 'merch-' + c.item); (n.log = n.log || []).unshift({ t: Date.now(), x: `Your official gear claim was refused and ${WP.moneyS(c.price)} was refunded.` }); setDoc('nations', c.u, n); addNote(c.u, 'economy', `Your claim for official gear was refused and ${WP.moneyS(c.price)} has been refunded to your treasury.`); } }
    else return send(res, 400, { error: 'That change is not allowed.' });
    if (c.st === 'shipped') addNote(c.u, 'economy', `📦 Your official ${MERCH[c.item].n} is on its way!`);
    audit(me.name, 'Official gear: ' + b.op, c.name, `${MERCH[c.item].n} #${c.no}`); persist(); broadcast('merch', merchView(null).items); return send(res, 200, { ok: 1, st: c.st }); }
  if (p === '/api/admin/ncas' && req.method === 'POST') { // Dec 11 (owner only): nation casinos: switch, licence price, close or rename a casino
    if (!me.admin || res._co) return send(res, 403, { error: 'Only the owner can do that.' }); const b = await readBody(req, 1024), op = String(b.op || ''), c = S.ncas.c[String(b.u || '')];
    if (op === 'toggle') { S.config.ncas = !!b.on; audit(me.name, 'Nation casinos', null, b.on ? 'switched on' : 'switched off'); persist(); return send(res, 200, { ok: true, msg: b.on ? 'Nation casinos are open.' : 'Nation casinos are closed. Owners keep their vaults; nobody can bet until you switch them back on.' }); }
    if (op === 'world') { S.config.wcOn = !!b.on; audit(me.name, 'World Casino', null, b.on ? 'reopened' : 'closed'); persist(); return send(res, 200, { ok: true, msg: b.on ? 'The World Casino is open again alongside nation casinos.' : 'The World Casino is closed. All betting is at nation casinos.' }); }
    if (op === 'licence') { const v = Math.floor(+b.v); if (!(v >= 0 && v <= 1e13)) return send(res, 400, { error: 'Enter a price from $0 to $10T.' }); S.config.ncLic = v; audit(me.name, 'Nation casinos', 'licence price', WP.moneyS(v)); persist(); return send(res, 200, { ok: true, msg: `A licence now costs ${WP.moneyS(v)}.` }); }
    if (!c) return send(res, 400, { error: 'That casino no longer exists.' });
    if (op === 'close') { const nm = c.name, back = ncClose(c); addNote(c.u, 'economy', `🏛 An administrator closed ${nm}. ${WP.moneyS(back)} from the vault and jackpot went back to your treasury.`); audit(me.name, 'Closed a nation casino', nm, WP.moneyS(back)); persist(); return send(res, 200, { ok: true, msg: `${nm} is closed and ${WP.moneyS(back)} was returned to its owner.` }); }
    if (op === 'chatclear') { const x = ncX(c), k = (x.chat || []).length; x.chat = []; ncChatPush(c); audit(me.name, 'Cleared a casino chat', c.name, k + ' messages'); persist(); return send(res, 200, { ok: true, msg: `Casino chat cleared (${k} message${k === 1 ? '' : 's'}).` }); }
    if (op === 'gbclear') { const x = ncX(c), k = x.gb.length; x.gb = []; ncLog(c, 'warn', 'An administrator cleared the guest book.'); audit(me.name, 'Cleared a casino guest book', c.name, k + ' reviews'); persist(); return send(res, 200, { ok: true, msg: `Guest book cleared (${k} review${k === 1 ? '' : 's'}).` }); }
    if (op === 'tourend') { const x = ncX(c); if (!x.tour) return send(res, 400, { error: 'No tournament is running there.' }); x.tour.end = Date.now(); ncTourEnd(c); audit(me.name, 'Ended a casino tournament', c.name, ''); persist(); ncPush(); return send(res, 200, { ok: true, msg: 'Tournament ended and prizes paid.' }); }
    if (op === 'rename') { const old = c.name, nn = S.docs['nations/' + c.u]; c.name = ((nn && nn.name) || 'Nation') + ' Casino'; c.slogan = ''; ncLog(c, 'warn', 'An administrator reset the name and slogan.'); addNote(c.u, 'economy', `🏛 An administrator reset your casino's name and slogan.`); audit(me.name, 'Renamed a nation casino', old, c.name); persist(); ncPush(); return send(res, 200, { ok: true, msg: 'Name and slogan reset.' }); }
    return send(res, 400, { error: 'Unknown request.' }); }
  if (p === '/api/admin/cnight' && req.method === 'POST') { // Dec 11 (owner only): start a Casino Night when you want, cancel the next one, or switch the events off
    if (!me.admin || res._co) return send(res, 403, { error: 'Only the owner can do that.' }); const b = await readBody(req, 512), op = String(b.op || ''), C = S.cnight, now = Date.now();
    if (op === 'toggle') { S.config.casinoNights = !!b.on; audit(me.name, 'Casino Nights', null, b.on ? 'switched on' : 'switched off'); persist(); broadcast('config', effCfg()); cnLoop(); cnPush(); return send(res, 200, { ok: true, msg: b.on ? 'Casino Nights are on.' : 'Casino Nights are off. Anyone signed up was refunded.' }); }
    if (!cnOn()) return send(res, 400, { error: 'Casino Nights are switched off (or a season or Chaos world is running).' });
    if (op === 'start') { const kind = String(b.kind || 'bj'), K = CN_.kinds[kind], mins = Math.max(1, Math.min(180, Math.round(+b.mins || 10))); if (!K) return send(res, 400, { error: 'Unknown event.' }); if (C.cur) return send(res, 400, { error: `${CN_.kinds[C.cur.kind].n} is running right now. Wait until it ends.` });
      const old = C.next, keep = old && old.kind === kind ? old.ent : {}; if (old && old.kind !== kind) for (const u of Object.keys(old.ent)) { cnMoney(u, old.fee); addNote(u, 'event', `${CN_.kinds[old.kind].n} was rescheduled, so your entry fee was refunded.`); }
      const t = now + mins * 60e3; C.next = { id: 'cn' + t.toString(36), kind, start: t, fee: CN_.fee, ent: keep, warned: CN_.warnMin.filter(m => m >= mins), manual: 1 }; persist(); cnPush();
      systemMessage(`${K.ic} ${K.n} starts in ${mins} minute${mins === 1 ? '' : 's'}! Sign up now on the Casinos page. Entry ${WP.moneyS(CN_.fee)}, same for everyone; the pot goes to the top three.`); broadcast('announce', { text: `${K.n} starts in ${mins} minute${mins === 1 ? '' : 's'}. Sign up at the casino!` }); audit(me.name, 'Casino Night', K.n, `starts in ${mins} min`);
      return send(res, 200, { ok: true, msg: `${K.n} starts in ${mins} minutes. Everyone was told. It needs at least two players signed up.` }); }
    if (op === 'cancel') { const x = C.next; if (!x) return send(res, 400, { error: 'Nothing is scheduled.' }); for (const u of Object.keys(x.ent)) { cnMoney(u, x.fee); addNote(u, 'event', `${CN_.kinds[x.kind].n} was called off. Your entry fee was refunded.`); } C.next = null; audit(me.name, 'Casino Night', CN_.kinds[x.kind].n, 'cancelled'); cnSchedule(now); return send(res, 200, { ok: true, msg: 'Cancelled and refunded. The next one is back on the usual daily schedule.' }); }
    return send(res, 400, { error: 'Unknown request.' }); }
  if (p === '/api/admin/casino' && req.method === 'GET') { // Admin page → Casino
    const W = mkWorld(), players = Object.entries(W.A).filter(([u, n]) => n.casino && n.casino.played).map(([u, n]) => ({ name: n.name, leader: (S.users[u] || {}).name || '', ai: !!n.ai, played: n.casino.played, wagered: n.casino.wagered, net: n.casino.net, best: n.casino.best || 0, cash: Math.round(n.cash || 0) }));
    return send(res, 200, { ...S.casino, nc: { on: S.config.ncas !== false, wcOn: !!S.config.wcOn, licence: ncLic(), list: Object.values(S.ncas.c).map(c => ({ u: c.u, name: c.name, slogan: c.slogan, owner: (S.docs['nations/' + c.u] || {}).name || '?', vault: Math.floor(c.vault), jp: Math.floor(c.pr.jp || 0), net: Math.floor(c.s.net), wag: Math.floor(c.s.wag), plays: c.s.plays, open: ncOpenNow(c), t: c.t, lvl: NCX.lvl[ncX(c).lvl][0], lapsed: !!ncX(c).lapsed, chat: (ncX(c).chat || []).filter(m => !m.sys).length, gb: ncX(c).gb.length, tour: !!ncX(c).tour, sh: ncIssued(c) })) }, cn: { on: S.config.casinoNights !== false, can: cnOn(), kinds: CN_.kinds, fee: CN_.fee, next: S.cnight.next ? { kind: S.cnight.next.kind, start: S.cnight.next.start, count: Object.keys(S.cnight.next.ent).length, manual: !!S.cnight.next.manual } : null, cur: S.cnight.cur ? { kind: S.cnight.cur.kind, end: S.cnight.cur.end, count: Object.keys(S.cnight.cur.ent).length } : null }, players, limits: { min: WP.CASINO ? WP.CASINO.min : 1e4, max: WP.CASINO ? WP.CASINO.maxAbs : 1e9 } });
  }
  if (p === '/api/admin/season' && req.method === 'POST' && chaosOn()) return send(res, 423, CHAOS_LOCK);
  if (p === '/api/admin/season' && req.method === 'POST') { // Admin page → Seasons. The Hall of Fame itself has no edit or delete operation.
    const b = (req._body || await readBody(req, 16384)), op = String(b.op || ''), W = mkWorld(), clean = x => String(x == null ? '' : x).replace(/[\u0000-\u001f<>]/g, ' ').trim();
    if (op === 'list') return send(res, 200, { countdown: S.countdown, cur: seasonView(W, S.seasons.cur, null), curRaw: S.seasons.cur ? { ...S.seasons.cur, base: undefined, played: undefined, resv: undefined } : null, next: S.seasons.n + 1, hof: HOF, metrics: Object.fromEntries(Object.entries(SEASON_METRICS).map(([k, v]) => [k, { n: v.n, title: v.title, fresh: !!v.fresh }])), awards: { fresh: FRESH_AWARDS, normal: NORMAL_AWARDS }, freshActive: S.fresh || null, freshFile: fs.existsSync(FRESH_FILE), resv: (() => { const se = resvSe(); if (!se) return null; const rs = se.resv || {}; return { on: S.config.reserveOn !== false, open: resvOpen(), holdH: RESV.holdH, n: Object.keys(rs).length, list: res._co ? [] : Object.entries(rs).map(([u, r]) => ({ u, name: (S.users[u] || {}).name || '?', h: r.h, pn: (core.P[r.h] || {}).n || '?', cn: core.P[r.h] && PROV.countries ? PROV.countries[core.P[r.h].ci] || '' : '', t: r.t })).sort((x, y) => x.t - y.t) }; })() });
    if (op === 'resvdrop') { const se = resvSe(), u = String(b.u || ''); if (!se || !se.resv || !se.resv[u]) return send(res, 400, { error: 'That reservation no longer exists.' }); const nm = (S.users[u] || {}).name || u; delete se.resv[u]; persist(); publicCache = null; SW = null; audit(me.name, 'Removed a season reservation', nm, se.name); return send(res, 200, { ok: true }); }
    if (op === 'resvset') { S.config.reserveOn = !!b.on; persist(); broadcast('config', effCfg()); audit(me.name, 'Season reservations', null, b.on ? 'opened' : 'closed'); return send(res, 200, { ok: true }); }
    if (op === 'create') {
      if (S.seasons.cur) return send(res, 400, { error: 'A season is already scheduled or running. End or cancel it first.' });
      const fresh = !!b.fresh; if (fresh && S.fresh) return send(res, 400, { error: 'A fresh season world is still active. Restore the real world first.' }); if (fresh && !(+b.days > 0)) return send(res, 400, { error: 'A fresh-start season needs an end date (number of days), so the real world comes back on time.' });
      const metric = fresh ? 'final' : SEASON_METRICS[b.metric] && !SEASON_METRICS[b.metric].fresh ? b.metric : 'score', days = +b.days, startAt = b.startAt ? +new Date(b.startAt) : 0, start = startAt && startAt > Date.now() ? startAt : Date.now();
      if (b.startAt && !Number.isFinite(startAt)) return send(res, 400, { error: 'That start time is not a valid date.' });
      const n = S.seasons.n + 1, name = clean(b.name).slice(0, 60) || `Season ${n}`, num_ = v => Math.max(0, Math.min(1e12, Math.round(+v || 0)));
      const se = { id: crypto.randomBytes(5).toString('hex'), n, name, msg: clean(b.msg).slice(0, 300), metric, who: b.who === 'all' ? 'all' : 'players', start, end: days > 0 ? start + Math.min(365, days) * 864e5 : 0, prizes: (Array.isArray(b.prizes) ? b.prizes : []).slice(0, 10).map(num_), xp: (Array.isArray(b.xp) ? b.xp : []).slice(0, 10).map(v => Math.min(1e6, num_(v))), cats: (Array.isArray(b.cats) ? b.cats : []).filter(k => (fresh ? FRESH_AWARDS : NORMAL_AWARDS).includes(k)).slice(0, 6), fresh, award: Object.fromEntries(Object.entries(b.award && typeof b.award === 'object' ? b.award : {}).filter(([k]) => (fresh ? FRESH_AWARDS : NORMAL_AWARDS).includes(k)).map(([k, v]) => [k, { cash: num_((v || {}).cash), xp: Math.min(1e6, num_((v || {}).xp)) }])), titles: b.titles !== false, announce: b.announce !== false, status: 'scheduled', base: {}, by: me.name, created: Date.now() };
      S.seasons.cur = se; S.seasons.n = n; audit(me.name, start > Date.now() + 5000 ? 'Scheduled a season' : 'Started a season', name);
      if (start <= Date.now() + 5000) { seasonBegin(W); if (se.status === 'failed') { const err = se.err; S.seasons.cur = null; S.seasons.n = n - 1; persist(true); return send(res, 500, { error: 'The season could not start: ' + err + ' The real world was not changed.' }); } } else { persist(); if (se.announce) { const t = fresh ? `🏆 ${name} starts ${new Date(start).toUTCString().slice(0, 22)} UTC. Everyone starts fresh in a brand-new world, and your real nation will be saved and returned with your prizes.${S.config.reserveOn !== false ? ' Reserve your starting spot now: tap the season banner.' : ''}` : `🏆 ${name} starts ${new Date(start).toUTCString().slice(0, 22)} UTC. Nations will be ranked by ${SEASON_METRICS[metric].n.toLowerCase()}.`; systemMessage(t); broadcast('announce', { text: t }); } }
      return send(res, 200, { ok: true });
    }
    if (op === 'countdown') { // the countdown banner players see at the top of every page
      if (b.off) { S.countdown = null; persist(); broadcast('config', effCfg()); audit(me.name, 'Removed the countdown banner', ''); return send(res, 200, { ok: true }); }
      if (b.remind) { const c = S.countdown; if (!c || c.at + 2 * HOUR <= Date.now()) return send(res, 400, { error: 'There is no countdown banner to remind people about.' }); c.id = crypto.randomBytes(4).toString('hex'); c.reminded = Date.now(); persist(); broadcast('config', effCfg()); audit(me.name, 'Reminded everyone about the countdown', c.text); return send(res, 200, { ok: true, countdown: c }); } // a new id brings the banner back for everyone who closed it
      const text = clean(b.text).slice(0, 120) || 'The next season starts in', at = Math.round(+b.at);
      if (!Number.isFinite(at) || at <= Date.now() + 30e3) return send(res, 400, { error: 'Pick a time in the future for the countdown to end.' });
      if (at > Date.now() + 365 * 864e5) return send(res, 400, { error: 'The countdown can run for at most a year.' });
      S.countdown = { id: crypto.randomBytes(4).toString('hex'), text, at, by: me.name, t: Date.now() }; persist(); broadcast('config', effCfg());
      audit(me.name, 'Set the countdown banner', `${text} · ${new Date(at).toUTCString().slice(0, 22)} UTC`); return send(res, 200, { ok: true, countdown: S.countdown });
    }
    if (op === 'restore') { // emergency: bring the real world back now, without prizes
      if (b.confirm !== 'RESTORE') return send(res, 400, { error: 'Type RESTORE to confirm.' });
      if (!S.fresh && !fs.existsSync(FRESH_FILE)) return send(res, 400, { error: 'There is no saved real world waiting to be restored.' });
      const se0 = S.seasons.cur; freshDropW(W);
      try { freshRestore(me.name, 'emergency restore'); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      if (se0 && se0.fresh && se0.grants) { for (const [u, g] of Object.entries(se0.grants)) { const paid = seasonGrant(u, g); addNote(u, 'event', `🏆 ${se0.name}: ${g.lines.length ? 'you ' + g.lines.join('; ') : 'you took part'}.${paid ? '' : ' Found a nation to receive your rewards.'}`); } S.seasons.cur = null; audit(me.name, 'Season ended', se0.name + ' (prizes paid after a manual restore)'); persist(true); } // the season had already finished and was recorded: pay its prizes
      else if (se0 && se0.fresh) { S.seasons.cur = null; if (se0.n === S.seasons.n) S.seasons.n = Math.max(HOF.length, se0.n - 1); persist(true); }
      systemMessage('🌍 The real world has been restored by the administrators. Everything is back as it was when the season began.'); broadcast('config', effCfg()); return send(res, 200, { ok: true });
    }
    const se = S.seasons.cur; if (!se) return send(res, 404, { error: 'There is no season right now.' });
    if (op === 'end') { if (se.status !== 'live') return send(res, 400, { error: 'This season has not started yet. Cancel it instead.' }); const e = seasonFinish(W, me.name); commit(W); return send(res, 200, { ok: true, entry: e }); }
    if (op === 'cancel') { if (se.fresh && S.fresh) { freshDropW(W); try { freshRestore(me.name, 'season cancelled'); } catch (e) { return send(res, e.status || 500, { error: e.message }); } }
      S.seasons.cur = null; if (se.n === S.seasons.n) S.seasons.n = Math.max(HOF.length, se.n - 1); persist(); broadcast('config', effCfg()); audit(me.name, 'Cancelled a season (nothing recorded)', se.name); if (se.announce && b.announce !== false) systemMessage(`${se.name} has been cancelled.`); return send(res, 200, { ok: true }); }
    if (op === 'extend') { const d = +b.days; if (!(d > 0) || !se.end) return send(res, 400, { error: 'Only seasons with an end date can be extended.' }); se.end += Math.min(90, d) * 864e5; persist(); audit(me.name, 'Extended a season', `${se.name} by ${d} days`); if (se.announce) systemMessage(`⏳ ${se.name} has been extended. It now ends ${new Date(se.end).toUTCString().slice(0, 22)} UTC.`); return send(res, 200, { ok: true }); }
    if (op === 'rename') { const nm = clean(b.name).slice(0, 60); if (!nm) return send(res, 400, { error: 'Give the season a name.' }); const old = se.name; se.name = nm; if (b.msg != null) se.msg = clean(b.msg).slice(0, 300);
      // fix the name in the announcements already posted in chat too
      let fixed = 0; if (old && old !== nm) { const doc = S.docs['chat/_system']; if (doc && Array.isArray(doc.m)) { doc.m = doc.m.map(x => { if (x && typeof x.x === 'string' && x.x.includes(old)) { fixed++; return { ...x, x: x.x.split(old).join(nm) }; } return x; }); if (fixed) setDoc('chat', '_system', doc); } }
      persist(); broadcast('config', effCfg()); audit(me.name, 'Renamed the season', `${old} → ${nm}`); return send(res, 200, { ok: true, fixed }); }
    return send(res, 400, { error: 'Unknown operation.' });
  }
  if (p === '/api/admin/poll' && req.method === 'POST') { // Admin page → Polls: questions sent to every player
    const b = (req._body || await readBody(req, 32768)), op = String(b.op || ''), clean = x => String(x == null ? '' : x).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim();
    const find = () => S.polls.find(x => x.id === b.id);
    if (op === 'list') return send(res, 200, { opVotes: opVoteTotals(), polls: S.polls, players: Object.keys(S.users).filter(id => !S.users[id].banned && S.docs['nations/' + id]).length });
    if (op === 'create') {
      const title = clean(b.title).slice(0, 120), intro = clean(b.intro).slice(0, 600); if (!title) return send(res, 400, { error: 'Give the poll a title.' });
      const qs = (Array.isArray(b.questions) ? b.questions : []).slice(0, 10).map(x => ({ q: clean(x && x.q).slice(0, 300), opts: (Array.isArray(x && x.opts) ? x.opts : []).map(o => clean(o).slice(0, 120)).filter(Boolean).slice(0, 8), multi: !!(x && x.multi), other: !!(x && x.other) })).filter(x => x.q && (x.opts.length >= 2 || (x.other && !x.opts.length)));
      if (!qs.length) return send(res, 400, { error: 'Add at least one question with two or more answers (or a written answer).' });
      const hrs = +b.hours, q = { id: crypto.randomBytes(6).toString('hex'), t: Date.now(), by: me.name, title, intro, questions: qs, active: true, ends: hrs > 0 ? Date.now() + Math.min(24 * 30, hrs) * HOUR : 0, answers: {}, skips: {} };
      S.polls.unshift(q); S.polls = S.polls.slice(0, 100); persist(); audit(me.name, 'Sent a poll to players', title); broadcast('poll', pollPublic(q)); return send(res, 200, { ok: true, id: q.id });
    }
    const q = find(); if (!q) return send(res, 404, { error: 'Poll not found.' });
    if (op === 'close') { q.active = false; persist(); broadcast('pollend', { id: q.id }); return send(res, 200, { ok: true }); }
    if (op === 'reopen') { q.active = true; if (q.ends && q.ends < Date.now()) q.ends = 0; persist(); broadcast('poll', pollPublic(q)); return send(res, 200, { ok: true }); }
    if (op === 'delete') { S.polls = S.polls.filter(x => x !== q); persist(); broadcast('pollend', { id: q.id }); audit(me.name, 'Deleted a poll', q.title); return send(res, 200, { ok: true }); }
    return send(res, 400, { error: 'Unknown action.' });
  }
  if (p === '/api/admin/finance' && req.method === 'POST') { // Admin page → Money: donations and expenses shown on the public Fair play page
    const b = (req._body || await readBody(req, 8192)), op = String(b.op || '');
    const clean = x => String(x == null ? '' : x).replace(/[\u0000-\u001f]/g, ' ').trim();
    const entry = (e = {}) => { const amt = Math.round(Math.abs(+b.amount) * 100) / 100; if (!isFinite(amt) || amt <= 0 || amt > 1e7) throw new Error('Enter an amount above $0.'); const label = clean(b.label).slice(0, 80); if (!label) throw new Error('Add a short description.');
      const d = Date.parse(String(b.date || '')); return { ...e, kind: b.kind === 'expense' ? 'expense' : 'donation', amount: amt, label, note: clean(b.note).slice(0, 300), date: isFinite(d) ? d : Date.now() }; };
    try {
      if (op === 'add') { const e = entry({ id: crypto.randomBytes(6).toString('hex'), t: Date.now() }); S.finance.unshift(e); S.finance.sort((x, y) => y.date - x.date); S.finance = S.finance.slice(0, 2000); persist(); audit(me.name, 'Added ' + e.kind, e.label, '$' + e.amount); return send(res, 200, { ok: true, finance: S.finance }); }
      if (op === 'edit') { const i = S.finance.findIndex(x => x.id === b.id); if (i < 0) return send(res, 404, { error: 'Entry not found.' }); S.finance[i] = entry(S.finance[i]); S.finance.sort((x, y) => y.date - x.date); persist(); audit(me.name, 'Edited ' + S.finance[i].kind, S.finance[i].label, '$' + S.finance[i].amount); return send(res, 200, { ok: true, finance: S.finance }); }
      if (op === 'del') { const i = S.finance.findIndex(x => x.id === b.id); if (i < 0) return send(res, 404, { error: 'Entry not found.' }); const [e] = S.finance.splice(i, 1); persist(); audit(me.name, 'Deleted ' + e.kind, e.label, '$' + e.amount); return send(res, 200, { ok: true, finance: S.finance }); }
      if (op === 'list') return send(res, 200, { ok: true, finance: S.finance });
    } catch (e) { return send(res, 400, { error: e.message }); }
    return send(res, 400, { error: 'Unknown action.' });
  }
  if (p === '/api/admin/crisis' && req.method === 'POST') { // Admin page → World crises
    const b = (req._body || await readBody(req, 4096)), op = String(b.op || '');
    if (op === 'start') { const cr = crisisStart(String(b.key), b.hours, String(b.diff || ''), me.name); audit(me.name, 'Started world crisis', WP.CRISES[cr.key].n, `${Math.round((cr.end - cr.start) / HOUR)}h · ${cr.diff} · goal ${WP.moneyS(cr.goal)}`); return send(res, 200, { ok: true }); }
    if (op === 'settings') { const c = crisisCfg(); if (b.auto != null) c.auto = !!b.auto; if (isFinite(+b.everyD) && b.everyD !== '') c.everyD = Math.max(.5, Math.min(30, +b.everyD)); if (isFinite(+b.hours) && b.hours !== '') c.hours = Math.max(2, Math.min(96, Math.round(+b.hours))); if (WP.CRISIS.diff[b.diff]) c.diff = b.diff; if (Array.isArray(b.types)) c.types = b.types.filter(k => WP.CRISES[k]);
      S.config.crisis = c; if (b.nextH != null && isFinite(+b.nextH) && b.nextH !== '') S.nextCrisis = Date.now() + Math.max(0, +b.nextH) * HOUR; persist(); audit(me.name, 'Changed world crisis settings', JSON.stringify(c)); return send(res, 200, { ok: true }); }
    if (op === 'gstart') { gamesStart(b.hours, me.name); audit(me.name, 'Started the World Games', null, `${b.hours || gamesCfg().hours}h`); return send(res, 200, { ok: true }); }
    if (op === 'gend') { if (!S.games || S.games.over) return send(res, 400, { error: 'The World Games are not on.' }); const W = mkWorld(); if (b.cancel) { S.games = null; W.gch = true; systemMessage('The World Games were called off.'); } else { if (S.games.v2) { W.G = S.games; for (const ev of core.gOrd(S.games)) if (!(S.games.res || {})[ev]) core.gamesRun(W, ev, rng); } gamesFinish(W); } commit(W); audit(me.name, 'Ended the World Games', null, b.cancel ? 'cancelled' : 'medals awarded'); return send(res, 200, { ok: true }); }
    if (op === 'gsettings') { const c = gamesCfg(); if (b.auto != null) c.auto = !!b.auto; if (isFinite(+b.everyD) && b.everyD !== '') c.everyD = Math.max(.5, Math.min(30, +b.everyD)); if (isFinite(+b.hours) && b.hours !== '') c.hours = Math.max(2, Math.min(96, Math.round(+b.hours))); S.config.games = c; persist(); audit(me.name, 'Changed World Games settings', JSON.stringify(c)); return send(res, 200, { ok: true }); }
    if (op === 'pstart' || op === 'pend') { if (S.config.pandemic !== true) return send(res, 400, { error: 'Switch on Real world: pandemics first (Features tab).' }); const W = mkWorld(); W.REAL = S.real; let msg;
      if (op === 'pstart') { if (S.real.pan) return send(res, 400, { error: 'An outbreak is already under way.' }); const t = typeof b.target === 'string' && W.A[b.target] ? b.target : null; let p; try { p = core.panStart(W, t, rng, { R0: +b.R0 > 1 && +b.R0 <= 4 ? +b.R0 : undefined }); } catch (e) { if (e.user) return send(res, 400, { error: e.message }); throw e; } if (!p) return send(res, 400, { error: 'No nation to start it in.' }); msg = `${p.name} started in ${W.A[p.origin].name}.`; systemMessage(`🦠 OUTBREAK: the ${p.name} has been found in ${W.A[p.origin].name}. Choose your response on the World Situation page.`); }
      else { if (!S.real.pan) return send(res, 400, { error: 'There is no outbreak.' }); const h = core.panEnd(W, 'the World Health Council declared it over'); msg = `${h.name} ended.`; }
      commit(W); persist(); broadcast('real', realView()); audit(me.name, op === 'pstart' ? 'Started a pandemic' : 'Ended the pandemic', msg); return send(res, 200, { ok: true, msg }); }
    if (op === 'climset') { if (S.config.climate !== true) return send(res, 400, { error: 'Switch on Real world: climate first (Features tab).' }); const T = +b.T; if (!(T >= 1 && T <= 4.5)) return send(res, 400, { error: 'Choose a temperature from 1.0 to 4.5 °C.' }); S.real.clim = S.real.clim || { T: core.CLIM.T0, hist: [], acc: {}, e0: 0 }; S.real.clim.T = Math.round(T * 100) / 100; S.real.clim.hist = [...(S.real.clim.hist || []), [Date.now(), S.real.clim.T]].slice(-168); persist(); broadcast('real', realView()); audit(me.name, 'Set the world temperature', `${T} °C`); return send(res, 200, { ok: true, msg: `World warming set to +${T} °C.` }); }
    if (op === 'dstrike') { const W = mkWorld(); const t = typeof b.target === 'string' && Object.prototype.hasOwnProperty.call(W.A, b.target) ? b.target : null; const rec = disasterStrike(W, t, String(b.kind || ''), +b.cat || 0); if (!rec) return send(res, 400, { error: 'No nation to strike.' }); commit(W); audit(me.name, 'Triggered a disaster', rec.name, `${rec.kind} at ${rec.place}`); return send(res, 200, { ok: true }); }
    if (op === 'nukeacc') { const W = mkWorld(); const t = typeof b.target === 'string' && Object.prototype.hasOwnProperty.call(W.A, b.target) ? b.target : null; const pool = t ? [t] : Object.keys(W.A).filter(k => W.A[k].nuke); if (!pool.length) return send(res, 400, { error: 'No nation has a nuclear program.' }); if (t && !W.A[t].nuke) return send(res, 400, { error: `${W.A[t].name} has no nuclear program.` }); const r = nukeAccidentNow(W, pool[Math.floor(rng() * pool.length)]); commit(W); audit(me.name, 'Triggered a nuclear accident', r.name, r.place); return send(res, 200, { ok: true }); }
    if (op === 'camps') { const c = { ...CAMP_DEF, ...(S.config.campCfg || {}) }, was = JSON.stringify({ on: S.config.camps !== false, ...c }); if (b.on != null) S.config.camps = !!b.on;
      if (isFinite(+b.max) && b.max !== '') c.max = Math.max(1, Math.min(50, Math.round(+b.max))); if (b.perPlayer != null) c.perPlayer = !!b.perPlayer; if (isFinite(+b.everyMin) && b.everyMin !== '') c.everyMin = Math.max(10, Math.min(1440, Math.round(+b.everyMin))); if (isFinite(+b.lifeH) && b.lifeH !== '') c.lifeH = Math.max(2, Math.min(168, Math.round(+b.lifeH)));
      S.config.campCfg = c; campApply(); if (S.nextCamp && S.nextCamp > Date.now() + c.everyMin * 60e3 * 1.4) S.nextCamp = Date.now() + c.everyMin * 60e3; audit(me.name, 'Rebel camps', 'settings', `${was} → ${JSON.stringify({ on: S.config.camps !== false, ...c })}`); persist(); broadcast('config', effCfg()); return send(res, 200, { ok: true }); }
    if (op === 'campspawn') { campApply(); const W = mkWorld(), k = Math.max(1, Math.min(20, Math.round(+b.n || 1))); let made = 0; const was = WP.CAMP.max; WP.CAMP.max = Math.max(WP.CAMP.max, S.camps.length + k); for (let i = 0; i < k; i++) if (core.campSpawn(W, rng)) made++; WP.CAMP.max = was; if (made) { commit(W); persist(); broadcast('camps', S.camps); } audit(me.name, 'Rebel camps', 'added', made + ' camp' + (made === 1 ? '' : 's')); return send(res, 200, { ok: true, made }); }
    if (op === 'campclear') { const n = S.camps.length; S.camps.length = 0; persist(); broadcast('camps', S.camps); audit(me.name, 'Rebel camps', 'cleared', n + ' camps removed'); return send(res, 200, { ok: true }); }
    if (op === 'dsettings') { const c = disCfg(); if (b.auto != null) c.auto = !!b.auto; if (isFinite(+b.everyH) && b.everyH !== '') c.everyH = Math.max(1, Math.min(168, +b.everyH)); S.config.dis = c; persist(); audit(me.name, 'Changed disaster settings', JSON.stringify(c)); return send(res, 200, { ok: true }); }
    if (op === 'blocdisband') { const bl = S.blocs[String(b.id)]; if (!bl || !Object.prototype.hasOwnProperty.call(S.blocs, String(b.id))) return send(res, 404, { error: 'No such alliance.' }); const W = mkWorld(); for (const m of bl.members || []) if (W.A[m]) { W.A[m].bloc = null; W.changed.add(m); } delete S.blocs[bl.id]; W.bch = true; commit(W); systemMessage(`The alliance ${bl.name} was disbanded by the administrators.`); audit(me.name, 'Disbanded alliance', bl.name); return send(res, 200, { ok: true }); }
    const cr = S.crisis; if (!cr || cr.over) return send(res, 400, { error: 'There is no world crisis under way.' });
    if (op === 'extend') { const h = Math.max(1, Math.min(48, Math.round(+b.hours || 6))); cr.end += h * HOUR; persist(); broadcast('crisis', crisisView()); audit(me.name, 'Extended world crisis', WP.CRISES[cr.key].n, `+${h}h`); return send(res, 200, { ok: true }); }
    if (op === 'goal') { const g = Math.round(+b.goal); if (!(g >= 1e6)) return send(res, 400, { error: 'Enter a goal of at least $1M.' }); cr.goal = g; persist(); broadcast('crisis', crisisView()); audit(me.name, 'Changed world crisis goal', WP.CRISES[cr.key].n, WP.moneyS(g)); const W = mkWorld(); crisisCheck(W); commit(W); return send(res, 200, { ok: true }); }
    if (op === 'end') { const W = mkWorld(); const res_ = b.result === 'success' ? true : b.result === 'fail' ? false : null; crisisFinish(W, res_, res_ === null ? 'by the administrators' : ''); commit(W); audit(me.name, 'Ended world crisis', WP.CRISES[cr.key].n, b.result || 'cancel'); return send(res, 200, { ok: true }); }
    return send(res, 400, { error: 'Unknown action.' });
  }
  if (p === '/api/admin/boss' && req.method === 'POST') { // Admin page → Rising Power
    const b = (req._body || await readBody(req, 4096)), op = String(b.op || '');
    const W = mkWorld(), id = Object.keys(W.A).find(k => BOTS.isBot(k) && W.A[k].ai && W.A[k].ai.boss);
    if (op === 'settings') {
      const c = b.settings || {}, bs = { ...BOTS.BOSS_DEF, ...(S.config.boss || {}) };
      if (['auto', 'manual'].includes(c.mode)) bs.mode = c.mode;
      for (const k of ['str', 'aggr']) if (c[k] != null && isFinite(+c[k])) bs[k] = Math.max(k === 'aggr' ? 0 : .25, Math.min(k === 'str' ? 5 : 3, +c[k]));
      for (const [k, lo, hi] of [['def', 1, 4], ['atk', 1, 4], ['coal', 0, 20], ['heal', 0, 6]]) if (c[k] != null && isFinite(+c[k])) bs[k] = Math.max(lo, Math.min(hi, +c[k]));
      if (['yes', 'no'].includes(c.dome)) bs.dome = c.dome;
      if (['yes', 'deter', 'no'].includes(c.nukes)) bs.nukes = c.nukes;
      if (c.target != null) bs.target = typeof c.target === 'string' && Object.prototype.hasOwnProperty.call(W.A, c.target) ? c.target : '';
      if (c.breatherH != null && isFinite(+c.breatherH)) bs.breatherH = Math.max(0, Math.min(720, Math.round(+c.breatherH)));
      const was = JSON.stringify(S.config.boss || {}); S.config.boss = bs; if (b.auto != null) S.config.aiBoss = !!b.auto && !S.config.noAI; persist();
      audit(me.name, 'Changed Rising Power settings', `${was} → ${JSON.stringify(bs)}${b.auto != null ? ` · auto spawn ${S.config.aiBoss ? 'on' : 'off'}` : ''}`); return send(res, 200, { ok: true });
    }
    if (op === 'raise') {
      if (id) return send(res, 400, { error: `${W.A[id].name} is already the Rising Power. Retire it first.` });
      const want = typeof b.pick === 'string' && BOTS.isBot(b.pick) && W.A[b.pick] ? b.pick : '';
      if (!Object.keys(W.A).some(k => BOTS.isBot(k))) return send(res, 400, { error: 'There are no AI nations to raise. Turn AI nations on first.' });
      if (!Object.keys(W.A).some(k => !BOTS.isBot(k))) return send(res, 400, { error: 'There are no player nations yet.' });
      if (S.config.noAI) return send(res, 400, { error: 'All AI is turned off. Turn AI back on (Game settings) first.' }); 
      S.bossFell = 0;
      const W2 = mkWorld(), nb = BOTS.raiseBoss(W2, W2.cfg, want, true); if (!nb) return send(res, 400, { error: 'Could not raise a Rising Power right now.' });
      commit(W2); persist(); bossAnnounce(W2, nb);
      audit(me.name, 'Raised the Rising Power', W2.A[nb].name); return send(res, 200, { ok: true, name: W2.A[nb].name });
    }
    if (!id) return send(res, 400, { error: 'There is no Rising Power right now.' });
    const n = W.A[id];
    if (op === 'retire') {
      n.ai.boss = false; n.ai.isolated = 0; n.ai.exBoss = Date.now(); delete n.ai.defX; delete n.ai.atkX; core.touch(W, id); S.bossFell = Date.now(); if (b.stopAuto) S.config.aiBoss = false; commit(W); persist();
      if (b.announce !== false) systemMessage(`🕊 ${n.name}'s foreign backers have pulled out. It is no longer the Rising Power.`);
      audit(me.name, 'Retired the Rising Power', n.name + (b.stopAuto ? ' (auto spawn off)' : '')); return send(res, 200, { ok: true });
    }
    if (op === 'grant') {
      const g = b.grant || {}, lim = { cash: 5e10, troops: 5e6, air: 5e4, ships: 5e4, tech: 20, fort: 12 }, done = [];
      for (const [k, mx] of Object.entries(lim)) { const x = Math.round(+g[k] || 0); if (!x) continue; const v = Math.max(-mx, Math.min(mx, x));
        if (k === 'fort') n.fort = Math.max(0, Math.min(12, (n.fort || 0) + v)); else n[k] = Math.max(0, (n[k] || 0) + v); done.push(`${k} ${v > 0 ? '+' : ''}${v}`); }
      { const x = Math.max(-1e6, Math.min(1e6, Math.round(+g.res || 0))); if (x) { n.res = n.res || {}; for (const r of ['oil', 'steel', 'food', 'goods']) n.res[r] = Math.max(0, (n.res[r] || 0) + x); done.push(`resources ${x > 0 ? '+' : ''}${x} each`); } }
      if (Number.isInteger(g.rank) && g.rank >= 0 && g.rank < WP.RANKS.length) { n.xp = WP.RANKS[g.rank][0]; done.push(`rank set to ${WP.RANKS[g.rank][1]}`); }
      if (g.heal) { n.approval = Math.max(n.approval, 70); n.stability = Math.max(n.stability, 70); n.regroup = 0; done.push('morale restored'); }
      if (!done.length) return send(res, 400, { error: 'Nothing to change.' });
      core.touch(W, id); commit(W); audit(me.name, 'Adjusted the Rising Power', `${n.name}: ${done.join(', ')}`); return send(res, 200, { ok: true });
    }
    if (op === 'cmd') {
      let r; try { r = BOTS.bossCommand(W, id, { kind: String(b.kind || ''), v: b.v, force: !!b.force, target: ['mil', 'infra', 'stock'].includes(b.target) ? b.target : 'mil' }, W.cfg); }
      catch (e) { if (e.user || e.message) return send(res, 400, { error: e.message }); throw e; }
      commit(W); audit(me.name, 'Ordered the Rising Power', `${b.kind}${b.v && W.A[b.v] ? ' → ' + W.A[b.v].name : ''}`);
      const tn = (W.A[b.v] || {}).name || 'the target'; return send(res, 200, { ok: true, msg: ({ war: `${n.name} declared war on ${tn}. Its forces must mobilize (about 10 minutes) before they can strike.`, peace: `${n.name} offered peace to ${tn}.` })[b.kind] || (r && r.msg) || 'Order carried out.' });
    }
    return send(res, 400, { error: 'Unknown request.' });
  }
  if (p === '/api/admin/peace' && req.method === 'POST') {
    const b = (req._body || await readBody(req, 1024)), A_ = S.docs['nations/' + b.a], B_ = S.docs['nations/' + b.b];
    if (typeof b.a !== 'string' || typeof b.b !== 'string' || b.a === b.b || !A_ || !B_ || !Object.prototype.hasOwnProperty.call(S.docs, 'nations/' + b.a) || !Object.prototype.hasOwnProperty.call(S.docs, 'nations/' + b.b)) return send(res, 400, { error: 'Pick two nations.' });
    const t = Date.now(); for (const [x, y] of [[A_, b.b], [B_, b.a]]) { x.rel = x.rel || {}; x.rel[y] = { ...(x.rel[y] || {}), peace: t }; }
    setDoc('nations', b.a, A_); setDoc('nations', b.b, B_); systemMessage(`🕊 The administrators have imposed peace between ${A_.name} and ${B_.name}.`);
    audit(me.name, 'Forced peace', `${A_.name} ↔ ${B_.name}`); return send(res, 200, { ok: true });
  }
  // Dec 4: cancel a peace offer one nation made to another (for an offer sent by mistake). The war goes on.
  if (p === '/api/admin/peace-cancel' && req.method === 'POST') {
    const b = (req._body || await readBody(req, 1024)), A_ = typeof b.a === 'string' && Object.prototype.hasOwnProperty.call(S.docs, 'nations/' + b.a) ? S.docs['nations/' + b.a] : null, B_ = typeof b.b === 'string' && Object.prototype.hasOwnProperty.call(S.docs, 'nations/' + b.b) ? S.docs['nations/' + b.b] : null;
    if (!A_ || !B_ || b.a === b.b) return send(res, 400, { error: 'Pick two nations.' }); const r_ = (A_.rel || {})[b.b]; if (!r_ || !r_.peace) return send(res, 400, { error: `${A_.name} has no open peace offer to ${B_.name}.` });
    r_.peace = 0; setDoc('nations', b.a, A_); addNote(b.a, 'diplo', `🕊 The administrators cancelled your peace offer to ${B_.name}. The war goes on.`); addNote(b.b, 'diplo', `🕊 ${A_.name}'s peace offer was cancelled by the administrators. The war goes on.`);
    audit(me.name, 'Cancelled peace offer', `${A_.name} → ${B_.name}`); return send(res, 200, { ok: true });
  }
  // ---------- admin fix-it tools: repair one nation, an alliance, the whole world; compensate players ----------
  if (p === '/api/admin/land' && req.method === 'POST') { // Dec 8: Players → a nation → Land: the owner can return a nation's provinces to unclaimed land (never its capital). Audited, and the player is told.
    if (!me.admin) return send(res, 403, { error: 'Only the owner can do that.' }); const b = await readBody(req, 65536) || {}, id = String(b.id || ''), key = 'nations/' + id; if (!Object.prototype.hasOwnProperty.call(S.docs, key) || !S.docs[key]) return send(res, 404, { error: 'Unknown nation.' });
    const W = mkWorld(), n = W.A[id]; if (!n) return send(res, 404, { error: 'Unknown nation.' });
    const list = () => core.hexesOf(W, id).map(Number).map(h => ({ h, name: core.pname(h), dev: core.devLvl(n, h), cap: h == n.cap, out: !!(n.outposts && n.outposts[h]), leg: !!core.legacy(n, h) })).sort((x, y) => (y.cap - x.cap) || (x.dev - y.dev) || x.name.localeCompare(y.name));
    if (b.op === 'list') return send(res, 200, { land: list(), seen: (S.meta[id] || {}).lastSeen || 0 });
    if (b.op !== 'release') return send(res, 400, { error: 'Unknown action.' });
    const own = new Set(core.hexesOf(W, id).map(Number)), want = [...new Set((Array.isArray(b.hexes) ? b.hexes : []).map(Number))].filter(h => own.has(h) && h != n.cap).slice(0, 2000); if (!want.length) return send(res, 400, { error: 'Pick at least one province (the capital can\'t be released).' });
    const gone = []; for (const h of want) { const nm = core.pname(h); if (core.idleDrop(W, id, h)) gone.push(nm); } if (!gone.length) return send(res, 400, { error: 'Nothing was released.' });
    (n.log = n.log || []).unshift({ t: Date.now(), x: `The administrators returned ${gone.length} of your provinces to unclaimed land.` }); n.log = n.log.slice(0, 60); W.changed.add(id); commit(W);
    audit(me.name, 'Released land', n.name, `${gone.length} province${gone.length === 1 ? '' : 's'}: ${gone.slice(0, 40).join(', ')}${gone.length > 40 ? '…' : ''}`);
    if (b.tell !== false && S.users[id]) addNote(id, 'diplo', `🛠 The administrators returned ${gone.length} of your provinces to unclaimed land: ${gone.slice(0, 12).join(', ')}${gone.length > 12 ? ` and ${gone.length - 12} more` : ''}.`);
    persist(); return send(res, 200, { ok: true, n: gone.length, land: list() }); }
  if (p === '/api/admin/fix' && req.method === 'POST') { // Players → a nation → Fix problems (also works on AI nations)
    const b = (req._body || await readBody(req, 2048)), id = String(b.id || ''), key = 'nations/' + id; if (!Object.prototype.hasOwnProperty.call(S.docs, key) || !S.docs[key]) return send(res, 404, { error: 'Unknown nation.' });
    const n = S.docs[key], ops = Array.isArray(b.ops) ? b.ops.map(String) : [], done = [], t = Date.now();
    if (ops.includes('rogue')) { const was = Math.round(n.aggr || 0); n.rogue = 0; n.rogueT = 0; n.aggr = 0; done.push(`rogue status cleared, aggression ${was} → 0`); }
    if (ops.includes('sanctions')) { n.embargo = 0; n.armsEmb = 0; if ((n.aggr || 0) >= 50) n.aggr = 40; done.push('sanctions, embargo and arms embargo lifted'); }
    if (ops.includes('wars')) { let k = 0; n.rel = n.rel || {}; for (const [v, r] of Object.entries(n.rel)) { const o = S.docs['nations/' + v]; const or = o && o.rel && o.rel[id] || {}; const w = Math.max((r && r.war) || 0, or.war || 0); if (!w) continue; if ((r.peace || 0) > w && (or.peace || 0) > w) continue; n.rel[v] = { ...r, peace: t }; if (o) { o.rel = o.rel || {}; o.rel[id] = { ...or, peace: t }; setDoc('nations', v, o); } k++; } done.push(`${k} war${k === 1 ? '' : 's'} ended`); }
    if (ops.includes('nuke')) { n.nuked = null; n.fallout = 0; n.winter = 0; n.rad = null; delete n.rads; done.push('nuclear damage, fallout, winter and radiation cleared'); }
    if (ops.includes('shield')) { const h = Math.max(1, Math.min(168, Math.round(+b.hours || 24))); n.shield = Math.max(n.shield || 0, t + h * HOUR); done.push(`protected from attack for ${h} hours`); }
    if (ops.includes('cooldowns')) { n.cd = {}; done.push('cooldowns reset'); }
    if (ops.includes('unrest')) { n.approval = Math.max(n.approval || 0, 60); n.stability = Math.max(n.stability || 0, 60); done.push('approval and stability raised to at least 60'); }
    if (!done.length) return send(res, 400, { error: 'Choose at least one fix.' });
    setDoc('nations', id, n); audit(me.name, 'Fixed nation', n.name, done.join('; '));
    if (b.tell && S.users[id]) addNote(id, 'diplo', `🛠 The administrators fixed a problem with your nation: ${done.join(', ')}.`);
    return send(res, 200, { ok: true, done });
  }
  if (p === '/api/admin/blocs' && req.method === 'GET') { // Alliances tab
    const nm = id => (S.docs['nations/' + id] || {}).name || (S.users[id] || {}).name || '?';
    return send(res, 200, { blocs: Object.values(S.blocs || {}).map(b => ({ id: b.id, name: b.name, tag: b.tag, leader: b.leader, co: (b.co || []).filter(m => (b.members || []).includes(m)), members: (b.members || []).map(m => ({ id: m, name: nm(m), seen: (S.meta[m] || {}).lastSeen || 0 })), bank: b.bank || 0, done: Object.keys(b.done || {}).length, proj: b.proj ? { k: b.proj.k, stage: b.proj.stage } : null, open: !!b.open, created: b.created || 0, log: (b.log || []).slice(0, 15) })) });
  }
  if (p === '/api/admin/bloc' && req.method === 'POST') {
    const b = (req._body || await readBody(req, 2048)), bl = Object.prototype.hasOwnProperty.call(S.blocs || {}, String(b.bid)) ? S.blocs[String(b.bid)] : null; if (!bl) return send(res, 404, { error: 'That alliance no longer exists.' });
    const v = String(b.v || ''), nm = id => (S.docs['nations/' + id] || {}).name || '?', blog = x => { bl.log = [{ t: Date.now(), x }, ...(bl.log || [])].slice(0, 30); }, mem = () => (bl.members || []).includes(v);
    let msg = '';
    switch (String(b.op)) {
      case 'leader': if (!mem()) return send(res, 400, { error: 'Choose a member.' }); bl.leader = v; bl.co = (bl.co || []).filter(m => m !== v); blog(`The administrators made ${nm(v)} the leader.`); addNote(v, 'diplo', `You are now the leader of ${bl.name}.`); msg = `${nm(v)} now leads ${bl.name}`; break;
      case 'co': { if (!mem() || v === bl.leader) return send(res, 400, { error: 'Choose a member who is not the leader.' }); const co = (bl.co || []).filter(m => bl.members.includes(m)); if (b.on === false) { bl.co = co.filter(m => m !== v); blog(`The administrators removed ${nm(v)} as co-leader.`); msg = `${nm(v)} is no longer a co-leader`; } else { if (co.includes(v)) return send(res, 400, { error: 'Already a co-leader.' }); if (co.length >= 2) return send(res, 400, { error: 'An alliance can have 2 co-leaders. Remove one first.' }); co.push(v); bl.co = co; blog(`The administrators made ${nm(v)} a co-leader.`); addNote(v, 'diplo', `⭐ You are now a co-leader of ${bl.name}.`); msg = `${nm(v)} is now a co-leader`; } break; }
      case 'rename': { const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 28), tag = String(b.tag || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); if (name.length < 3) return send(res, 400, { error: 'Names need at least 3 characters.' }); if (tag.length < 2) return send(res, 400, { error: 'The tag needs 2 to 4 letters or numbers.' }); if (Object.values(S.blocs).some(x => x !== bl && (x.name.toLowerCase() === name.toLowerCase() || x.tag === tag))) return send(res, 400, { error: 'Another alliance already uses that name or tag.' }); msg = `renamed ${bl.name} [${bl.tag}] → ${name} [${tag}]`; bl.name = name; bl.tag = tag; blog('The administrators renamed the alliance.'); break; }
      case 'kick': { if (!mem()) return send(res, 400, { error: 'Not a member.' }); bl.members = bl.members.filter(m => m !== v); bl.co = (bl.co || []).filter(m => m !== v); const n = S.docs['nations/' + v]; if (n) { n.bloc = null; setDoc('nations', v, n); } addNote(v, 'diplo', `The administrators removed you from the alliance ${bl.name}.`); blog(`The administrators removed ${nm(v)}.`);
        if (!bl.members.length) { delete S.blocs[bl.id]; msg = `removed ${nm(v)}; the alliance was empty and was closed`; break; }
        if (bl.leader === v) { bl.leader = bl.co[0] || bl.members[0]; bl.co = bl.co.filter(m => m !== bl.leader); blog(`${nm(bl.leader)} is the new leader.`); addNote(bl.leader, 'diplo', `You are now the leader of ${bl.name}.`); }
        msg = `removed ${nm(v)} from ${bl.name}`; break; }
      case 'bank': { const amt = Math.round(+b.amt); if (!isFinite(amt) || Math.abs(amt) > 1e13) return send(res, 400, { error: 'Enter an amount (use a minus sign to take money out).' }); const was = bl.bank || 0; bl.bank = Math.max(0, was + amt); blog(`The administrators ${amt >= 0 ? 'added' : 'removed'} ${WP.moneyS(Math.abs(bl.bank - was))} ${amt >= 0 ? 'to' : 'from'} the treasury.`); msg = `treasury ${WP.moneyS(was)} → ${WP.moneyS(bl.bank)}`; break; }
      case 'project': { if (!bl.proj) return send(res, 400, { error: 'No project is being built.' }); bl.proj.next = 0; blog('The administrators finished the current building stage.'); msg = 'current project stage finished early'; break; }
      case 'disband': { if (String(b.confirm) !== 'DISBAND') return send(res, 400, { error: 'Type DISBAND to confirm.' }); const ref = String(b.refund) === 'members' ? 'members' : 'none', each = ref === 'members' && bl.members.length ? Math.floor((bl.bank || 0) / bl.members.length) : 0;
        for (const m of bl.members) { const n = S.docs['nations/' + m]; if (n) { n.bloc = null; if (each) n.cash = (n.cash || 0) + each; setDoc('nations', m, n); } addNote(m, 'diplo', `The administrators disbanded the alliance ${bl.name}${each ? `; you received ${WP.moneyS(each)} from its treasury` : ''}.`); }
        delete S.blocs[bl.id]; msg = `disbanded ${bl.name}${each ? `, ${WP.moneyS(each)} to each member` : ''}`; break; }
      default: return send(res, 400, { error: 'Unknown alliance action.' });
    }
    persist(); sendBlocs(); audit(me.name, 'Alliance: ' + msg, bl.name); return send(res, 200, { ok: true, msg });
  }
  if (p === '/api/admin/give' && req.method === 'POST') { // compensation, to one player or every player
    const b = (req._body || await readBody(req, 4096)), cash = Math.round(+b.cash || 0), xp = Math.round(+b.xp || 0), res_ = {}, note = String(b.note || '').trim().slice(0, 300);
    for (const r of ['food', 'oil', 'steel', 'goods', 'mun']) { const v = Math.round(+((b.res || {})[r]) || 0); if (v) res_[r] = v; }
    if (!(cash > 0) && !(xp > 0) && !Object.values(res_).some(v => v > 0)) return send(res, 400, { error: 'Enter something to give.' });
    if (cash < 0 || xp < 0 || Object.values(res_).some(v => v < 0)) return send(res, 400, { error: 'Amounts must be positive. To take something away, edit the nation instead.' });
    if (cash > 1e12 || xp > 1e6 || Object.values(res_).some(v => v > 1e9)) return send(res, 400, { error: 'That is more than the safety limit ($1T cash, 1M XP, 1B of a resource per player).' });
    let ids; if (b.to === 'all') ids = Object.keys(S.users).filter(id => !S.users[id].banned && S.docs['nations/' + id]); else { const id = String(b.to || ''); if (!S.users[id] || !S.docs['nations/' + id]) return send(res, 404, { error: 'That player has no nation.' }); ids = [id]; }
    const parts = [cash ? WP.moneyS(cash) : '', ...Object.entries(res_).map(([r, v]) => `${WP.num(v)} ${r === 'mun' ? 'munitions' : r}`), xp ? `${WP.num(xp)} XP` : ''].filter(Boolean).join(', ');
    for (const id of ids) { const n = S.docs['nations/' + id]; core.finSync(null, n); n.cash = (n.cash || 0) + cash; core.finSync(null, n, 'rewards'); n.xp = (n.xp || 0) + xp; n.res = n.res || {}; for (const [r, v] of Object.entries(res_)) n.res[r] = (n.res[r] || 0) + v; setDoc('nations', id, n); addNote(id, 'diplo', `🎁 Gift from the administrators: ${parts}.${note ? ' ' + note : ''}`); }
    audit(me.name, b.to === 'all' ? `Gave every player (${ids.length})` : 'Gave a player', b.to === 'all' ? null : (S.users[ids[0]] || {}).name, parts + (note ? ` — “${note}”` : ''));
    if (b.to === 'all' && b.announce) systemMessage(`🎁 Every leader received ${parts} from the administrators.${note ? ' ' + note : ''}`);
    return send(res, 200, { ok: true, n: ids.length, parts });
  }
  if (p === '/api/admin/cleanup' && req.method === 'POST') { // World → Repair tools
    const b = (req._body || await readBody(req, 1024)), op = String(b.op || ''), t = Date.now(), all = Object.entries(S.docs).filter(([k, d]) => k.startsWith('nations/') && d); let msg = '';
    if (op === 'wars') { let k = 0; const touched = new Set(); for (const [key, n] of all) { const id = key.slice(8); for (const [v, r] of Object.entries(n.rel || {})) { const o = S.docs['nations/' + v]; const or = (o && o.rel && o.rel[id]) || {}; const w = Math.max((r && r.war) || 0, or.war || 0); if (!w || ((r.peace || 0) > w && (or.peace || 0) > w)) continue; n.rel[v] = { ...r, peace: t }; touched.add(id); if (o) { o.rel = o.rel || {}; o.rel[id] = { ...or, peace: t }; touched.add(v); } k++; } } for (const id of touched) setDoc('nations', id, S.docs['nations/' + id]); systemMessage('🕊 The administrators have ended every war. The world is at peace.'); msg = `ended every war (${k})`; }
    else if (op === 'nukes') { let k = 0; for (const [key, n] of all) if (n.nuked || n.fallout || n.winter || n.rad || n.rads) { n.nuked = null; n.fallout = 0; n.winter = 0; n.rad = null; delete n.rads; setDoc('nations', key.slice(8), n); k++; } S.nukes = []; msg = `cleared nuclear effects on ${k} nations`; }
    else if (op === 'rogue') { let k = 0; for (const [key, n] of all) if ((n.rogue || 0) > t || (n.aggr || 0) >= 50) { n.rogue = 0; n.rogueT = 0; n.aggr = Math.min(n.aggr || 0, 20); setDoc('nations', key.slice(8), n); k++; } msg = `cleared rogue and sanctioned status on ${k} nations`; }
    else if (op === 'bm') { let k = 0, back = 0; for (const x of S.bm.list) { if (x.exp > t && x.q > 0) { const n = S.docs['nations/' + x.seller]; if (n) { n.res = n.res || {}; n.res[x.r] = (n.res[x.r] || 0) + x.q; setDoc('nations', x.seller, n); back++; } k++; } } S.bm.list = []; bmCast(); msg = `cleared ${k} black-market listings (goods returned to ${back} sellers)`; }
    else if (op === 'audit') { try { return send(res, 200, { ok: true, audit: gameAudit() }); } catch (e) { logErr('audit: ' + e.message); return send(res, 500, { error: 'The check-up failed: ' + e.message }); } }
    else if (op === 'health' || op === 'healthfix') {
      const fix = op === 'healthfix', found = [], numF = ['cash', 'pop', 'troops', 'ships', 'air', 'spies', 'xp', 'tech', 'infra', 'fort', 'approval', 'stability', 'aggr', 'debt', 'unemp', 'infl', 'tax', 'gdp'];
      for (const [key, n] of all) { const id = key.slice(8); let ch = false;
        for (const f of numF) if ((n[f] == null && ['cash', 'pop', 'xp'].includes(f)) || (n[f] != null && (typeof n[f] !== 'number' || !Number.isFinite(n[f])) && !(typeof n[f] === 'string' && n[f].trim() !== '' && Number.isFinite(+n[f])))) { found.push(`${n.name}: ${f} is broken (${n[f]})`); if (fix) { n[f] = f === 'approval' || f === 'stability' ? 50 : f === 'tax' ? 20 : 0; ch = true; } }
        for (const r of Object.keys(n.res || {})) if (!Number.isFinite(+n.res[r]) || n.res[r] < 0) { found.push(`${n.name}: ${r} is ${n.res[r]}`); if (fix) { n.res[r] = Math.max(0, +n.res[r] || 0); ch = true; } }
        for (const f of ['approval', 'stability']) if (Number.isFinite(+n[f]) && (n[f] < 0 || n[f] > 100)) { found.push(`${n.name}: ${f} out of range (${Math.round(n[f])})`); if (fix) { n[f] = Math.max(0, Math.min(100, n[f])); ch = true; } }
        if (n.bloc && !(S.blocs[n.bloc] && (S.blocs[n.bloc].members || []).includes(id))) { found.push(`${n.name}: points at an alliance it is not in`); if (fix) { n.bloc = null; ch = true; } }
        for (const gk of ['vp', 'craps']) if (n[gk] && n[gk].t && t - n[gk].t > 6 * HOUR) { found.push(`${n.name}: ${gk === 'vp' ? 'video poker' : 'craps'} round stuck for hours`); if (fix) { n.cash = (n.cash || 0) + (n[gk].bet || 0) + (n[gk].odds || 0); n[gk] = null; ch = true; } }
        if (n.bj && n.bj.t && t - n.bj.t > 6 * HOUR) { found.push(`${n.name}: blackjack hand stuck for hours`); if (fix) { n.cash = (n.cash || 0) + (n.bj.bet || 0); n.bj = null; ch = true; } }
        for (const v of Object.keys(n.rel || {})) if (!S.docs['nations/' + v]) { if (fix) { delete n.rel[v]; ch = true; } }
        for (const f of ['troops', 'ships', 'air', 'spies']) if (Number.isFinite(+n[f]) && n[f] < 0) { found.push(`${n.name}: negative ${f} (${Math.round(n[f])})`); if (fix) { n[f] = 0; ch = true; } }
        if (Number.isFinite(+n.cash) && Math.abs(n.cash) > 1e15) found.push(`${n.name}: an impossible treasury (${WP.moneyS(n.cash)}); check how it got there before fixing it by hand`);
        for (const [k, ct] of Object.entries(n.cd || {})) if (typeof ct === 'number' && ct - Date.now() > 30 * 864e5) { found.push(`${n.name}: a cooldown (${k}) set more than 30 days ahead`); if (fix) { n.cd[k] = Date.now(); ch = true; } }
        if ((n.shield || 0) - Date.now() > 8 * 864e5) { found.push(`${n.name}: an attack shield longer than a week`); if (fix) { n.shield = Date.now() + 24 * HOUR; ch = true; } }
        if (n.uw) for (const k of Object.keys(n.uw)) if (!WP.UWONDERS[k]) { found.push(`${n.name}: building an unknown wonder (${k})`); if (fix) { delete n.uw[k]; ch = true; } }
        if (ch) setDoc('nations', id, n); }
      for (const t of Object.values(S.poker.tables)) for (let i = 0; i < t.seats.length; i++) { const st = t.seats[i]; if (st && !st.bot && !String(st.u).startsWith('house:') && !S.docs['nations/' + st.u]) { /* Dec 8: house dealers aren't nations, so they're never flagged */ found.push(`${t.name}: a seat belongs to a nation that no longer exists`); if (fix) { try { PK.foldOut(t, i, Date.now()); } catch (e) { } t.seats[i] = null; } } }
      for (const bl of Object.values(S.blocs || {})) { const live = (bl.members || []).filter(m => S.docs['nations/' + m]); if (live.length !== (bl.members || []).length) { found.push(`${bl.name}: lists ${bl.members.length - live.length} nation(s) that no longer exist`); if (fix) bl.members = live; }
        for (const m of live) { const n = S.docs['nations/' + m]; if (n.bloc !== bl.id) { found.push(`${bl.name}: ${n.name} is a member but its nation points elsewhere`); if (fix) { const other = n.bloc && S.blocs[n.bloc] && S.blocs[n.bloc].members.includes(m); if (other) bl.members = bl.members.filter(x => x !== m); else { n.bloc = bl.id; setDoc('nations', m, n); } } } }
        if (fix && !bl.members.length) { delete S.blocs[bl.id]; continue; }
        if (!bl.members.includes(bl.leader)) { found.push(`${bl.name}: its leader is not a member`); if (fix) bl.leader = (bl.co || []).find(m => bl.members.includes(m)) || bl.members[0]; }
        if ((bl.co || []).some(m => !bl.members.includes(m) || m === bl.leader)) { found.push(`${bl.name}: stale co-leader entries`); if (fix) bl.co = bl.co.filter(m => bl.members.includes(m) && m !== bl.leader); }
        if (!Number.isFinite(+bl.bank) || bl.bank < 0) { found.push(`${bl.name}: treasury is ${bl.bank}`); if (fix) bl.bank = Math.max(0, +bl.bank || 0); } }
      if (fix) { persist(); sendBlocs(); try { blocRepair(); } catch (e) {} audit(me.name, 'World health check: fixed', null, found.length ? found.slice(0, 40).join('; ') : 'nothing to fix'); }
      return send(res, 200, { ok: true, found, fixed: fix });
    }
    else return send(res, 400, { error: 'Unknown repair.' });
    persist(); audit(me.name, 'World repair: ' + msg); return send(res, 200, { ok: true, msg });
  }
  if (p === '/api/admin/poker') { // Casino tab → Poker
    if (req.method === 'POST') { const b = (req._body || await readBody(req, 256)); if (b.op === 'cashout') { pkCashAll('The administrators closed the poker tables for a moment'); audit(me.name, 'Poker: cashed out every table'); return send(res, 200, { ok: true }); } return send(res, 400, { error: 'Unknown action.' }); }
    const nm = u => (S.docs['nations/' + u] || {}).name || (S.users[u] || {}).name || '?';
    return send(res, 200, { rake: S.poker.rake, hands: S.poker.hands, tables: Object.values(S.poker.tables).map(t => ({ id: t.id, name: t.name, sb: t.sb, bb: t.bb, seats: t.seats.map(x => x ? { name: nm(x.u), stack: x.stack, sitOut: !!x.sitOut } : null), live: !!(t.hand && !t.hand.done), pot: t.hand ? PK.potTotal(t.hand) : 0, hist: t.hist.slice(0, 5).map(h => ({ t: h.t, pot: h.pot, rake: h.rake, win: h.win.map(w => ({ name: nm(w.u), amt: w.amt, hand: w.hand })) })) })),
      top: Object.entries(S.poker.stats).map(([u, x]) => ({ name: nm(u), ...x })).sort((a, b) => b.net - a.net).slice(0, 10) });
  }
  if (p === '/api/admin/fires-out' && req.method === 'POST') { const n = Object.keys(S.burn).length; S.burn = {}; S.strikes = []; persist(); broadcast('firesout', {}); audit(me.name, 'Put out all fires', null, `${n} burning provinces`); return send(res, 200, { ok: true, n }); }
  if (p === '/api/admin/backup' && req.method === 'GET') {
    audit(me.name, 'Downloaded a backup');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="world-powers-backup-${today()}.json"`, 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(S));
  }
  const bm = p.match(/^\/api\/admin\/backups\/(world-\d{4}-\d{2}-\d{2}\.json|backup-before-wipe-\d+\.json)$/);
  if (bm && req.method === 'GET') {
    const f = path.join(BACKUP_DIR, bm[1]); if (!fs.existsSync(f)) { const g = path.join(DATA_DIR, bm[1]); if (!fs.existsSync(g)) return send(res, 404, { error: 'Not found.' }); }
    audit(me.name, 'Downloaded backup', bm[1]);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${bm[1]}"`, 'Cache-Control': 'no-store' });
    return fs.createReadStream(fs.existsSync(f) ? f : path.join(DATA_DIR, bm[1])).pipe(res);
  }
  if (req.method !== 'POST') return send(res, 404, { error: 'Not found.' });
  const b = req._body || await readBody(req, 16 * 1024);
  const u = typeof b.id === 'string' && Object.prototype.hasOwnProperty.call(S.users, b.id) ? S.users[b.id] : null;
  const target = u ? u.name : null;
  switch (p) {
    case '/api/admin/player': {
      if (!u) return send(res, 404, { error: 'Unknown player.' });
      return send(res, 200, { id: b.id, name: u.name, email: me.admin ? u.email : undefined, admin: !!u.admin, banned: !!u.banned, mutedUntil: u.mutedUntil || 0, created: u.created, meta: S.meta[b.id] || {}, nation: S.docs['nations/' + b.id] || null, flags: S.flags.filter(f => f.uid === b.id).slice(0, 100), reports: S.reports.filter(r => r.about === b.id).slice(0, 50) });
    }
    case '/api/admin/nation': { if (chaosOn() && req.method === 'POST') return send(res, 423, CHAOS_LOCK);
      const n = S.docs['nations/' + b.id]; if (!u || !n) return send(res, 404, { error: 'That player has no nation.' });
      const changes = [], pt = b.patch || {};
      for (const k of NUM_FIELDS) if (pt[k] != null && pt[k] !== '' && isFinite(+pt[k])) { const v = +pt[k]; if (v !== n[k]) { changes.push(`${k}: ${Math.round((n[k] || 0) * 100) / 100} → ${v}`); n[k] = v; } }
      if (pt.res && typeof pt.res === 'object') { n.res = n.res || {}; for (const r of ['food', 'oil', 'steel', 'goods', 'mun']) if (pt.res[r] != null && pt.res[r] !== '' && isFinite(+pt.res[r])) { const v = +pt.res[r]; if (v !== n.res[r]) { changes.push(`${r}: ${Math.round(n.res[r])} → ${v}`); n.res[r] = v; } } }
      if (typeof pt.name === 'string' && pt.name.trim() && pt.name.trim() !== n.name) { changes.push(`name: ${n.name} → ${pt.name.trim().slice(0, 28)}`); n.name = pt.name.trim().slice(0, 28); }
      n.approval = Math.max(0, Math.min(100, n.approval)); n.stability = Math.max(0, Math.min(100, n.stability)); n.tax = Math.max(5, Math.min(50, Math.round(n.tax)));
      if (b.resetCooldowns) { n.cd = {}; changes.push('cooldowns reset'); }
      setDoc('nations', b.id, n); audit(me.name, 'Edited nation', target, changes.join('; ') || 'no changes');
      return send(res, 200, { ok: true });
    }
    case '/api/admin/reset-nation': { if (chaosOn() && req.method === 'POST') return send(res, 423, CHAOS_LOCK); try { pkStandUser(b.id, null); } catch (e) {} if (!u) return send(res, 404, { error: 'Unknown player.' }); setDoc('nations', b.id, null); audit(me.name, 'Reset nation', target); return send(res, 200, { ok: true }); }
    case '/api/admin/ipbans': { // the block list, and (with an id) one player's networks with who else uses each
      const OG = ownerGroup(), hideOwn = !me.admin; const others = ip => Object.entries(S.meta).filter(([k, m]) => m && (m.ips || []).some(x => ipNorm(x) === ipNorm(ip)) && S.users[k] && !(hideOwn && OG.has(k))).map(([k]) => ({ id: k, name: S.users[k].name, banned: !!S.users[k].banned }));
      const list = S.ipBans.map(x => ({ ...x, accounts: x.ip.endsWith('*') ? Object.entries(S.meta).filter(([k, m]) => m && S.users[k] && (m.ips || []).some(y => ipMatch(y, x.ip))).map(([k]) => S.users[k].name) : others(x.ip).map(o => o.name) }));
      const mine = u && hideOwn && OG.has(b.id) ? [] : u ? ((S.meta[b.id] || {}).ips || []).map(ip => ({ ip, blocked: ipBlocked(ip), others: others(ip).filter(o => o.id !== b.id) })) : null;
      return send(res, 200, { list, mine, myIp: ipOf(req) }); }
    case '/api/admin/ipblock': {
      const ips = (Array.isArray(b.ips) ? b.ips : [b.ip]).map(x => ipNorm(x)).filter(Boolean).slice(0, 20); if (!ips.length) return send(res, 400, { error: 'Type an address.' });
      for (const ip of ips) if (!/^[0-9a-f:.]{2,45}\*?$/.test(ip) || ip === '*') return send(res, 400, { error: `"${ip}" is not an address. Use something like 203.0.113.7, or 203.0.113.* for a whole range.` });
      const mine = ipOf(req); if (ips.some(ip => ipMatch(mine, ip))) return send(res, 400, { error: 'That would block your own network. (Admins are never locked out, but this is probably a mistake.)' });
      let n = 0; for (const ip of ips) if (!S.ipBans.some(x => x.ip === ip)) { S.ipBans.unshift({ ip, note: String(b.note || '').slice(0, 120), by: me.name, t: Date.now(), who: u ? u.name : null }); n++; }
      S.ipBans = S.ipBans.slice(0, 500);
      for (const c of [...clients]) if (c.ip && ipBlocked(c.ip) && !(S.users[c.uid] || {}).admin) endStream(c); // anyone on a blocked network is disconnected now
      persist(); audit(me.name, 'Blocked network', `${ips.join(', ')}${u ? ' (' + u.name + ')' : ''}${b.note ? ' — ' + String(b.note).slice(0, 80) : ''}`); return send(res, 200, { ok: true, added: n }); }
    case '/api/admin/ipunblock': { const ip = ipNorm(b.ip); const before = S.ipBans.length; S.ipBans = S.ipBans.filter(x => x.ip !== ip); if (S.ipBans.length === before) return send(res, 404, { error: 'That address is not blocked.' }); persist(); audit(me.name, 'Unblocked network', ip); return send(res, 200, { ok: true }); }
    case '/api/admin/ban': case '/api/admin/unban': {
      if (p === '/api/admin/ban') try { pkStandUser(b.id, null); } catch (e) {}
      if (!u || b.id === me.id) return send(res, 400, { error: 'Unknown player.' });
      if (p.endsWith('/ban')) {
        u.banned = true; for (const [t, s] of Object.entries(S.sessions)) if (s.uid === b.id) delete S.sessions[t];
        for (const c of COLS) if (S.docs[c + '/' + b.id]) setDoc(c, b.id, null);
        for (const c of clients) if (c.uid === b.id) endStream(c);
        broadcast('user', { id: b.id, name: null }); audit(me.name, 'Banned player', target);
      } else { u.banned = false; broadcast('user', { id: b.id, name: pubName(b.id) }); audit(me.name, 'Unbanned player', target); }
      persist(); return send(res, 200, { ok: true });
    }
    case '/api/admin/mute': {
      if (!u || b.id === me.id) return send(res, 400, { error: 'Unknown player.' });
      const h = Math.max(0, Math.min(24 * 30, +b.hours || 0)); u.mutedUntil = h ? Date.now() + h * HOUR : 0; persist();
      if (h) addNote(b.id, 'economy', `You have been muted in chat and mail for ${h} hour${h === 1 ? '' : 's'} by the administrators.`);
      audit(me.name, h ? `Muted for ${h}h` : 'Unmuted', target); return send(res, 200, { ok: true });
    }
    case '/api/admin/kick': {
      if (!u || b.id === me.id) return send(res, 400, { error: 'Unknown player.' });
      for (const [t, s] of Object.entries(S.sessions)) if (s.uid === b.id) delete S.sessions[t];
      for (const c of clients) if (c.uid === b.id) endStream(c); persist(); audit(me.name, 'Kicked (signed out)', target); return send(res, 200, { ok: true });
    }
    case '/api/admin/clear-user-chat': { if (!u) return send(res, 404, { error: 'Unknown player.' }); setDoc('chat', b.id, null); audit(me.name, 'Deleted chat messages', target); return send(res, 200, { ok: true }); }
    case '/api/admin/bug-done': { const x = S.bugs.find(y => y.id === b.bug); if (x) { x.done = !x.done; persist(); } return send(res, 200, { ok: true }); }
    case '/api/admin/schedule-add': {
      const type = String(b.type || ''); if (!BOOSTS[type] && !(type.startsWith('event:') && WP.EVENTS[type.slice(6)])) return send(res, 400, { error: 'Choose what to schedule.' });
      const start = +b.start, hours = +b.hours; if (!isFinite(start) || start < Date.now() - 60e3 || start > Date.now() + 60 * 864e5) return send(res, 400, { error: 'Choose a start time within the next 60 days.' });
      if (!(hours >= .5 && hours <= 168)) return send(res, 400, { error: 'Length must be between 30 minutes and 7 days.' });
      const x = { id: rid(), type, start, end: start + hours * HOUR, label: String(b.label || '').trim().slice(0, 60) || (BOOSTS[type] || WP.EVENTS[type.slice(6)].n) };
      S.schedule.push(x); persist(); audit(me.name, 'Scheduled', x.label, new Date(start).toUTCString()); runSchedule(); return send(res, 200, { ok: true });
    }
    case '/api/admin/schedule-cancel': { const x = S.schedule.find(y => y.id === b.id); if (x) { if (x.started && !x.ended) x.end = Date.now(); else S.schedule = S.schedule.filter(y => y !== x); persist(); runSchedule(); broadcast('config', effCfg()); audit(me.name, 'Cancelled scheduled event', x.label); } return send(res, 200, { ok: true }); }
    case '/api/admin/report-done': { const r = S.reports.find(x => x.id === b.report); if (r) { r.done = true; persist(); } return send(res, 200, { ok: true }); }
    case '/api/admin/password': {
      if (!u) return send(res, 404, { error: 'Unknown player.' });
      if (String(b.password || '').length < 8) return send(res, 400, { error: 'Password must be 8+ characters.' });
      Object.assign(u, hashPw(String(b.password))); for (const [t, s] of Object.entries(S.sessions)) if (s.uid === b.id) delete S.sessions[t];
      audit(me.name, 'Reset password', target); return send(res, 200, { ok: true });
    }
    case '/api/admin/delete-account': {
      if (!u || b.id === me.id) return send(res, 400, { error: 'Unknown player.' });
      const email = u.email; wipeUser(b.id);
      audit(me.name, 'Deleted account', target + ' (' + email + ')'); return send(res, 200, { ok: true });
    }
    case '/api/admin/clear-flags': { S.flags = u ? S.flags.filter(f => f.uid !== b.id) : []; audit(me.name, 'Cleared cheat flags', target || 'everyone'); return send(res, 200, { ok: true }); }
    case '/api/admin/noai': { // master switch: every AI nation off (and removed), or back on
      const on = !!b.on; S.config.noAI = on; let gone = 0;
      if (on) { S.config.bots = 0; S.config.aiBoss = false; const W = mkWorld(); const ai = Object.keys(W.A).filter(u => BOTS.isBot(u)); for (const u of ai) removeBot(W, u); gone = ai.length; if (S.crisis && S.crisis.key === 'boss' && !S.crisis.over) S.crisis.over = true; commit(W); } // Dec 12 (owner): no World Chat announcement when AI is switched off
      audit(me.name, on ? 'Turned all AI off' : 'Turned AI back on', on ? `${gone} AI nation${gone === 1 ? '' : 's'} removed` : 'Set AI nations and the Rising Power in Game settings'); persist(); broadcast('config', effCfg());
      return send(res, 200, { ok: true, gone, msg: on ? `All AI is off.${gone ? ` ${gone} AI nation${gone === 1 ? ' was' : 's were'} removed and their land is free.` : ''} New ones will not appear, including breakaway free states.` : 'AI is allowed again. Set how many AI nations you want and the Rising Power in Game settings.' });
    }
    case '/api/admin/config': {
      const c = b.config || {}, nc = { ...S.config };
      for (const k of ['cd', 'income', 'xp']) if (c[k] != null && isFinite(+c[k])) nc[k] = Math.max(0.1, Math.min(10, +c[k]));
      if (c.protectH != null && isFinite(+c.protectH)) nc.protectH = Math.max(0, Math.min(720, +c.protectH));
      if (c.electionH != null && isFinite(+c.electionH)) nc.electionH = Math.max(6, Math.min(720, +c.electionH));
      for (const k of ['war', 'signups', 'botRetire', 'eventsOn', 'conquest', 'weakRule', 'nukeTest', 'councilAuto', 'aiBoss', 'supply', 'acAuto', 'soften', 'joint', 'storeCaps', 'sats', 'moon']) if (c[k] != null) nc[k] = !!c[k];
      if (c.lastStandH != null && isFinite(+c.lastStandH)) nc.lastStandH = Math.max(0, Math.min(168, +c.lastStandH));
      if (c.motd != null) nc.motd = String(c.motd).slice(0, 1000);
      if (c.donateUrl != null) { const d = String(c.donateUrl).trim(); if (d && !/^https:\/\/[^\s"'<>]+$/i.test(d)) return send(res, 400, { error: 'The donation link must start with https://' }); nc.donateUrl = d || WP.DEFCFG.donateUrl; }
      if (c.bots != null && isFinite(+c.bots)) nc.bots = Math.max(0, Math.min(30, Math.round(+c.bots)));
      if (S.config.noAI) { nc.bots = 0; nc.aiBoss = false; } // the all-AI-off switch wins until it is turned back off
      if (['yes', 'retaliate', 'no'].includes(c.botWar)) nc.botWar = c.botWar;
      const diff = Object.keys(nc).filter(k => nc[k] !== S.config[k] && !(S.config[k] === undefined && nc[k] === true && ['supply', 'acAuto', 'soften', 'joint', 'storeCaps', 'sats', 'moon'].includes(k)) /* never set before and still on: not a change */).map(k => `${k}: ${S.config[k] === undefined ? 'default' : S.config[k]} → ${nc[k]}`).join('; ');
      S.config = nc; persist(); broadcast('config', effCfg()); audit(me.name, 'Changed game settings', null, diff || 'no changes');
      return send(res, 200, { ok: true, config: nc });
    }
    case '/api/admin/announce': { const t = String(b.text || '').trim(); if (!t) return send(res, 400, { error: 'Type a message.' }); systemMessage(t); broadcast('announce', { text: t }); for (const id of Object.keys(S.users)) addNote(id, 'event', 'Announcement: ' + t.slice(0, 200)); audit(me.name, 'Announcement', null, t); return send(res, 200, { ok: true }); }
    case '/api/admin/finale-preview': { const se = (S.seasons && S.seasons.cur) || { id: 'preview', name: 'Season' }; let pre = null; try { pre = preludeBuild(se, true); } catch (e) {} if (pre && !pre.wars.length) pre = null; const f = finaleBuild(se, true, pre ? 30000 : 0); return send(res, 200, { ok: true, prelude: pre ? { ...pre, now: Date.now() } : null, finale: { ...f, now: Date.now() } }); }
    case '/api/admin/clear-chat': { for (const k of Object.keys(S.docs)) if (k.startsWith('chat/')) setDoc('chat', k.slice(5), null); audit(me.name, 'Cleared chat'); return send(res, 200, { ok: true }); }
    case '/api/admin/event-start': { const k = String(b.key || ''); if (!WP.EVENTS[k]) return send(res, 400, { error: 'Unknown event.' }); if (S.event) endEvent(true); startEvent(k); audit(me.name, 'Started world event', WP.EVENTS[k].n); return send(res, 200, { ok: true }); }
    case '/api/admin/event-end': { if (S.event) { const n = WP.EVENTS[S.event.key].n; endEvent(); audit(me.name, 'Ended world event', n); } return send(res, 200, { ok: true }); }
    case '/api/admin/council-cancel': { const pr = S.council.props.find(x => x.id === b.prop && x.status === 'open'); if (pr) { pr.status = 'cancelled'; if (pr.fee && pr.by && S.docs['nations/' + pr.by]) { S.docs['nations/' + pr.by].cash += pr.fee; sendNation(pr.by); addNote(pr.by, 'council', `An admin cancelled your vote, so your ${WP.moneyS(pr.fee)} penalty deposit was refunded.`); } persist(); councilCast(); audit(me.name, 'Cancelled council vote', WP.RESOLUTIONS[pr.type].n); } return send(res, 200, { ok: true }); }
    case '/api/admin/setrogue': { // make a nation a rogue state until a set time (e.g. to restore status that ended early because of a bug)
      const id = String(b.id || ''), W = mkWorld(), n = W.A[id], now = Date.now(), until = Math.round(+b.until); if (!n) return send(res, 404, { error: 'That nation was not found.' });
      if (!isFinite(until) || until < now + 60e3 || until > now + 7 * 864e5) return send(res, 400, { error: 'Pick an end time between now and 7 days from now.' });
      const was = core.rogue(W, n); n.rogue = until; n.rogueT = now; if (b.nuke) n.nukeRogue = n.nukeRogue && was ? n.nukeRogue : now; else delete n.nukeRogue; W.changed.add(id);
      const hrs = Math.round((until - now) / 36e5 * 10) / 10;
      if (!was) core.news(W, id, `☠ ${n.name} is a rogue state again${b.nuke ? ' (from its nuclear strike)' : ''}. Attacking it adds no aggression.`);
      commit(W); if (!n.ai) addNote(id, 'war', `☠ Your nation's rogue status was set to last about ${hrs} more hours${b.nuke ? ', because of your nuclear strike (it cannot be bought off or voted away)' : ''}. ${String(b.why || '').slice(0, 200)}`.trim());
      audit(me.name, 'Set rogue status', n.name, `${hrs} hours${b.nuke ? ', nuclear (cannot be bought off)' : ''}`); persist(); return send(res, 200, { ok: true, until, hrs });
    }
    case '/api/admin/hcrelease': { const h = (S.hc || {})[String(b.id || '')]; if (!h || !h.jail) return send(res, 400, { error: 'That player is not in jail.' }); const was = h.jail; delete h.jail; h.streak = 0; h.pend = null; h.lock = 0; h.pendHits = 0; if (S.botsig && S.botsig[String(b.id)]) S.botsig[String(b.id)].a = []; /* a fresh start: the actions that led to the jail don't count again */ hcLog(b.id, 'released', { by: me.name }); addNote(b.id, 'war', '✅ The review is done and your account has been released. Thanks for your patience.'); persist(); return send(res, 200, { ok: true, was }); }
    case '/api/admin/econ': { const op = String(b.op || 'view'), M = WP.moneyS;
      if (op === 'income') { const v = Math.round(+b.v * 100) / 100; if (!(v >= .1 && v <= 10)) return send(res, 400, { error: 'Choose a number from 0.1 to 10.' }); const was = S.config.income; S.config.income = v; audit(me.name, 'World economy', 'income multiplier', `${was} → ${v}`); persist(); broadcast('config', effCfg()); }
      else if (op === 'legacyYield') { const v = Math.round(+b.v * 100) / 100; if (!(v >= 0 && v <= 1)) return send(res, 400, { error: 'Choose a number from 0 to 1.' }); const was = S.config.legacyYield == null ? .75 : S.config.legacyYield; S.config.legacyYield = v; audit(me.name, 'World economy', 'legacy piece output', `${was} → ${v}`); persist(); broadcast('config', effCfg()); }
      else if (op === 'routePay') { const v = Math.round(+b.v * 100) / 100; if (!(v >= 0 && v <= 2)) return send(res, 400, { error: 'Choose a number from 0 to 2.' }); const was = S.config.routePay == null ? 1 : S.config.routePay; S.config.routePay = v; audit(me.name, 'World economy', 'trade route pay', `${was} → ${v}`); persist(); broadcast('config', effCfg()); }
      else if (op === 'idle') { const over = Math.max(0, Math.round(+b.over || 0)), pct = Math.round((+b.pct || 0) * 100) / 100; if (pct < 0 || pct > 10) return send(res, 400, { error: 'The tax can be 0% to 10% an hour.' }); if (pct > 0 && over < 1e6) return send(res, 400, { error: 'Set the amount above which money is taxed (at least $1M).' });
        const was = `${M(+S.config.idleOver || 0)} / ${+S.config.idlePct || 0}%`; S.config.idleOver = pct > 0 ? over : 0; S.config.idlePct = pct > 0 ? pct : 0; S.econ.idleT = Date.now(); audit(me.name, 'World economy', 'holding tax', `${was} → ${M(S.config.idleOver)} / ${S.config.idlePct}%`); persist();
        }
      else if (op === 'big') { const nm = (x, lo, hi) => { const y = +x; return Number.isFinite(y) && y >= lo && y <= hi ? y : null; };
        const f = nm(b.bigFrom, 20, 2000), m = nm(b.bigMult, 1, 5), at = nm(b.richTaxAt, 1e9, 1e15), tf = nm(b.richTaxF, 0, 1), cx = nm(b.catchX, 0, 2);
        if ([f, m, at, tf, cx].some(x => x == null)) return send(res, 400, { error: 'Provinces from 20 to 2000, upkeep 1× to 5×, tax level at least $1B a day, tax share 0 to 1, catch-up 0 to 2.' });
        const was = `${S.config.bigFrom ?? core.BIGUP.from}/${S.config.bigMult ?? core.BIGUP.mult}× · ${M(S.config.richTaxAt ?? core.RICHTAX.at)}/${S.config.richTaxF ?? core.RICHTAX.f} · catch-up ${S.config.catchX ?? 1}`;
        Object.assign(S.config, { bigFrom: Math.round(f), bigMult: Math.round(m * 100) / 100, richTaxAt: Math.round(at), richTaxF: Math.round(tf * 100) / 100, catchX: Math.round(cx * 100) / 100 });
        audit(me.name, 'World economy', 'great powers and catch-up', `${was} → ${S.config.bigFrom}/${S.config.bigMult}× · ${M(S.config.richTaxAt)}/${S.config.richTaxF} · catch-up ${S.config.catchX}`); persist(); broadcast('config', effCfg()); }
      else if (op === 'drain') { const on = !!b.on, pct = Math.round((+b.pct || DRAIN.pct) * 10) / 10; if (!(pct > 0 && pct <= 20)) return send(res, 400, { error: 'Choose 0.1% to 20% a day.' }); const was = `${drainOn() ? 'on' : 'off'} ${drainPct()}%`; S.config.idleDrain = on; S.config.idleDrainPct = pct; audit(me.name, 'World economy', 'idle drain', `${was} → ${on ? 'on' : 'off'} ${pct}%`); persist(); }
      else if (op === 'burn') { const pct = Math.round(+b.pct * 10) / 10, over = Math.max(0, Math.round(+b.over || 0)); if (!(pct > 0 && pct <= 50)) return send(res, 400, { error: 'Choose 0.1% to 50%.' }); if (b.confirm !== 'REMOVE') return send(res, 400, { error: 'Type REMOVE to confirm.' }); if (S.chaos && S.chaos.on) return send(res, 400, { error: 'Not during a Chaos world.' });
        const W = mkWorld(); let took = 0, hit = 0; for (const [u, n] of Object.entries(W.A)) { const ex = (n.cash || 0) + sxVal(n) - over; if (!(ex > 0)) continue; const t = Math.floor(ex * pct / 100); if (t < 1) continue; try { core.finSync(W, n); } catch (e) {} { const c_ = Math.min(t, Math.max(0, n.cash || 0)); n.cash -= c_; if (t > c_) sxSeize(n, t - c_); } try { core.finAdd(W, n, 'tax', -t); } catch (e) {} took += t; hit++; core.touch(W, u); if (!n.ai && S.users[u]) addNote(u, 'economy', `🏦 World Bank currency reform: ${pct}% of your treasury above ${M(over)} was withdrawn from circulation (${M(t)}). Every nation was treated the same.`); }
        commit(W); (S.econ.burns = S.econ.burns || []).push({ t: Date.now(), pct, over, took: Math.round(took), hit, by: me.name }); S.econ.burns = S.econ.burns.slice(-20); audit(me.name, 'World economy', 'one-time removal', `${pct}% above ${M(over)}: ${M(took)} from ${hit} nations`); persist();
        }
      else if (op === 'sx') { S.config.sxOn = !!b.on; if (!b.on) sxCancelAll(); audit(me.name, 'World economy', 'stock exchange', b.on ? 'opened' : 'closed'); persist(); broadcast('config', effCfg()); }
      else if (op === 'aucstart') { if (S.late.auc) return send(res, 400, { error: 'An auction is already running.' }); const off = lateOff(); if (off) return send(res, 400, { error: off }); aucStart(me.name); }
      else if (op === 'auccancel') { const a = S.late.auc; if (!a) return send(res, 400, { error: 'No auction is running.' }); if (a.top) { const W = mkWorld(), o = W.A[a.top.u]; if (o) { lateGive(W, o, a.top.amt, 'other'); core.touch(W, a.top.u); commit(W); if (S.users[a.top.u]) addNote(a.top.u, 'economy', `🔨 The World Auction was cancelled. Your bid of ${M(a.top.amt)} is back in your treasury.`); } } S.late.auc = null; persist(); audit(me.name, 'World auction cancelled', null); }
      else if (op === 'aucauto') { S.config.auctionOn = !!b.on; persist(); audit(me.name, 'World auction', null, b.on ? 'weekly auctions on' : 'weekly auctions off'); }
      else if (op !== 'view') return send(res, 400, { error: 'Unknown action.' });
      return send(res, 200, { ok: true, econ: econView() }); }
    case '/api/admin/hcall': { const lv = b.lv === 'low' ? 'low' : 'normal', was = S.config.hcAll === 'low' ? 'low' : 'normal'; S.config.hcAll = lv; for (const [u, h] of Object.entries(S.hc || {})) if (h && !(S.hcLv || {})[u]) { h.n = hcN(u); if (lv === 'low') { h.pend = null; h.lock = 0; h.pendHits = 0; h.streak = 0; } }
      if (was !== lv) audit(me.name, 'Human check sensitivity', 'everyone', `${was} → ${lv}`); persist(); return send(res, 200, { ok: true, lv }); }
    case '/api/admin/hclevel': { const id = String(b.id || ''), lv = ['low', 'off', 'normal'].includes(b.lv) ? b.lv : 'default'; if (!S.users[id]) return send(res, 400, { error: 'Pick a player.' }); if (S.users[id].admin) return send(res, 400, { error: 'Admins are never checked anyway.' });
      const was = (S.hcLv[id] || {}).lv || 'default'; if (lv === 'default') delete S.hcLv[id]; else S.hcLv[id] = { lv, t: Date.now(), by: me.name };
      const h = (S.hc || {})[id]; if (h) { if (hcLv(id) !== 'normal') { h.pend = null; h.lock = 0; h.pendHits = 0; h.streak = 0; } h.n = hcN(id); }
      if (was !== lv) audit(me.name, 'Human check sensitivity', (S.users[id].name || id), `${was} → ${lv}`); persist(); return send(res, 200, { ok: true, lv }); }
    case '/api/admin/hcset': { S.config.humanCheck = !!b.on; if (!b.on) for (const h of Object.values(S.hc || {})) { h.pend = null; h.lock = 0; } persist(); return send(res, 200, { ok: true, on: !!b.on }); } // turn the human check on or off (turning it off clears any open checks)
    case '/api/admin/scriptcheck': return send(res, 200, { rows: scriptCheck(), hcEvents: Object.entries(S.hc || {}).flatMap(([uid, h]) => (h.log || []).filter(x => Date.now() - x.t < 72 * HOUR).map(x => ({ ...x, uid, name: (S.users[uid] || {}).name || '?' }))).sort((a, b) => b.t - a.t).slice(0, 150), hcOn: !(S.config && S.config.humanCheck === false), hcAll: S.config && S.config.hcAll === 'low' ? 'low' : 'normal', hcLv: Object.entries(S.hcLv || {}).filter(([uid]) => S.users[uid]).map(([uid, x]) => ({ uid, name: S.users[uid].name || '?', nation: (S.docs['nations/' + uid] || {}).name || '', lv: x.lv, t: x.t, by: x.by })), jailed: Object.entries(S.hc || {}).filter(([, h]) => h && h.jail).map(([uid, h]) => ({ uid, name: (S.users[uid] || {}).name || '?', nation: ((S.docs['nations/' + uid]) || {}).name || '', t: h.jail.t, why: h.jail.why })), t: Date.now() });
    case '/api/admin/cheatreview': { // your decision on a player after reviewing the evidence (only admins see it)
      if (!u) return send(res, 404, { error: 'Unknown player.' }); const d = ['cheat', 'clean', 'watch'].includes(b.d) ? b.d : null;
      if (!d) delete S.cheatReview[b.id]; else S.cheatReview[b.id] = { d, t: Date.now(), by: me.name, note: String(b.note || '').replace(/\s+/g, ' ').slice(0, 300) };
      if (d === 'clean') { delete S.acl[b.id]; const h = (S.hc || {})[b.id]; if (h && h.jail && h.jail.until) { delete h.jail; h.streak = 0; h.pend = null; hcLog(b.id, 'released', { why: 'marked not cheating' }); addNote(b.id, 'war', '✅ An admin reviewed your account and lifted the suspension. You can play again.'); } }
      audit(me.name, 'Cheat review', target, d ? { cheat: 'Cheating', clean: 'Not cheating', watch: 'Keep watching' }[d] : 'Cleared'); persist(); return send(res, 200, { ok: true, rows: scriptCheck(), t: Date.now() });
    }
    case '/api/admin/timeline': { if (!u) return send(res, 404, { error: 'Unknown player.' }); return send(res, 200, timeline(b.id)); }
    case '/api/admin/restore-nation': { if (chaosOn() && req.method === 'POST') return send(res, 423, CHAOS_LOCK);
      if (!u) return send(res, 404, { error: 'Unknown player.' }); if (b.confirm !== 'RESTORE') return send(res, 400, { error: 'Type RESTORE to confirm.' });
      try { return send(res, 200, { ok: true, ...restoreNation(b.id, String(b.snap || ''), me.name) }); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
    }
    case '/api/admin/rollback': { if (chaosOn() && req.method === 'POST') return send(res, 423, CHAOS_LOCK);
      if (b.confirm !== 'ROLLBACK') return send(res, 400, { error: 'Type ROLLBACK to confirm.' });
      let name = String(b.snap || ''); const snaps = listSnaps();
      if (!name && b.minutes) { const target = Date.now() - Math.max(1, +b.minutes) * 60e3; const sn = snaps.find(x => x.t <= target && x.tag !== 'undo'); if (!sn) return send(res, 400, { error: 'No snapshot that old yet — they are kept for 26 hours, starting from when this update went live.' }); name = sn.name; }
      try { const sn = rollback(name, me.name); return send(res, 200, { ok: true, t: sn.t }); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
    }
    case '/api/admin/wipe-world': { if (chaosOn() && req.method === 'POST') return send(res, 423, CHAOS_LOCK);
      if (b.confirm === 'WIPE') try { pkCashAll(null); } catch (e) {}
      if (b.confirm !== 'WIPE') return send(res, 400, { error: 'Type WIPE to confirm.' });
      const backup = path.join(BACKUP_DIR, `backup-before-wipe-${Date.now()}.json`); fs.writeFileSync(backup, JSON.stringify(S)); S.burn = {}; S.strikes = [];
      for (const k of Object.keys(S.docs)) { const [c, id] = k.split('/'); if (COLS.includes(c)) setDoc(c, id, null); }
      S.flags = []; S.council = { props: [], active: {} }; S.blocs = Object.create(null); S.crisis = null; S.games = null; S.dis = []; S.event = null; RH = []; rhGz = null; try { fs.unlinkSync(RANK_FILE); } catch (e) {} councilCast(); broadcast('event', null);
      systemMessage('A new era begins: the world has been reset. Found your nation again!');
      audit(me.name, 'Wiped the world', null, 'Backup saved as ' + path.basename(backup)); return send(res, 200, { ok: true });
    }
    case '/api/admin/rotate-link': { S.adminPath = '/hq-' + crypto.randomBytes(12).toString('hex'); persist(); audit(me.name, 'Changed the admin link'); return send(res, 200, { ok: true, adminPath: S.adminPath }); }
    case '/api/admin/bot-remove': {
      const id = String(b.bot || ''); if (!BOTS.isBot(id) || !S.docs['nations/' + id]) return send(res, 404, { error: 'Unknown AI nation.' });
      const W = mkWorld(); const name = W.A[id].name; removeBot(W, id, 'admin'); S.config.bots = Math.max(0, (S.config.bots || 0) - 1); commit(W); broadcast('config', effCfg());
      audit(me.name, 'Removed AI nation', name); return send(res, 200, { ok: true });
    }
    case '/api/admin/bot-add': {
      if (S.config.noAI) return send(res, 400, { error: 'All AI is turned off. Turn AI back on (Game settings) first.' }); 
      S.config.bots = Math.min(30, (S.config.bots || 0) + 1); const W = mkWorld(); const id = BOTS.spawn(W); W.welcome = null; commit(W); broadcast('config', effCfg());
      if (!id) return send(res, 400, { error: 'No room for another nation on the map.' });
      audit(me.name, 'Added AI nation', W.A[id].name); return send(res, 200, { ok: true });
    }
  }
  return send(res, 404, { error: 'Not found.' });
}

// ---------- public stats for the home page (no private data) ----------
let publicCache = null;
function publicStats() {
  if (publicCache && Date.now() - publicCache.t < 30000) return publicCache.v;
  const W = mkWorld(); const now = Date.now();
  const ids = Object.keys(W.A).sort((a, b) => core.score(W, b) - core.score(W, a));
  const online = Object.entries(S.docs).filter(([k, d]) => k.startsWith('online/') && !d.ai && !d.test && now - (d.t || 0) < 30 * 60e3).length;
  const newsl = []; for (const n of Object.values(W.A)) for (const e of n.out || []) if (e.type === 'news') newsl.push({ t: e.t, x: e.x });
  newsl.sort((a, b) => b.t - a.t);
  const v = { nations: ids.length, players: humans(W).length, online, provinces: core.P.length, scenarios: SCENARIOS.length,
    top: ids.slice(0, 5).map(u => ({ name: W.A[u].name, color: W.A[u].color, rank: core.rankName(W.A[u]), provinces: core.hexesOf(W, u).length, ai: !!W.A[u].ai })),
    news: newsl.filter(x => !/^A new nation has been founded/.test(x.x)).slice(0, 6), event: S.event && S.event.end > now ? { n: WP.EVENTS[S.event.key].n, d: WP.EVENTS[S.event.key].d } : null };
  publicCache = { t: Date.now(), v }; return v;
}

// ---------- routes ----------
// supporter rewards (verified PayPal donations); the IPN address is built from this site's own address
const siteUrl = req => process.env.SITE_URL ? String(process.env.SITE_URL).replace(/\/+$/, '') : ((isHttps(req) ? 'https' : 'http') + '://' + (/^[a-z0-9.-]+(:\d+)?$/i.test(req.headers.host || '') ? req.headers.host : 'worldpowersgame.com'));
SUPP = makeSupporters({ S, send, readBody, persist, setDoc, sendTo, broadcast, addNote, flag, logErr, MOD, WP, siteUrl, chaosBuy, chaosInfo, supBond: tbSupGrant, supBondOff: tbSupRevoke });
async function handle(req, res) {
  let p; try { p = new URL(req.url, 'http://x').pathname; } catch (e) { return notFound(req, res); }
  if (SHUTTING && req.method !== 'GET' && p.startsWith('/api/')) return send(res, 503, { error: 'The game is installing an update. Your order will go through in a few seconds.', updating: true });
  const minute = Math.floor(Date.now() / 60000); health.reqs.set(minute, (health.reqs.get(minute) || 0) + 1);
  if (S.ipBans.length && ipBlocked(ipOf(req))) { let adm = null; try { adm = auth(req); } catch (e) {} if (!(adm && adm.admin)) { // an admin is never locked out by a block on their own network
    if (p.startsWith('/api/')) return send(res, 403, { error: 'Access from your network has been blocked by the administrators.' });
    res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(BLOCK_PAGE); } }
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return serveStatic(req, res, auth(req) ? gameFile() : LANDING);
    if (req.method === 'GET' && (p === '/shop' || p === '/merch' || p === '/store')) { res.writeHead(302, { Location: 'https://worldpowersgame.printful.me/', 'Cache-Control': 'no-cache' }); return res.end(); } // the official shirt shop (Printful Quick Store)
    if (req.method === 'GET' && p === '/donate/paypal') { const d = /^https:\/\/[^\s"'<>]+$/i.test(S.config.donateUrl || '') ? S.config.donateUrl : WP.DEFCFG.donateUrl; res.writeHead(302, { Location: d, 'Cache-Control': 'no-store' }); return res.end(); } // the plain donation link (paypal.me)
    if (req.method === 'GET' && p === '/play') return serveStatic(req, res, gameFile());
    if (req.method === 'GET' && p === '/tutorial.mp4' && TUTV) return serveVideo(req, res);
    if (req.method === 'GET' && STATIC[p]) return serveStatic(req, res, STATIC[p]);
    if (req.method === 'GET' && p === '/healthz') return send(res, 200, { ok: true });
    if (p === '/unsub' && (req.method === 'GET' || req.method === 'POST')) { const q = new URL(req.url, 'http://x').searchParams, u = q.get('u') || '', k = q.get('k') || ''; const good = !!(S.users[u] && k.length === 32 && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(unsubKey(u))));
      if (good) { const m = meta(u); m.prefs = { ...(m.prefs || {}), seasonMail: false }; persist(); }
      res.writeHead(good ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>World Powers</title><body style="margin:0;background:#0b1015;color:#e6edf3;font-family:Arial,sans-serif;display:grid;place-items:center;min-height:100vh"><div style="max-width:440px;padding:28px;text-align:center"><div style="letter-spacing:5px;color:#d4a64a;font-size:13px">WORLD POWERS</div><h1 style="font-family:Georgia,serif">${good ? 'You are unsubscribed' : 'That link did not work'}</h1><p style="color:#9aa7b4;line-height:1.6">${good ? 'You will not get season emails any more. You can turn them back on any time on your Account page.' : 'The unsubscribe link is incomplete. You can turn season emails off on your Account page instead.'}</p><p><a href="/play" style="color:#d4a64a">Back to the game</a></p></div></body>`); }
    if (req.method === 'GET' && p === '/api/nukes') return send(res, 200, { nukes: S.nukes.slice(0, 50) });
    if (req.method === 'GET' && p === '/api/worldcash') { if (!WCASH || Date.now() - WCASH.t > 60e3) WCASH = worldCash(mkWorld()); return send(res, 200, WCASH); }
    if (req.method === 'GET' && p === '/api/warlive') {
      liveSample(true); const gz = liveBody(), hdr = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Accept-Encoding' };
      if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, { ...hdr, 'Content-Encoding': 'gzip' }); return res.end(gz); }
      res.writeHead(200, hdr); return res.end(zlib.gunzipSync(gz));
    }
    if (req.method === 'GET' && p === '/api/rankhist') {
      const gz = rankHistBody(), hdr = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Accept-Encoding' };
      if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, { ...hdr, 'Content-Encoding': 'gzip' }); return res.end(gz); }
      res.writeHead(200, hdr); return res.end(zlib.gunzipSync(gz));
    }
    if (req.method === 'GET' && p === '/api/fairplay') {
      const c = effCfg(), keys = ['cd', 'income', 'xp', 'protectH', 'lastStandH', 'war', 'conquest', 'weakRule', 'councilAuto', 'nukeTest', 'aiBoss', 'bots', 'botWar', 'electionH', 'eventsOn', 'signups'];
      return send(res, 200, { fingerprint: FINGERPRINT, files: CODE, live: START, releases: S.releases.slice(0, 50), log: S.fairlog.slice(0, 500).map(e => e.target ? { ...e, target: privTarget(e.target) } : e), logTotal: S.fairlog.length,
        settings: Object.fromEntries(keys.map(k => [k, c[k]])), defaults: Object.fromEntries(keys.map(k => [k, WP.DEFCFG[k]])), boost: c.boost || null, council: S.council.active, event: S.event, finance: S.finance.slice(0, 500),
        world: { nations: Object.keys(S.docs).filter(k => k.startsWith('nations/')).length, players: Object.keys(S.users).length } }, { 'Cache-Control': 'no-store' });
    }
    if (req.method === 'GET' && p === '/sitemap.xml') { // the pages search engines may read: the front page, the FAQ and every nation's public page
      const base = (process.env.SITE_URL || 'https://worldpowersgame.com').replace(/\/$/, ''), day = new Date().toISOString().slice(0, 10), urls = ['/', '/faq'], seen = new Set();
      for (const [k, n] of Object.entries(S.docs)) if (k.startsWith('nations/') && n && n.name) { const sl = slugify(n.name); if (sl && !seen.has(sl)) { seen.add(sl); urls.push('/n/' + sl); } }
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.slice(0, 5000).map(u => `<url><loc>${escH(base + u)}</loc><lastmod>${day}</lastmod></url>`).join('\n') + '\n</urlset>\n';
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' }); return res.end(xml); }
    if (req.method === 'GET' && p === '/api/public/stats') return send(res, 200, publicStats(), { 'Cache-Control': 'public, max-age=30' });
    if (req.method === 'GET' && p === '/api/public/hof') { let cur = null; try { const se = S.seasons.cur; if (se) { const v = seasonView(seasonW(), se, null); cur = { ...v, top: v.top.slice(0, 10) }; } } catch (e) { } return send(res, 200, { hof: noLeaders(HOF), cur }, { 'Cache-Control': 'public, max-age=30' }); } // public: anyone can see the Hall of Fame
    if (req.method === 'GET' && p === S.adminPath) { const me = auth(req); if (!isStaff(me)) return notFound(req, res); return serveStatic(req, res, ADMIN_HTML); }
    if (req.method === 'GET' && p.startsWith('/n/')) return await nationPage(req, res, p.slice(3));
    if (!p.startsWith('/api/')) return notFound(req, res);
    if (p === '/api/paypal/ipn' && req.method === 'POST') { if (limited('ipn:' + ipOf(req), 30, 60e3) || limited('ipn:all', 300, 60 * 60e3)) return send(res, 429, { error: 'Slow down.' }); return SUPP.ipn(req, res); } // each message is checked with PayPal, so floods are capped // PayPal posts here (form-encoded, from PayPal's servers)
    if (p === '/api/donate/go' && req.method === 'GET') { const who = auth(req); if (!who) { res.writeHead(302, { Location: '/donate/paypal', 'Cache-Control': 'no-store' }); return res.end(); } await SUPP.handle(req, res, p, who); return; }

    if (req.method !== 'GET') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'Forbidden.' });
      if (req.method !== 'DELETE' && !/^application\/json\b/i.test(req.headers['content-type'] || '') && !(p === '/api/chatmedia' && /^application\/octet-stream\b/i.test(req.headers['content-type'] || ''))) return send(res, 415, { error: 'JSON required.' }); /* chat uploads are raw files; a cross-site form cannot send octet-stream without a CORS preflight */
    }

    if (p === '/api/signup' && req.method === 'POST') {
      if (!S.config.signups) return send(res, 403, { error: 'Sign-ups are closed right now.' });
      if (limited('signup:' + ipOf(req), 15, 60 * 60e3)) return send(res, 429, { error: 'Too many sign-ups from your network. Try again later.' });
      if (limited('signup:all', 60, 60 * 60e3)) { logErr('Sign-up limit reached: more than 60 new accounts in an hour.'); return send(res, 429, { error: 'Lots of new leaders are joining right now. Please try again in a few minutes.' }); }
      const b = await readBody(req, 4096);
      const email = String(b.email || '').trim().toLowerCase(), name = String(b.name || '').trim(), pw = String(b.password || '');
      if (!EMAIL_RE.test(email)) return send(res, 400, { error: 'Enter a valid email address.' });
      if (!NAME_RE.test(name)) return send(res, 400, { error: 'Leader name must be 2–20 letters, numbers, spaces, dots, dashes or underscores.' });
      if (MOD.isProfane(name)) return send(res, 400, { error: 'Please choose a different leader name.' });
      if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: 'Password must be at least 8 characters.' });
      if (!b.agree) return send(res, 400, { error: 'Please agree to the Terms and Privacy Policy.' });
      if (findByEmail(email)) return send(res, 409, { error: 'An account with that email already exists. Sign in instead.' });
      if (Object.values(S.users).some(u => u.name.toLowerCase() === name.toLowerCase())) return send(res, 409, { error: 'That leader name is taken.' });
      const id = crypto.randomBytes(9).toString('base64url');
      const first = !Object.values(S.users).some(u => !u.guest);
      S.users[id] = { email, name, ...hashPw(pw), created: Date.now(), admin: first || (!!ADMIN_EMAIL && email === ADMIN_EMAIL) };
      const inv = byInvite(b.ref); if (inv && inv !== id) S.users[id].ref = inv;
      meta(id).signupIp = ipOf(req); touch(id, req); stat('signups');
      const shared = Object.keys(S.users).filter(o => o !== id && sharesNetwork(o, id)); if (shared.length) flag(id, `Signed up from the same network as ${shared.map(o => S.users[o].name).join(', ')}`);
      const token = newSession(id); broadcast('user', { id, name: pubName(id) });
      return send(res, 200, pub({ id, ...S.users[id] }), { 'Set-Cookie': sessionCookie(req, token, SESSION_DAYS * 86400) });
    }
    if (p === '/api/guest' && req.method === 'POST') {
      if (!S.config.signups) return send(res, 403, { error: 'New players are not being accepted right now.' });
      if (limited('guest:' + ipOf(req), 8, 60 * 60e3)) return send(res, 429, { error: 'Too many guest games from your network. Create an account instead.' });
      if (limited('guest:all', 40, 60 * 60e3)) return send(res, 429, { error: 'Lots of new leaders are joining right now. Please try again in a few minutes.' });
      const b = await readBody(req, 1024);
      let name; do { name = 'Guest ' + (1000 + crypto.randomInt(9000)); } while (Object.values(S.users).some(u => u.name === name));
      const id = crypto.randomBytes(9).toString('base64url');
      S.users[id] = { email: null, name, ...hashPw(crypto.randomBytes(24).toString('hex')), created: Date.now(), admin: false, guest: true };
      const inv = byInvite(b.ref); if (inv) S.users[id].ref = inv;
      meta(id).signupIp = ipOf(req); touch(id, req); stat('signups');
      const shared = Object.keys(S.users).filter(o => o !== id && sharesNetwork(o, id)); if (shared.length) flag(id, `Guest game started from the same network as ${shared.map(o => S.users[o].name).join(', ')}`);
      const token = newSession(id); broadcast('user', { id, name: pubName(id) });
      return send(res, 200, pub({ id, ...S.users[id] }), { 'Set-Cookie': sessionCookie(req, token, SESSION_DAYS * 86400) });
    }
    if (p === '/api/login' && req.method === 'POST') {
      if (limited('login:' + ipOf(req), 60, 15 * 60e3)) return send(res, 429, { error: 'Too many sign-in attempts. Wait 15 minutes.' });
      const b = await readBody(req, 4096);
      const email = String(b.email || '').trim().toLowerCase();
      if (limited('loginE:' + email, 8, 15 * 60e3)) return send(res, 429, { error: 'Too many attempts for this account. Wait 15 minutes.' });
      const f = findByEmail(email);
      const okPw = checkPw(String(b.password || '').slice(0, 200), f ? f[1] : DUMMY_PW);
      if (!f || !okPw) return send(res, 401, { error: 'Wrong email or password.' });
      if (f[1].banned) return send(res, 403, { error: 'This account has been banned.' });
      touch(f[0], req); const token = newSession(f[0]);
      return send(res, 200, pub({ id: f[0], ...f[1] }), { 'Set-Cookie': sessionCookie(req, token, SESSION_DAYS * 86400) });
    }
    // Dec 12 (owner): password reset by email. The link holds a one-time code that works for an hour; only a hash of it is stored.
    if (p === '/api/forgot' && req.method === 'POST') {
      if (limited('forgot:' + ipOf(req), 6, 60 * 60e3)) return send(res, 429, { error: 'Too many reset requests. Try again in an hour.' });
      const b = await readBody(req, 2048), email = String(b.email || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: 'Enter the email address you signed up with.' });
      if (!mailOn()) return send(res, 503, { error: 'Password reset by email is not available right now. Contact the game administrator to have it reset.' });
      const done = () => send(res, 200, { ok: true, msg: `If an account uses ${email}, a reset link is on its way. It works for one hour. Check your spam folder if it does not arrive in a few minutes.` });
      if (limited('forgotE:' + email, 3, 60 * 60e3)) return done(); const f = findByEmail(email); if (!f || f[1].guest || f[1].banned) return done(); /* the same answer either way, so nobody can test which emails have accounts */
      S.pwResets = S.pwResets || {}; for (const [k, r] of Object.entries(S.pwResets)) if (r.exp < Date.now() || r.uid === f[0]) delete S.pwResets[k];
      const token = crypto.randomBytes(32).toString('hex'); S.pwResets[tokHash(token)] = { uid: f[0], exp: Date.now() + 60 * 60e3 }; persist();
      const url = `${SITE()}/play#reset=${token}`;
      sendMail(email, 'Reset your World Powers password', mailHtml('Reset your password', ['Someone asked to reset the password for your World Powers account. If it was you, choose a new password with the button below. The link works once, for one hour.', 'If you did not ask for this, ignore this email: your password stays the same.'], { url, label: 'Choose a new password' }, null, 'You get this email because a password reset was requested for this address on World Powers.'), `Reset your World Powers password: ${url}\n\nThe link works once, for one hour. If you did not ask for this, ignore this email.`).catch(e => logErr('reset mail: ' + (e.message || e)));
      return done(); }
    if (p === '/api/reset' && req.method === 'POST') {
      if (limited('reset:' + ipOf(req), 20, 60 * 60e3)) return send(res, 429, { error: 'Too many attempts. Try again in an hour.' });
      const b = await readBody(req, 2048), token = String(b.token || ''), pw = String(b.password || ''); S.pwResets = S.pwResets || {};
      if (!/^[a-f0-9]{64}$/.test(token)) return send(res, 400, { error: 'That reset link is not valid. Ask for a new one.' }); const k = tokHash(token), r = S.pwResets[k];
      if (!r || r.exp < Date.now() || !S.users[r.uid]) { if (r) delete S.pwResets[k]; return send(res, 400, { error: 'That reset link has expired or was already used. Ask for a new one.' }); }
      if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: 'Choose a password of at least 8 characters.' });
      const u = S.users[r.uid]; if (u.banned) return send(res, 403, { error: 'This account has been banned.' }); Object.assign(u, hashPw(pw)); delete S.pwResets[k];
      for (const [t, sess] of Object.entries(S.sessions)) if (sess.uid === r.uid) delete S.sessions[t]; /* signs every other device out */
      audit(u.name || 'player', 'Reset password by email', u.name || '', ''); touch(r.uid, req); const tk = newSession(r.uid); persist();
      return send(res, 200, pub({ id: r.uid, ...u }), { 'Set-Cookie': sessionCookie(req, tk, SESSION_DAYS * 86400) }); }
    if (p === '/api/logout' && req.method === 'POST') { const t = cookies(req).wp_s; if (t && /^[a-f0-9]{64}$/.test(t)) { delete S.sessions[tokHash(t)]; delete S.sessions[t]; persist(); } return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) }); }

    if (p === '/api/reserve' && req.method === 'GET') { // public: the map of taken spots (no names), plus your own spot when you are signed in
      const me_ = auth(req), se = resvSe(), open = resvOpen(), live = !!(se && se.status === 'live' && S.fresh && S.fresh.id === se.id), rs = (se && se.resv) || {};
      const mine = me_ && rs[me_.id] ? rs[me_.id].h : null, held = live && Date.now() < se.start + RESV.holdH * HOUR;
      const taken = open || held ? Object.entries(rs).filter(([u, r]) => r && !(me_ && u === me_.id) && !(live && S.docs['nations/' + u])).map(([u, r]) => r.h) : [], tk = new Set(taken), blk = new Set(); for (const h of taken) for (const k of core.nearSet(h, RESV.dist)) if (!tk.has(k) && k !== mine) blk.add(k);
      return send(res, 200, { open, live, held, season: se ? { n: se.n, name: se.name, start: se.start, end: se.end || 0 } : null, next: S.seasons.n + 1, holdH: RESV.holdH, dist: RESV.dist,
        taken, blocked: [...blk], mine: open || held ? mine : null, count: Object.keys(rs).length, signed: !!me_, leader: me_ ? String(me_.name || '') : '' });
    }
    const me = auth(req);
    if (!me) return send(res, 401, { error: 'Not signed in.' });
    if (p === '/api/reserve' && req.method === 'POST') {
      const b = (req._body || await readBody(req, 2048)), se = resvSe();
      if (!resvOpen()) return send(res, 400, { error: se && se.status === 'live' ? 'The season has started. Found your nation in the game to claim your spot.' : 'Reservations are not open right now.' });
      se.resv = se.resv && typeof se.resv === 'object' ? se.resv : {}; const cur = se.resv[me.id];
      if (b.cancel) { if (cur) { delete se.resv[me.id]; persist(); } return send(res, 200, { ok: true, mine: null }); }
      const h = Number(b.h); if (!Number.isInteger(h) || !core.P[h]) return send(res, 400, { error: 'Choose a province on the map.' });
      if (cur && cur.h === h) return send(res, 200, { ok: true, mine: h });
      if (cur && (cur.n || 1) >= RESV.changes) return send(res, 400, { error: 'You have moved your reservation too many times. Your current spot stays reserved.' });
      const near = core.nearSet(h, RESV.dist); let clash = null;
      for (const [u, r] of Object.entries(se.resv)) if (u !== me.id && r && near.has(r.h)) { clash = r.h; break; }
      if (clash != null) return send(res, 409, { error: clash === h ? 'Another leader has just reserved that province. Choose another.' : 'That is too close to a spot another leader has reserved. Choose one a little further away.' });
      se.resv[me.id] = { h, t: Date.now(), n: ((cur && cur.n) || 0) + 1 }; persist();
      return send(res, 200, { ok: true, mine: h, name: core.P[h].n });
    }
    // in war games the real nation is frozen: only the battle itself, chat and reading are open
    if (req.method !== 'GET' && wgOf(me.id) && !(p === '/api/cmd' || p.startsWith('/api/doc/') || p === '/api/wg/seen' || p.startsWith('/api/admin/') || p === '/api/logout' || p.startsWith('/api/mail') || p.startsWith('/api/notes') || p.startsWith('/api/push') || p.startsWith('/api/prefs'))) return send(res, 423, { error: 'That is paused during war games. End the battle to go back to the normal game.' });
    if (p === '/api/chaos/seen' && req.method === 'POST') { if (S.chaosLast && S.chaosLast.end) { meta(me.id).czSeen = S.chaosLast.end; persist(); } return send(res, 200, { ok: true }); }
    if (p === '/api/wg/seen' && req.method === 'POST') { delete S.wgSum[me.id]; persist(); return send(res, 200, { ok: true }); }
    if (p === '/api/dev' || p.startsWith('/api/dev/')) { try { const b = req.method === 'POST' ? await readBody(req, 6 * 1024) : null; if (b) touch(me.id, req); return send(res, 200, devHandle(me, p, req.method, b || {}, new URL(req.url, 'http://x').searchParams)); } catch (e) { return send(res, e.status || 400, { error: e.message || 'Something went wrong.' }); } }
    if (chaosOn() && ['/api/supporter/chest', '/api/supporter/rush', '/api/supporter/instant'].includes(p) && req.method === 'POST') return send(res, 423, { error: 'Supporter perks are paused during Chaos world so you don\'t lose them when the real world comes back. Claim them as soon as it ends.' });
    if (p === '/api/supporter' || p.startsWith('/api/supporter/')) { if (p !== '/api/supporter' && limited('sup:' + me.id, 20, 60e3)) return send(res, 429, { error: 'Slow down.' }); touch(me.id, req); if (await SUPP.handle(req, res, p, me)) return; }
    // Crash: checking on a running round and cashing out. Kept apart from ordinary game actions so a human check or the action limit can never get between a player and the cash-out button.
    if (p === '/api/casino/crash' && req.method === 'POST') {
      if (limited('crash:' + me.id, 60, 10e3)) return send(res, 429, { error: 'Slow down.' });
      const b = await readBody(req, 256), a = b.a === 'cash' ? 'cash' : 'peek'; { const jl = hcJail(me.id); if (jl) return send(res, 423, jl); }
      const W = mkWorld(); if (!W.A[me.id] || !W.A[me.id].crash) return send(res, 200, { casino: { g: 'crash', alive: false, none: true }, me: S.docs['nations/' + me.id] || null });
      const fair = fairOf(me.id); W.fairNonce = fair.nonce; W.fairHash = sha256(fair.seed); W.fairAt = nz => fairRng({ seed: fair.seed, client: fair.client, nonce: nz });
      const ncV = ncVenue(me.id); if (ncV) { W.czJ = null; W.czJ2 = null; W._ncMax = ncWMax(ncV, 'crash', null, me.id); W._nc0 = W.A[me.id].cash || 0; }
      let r; try { r = core.exec(W, me.id, { c: 'casino', g: 'crash', a }, Math.random); } catch (e) { if (e.user) return send(res, 400, { error: e.message }); throw e; }
      if (ncV) ncWPost(ncV, me, W, { g: 'crash' });
      if (W.casinoEv) casinoRecord(W); commit(W); if (a === 'cash' || !r.casino.alive) touch(me.id, req);
      return send(res, 200, { ok: true, msg: r.msg, casino: r.casino.alive ? r.casino : { ...r.casino, tot: casinoTotals() }, me: r.casino.alive ? undefined : S.docs['nations/' + me.id] || null });
    }
    if (p === '/api/casino/fair') { const f = fairOf(me.id);
      if (req.method === 'GET') return send(res, 200, fairView(f));
      const b = await readBody(req, 1024);
      if (b.op === 'client') { const c = String(b.client || '').trim(); if (!/^[A-Za-z0-9_-]{1,64}$/.test(c)) return send(res, 400, { error: 'Use 1 to 64 letters, numbers, dashes or underscores.' }); const n = S.docs['nations/' + me.id]; if (n && (n.bj || n.vp || n.craps || n.crash)) return send(res, 400, { error: 'Finish the round you are playing first.' });
        if (f.nonce > (f.from || 0)) { f.prev = [{ seed: f.seed, hash: sha256(f.seed), client: f.client, from: f.from || 0, to: f.nonce - 1, t: Date.now() }, ...(f.prev || [])].slice(0, 50); f.seed = crypto.randomBytes(32).toString('hex'); f.from = f.nonce; } // a new client seed always starts a new server seed, so every revealed period checks out
        f.client = c; persist(); return send(res, 200, fairView(f)); }
      if (b.op === 'rotate') { const n = S.docs['nations/' + me.id]; if (n && (n.bj || n.vp || n.craps || n.crash)) return send(res, 400, { error: 'Finish the round you are playing first.' });
        f.prev = [{ seed: f.seed, hash: sha256(f.seed), client: f.client, from: f.from || 0, to: f.nonce - 1, t: Date.now() }, ...(f.prev || [])].slice(0, 50); f.seed = crypto.randomBytes(32).toString('hex'); f.from = f.nonce; persist(); return send(res, 200, fairView(f)); }
      return send(res, 400, { error: 'Unknown operation.' }); }
    if (p.startsWith('/api/spy/')) return spyRoute(p, req, res, me);
    if (p === '/api/finale/seen' && req.method === 'POST') { const b = await readBody(req, 512); if (S.finaleLast && 'replay-' + S.finaleLast.id === String(b.id || '')) { S.finaleLast.seen[me.id] = 1; persist(); } return send(res, 200, { ok: true }); }
    if (p === '/api/poker' && req.method === 'POST' && finaleLock()) return send(res, 423, FINALE_LOCK_MSG);
    if (p === '/api/poker') return pokerRoute(p, req, res, me);
    if (p === '/api/cnight' && req.method === 'POST' && finaleLock()) return send(res, 423, FINALE_LOCK_MSG);
    if (p === '/api/cnight') return cnRoute(req, res, me);
    if (p === '/api/ncas' && req.method === 'POST' && finaleLock()) return send(res, 423, FINALE_LOCK_MSG);
    if (p === '/api/ncas') return ncRoute(req, res, me);
    if (p === '/api/casino/totals' && req.method === 'GET') return send(res, 200, { tot: casinoTotals() });
    if (p === '/api/casino/live' && req.method === 'GET') return send(res, 200, czLive(me.id));
    if (p === '/api/tb' && req.method === 'GET') return send(res, 200, tbView(me.id));
    if (p === '/api/tb' && req.method === 'POST') { if (limited('tb:' + me.id, 10, 10e3)) return send(res, 429, { error: 'Slow down.' }); const b = await readBody(req, 1024); touch(me.id, req); const r = tbAct(me, b || {}); if (r.err) return send(res, 400, { error: r.err, tb: tbView(me.id) }); return send(res, 200, r); }
    if (p === '/api/sx' && req.method === 'GET') return send(res, 200, sxView(me.id));
    if (p === '/api/sx/proof' && req.method === 'GET') return send(res, 200, { steps: S.sx.log.map(x => ({ n: x.n, t: x.t, p: x.p, h: x.h })), k: SX_ALL, how: 'Each fingerprint is SHA-256 of (the previous fingerprint + JSON of [step number, time, prices]).' });
    if (p === '/api/sx' && req.method === 'POST') { if (limited('sx:' + me.id, 10, 10e3)) return send(res, 429, { error: 'Slow down.' }); const b = await readBody(req, 1024); touch(me.id, req); const r = sxOrder(me, b || {}); if (r.err) return send(res, 400, { error: r.err }); return send(res, 200, { ok: true, ...r }); }
    if (p === '/api/late' && req.method === 'GET') return send(res, 200, lateView(me.id));
    if (p === '/api/timelapse' && req.method === 'GET') { if (limited('tl:' + me.id, 8, 30e3)) return send(res, 429, { error: 'Slow down.' }); return send(res, 200, tlView(me.id, /[?&]last=1/.test(req.url || ''))); }
    if (p === '/api/fin' && req.method === 'GET') return send(res, 200, finView(me.id));
    if (p === '/api/fin' && req.method === 'POST') { if (finaleLock()) return send(res, 423, FINALE_LOCK_MSG); if (limited('fin:' + me.id, 12, 10e3)) return send(res, 429, { error: 'Slow down.' }); const b = await readBody(req, 1024); touch(me.id, req); { const jl = hcJail(me.id); if (jl) return send(res, 423, jl); } const r = finAct(me.id, b); return send(res, r.error ? 400 : 200, r); }
    if (p === '/api/pc' && req.method === 'GET') return send(res, 200, pcView(me.id));
    if (p === '/api/pc' && req.method === 'POST') { if (finaleLock()) return send(res, 423, FINALE_LOCK_MSG); if (limited('pc:' + me.id, 10, 10e3)) return send(res, 429, { error: 'Slow down.' }); const b = await readBody(req, 1024); touch(me.id, req); { const jl = hcJail(me.id); if (jl) return send(res, 423, jl); } const r = pcAct(me.id, b); return send(res, r.error ? 400 : 200, r); }
    if (p === '/api/pm' && req.method === 'GET') return send(res, 200, pmView(me.id));
    if (p === '/api/pm' && req.method === 'POST') { if (finaleLock()) return send(res, 423, FINALE_LOCK_MSG); if (limited('pm:' + me.id, 10, 10e3)) return send(res, 429, { error: 'Slow down.' }); const b = await readBody(req, 1024); touch(me.id, req); { const jl = hcJail(me.id); if (jl) return send(res, 423, jl); } const r = pmBet(me.id, b); return send(res, r.error ? 400 : 200, r); }
    if (p === '/api/late' && req.method === 'POST') { if (finaleLock()) return send(res, 423, FINALE_LOCK_MSG); if (limited('late:' + me.id, 12, 10e3)) return send(res, 429, { error: 'Slow down.' }); const b = await readBody(req, 2048); touch(me.id, req); { const jl = hcJail(me.id); if (jl) return send(res, 423, jl); }
      const r = lateAct(me.id, b || {}); return send(res, r.error ? 400 : 200, r); }
    if (p === '/api/routeq' && req.method === 'GET') { const W = mkWorld(), q = {}; if (W.A[me.id]) for (const v of Object.keys(W.A)) if (v !== me.id && core.routeOk(W, me.id, v)) q[v] = { pay: core.routePay(W, me.id, v), cost: core.routeCost(W, me.id, v) }; return send(res, 200, { q, t: Date.now() }); } // exact trade route quotes for your allies (partners' tax rates are private, so the browser can't work them out)
    if (p === '/api/season' && req.method === 'GET') return send(res, 200, { cur: seasonView(seasonW(), S.seasons.cur, me.id), hof: noLeaders(HOF) });
    if (p === '/api/me' && req.method === 'GET') { touch(me.id, req); return send(res, 200, pub(me)); }
    if (p === '/api/account/save' && req.method === 'POST') {
      const u = S.users[me.id]; if (!u.guest) return send(res, 400, { error: 'Your account is already saved.' });
      if (limited('save:' + me.id, 10, 15 * 60e3)) return send(res, 429, { error: 'Too many attempts. Wait 15 minutes.' });
      const b = await readBody(req, 4096);
      const email = String(b.email || '').trim().toLowerCase(), name = String(b.name || '').trim(), pw = String(b.password || '');
      if (!EMAIL_RE.test(email)) return send(res, 400, { error: 'Enter a valid email address.' });
      if (!NAME_RE.test(name)) return send(res, 400, { error: 'Leader name must be 2–20 letters, numbers, spaces, dots, dashes or underscores.' });
      if (MOD.isProfane(name)) return send(res, 400, { error: 'Please choose a different leader name.' });
      if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: 'Password must be at least 8 characters.' });
      if (!b.agree) return send(res, 400, { error: 'Please agree to the Terms and Privacy Policy.' });
      if (findByEmail(email)) return send(res, 409, { error: 'An account with that email already exists.' });
      if (Object.entries(S.users).some(([id2, x]) => id2 !== me.id && x.name.toLowerCase() === name.toLowerCase())) return send(res, 409, { error: 'That leader name is taken.' });
      Object.assign(u, { email, name, ...hashPw(pw) }); delete u.guest; persist(); broadcast('user', { id: me.id, name: pubName(me.id) });
      return send(res, 200, { ok: true, me: pub({ id: me.id, ...u }) });
    }
    if (p === '/api/invite' && req.method === 'GET') {
      const code = inviteCode(me.id), joined = Object.values(S.users).filter(u => u.ref === me.id).length, rewarded = (meta(me.id).invites || 0);
      const W_ = mkWorld(); return send(res, 200, { code, joined, rewarded, max: INVITE.max, welcome: INVITE.welcome, pay: invitePay(W_, me.id), rank: WP.RANKS[INVITE.rank][1] });
    }
    if (p === '/api/chatmedia' && req.method === 'POST') { // upload a voice clip or a GIF for world chat; returns the token to put in the message
      const k = new URL(req.url, 'http://x').searchParams.get('k') === 'voice' ? 'voice' : 'gif', nat = S.docs['nations/' + me.id];
      if (!nat) return send(res, 403, { error: 'Found your nation to join the conversation.' }); if (isMuted(me.id)) return send(res, 403, { error: 'You are muted by the administrators.' });
      if (!me.admin && (nat.created || 0) > Date.now() - CMEDIA.ageD * 864e5) return send(res, 403, { error: `Voice messages and GIFs unlock when your nation is ${CMEDIA.ageD} days old.` });
      if (limited('cmedia:' + me.id, 4, 60e3) || limited('cmediaH:' + me.id, 40, 60 * 60e3)) return send(res, 429, { error: 'Slow down a little.' });
      const buf = await readRaw(req, k === 'voice' ? CMEDIA.voiceMax : CMEDIA.gifMax); if (buf.length < 64) return send(res, 400, { error: 'That file is empty.' });
      let ext = null; if (k === 'gif') { if (buf.slice(0, 4).toString('latin1') === 'GIF8') ext = 'gif'; } else if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) ext = 'webm'; else if (buf.slice(0, 4).toString('latin1') === 'OggS') ext = 'ogg'; else if (buf.slice(4, 8).toString('latin1') === 'ftyp') ext = 'm4a';
      if (!ext) return send(res, 400, { error: k === 'gif' ? 'Only .gif files can be shared.' : 'That recording could not be read.' });
      const id = (k === 'voice' ? 'v' : 'g') + crypto.randomBytes(8).toString('hex'); fs.mkdirSync(MEDIA_DIR, { recursive: true }); fs.writeFileSync(path.join(MEDIA_DIR, id + '.' + ext), buf);
      S.cmedia = S.cmedia || {}; S.cmedia[id] = { u: me.id, t: Date.now(), ext, k, b: buf.length }; persist(); stat('chatmedia');
      return send(res, 200, { ok: true, tok: `[[${k}:${id}]]` });
    }
    { const mm = p.match(/^\/api\/media\/([vg][0-9a-f]{16})$/); if (mm && req.method === 'GET') { const x = (S.cmedia || {})[mm[1]]; const f = x && path.join(MEDIA_DIR, mm[1] + '.' + x.ext); if (!x || !fs.existsSync(f)) return send(res, 404, { error: 'This clip has expired.' });
      res.writeHead(200, { 'Content-Type': CMEDIA_TYPE[x.ext] || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Length': x.b || fs.statSync(f).size }); return fs.createReadStream(f).pipe(res); } }
    if (p === '/api/bug' && req.method === 'POST') {
      const b = await readBody(req, 1200 * 1024); const idea = b.kind === 'idea';
      if (limited((idea ? 'idea:' : 'bug:') + me.id, idea ? 10 : 6, 60 * 60e3)) return send(res, 429, { error: `Thanks — you have sent several ${idea ? 'ideas' : 'reports'} already. Try again later.` });
      const text = String(b.text || '').trim().slice(0, 2000); if (text.length < 5) return send(res, 400, { error: idea ? 'Please write your idea first.' : 'Please describe what happened.' });
      const id = rid(); let img = false;
      if (!idea && typeof b.img === 'string' && b.img.startsWith('data:image/jpeg;base64,')) { const buf = Buffer.from(b.img.slice(23), 'base64'); if (buf.length > 100 && buf.length < 1100 * 1024 && buf[0] === 0xff && buf[1] === 0xd8) { fs.mkdirSync(BUG_DIR, { recursive: true }); fs.writeFileSync(path.join(BUG_DIR, id + '.jpg'), buf); img = true; } }
      const ctx = { page: String(b.page || '').slice(0, 40), ua: String(req.headers['user-agent'] || '').slice(0, 200), screen: String(b.screen || '').slice(0, 30), errors: (Array.isArray(b.errors) ? b.errors : []).slice(0, 10).map(x => String(x).slice(0, 300)) };
      S.bugs.unshift({ id, t: Date.now(), by: me.id, byName: me.name, nation: nationName(me.id), text, img, ...ctx, ...(idea ? { kind: 'idea' } : {}), done: false });
      { const keep = k => S.bugs.filter(x => (x.kind === 'idea') === k).slice(0, 300); S.bugs = [...keep(false), ...keep(true)].sort((x, y) => y.t - x.t); } persist(); /* bugs and ideas each keep their latest 300 */
      for (const [aid2, u] of Object.entries(S.users)) if (u.admin) addNote(aid2, 'admin', `${idea ? '💡 Idea' : 'Bug report'} from ${me.name}: ${text.slice(0, 100)}`);
      return send(res, 200, { ok: true });
    }
    if (p.startsWith('/api/account/') && req.method === 'POST') {
      if (limited('acct:' + me.id, 6, 15 * 60e3)) return send(res, 429, { error: 'Too many attempts. Wait 15 minutes.' });
      const b = await readBody(req, 4096); const u = S.users[me.id]; const cur = cookies(req).wp_s;
      const pwOk = () => checkPw(String(b.password || '').slice(0, 200), u);
      if (p === '/api/account/password') {
        if (!pwOk()) return send(res, 400, { error: 'Your current password is incorrect.' });
        const nx = String(b.next || ''); if (nx.length < 8 || nx.length > 200) return send(res, 400, { error: 'New password must be at least 8 characters.' });
        Object.assign(u, hashPw(nx)); for (const [t, s2] of Object.entries(S.sessions)) if (s2.uid === me.id && t !== tokHash(cur)) delete S.sessions[t];
        persist(); return send(res, 200, { ok: true });
      }
      if (p === '/api/account/signout-all') {
        for (const [t, s2] of Object.entries(S.sessions)) if (s2.uid === me.id) delete S.sessions[t];
        for (const c of clients) if (c.uid === me.id) endStream(c);
        persist(); return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
      }
      if (p === '/api/account/delete') {
        if (!pwOk()) return send(res, 400, { error: 'Your password is incorrect.' });
        if (b.confirm !== 'DELETE') return send(res, 400, { error: 'Type DELETE to confirm.' });
        if (u.admin && Object.values(S.users).filter(x => x.admin).length <= 1) return send(res, 400, { error: 'You are the only administrator, so this account cannot be deleted.' });
        const nm = u.name, em = u.email; wipeUser(me.id); audit(nm, 'Deleted their own account', nm + ' (' + em + ')');
        return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
      }
      return send(res, 404, { error: 'Not found.' });
    }
    if (p.startsWith('/api/admin/')) return await adminRoute(p, req, res, me); // await, so its errors reach the catch below and always get an answer

    if (p === '/api/stream' && req.method === 'GET') {
      if (clients.size >= 5000) return send(res, 503, { error: 'The server is very busy. Try again shortly.' });
      touch(me.id, req);
      // the live stream is gzip-compressed when the page asks for it (?z=1): game updates are repetitive JSON and shrink to a fraction. Every message is flushed at once.
      const zip = new URL(req.url, 'http://x').searchParams.get('z') === '1' && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', ...(zip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) });
      let out = null; if (zip) { out = zlib.createGzip({ level: 6, memLevel: 6, windowBits: 14, flush: zlib.constants.Z_SYNC_FLUSH }); out.on('error', () => {}); out.pipe(res); }
      const c = { res, out, uid: me.id, ip: ipOf(req), slim: new URL(req.url, 'http://x').searchParams.get('k') === '1' };
      (out || res).write('retry: 3000\n\n'); write(c, 'init', snapshot(me.id));
      const mine = [...clients].filter(x => x.uid === me.id); if (mine.length >= 6) { endStream(mine[0]); clients.delete(mine[0]); }
      clients.add(c); const bye = () => { clients.delete(c); if (out) try { out.destroy(); } catch (e) {} }; res.on('error', bye); req.on('close', bye);
      return;
    }

    // Every game action goes through here. The server validates it and applies it.
    if (p === '/api/games/deco' && req.method === 'POST') { const b = await readBody(req, 2048); try { return send(res, 200, gDecoSet(me, b || {})); } catch (e) { return send(res, e.status || 400, { error: e.message }); } }
    if (p === '/api/games/host' && req.method === 'POST') { const b = await readBody(req, 256); try { return send(res, 200, gHostAnswer(me, !!(b || {}).yes)); } catch (e) { return send(res, e.status || 400, { error: e.message }); } }
    if (p === '/api/merch' && req.method === 'GET') return send(res, 200, merchView(me.id));
    if (p === '/api/merch' && req.method === 'POST') { const b = await readBody(req, 256); try { return send(res, 200, merchBuy(me, String((b || {}).item || ''))); } catch (e) { return send(res, e.status || 400, { error: e.message }); } }
    if (p === '/api/cmd' && req.method === 'POST' && finaleLock()) return send(res, 423, FINALE_LOCK_MSG);
    if (p === '/api/cmd' && req.method === 'POST') {
      if (limited('cmd:' + me.id, 30, 10e3)) { flag(me.id, 'Sending game actions faster than a person can click (possible bot/script)'); return send(res, 429, { error: 'Slow down.' }); }
      const b = await readBody(req, 8 * 1024);
      touch(me.id, req); health.cmds++; stat('cmds');
      if (b && b.c === 'exped' && b.op === 'pchat') { if (isMuted(me.id)) return send(res, 403, { error: 'You are muted by the administrators and cannot post right now.' }); b.x = MOD.cleanChat(String(b.x || '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200)); } // Dec 7: party chat on joint expeditions goes through the same filter as world chat
      { const jl = hcJail(me.id); if (jl) return send(res, 423, jl); }
      if (b && b.c && b.c !== 'oplock') { const g = hcGate(me.id, b.c === 'act'); if (g) return send(res, g.jail ? 423 : 428, g); } // now and then, a quick human check before an operation (any kind)
      { const g = wgOf(me.id); if (g) return wgCmd(g, me, b || {}, res); }
      const W = mkWorld();
      let ncV = null; if (b && b.c === 'casino') { ncV = ncVenue(me.id); if (ncV && b.nc !== ncV.u && !ncOpenRound(W.A[me.id])) { delete S.ncas.at[me.id]; ncV = null; } /* the page says it is at the World Casino: the seat is given up, so the page and the server always agree on who the house is */
        else if (!ncV && b.nc) return send(res, 400, { error: 'You are no longer seated at that casino. Open it again from Nation casinos.' });
        if (!ncV && wcOff() && !(b.g === 'slots' && b.free)) { const n0 = W.A[me.id] || {}, g0 = String(b.g || ''), a0 = String(b.a || ''); /* Dec 11 (owner): the World Casino is closed; only player-run casinos take bets. A round already open can be finished, and prize free spins still work. */
          if (!((g0 === 'bj' && n0.bj && a0 !== 'deal') || (g0 === 'vp' && n0.vp) || (g0 === 'crash' && n0.crash) || (g0 === 'craps' && n0.craps && a0 !== 'field'))) return send(res, 400, { error: 'The World Casino has closed. All betting is now at nation casinos: open Casinos and step inside one.' }); }
        if (ncV) { const er = ncWPre(ncV, me, b, W); if (er) return send(res, 400, { error: er }); } } /* seated at a nation casino: its vault is the house */
      if ((S.fresh || core.fairOn(W)) && ['aid', 'offer'].includes(b.c) && typeof b.v === 'string' && b.v !== me.id && sharesNetwork(me.id, b.v)) return send(res, 400, { error: S.fresh ? 'During the season you can\'t send aid or trade offers to an account on the same network as yours.' : 'You can\'t send aid or trade offers to an account on the same network as yours.' });
      if ((S.fresh || core.fairOn(W)) && b.c === 'relief') { const d = (S.dis || []).find(x => x.id === String(b.id)); if (d && d.u !== me.id && sharesNetwork(me.id, d.u)) return send(res, 400, { error: (S.fresh ? 'During the season you can\'t' : 'You can\'t') + ' send relief to an account on the same network as yours.' }); }
      if (b.c === 'aid' && typeof b.v === 'string' && sharesNetwork(me.id, b.v)) flag(me.id, `Sent aid to ${(S.users[b.v] || {}).name || 'a player'}, who uses the same network (possible second account)`);
      if (b.c === 'found' && typeof b.name === 'string' && MOD.isProfane(b.name)) return send(res, 400, { error: 'Please choose a different name for your nation.' });
      if ((b.c === 'found' || b.c === 'movecap') && typeof b.name === 'string' && SUPP.reservedBy(b.name, me.id)) return send(res, 400, { error: 'That nation name is reserved by a World Powers supporter. Please choose another.' });
      if (b.c === 'flag' && typeof b.motto === 'string' && MOD.isProfane(b.motto)) return send(res, 400, { error: 'Please choose a different motto.' });
      if (b.c === 'games' && b.op === 'nick' && typeof b.name === 'string' && MOD.isProfane(b.name)) return send(res, 400, { error: 'Please choose a different nickname.' });
      if (b.c === 'bloc' && ['name', 'tag', 'motto', 'text'].some(k => typeof b[k] === 'string' && MOD.isProfane(b[k]))) return send(res, 400, { error: 'Please choose different wording.' });
      if (b.c === 'movecap' && typeof b.name === 'string' && MOD.isProfane(b.name)) return send(res, 400, { error: 'Please choose a different name for your nation.' });
      if (b.c === 'offer' && b.v && S.users[b.v] && sharesNetwork(me.id, b.v)) flag(me.id, `Sent a trade offer to ${(S.users[b.v] || {}).name || 'a player'}, who uses the same network (possible second account)`);
      let r;
      let fair = null, useRng = rng; if (b.c === 'casino') { fair = fairOf(me.id); W.fairNonce = fair.nonce; W.fairHash = sha256(fair.seed); W.fairAt = nz => fairRng({ seed: fair.seed, client: fair.client, nonce: nz }); useRng = fairRng(fair); }
      const readyAt = b.c === 'act' && W.A[me.id] ? +((W.A[me.id].cd || {})[String(b.k)] || 0) : 0;
      const preOwn = b.c === 'attack' && W.OWN[+b.h] ? W.OWN[+b.h].u : null;
      try { r = core.exec(W, me.id, b, useRng); }
      catch (e) { if (e.user) { actLog(me.id, W, b, false, e.message); return send(res, 400, { error: e.message }); } throw e; }
      try { useMark(me.id, b); } catch (e) {}
      if (fair) { if (r.casino) r.casino.fair = { nonce: fair.nonce, hash: W.fairHash }; fair.nonce++; }
      if (preOwn && r && r.battle && r.battle.win) try { for (const m of (S.pm && S.pm.m) || []) if (m.k === 'war' && m.capOn && ((m.a === me.id && m.b === preOwn) || (m.b === me.id && m.a === preOwn))) { m.cap = m.cap || {}; m.cap[+b.h] = me.id; } } catch (e) {}
      if (b.c === 'dip' && b.kind === 'peace' && typeof b.v === 'string' && S.users[b.v] && !BOTS.isBot(b.v) && r.msg !== undefined && core.atWar(W, me.id, b.v)) { const seen = (S.meta[b.v] || {}).lastSeen || 0, on = [...clients].some(c => c.uid === b.v); if (!on && Date.now() - seen >= PEACE_IDLE.awayH * 36e5) r.msg = `Peace offered. They haven't played for over a day, so if they don't answer within ${PEACE_IDLE.waitH} hours, peace is signed for them automatically.`; }
      actLog(me.id, W, b, true, r.msg); try { botRecord(me.id, b, readyAt, req, b.c === 'act' && W.A[me.id] ? Math.max(0, +((W.A[me.id].cd || {})[String(b.k)] || 0) - Date.now()) : 0); } catch (e) {} pactCheck(W); if (W.crch || (b.c === 'attack' && S.crisis)) crisisCheck(W);
      if (b.c === 'found' && !S.fresh && W.A[me.id] && (S.meta[me.id] || {}).dormant) { const d = S.meta[me.id].dormant, n = W.A[me.id]; delete S.meta[me.id].dormant; // a nation released while its leader was away comes back with them
        for (const k of IDLE_KEEP) if (d[k] != null) n[k] = (k === 'res') ? { ...n.res, ...d.res } : d[k]; W.changed.add(me.id); r.msg = (r.msg || '') + ` Welcome back: the treasury, research, army and titles of ${d.name} are yours again.`; }
      if (b.c === 'found') { stat('nations'); if (!S.fresh) inviteReward(W, me.id); else if (S.seasons.cur && S.seasons.cur.fresh) { const pl = S.seasons.cur.played = S.seasons.cur.played || {}; pl[me.id] = 1; } } if (b.c === 'found' && S.fresh && W.A[me.id] && champCarry(W.A[me.id], me.id)) W.changed.add(me.id);
      if (!S.fresh && !chaosOn() && me.ref && !me.refRank) inviteRank(W, me.id);
      const pendFound = b.c === 'found' && !S.fresh && S.meta[me.id] && (S.meta[me.id].seasonPending || []).length;
      if (ncV) ncWPost(ncV, me, W, b);
      if (W.casinoEv) casinoRecord(W);
      commit(W); if (pendFound) seasonPendingApply(me.id);
      if (W.wgStart) { if (!wgBegin(W.wgStart.a, W.wgStart.b)) r.msg = 'War games could not start right now.'; }
      // your own nation comes back with the answer, so the screen updates the moment the action is done (no waiting on the live stream)
      const fell = b.c === 'attack' ? (W.fallen || []).find(f => f.by === me.id && !BOTS.isBot(f.id)) : null; /* a player's capital fell: the attacker may leave them a last message */
      return send(res, 200, { ok: true, fell: fell ? { id: fell.id, t: fell.t, name: fell.name, mins: LASTWORDS_MIN } : undefined, msg: r.msg, battle: r.battle, camp: r.camp, pirate: r.pirate, vote: r.vote, voted: r.voted, wg: r.wg, trek: r.trek, exec: r.exec, /* Dec 12: the athlete an execution removed, for the scene */ /* Dec 7: pirate and vote results now reach the page (they were dropped, so a hunt or a vote looked like it did nothing) */ strike: r.strike ? { h: r.strike.h } : undefined, heavy: r.heavy ? { h: r.heavy.h } : undefined, /* where the strike landed, so the camera can follow it */ promoted: W.promoted || null, selHex: W.selHex != null ? W.selHex : null, covert: r.ok, casino: r.casino ? { ...r.casino, tot: casinoTotals() } : undefined, me: S.docs['nations/' + me.id] || null });
    }

    // ---- last words: the conqueror of a player's capital may leave one short message on that player's fall screen ----
    if (p === '/api/lastwords' && req.method === 'POST') {
      if (limited('lastwords:' + me.id, 10, 10 * 60e3)) return send(res, 429, { error: 'Slow down.' });
      const b = await readBody(req, 2048); touch(me.id, req);
      const rec = S.fallen.find(f => f.id === String(b.id || '') && f.t === +b.t && f.by === me.id && !f.ai);
      if (!rec) return send(res, 400, { error: 'You can only leave a last message for a nation whose capital you captured.' });
      if (Date.now() - rec.t > LASTWORDS_MIN * 60e3) return send(res, 400, { error: `Last messages can only be sent in the first ${LASTWORDS_MIN} minutes after the capital falls.` });
      if (rec.msg) return send(res, 400, { error: 'You already left a last message for this nation.' });
      const text = String(b.text || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LASTWORDS_MAX);
      if (!text) return send(res, 400, { error: 'Write a message first.' });
      if (MOD.isProfane(text)) return send(res, 400, { error: 'Please choose different wording.' });
      rec.msg = text; const m = S.meta[rec.id]; if (m && m.fallen && m.fallen.t === rec.t) m.fallen.msg = text;
      sendTo(rec.id, 'lastwords', { t: rec.t, msg: text });
      addNote(rec.id, 'attack', `${rec.byName} left a last message on the fall of ${rec.name}: “${text}”`);
      persist(); return send(res, 200, { ok: true });
    }

    // ---- mail ----
    if (p === '/api/trap' && req.method === 'POST') { // fair play: the page reports a click that no person could have made. Flag only: it shows on Cheat watch and feeds nothing automatic.
      if (limited('trap:' + me.id, 3, 10 * 60e3)) return send(res, 200, { ok: true }); const b = await readBody(req, 512), k = String(b.k || ''), act = String(b.act || '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24);
      if (k === 'synthetic') flag(me.id, `A button was pressed by a script, not by a tap or click (action: ${act || 'unknown'})`); else if (k === 'hidden') flag(me.id, 'Pressed an invisible button that only a script can reach'); return send(res, 200, { ok: true }); }
    if (p === '/api/faqfind' && req.method === 'GET') { if (limited('faqf:' + me.id, 30, 60e3)) return send(res, 429, { error: 'Slow down.' }); const q = String((new URL(req.url, 'http://x')).searchParams.get('q') || '').slice(0, 400); return send(res, 200, { hits: hdFaqFind(q, 3).filter(x => x.sure || x.title >= 40).map(x => ({ q: x.q, a: x.a.length > 420 ? x.a.slice(0, 400).replace(/\s+\S*$/, '') + '…' : x.a })) }); }
    if (p === '/api/mail' && req.method === 'GET') return send(res, 200, { mail: (S.mail[me.id] || []).map(m => ({ ...m, fromName: nationName(m.from), toName: nationName(m.to), fromLeader: m.from === HD ? 'Game staff' : m.from === me.id ? me.name : nationName(m.from), toLeader: m.to === HD ? 'Game staff' : m.to === me.id ? me.name : nationName(m.to) })) });
    if (p === '/api/mail/send' && req.method === 'POST') {
      if (limited('mail:' + me.id, 10, 10 * 60e3)) return send(res, 429, { error: 'You are sending mail too quickly. Try again in a few minutes.' });
      const b = await readBody(req, 8 * 1024); touch(me.id, req); return send(res, 200, mailSend(me, b));
    }
    if ((p === '/api/mail/read' || p === '/api/mail/delete') && req.method === 'POST') {
      const b = await readBody(req, 1024); const list = S.mail[me.id] || [];
      if (p.endsWith('read')) { for (const m of list) if (b.all || m.id === b.id) if (m.box === 'in') m.read = true; }
      else if (b.all) { const box = b.box === 'out' ? 'out' : b.box === 'in' ? 'in' : null; S.mail[me.id] = box ? list.filter(m => m.box !== box) : []; } // delete all (one box, or everything)
      else S.mail[me.id] = list.filter(m => m.id !== b.id);
      persist(); sendTo(me.id, 'mail', { unread: (S.mail[me.id] || []).filter(m => m.box === 'in' && !m.read).length }); return send(res, 200, { ok: true });
    }
    // ---- notifications ----
    if (p === '/api/notes/read' && req.method === 'POST') { for (const n of S.notes[me.id] || []) n.read = true; persist(); return send(res, 200, { ok: true }); }
    if (p === '/api/notes/clear' && req.method === 'POST') { const b = await readBody(req, 1024); if (typeof b.id === 'string') S.notes[me.id] = (S.notes[me.id] || []).filter(n => n.id !== b.id); else S.notes[me.id] = []; persist(); return send(res, 200, { ok: true });}
    if (p === '/api/opvote' && req.method === 'POST') { // thumbs up/down on an intelligence mission (send the same vote again to take it back)
      const b = await readBody(req, 512), op = String(b.op || ''), v = b.v > 0 ? 1 : b.v < 0 ? -1 : 0;
      if (!WP.COVERT[op] || !Object.prototype.hasOwnProperty.call(WP.COVERT, op)) return send(res, 400, { error: 'Unknown mission.' });
      if (S.users[me.id] && S.users[me.id].test) return send(res, 400, { error: 'Test accounts do not vote.' });
      const m = OPV()[op] = OPV()[op] || {}; if (v) m[me.id] = v; else delete m[me.id]; persist();
      return send(res, 200, { ok: true, opVotes: opVotesFor(me.id) });
    }
    if (p === '/api/poll' && req.method === 'POST') {
      const b = await readBody(req, 8192), q = S.polls.find(x => x.id === b.id); if (!q) return send(res, 404, { error: 'That poll has ended.' });
      if (!pollOpen(q)) return send(res, 400, { error: 'That poll has closed.' }); q.answers = q.answers || {}; q.skips = q.skips || {};
      if (q.answers[me.id]) return send(res, 400, { error: 'You already answered this poll.' });
      if (b.skip) { q.skips[me.id] = Date.now(); persist(); return send(res, 200, { ok: true }); }
      const A = Array.isArray(b.answers) ? b.answers : [], out = [];
      for (let i = 0; i < q.questions.length; i++) { const Q = q.questions[i], a = A[i] || {}; let pick = (Array.isArray(a.pick) ? a.pick : [a.pick]).map(Number).filter(x => Number.isInteger(x) && x >= 0 && x < Q.opts.length); pick = [...new Set(pick)]; if (!Q.multi) pick = pick.slice(0, 1);
        const other = Q.other ? MOD.clean(String(a.other || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300)) : ''; if (!pick.length && !other) return send(res, 400, { error: `Answer question ${i + 1} first.` }); out.push({ pick, other }); }
      q.answers[me.id] = { t: Date.now(), a: out, name: (S.users[me.id] || {}).name || '', nation: (S.docs['nations/' + me.id] || {}).name || '' }; delete q.skips[me.id]; persist();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/prefs' && req.method === 'POST') {
      const b = await readBody(req, 2048); const pr = prefsOf(me.id); for (const k of NOTE_KINDS) if (typeof b[k] === 'boolean') pr[k] = b[k]; if (typeof b.seasonMail === 'boolean') pr.seasonMail = b.seasonMail;
      // spy mini-games: a player may opt out (nobody can use the vault, cipher or sniper on them, and they cannot use them either). Once a day, so it cannot be flipped to dodge an attack.
      if (typeof b.spygames === 'boolean' && b.spygames !== pr.spygames) { const m = meta(me.id); if (limited('spyopt:' + me.id, 6, 60e3)) return send(res, 429, { error: 'Slow down a little.', prefs: pr }); if (SPYG.has(me.id)) return send(res, 400, { error: 'Finish your spy operation first.', prefs: pr }); pr.spygames = b.spygames; m.spyOptT = Date.now(); setTimeout(() => broadcast('spyopt', spyOptList()), 0); }
      meta(me.id).prefs = pr; persist(); return send(res, 200, { ok: true, prefs: pr });
    }
    if (p === '/api/push/subscribe' && req.method === 'POST') {
      const b = await readBody(req, 4096); const s = b.sub || {};
      if (typeof s.endpoint !== 'string' || !PUSH_HOST.test(s.endpoint) || s.endpoint.length > 1000 || !s.keys || typeof s.keys.p256dh !== 'string' || typeof s.keys.auth !== 'string') return send(res, 400, { error: 'Invalid subscription.' });
      const clean = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh.slice(0, 200), auth: s.keys.auth.slice(0, 100) } };
      S.push[me.id] = [clean, ...(S.push[me.id] || []).filter(x => x.endpoint !== clean.endpoint)].slice(0, 5); persist();
      pushTo(me.id, { title: 'World Powers', body: 'Notifications are on. We will alert you about attacks, mail, diplomacy and more.', url: '/play', tag: 'welcome' });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/push/unsubscribe' && req.method === 'POST') { const b = await readBody(req, 4096); S.push[me.id] = (S.push[me.id] || []).filter(x => !b.endpoint || x.endpoint !== b.endpoint); persist(); return send(res, 200, { ok: true }); }
    // ---- moderation by players ----
    if (p === '/api/mute' && req.method === 'POST') {
      const b = await readBody(req, 1024); const id = String(b.id || ''); if (!S.users[id] || id === me.id) return send(res, 400, { error: 'Unknown player.' });
      const m = meta(me.id); m.muted = (m.muted || []).filter(x => x !== id); if (b.mute) m.muted.push(id); m.muted = m.muted.slice(-200); persist(); return send(res, 200, { ok: true, muted: m.muted });
    }
    if (p === '/api/report' && req.method === 'POST') {
      if (limited('report:' + me.id, 10, 60 * 60e3)) return send(res, 429, { error: 'Too many reports. Try again later.' });
      const b = await readBody(req, 4096); const about = String(b.id || ''); if (!S.users[about]) return send(res, 400, { error: 'Unknown player.' }); if (S.users[about].test) return send(res, 400, { error: 'Test is an admin test account, not a real player.' });
      setImmediate(() => ownerAlert('report', `${me.name} reported ${S.users[about].name}`)); S.reports.unshift({ id: rid(), t: Date.now(), by: me.id, byName: me.name, about, aboutName: S.users[about].name, kind: ['chat', 'mail', 'name', 'other'].includes(b.kind) ? b.kind : 'other', text: String(b.text || '').slice(0, 500), reason: String(b.reason || '').slice(0, 300), done: false });
      S.reports = S.reports.slice(0, 500); persist(); return send(res, 200, { ok: true });
    }
    // ---- World Council ----
    if ((p.startsWith('/api/bm/') || p.startsWith('/api/council/') || p === '/api/mail/send') && req.method === 'POST' && hcJail(me.id)) return send(res, 423, hcJail(me.id));
    if ((p.startsWith('/api/bm/') || p.startsWith('/api/council/')) && req.method === 'POST' && finaleLock()) return send(res, 423, FINALE_LOCK_MSG);
    if (p === '/api/jail' && req.method === 'GET') return send(res, 200, { jail: hcJail(me.id) });
    if (p === '/api/hc' && req.method === 'POST') { if (limited('hc:' + me.id, 20, 60e3)) return send(res, 429, { error: 'Slow down.' }); const b = await readBody(req, 512); touch(me.id, req); return send(res, 200, hcAnswer(me.id, b || {})); }
    if (p === '/api/council/propose' && req.method === 'POST') { const b = await readBody(req, 2048); touch(me.id, req); councilPropose(me.id, b); return send(res, 200, { ok: true }); }
    // daily thank-you for voting for the game: once every 24 hours per account, 1% of GDP ($1M to $25M). The vote itself can't be checked, so the daily limit keeps it fair.
    if (p === '/api/vote-bonus' && req.method === 'POST') { // every voting site pays its own bonus whenever its button is lit (6 hours after the last claim on that site)
      touch(me.id, req); const n = S.docs['nations/' + me.id]; if (!n) return send(res, 400, { error: 'Found a nation first, then vote to get your bonus.' });
      const bb = await readBody(req, 256), site = VOTE_SITES[bb.site] ? String(bb.site) : 'gt', m = meta(me.id), now = Date.now(); m.voteS = m.voteS || {};
      if (!m.voteS.gt && m.voteT && !bb.site) m.voteS.gt = m.voteT; // an old page that does not say which site: count it as Gametoor
      const wait = (m.voteS[site] || 0) + VOTE_GAP - now;
      if (wait > 0) return send(res, 200, { ok: false, site, voteS: m.voteS, next: m.voteS[site] + VOTE_GAP, msg: `Thanks for voting! Your ${VOTE_SITES[site]} bonus is ready again in ${Math.floor(wait / HOUR)}h ${Math.floor(wait % HOUR / 60e3)}m.` });
      const amt = voteBonus(n); core.finSync(null, n); n.cash = (n.cash || 0) + amt; core.finSync(null, n, 'rewards'); m.voteS[site] = now; m.voteT = now; (n.log = n.log || []).unshift({ t: now, x: `Thank you for voting for World Powers on ${VOTE_SITES[site]}: +${WP.moneyS(amt)} bonus.` }); n.log = n.log.slice(0, 60);
      setDoc('nations', me.id, n); stat('votes'); persist(); return send(res, 200, { ok: true, amt, site, voteS: m.voteS, next: now + VOTE_GAP, msg: `Thanks for voting on ${VOTE_SITES[site]}! +${WP.moneyS(amt)} has been added to your treasury.` });
    }
    if (p === '/api/bm' && req.method === 'GET') return send(res, 200, bmView(me.id));
    if (p.startsWith('/api/bm/') && req.method === 'POST') { if (limited('bm:' + me.id, 12, 60e3)) return send(res, 429, { error: 'Slow down: the black market is watching.' }); const b = await readBody(req, 1024); touch(me.id, req);
      const fn = { '/api/bm/post': bmPost, '/api/bm/cancel': bmCancel, '/api/bm/buy': bmBuy }[p]; if (!fn) return send(res, 404, { error: 'Not found.' }); return send(res, 200, fn(me.id, b)); }
    if (p === '/api/council/bribe' && req.method === 'POST') { await readBody(req, 256); touch(me.id, req); const r = councilBribe(me.id); return send(res, 200, { ok: true, ...r }); }
    if (p === '/api/council/vote' && req.method === 'POST') { const b = await readBody(req, 1024); touch(me.id, req); councilVote(me.id, b); return send(res, 200, { ok: true }); }

    const m = p.match(/^\/api\/doc\/(chat|online)\/([A-Za-z0-9_-]{1,64})$/);
    if (m) {
      const [, col, id] = m;
      if (id !== me.id) return send(res, 403, { error: 'You can only change your own data.' });
      if (req.method === 'PUT') {
        if (limited('w:' + me.id, 30, 10e3)) return send(res, 429, { error: 'Slow down.' });
        let d = await readBody(req, 160 * 1024); // up to 40 messages of 1,000 characters
        if (col === 'online') { d = { t: Date.now() }; touch(me.id, req); if (me.admin && me.incog) { if (S.docs['online/' + me.id]) setDoc('online', me.id, null); return send(res, 200, { ok: true, incog: true }); } } // incognito: the owner plays without showing as online
        else {
          if (isMuted(me.id)) return send(res, 403, { error: 'You are muted by the administrators.' });
          if (limited('chat:' + me.id, 12, 20e3)) return send(res, 429, { error: 'You are sending messages too quickly.' });
          if (!S.docs['nations/' + me.id]) return send(res, 403, { error: 'Found your nation to join the conversation.' });
          const prevT = ((S.docs['chat/' + me.id] || {}).m || [])[0]?.t || 0;
          d = cleanChat(d); stat('chat');
          const nm = d.m[0]; if (nm && nm.t > prevT && nm.x.includes('@')) { const low = nm.x.toLowerCase(); let k = 0;
            for (const [uid2, u2] of Object.entries(S.users)) { const nn2 = (S.docs['nations/' + uid2] || {}).name; if (k >= 3 || uid2 === me.id || u2.banned || !nn2) continue; if (low.includes('@' + nn2.toLowerCase()) && !((meta(uid2).muted || []).includes(me.id))) { k++; addNote(uid2, 'mention', `${nationName(me.id)} mentioned you in chat: “${nm.x.slice(0, 90)}”`); } } }
        }
        setDoc(col, id, d); return send(res, 200, { ok: true });
      }
    }
    return send(res, 404, { error: 'Not found.' });
  } catch (e) {
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Server error.' });
    if (!e.status) logErr(e.stack || e);
  }
}

// last line of defence: whatever goes wrong, the request still gets an answer instead of hanging
http.createServer((req, res) => handle(req, res).catch(e => { try { if (!res.headersSent) send(res, e && e.status || 500, { error: e && e.status ? e.message : 'Server error.' }); else res.end(); } catch (_) {} if (!(e && e.status)) logErr('Request error: ' + (e && e.stack || e)); })).listen(PORT, () => {
  console.log(`World Powers is running on http://localhost:${PORT}`);
  console.log(`Saving the world to ${FILE}`);
  console.log(`Admin page (only works for admin accounts): ${S.adminPath}`);
  if (!Object.keys(S.users).length) console.log('The first account to sign up becomes the admin' + (ADMIN_EMAIL ? ` (and so will ${ADMIN_EMAIL})` : '') + '.');
});
