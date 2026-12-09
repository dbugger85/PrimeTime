// Expected goals (xG) and team stats from ESPN's "core" API (sports.core.api.espn.com), the same
// public, keyless ESPN data as the rest of football, just a more detailed part of it. Since
// 2026-12-01 FotMob answers 401 to scripts, so this is the main xG source; FotMob stays as a fallback.
//   .../events/ID/competitions/ID/plays?limit=1000             -> every play; shots carry expectedGoals
//   .../events/ID/competitions/ID/competitors/TEAM/statistics  -> team totals (xG, xGOT, big chances, box touches)
// About 4 requests a match. Not every competition has it: Eliteserien and most national-team
// matches have no xG on ESPN (then this returns null, and FotMob or shot counts take over).
// Returns the same shape as fotmob.mjs ({ xg, stats }), so scoring doesn't know the difference.

import { getJson } from '../http.mjs';
import { minuteOf } from '../../docs/live.js';

const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues';
const get = (path) => getJson(`${CORE}/${path}`, { gapMs: 300, retries: 2 });

const teamIdOf = (play) => play.team?.$ref?.match(/\/teams\/(\d+)/)?.[1] ?? play.team?.id ?? null;
const round2 = (x) => Math.round(x * 100) / 100;
const sideOf = (play, homeId) => (String(teamIdOf(play)) === String(homeId) ? 'home' : 'away');
// One number from every shot (not shootouts), added up per team.
function sideSums(plays, homeId, key) {
  const out = { home: 0, away: 0 };
  for (const p of plays) if (Number.isFinite(p[key]) && !p.shootout && p.period?.number <= 4) out[sideOf(p, homeId)] += p[key];
  return out;
}

// A missed chance of 0.3 xG or more is a "big miss" (the same rule as in fotmob.mjs). A goal counts
// as a big chance from BIG_GOAL xG (penalties included), which matched Opta's big-chance totals on
// FotMob best in a back-test on 52 matches from November 2026 (see CLAUDE.md).
const BIG = 0.3;
const BIG_GOAL = 0.15;

// Turns ESPN's plays into xG facts, or null when no shot has xG.
//   { home: 1.82, away: 1.72, shots: [{ min, side, xg }], bangers: [min], bigMisses: [min] }
// `home`/`away` are the shot sums; espnXgFor replaces them with ESPN's official team totals when it has them.
// Shootouts left out. `bangers`: goals from outside the box, or unlikely chances (xG 0.05 or less) struck
// so well (xG on target 0.6 or more) that they went in. `bigMisses`: non-penalty chances of 0.3 xG or more
// that weren't scored. Same rules as xgFromDetails in fotmob.mjs.
export function xgFromPlays(plays, homeId) {
  const shots = (plays ?? []).filter((p) => Number.isFinite(p.expectedGoals) && !p.shootout && p.period?.number <= 4);
  if (!shots.length || homeId == null) return null;
  const out = { home: 0, away: 0, shots: [], bangers: [], bigMisses: [] };
  for (const p of shots) {
    const side = sideOf(p, homeId);
    const min = minuteOf(p);
    out[side] += p.expectedGoals;
    out.shots.push({ min, side, xg: p.expectedGoals });
    const goal = p.scoringPlay && !p.ownGoal;
    const outside = /outside the box|long range|more than \d+ yards/i.test(p.text ?? '');
    if (goal && !p.penaltyKick && (outside || (p.expectedGoals <= 0.05 && p.expectedGoalsOnTarget >= 0.6))) out.bangers.push(min);
    if (!goal && !p.penaltyKick && p.expectedGoals >= BIG) out.bigMisses.push(min);
  }
  out.home = round2(out.home);
  out.away = round2(out.away);
  return out;
}

// One team's statistics answer as a flat { name: value } map.
export function flatStats(answer) {
  const out = {};
  for (const c of answer?.splits?.categories ?? []) for (const s of c.stats ?? []) out[s.name] = s.value;
  return out;
}

// The team stats in fotmob.mjs's shape, or null. ESPN has no "big chances" total, only the ones
// missed: the ones scored are counted from the plays (`xg.bigGoals`: the side of each goal of
// 0.3 xG or more, penalties included).
// A stat ESPN leaves out (or gives as 0 for both teams, as for matches without data) is null.
export function statsFromTeams(home, away, xg) {
  const pair = (h, a) => (Number.isFinite(h) && Number.isFinite(a) && (h > 0 || a > 0) ? { home: h, away: a } : null);
  const bigScored = { home: 0, away: 0 };
  for (const g of xg?.bigGoals ?? []) bigScored[g]++;
  const out = {
    touchesInBox: pair(home.touchesInOppBox, away.touchesInOppBox),
    bigChances: xg && Number.isFinite(home.bigChanceMissed) && Number.isFinite(away.bigChanceMissed)
      ? { home: home.bigChanceMissed + bigScored.home, away: away.bigChanceMissed + bigScored.away } : null,
    xgot: pair(round2(home.expectedGoalsOnTarget), round2(away.expectedGoalsOnTarget)),
  };
  return Object.values(out).some(Boolean) ? out : null;
}

// Every play of a match (ESPN gives at most 1000 a page; a match has about 1500).
async function fetchPlays(compKey, id) {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const d = await get(`${compKey}/events/${id}/competitions/${id}/plays?limit=1000&page=${page}`);
    all.push(...(d.items ?? []));
    if (page >= (d.pageCount ?? 1)) break;
  }
  return all;
}

// xG and team stats for a finished match: { xg, stats }, each null when ESPN doesn't have it, or null
// as a whole (no xG anywhere, or ESPN failing). `summary` is the site API's summary for the match,
// already fetched by the caller: it gives the two team ids and which one is at home.
export async function espnXgFor(compKey, espnId, summary) {
  try {
    const teams = summary?.header?.competitions?.[0]?.competitors ?? [];
    const homeId = teams.find((t) => t.homeAway === 'home')?.id;
    const awayId = teams.find((t) => t.homeAway === 'away')?.id;
    if (!homeId || !awayId) return null;
    const base = `${compKey}/events/${espnId}/competitions/${espnId}/competitors`;
    const [home, away] = [flatStats(await get(`${base}/${homeId}/statistics`)), flatStats(await get(`${base}/${awayId}/statistics`))];
    const totals = Number.isFinite(home.expectedGoals) && Number.isFinite(away.expectedGoals);
    if (!totals) return null; // no xG for this competition: don't spend the plays requests
    const plays = await fetchPlays(compKey, espnId);
    const xg = xgFromPlays(plays, homeId);
    if (xg) {
      // The official totals include the odd shot the plays leave out; the shots stay for the minutes.
      // Some matches have totals of 0 for both teams while every shot has its xG: then the shots' sums count.
      if (home.expectedGoals > 0 || away.expectedGoals > 0) [xg.home, xg.away] = [round2(home.expectedGoals), round2(away.expectedGoals)];
      if (!(home.expectedGoalsOnTarget > 0 || away.expectedGoalsOnTarget > 0)) {
        const onTarget = sideSums(plays, homeId, 'expectedGoalsOnTarget');
        [home.expectedGoalsOnTarget, away.expectedGoalsOnTarget] = [onTarget.home, onTarget.away];
      }
      xg.bigGoals = plays.filter((p) => p.scoringPlay && !p.ownGoal && !p.shootout && p.period?.number <= 4 && p.expectedGoals >= BIG_GOAL)
        .map((p) => sideOf(p, homeId));
    }
    const stats = statsFromTeams(home, away, xg);
    if (xg) delete xg.bigGoals;
    return xg || stats ? { xg, stats } : null;
  } catch {
    return null;
  }
}
