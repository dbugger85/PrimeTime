// The four winter sports behind one interface, so the build and the live check
// can treat them alike:
//   listRaces(now, state)  -> { races, failed }: every World Cup / World Championship /
//                             Olympic race of this season and the last, as plain race
//                             objects, and the sports whose source failed (one broken
//                             source mustn't stop the others)
//   scoreRace(race)        -> the score, or null until the result is out
//   noResult(race, state, now) -> what to do with a race that should be over but has no result:
//                             'live' (keep it in "Coming up"), 'waiting' (hidden) or 'gone' (given up on)
//
// Biathlon: the race list from Wikipedia (biathlon-calendar.mjs), the results from
// biathlon.com.ua (biathlon-ua.mjs), else German Wikipedia (biathlon-results.mjs), else a news
// article on biathlon.com.ua (biathlon-news.mjs, the quick score). IBU's own
// result sheets have been closed since 2027-01-01.

import { raceIdOf } from './ibu.mjs';
import * as biathlonUa from './biathlon-ua.mjs';
import * as biathlonNews from './biathlon-news.mjs';
import * as biathlonWiki from './biathlon-results.mjs';
import * as calendar from './biathlon-calendar.mjs';
import * as fis from './fis.mjs';
import { sheetFacts, tour as tourStandings, tourFacts } from './fis-sheets.mjs';
import { timesFor as tvkampenTimes } from './tvkampen.mjs';
import { scoreBiathlon, scoreAlpine, scoreCrossCountry, scoreJumping } from '../scoring/winter.mjs';

export const WINTER = {
  biathlon: { name: 'Biathlon', prefix: 'bt' },
  alpine: { name: 'Alpine', prefix: 'al', sector: 'AL' },
  'cross-country': { name: 'Cross-country', prefix: 'cc', sector: 'CC' },
  'ski-jumping': { name: 'Ski jumping', prefix: 'sj', sector: 'JP' },
};

const SERIES = { WC: 'World Cup', SWC: 'Tour de Ski', WSC: 'World Championships', OWG: 'Olympics', SFWC: 'Ski Flying World Championships' };
const genderWord = { women: "Women's", men: "Men's", mixed: 'Mixed' };
const tidy = (s) => s.replace(/(\d)\s*km/gi, '$1 km').replace(/\s+/g, ' ').trim();

// "Women's 7.5 km sprint", "Men's giant slalom", "Women's 20 km mass start free".
export function raceName(gender, discipline) {
  // "1.3km Sprint Final Classic" -> "sprint classic": the lap length says little, and qualifying isn't listed.
  const d = tidy(discipline).replace(/^(Women'?s?|Men'?s?)\s+/i, '').replace(/^[\d.]+ km (?=(Team )?Sprint)/i, '').replace(/ Final\b/i, '');
  const lower = d.replace(/\b(Sprint|Pursuit|Mass Start|Individual|Short Individual|Relay|Mixed Relay|Single Mixed Relay|Slalom|Giant Slalom|Downhill|Super G|Interval Start|Skiathlon|Classic|Free|Team|Heat)\b/g, (w) => w.toLowerCase())
    .replace(/super g/g, 'super-G');
  return /^(mixed|single)/i.test(d) && gender === 'mixed' ? lower[0].toUpperCase() + lower.slice(1) : `${genderWord[gender]} ${lower}`;
}

// "Men's large hill", "Women's ski flying", "Mixed team normal hill", "Men's super team large hill".
export function jumpingName(gender, discipline) {
  const d = discipline.toLowerCase().replace(/^individual /, '').replace('flying hill', 'ski flying');
  return `${genderWord[gender]} ${d}`;
}

// The Four Hills Tournament: FIS lists its stops as ordinary World Cup events.
const FOUR_HILLS = ['Oberstdorf', 'Garmisch-Partenkirchen', 'Innsbruck', 'Bischofshofen'];
export const isFourHills = (place, day) => FOUR_HILLS.includes(place) && /-(12-(2[6-9]|3\d)|01-0[1-8])/.test(day ?? '');

// Parses FIS calendar dates like "25-26 Oct 2025", "29 Nov-01 Dec 2025" or "07 Feb 2027" -> [first, last] day.
export function calendarDays(text) {
  const m = text.match(/(\d{1,2})(?:\s+([A-Za-z]{3}))?(?:\s+(\d{4}))?\s*-\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/);
  if (m) {
    const end = new Date(`${m[4]} ${m[5]} ${m[6]} UTC`);
    const start = new Date(`${m[1]} ${m[2] ?? m[5]} ${m[3] ?? m[6]} UTC`);
    if (start > end) start.setUTCFullYear(start.getUTCFullYear() - 1);
    return [start, end];
  }
  const one = text.match(/(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/);
  return one ? [new Date(`${one[0]} UTC`), new Date(`${one[0]} UTC`)] : [null, null];
}

// state.winterEventsDone: FIS events whose races are all finished and scored,
// so their pages aren't fetched again every run.
export async function listRaces(now, state, { aheadDays = 14, keepDays = 400, onError = () => {} } = {}) {
  const races = [];
  const failed = new Set();

  try {
    for (const r of await calendar.listBiathlon(now, state, { aheadDays, keepDays, raceIdOf, broadcastTimes: tvkampenTimes })) {
      races.push({
        id: `bt-${r.raceId}`, comp: 'biathlon', name: r.name, place: r.place, country: r.country,
        series: r.series, gender: r.gender, start: r.start, finished: r.finished, live: r.live, ref: r,
        ...(r.timeTbc ? { timeTbc: true, until: r.until } : {}), // day not known yet (see biathlon-calendar.mjs)
      });
    }
  } catch (err) {
    failed.add('biathlon');
    onError('biathlon', err);
  }

  state.winterEventsDone ??= [];
  const done = new Set(state.winterEventsDone);
  for (const [comp, { sector }] of Object.entries(WINTER).filter(([, w]) => w.sector)) {
    try {
      for (const season of fis.seasonCodes(now)) {
        for (const category of fis.categoriesOf(sector)) {
          for (const ev of await fis.fetchEvents(sector, season, category)) {
            if (done.has(`${sector}${ev.eventId}`)) continue;
            const [first, last] = calendarDays(ev.dates ?? '');
            if (first && first - now > aheadDays * 864e5) continue; // too far ahead to list yet
            if (last && now - last > keepDays * 864e5) continue; // too old to keep
            const list = (await fis.fetchRaces(sector, ev.eventId)).filter((race) => fis.scoredRace(sector, race) && (race.start || race.day));
            for (const race of list) {
              const place = race.venue ?? ev.place;
              const info = {
                id: `${WINTER[comp].prefix}-${race.raceId}`, comp, place, country: ev.country,
                name: comp === 'ski-jumping' ? jumpingName(race.gender, race.discipline) : raceName(race.gender, race.discipline),
                series: comp === 'ski-jumping' && isFourHills(place, race.day) ? 'Four Hills Tournament' : SERIES[race.category] ?? 'World Cup',
                gender: race.gender, ref: { sector, raceId: race.raceId, discipline: race.discipline, season },
              };
              // FIS often sets the time only a few days ahead (ski jumping: the day before). Until then the day alone.
              if (!race.start && !race.official) {
                if (now - Date.parse(race.day) < 1.5 * 864e5) races.push({ ...info, start: `${race.day}T00:00:00.000Z`, finished: false, live: false, timeTbc: true, until: race.day });
                continue;
              }
              race.start ??= `${race.day}T12:00:00Z`;
              const start = new Date(race.start).toISOString();
              // No official result 8 hours after the start: cancelled (weather, usually) without our seeing it.
              // FIS makes results official within an hour or two of the finish. This was two days until
              // 2026-12-20, when cancelled races sat on LIVE ("32 h 29") after FIS changed its cancelled mark.
              if (!race.official && now - Date.parse(start) > 8 * 3600e3) continue;
              races.push({ ...info, start, finished: race.official, live: !race.official && Date.parse(start) <= now.getTime() });
            }
            // An event that ended over two days ago with official results for every race (or over a week ago) won't change.
            // An empty list isn't "all official": it can mean the page wasn't understood.
            if (last && ((now - last > 2 * 864e5 && list.length && list.every((r) => r.official)) || now - last > 7 * 864e5)) done.add(`${sector}${ev.eventId}`);
          }
        }
      }
    } catch (err) {
      failed.add(comp);
      onError(comp, err);
    }
  }
  state.winterEventsDone = [...done];
  return { races, failed };
}

export async function scoreRace(race) {
  if (race.comp === 'biathlon') {
    for (const source of [biathlonUa, biathlonWiki, biathlonNews]) {
      const facts = await source.fetchFacts(race.ref).catch((err) => { console.log(`${race.id}: ${err.message}`); return null; });
      if (facts) return scoreBiathlon(facts);
    }
    return null;
  }
  const html = await fis.fetchResultPage(race.ref.sector, race.ref.raceId);
  if (race.comp === 'ski-jumping') {
    const jumps = fis.jumpingFromPage(html);
    if (!jumps.entries.length || !jumps.entries[0].rounds.length) return null;
    return scoreJumping({ ...fis.jumpingFacts(jumps), overall: await fourHillsOverall(race, jumps).catch(() => null) });
  }
  const page = fis.resultFromPage(html);
  if (race.comp === 'alpine') return page.rows.length ? scoreAlpine(fis.alpineFacts(page)) : null;
  // Cross-country: the PDF sheet, or only the finish from the page if it's missing or unreadable.
  const { discipline } = race.ref;
  const rows = await fis.fetchSheet(html, /^(official )?results/i).catch((err) => { console.log(`${race.id}: no result sheet (${err.message})`); return null; });
  const facts = (rows && sheetFacts(rows, discipline)) ?? fis.crossCountryFacts(page, discipline);
  return facts && scoreCrossCountry(facts, await tourOverall(race, html).catch(() => null));
}

// The Tour de Ski's overall fight: the standings after this stage and the one before. FIS lists each
// stop as its own event, so the stages are this season's Tour races for the same gender, in order.
const tourStages = new Map(); // season -> its stages, read once per run
async function tourOverall(race, html) {
  if (race.series !== 'Tour de Ski') return null;
  const { season } = race.ref;
  if (!tourStages.has(season)) {
    const list = [];
    for (const ev of await fis.fetchEvents('CC', season, 'WC')) {
      const [first] = calendarDays(ev.dates);
      if (first && Math.abs(Date.parse(race.start) - first) < 14 * 864e5) list.push(...(await fis.fetchRaces('CC', ev.eventId)).filter((r) => r.category === 'SWC' && fis.scoredRace('CC', r)));
    }
    tourStages.set(season, list.sort((a, b) => (a.start ?? a.day).localeCompare(b.start ?? b.day)));
  }
  const stages = tourStages.get(season).filter((r) => r.gender === race.gender);
  const at = stages.findIndex((r) => r.raceId === race.ref.raceId);
  if (at < 2) return null; // the overall counts from stage 3
  const name = /tour de ski\W*standings/i;
  const now = await fis.fetchSheet(html, name);
  const before = now && await fis.fetchSheet(await fis.fetchResultPage('CC', stages[at - 1].raceId), name);
  return before ? tourFacts(tourStandings(now), tourStandings(before), { stage: at + 1, lastStage: at === stages.length - 1 }) : null;
}

// The last stop of the Four Hills also decides the tournament, so its three other stops are read
// again (about seven pages, twice a year). Null for other events, or if a stop is missing or was cancelled.
async function fourHillsOverall(race, lastPage) {
  if (race.series !== 'Four Hills Tournament' || race.place !== 'Bischofshofen') return null;
  const end = Date.parse(race.start);
  const events = await fis.fetchEvents('JP', race.ref.season, 'WC');
  const pages = [];
  for (const place of FOUR_HILLS.slice(0, 3)) {
    const ev = events.find((e) => e.place === place && Math.abs(end - (calendarDays(e.dates)[1] ?? 0)) < 12 * 864e5);
    const stop = ev && (await fis.fetchRaces('JP', ev.eventId)).find((r) => r.gender === race.gender && r.official && fis.scoredRace('JP', r) && isFourHills(place, r.day));
    if (!stop) return null;
    pages.push(fis.jumpingFromPage(await fis.fetchResultPage('JP', stop.raceId)));
  }
  return fis.overallFacts([...pages, lastPage]);
}

// A biathlon race that should be over but has no result yet: LIVE for a few hours, then not shown but
// still looked for every build (Wikipedia can take days), and after a week given up on (cancelled or
// moved). FIS races have their "official" mark instead.
export function noResult(race, state, now) {
  if (race.comp !== 'biathlon') return null;
  const age = now - Date.parse(race.start);
  if (age < calendar.LIVE_HOURS * 3600e3) return 'live';
  if (age < calendar.GIVE_UP_DAYS * 864e5) return 'waiting';
  state.biathlonGone ??= {};
  state.biathlonGone[race.ref.raceId] = race.start;
  return 'gone';
}
