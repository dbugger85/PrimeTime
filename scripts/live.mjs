// The light, frequent check (every 5 minutes). It only looks at events that are
// live or about to start, according to the upcoming list the full build made:
//   - adds football line-ups once ESPN has them (about 75 minutes before kick-off),
//   - marks them LIVE when they start, with the football clock and "Excitement so far",
//   - scores them as soon as they have finished, and moves them to the replays.
// When nothing is on it makes no requests at all and changes nothing.
//   npm run live

import { FOOTBALL } from '../src/competitions.mjs';
import { scoreFootball } from '../src/scoring/football.mjs';
import { strengthOf } from '../src/sources/ratings.mjs';
import { scoreTennis } from '../src/scoring/tennis.mjs';
import { scoreF1, scoreQuali } from '../src/scoring/f1.mjs';
import * as football from '../src/sources/espn-football.mjs';
import * as tennis from '../src/sources/espn-tennis.mjs';
import * as f1 from '../src/sources/openf1.mjs';
import { xgFor } from '../src/sources/xg.mjs';
import * as golf from '../src/sources/espn-golf.mjs';
import * as biathlon from '../src/sources/biathlon-ua.mjs';
import * as biathlonNews from '../src/sources/biathlon-news.mjs';
import { scoreBiathlon } from '../src/scoring/winter.mjs';
import { chancesOf, publishFootball, publishTennis, publishF1, publishWinter, upcomingFootball, upcomingTennis, upcomingGolf, lineupFields, trimFacts } from '../src/publish.mjs';
import { loadData, saveData, warn, saver } from '../src/store.mjs';
import { noteFinished, refreshStandings } from '../src/standings.mjs';
import { fetchStandings } from '../src/sources/espn-standings.mjs';
import { FOOTBALL as FOOTBALL_W, FOOTBALL_LIVE } from '../src/scoring/weights.mjs';
import { liveFacts, scoreLivePace, liveWeightsFrom, bigMatchFactor, espnDays } from '../docs/live.js';

const now = process.env.NOW ? new Date(process.env.NOW) : new Date(); // NOW=... pretends it's another time (for testing)
const data = loadData();
const { events, reasons, results, facts, standings, golf: golfFile } = data;
let upcoming = data.upcoming;
const before = JSON.stringify([upcoming, [...events.keys()], [...golfFile]]);
const save = saver(data);

// "In play" window: from `minutesBefore` the start until `hours` after it.
const inWindow = (e, hours, minutesBefore = 10) => {
  const t = new Date(e.start).getTime();
  return t - minutesBefore * 60e3 <= now.getTime() && now.getTime() <= t + hours * 3600e3;
};
const ymd = (iso) => iso.slice(0, 10).replaceAll('-', '');

// Line-ups come out about 75 minutes before kick-off. From LINEUP_MINUTES before,
// ask for each match that doesn't have them yet: one request per match and run,
// and none once both teams are in.
const { LINEUP_MINUTES } = football;

async function lineupsFootball() {
  // Live matches are left to the live loop below, which fetches the summary anyway.
  for (const e of upcoming.filter((x) => x.sport === 'football' && x.status !== 'live' && !x.lineups && inWindow(x, 4, LINEUP_MINUTES))) {
    try {
      const lineups = football.lineupsFromSummary(await football.fetchSummary(e.comp, e.id.slice(3)));
      if (!lineups) continue; // not announced yet
      Object.assign(e, lineupFields(lineups));
      console.log(`line-ups for ${e.teams.join(' – ')}`);
    } catch (err) {
      warn(`line-ups ${e.comp} ${e.id}: ${err.message}`); // try again next time
    }
  }
}

async function liveFootball() {
  await lineupsFootball();
  const active = upcoming.filter((e) => e.sport === 'football' && inWindow(e, 4));
  // One scoreboard request per competition and day covers all its matches. ESPN's days are
  // US Eastern days, so a kick-off before 06:00 UTC is also looked for under the day before.
  const days = new Set(active.flatMap((e) => espnDays(e.start).map((d) => `${e.comp}|${d}`)));
  for (const key of days) {
    const [compKey, day] = key.split('|');
    const comp = FOOTBALL.find((c) => c.key === compKey);
    if (!comp) continue; // a competition that was removed from competitions.mjs
    for (const m of await football.fetchDay(compKey, day)) {
      const id = `fb-${m.espnId}`;
      const old = upcoming.find((e) => e.id === id);
      if (!old) continue;
      if (m.finished) {
        try {
          const summary = await football.fetchSummary(compKey, m.espnId);
          const fm = await xgFor(compKey, m, summary); // optional; the full build tries again later if xG is missing
          const matchFacts = { ...football.factsFromSummary(summary), stakes: old.stakes, xg: fm?.xg ?? null, stats: fm?.stats ?? null, xgSource: fm?.source ?? null,
            strength: strengthOf(data.state.ratings, compKey, m.home, m.away) }; // ratings from the last full build, no fetch
          const scored = scoreFootball(matchFacts);
          save(publishFootball(comp, m, scored, { lineups: football.lineupsFromSummary(summary) ?? old.lineups, stakes: old.stakes }), scored, trimFacts(matchFacts));
          upcoming = upcoming.filter((e) => e.id !== id);
          noteFinished(data.state, standings, { id, comp: compKey, teams: [m.home, m.away] }, now); // refreshed below
          console.log(`scored ${m.home} – ${m.away}`);
        } catch (err) {
          warn(`football ${compKey} ${m.espnId}: ${err.message}`); // try again next time
        }
      } else if (m.state === 'pre' || m.state === 'in') {
        // Live flag and new kick-off time; the pre-match hints stay as the full build froze them.
        // While it's on: the clock, and the "Excitement so far" number (the page works it out
        // itself from ESPN; this one is the fallback, so a failure here just keeps the old one).
        let live;
        if (m.state === 'in') {
          const factor = bigMatchFactor(strengthOf(data.state.ratings, compKey, m.home, m.away), FOOTBALL_W.bigMatch, FOOTBALL_W.smallMatch);
          let pace = old.pace != null ? { pace: old.pace, rough: old.rough } : null;
          try {
            const summary = await football.fetchSummary(compKey, m.espnId);
            pace = scoreLivePace(liveFacts(summary), { w: liveWeightsFrom(FOOTBALL_W, FOOTBALL_LIVE), factor, stakes: old.stakes, odds: chancesOf(old) }) ?? pace;
            old.lineups ??= football.lineupsFromSummary(summary) ?? undefined;
          } catch (err) {
            warn(`live football ${compKey} ${m.espnId}: ${err.message}`);
          }
          // During a break nothing moves: keep the old clock and its time, so half-time doesn't publish
          // (and deploy) a new file every run for nothing.
          const same = m.clock?.paused && old.clock?.paused && old.clock.period === m.clock.period && old.clock.min === m.clock.min;
          live = same ? { clock: old.clock, at: old.clock.at, pace, factor } : { clock: m.clock, at: process.env.NOW ? now.toISOString() : m.clockAt, pace, factor };
        }
        upcoming = upcoming.map((e) => (e.id === id ? upcomingFootball(comp, m, { lineups: old.lineups, stakes: old.stakes, forecast: old.forecast, outlook: old.outlook, chances: chancesOf(old), live }) : e));
      } else {
        upcoming = upcoming.filter((e) => e.id !== id); // postponed or cancelled
      }
    }
  }
}

// OpenF1 is closed to free users while a session is live, so during the race we
// only flip the LIVE badge by the clock, and ask OpenF1 once it should be over.
const F1_RACE_HOURS = 3; // a race lasts about 2 h; results appear an hour or so later
const F1_SHORT_HOURS = 1.5; // qualifying lasts an hour, a sprint about 35 minutes

async function liveF1() {
  for (const e of upcoming.filter((x) => x.sport === 'f1' && inWindow(x, 6))) {
    const start = new Date(e.start).getTime();
    const quali = f1.isQualiSession(e.session);
    if (now.getTime() < start + (e.session ? F1_SHORT_HOURS : F1_RACE_HOURS) * 3600e3) {
      e.status = start <= now.getTime() ? 'live' : 'upcoming';
      continue;
    }
    const sessionKey = Number(e.id.slice(3));
    const session = await f1.fetchSession(sessionKey);
    if (!session) continue;
    const finished = new Date(session.date_end).getTime() + 3600e3 < now.getTime();
    if (!finished) {
      e.status = new Date(session.date_start) <= now ? 'live' : 'upcoming';
      continue;
    }
    const data = quali ? await f1.fetchQualiData(sessionKey) : await f1.fetchRaceData(sessionKey);
    if (!data) continue; // results not out yet
    const race = { sessionKey, name: e.compName, circuit: e.circuit, start: e.start, session: e.session };
    const scored = quali ? scoreQuali(f1.factsFromQuali(data)) : scoreF1(f1.factsFromRace(data), { sprint: e.session === 'sprint' });
    save(publishF1(race, scored), scored);
    upcoming = upcoming.filter((x) => x.id !== e.id);
    console.log(`scored ${e.compName}${e.session ? ` ${e.session}` : ''}`);
  }
}

async function liveTennis() {
  if (!upcoming.some((e) => e.sport === 'tennis' && inWindow(e, 6))) return;
  // Today's scoreboard returns each tournament being played (Slam, Masters, ATP Finals) whole, in one request.
  const current = await tennis.fetchSlamsOn(ymd(now.toISOString()));
  if (!current.length) return;
  for (const m of current.flatMap(tennis.matchesFromSlam)) {
    if (events.has(`tn-${m.espnId}`)) continue;
    const scored = scoreTennis(m);
    save(publishTennis(m, scored), scored);
  }
  // Tournaments not on today's scoreboard (one that starts tomorrow) keep their entries.
  const fresh = new Set(current.map(tennis.nameOf));
  upcoming = [...upcoming.filter((e) => e.sport !== 'tennis' || !fresh.has(e.compName)), ...current.flatMap(tennis.upcomingFromSlam).map(upcomingTennis)];
}

// Winter races: the LIVE badge, by the clock. FIS races are scored by the full build (every 3 hours),
// which reads FIS's web pages at a gentle pace. Biathlon is scored here once its result is out:
// one page of biathlon.com.ua a run while a race should be over but isn't fully scored, plus its
// news page until there's a quick score from an article.
let winterChanged = false; // what was seen of a result is saved too, so the next run can compare
async function liveWinter() {
  for (const e of upcoming.filter((x) => x.sport === 'winter')) {
    if (!e.timeTbc && new Date(e.start).getTime() <= now.getTime()) e.status = 'live'; // timeTbc: the day isn't known yet
  }
  for (const [id, s] of Object.entries(data.state.biathlonSeen ?? {})) if (now - Date.parse(s.start) > 60 * 864e5) delete data.state.biathlonSeen[id];
  // Races without a score, and those with only a quick one (from a news article), to get the full one.
  const waiting = [...upcoming, ...[...events.values()].filter((x) => x.limited && !upcoming.some((u) => u.id === x.id))];
  for (const e of waiting.filter((x) => x.comp === 'biathlon' && !x.timeTbc)) {
    const raceId = e.id.slice(3); // bt-BT2627SWRLCP04SMRL
    const ref = { code: raceId.slice(10, 14), cat: raceId.slice(14, 16), discipline: raceId.slice(16), start: e.start, place: e.place };
    if (!biathlon.inResultWindow(ref, now)) continue;
    const all = (data.state.biathlonSeen ??= {});
    const remember = (seen) => { if (seen && JSON.stringify(seen) !== JSON.stringify(all[raceId])) { all[raceId] = seen; winterChanged = true; } };
    const publish = (found, when) => {
      const scored = scoreBiathlon(found);
      const race = { id: e.id, comp: e.comp, name: e.race, place: e.place, series: e.series, gender: e.gender, start: e.start };
      save({ ...publishWinter(race, e.compName, scored), services: e.services }, scored);
      upcoming = upcoming.filter((x) => x.id !== e.id);
      remember({ ...all[raceId], [when]: now.toISOString() });
    };
    let full = null;
    try {
      const { facts: found, seen } = await biathlon.look(ref, all[raceId], now);
      remember(seen);
      full = found;
      if (full) {
        publish(full, 'scored');
        console.log(`scored ${e.race}, ${e.place} (result first seen ${seen.complete})`);
      }
    } catch (err) {
      warn(`live biathlon ${raceId}: ${err.message}`); // try again next time
    }
    if (full || events.has(e.id)) continue;
    // The full result isn't out: a quick score from the site's news article, if there is one.
    try {
      const { facts: found, seen } = await biathlonNews.look(ref, all[raceId], now);
      remember(seen);
      if (found) {
        publish(found, 'quick');
        console.log(`quick score for ${e.race}, ${e.place} (article first seen ${seen.news})`);
      }
    } catch (err) {
      warn(`live biathlon news ${raceId}: ${err.message}`);
    }
  }
}

// Golf: while a round is (or could be) in play, the leaderboard once a run (about 21 KB): the
// LIVE badge and, between rounds, the next round's tee times. Never scored here: the full build
// scores a finished tournament some hours later (golfCard), so a playoff can't show as a late change.
async function liveGolf() {
  for (const e of upcoming.filter((x) => x.sport === 'golf')) {
    const r = e.rounds.find((x) => x.n === e.round) ?? {};
    const from = Date.parse(r.first ?? `${r.day}T10:00:00Z`) - 10 * 60e3;
    const to = Date.parse(r.last ?? `${r.day}T23:00:00Z`) + (e.status === 'live' ? 10 : 6) * 3600e3;
    if (!(now >= from && now <= to)) continue;
    const t = await golf.fetchTournament(e.id.slice(3));
    if (!t) continue;
    data.state.golfHeat ??= {};
    const raw = golf.golfCard(t, e, now, data.state.golfHeat[e.id]);
    if (raw.held) data.state.golfHeat[e.id] = raw.held; else delete data.state.golfHeat[e.id];
    // Saved only when the card changed (a new heat level, a new round …), like everything here.
    const card = upcomingGolf(t, raw);
    upcoming = upcoming.map((x) => (x.id === e.id ? card : x));
    // golf.json (level 2+ and pushes): rewritten when a status changes, or every 15 minutes at most.
    const entry = golf.golfFileEntry(t, card, golfFile.get(e.id), now);
    if (entry) golfFile.set(e.id, entry); else golfFile.delete(e.id);
  }
}

for (const [sport, run] of Object.entries({ football: liveFootball, f1: liveF1, tennis: liveTennis, winter: liveWinter, golf: liveGolf })) {
  try {
    await run();
  } catch (err) {
    if (err.f1Live) console.log('live f1: an F1 session is still live, so OpenF1 is closed; trying again next run');
    else warn(`live ${sport} failed: ${err.message}`);
  }
}

// The Team view's tables: after a match finishes, its table is fetched once a run until it shows
// the match (ESPN can lag behind full-time). With nothing waiting, no requests.
const pendingBefore = JSON.stringify(data.state.tablesPending ?? {});
let tablesChanged = false;
try {
  tablesChanged = await refreshStandings(data.state, standings, fetchStandings, { now, warn });
  if (tablesChanged) console.log('live: a league table changed');
} catch (err) {
  warn(`live standings failed: ${err.message}`);
}
// A table that changed, or a match that stopped waiting, is saved (so the next run doesn't ask again).
const pendingChanged = JSON.stringify(data.state.tablesPending ?? {}) !== pendingBefore;

if (JSON.stringify([upcoming, [...events.keys()], [...golfFile]]) === before && !data.migrated && !tablesChanged && !pendingChanged && !winterChanged) {
  console.log('live: nothing changed');
} else {
  console.log(saveData({ events, upcoming, reasons, results, facts, standings, golf: golfFile, state: data.state }, now));
}
