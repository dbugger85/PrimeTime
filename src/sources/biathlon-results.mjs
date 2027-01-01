// Biathlon results from German Wikipedia (CC BY-SA, open to bots that name themselves), since IBU
// closed its result sheets (403 since 2027-01-01). Each World Cup stop has its own page, and so do
// the World Championships:
//   "Biathlon-Weltcup in Hochfilzen 2026/27", "Biathlon-Weltcup auf der Pokljuka 2026/27"
//   "Biathlon-Weltmeisterschaften 2027"
// with a table per race: place, athlete, time or "+gap", misses per shooting ("0+1+0+0"); relays:
// place, nation, athletes, time, penalty loops + spare rounds per shooting. The top 10 is complete,
// then only some of the rest. Volunteers fill it in, usually the same evening, sometimes days later.
//
// What it lacks: bibs, and who led after each shooting. So these scores are `limited`: no lead
// changes, no "leader after the last shooting", no bib or skip tips. The card says so.

import { getJson } from '../http.mjs';

const API = 'https://de.wikipedia.org/w/api.php?format=json&formatversion=2&';
const H2H = { SP: false, IN: false, SI: false, PU: true, MS: true, RL: true, SR: true };
const ENOUGH = 6; // finishers a table must have before it's trusted

// Place names compared without accents, and "Oestersund" like "Östersund".
const plainName = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/([aou])e/g, '$1').replace(/[^a-z]/g, '');

// The page of a stage, out of all "Biathlon-Weltcup …" titles: same season, and the place's name in ours.
export function pageFor(titles, { season, code, place }) {
  if (code === 'CH__') return `Biathlon-Weltmeisterschaften 20${season.slice(2)}`;
  if (!code.startsWith('CP')) return null;
  const end = ` 20${season.slice(0, 2)}/${season.slice(2)}`;
  const ours = plainName(place);
  return titles.find((t) => {
    const at = /^Biathlon-Weltcup (?:in|auf der|am|auf dem) (.+)$/.exec(t.endsWith(end) ? t.slice(0, -end.length) : '')?.[1];
    return at && (ours.includes(plainName(at)) || plainName(at).includes(ours));
  }) ?? null;
}

const typeOf = (h) => (/single/i.test(h) ? 'SR' : /staffel/i.test(h) ? 'RL' : /verfolgung/i.test(h) ? 'PU' : /massenstart/i.test(h) ? 'MS'
  : /einzel/i.test(h) ? 'IN' : /sprint/i.test(h) ? 'SP' : null); // "Kurzeinzel" is IN too: see raceOf
const catOf = (h) => (/mixed/i.test(h) ? 'MX' : /frauen/i.test(h) ? 'SW' : /männer/i.test(h) ? 'SM' : null);

// "27:14,3 min", "1:07:01,4 h", "+1:02,6" -> seconds.
function seconds(cell) {
  const m = /((?:\d{1,2}:)*\d{1,2},\d)/.exec(cell);
  return m ? m[1].replace(',', '.').split(':').reduce((a, p) => a * 60 + Number(p), 0) : null;
}

// One race's table -> [{ rank, name, behind, misses }] in order. `misses`: per shooting, or penalty loops per leg.
function tableRows(table, relay) {
  const rows = [];
  for (const raw of table.split(/\n\|-/).slice(1)) {
    const cells = raw.split('\n').slice(1).filter((l) => l.startsWith('|'))
      .map((l) => l.replace(/^\|\s*(?:[\w-]+\s*=\s*"[^"]*"\s*)*\|?\s*/, '').replace(/\{\{0\|[^}]*\}\}/g, '').replace(/<ref[\s\S]*?(?:\/>|<\/ref>)/g, '').trim());
    const rank = /^(\d{1,3})\.?$/.exec(cells[0] ?? '')?.[1];
    const at = cells.findIndex((c, i) => i > 1 && /^\+?\s*(?:\d{1,2}:)*\d{1,2},\d/.test(c));
    if (!rank || at < 0) continue;
    const shots = (cells[at + 1] ?? '').match(/\d+(?:\+\d+)+/g) ?? [];
    const misses = relay
      ? Array.from({ length: Math.floor(shots.length / 2) }, (_, leg) => Number(shots[2 * leg].split('+')[0]) + Number(shots[2 * leg + 1].split('+')[0]))
      : (shots[0] ?? '').split('+').filter(Boolean).map(Number);
    rows.push({ rank: Number(rank), name: cells[1], time: seconds(cells[at]), gap: cells[at].startsWith('+'), misses });
  }
  const first = rows[0];
  return rows.map((r, i) => ({ rank: r.rank, name: r.name, misses: r.misses, behind: !i ? 0 : Math.round((r.gap ? r.time : r.time - first.time) * 10) / 10 }));
}

// Could this be a finished, correctly filled-in result? Placings 1 to 6 or more in order, gaps that
// never shrink, and the misses of every one of them.
function trusted(rows) {
  if (rows.length < ENOUGH || rows[0].rank !== 1) return false;
  const top = rows.slice(0, 10);
  return top.every((r, i) => r.misses.length && r.misses.length === top[0].misses.length
    && (!i || (r.behind >= top[i - 1].behind && r.rank >= top[i - 1].rank)) && (i >= ENOUGH || r.rank <= i + 1));
}

// Every race on a page: [{ cat, disc, rows }]. The race type and the gender stand in the headings, in either
// order: "=== Sprint ===" / "==== Frauen ====" (World Cup) or "=== Frauen ===" / "==== Sprint 7,5 km ====".
export function racesFromPage(wikitext) {
  const out = [];
  const path = [];
  for (const part of wikitext.split(/\n(?===)/)) {
    const h = /^(=+)\s*(.*?)\s*=+/.exec(part);
    if (!h) continue;
    path.length = h[1].length;
    path[h[1].length - 1] = h[2];
    const nearest = (f) => path.slice().reverse().map((x) => x && f(x)).find(Boolean) ?? null;
    const disc = nearest(typeOf);
    const cat = disc === 'SR' ? 'MX' : nearest(catOf);
    const at = part.indexOf('{|');
    if (!disc || !cat || at < 0) continue;
    const rows = tableRows(part.slice(at).split(/\n\|\}/)[0], disc === 'RL' || disc === 'SR');
    if (trusted(rows)) out.push({ cat, disc, rows });
  }
  return out;
}

// The facts for scoreBiathlon(), or null while the race isn't on the page.
export function factsFromPage(races, { cat, discipline }) {
  const race = races.find((r) => r.cat === cat && r.disc === (discipline === 'SI' ? 'IN' : discipline));
  if (!race) return null;
  const { rows } = race;
  const relay = discipline === 'RL' || discipline === 'SR';
  const top = rows.filter((r, i) => r.rank <= 10 && i < 10);
  const counted = relay ? top.slice(0, 5) : top; // as with IBU's sheets
  // Where the pursuit's winner started: the place in the sprint.
  const sprint = discipline === 'PU' ? races.find((r) => r.cat === cat && r.disc === 'SP') : null;
  return {
    format: discipline,
    h2h: H2H[discipline],
    relay,
    limited: true,
    gapP2: top[1].behind,
    gapP3: top[2].behind,
    gapP4: top[3].behind,
    within10: top.filter((r) => r.behind <= 10).length,
    within30: top.filter((r) => r.behind <= 30).length,
    missesByStage: top[0].misses.map((_, i) => counted.reduce((a, r) => a + (r.misses[i] ?? 0), 0)),
    leaders: [],
    leadChanges: 0,
    lastShootingLeaderWon: null, // unknown
    winnerStart: sprint?.rows.find((r) => r.name === top[0].name)?.rank ?? null,
    winnerWorst: 1,
    result: top.slice(0, 3).map((r, i) => `${i + 1}. ${nameOf(r.name)}${i ? ` +${r.behind.toFixed(1)} s` : ''}${relay ? '' : ` (${r.misses.join('+')})`}`).join(', '),
  };
}

// "{{NOR|Ziel=Maren Kirkeeide}}" -> "Maren Kirkeeide (NOR)"; "{{FRA}}" -> "France"; "[[A B|B]]" -> "B".
const NATIONS = { DEU: 'Germany', CHE: 'Switzerland', CZE: 'Czechia', USA: 'USA' };
const english = new Intl.DisplayNames(['en'], { type: 'region' });
const ALPHA2 = { NOR: 'NO', FRA: 'FR', SWE: 'SE', ITA: 'IT', AUT: 'AT', FIN: 'FI', POL: 'PL', UKR: 'UA', SVN: 'SI', EST: 'EE', CAN: 'CA', BEL: 'BE', SVK: 'SK', LTU: 'LT', LVA: 'LV', BGR: 'BG', ROU: 'RO', JPN: 'JP', KOR: 'KR', CHN: 'CN', KAZ: 'KZ', HRV: 'HR', GBR: 'GB', MDA: 'MD', GRL: 'GL' };
const IOC = { DEU: 'GER', CHE: 'SUI', SVN: 'SLO', BGR: 'BUL', LVA: 'LAT', HRV: 'CRO' };
function nameOf(cell) {
  const person = /\{\{([A-Z]{3})\|[^}]*?Ziel=([^}|]+)/.exec(cell);
  if (person) return `${person[2].replace(/\s*\([^)]*\)/, '').trim()} (${IOC[person[1]] ?? person[1]})`;
  const nation = /\{\{([A-Z]{3})\b/.exec(cell)?.[1];
  if (nation) return NATIONS[nation] ?? (ALPHA2[nation] ? english.of(ALPHA2[nation]) : nation);
  return cell.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\{\{[^}]*\}\}|<[^>]*>/g, '').trim();
}

// The races on a stage's page; each page is read once a run.
let titles = null;
const pages = new Map();
export async function fetchFacts(ref, get = getJson) {
  titles ??= (await get(`${API}action=query&list=allpages&aplimit=500&apprefix=${encodeURIComponent('Biathlon-Weltcup ')}`, { gapMs: 1000 })).query.allpages.map((p) => p.title);
  const title = pageFor(titles, ref);
  if (!title) return null;
  if (!pages.has(title)) {
    const res = await get(`${API}action=parse&prop=wikitext&redirects=1&page=${encodeURIComponent(title)}`, { gapMs: 1000 });
    if (!res.parse && res.error?.code !== 'missingtitle') throw new Error(`German Wikipedia: no page "${title}" (${res.error?.code ?? 'unknown answer'})`);
    pages.set(title, res.parse ? racesFromPage(res.parse.wikitext) : []);
  }
  return factsFromPage(pages.get(title), ref);
}
