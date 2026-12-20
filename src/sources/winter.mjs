// The three winter sports behind one interface, so the build and the live check
// can treat them alike:
//   listRaces(now, state)  -> { races, failed }: every World Cup / World Championship /
//                             Olympic race of this season and the last, as plain race
//                             objects, and the sports whose source failed (one broken
//                             source mustn't stop the others)
//   scoreRace(race)        -> the score, or null until the result is out
//   noResult(race, state, now) -> what to do with a race that should be over but has no result:
//                             'live' (keep it in "Coming up") or 'gone' (given up on)
//
// Biathlon: the race list from Wikipedia (biathlon-calendar.mjs), the results from
// IBU's PDF result sheets (ibu.mjs). IBU's JSON API has answered 401 since 2026-11-09.

import * as ibu from './ibu.mjs';
import * as calendar from './biathlon-calendar.mjs';
import * as fis from './fis.mjs';
import { timesFor as tvkampenTimes } from './tvkampen.mjs';
import { scoreBiathlon, scoreAlpine, scoreCrossCountry } from '../scoring/winter.mjs';

export const WINTER = {
  biathlon: { name: 'Biathlon', prefix: 'bt' },
  alpine: { name: 'Alpine', prefix: 'al', sector: 'AL' },
  'cross-country': { name: 'Cross-country', prefix: 'cc', sector: 'CC' },
};

const SERIES = { WC: 'World Cup', SWC: 'Tour de Ski', WSC: 'World Championships', OWG: 'Olympics' };
const genderWord = { women: "Women's", men: "Men's", mixed: 'Mixed' };
const tidy = (s) => s.replace(/(\d)\s*km/gi, '$1 km').replace(/\s+/g, ' ').trim();

// "Women's 7.5 km sprint", "Men's giant slalom", "Women's 20 km mass start free".
function raceName(gender, discipline) {
  const d = tidy(discipline).replace(/^(Women'?s?|Men'?s?)\s+/i, '');
  const lower = d.replace(/\b(Sprint|Pursuit|Mass Start|Individual|Short Individual|Relay|Mixed Relay|Single Mixed Relay|Slalom|Giant Slalom|Downhill|Super G|Interval Start|Skiathlon|Classic|Free)\b/g, (w) => w.toLowerCase())
    .replace(/super g/g, 'super-G');
  return /^mixed|relay/i.test(d) && gender === 'mixed' ? lower[0].toUpperCase() + lower.slice(1) : `${genderWord[gender]} ${lower}`;
}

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
    for (const r of await calendar.listBiathlon(now, state, { aheadDays, keepDays, raceIdOf: ibu.raceIdOf, findRace: ibu.findRace, findStart: ibu.findStart, broadcastTimes: tvkampenTimes })) {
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
        for (const category of Object.keys(fis.CATEGORIES)) {
          for (const ev of await fis.fetchEvents(sector, season, category)) {
            if (done.has(`${sector}${ev.eventId}`)) continue;
            const [first, last] = calendarDays(ev.dates ?? '');
            if (first && first - now > aheadDays * 864e5) continue; // too far ahead to list yet
            if (last && now - last > keepDays * 864e5) continue; // too old to keep
            const list = (await fis.fetchRaces(sector, ev.eventId)).filter((race) => fis.scoredRace(sector, race) && race.start);
            for (const race of list) {
              const start = new Date(race.start).toISOString();
              // No official result 8 hours after the start: cancelled (weather, usually) without our seeing it.
              // FIS makes results official within an hour or two of the finish. This was two days until
              // 2026-12-20, when cancelled races sat on LIVE ("32 h 29") after FIS changed its cancelled mark.
              if (!race.official && now - Date.parse(start) > 8 * 3600e3) continue;
              races.push({
                id: `${WINTER[comp].prefix}-${race.raceId}`, comp, name: raceName(race.gender, race.discipline),
                place: race.venue ?? ev.place, country: ev.country, series: SERIES[race.category] ?? 'World Cup',
                gender: race.gender, start, finished: race.official, live: !race.official && Date.parse(start) <= now.getTime(),
                ref: { sector, raceId: race.raceId, discipline: race.discipline },
              });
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
    const data = await ibu.fetchRaceData(race.ref);
    if (!data) return null;
    // Wikipedia's time can be off; the result sheet has the real start (local time).
    const local = ibu.sheetStart(data.result);
    if (local) race.start = calendar.utcFromLocal(local, race.country);
    return scoreBiathlon(ibu.factsFromRace(race.ref, data));
  }
  const html = await fis.fetchResultPage(race.ref.sector, race.ref.raceId);
  const page = fis.resultFromPage(html);
  if (!page.rows.length) return null;
  return race.comp === 'alpine' ? scoreAlpine(fis.alpineFacts(page)) : scoreCrossCountry(fis.crossCountryFacts(page, race.ref.discipline));
}

// A biathlon race that should be over but has no result sheet: still on (or the sheet is
// late) for up to two days, then given up on (cancelled or moved), so its sheet isn't
// looked for every build. FIS races have their "official" mark instead.
export function noResult(race, state, now) {
  if (race.comp !== 'biathlon') return null;
  if (now - Date.parse(race.start) < calendar.GIVE_UP_DAYS * 864e5) return 'live';
  state.biathlonGone ??= {};
  state.biathlonGone[race.ref.raceId] = race.start;
  return 'gone';
}
