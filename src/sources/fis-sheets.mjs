// Cross-country facts from FIS's official PDF result sheets (the "Downloads" on a race page):
// checkpoint times, every sprint heat, and the order at each exchange, which the web page lacks.
//   downloads(html)  -> [{ name, url }] on a race page
//   sheetFacts(rows, discipline) -> the facts for scoreCrossCountry(), or null if the sheet can't be used
//   tour(rows)       -> the Tour de Ski standings after a stage
// Parsing works on pdfRows() output (rows of text cells, src/pdf.mjs). Cells are found by pattern, not by column.

const sec = (s) => s.replace(/^\+/, '').split(':').map(Number).reduce((a, p) => a * 60 + p, 0);
const TIME = /^\d{1,2}(:\d{2}){1,2}\.\d{1,2}$/; // 22:30.8, 1:15:44.8, 2:56.39
const SPLIT_TIME = /^(\d{1,2}:)?\d{1,2}:\d{2}\.\d$|^\d{1,2}\.\d$/;
const GAP = /^\+(\d+:)*\d+\.\d{1,2}$|^0\.00?$/;
const NSA = /^[A-Z]{3}$/;

// "Women 20.0 km Pursuit Classic" etc. from the header rows; also the date line and stage line.
export function header(rows) {
  const head = rows.slice(0, 9).map((r) => r.join(' '));
  const title = head.find((l) => /\b(Sprint|Interval|Mass\s+Start|Pursuit|Skiathlon|Relay)\b/i.test(l)) ?? '';
  return { title: title.replace(/\s+/g, ' '), km: [...title.matchAll(/(\d+(?:\.\d+)?)\s*km/gi)].reduce((a, m) => a + Number(m[1]), 0) || null, tour: head.some((l) => /TOUR DE SKI/i.test(l)), stage: head.map((l) => l.match(/Stage (\d+) of (\d+)/i)).find(Boolean)?.slice(1).map(Number) ?? null };
}

// Distance races (interval start, mass start, skiathlon, pursuit, heat mass start).
// -> { splitsKm: [2.8, 5.1, …], athletes: [{ rank, bib, code, name, nsa, finish, behind, splits: [s, …] | null }] }
// Each athlete is three rows (name row, main row "rank | bib | FIS code | …", club row). Interval sheets put the split
// times on the main row and mass-start sheets on the name row, so: take every time in both rows and sort them
// (cumulative times only grow; the largest is the finish). Ranks at the checkpoints are recomputed from the times.
export function distance(rows) {
  const headAt = rows.findIndex((r) => /^rank$/i.test(r[0]) && r.some((c) => /^bib$/i.test(c)));
  // Checkpoint names can sit on the row above or below "RANK | BIB" ("14.2 km" over "(B2)"). "10km F" / "Free" / "PIT Stop"
  // are durations, not checkpoints; "Classic" / "10km C" in a skiathlon is the time at the ski change (half distance).
  const headCells = headAt < 0 ? [] : rows.slice(Math.max(0, headAt - 1), headAt + 2).flat();
  const splitsKm = headCells.filter((c) => /^\d+(\.\d+)?\s*km(?!\s*F\b)/i.test(c)).map((c) => parseFloat(c));
  if (headCells.some((c) => /^classic$/i.test(c))) splitsKm.push(-1); // place filled in below
  const freeLeg = headCells.some((c) => /^free$|km\s*F$/i.test(c));
  splitsKm.sort((x, y) => x - y);
  const mono = (raw) => { const out = []; for (const c of raw.map((x) => x.replace(/^\*+/, ''))) if (SPLIT_TIME.test(c) && c.includes(':')) { const t = sec(c); if (!out.length || t >= out.at(-1)) out.push(t); } return out; };
  const athletes = [];
  rows.forEach((r, i) => {
    if (!/^(PF\s*)?=?\d+$/.test(r[0] ?? '') || !/^\d+$/.test(r[1] ?? '') || !/^\d{7}$/.test(r[2] ?? '')) return;
    const oneRow = r.findIndex((c, k) => k > 3 && NSA.test(c)) > 0; // Olympic sheets: everything on one row
    const nameRow = oneRow ? r : rows[i - 1] ?? [];
    const nsaAt = nameRow.findIndex((c, k) => k > (oneRow ? 3 : 0) && NSA.test(c));
    if (nsaAt < 0) return;
    const times = (oneRow ? mono(r.slice(nsaAt)) : [...mono(nameRow), ...mono(r)]).sort((a, b) => a - b);
    if (!times.length) return;
    if (freeLeg && times.length === splitsKm.length + 2) times.splice(-2, 1); // a free leg slower than the classic leg isn't caught by the sort
    const behindCell = r.find((c) => GAP.test(c) || c === '0.0') ?? nameRow.find((c) => GAP.test(c));
    const rank = Number(r[0].replace(/\D/g, ''));
    athletes.push({ rank, bib: Number(r[1]), code: r[2], name: oneRow ? r[3] : nameRow[0], nsa: nameRow[nsaAt], finish: times.at(-1), behind: behindCell ? sec(behindCell) : rank === 1 ? 0 : null, splits: splitsKm.length && times.length === splitsKm.length + 1 ? times.slice(0, -1) : null });
  });
  return { splitsKm, athletes };
}

// Sprint final sheet -> [{ rank, bib, name, nsa, qualTime, qualRank, heats: [{ time|gap, place, pf }] }]
// heats has one entry per round skied: quarter-final, semi-final, final. "2:59.65(1)" is a heat winner's time,
// "+0.04(PF2)" a gap to the heat winner, decided by photo finish. Which quarter-final it was is only in the x position.
export function sprint(rows) {
  const out = [];
  let section = null;
  for (const r of rows) {
    if (r.length === 1 && /^(Final|Semifinals?|Quarterfinals?|Qualification)$/i.test(r[0])) { section = r[0].toLowerCase(); continue; }
    if (!/^=?\d+$/.test(r[0] ?? '')) continue;
    const qAt = r.findIndex((c, k) => k > 1 && TIME.test(c));
    const nsaAt = qAt - 1;
    if (qAt < 0 || !NSA.test(r[nsaAt] ?? '')) continue;
    const hasBib = /^\d+$/.test(r[1]);
    const heats = [];
    for (const c of r.slice(qAt + 1)) {
      const m = c.match(/^(\+?[\d:.]+)\s*\((PF)?=?(\d+)\)$/);
      if (m) heats.push({ gap: m[1].startsWith('+') ? sec(m[1]) : 0, time: m[1].startsWith('+') ? null : sec(m[1]), place: Number(m[3]), pf: !!m[2] });
      else if (!/^\(=?\d+\)$/.test(c)) heats.push({ other: c }); // DNF, DSQ, RAL …: kept so the round count stays right
    }
    out.push({ rank: Number(r[0].replace('=', '')), bib: hasBib ? Number(r[1]) : null, name: r[hasBib ? 2 : 1], nsa: r[nsaAt], qualTime: sec(r[qAt]), qualRank: Number((r[qAt + 1] ?? '').replace(/[()=]/g, '')) || null, heats, section });
  }
  return out;
}

// Team sprint final and relay -> [{ rank, bib, nsa, name, time, behind, marks: [{ time, rank }] }]
// marks = the team's time and place at each exchange and at the finish, in race order.
export function teams(rows) {
  const out = [];
  let team = null;
  for (const r of rows) {
    if (/^(Semi-?final|Qualification|Combined results)/i.test(r[0] ?? '') && r.length <= 2 && out.length) break; // only the final (teams that missed it are listed after)
    // Team row: "rank | bib | NOR - NORWAY | time | behind". The bib cell is sometimes missing (Trondheim 2025: "12 | AUT - AUSTRIA"),
    // and teams without a time (lapped, DNF, DSQ) have no rank: they still start a new team, so their legs aren't added to the team above.
    const nameAt = r.findIndex((c) => /^[A-Z]{3} - /.test(c));
    if (nameAt >= 0 && nameAt <= 2 && r.slice(0, nameAt).every((c) => /^(PF\s*)?=?\d+$/.test(c))) {
      const t = r.slice(nameAt + 1).filter((c) => TIME.test(c)); // the Olympics put a qualification time "(rank)" first: the team time is the largest
      const time = t.length && nameAt >= 1 ? Math.max(...t.map(sec)) : null;
      team = { rank: Number((r[0] ?? '').replace(/\D/g, '')), bib: nameAt === 2 ? Number(r[1]) : null, nsa: r[nameAt].slice(0, 3), name: r[nameAt].slice(6), time, legs: [] };
      if (time != null) out.push(team);
      continue;
    }
    if (team && /^\d+-\d/.test(r[0] ?? '')) {
      // drop a leading qualification "time (rank)" pair (Olympic team sprint), then read cells as [time, rank] pairs
      const cells = r.slice(1).filter((c, k, a) => !/^\(=?\d+\)$/.test(c) && !/^\(=?\d+\)$/.test(a[k + 1] ?? ''));
      const pairs = [];
      for (let k = 0; k + 1 < cells.length; k++) if (TIME.test(cells[k]) && /^=?\d+$/.test(cells[k + 1])) pairs.push({ time: sec(cells[k]), rank: Number(cells[k + 1].replace('=', '')), gapNext: cells[k + 2] });
      team.legs.push(pairs);
    }
  }
  for (const t of out) {
    // Team sprint rows: [change, round] x3 per skier -> the team's time at an exchange is every other pair.
    // Relay rows: [leg time, leg rank, leg behind, team time, team rank, team behind] -> the team time is the 2nd pair.
    const relay = t.legs.length >= 3;
    const raw = relay ? t.legs.map((p) => p[1]).filter(Boolean) : t.legs.flatMap((p) => p.filter((_, k) => k % 2 === 0));
    t.marks = raw.sort((a, b) => a.time - b.time).map(({ time, rank }) => ({ time, rank }));
    t.complete = relay ? t.marks.length === t.legs.length : t.marks.length === 6 && t.legs.every((p) => p.length === 6);
    t.legsN = t.legs.length; delete t.legs;
  }
  const best = Math.min(...out.map((t) => t.time));
  for (const t of out) t.behind = t.time - best;
  return out.sort((a, b) => a.rank - b.rank);
}

// "TOUR DE SKI" Standings after a stage -> { stages: n done, rows: [{ rank, code, name?, behind (s), total (s, leader only) }] }
// Rows are split over three lines; the main line is "rank | FIS code | (name) | NSA | total or +gap".
export function tour(rows) {
  const out = [];
  for (const r of rows) {
    if (!/^\d+$/.test(r[0] ?? '') || !/^\d{7}$/.test(r[1] ?? '')) continue;
    // The total (leader) or "+gap" is the cell after the nation. Bonus seconds "[60]" and stage ranks "1." can follow on the same row,
    // and a long name wraps onto the rows above and below, so the name cell may be missing: "4 | 3426849 | NOR | +0:19".
    const nsaAt = r.findIndex((c, k) => k >= 2 && NSA.test(c));
    const cell = r[nsaAt + 1] ?? '';
    if (nsaAt < 0 || !/^(\+(\d+:)*\d+(\.\d)?|(\d+:)+\d+(\.\d)?)$/.test(cell)) continue;
    out.push({ rank: Number(r[0]), code: r[1], behind: cell.startsWith('+') ? sec(cell) : 0 });
  }
  return out;
}

// ---- Facts ----

// The result line (behind the second spoiler warning): "1. Johannes Klaebo (NOR), 2. … +0.4 s".
const proper = (n) => n.replace(/\s+U\d\d$/, '').split(' ').map((w) => (w === w.toUpperCase() && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w)).join(' ');
const podium = (list, digits = 1) => list.slice(0, 3).map(([name, nsa, gap], i) => `${i + 1}. ${proper(name)}${nsa ? ` (${nsa})` : ''}${i && gap != null ? ` +${gap.toFixed(digits)} s` : ''}`).join(', ');
const r1 = (x) => Math.round(x * 10) / 10;
export const kindOf = (discipline) => /team sprint/i.test(discipline) ? 'teamSprint' : /relay/i.test(discipline) ? 'relay' : /sprint/i.test(discipline) ? 'sprint'
  : /heat/i.test(discipline) ? 'heats' : /pursuit/i.test(discipline) ? 'pursuit' : /mass start|skiathlon/i.test(discipline) ? 'mass' : 'interval';

// Distance races. h2h: mass start, skiathlon, pursuit. Clock: interval start, heat mass start.
export function distanceFacts(d, kind, km = null) {
  const rows = d.athletes.filter((a) => a.behind != null).sort((a, b) => a.rank - b.rank || a.behind - b.behind);
  const f = { kind, h2h: kind === 'mass' || kind === 'pursuit', gapP2: rows[1]?.behind ?? null, gapP3: rows[2]?.behind ?? null, gapP4: rows[3]?.behind ?? null,
    within5: rows.filter((a) => a.behind <= 5).length, within15: rows.filter((a) => a.behind <= 15).length, topBibs: rows.slice(0, 3).map((a) => a.bib), checkpoints: 0, result: podium(rows.map((a) => [a.name, a.nsa, a.behind])) };
  // Checkpoints are used only when the whole top 10 has them all.
  const n = d.splitsKm.length;
  if (!n || rows.slice(0, 10).some((a) => !a.splits)) return f;
  const field = rows.filter((a) => a.splits);
  const winner = rows[0];
  f.checkpoints = n;
  const at = Array.from({ length: n }, (_, k) => { const order = [...field].sort((a, b) => a.splits[k] - b.splits[k]); return { order, lead: order[0].splits[k] }; });
  f.leaders = at.map((c) => c.order[0].bib);
  f.leadChanges = [...f.leaders, winner.bib].filter((b, i, l) => i && b !== l[i - 1]).length; // also counts the finish
  f.lastLeaderWon = f.leaders.at(-1) === winner.bib;
  f.winnerGaps = at.map((c, k) => r1(winner.splits[k] - c.lead));
  f.leadGaps = at.map((c, k) => r1(c.order[1].splits[k] - c.lead)); // how far clear the leader was
  f.frontGroup = at.map((c, k) => c.order.filter((a) => a.splits[k] - c.lead <= 5).length); // within 5 s of the lead
  const half = Math.floor(n / 2);
  f.winnerBehindLate = Math.max(0, ...f.winnerGaps.slice(half)); // the winner's biggest gap to the lead from halfway on
  // "Late" facts count only when the last checkpoint is in the last 40 % of the race (or the distance is unknown).
  const kms = d.splitsKm.map((x) => (x < 0 ? km / 2 : x));
  f.lateOk = !km || kms.at(-1) >= 0.6 * km;
  if (km) f.winnerBehindLate = Math.max(0, ...f.winnerGaps.filter((_, k) => kms[k] >= 0.5 * km)); // by distance when it is known
  // Quiet start (for the skip tip): up to this checkpoint (at most 60 % of the distance) nobody was 10 s clear and
  // 10 or more were still within 5 s of the lead. Looks only at the early checkpoints, never at the finish.
  let q = -1;
  for (let k = 0; k < n && km && kms[k] <= 0.6 * km && f.leadGaps[k] < 10 && f.frontGroup[k] >= 10; k++) q = k;
  f.quietShare = q >= 0 ? kms[q] / km : 0; // share of the distance that was quiet
  return f;
}

// Sprint: the final, the seven heats before it, and how the fastest qualifiers did.
export function sprintFacts(rows) {
  const inHeats = rows.filter((r) => r.heats.length);
  const finalists = rows.filter((r) => r.heats.length === 3 && r.heats[2].place != null).sort((a, b) => a.heats[2].place - b.heats[2].place);
  if (finalists.length < 4 || inHeats.length < 20) return null;
  const fg = finalists.map((r) => r.heats[2].gap);
  const f = { kind: 'sprint', gapP2: fg[1], gapP3: fg[2], gapP4: fg[3] ?? null, finalWithin1: fg.filter((g) => g <= 1).length, result: podium(finalists.map((r, i) => [r.name, r.nsa, fg[i]]), 2) };
  // Heats before the final: 5 quarter-finals and 2 semi-finals. A heat is "tight" when its first three were within 0.5 s.
  const cells = inHeats.flatMap((r) => r.heats.slice(0, 2).map((h, round) => ({ ...h, round }))).filter((h) => h.place != null);
  f.tightHeats = cells.filter((h) => h.place === 3 && h.gap <= 0.5).length;
  f.tightQF = cells.filter((h) => h.round === 0 && h.place === 3 && h.gap <= 0.5).length;
  // Upsets: the six fastest in qualification who missed the final, and where the winner qualified.
  f.top6Out = inHeats.filter((r) => r.qualRank <= 6 && r.heats.length < 3).length;
  f.top3OutQF = inHeats.filter((r) => r.qualRank <= 3 && r.heats.length === 1).length;
  f.winnerQual = finalists[0].qualRank;
  return f;
}

// Team sprint and relay: the finish, and the order at every exchange.
export function teamFacts(teams, kind) {
  const t = [...teams].sort((a, b) => a.rank - b.rank);
  const f = { kind, h2h: true, gapP2: t[1] ? r1(t[1].behind) : null, gapP3: t[2] ? r1(t[2].behind) : null, gapP4: t[3] ? r1(t[3].behind) : null, within5: t.filter((x) => x.behind <= 5).length, exchanges: 0, result: podium(t.map((x) => [x.name, null, x.behind])) };
  if (!t.length || t.slice(0, 6).some((x) => !x.complete)) return f;
  const field = t.filter((x) => x.complete);
  const n = field[0].marks.length - 1; // exchanges (the last mark is the finish)
  f.exchanges = n;
  const at = Array.from({ length: n }, (_, k) => { const order = [...field].sort((a, b) => a.marks[k].time - b.marks[k].time); return { order, lead: order[0].marks[k].time }; });
  f.leaders = at.map((c) => c.order[0].nsa + c.order[0].bib);
  f.leadChanges = [...f.leaders, t[0].nsa + t[0].bib].filter((b, i, l) => i && b !== l[i - 1]).length;
  f.lastLeaderWon = f.leaders.at(-1) === t[0].nsa + t[0].bib;
  f.winnerGaps = at.map((c, k) => r1(t[0].marks[k].time - c.lead));
  f.winnerBehindLate = Math.max(0, ...f.winnerGaps.slice(Math.floor(n / 2)));
  // Relay skip tip: legs 1..q were quiet if at each of those exchanges 4 or more teams were within 10 s. Never the last two legs.
  const near = at.map((c, k) => c.order.filter((x) => x.marks[k].time - c.lead <= 10).length);
  let q = 0; while (q < n - 1 && near[q] >= 4) q++;
  f.quietLegs = kind === 'relay' ? q : 0;
  return f;
}

// Tour de Ski overall: the top of the standings after this stage and after the one before.
export function tourFacts(now, before, { stage, lastStage }) {
  if (!now?.length || !before?.length || now[1]?.behind == null || before[1]?.behind == null) return null;
  return { stage, lastStage, gap: now[1].behind, gapBefore: before[1].behind, leaderChanged: before[0].code !== now[0].code };
}

// The Downloads list. The name is read from the cell: the attribute breaks on names with quotes ("TOUR DE SKI" Standings).
export function downloads(html) {
  return [...html.matchAll(/data-link="(https:\/\/assets\.fis-ski\.com\/[^"]+\.pdf)"[\s\S]{0,700}?justify-left">([^<]*)<\/div>/g)]
    .map((m) => ({ url: m[1], name: m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim() }));
}

export function sheetFacts(rows, discipline) {
  const kind = kindOf(discipline);
  if (kind === 'sprint') return sprintFacts(sprint(rows));
  const f = kind === 'teamSprint' || kind === 'relay' ? teamFacts(teams(rows), kind) : distanceFacts(distance(rows), kind, header(rows).km);
  return f.gapP2 == null ? null : f;
}
