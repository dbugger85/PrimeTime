// Alpine skiing, cross-country skiing and ski jumping from the fis-ski.com results pages. FIS has
// no public API, so this reads the web pages; if FIS redesigns its site, the
// parsing here is what needs fixing (the tests use saved pages).
//   calendar-results.html?sectorcode=AL&seasoncode=2026&categorycode=WC -> events of a season
//   event-details.html?sectorcode=AL&eventid=…                           -> the races of an event
//   results.html?sectorcode=AL&raceid=…                                  -> one race's result

import { getText, getBytes } from '../http.mjs';
import { pdfRows } from '../pdf.mjs';
import { kindOf, downloads } from './fis-sheets.mjs';

const BASE = 'https://www.fis-ski.com/DB/general';
const get = (path) => getText(`${BASE}/${path}`, { gapMs: 1000 }); // one page a second: it's a website, not an API

// World Cup, World Championships and Olympics. Tour de Ski stages are "SWC"
// (stage World Cup) races inside World Cup events.
export const CATEGORIES = { WC: 'World Cup', WSC: 'World Championships', OWG: 'Olympics' };
export const categoriesOf = (sector) => [...Object.keys(CATEGORIES), ...(sector === 'JP' ? ['SFWC'] : [])]; // ski jumping: also the Ski Flying World Championships
const RACE_CATEGORIES = ['WC', 'SWC', 'WSC', 'OWG', 'SFWC'];

// The FIS season code is the year it ends in: 2026 is 2025/26. From July, the coming season is current.
export function seasonCodes(now = new Date()) {
  const cur = now.getUTCFullYear() + (now.getUTCMonth() >= 6 ? 1 : 0);
  return [cur - 1, cur];
}

// The page's text pieces in order, without tags: "<div>1</div><div>8</div>" -> ['1', '8'].
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&apos;/g, "'").replace(/&quot;/g, '"');
export const texts = (html) => html.replace(/<!--[\s\S]*?-->/g, '').split(/<[^>]+>/).map((s) => decode(s).replace(/\s+/g, ' ').trim()).filter(Boolean);

// FIS's small "live" / "review" badge (since 2026/27) isn't a column. It sits by the
// codex on event pages and, while an event is on, by its dates in the calendar,
// where it once took the place of the venue ("live" instead of "Levi", 2026-11-14).
const noBadge = (html) => html.replace(/<div class="live\b[^"]*"[^>]*>[\s\S]*?<\/div>\s*<\/div>/g, '');

// Events of a season: [{ eventId, dates ("25-26 Oct 2025"), place, country }].
export function eventsFromCalendar(html) {
  const out = [];
  for (const row of html.split(/<div class="table-row reset-padding/).slice(1)) {
    const eventId = row.match(/eventid=(\d+)/)?.[1];
    if (!eventId || out.some((e) => e.eventId === eventId)) continue;
    const t = texts(noBadge(row));
    const dateAt = t.findIndex((x) => /\b\d{4}$/.test(x));
    // An event across two months has its dates in two pieces, "31 Dec-" and "01 Jan 2027", and both come twice.
    const half = /^\d{1,2} [A-Z][a-z]{2}( \d{4})?\s*-$/;
    const dates = half.test(t[dateAt - 1] ?? '') ? `${t[dateAt - 1]}${t[dateAt]}` : t[dateAt] ?? '';
    out.push({ eventId, dates, place: t.find((x, i) => i > dateAt && !/\b\d{4}$/.test(x) && !half.test(x)) ?? '', country: row.match(/country__name-short">\s*([A-Z]{3})/)?.[1] ?? null });
  }
  return out;
}

export async function fetchEvents(sector, season, category) {
  return eventsFromCalendar(await get(`calendar-results.html?sectorcode=${sector}&seasoncode=${season}&categorycode=${category}`));
}

// Races of an event: [{ raceId, start, discipline, gender, category, official }].
export function racesFromEvent(html) {
  const body = html.slice(html.indexOf('eventdetailscontent'));
  const out = [];
  for (const row of body.split(/<div class="table-row reset-padding/).slice(1)) {
    const raceId = row.match(/raceid=(\d+)/)?.[1];
    if (!raceId) continue;
    const t = texts(noBadge(row)).filter((x) => !/^[DPC]$/.test(x) && x !== '">');
    // [date, time, codex, discipline, (venue, for events at several venues), discipline, category, gender, …]
    const codexAt = t.findIndex((x) => /^\d{4}$/.test(x));
    const genderAt = t.findIndex((x, i) => i > codexAt + 2 && /^[WMXA]$/.test(x)); // A: mixed teams
    const venue = t[codexAt + 2] !== t[codexAt + 1] ? t[codexAt + 2] : null;
    out.push({
      raceId,
      start: row.match(/data-iso-date="([^"]+)"/)?.[1] ?? null,
      day: row.match(/data-date="(\d{4}-\d{2}-\d{2})"/)?.[1] ?? null, // known before the time is
      discipline: t[codexAt + 1] ?? '',
      venue: venue?.replace(/\s*\([A-Z]{3}\)$/, '') ?? null,
      category: t[genderAt - 1] ?? '',
      gender: { W: 'women', M: 'men', X: 'mixed' }[t[genderAt]] ?? 'mixed',
      official: /Official results/i.test(row),
      // Cancelled: "status__item_selected" until 2026, "status__item_cancelled" since (St. Moritz, 2026-12-19)
      cancelled: /status__item_(?:selected|cancelled)"[^>]*title="Cancelled"/i.test(row),
    });
  }
  return out;
}

export async function fetchRaces(sector, eventId) {
  return racesFromEvent(await get(`event-details.html?sectorcode=${sector}&eventid=${eventId}`));
}

export const fetchResultPage = (sector, raceId) => get(`results.html?sectorcode=${sector}&raceid=${raceId}`);

// A PDF from a race page's Downloads, as rows of text cells; null if it isn't there (yet).
export async function fetchSheet(html, name) {
  const doc = downloads(html).find((d) => name.test(d.name));
  const bytes = doc && await getBytes(doc.url, { gapMs: 1000, missingOk: true });
  return bytes ? pdfRows(bytes) : null;
}

const TIME = /^(\d+:){0,2}\d{1,2}\.\d{1,2}$/; // 59.87, 1:07.80, 2:05:32.1
export const secondsOf = (s) => (s ? s.replace('+', '').split(':').map(Number).reduce((a, p) => a * 60 + p, 0) : null);

// One race's result: { name, rows: [{ rank, bib, name, nation, times: [...] }], unranked, out }.
// Alpine two-run rows have times [run1, run2, total]; one-run and cross-country rows [total].
// `out` lists unranked skiers who have a run-1 time (they went out or were disqualified in
// run 2): they still count for the order after run 1.
export function resultFromPage(html) {
  const head = texts(html.slice(html.indexOf('event-header__inner'), html.indexOf('event-header__inner') + 3000));
  const rows = [];
  let unranked = 0;
  const out = [];
  for (const chunk of html.split(/<a class="table-row"/).slice(1)) {
    if (!/athlete-biography/.test(chunk.slice(0, 300))) continue;
    const t = texts(chunk.slice(0, chunk.indexOf('</a>'))).slice(1); // the first piece is the link's attributes
    // Ranked rows: rank, bib, FIS code, name, (ski brand, since 2026/27), year, nation, times…
    // Unranked (DNF, DSQ): bib, code, name, (brand), year, nation, …
    const ranked = /^\d{5,}$/.test(t[2] ?? '') && /^\d+$/.test(t[0]);
    const nameAt = ranked ? 3 : 2;
    const nationAt = t.findIndex((x, i) => i > nameAt + 1 && /^[A-Z]{3}$/.test(x) && /^\d{4}$/.test(t[i - 1]));
    if (nationAt < 0) continue;
    if (!ranked) {
      unranked++;
      if (TIME.test(t[nationAt + 1] ?? '')) out.push({ bib: Number(t[0]), name: t[2], nation: t[nationAt], run1: secondsOf(t[nationAt + 1]) });
      continue;
    }
    // After the times comes the gap to the winner ("+0.58"; the winner's own row
    // repeats their time there), then FIS points. Keep only the times.
    const rest = t.slice(nationAt + 1);
    let gapAt = rest.findIndex((x) => x.startsWith('+'));
    if (gapAt < 0) gapAt = rest.findIndex((x, i) => i > 0 && x === rest[i - 1]);
    const timesList = (gapAt < 0 ? rest : rest.slice(0, gapAt)).filter((x) => TIME.test(x));
    rows.push({ rank: Number(t[0]), bib: Number(t[1]), name: t[3], nation: t[nationAt], times: timesList.map(secondsOf) });
  }
  return { place: head[1] ?? '', series: head[2] ?? '', name: head[3] ?? '', rows, unranked, out };
}

const nameOf = (r) => `${r.name.split(' ').map((w) => (w === w.toUpperCase() && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w)).join(' ')} (${r.nation})`;
const podium = (rows, gap) => rows.slice(0, 3).map((r, i) => `${i + 1}. ${nameOf(r)}${i ? ` +${gap(r).toFixed(2).replace(/0$/, '')} s` : ''}`).join(', ');

// Alpine facts. Two-run races (slalom, giant slalom) also give the order after run 1.
export function alpineFacts(page) {
  const rows = page.rows.filter((r) => r.times.length);
  const runs = rows[0]?.times.length >= 3 ? 2 : 1;
  const total = (r) => r.times.at(-1);
  const gap = (r) => total(r) - total(rows[0]);
  const f = {
    runs,
    gapP2: rows[1] ? gap(rows[1]) : null,
    gapP5: rows[4] ? gap(rows[4]) : null,
    topBibs: rows.slice(0, 3).map((r) => r.bib), // for "Watch bibs 1–20"
    result: podium(rows, gap),
  };
  if (runs === 2) {
    // Run 1 order, among everyone with a run-1 time, including those who went out in run 2.
    const run1 = [
      ...rows.filter((r) => r.times.length >= 3).map((r) => ({ row: r, time: r.times[0], rank: r.rank })),
      ...(page.out ?? []).map((o) => ({ row: o, time: o.run1, rank: null })),
    ].sort((a, b) => a.time - b.time);
    const run1Rank = new Map(run1.map((x, i) => [x.row, i + 1]));
    f.winnerRun1 = run1Rank.get(rows[0]);
    f.run1LeaderFinish = run1[0].rank; // null: the leader went out in run 2
    f.run1Spread = run1[4] ? run1[4].time - run1[0].time : null; // top 5 after run 1
    f.bigMover = rows.slice(0, 10).some((r) => run1Rank.get(r) - r.rank >= 10);
    f.run1TopBibs = run1.slice(0, 3).map((x) => x.row.bib); // run 1 goes in bib order
    f.run2Last = Math.max(...rows.slice(0, 3).map((r) => run1Rank.get(r))); // run 2 goes in reverse run-1 order
    f.result += ` (winner ${run1Rank.get(rows[0])}. after run 1)`;
  } else {
    f.lateBibPodium = rows.slice(0, 3).some((r) => r.bib >= 30);
  }
  return f;
}

// Cross-country facts from the web page: the finish only, for when the PDF sheet is missing
// (see fis-sheets.mjs). Sprints and team events have no usable times here: null.
export function crossCountryFacts(page, discipline) {
  const kind = kindOf(discipline);
  const rows = page.rows.filter((r) => r.times.length);
  if (['sprint', 'teamSprint', 'relay'].includes(kind) || rows.length < 2) return null;
  const gap = (r) => Math.round((r.times[0] - rows[0].times[0]) * 10) / 10;
  return {
    kind,
    h2h: kind === 'mass' || kind === 'pursuit',
    gapP2: rows[1] ? gap(rows[1]) : null,
    gapP3: rows[2] ? gap(rows[2]) : null,
    gapP4: rows[3] ? gap(rows[3]) : null,
    within5: rows.filter((r) => gap(r) <= 5).length,
    within15: rows.filter((r) => gap(r) <= 15).length,
    topBibs: rows.slice(0, 3).map((r) => r.bib), // interval starts go in bib order
    result: podium(rows, gap),
  };
}

// Ski jumping results: { name, entries: [{ rank, name, nation, total, rounds: [points | null, …] }] }, best first.
// An entry is a jumper, or a team with its jumpers' points added up per round.
export function jumpingFromPage(html) {
  const entries = [];
  const head = texts(html.slice(html.indexOf('event-header__inner'), html.indexOf('event-header__inner') + 3000));
  // "1 | 135.0 | 136.2 | 2": round, metres, points and (individual events) the rank in the round.
  const roundsOf = (t, ranked) => {
    const rounds = [];
    for (let i = 0; i + 2 < t.length; i++) {
      if (t[i] === String(rounds.length + 1) && /^\d+\.\d$/.test(t[i + 1]) && /^-?\d+\.\d$/.test(t[i + 2])) { rounds.push(Number(t[i + 2])); i += ranked ? 3 : 2; }
    }
    return rounds;
  };
  for (const chunk of html.split(/<a class="table-row/).slice(1)) {
    if (!/athlete-biography/.test(chunk.slice(0, 300))) continue;
    const t = texts(chunk.slice(0, chunk.indexOf('</a>'))).slice(1); // the first piece is the link's attributes
    if (/^\d+-\d+$/.test(t[0] ?? '')) { // a team's jumper: "1-2"
      roundsOf(t.slice(1)).forEach((p, i) => { const team = entries.at(-1); if (team) team.rounds[i] = (team.rounds[i] ?? 0) + p; });
      continue;
    }
    if (!/^\d+$/.test(t[0] ?? '') || !/^\d+$/.test(t[1] ?? '') || !/^\d{3,}$/.test(t[2] ?? '')) continue; // did not start, disqualified
    const nationAt = t.findIndex((x, i) => i > 3 && /^[A-Z]{3}$/.test(x));
    if (nationAt < 0) continue;
    const rest = t.slice(nationAt + 1);
    const team = /table-row_theme_main/.test(chunk.slice(0, 60));
    const total = Number(team ? rest.at(-1) : rest.at(-2)); // jumpers: total, then the gap (the winner's own total again)
    if (Number.isFinite(total)) entries.push({ rank: Number(t[0]), code: t[2], name: t[3], nation: t[nationAt], total, rounds: team ? [] : roundsOf(rest.slice(0, -2), true), team });
  }
  return { name: head[3] ?? '', entries };
}

// Ski jumping facts, in points. "Before" is the order before the final round.
export function jumpingFacts(page) {
  const list = page.entries;
  const [first] = list;
  const held = first?.rounds.length ?? 0;
  const gap = (e) => Math.round((first.total - e.total) * 10) / 10;
  const label = (e) => (e.team ? e.name : nameOf(e));
  const f = {
    team: !!first?.team,
    rounds: held,
    gapP2: list[1] ? gap(list[1]) : null,
    gapP3: list[2] ? gap(list[2]) : null,
    result: list.slice(0, 3).map((e, i) => `${i + 1}. ${label(e)}${i ? ` −${gap(e).toFixed(1)} points` : ''}`).join(', '),
  };
  if (held >= 2) {
    const before = list.filter((e) => e.rounds.length >= held - 1)
      .map((e) => ({ e, points: e.rounds.slice(0, held - 1).reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.points - a.points);
    const rankOf = (e) => 1 + before.filter((x) => x.points > before.find((y) => y.e === e).points + 0.01).length;
    f.winnerBefore = rankOf(first);
    f.leaderFinish = before[0].e.rank;
    f.spreadBefore = before[4] ? before[0].points - before[4].points : null; // the top 5
    f.finalLast = Math.max(...list.slice(0, 3).filter((e) => e.rounds.length >= held - 1).map(rankOf)); // the final round goes in reverse order
  }
  return f;
}

// The overall of a tournament (the Four Hills) from its stops' result pages, oldest first:
// how close it was before the last stop and at the end. Only jumpers with points at every stop so far count.
export function overallFacts(pages) {
  const standing = (upTo) => {
    const sums = new Map();
    pages.slice(0, upTo).forEach((p, i) => { for (const e of p.entries) if ((sums.get(e.code)?.n ?? 0) === i) sums.set(e.code, { n: i + 1, points: (sums.get(e.code)?.points ?? 0) + e.total }); });
    return [...sums].filter(([, s]) => s.n === upTo).sort((a, b) => b[1].points - a[1].points);
  };
  const before = standing(pages.length - 1), after = standing(pages.length);
  if (before.length < 2 || after.length < 2) return null;
  return { before: before[0][1].points - before[1][1].points, final: after[0][1].points - after[1][1].points, changed: before[0][0] !== after[0][0] };
}

// Which races PrimeTime scores. Qualifying is left out, and so are alpine team events for now.
export function scoredRace(sector, race) {
  if (race.cancelled || !RACE_CATEGORIES.includes(race.category)) return false;
  if (sector === 'CC') return !/qualification|standings/i.test(race.discipline);
  if (sector === 'AL') return /slalom|giant|downhill|super/i.test(race.discipline) && !/team|parallel|combined/i.test(race.discipline);
  if (sector === 'JP') return /hill/i.test(race.discipline) && !/qualification|standings/i.test(race.discipline);
  return false;
}
