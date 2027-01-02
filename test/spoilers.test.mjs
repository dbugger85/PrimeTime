// The most important test: nothing the website receives may give away a result.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { factsFromSummary, lineupsFromSummary } from '../src/sources/espn-football.mjs';
import { matchesFromSlam } from '../src/sources/espn-tennis.mjs';
import { factsFromRace, factsFromQuali } from '../src/sources/openf1.mjs';
import { scoreFootball } from '../src/scoring/football.mjs';
import { TWEAK_GROUPS } from '../docs/scoring.js';
import { scoreTennis } from '../src/scoring/tennis.mjs';
import { scoreF1, scoreQuali } from '../src/scoring/f1.mjs';
import { trimFacts, publishFootball, publishTennis, publishF1, publishWinter, upcomingFootball, upcomingTennis, upcomingF1, upcomingWinter, servicesFor, ADVICE_CODES } from '../src/publish.mjs';
import { factsFromRace as biathlonFacts } from '../src/sources/ibu.mjs';
import * as fis from '../src/sources/fis.mjs';
import { scoreBiathlon, scoreAlpine, scoreCrossCountry, scoreJumping } from '../src/scoring/winter.mjs';
import { STAKES, FORECASTS, OUTLOOKS } from '../src/prematch.mjs';
import * as WEIGHTS from '../src/scoring/weights.mjs';
import { liveFacts, liveWeightsFrom } from '../docs/live.js';
import { icsForTeam } from '../src/calendar.mjs';
import { readdirSync } from 'node:fs';

const fixture = (path) => JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url)));

const ALLOWED = {
  common: ['id', 'sport', 'comp', 'compName', 'start', 'score', 'segments', 'advice', 'services', 'v', 'links'],
  football: ['teams', 'lineups', 'stakes', 'limited'], // and 'forecast', but only on upcoming matches
  tennis: ['players', 'draw', 'round'],
  f1: ['circuit', 'session'],
  winter: ['race', 'place', 'series', 'gender', 'limited'], // limited: biathlon without who led after each shooting
  golf: ['course', 'limited'], // replays: the final round, no names (upcoming cards have more, see checkGolf)
};
// Golf words that would give a result away on a card (on top of BANNED_WORDS).
const GOLF_WORDS = /\b(playoff|leader|leads?|cut line|missed|contention|eagle|birdie|bogey|shots? back|under par|over par|holed)\b/i;
const BANNED_WORDS = /\b(won|win|winner|beat|lost|loses?|comeback|equali[sz]|decider|deciding|upset|late|drama|red flag|safety car|penalt|shootout|extra time|retire|walkover|thriller|collapse|goals?)\b/i;

// Line-ups: two teams, each a formation, exactly 11 [shirt, name, position] starters
// and a bench of [shirt, name] sorted by shirt number, nothing else.
function checkLineups(e) {
  if (!('lineups' in e)) return;
  assert.equal(e.sport, 'football');
  assert.equal(e.lineups.length, 2, `${e.id}: two line-ups`);
  for (const t of e.lineups) {
    assert.deepEqual(Object.keys(t).sort(), ['bench', 'formation', 'players'], `${e.id}: line-up fields`);
    assert.ok(t.bench.length <= 15);
    for (const p of t.bench) assert.ok(p.length === 2 && p.every((x) => typeof x === 'string') && /^\d{0,3}$/.test(p[0]), `${e.id}: bench`);
    const shirts = t.bench.map((p) => Number(p[0]) || 999);
    assert.deepEqual(shirts, [...shirts].sort((a, b) => a - b), `${e.id}: bench sorted by shirt number, not ESPN's order`);
    assert.match(t.formation, /^(\d(-\d){1,4})?$/, `${e.id}: formation`);
    assert.equal(t.players.length, 11, `${e.id}: 11 starters`);
    for (const p of t.players) {
      assert.equal(p.length, 3);
      assert.ok(p.every((x) => typeof x === 'string'));
      assert.match(p[0], /^\d{0,3}$/, `${e.id}: shirt number`);
      assert.match(p[2], /^[A-Z]{0,3}(-[LR])?$/, `${e.id}: position ${p[2]}`);
    }
  }
}

// Direct links: only to a known service's own site, never a highlights or clips page.
const LINK_OK = { tv2play: /^https:\/\/play\.tv2\.no\/sport\//, viaplay: /^https:\/\/viaplay\.no\/sport\//, nrk: /^https:\/\/tv\.nrk\.no\/se\?v=/ };
function checkLinks(e) {
  if (!('links' in e)) return;
  for (const [service, url] of Object.entries(e.links)) {
    assert.ok(LINK_OK[service]?.test(url), `${e.id}: ${service} link ${url}`);
    assert.ok(e.services.includes(service), `${e.id}: a link for a service that doesn't show it`);
    assert.doesNotMatch(url, /klipp|h(o|oe|ø)ydepunkt|highlight|sammendrag|goals|maal|mål/i, `${e.id}: links to clips, not the match`);
  }
}

// Pre-match hints: only known codes, never odds or numbers.
function checkHints(e) {
  if ('stakes' in e) assert.ok(e.stakes in STAKES, `${e.id}: stakes ${e.stakes}`);
  if ('forecast' in e) assert.ok(FORECASTS.includes(e.forecast), `${e.id}: forecast ${e.forecast}`);
  if ('outlook' in e && e.sport !== 'golf') assert.ok(OUTLOOKS.includes(e.outlook), `${e.id}: outlook ${e.outlook}`); // golf's own codes: checkGolf
  if ('chances' in e) assert.ok(e.chances.length === 3 && e.chances.every((x) => Number.isInteger(x) && x >= 0 && x <= 100), `${e.id}: chances ${e.chances}`);
  assert.doesNotMatch(JSON.stringify(e), /moneyline|overUnder|odds|%/i, `${e.id}: odds leaked`);
}

export function checkEvent(e) {
  checkLineups(e);
  checkLinks(e);
  checkHints(e);
  assert.ok(!('forecast' in e), `${e.id}: a forecast on a replay could hint at an upset`);
  assert.ok(!('outlook' in e), `${e.id}: an outlook on a replay could hint at an upset`);
  assert.ok(!('chances' in e), `${e.id}: win chances on a replay could hint at an upset`);
  const quali = e.session === 'qualifying' || e.session === 'sprint-qualifying';
  if (quali) { // unrated: no score, strip or tips, since they gave the grid away
    assert.ok(e.score === null && e.advice === null && e.segments.length === 0, `${e.id}: qualifying must be unrated`);
  } else assert.ok(typeof e.score === 'number' && e.score >= 0 && e.score <= 10, `${e.id}: score ${e.score} is not 0–10`);
  if ('limited' in e) assert.equal(e.limited, true, `${e.id}: limited is only ever true`);
  const allowed = [...ALLOWED.common, ...ALLOWED[e.sport]];
  for (const key of Object.keys(e)) assert.ok(allowed.includes(key), `${e.id}: unexpected field "${key}"`);
  if (!quali) {
    assert.ok(ADVICE_CODES.includes(e.advice.code), `${e.id}: advice ${e.advice.code}`);
    assert.deepEqual(Object.keys(e.advice).filter((k) => !['code', 'unit', 'ranges', 'last'].includes(k)), []);
  }
  if (e.advice?.code === 'watch') {
    assert.equal(e.sport, 'winter', `${e.id}: bib tips are for winter races`);
    assert.ok(['bib', 'run', 'round'].includes(e.advice.unit), `${e.id}: unit ${e.advice.unit}`);
    assert.ok(e.advice.ranges.length <= 3 && (e.advice.unit !== 'bib' || e.advice.ranges.length >= 1));
    if (e.advice.unit === 'round') assert.ok(['', '1,1'].includes(e.advice.ranges.join()), `${e.id}: only round 1 is ever named`);
    else assert.ok(e.advice.ranges.every(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && a <= b && a % 10 === 1 && b % 10 === 0), `${e.id}: windows of ten bibs`);
    if (e.advice.unit !== 'bib') assert.ok([10, 15, 20, 30].includes(e.advice.last), `${e.id}: run-2 starters ${e.advice.last}`);
    else assert.equal(e.advice.last, undefined);
  }
  if (e.advice?.code === 'skip') {
    assert.ok(e.advice.ranges.length >= 1 && e.advice.ranges.length <= 3);
    assert.ok(e.advice.ranges.every(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && a <= b));
    if (e.advice.unit === 'min') assert.ok(e.advice.ranges.every(([, b]) => b <= 75), `${e.id}: skips the ending`);
    if (e.advice.unit === 'set') assert.ok(e.advice.ranges.every(([, b]) => b <= 2), `${e.id}: skips a set that may not exist`);
    if (e.advice.unit === 'stage') assert.ok(e.advice.ranges.every(([, b]) => b <= e.segments.length - 2), `${e.id}: skips the last shooting or the finish`);
    if (e.advice.unit === 'leg') assert.ok(e.advice.ranges.every(([, b]) => b <= (e.comp === 'cross-country' ? 2 : e.segments.length - 1)), `${e.id}: skips the last leg`);
    if (['run', 'round', 'quarterfinals', 'third', 'half'].includes(e.advice.unit)) assert.deepEqual(e.advice.ranges, [[1, 1]], `${e.id}: only run 1 can be skipped`);
    if (e.advice.unit === 'hole') assert.ok(e.advice.ranges.length === 1 && [[1, 6], [1, 9], [1, 12]].some((r) => r.join() === e.advice.ranges[0].join()), `${e.id}: golf only starts at hole 7, 10 or 13`);
    if (e.advice.unit === 'hole') assert.equal(e.sport, 'golf');
  }
  assert.ok(e.segments.every((s) => Number.isInteger(s) && s >= 0 && s <= 3));
  if (e.sport === 'football') assert.equal(e.segments.length, 6, 'fixed length, so extra time is not revealed');
  if (e.sport === 'tennis') assert.equal(e.segments.length, 0, 'no strip, so the number of sets is not revealed');
  if (e.sport === 'winter') {
    const expected = e.comp === 'biathlon' ? (/relay/i.test(e.race) ? 4 : /sprint/i.test(e.race) ? 3 : 5) : e.comp === 'alpine' && /slalom/i.test(e.race) ? 2
      : e.comp === 'ski-jumping' ? (/super team/i.test(e.race) ? 3 : e.series === 'Ski Flying World Championships' && !/team/i.test(e.race) ? 4 : 2) : 0;
    if (!(e.comp === 'biathlon' && e.limited && !e.segments.length)) assert.equal(e.segments.length, expected, `${e.id}: the strip length must only depend on the race type`);
    assert.ok(['women', 'men', 'mixed'].includes(e.gender));
  }
  if (e.sport === 'f1' && !quali) assert.equal(e.segments.length, 10, 'fixed length, so a shortened race is not revealed');
  if (e.sport === 'golf') {
    assert.equal(e.segments.length, e.limited ? 0 : 6, `${e.id}: always 6 blocks (a playoff isn't one)`);
    assert.doesNotMatch(JSON.stringify({ ...e, id: '', start: '', links: '' }), GOLF_WORDS, `${e.id}: a golf spoiler word`);
  }
  if ('session' in e) assert.ok(['qualifying', 'sprint', 'sprint-qualifying'].includes(e.session), `${e.id}: session ${e.session}`);
  const text = JSON.stringify({ ...e, id: '', start: '', lineups: '', links: '' }); // line-ups and links are checked above
  assert.doesNotMatch(text, /\d+\s*[-–:]\s*\d+/, `${e.id}: looks like a score`);
  assert.doesNotMatch(text, BANNED_WORDS, `${e.id}: spoiler word`);
}

test('published football, tennis and F1 events contain only safe fields', () => {
  const comp = { key: 'fifa.world', name: 'World Cup' };
  const summary = fixture('football/760516.json');
  const match = { espnId: '760516', start: '2026-07-18T19:00Z', home: 'France', away: 'England' };
  checkEvent(publishFootball(comp, match, scoreFootball(factsFromSummary(summary))));

  for (const m of matchesFromSlam(fixture('tennis/usopen2026.json').events[0])) checkEvent(publishTennis(m, scoreTennis(m)));

  const { race, d } = fixture('f1/british-grand-prix-2025.json');
  checkEvent(publishF1(race, scoreF1(factsFromRace(d))));

  for (const name of ['sprint-china-2026', 'sprint-qatar-2025']) {
    const { race: sprint, d: sd } = fixture(`f1/${name}.json`);
    const e = publishF1(sprint, scoreF1(factsFromRace(sd), { sprint: true }));
    checkEvent(e);
    assert.equal(e.session, 'sprint');
  }
  const sq = { sessionKey: 5, name: 'Chinese Grand Prix', circuit: 'Shanghai', start: '2026-03-13T07:30Z', session: 'sprint-qualifying' };
  checkEvent(publishF1(sq, scoreQuali(factsFromQuali(fixture('f1/qualifying-japan-2026.json').d))));
  checkEvent(publishF1({ ...sq, session: 'race' }, scoreF1(factsFromRace(d))));

  for (const name of ['qualifying-hungary-2025', 'qualifying-japan-2026']) {
    const q = { sessionKey: 9924, name: 'Hungarian Grand Prix', circuit: 'Hungaroring', start: '2025-08-02T14:00Z', session: 'qualifying' };
    const e = publishF1(q, scoreQuali(factsFromQuali(fixture(`f1/${name}.json`).d)));
    checkEvent(e);
    assert.equal(e.session, 'qualifying');
  }
});

test('line-ups: only the starters, and only once both teams have 11', () => {
  const summary = fixture('football/lineups-401861093.json');
  const lineups = lineupsFromSummary(summary);
  const comp = { key: 'uefa.nations', name: 'Nations League' };
  const match = { espnId: '401861093', start: '2026-10-01T16:00Z', home: 'Azerbaijan', away: 'Liechtenstein', state: 'pre' };
  const soon = upcomingFootball(comp, match, { lineups });
  checkUpcoming(soon);
  assert.deepEqual(soon.lineups.map((t) => t.formation), ['4-2-3-1', '5-3-2']);
  assert.deepEqual(soon.lineups[0].players[0], ['1', 'Emil Balayev', 'G'], 'goalkeeper first');
  assert.deepEqual(soon.lineups[1].players.slice(1, 6).map((p) => p[2]), ['LB', 'CD-L', 'CD', 'CD-R', 'RB'], 'defence left to right');
  assert.equal(soon.lineups[0].players.at(-1)[2], 'F', 'attack last');
  assert.ok(!JSON.stringify(soon).includes('SUB'), 'no position on the bench');
  assert.equal(soon.lineups[0].bench.length, 12);
  assert.deepEqual(soon.lineups[0].bench[0], ['2', 'Edqar Adilxanov'], 'bench sorted by shirt number');

  // After the match, ESPN marks who came on; none of that gets out, and the bench order stays the same.
  const after = structuredClone(summary);
  for (const r of after.rosters) r.roster.forEach((p, i) => Object.assign(p, { subbedIn: !p.starter && i % 2 === 0, subbedOut: p.starter && i % 3 === 0 }));
  after.rosters[0].roster.reverse();
  assert.deepEqual(upcomingFootball(comp, match, { lineups: lineupsFromSummary(after) }).lineups.map((t) => t.bench), soon.lineups.map((t) => t.bench));

  // A real finished match: the replay shows its line-ups, never who came on.
  const finished = fixture('football/401861083.json');
  const bulgaria = publishFootball(comp, { ...match, espnId: '401861083' }, scoreFootball(factsFromSummary(finished)), { lineups: lineupsFromSummary(finished) });
  checkEvent(bulgaria);
  assert.equal(bulgaria.lineups[0].bench.length, 12);
  assert.doesNotMatch(JSON.stringify(bulgaria), /subbed|replaces| on for /i);

  const replay = publishFootball(comp, match, scoreFootball(factsFromSummary(fixture('football/760516.json'))), { lineups });
  checkEvent(replay);
  assert.deepEqual(replay.lineups, soon.lineups);

  // Not announced yet (empty rosters), or only one team: no line-ups at all.
  assert.equal(lineupsFromSummary({ rosters: summary.rosters.map((r) => ({ ...r, roster: [] })) }), null);
  assert.equal(lineupsFromSummary({ rosters: [summary.rosters[0]] }), null);
  assert.equal(lineupsFromSummary({}), null);
  assert.ok(!('lineups' in upcomingFootball(comp, match, { lineups: null })));
});

test('pre-match hints: codes only; the forecast never reaches a replay', () => {
  const comp = { key: 'nor.1', name: 'Eliteserien' };
  const match = { espnId: '401843455', start: '2026-10-09T17:00Z', home: 'SK Brann', away: 'Viking FK', state: 'pre' };
  const soon = upcomingFootball(comp, match, { stakes: 'title', forecast: 'lively', outlook: 'promising', chances: { home: 0.5, draw: 0.3, away: 0.2 } });
  checkUpcoming(soon);
  assert.deepEqual(soon.chances, [50, 30, 20]);
  assert.equal(soon.outlook, 'promising');
  assert.equal(soon.stakes, 'title');
  assert.equal(soon.forecast, 'lively');
  const odd = upcomingFootball(comp, match, { stakes: 'Title race 2-1', forecast: 0.42 });
  assert.ok(!('stakes' in odd) && !('forecast' in odd), 'unknown values are dropped');
  assert.deepEqual(upcomingFootball(comp, match, { chances: { home: 0.453, draw: 0.268, away: 0.279 } }).chances, [45, 27, 28], 'win chances as whole percentages');
  assert.ok(!('chances' in upcomingFootball(comp, match, { chances: { home: 0.5, draw: null, away: 0.2 } })), 'incomplete chances are dropped');
  const replay = publishFootball(comp, match, scoreFootball({ ...factsFromSummary(fixture('football/760516.json')), stakes: 'title' }), { stakes: 'title', forecast: 'lively', outlook: 'promising', chances: { home: 0.5, draw: 0.3, away: 0.2 } });
  checkEvent(replay);
  assert.ok(!('chances' in replay), 'no win chances on a replay');
  assert.equal(replay.stakes, 'title');
  assert.ok(!('forecast' in replay));
});

test('tennis players are listed alphabetically, not winner-last', () => {
  const matches = matchesFromSlam(fixture('tennis/usopen2026.json').events[0]);
  const published = matches.map((m) => publishTennis(m, scoreTennis(m)));
  assert.ok(published.every((e) => e.players[0].localeCompare(e.players[1]) <= 0));
});

// The live fields (clock, "Excitement so far", big-match factor): live football matches only,
// numbers only. `at` is a time, which looks like a score to the text scan below, so it's checked here.
const LIVE_FIELDS = ['clock', 'pace', 'rough', 'factor'];
function checkLive(e) {
  if (!LIVE_FIELDS.some((k) => k in e)) return;
  assert.ok(e.sport === 'football' && e.status === 'live', `${e.id}: live fields on an event that isn't a live football match`);
  if (e.clock) {
    assert.deepEqual(Object.keys(e.clock).sort(), ['at', 'min', 'paused', 'period', 'plus'], `${e.id}: clock fields`);
    assert.ok(Number.isInteger(e.clock.min) && e.clock.min >= 0 && e.clock.min <= 130, `${e.id}: clock min`);
    assert.ok(Number.isInteger(e.clock.plus) && [1, 2, 3, 4, 5].includes(e.clock.period) && typeof e.clock.paused === 'boolean', `${e.id}: clock`);
    assert.match(e.clock.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, `${e.id}: clock time`);
  }
  if ('pace' in e) assert.ok(Number.isFinite(e.pace) && e.pace >= 0 && e.pace <= 10, `${e.id}: pace ${e.pace}`);
  if ('rough' in e) assert.equal(e.rough, true);
  if ('factor' in e) assert.ok(Number.isFinite(e.factor) && e.factor >= 0.5 && e.factor <= 1.5, `${e.id}: factor ${e.factor}`);
}

// Golf's upcoming card: the round, round days and tee windows, the field (sorted by name, so its
// order says nothing) and the round 1–2 tee times. How tense it is (level 1): `heat` 0–3 on a live
// card, `outlook` (a code) between rounds, never a name or a number of shots.
export const GOLF_UPCOMING = ['round', 'rounds', 'field', 'tees', 'heat', 'outlook'];
const ISO_MIN = /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/;
function checkGolf(e) {
  assert.ok(Number.isInteger(e.round) && e.round >= 1 && e.round <= 4, `${e.id}: round`);
  if ('heat' in e) assert.ok(e.status === 'live' && [0, 1, 2, 3].includes(e.heat), `${e.id}: heat ${e.heat} (live cards only)`);
  if ('outlook' in e) assert.ok(e.status !== 'live' && ['tight', 'open', 'few', 'clear'].includes(e.outlook), `${e.id}: outlook ${e.outlook} (between rounds only)`);
  assert.equal(e.rounds.length, 4, `${e.id}: four rounds`);
  for (const r of e.rounds) {
    assert.deepEqual(Object.keys(r).filter((k) => !['n', 'day', 'first', 'last'].includes(k)), [], `${e.id}: round fields`);
    assert.match(r.day, /^\d{4}-\d\d-\d\d$/);
    assert.ok(('first' in r) === ('last' in r) && (!r.first || (ISO_MIN.test(r.first) && ISO_MIN.test(r.last) && r.first <= r.last)), `${e.id}: tee window`);
  }
  assert.ok(Array.isArray(e.field) && e.field.every((n) => typeof n === 'string'), `${e.id}: field`);
  assert.deepEqual(e.field, [...e.field].sort((a, b) => a.localeCompare(b)), `${e.id}: the field is sorted by name, not by position`);
  for (const [name, t] of Object.entries(e.tees)) {
    assert.ok(e.field.includes(name), `${e.id}: a tee time for someone not in the field`);
    assert.ok(t.length === 2 && t.every((x) => x === null || ISO_MIN.test(x)), `${e.id}: only round 1 and 2 tee times`);
  }
  const text = JSON.stringify({ ...e, id: '', start: '', field: '', tees: '', rounds: '' });
  assert.doesNotMatch(text, GOLF_WORDS, `${e.id}: a golf spoiler word`);
  assert.doesNotMatch(text, BANNED_WORDS, `${e.id}: spoiler word`);
}

export function checkUpcoming(e) {
  const allowed = ['id', 'sport', 'comp', 'compName', 'start', 'status', 'services', 'links', ...ALLOWED[e.sport], ...(e.sport === 'football' ? ['forecast', 'outlook', 'chances', ...LIVE_FIELDS] : []), ...(e.sport === 'golf' ? GOLF_UPCOMING : []),
    ...(e.sport === 'winter' ? ['timeTbc', 'until'] : [])]; // a biathlon race whose day isn't known yet
  if ('timeTbc' in e || 'until' in e) {
    assert.ok(e.timeTbc === true && /^\d{4}-\d{2}-\d{2}$/.test(e.until) && e.status === 'upcoming', `${e.id}: timeTbc is true with a YYYY-MM-DD "until", never live`);
  }
  for (const key of Object.keys(e)) assert.ok(allowed.includes(key), `${e.id}: unexpected field "${key}" on an upcoming event`);
  assert.ok(['upcoming', 'live'].includes(e.status));
  checkLineups(e);
  checkLinks(e);
  checkHints(e);
  checkLive(e);
  if (e.sport === 'golf') checkGolf(e);
  const text = JSON.stringify({ ...e, id: '', start: '', lineups: '', links: '', clock: '', until: '', field: '', tees: '', rounds: '' });
  assert.doesNotMatch(text, /\d+\s*[-–:]\s*\d+/, `${e.id}: looks like a score`);
}

test('live fields: only on live football matches, and never a score', () => {
  const comp = { key: 'eng.1', name: 'Premier League' };
  const live = { clock: { min: 67, plus: 0, period: 2, paused: false }, at: '2026-10-10T15:10:00Z', pace: { pace: 6.34, rough: false }, factor: 1.171 };
  const on = upcomingFootball(comp, { espnId: '1', start: '2026-10-10T14:00Z', home: 'A', away: 'B', state: 'in' }, { live });
  checkUpcoming(on);
  assert.equal(on.pace, 6.3);
  assert.equal(on.factor, 1.17);
  assert.equal(on.clock.min, 67);
  const pre = upcomingFootball(comp, { espnId: '1', start: '2026-10-10T14:00Z', home: 'A', away: 'B', state: 'pre' }, { live });
  for (const k of LIVE_FIELDS) assert.ok(!(k in pre), `${k} on a match that hasn't started`);
  assert.throws(() => checkEvent({ ...publishFootball(comp, { espnId: '1', start: '2026-10-10T14:00Z', home: 'A', away: 'B' }, scoreFootball(factsFromSummary(fixture('football/760516.json')))), pace: 5 }));
  // Live facts from a match summary hold no score, names or result.
  const s = fixture('football/760516.json');
  const facts = JSON.stringify(liveFacts(s));
  assert.doesNotMatch(facts, /England|France|Kane|Mbapp|result|score/i);
});

test('upcoming events carry no score, only when and where', () => {
  const comp = { key: 'eng.1', name: 'Premier League' };
  checkUpcoming(upcomingFootball(comp, { espnId: '1', start: '2026-10-10T14:00Z', home: 'A', away: 'B', state: 'in' }));
  checkUpcoming(upcomingTennis({ espnId: '2', tournament: 'US Open', draw: "Men's Singles", round: 'Final', start: '2026-09-13T20:00Z', players: ['Zed', 'Abe'], live: false }));
  checkUpcoming(upcomingF1({ sessionKey: 3, name: 'Mexico City Grand Prix', circuit: 'Mexico City', start: '2026-11-01T20:00Z', live: false }));
  checkUpcoming(upcomingF1({ sessionKey: 4, name: 'Mexico City Grand Prix', circuit: 'Mexico City', start: '2026-10-31T21:00Z', live: false, session: 'qualifying' }));
  assert.deepEqual(upcomingTennis({ espnId: '2', tournament: 'x', draw: 'x', round: 'x', start: 'x', players: ['Zed', 'Abe'] }).players, ['Abe', 'Zed']);
});

test('the real docs/data/events.json is spoiler-free', { skip: !existsSync(new URL('../docs/data/events.json', import.meta.url)) }, () => {
  const data = JSON.parse(readFileSync(new URL('../docs/data/events.json', import.meta.url)));
  assert.deepEqual(Object.keys(data).filter((k) => !['elo', 'liveWeights', 'footballWeights', 'sliderScale', 'golfers'].includes(k)).sort(), ['events', 'generated', 'upcoming']); // elo: since football 16; liveWeights: since 2026-10-10; footballWeights: since football 18; golfers: since golf
  // Golfers for the favorites search: names only, sorted by name (never by position).
  if (data.golfers) {
    assert.ok(data.golfers.every((n) => typeof n === 'string'));
    assert.deepEqual(data.golfers, [...data.golfers].sort((a, b) => a.localeCompare(b)));
  }
  // All the football weights, for custom scoring: exactly weights.mjs's keys, numbers only.
  if (data.footballWeights) {
    assert.deepEqual(Object.keys(data.footballWeights).sort(), Object.keys(WEIGHTS.FOOTBALL).sort());
    assert.ok(Object.values(data.footballWeights).every(Number.isFinite));
  }
  // Where each slider stands: one number per slider, an average over many matches.
  for (const [k, v] of Object.entries(data.sliderScale ?? {})) assert.ok(k in TWEAK_GROUPS && Number.isFinite(v) && v >= 0, `sliderScale ${k}`);
  // The weights for "Excitement so far": exactly the football weights the page needs, numbers only.
  if (data.liveWeights) {
    // (A file from before a new key was added lacks it until the next build: the page counts it as 0.)
    const known = Object.keys(liveWeightsFrom(WEIGHTS.FOOTBALL, WEIGHTS.FOOTBALL_LIVE));
    assert.deepEqual(Object.keys(data.liveWeights).filter((k) => !known.includes(k)), []);
    assert.ok(Object.values(data.liveWeights).every(Number.isFinite));
  }
  // Elo: one whole number per football team on the page, nothing else.
  const teams = new Set([...data.events, ...data.upcoming].flatMap((e) => (e.sport === 'football' ? e.teams : [])));
  for (const [team, elo] of Object.entries(data.elo ?? {})) {
    assert.ok(teams.has(team), `elo for ${team}, who isn't on the page`);
    assert.ok(Number.isInteger(elo) && elo > 500 && elo < 2500, `elo ${team}: ${elo}`);
  }
  for (const e of data.events) checkEvent(e);
  for (const e of data.upcoming) checkUpcoming(e);
  const scored = new Set(data.events.map((e) => e.id));
  assert.ok(data.upcoming.every((e) => !scored.has(e.id)), 'an event is both scored and upcoming');
});

test('winter races: no athlete names, only safe fields, strips of fixed length', () => {
  const race = (comp, name, extra = {}) => ({ id: `x-${name}`, comp, name, place: 'Oberhof', country: 'GER', series: 'World Cup', gender: 'women', start: '2026-01-08T13:30:00Z', ...extra });
  for (const f of ['biathlon-annecy-2025-women-mass-start', 'biathlon-annecy-2025-women-pursuit', 'biathlon-oberhof-2026-women-sprint', 'biathlon-ruhpolding-2026-women-relay', 'biathlon-oestersund-2025-single-mixed-relay']) {
    const { race: r, result, analysis } = fixture(`winter/${f}.json`);
    const e = publishWinter(race('biathlon', r.name), 'Biathlon', scoreBiathlon(biathlonFacts(r, { result, analysis })));
    checkEvent(e);
    // Athletes' surnames (in capitals on the sheet) and relay nations never reach the card.
    const names = result.slice(0, 40).flatMap((row) => (/^\d+$/.test(row[0]) && row[3] === '-' ? [row[4]] // relay team: NORWAY
      : /^\d+$/.test(row[0]) && /^\d+$/.test(row[1]) ? [row[2]] : /^\d+\s*-\s*\d+$/.test(row[0]) ? [row[2]] : []) // athlete: KIRKEEIDE Maren
      .map((n) => n.split(' ')[0]).filter((n) => n.length > 3));
    assert.ok(names.length >= 5, `found names to check in ${f}`);
    for (const n of names) assert.doesNotMatch(JSON.stringify(e), new RegExp(`\\b${n}\\b`, 'i'), `no athlete or team names (${n})`);
  }
  for (const f of ['alpine-gurgl-2025-men-slalom', 'alpine-levi-2025-women-slalom', 'alpine-val-di-fassa-2026-women-downhill']) {
    const { race: r, html } = fixture(`winter/${f}.json`);
    const page = fis.resultFromPage(html);
    const e = publishWinter(race('alpine', `Women's ${r.discipline.toLowerCase()}`), 'Alpine', scoreAlpine(fis.alpineFacts(page)));
    checkEvent(e);
    assert.doesNotMatch(JSON.stringify(e), new RegExp(page.rows[0].name.split(' ')[0], 'i'));
  }
  const { race: cc, html } = fixture('winter/cross-country-oslo-2026-men-50km.json');
  checkEvent(publishWinter(race('cross-country', "Men's 50 km mass start free"), 'Cross-country', scoreCrossCountry(fis.crossCountryFacts(fis.resultFromPage(html), cc.discipline))));
  for (const [f, name] of [['wisla-2025-men-large-hill', "Men's large hill"], ['oslo-2026-men-one-round', "Men's large hill"], ['titisee-neustadt-2026-men-team', "Men's team large hill"]]) {
    const page = fis.jumpingFromPage(fixture(`winter/ski-jumping-${f}.json`).html);
    const e = publishWinter(race('ski-jumping', name), 'Ski jumping', scoreJumping(fis.jumpingFacts(page)));
    checkEvent(e); // two blocks even when the wind stopped the final round
    for (const x of page.entries.slice(0, 5)) assert.doesNotMatch(JSON.stringify(e), new RegExp(x.name.split(' ')[0], 'i'));
  }
  checkUpcoming(upcomingWinter({ ...race('biathlon', "Women's 10 km pursuit"), live: false }, 'Biathlon'));
  // A race whose day isn't known yet: only the flag and the stage's last day, never live.
  const tbc = upcomingWinter({ ...race('biathlon', "Women's sprint"), start: '2026-11-24T00:00:00.000Z', live: true, timeTbc: true, until: '2026-11-29' }, 'Biathlon');
  checkUpcoming(tbc);
  assert.deepEqual([tbc.timeTbc, tbc.until, tbc.status], [true, '2026-11-29', 'upcoming']);
  assert.throws(() => checkEvent({ ...publishWinter(race('biathlon', "Women's sprint"), 'Biathlon', { score: 5, segments: [1, 1, 1], advice: { code: 'full' }, reasons: [] }), timeTbc: true }), 'never on a replay');
});

test('winter streaming rights depend on the venue, the season and the series', () => {
  assert.deepEqual(servicesFor('alpine', { country: 'NOR', series: 'World Cup', start: '2027-03-06T10:00Z' }), ['nrk']);
  assert.deepEqual(servicesFor('alpine', { country: 'SUI', series: 'World Championships', start: '2027-02-06T10:00Z' }), ['nrk']);
  assert.deepEqual(servicesFor('alpine', { country: 'FRA', series: 'World Cup', start: '2026-12-12T10:00Z' }), ['tv2play', 'viaplay']);
  assert.deepEqual(servicesFor('alpine', { country: 'FRA', series: 'World Cup', start: '2026-01-12T10:00Z' }), ['viaplay'], 'last season: Viaplay');
  assert.deepEqual(servicesFor('cross-country', { country: 'SWE', series: 'World Championships', start: '2027-02-20T10:00Z' }), ['tv2play']);
  assert.deepEqual(servicesFor('biathlon', { country: 'ITA', series: 'Olympics', start: '2026-02-10T10:00Z' }), ['nrk', 'hbomax']);
  assert.deepEqual(servicesFor('biathlon', { country: 'FIN', series: 'World Cup', start: '2026-11-28T10:00Z' }), ['nrk', 'tv2play']);
  assert.deepEqual(servicesFor('eng.1'), ['viaplay'], 'entries without rules work as before');
});

// Calendar feeds: when and where only. A replay's rating, score or result never goes in.
function checkIcs(text, name) {
  const fields = text.replace(/\r\n /g, '').split('\r\n').filter((l) => /^(SUMMARY|DESCRIPTION|LOCATION):/.test(l)).join('\n');
  assert.doesNotMatch(fields, /\d+\s*[-–:]\s*\d+/, `${name}: looks like a score`);
  assert.doesNotMatch(fields, BANNED_WORDS, `${name}: spoiler word`);
  assert.doesNotMatch(fields, /forecast|one-sided|lively|even on paper|promising|quiet|\b\d+\.\d\b/i, `${name}: a forecast or a rating`);
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `${name}: line too long`);
}

test('calendar feeds: kick-off and where to watch, nothing else', () => {
  const comp = { key: 'nor.1', name: 'Eliteserien' };
  const replay = publishFootball(comp, { espnId: '760516', start: '2026-09-20T16:00Z', home: 'Bodo/Glimt', away: 'Brann' },
    scoreFootball(factsFromSummary(fixture('football/760516.json'))), { stakes: 'title' });
  const soon = upcomingFootball(comp, { espnId: '2', start: '2026-10-10T16:00Z', home: 'Bodo/Glimt', away: 'Kristiansund BK', state: 'pre' }, { stakes: 'title', forecast: 'one-sided' });
  const ics = icsForTeam('Bodo/Glimt', [soon, replay]);
  checkIcs(ics, 'test feed');
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261010T160000Z/);
  assert.match(ics, /SUMMARY:Bodo\/Glimt – Kristiansund BK/);
  assert.match(ics, /LOCATION:TV 2 Play/);
  assert.equal(ics, icsForTeam('Bodo/Glimt', [replay, soon]), 'same input, same file (no churn)');
  assert.equal(icsForTeam('Nobody', []).includes('BEGIN:VEVENT'), false);
});

test('the real calendar feeds are spoiler-free', { skip: !existsSync(new URL('../docs/cal/', import.meta.url)) }, () => {
  const dir = new URL('../docs/cal/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ics'))) checkIcs(readFileSync(new URL(f, dir), 'utf8'), f);
});

// docs/data/facts.json: the facts behind each football score, for custom scoring on the page.
// Spoilers by nature (only loaded after a warning), but no names and no free text: numbers,
// 'home'/'away', a stakes code and goal clocks like "90+2'".
const FACT_KEYS = ['goals', 'odds', 'reds', 'pens', 'disallowed', 'woodwork', 'corners', 'yellows', 'shotsOnTarget', 'totalShots',
  'shotsBy', 'extraTime', 'shootout', 'shootoutWinner', 'stakes', 'xg', 'stats', 'strength',
  'redsBy', 'stoppage', 'passes', 'bangers', 'bigMisses', // since football 19
  'xgSource'];
const isPair = (p) => p === null || (Object.keys(p).sort().join() === 'away,home' && Number.isFinite(p.home) && Number.isFinite(p.away));
function checkFacts(id, f) {
  for (const k of Object.keys(f)) assert.ok(FACT_KEYS.includes(k), `${id}: facts field ${k}`);
  for (const g of f.goals) {
    for (const k of Object.keys(g)) assert.ok(['min', 'side', 'own', 'pen', 'clock'].includes(k), `${id}: goal field ${k}`);
    assert.ok(Number.isFinite(g.min) && ['home', 'away'].includes(g.side));
    if ('clock' in g) assert.match(g.clock, /^\d{1,3}(\+\d{1,2})?'$/);
  }
  for (const k of ['reds', 'pens', 'disallowed', 'woodwork']) assert.ok(f[k].every(Number.isFinite), `${id}: ${k}`);
  for (const k of ['bangers', 'bigMisses']) assert.ok(!(k in f) || f[k].every(Number.isFinite), `${id}: ${k}`);
  assert.ok(!('redsBy' in f) || f.redsBy.every((r) => Object.keys(r).sort().join() === 'min,side' && Number.isFinite(r.min) && ['home', 'away'].includes(r.side)), `${id}: redsBy`);
  assert.ok(!('stoppage' in f) || (f.stoppage.length === 2 && f.stoppage.every((m) => Number.isFinite(m) && m >= 0 && m <= 20)), `${id}: stoppage`);
  assert.ok(!('passes' in f) || isPair(f.passes), `${id}: passes`);
  for (const k of ['corners', 'yellows', 'shotsOnTarget', 'totalShots']) assert.ok(!(k in f) || Number.isFinite(f[k]), `${id}: ${k}`);
  for (const k of ['shotsBy', 'xg', 'strength']) assert.ok(isPair(f[k]), `${id}: ${k}`);
  assert.ok(f.odds === null || ['home', 'draw', 'away'].every((k) => Number.isFinite(f.odds[k])), `${id}: odds`);
  assert.ok(f.stats === null || Object.entries(f.stats).every(([k, p]) => ['bigChances', 'xgot', 'touchesInBox'].includes(k) && isPair(p)), `${id}: stats`);
  assert.ok(typeof f.extraTime === 'boolean' && typeof f.shootout === 'boolean');
  assert.ok([null, 'home', 'away'].includes(f.shootoutWinner));
  if ('stakes' in f) assert.ok(f.stakes in STAKES);
  if ('xgSource' in f) assert.ok(['espn', 'fotmob'].includes(f.xgSource), `${id}: xgSource`);
}

test('facts.json: no names or text, only what the scorer needs', () => {
  for (const id of [760516, 401843437, 760512]) {
    const summary = fixture(`football/${id}.json`);
    const f = trimFacts({ ...factsFromSummary(summary), stakes: 'title', xgSource: 'espn', xg: { home: 1, away: 2, shots: [{ min: 3, side: 'home', xg: 0.1 }], bangers: [12], bigMisses: [88] } });
    checkFacts(id, f);
    assert.doesNotMatch(JSON.stringify(f), /England|France|Norway|Viking|Kane|Mbapp|Haaland|shots"/);
  }
});

test('the real docs/data/facts.json is football replays only, names-free', { skip: !existsSync(new URL('../docs/data/facts.json', import.meta.url)) }, () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../docs/data/${f}`, import.meta.url)));
  const ids = new Set(read('events.json').events.filter((e) => e.sport === 'football').map((e) => e.id));
  for (const [id, f] of Object.entries(read('facts.json'))) {
    assert.ok(ids.has(id), `${id} in facts.json is not a football replay`);
    checkFacts(id, f);
  }
});

test('golf schedule cards: when and where, the field by name, nothing about the scores', async () => {
  const { parseLeaderboard } = await import('../docs/golf.js');
  const { golfCard, withSeries } = await import('../src/sources/espn-golf.mjs');
  const { upcomingGolf } = await import('../src/publish.mjs');
  const t = withSeries(parseLeaderboard(fixture('golf/leaderboard-austin-2026-round3.json')));
  const e = upcomingGolf(t, golfCard(t, null, new Date('2026-11-14T17:00Z')));
  checkUpcoming(e);
  // Nothing about positions, scores or the cut: compare with what ESPN had.
  const text = JSON.stringify(e);
  assert.doesNotMatch(text, /T\d{1,3}"|"-\d+"|scoreToPar|CUT|thru/i);
  assert.ok([0, 1, 2, 3].includes(e.heat) && !('outlook' in e), 'live: a heat code, no outlook');
  assert.throws(() => checkUpcoming({ ...e, heat: 2.5 }));
  assert.throws(() => checkUpcoming({ ...e, outlook: 'tight' }), 'an outlook on a live card');
  assert.throws(() => checkUpcoming({ ...e, status: 'upcoming' }), 'a heat on a card that isn\'t live');
  // A weekend tee time would follow the scores (the leaders go out last): never in the card.
  for (const p of t.players) if (p.tees[2]) assert.ok(!text.includes(p.tees[2]) || e.rounds.some((r) => r.first === p.tees[2] || r.last === p.tees[2]), `${p.name}: a weekend tee time`);
  // A field in ESPN's order (by position) would be refused.
  assert.throws(() => checkUpcoming({ ...e, field: [...e.field].reverse() }));
  assert.throws(() => checkUpcoming({ ...e, tees: { [e.field[0]]: ['2026-11-12T13:00Z', '2026-11-13T13:00Z', '2026-11-14T16:00Z'] } }));
  assert.throws(() => checkUpcoming({ ...e, compName: 'Austin Championship playoff' }));
});

test('golf replays: the final round rated, no names, 6 blocks, tips only to hole 7, 10 or 13', async () => {
  const { parseLeaderboard, roundsOf } = await import('../docs/golf.js');
  const { holesFromScoreboard, withSeries } = await import('../src/sources/espn-golf.mjs');
  const { scoreGolf, golfFacts } = await import('../src/scoring/golf.mjs');
  const { publishGolf } = await import('../src/publish.mjs');
  for (const name of ['masters-2025', 'travelers-2026', 'pga-2025', 'open-2025']) {
    const t = withSeries(parseLeaderboard(fixture(`golf/leaderboard-${name}.json`)));
    const holes = holesFromScoreboard(fixture(`golf/holes-${name}.json`).events[0]);
    const scored = scoreGolf(golfFacts(holes, { winner: t.players.find((p) => p.pos === '1')?.name, major: t.major, purse: t.purse }));
    const e = publishGolf({ ...t, rounds: roundsOf(t) }, scored);
    checkEvent(e);
    assert.equal(e.start, roundsOf(t)[3].first, `${name}: starts at the final round's first tee time, not ESPN's end date`);
    for (const p of holes.slice(0, 8)) assert.ok(!JSON.stringify(e).includes(p.name.split(' ').at(-1)), `${name}: ${p.name} on the card`);
    if (name === 'masters-2025') assert.deepEqual(e.services, ['viaplay']);
    // No hole-by-hole scores: rated from the totals, no strip, "limited".
    const limited = publishGolf({ ...t, rounds: roundsOf(t) }, scoreGolf(golfFacts(holes.map((p) => ({ ...p, holes: p.holes.map(() => null) })), {})));
    checkEvent(limited);
    assert.deepEqual([limited.limited, limited.segments], [true, []]);
  }
  assert.throws(() => checkEvent({ ...publishGolf({ id: '1', name: 'X', course: '', rounds: [], end: '2026-01-01T00:00Z' }, { score: 5, segments: [1, 1, 1, 1, 1, 1, 1], advice: { code: 'full' }, reasons: [] }), segments: [1, 1, 1, 1, 1, 1, 1] }), 'a seventh block (a playoff) is refused');
  assert.throws(() => checkEvent(publishGolf({ id: '1', name: 'X', course: '', rounds: [], end: '2026-01-01T00:00Z' }, { score: 5, segments: [1, 1, 1, 1, 1, 1], advice: { code: 'skip', unit: 'hole', ranges: [[1, 15]] }, reasons: [] })), 'a tip into the last six holes is refused');
});

// docs/data/golf.json: golf leaderboards (a spoiler file, fetched by the page only at level 2+, and by
// the push helper). Names, scores to par, holes played, positions, statuses and tee times; nothing else.
export function checkGolfFile(file, upcomingIds = null) {
  for (const [id, entry] of Object.entries(file)) {
    assert.match(id, /^gf-\d+$/);
    if (upcomingIds) assert.ok(upcomingIds.has(id), `${id} in golf.json has no card`);
    assert.deepEqual(Object.keys(entry).sort(), ['round', 't', 'updated']);
    assert.deepEqual(Object.keys(entry.t).sort(), ['cutRound', 'period', 'players', 'state']);
    for (const p of entry.t.players) {
      assert.deepEqual(Object.keys(p).sort(), ['name', 'pos', 'sort', 'status', 'tees', 'thru', 'toPar'], `${id}: player fields`);
      assert.ok(['active', 'done', 'cut', 'wd', 'dq'].includes(p.status), `${id}: status ${p.status}`);
    }
  }
}

test('golf.json: only what levels 2–3 and the push helper need', async () => {
  const { parseLeaderboard } = await import('../docs/golf.js');
  const { golfCard, withSeries, golfFileEntry } = await import('../src/sources/espn-golf.mjs');
  const { upcomingGolf } = await import('../src/publish.mjs');
  const t = withSeries(parseLeaderboard(fixture('golf/leaderboard-austin-2026-round3.json')));
  const card = upcomingGolf(t, golfCard(t, null, new Date('2026-11-14T17:00Z')));
  checkGolfFile({ [card.id]: golfFileEntry(t, card, null, new Date('2026-11-14T17:00Z')) }, new Set([card.id]));
});

test('the real docs/data/golf.json is golf leaderboards for cards on the page', { skip: !existsSync(new URL('../docs/data/golf.json', import.meta.url)) }, () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../docs/data/${f}`, import.meta.url)));
  checkGolfFile(read('golf.json'), new Set(read('events.json').upcoming.filter((e) => e.sport === 'golf').map((e) => e.id)));
});
