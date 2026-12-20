// Alpine and cross-country skiing from the fis-ski.com results pages. FIS has
// no public API, so this reads the web pages; if FIS redesigns its site, the
// parsing here is what needs fixing (the tests use saved pages).
//   calendar-results.html?sectorcode=AL&seasoncode=2026&categorycode=WC -> events of a season
//   event-details.html?sectorcode=AL&eventid=…                           -> the races of an event
//   results.html?sectorcode=AL&raceid=…                                  -> one race's result

import { getText } from '../http.mjs';

const BASE = 'https://www.fis-ski.com/DB/general';
const get = (path) => getText(`${BASE}/${path}`, { gapMs: 1000 }); // one page a second: it's a website, not an API

// World Cup, World Championships and Olympics. Tour de Ski stages are "SWC"
// (stage World Cup) races inside World Cup events.
export const CATEGORIES = { WC: 'World Cup', WSC: 'World Championships', OWG: 'Olympics' };
const RACE_CATEGORIES = ['WC', 'SWC', 'WSC', 'OWG'];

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
    out.push({ eventId, dates: t[dateAt] ?? '', place: t.find((x, i) => i > dateAt && !/\b\d{4}$/.test(x)) ?? '', country: row.match(/country__name-short">\s*([A-Z]{3})/)?.[1] ?? null });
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
    const genderAt = t.findIndex((x, i) => i > codexAt + 2 && /^[WMX]$/.test(x));
    const venue = t[codexAt + 2] !== t[codexAt + 1] ? t[codexAt + 2] : null;
    out.push({
      raceId,
      start: row.match(/data-iso-date="([^"]+)"/)?.[1] ?? null,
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

// Cross-country facts. Mass starts, pursuits and skiathlons finish head to head.
export function crossCountryFacts(page, discipline) {
  const rows = page.rows.filter((r) => r.times.length);
  const gap = (r) => r.times[0] - rows[0].times[0];
  return {
    massStart: /mass start|pursuit|skiathlon|handicap/i.test(discipline),
    sprint: false,
    gapP2: rows[1] ? gap(rows[1]) : null,
    gapP3: rows[2] ? gap(rows[2]) : null,
    within5: rows.filter((r) => gap(r) <= 5).length,
    topBibs: rows.slice(0, 3).map((r) => r.bib), // interval starts go in bib order
    result: podium(rows, gap),
  };
}

// Which races PrimeTime scores. Cross-country sprints and heat mass starts
// have no usable times in the results (only the order), and team events are
// left out for now.
export function scoredRace(sector, race) {
  if (race.cancelled || !RACE_CATEGORIES.includes(race.category)) return false;
  if (sector === 'CC') return !/sprint|relay|team|heat|standings/i.test(race.discipline);
  if (sector === 'AL') return /slalom|giant|downhill|super/i.test(race.discipline) && !/team|parallel|combined/i.test(race.discipline);
  return false;
}
