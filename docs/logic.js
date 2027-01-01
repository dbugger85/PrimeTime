// Pure helpers for the page (no DOM), so they can be unit-tested with node --test.

export const SPORTS = { football: 'Football', tennis: 'Tennis', f1: 'F1', winter: 'Winter', golf: 'Golf' };

export function tierOf(score) {
  if (score == null) return { key: 'unrated', label: 'Not rated' }; // F1 qualifying
  if (score >= 8) return { key: 'must', label: 'Must-watch' };
  if (score >= 6) return { key: 'good', label: 'Good' };
  if (score >= 4) return { key: 'decent', label: 'Decent' };
  return { key: 'skip', label: 'Skip it' };
}

const joinAnd = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

export function adviceText(a) {
  if (a?.code === 'full') return 'Watch it all';
  if (a?.code === 'highlights') return 'Highlights are enough';
  if (a?.code === 'watch') { // winter: the bibs (start numbers) where the top 3 started
    const bibs = joinAnd(a.ranges.map(([x, y]) => `${x}–${y}`));
    if (a.unit === 'bib') return `Watch bibs ${bibs}`;
    if (a.unit === 'round') return `${a.ranges.length ? 'Watch round 1, then' : 'Skip round 1, then watch'} the last ${a.last} jumpers in round 2`;
    const run2 = a.last >= 30 ? 'all of run 2' : `the last ${a.last} in run 2`;
    return a.ranges.length ? `Run 1: bibs ${bibs}, then ${run2}` : `Skip run 1, then watch ${run2}`;
  }
  if (a?.code !== 'skip' || !a.ranges?.length) return '';
  const r = a.ranges;
  if (a.unit === 'set') {
    const sets = r.map(([x, y]) => (x === y ? `${x}` : `${x}–${y}`));
    const many = r.length > 1 || r[0][0] !== r[0][1];
    return `Skip set${many ? 's' : ''} ${joinAnd(sets)}`;
  }
  if (a.unit === 'stage') return `Start after shooting ${r[0][1]}`; // biathlon: never the last shooting or the finish
  if (a.unit === 'leg') return `Start at leg ${r[0][1] + 1}`; // relays: never the last leg
  if (a.unit === 'run') return 'Skip run 1'; // alpine: run 2 decides it
  if (a.unit === 'round') return 'Skip round 1'; // ski jumping
  if (a.unit === 'quarterfinals') return 'Start from the semi-finals'; // cross-country sprints
  if (a.unit === 'third' || a.unit === 'half') return `Skip the first ${a.unit}`; // cross-country mass starts
  if (a.unit === 'hole') return `Start at hole ${r[0][1] + 1}`; // golf: hole 7, 10 or 13, never later
  if (a.unit === 'lap') {
    return `Watch the start, then skip laps ${joinAnd(r.map(([x, y]) => `${x}–${y}`))}`;
  }
  // Minutes. A window from kick-off reads better as "Start at …".
  const parts = [];
  let rest = r;
  if (r[0][0] === 0) {
    parts.push(r[0][1] === 45 ? 'Skip the first half' : `Start at ${r[0][1]}'`);
    rest = r.slice(1);
  }
  if (rest.length) {
    const skips = `skip ${joinAnd(rest.map(([x, y]) => `${x}'–${y}'`))}`;
    parts.push(parts.length ? `then ${skips}` : skips[0].toUpperCase() + skips.slice(1));
  }
  return parts.join(', ');
}

// Football skip windows as percentages of 90 minutes, for shading the strip.
export function skipShades(e) {
  if (e.sport !== 'football' || e.advice?.code !== 'skip') return [];
  return e.advice.ranges.map(([x, y]) => ({ left: (x / 90) * 100, width: ((y - x) / 90) * 100 }));
}

const LATE_ROUNDS = {
  r3: ['Round 3', 'Round 4', 'Group Stage', 'Quarterfinal', 'Semifinal', 'Final'], // ATP Finals: the group stage is all top 8
  qf: ['Quarterfinal', 'Semifinal', 'Final'],
};

// Filters shared by both views: sport, services, competition, tennis round and draw.
function matchesCommon(e, prefs) {
  if (prefs.sport !== 'all' && e.sport !== prefs.sport) return false;
  if (prefs.services?.length && !e.services.some((s) => prefs.services.includes(s))) return false;
  if (prefs.comp && prefs.comp !== 'all' && e.compName !== prefs.comp) return false;
  if (!followsLeague(e, prefs)) return false;
  if (e.sport === 'f1' && prefs.sport === 'f1' && prefs.f1Session) { // only shows on the F1 tab
    if (f1Kind(e) !== prefs.f1Session) return false;
  }
  if (e.sport === 'winter' && prefs.sport === 'winter' && prefs.gender && e.gender !== prefs.gender) return false;
  if (e.sport === 'tennis' && prefs.sport === 'tennis') { // these settings only show on the Tennis tab
    if (prefs.round && LATE_ROUNDS[prefs.round] && !LATE_ROUNDS[prefs.round].includes(e.round)) return false;
    if (prefs.draw === 'men' && !/^men/i.test(e.draw)) return false;
    if (prefs.draw === 'women' && !/^women/i.test(e.draw)) return false;
  }
  return true;
}

// "My competitions" (prefs.leagues, ESPN keys like 'eng.1'): football from the other competitions
// is hidden. None picked means all. A favorite team's matches always show.
export function followsLeague(e, prefs) {
  if (e.sport !== 'football' || !prefs.leagues?.length || prefs.leagues.includes(e.comp)) return true;
  return isFavorite(e, prefs.favs, 'replays');
}

// The football competitions in the order "My competitions" lists them. Keys the page
// doesn't know yet go at the end of the group "Other", so a new competition still shows.
const LEAGUE_GROUPS = [
  ['Leagues', ['eng.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1', 'nor.1', 'eng.2']],
  ['European cups', ['uefa.champions', 'uefa.europa', 'uefa.europa.conf']],
  ['National teams', ['uefa.nations', 'fifa.worldq.uefa', 'uefa.euroq', 'fifa.world', 'uefa.euro']],
];
// events -> [{ name: 'Leagues', comps: [{ key, name }] }], only competitions in the data.
export function leagueGroups(events) {
  const names = new Map(events.filter((e) => e.sport === 'football' && e.comp).map((e) => [e.comp, e.compName]));
  const known = new Set(LEAGUE_GROUPS.flatMap(([, keys]) => keys));
  const other = [...names.keys()].filter((k) => !known.has(k)).sort();
  return [...LEAGUE_GROUPS, ['Other', other]]
    .map(([name, keys]) => ({ name, comps: keys.filter((k) => names.has(k)).map((key) => ({ key, name: names.get(key) })) }))
    .filter((g) => g.comps.length);
}

// favs: { teams: [], players: [], f1: false, winter: ['biathlon:women', …] }.
// Tennis players only count under "Coming up/ongoing": in replays, seeing a player's
// later-round match would tell you they won the earlier ones. F1 is followed as
// a whole, since every driver races. Winter sports are followed per sport and
// gender (athletes would spoil: start lists show who qualified); mixed races
// count for anyone following that sport.
export const winterKey = (e) => `${e.comp}:${e.gender}`;
export function isFavorite(e, favs, view) {
  if (!favs) return false;
  if (e.sport === 'football') return e.teams.some((t) => favs.teams.includes(t));
  if (e.sport === 'winter') return (favs.winter ?? []).some((k) => k === winterKey(e) || (e.gender === 'mixed' && k.startsWith(`${e.comp}:`)));
  if (e.sport === 'tennis') return view === 'upcoming' && e.players.some((p) => favs.players.includes(p));
  // Golf: a tournament whose field has a golfer you follow. The field is public and frozen at the first
  // tee shot, so this says nothing about the scores. Replays have no names, so never there.
  if (e.sport === 'golf') return view === 'upcoming' && (e.field ?? []).some((p) => favs.players.includes(p));
  return e.sport === 'f1' && favs.f1;
}

export const favCount = (favs) => (favs ? favs.teams.length + favs.players.length + (favs.winter?.length ?? 0) + (favs.f1 ? 1 : 0) : 0);

// "biathlon:women" -> "Biathlon (women)".
const WINTER_NAMES = { biathlon: 'Biathlon', alpine: 'Alpine', 'cross-country': 'Cross-country', 'ski-jumping': 'Ski jumping' };
export const winterLabel = (key) => { const [comp, g] = key.split(':'); return `${WINTER_NAMES[comp] ?? comp} (${g})`; };

// Adds the name if it's missing, removes it if it's there. kind: 'teams' | 'players' | 'winter'.
export function toggleFav(favs, kind, name) {
  favs = { ...favs, [kind]: favs[kind] ?? [] };
  const list = favs[kind].includes(name) ? favs[kind].filter((x) => x !== name) : [...favs[kind], name].sort((a, b) => a.localeCompare(b));
  return { ...favs, [kind]: list };
}

// Every team and player in the data, and each winter sport and gender, for the favorites search box.
export function favNames(lists) {
  const teams = new Set();
  const players = new Set();
  const winter = new Set();
  for (const e of lists.flat()) {
    for (const t of e.teams ?? []) teams.add(t);
    for (const p of e.players ?? []) players.add(p);
    for (const p of e.field ?? []) players.add(p); // golf
    if (e.sport === 'winter' && e.gender !== 'mixed') winter.add(winterKey(e));
  }
  return [
    ...[...teams].map((name) => ({ kind: 'teams', name })),
    ...[...players].map((name) => ({ kind: 'players', name })),
    ...[...winter].map((name) => ({ kind: 'winter', name, label: winterLabel(name) })),
  ];
}

// "bodo" finds "Bodø" and "zidane" finds "Zidané": case and accents are ignored.
// ø, æ, ł and ß don't split into letter + accent, so they're swapped by hand.
const LETTERS = { ø: 'o', æ: 'ae', ł: 'l', đ: 'd', ß: 'ss' };
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øæłđß]/g, (c) => LETTERS[c]);

// Up to `max` names containing the text, names starting with it first, leaving out current favorites.
export function searchNames(names, query, favs, max = 8) {
  const q = fold(query.trim());
  if (!q) return [];
  return names
    .filter((n) => !(favs[n.kind] ?? []).includes(n.name))
    .map((n) => {
      const f = fold(n.label ?? n.name);
      const at = f.indexOf(q);
      const word = f.split(/[\s-]+/).some((w) => w.startsWith(q));
      return { ...n, rank: at === 0 ? 0 : word ? 1 : at > 0 ? 2 : -1 };
    })
    .filter((n) => n.rank >= 0)
    .sort((a, b) => a.rank - b.rank || (a.label ?? a.name).localeCompare(b.label ?? b.name))
    .slice(0, max)
    .map(({ kind, name, label }) => (label ? { kind, name, label } : { kind, name }));
}

// The favorite whose name is exactly what was typed ("Lille" while "Lillestrom" is still suggested), or null.
export function followedMatch(names, query, favs) {
  const q = fold(query.trim());
  const hit = q && names.find((n) => (favs[n.kind] ?? []).includes(n.name) && fold(n.label ?? n.name) === q);
  return hit ? hit.label ?? hit.name : null;
}

// Upcoming and live events, soonest first (live ones on top).
export function filterUpcoming(list, prefs) {
  return list
    .filter((e) => matchesCommon(e, prefs))
    .filter((e) => !prefs.favsOnly || isFavorite(e, prefs.favs, 'upcoming'))
    .sort((a, b) => (b.status === 'live') - (a.status === 'live') || Date.parse(a.start) - Date.parse(b.start));
}

// "Today", "Tomorrow" or e.g. "Sat 4 Oct", in Norwegian time.
export function dayLabel(iso, now = new Date()) {
  const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' }).format(d); // YYYY-MM-DD
  const d = new Date(iso);
  if (day(d) === day(now)) return 'Today';
  // Tomorrow's date from today's noon, so a 23- or 25-hour day (the clock change) can't skip or repeat a day.
  if (day(d) === day(new Date(Date.parse(`${day(now)}T12:00:00Z`) + 864e5))) return 'Tomorrow';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

// A biathlon race whose day isn't known yet (`timeTbc`, see src/publish.mjs): the stage's dates,
// "24–29 Nov" or "31 Dec–3 Jan", in place of a day heading and on the card.
export function stageDays(e) {
  const fmt = (iso, month) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', ...(month ? { month: 'short' } : {}) }).format(new Date(iso));
  const first = e.start.slice(0, 10), last = e.until;
  if (!last || last === first) return fmt(first, true);
  return first.slice(0, 7) === last.slice(0, 7) ? `${fmt(first)}–${fmt(last, true)}` : `${fmt(first, true)}–${fmt(last, true)}`;
}
// The day heading in "Coming up".
// A FIS race can have its day but not its time yet (`until` is then the same day): an ordinary day heading.
export const dayKnown = (e) => e.until === e.start.slice(0, 10);
export const upcomingDay = (e, now = new Date()) => (e.status === 'live' ? 'Live now' : e.timeTbc && !dayKnown(e) ? `${stageDays(e)} · day not set yet` : dayLabel(e.start, now));

// prefs: { sport, services[], leagues[], comp, days, minScore, sort, round, draw, hideWatched, favsOnly, favs }
export function filterEvents(events, prefs, watched = new Set(), now = Date.now()) {
  const list = events.filter((e) => {
    if (!matchesCommon(e, prefs)) return false;
    if (prefs.days && now - Date.parse(e.start) > prefs.days * 864e5) return false;
    if (prefs.minScore && e.score < prefs.minScore) return false;
    if (prefs.hideWatched && watched.has(e.id)) return false;
    if (prefs.favsOnly && !isFavorite(e, prefs.favs, 'replays')) return false;
    return true;
  });
  const newest = (a, b) => Date.parse(b.start) - Date.parse(a.start); // the sources write times in different formats
  return prefs.sort === 'score' ? list.sort((a, b) => b.score - a.score || newest(a, b)) : list.sort(newest);
}

// prefs.hideTennis / prefs.hideFootball. A race name gives nothing away, so F1 is never hidden.
export function namesHidden(event, prefs) {
  if (event.sport === 'tennis') return prefs.hideTennis;
  if (event.sport === 'football') return prefs.hideFootball;
  return false;
}

// Older saved settings had one "names" choice; turn it into the two switches.
export function migratePrefs(p) {
  const out = { ...p };
  if ('names' in out) {
    out.hideTennis ??= out.names !== 'show';
    out.hideFootball ??= out.names === 'all';
    delete out.names;
  }
  return out;
}

// Football is kept for 30 days, so "last year" only makes sense for the other sports.
const PERIODS = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 400, label: 'Last year' },
];
export const periodOptions = (sport) => (sport === 'football' ? PERIODS.slice(0, 2) : PERIODS);

const count = (list, key) => {
  const m = new Map();
  for (const e of list) for (const k of [].concat(key(e))) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
};

// Counts for the dynamic filters. Each count ignores its own filter, so it tells
// you what you'd get by picking that option (like on a shopping site).
export function facets(pool, prefs, view, watched = new Set(), now = Date.now()) {
  const run = (p) => (view === 'upcoming' ? filterUpcoming(pool, p) : filterEvents(pool, p, watched, now));
  const withComp = run({ ...prefs, comp: 'all' });
  const comps = ['football', 'tennis', 'winter'].includes(prefs.sport)
    ? [...count(withComp, (e) => e.compName)].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n)
    : [];
  const services = [...count(run({ ...prefs, services: [] }), (e) => e.services)].map(([id, n]) => ({ id, n }));
  const rated = view === 'upcoming' ? [] : run({ ...prefs, minScore: 0 });
  const minCounts = Object.fromEntries([0, 4, 6, 8].map((t) => [t, rated.filter((e) => e.score >= t).length]));
  return { comps, services, minCounts };
}

// How many filters differ from the defaults (shown on "More filters/settings").
export function activeFilters(prefs, view) {
  let n = 0;
  if (prefs.comp && prefs.comp !== 'all') n++;
  if (view === 'replays') {
    if (prefs.days !== 30) n++;
    if (prefs.minScore) n++;
    if (prefs.sort !== 'date') n++;
    if (prefs.hideWatched) n++;
  }
  if (prefs.sport === 'tennis') {
    if (prefs.round) n++;
    if (prefs.draw) n++;
  }
  if (prefs.sport === 'f1' && prefs.f1Session) n++;
  if (prefs.sport === 'winter' && prefs.gender) n++;
  return n;
}

// F1 sessions: Grand Prix races have no session field.
const F1_SESSION_NAMES = { race: 'Race', qualifying: 'Qualifying', sprint: 'Sprint', 'sprint-qualifying': 'Sprint qualifying' };
export const f1SessionName = (e) => F1_SESSION_NAMES[e.session ?? 'race'];
// The "Sessions" filter: races, qualifying, or sprint weekends' extras (the sprint and its qualifying).
const f1Kind = (e) => (e.session === 'sprint' || e.session === 'sprint-qualifying' ? 'sprint' : e.session ?? 'race');

export function titleOf(event) {
  if (event.sport === 'football') return event.teams.join(' – ');
  if (event.sport === 'tennis') return event.players.join(' vs ');
  if (event.sport === 'winter') return event.race;
  if (event.sport === 'golf') return event.compName;
  return event.session ? `${event.compName} ${f1SessionName(event).toLowerCase()}` : event.compName;
}

export function subtitleOf(event) {
  if (event.sport === 'football') return event.compName;
  if (event.sport === 'tennis') return `${event.compName} · ${event.draw} · ${event.round}`;
  if (event.sport === 'winter') return `${event.series} · ${event.place}`; // the sport is on the line above
  if (event.sport === 'golf') return [event.comp === 'golf.major' ? 'Major' : 'PGA Tour', 'Final round', event.course].filter(Boolean).join(' · ');
  return `Formula 1 · ${f1SessionName(event)} · ${event.circuit}`;
}

// Pre-match hints for football (worked out before kick-off, see src/prematch.mjs):
// what's at stake, and on upcoming matches a forecast from the odds. One quiet line.
export const STAKES_LABELS = {
  title: 'Title race', relegation: 'Relegation battle', top4: 'Top-4 race', top8: 'Top-8 race',
  europe: 'European spots', playoff: 'Play-off spots', promotion: 'Promotion race', group: 'Top of the group', qualify: 'Qualifying race',
};
const FORECAST_TEXT = { even: 'looks even on paper', lively: 'could be lively', 'one-sided': 'looks one-sided' };
const OUTLOOK_TEXT = { promising: 'promising', quiet: 'could be quiet' }; // replaces the forecast words when there is one
export function prematchLine(event) {
  const guess = OUTLOOK_TEXT[event.outlook] ?? FORECAST_TEXT[event.forecast];
  const line = [STAKES_LABELS[event.stakes], guess].filter(Boolean).join(' · ');
  return line && line[0].toUpperCase() + line.slice(1);
}

// File name for a team's calendar feed: "Bodø/Glimt" -> "bodo-glimt" (docs/cal/bodo-glimt.ics).
export function teamSlug(name) {
  return name.toLowerCase()
    .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // å -> a, é -> e …
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'team';
}

// "Show win chances": the chances from the odds before kick-off, upcoming football only.
//   "Win chance: Brann 45% · draw 27% · Viking 28%"
export function chancesLine(event) {
  const c = event.chances;
  if (event.sport !== 'football' || !Array.isArray(c) || c.length !== 3) return '';
  return `Win chance: ${event.teams[0]} ${c[0]}% · draw ${c[1]}% · ${event.teams[1]} ${c[2]}%`;
}

export function hiddenTitleOf(event) {
  return event.sport === 'tennis' ? 'Players hidden' : 'Teams hidden';
}

// The lines shown by "Why this score?": [points, label] pairs, biggest first, except the
// lines worked out from all the others, which come last in the order they were applied:
// the big-match factor (×1.15), then the curve at the top.
const LAST = (label) => (/^Higher scores are harder to reach|^Points above \d+ count less/.test(label) ? 2 : /^(Big match|Slightly (above|below)-average teams|Two weaker teams)\b.* \(×\d/.test(label) ? 1 : 0);
export function reasonLines(reasons) {
  const lines = [...reasons].sort((a, b) => LAST(a[1]) - LAST(b[1]) || Math.abs(b[0]) - Math.abs(a[0]))
    .map(([pts, label]) => ({ pts: `${pts > 0 ? '+' : ''}${pts.toFixed(1)}`, label, negative: pts < 0 }));
  const sum = Math.round(reasons.reduce((a, [p]) => a + p, 0) * 10) / 10;
  const note = sum > 10 ? `Adds up to ${sum.toFixed(1)}, capped at 10` : sum < 0 ? 'Adds up to below 0, so it counts as 0' : '';
  return { lines, note };
}

// Football reasons carry a third item, their group. Since football 20 they come as: for each pillar a
// heading [score 0–10, key, 'pillar'] and its lines [points, label, key] (adding up to the pillar's
// score), then [match score, label, 'average'] (the weighted average of the pillars), then the
// occasion lines [points, label, 'occasion']. Returns the groups to show:
//   { kind: 'pillar' | 'average' | 'occasion' | 'final', label, total, lines }
// `labels`: { chances: 'Chances', …, occasion: 'The occasion' }; `shares`: { chances: 0.2, … } (the
// weights that scored it), shown after each pillar's name. Football 19 reasons (pillars added up, no
// average) are grouped without weights; anything older gives null (the flat list).
const PILLAR_ORDER = ['chances', 'tempo', 'tension', 'drama'];
const fmt1 = (x, sign = true) => `${sign && x > 0 ? '+' : ''}${x.toFixed(1)}`;
export function reasonGroups(reasons, labels, shares = null) {
  if (!reasons.length || !reasons.every((r) => typeof r[2] === 'string')) return null;
  const average = reasons.find((r) => r[2] === 'average');
  const groups = [];
  if (average) {
    for (const [score, key] of reasons.filter((r) => r[2] === 'pillar')) {
      const pct = shares?.[key] != null ? ` (${Math.round(100 * shares[key])}%)` : '';
      groups.push({ kind: 'pillar', label: `${labels[key] ?? key}${pct}`, total: fmt1(score, false), lines: reasonLines(reasons.filter((r) => r[2] === key)).lines });
    }
    groups.push({ kind: 'average', label: 'Match score: the weighted average', total: fmt1(average[0], false), lines: [] });
    const occ = reasons.filter((r) => r[2] === 'occasion');
    if (occ.length) groups.push({ kind: 'occasion', label: labels.occasion ?? 'The occasion', total: '', lines: reasonLines(occ).lines });
    const final = reasons.find((r) => r[2] === 'final')?.[0] ?? Math.min(10, Math.max(0, Math.round((average[0] + occ.reduce((a, [p]) => a + p, 0)) * 10) / 10));
    groups.push({ kind: 'final', label: 'Final score', total: fmt1(final, false), lines: [] });
    return groups;
  }
  for (const key of [...PILLAR_ORDER, 'occasion']) {
    const mine = reasons.filter((r) => (key === 'occasion' ? !PILLAR_ORDER.includes(r[2]) : r[2] === key));
    if (!mine.length) continue;
    const total = Math.round(mine.reduce((a, [p]) => a + p, 0) * 10) / 10;
    groups.push({ kind: key === 'occasion' ? 'occasion' : 'pillar', label: labels[key] ?? key, total: fmt1(total), lines: reasonLines(mine).lines });
  }
  return groups;
}

// "Share my settings": the settings travel inside the link itself (after the #, which
// browsers never send to a server), so there are no accounts and nothing is stored anywhere.
// Only "watched" marks for events from the last `days` days go along, to keep the link short.
export function encodeSettings(prefs, watched, events, now = Date.now(), days = 30) {
  const recent = new Set(events.filter((e) => now - Date.parse(e.start) <= days * 864e5).map((e) => e.id));
  const { view, ...rest } = prefs; // which tab you're on isn't a setting
  const json = JSON.stringify({ p: rest, w: [...watched].filter((id) => recent.has(id)) });
  const bin = String.fromCharCode(...new TextEncoder().encode(json)); // btoa only takes Latin-1, names can be Bodø
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The other way round. Keeps only known settings of the right type, so a broken or
// edited link can't break the page. Returns null if it can't be read at all.
export function decodeSettings(code, defaults) {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    const p = {};
    for (const [k, v] of Object.entries(data.p ?? {})) {
      if (k === 'view' || !(k in defaults) || typeof v !== typeof defaults[k] || Array.isArray(v) !== Array.isArray(defaults[k])) continue;
      p[k] = v;
    }
    const strings = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
    if (p.services) p.services = strings(p.services);
    if (p.leagues) p.leagues = strings(p.leagues);
    if (p.favs) p.favs = { teams: strings(p.favs.teams), players: strings(p.favs.players), f1: p.favs.f1 === true, winter: strings(p.favs.winter) };
    return { prefs: p, watched: strings(data.w) };
  } catch {
    return null;
  }
}

// ── Team view (football) ─────────────────────────────────────────────────────
// A team's page: its matches in every competition, found by teamSlug() so a one-off
// spelling ("VIKING FK") still counts. The address is "#team=viking-fk" (no result in it).
export const teamHash = (slug) => `#team=${slug}`;
// The competitions with a league table (the leagues, UEFA's league phases, Nations League and
// qualifier groups). The bot publishes these to docs/data/standings.json (src/standings.mjs).
export const TABLE_COMPS = new Set(['eng.1', 'nor.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1', 'eng.2',
  'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'uefa.nations', 'uefa.euroq', 'fifa.worldq.uefa']);
export function teamFromHash(hash) {
  return /^#team=([a-z0-9-]+)$/.exec(hash ?? '')?.[1] ?? null;
}

// events, upcoming -> { slug, name, nation, replays (newest first), upcoming (live first, then soonest),
// comps: [{ key, name }] in the order of "My competitions" }, or null when the team isn't in the data.
export function teamMatches(events, upcoming, slug) {
  const mine = (e) => e.sport === 'football' && e.teams?.some((t) => teamSlug(t) === slug);
  const replays = events.filter(mine).sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const soon = upcoming.filter(mine).sort((a, b) => (b.status === 'live') - (a.status === 'live') || Date.parse(a.start) - Date.parse(b.start));
  const all = [...soon, ...replays];
  if (!all.length) return null;
  // The spelling used most; on a tie, the one on the most recent match.
  const spellings = new Map();
  for (const e of [...all].sort((a, b) => Date.parse(b.start) - Date.parse(a.start))) {
    const t = e.teams.find((x) => teamSlug(x) === slug);
    spellings.set(t, (spellings.get(t) ?? 0) + 1);
  }
  const name = [...spellings].reduce((best, s) => (s[1] > best[1] ? s : best))[0];
  const comps = leagueGroups(all).flatMap((g) => g.comps);
  const nationComps = LEAGUE_GROUPS.find(([g]) => g === 'National teams')[1];
  return { slug, name, nation: comps.every((c) => nationComps.includes(c.key)), replays, upcoming: soon, comps };
}

// The tables to show for a team: for each of its competitions with a table, the group it's in.
// standings: docs/data/standings.json. -> [{ key, compName, season, updated, group, groups (how many), team }]
export function teamTables(standings, comps, name) {
  const slug = teamSlug(name);
  const out = [];
  for (const c of comps) {
    const s = standings?.[c.key];
    for (const g of s?.groups ?? []) {
      const row = g.rows.find((r) => r.team === name) ?? g.rows.find((r) => teamSlug(r.team) === slug);
      if (row) { out.push({ key: c.key, compName: c.name, season: s.season, updated: s.updated, group: g, groups: s.groups.length, team: row.team }); break; }
    }
  }
  return out;
}
