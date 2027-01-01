// Biathlon results from biathlon.com.ua, the site of the Ukrainian news agency "Biathlon" (official
// partner of Ukraine's biathlon federation). Its terms, at the bottom of every page: "With the
// legitimate use of materials from this website, a hyperlink to biathlon.com.ua is required", so the
// app and HOW-IT-WORKS.md link to it: keep those links. robots.txt allows these pages.
//   /en/results/                      the season's races: date, "World Cup", "Men 12.5 km Pursuit", id
//   /en/results/id-5684               one result: place, athlete, bib, misses per shooting, time, gap
//   /en/ajax_ShowStatistics.php?…     the "Analysis" page's table: the order after a loop or a relay leg
// Used since 2027-01-01, when IBU closed its result sheets. Read at one page a second, only for
// finished races not yet scored: one page for a sprint, five small ones for the others.

import { createHash } from 'node:crypto';
import { getText } from '../http.mjs';
import { LIVE_HOURS } from './biathlon-calendar.mjs';

const SITE = 'https://www.biathlon.com.ua/en/';
const H2H = new Set(['PU', 'MS', 'RL', 'SR']);
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#0?39;|&rsquo;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const seconds = (s) => (/^\+?\d{1,2}(:\d{2}){0,2}\.\d$/.test(s ?? '') ? s.replace('+', '').split(':').reduce((a, p) => a * 60 + Number(p), 0) : null);

// "Men 12.5 km Pursuit" -> { cat: 'SM', disc: 'PU' }; null for junior, youth and "Mass Start 60" races.
export function codesOf(name) {
  if (/junior|youth|start 60|super/i.test(name)) return null;
  if (/single mixed/i.test(name)) return { cat: 'MX', disc: 'SR' };
  if (/mixed/i.test(name)) return { cat: 'MX', disc: 'RL' };
  const cat = /^women/i.test(name) ? 'SW' : /^men/i.test(name) ? 'SM' : null;
  const disc = /short individual/i.test(name) ? 'SI' : /individual/i.test(name) ? 'IN' : /sprint/i.test(name) ? 'SP'
    : /pursuit/i.test(name) ? 'PU' : /mass/i.test(name) ? 'MS' : /relay/i.test(name) ? 'RL' : null;
  return cat && disc ? { cat, disc } : null;
}

// The season's list -> [{ id, day, cat, disc }], only the World Cup, World Championships and Olympics.
export function racesFromList(html) {
  const out = [];
  let top = false;
  for (const row of html.split(/<TR\b/i)) {
    const event = /<TD>([^<]*)<\/TD>\s*<TD>([^<]*)<\/TD>[\s\S]*showResults/i.exec(row);
    if (event) { top = /^(World Cup|World Championships?|Olympic|Winter Olympic)/i.test(event[2].trim()) && !/summer|junior|youth/i.test(event[2]); continue; }
    const race = /(\d{4}-\d{2}-\d{2})<[\s\S]*?results\/id-(\d+)[^>]*>([^<]*)</.exec(row);
    const codes = race && top ? codesOf(race[3].trim()) : null;
    if (codes) out.push({ id: race[2], day: race[1], ...codes });
  }
  return out;
}

// A result page -> [{ rank, key, name, bib, misses, loops, behind }]. `key` is what the analysis calls them:
// the athlete's profile number, or the nation's number in a relay. `loops`: penalty loops per relay leg.
export function resultRows(html) {
  const out = [];
  for (const m of html.matchAll(/<TR id="(\d+)" class="td_top10w[^"]*">([\s\S]*?)<\/TR>/gi)) {
    const cells = [...m[2].matchAll(/<TD[^>]*>([\s\S]*?)<\/TD>/gi)].map((c) => c[1]);
    const t = cells.map(text); // rank, flag, name, bib, shooting, misses, time, gap
    if (!t[0]) { // a relay team's athlete: "0+1 2+3"
      const shots = t[4]?.match(/\d\+\d/g);
      if (shots && out.length) out.at(-1).loops.push(shots.reduce((a, s) => a + Number(s.split('+')[0]), 0));
      continue;
    }
    const behind = seconds(t[7]);
    if (!/^\d+$/.test(t[0]) || seconds(t[6]) == null || behind == null) continue;
    const profile = /profile\/(\d+)/.exec(cells[2])?.[1];
    out.push({ rank: Number(t[0]), key: profile ?? m[1], name: t[2], bib: Number(t[3]), misses: /^\d(\+\d)+$/.test(t[4]) ? t[4].split('+').map(Number) : [], loops: [], behind });
  }
  return out;
}

// The analysis table: tab-separated "1  36  0/41.gif  name  profile  …  time  gap" -> keys in order.
export const orderFrom = (table, relay) => table.split('\n').map((l) => l.split('\t')).filter((c) => /^\d+$/.test(c[0]) && /^\d+$/.test(c[4] ?? '')).map((c) => c[relay ? 1 : 4]);

const titleCase = (s) => s.split(' ').map((w) => (w.length > 1 && w === w.toUpperCase() && !/^USA$/.test(w) ? w.toLowerCase().replace(/(^|[-'])\p{L}/gu, (c) => c.toUpperCase()) : w)).join(' ');

// The facts for scoreBiathlon(). `orders`: the order after each shooting (pursuit, mass start) or relay leg.
// Without them a head-to-head race is `limited`: scored on the finish and the shooting.
export function factsFrom(discipline, rows, orders = []) {
  const relay = discipline === 'RL' || discipline === 'SR';
  const h2h = H2H.has(discipline);
  const winner = rows[0];
  const per = (r) => (relay ? r.loops : r.misses);
  const stages = per(winner).length;
  const counted = rows.slice(0, relay ? 5 : 10);
  const known = h2h && orders.length === (relay ? stages - 1 : stages) && orders.every((o) => o.length);
  const leaders = known ? [...orders.map((o) => o[0]), ...(relay ? [winner.key] : [])] : [];
  const route = known && !relay ? [...leaders, winner.key] : leaders;
  return {
    format: discipline, h2h, relay, stages,
    ...(h2h && !known ? { limited: true } : {}),
    gapP2: rows[1].behind, gapP3: rows[2]?.behind ?? null, gapP4: rows[3]?.behind ?? null,
    within10: rows.filter((r) => r.behind <= 10).length,
    within30: rows.filter((r) => r.behind <= 30).length,
    topBibs: rows.slice(0, 3).map((r) => r.bib).filter((b) => b > 0),
    missesByStage: Array.from({ length: stages }, (_, i) => counted.reduce((a, r) => a + (per(r)[i] ?? 0), 0)),
    leaders,
    leadChanges: route.filter((k, i) => i && k !== route[i - 1]).length,
    lastShootingLeaderWon: known ? orders.at(-1)[0] === winner.key : null,
    winnerStart: discipline === 'PU' ? winner.bib : null, // pursuit bibs are the start order
    winnerWorst: known && !relay ? Math.max(1, ...orders.map((o) => o.indexOf(winner.key) + 1)) : 1,
    result: rows.slice(0, 3).map((r, i) => `${i + 1}. ${titleCase(r.name)}${i ? ` +${r.behind.toFixed(1)} s` : ''}${relay ? '' : ` (${r.misses.join('+')})`}`).join(', '),
  };
}

// A complete, sensible result: every shooting (or relay leg) there, places in order, gaps that never shrink.
function complete(rows, discipline) {
  const relay = discipline === 'RL' || discipline === 'SR';
  const shots = (r) => (relay ? r.loops : r.misses).length;
  return rows.length >= 6 && rows[0].rank === 1 && rows[0].behind === 0
    && rows.slice(0, 10).every((r, i, a) => shots(r) === (discipline === 'SP' ? 2 : 4) && (!i || (r.rank >= a[i - 1].rank && r.behind >= a[i - 1].behind)));
}

const readList = async (get) => racesFromList(await get(`${SITE}results/`, { gapMs: 1000 }));
function findIn(races, ref) {
  const day = Date.parse(ref.start.slice(0, 10));
  return races.find((r) => r.cat === ref.cat && r.disc === ref.discipline && Math.abs(Date.parse(r.day) - day) <= 864e5) ?? null;
}
const readRows = async (race, get) => resultRows(await get(`${SITE}results/id-${race.id}`, { gapMs: 1000 }));

// The order after each shooting or leg, as far as the analysis is out.
async function readOrders(race, discipline, rows, get) {
  const orders = [];
  if (!H2H.has(discipline)) return orders;
  const relay = discipline === 'RL' || discipline === 'SR';
  for (let i = 1; i <= (relay ? rows[0].loops.length - 1 : rows[0].misses.length); i++) {
    const order = orderFrom(await get(`${SITE}ajax_ShowStatistics.php?race_id=${race.id}&colordiv=0&parm_id=1&loop=${relay ? 0 : i}&start=0&limit=60&stage=${relay ? i : 0}`, { gapMs: 1000 }).catch(() => ''), relay);
    if (!order.length) break;
    orders.push(order);
  }
  return orders;
}

// The facts for a race of listBiathlon(), or null while its result isn't there.
let list = null; // read once a run
export async function fetchFacts(ref, get = getText) {
  list ??= await readList(get);
  const race = findIn(list, ref);
  const rows = race ? await readRows(race, get) : [];
  if (!complete(rows, ref.discipline)) return null;
  return factsFrom(ref.discipline, rows, await readOrders(race, ref.discipline, rows, get));
}

// ---- The quick check, every 5 minutes (scripts/live.mjs) ---------------------------------------

// Looked for from this many minutes after the start (about when the last ones finish) until LIVE_HOURS after it.
const FROM_MINUTES = { MS: 30, PU: 30, SR: 35, RL: 65, SP: 75, SI: 80, IN: 95 };
export function inResultWindow(ref, now) {
  const age = (now - Date.parse(ref.start)) / 60e3;
  return age >= FROM_MINUTES[ref.discipline] && age <= LIVE_HOURS * 60;
}

// One look at a race: { facts, seen }. `seen` is what the looks before found: { start, listed, complete, mark }
// (when it was first on their list, when its result was first complete, and a fingerprint of it), kept in
// state.biathlonSeen, which also shows how fast the site is. The facts only come once two looks in a row
// found the same complete result, so standings posted during a race are never scored.
export async function look(ref, seen, now, get = getText) {
  const race = findIn(await readList(get), ref);
  if (!race) return { facts: null, seen };
  const at = now.toISOString();
  const next = { start: ref.start, listed: at, ...seen };
  const rows = await readRows(race, get);
  if (!complete(rows, ref.discipline)) return { facts: null, seen: next };
  const mark = createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 12);
  if (next.mark !== mark) return { facts: null, seen: { ...next, complete: next.complete ?? at, mark } };
  const facts = factsFrom(ref.discipline, rows, await readOrders(race, ref.discipline, rows, get));
  return { facts: facts.limited ? null : facts, seen: next }; // the analysis isn't out: next look, or the full build
}
