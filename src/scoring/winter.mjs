// Winter sports scores (0–10), heat strips and skip advice.
//   Biathlon: facts from factsFromRace() in src/sources/ibu.mjs
//   Alpine and ski jumping: facts from src/sources/fis.mjs
//   Cross-country: facts from src/sources/fis-sheets.mjs
//
// Spoiler rules for the strip: its length only depends on the race type
// (biathlon: one block per shooting plus the finish, or one per relay leg;
// alpine two-run races: one per run), never on what happened. Cross-country
// and one-run alpine races have no strip (too few checkpoints, and a strip by
// start number would hint at a late starter).

import { finalScore, heat, tally, plural, times } from './common.mjs';
import { BIATHLON as B, ALPINE as A, CROSS_COUNTRY as C, SKI_JUMPING as J } from './weights.mjs';

// The bibs of the top 3 as windows of ten, joined when they touch: [4, 9, 42] -> [[1, 10], [41, 50]].
export function bibWindows(bibs = []) {
  const out = [];
  for (const k of [...new Set(bibs.filter((b) => b > 0).map((b) => Math.ceil(b / 10)))].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && last[1] === k * 10 - 10) last[1] = k * 10;
    else out.push([k * 10 - 9, k * 10]);
  }
  return out;
}
// Run 2 of slalom and giant slalom goes in reverse run-1 order (the run-1 leader last),
// so "the last 15 starters" covers everyone who ends in the top 3.
const RUN2_LAST = [10, 15, 20, 30];
const run2Last = (worst) => RUN2_LAST.find((n) => n >= (worst ?? 30)) ?? 30;

const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

export function scoreBiathlon(f) {
  const t = tally();
  t.add(B.base, 'Base');
  const g = f.gapP2;
  const slow = ['IN', 'SI'].includes(f.format) ? 3 : 1; // individual: a miss costs a minute, so the gaps are bigger
  if (g != null) {
    const pts = f.h2h
      ? (g < 1 ? B.photoFinish : g < 3 ? B.closeFinish : g < 8 ? B.fairlyCloseFinish : g < 15 ? B.someFight : 0)
      : (g < 2 * slow ? B.clockUnder2 : g < 5 * slow ? B.clockUnder5 : g < 10 * slow ? B.clockUnder10 : g < 20 * slow ? B.clockUnder20 : 0);
    t.add(pts, `Won by ${g.toFixed(1)} s`);
  }
  if (f.gapP3 != null && f.gapP3 < (f.h2h ? 5 : 10 * slow)) t.add(B.closePodium, `Third place ${f.gapP3.toFixed(1)} s behind`);
  else if (f.h2h && f.gapP3 != null && f.gapP3 - g < 1) t.add(B.podiumFight, `Second place decided by ${close(f.gapP3 - g)}`);
  else if (f.h2h && f.gapP4 != null && f.gapP4 - f.gapP3 < 1) t.add(B.podiumFight, `Third place decided by ${close(f.gapP4 - f.gapP3)}`);
  if (!f.h2h) t.add(f.within30 >= 6 ? B.openRace : f.within30 >= 4 ? B.fairlyOpenRace : 0, `${f.within30} within 30 s of the winner`);
  if (f.h2h && f.within10 >= 4) t.add(B.bigGroup, `${f.within10} ${f.relay ? 'teams' : 'athletes'} within 10 s at the finish`);
  if (f.h2h) {
    t.add(Math.min(B.leadChange * f.leadChanges, B.leadChangesMax), `The lead changed ${times(f.leadChanges)}`);
    if (f.lastShootingLeaderWon === false) t.add(B.lastShootingTwist, f.relay ? 'The leader at the last handover didn\'t win' : 'The leader after the last shooting didn\'t win');
  }
  if (f.winnerStart >= 11) t.add(B.bigComebackPursuit, `Won from ${ordinal(f.winnerStart)} at the start`);
  else if (f.winnerStart >= 6) t.add(B.comebackPursuit, `Won from ${ordinal(f.winnerStart)} at the start`);
  if (f.format === 'MS' && f.winnerWorst >= 8) t.add(B.comebackMassStart, `The winner was ${ordinal(f.winnerWorst)} after one shooting`);
  const lastRange = f.missesByStage.at(-1) ?? 0;
  if (f.h2h && lastRange >= (f.relay ? 3 : 5)) t.add(B.chaosAtRange, f.relay ? `${plural(lastRange, 'penalty loop')} for the top 5 on the last leg` : `${plural(lastRange, 'miss', 'misses')} by the top 10 at the last shooting`);
  if (f.noStrip) t.add({ MS: B.quickMassStart, PU: B.quickPursuit, RL: B.quickRelay, SR: B.quickRelay, SP: B.quickSprint }[f.format] ?? 0, 'Usual for this kind of race (not all details are in yet)');
  const score = finalScore(t.total);

  // Strip: relays one block per leg; others one per shooting, plus the finish.
  const blocks = f.relay ? f.missesByStage.map((m) => m * 1.5) : [...f.missesByStage.map((m) => m * 0.5), 0];
  const route = f.leaders ?? [];
  route.forEach((id, i) => { if (i && id !== route[i - 1]) blocks[i] += 3; });
  const finishPts = t.reasons.find(([, l]) => l.startsWith('Won by'))?.[0] ?? 0;
  blocks[blocks.length - 1] += 2 * finishPts + (f.lastShootingLeaderWon === false ? 3 : 0);
  // A quick score from a news article doesn't know where the action was: no strip (`noStrip`).
  return { score, segments: f.noStrip ? [] : heat(blocks), advice: biathlonAdvice(score, blocks, f), reasons: t.reasons, result: f.result, ...(f.limited ? { limited: true } : {}) };
}

// Head-to-head races: skip quiet early shootings (or relay legs). The last
// shooting, the finish and the last leg are never skipped. Races against the
// clock get "Watch it all" or "Highlights are enough".
export function biathlonAdvice(score, blocks, f) {
  if (score < 3) return { code: 'highlights' };
  if (f.limited) return { code: f.h2h || score >= 5 ? 'full' : 'highlights' }; // who led isn't known: no skip tips
  if (!f.h2h && !f.relay && f.topBibs?.length) return { code: 'watch', unit: 'bib', ranges: bibWindows(f.topBibs) };
  if (score >= 9 || !f.h2h) return { code: score >= 5 ? 'full' : 'highlights' };
  const skippable = f.relay ? blocks.length - 1 : blocks.length - 2; // not the last leg; not the last shooting or the finish
  let k = 0;
  while (k < skippable && blocks[k] < 2) k++;
  if (!k) return { code: 'full' };
  return { code: 'skip', unit: f.relay ? 'leg' : 'stage', ranges: [[1, k]] };
}

export function scoreAlpine(f) {
  const t = tally();
  t.add(A.base, 'Base');
  const g = f.gapP2;
  if (g != null) t.add(g < 0.05 ? A.under005 : g < 0.15 ? A.under015 : g < 0.3 ? A.under030 : g < 0.6 ? A.under060 : 0, `Won by ${g.toFixed(2)} s`);
  if (f.gapP5 != null) t.add(f.gapP5 < 0.5 ? A.tightTop5 : f.gapP5 < 1 ? A.closeTop5 : 0, `Top 5 within ${f.gapP5.toFixed(2)} s`);
  if (f.runs === 2) {
    if (f.winnerRun1 >= 8) t.add(A.bigComeback, `Won from ${ordinal(f.winnerRun1)} after run 1`);
    else if (f.winnerRun1 >= 4) t.add(A.comeback, `Won from ${ordinal(f.winnerRun1)} after run 1`);
    if (f.winnerRun1 > 1 && f.run1LeaderFinish !== 1) t.add(A.leaderLost, `The leader after run 1 finished ${f.run1LeaderFinish ? ordinal(f.run1LeaderFinish) : 'out of the result'}`);
    if (f.bigMover) t.add(A.bigMoverTop10, 'Someone climbed 10 or more places into the top 10');
  } else if (f.lateBibPodium) {
    t.add(A.lateBibPodium, 'A late starter (bib 30+) reached the podium');
  }
  const score = finalScore(t.total);
  // Two-run races: one block per run. Run 2 carries the finish.
  const segments = f.runs === 2 ? heat([f.run1Spread != null ? Math.max(0, 1.5 - f.run1Spread) : 0.5, 1 + (t.total - A.base)]) : [];
  // Which bibs to watch: where the top 3 started. Two-run races also say how many of
  // the last run-2 starters to watch. "Skip run 1" only looks at run 1 (a big spread at the top).
  const skipRun1 = f.runs === 2 && score < 9 && (f.run1Spread ?? 0) > 1;
  const advice = score < 3 ? { code: 'highlights' }
    : f.runs === 2 && f.run1TopBibs ? { code: 'watch', unit: 'run', ranges: skipRun1 ? [] : bibWindows(f.run1TopBibs), last: run2Last(f.run2Last) }
    : f.runs !== 2 && f.topBibs?.length ? { code: 'watch', unit: 'bib', ranges: bibWindows(f.topBibs) }
    : skipRun1 ? { code: 'skip', unit: 'run', ranges: [[1, 1]] }
    : { code: score >= 5 ? 'full' : 'highlights' };
  return { score, segments, advice, reasons: t.reasons, result: f.result };
}

const s1 = (x) => x.toFixed(1);
const close = (x) => (x < 0.05 ? 'a photo finish' : `${s1(x)} s`);

// Cross-country: facts from src/sources/fis-sheets.mjs (or only the finish, from the web page). `tour`: the Tour de Ski overall.
export function scoreCrossCountry(f, tour = f.tour ?? null) {
  const t = tally();
  t.add(C.base, 'Base');
  const g = f.gapP2;
  if (g == null) { /* one finisher, or no times */ } else if (f.kind === 'sprint') {
    const finish = g < 0.15 ? C.sprintPhoto : g < 0.5 ? C.sprintClose : g < 1 ? C.sprintFairlyClose : 0;
    t.add(finish, `The final was won by ${g.toFixed(2)} s`);
    if (f.gapP3 < 1) t.add(C.closePodium, `Third place in the final ${f.gapP3.toFixed(2)} s behind`);
    if (f.finalWithin1 >= 4) t.add(C.groupFinish, `${f.finalWithin1} within 1 s in the final`);
    t.add(Math.min(C.tightHeat * f.tightHeats, C.tightHeatsMax), `${plural(f.tightHeats, 'heat')} before the final had the first three within 0.5 s`);
    if (f.winnerQual >= 10) t.add(C.sprintSurprise, `The winner was only ${ordinal(f.winnerQual)} in the qualification`);
    if (f.top6Out >= 4) t.add(C.favoritesOut, `${f.top6Out} of the six fastest qualifiers missed the final`);
  } else if (f.h2h) {
    const k = f.kind === 'teamSprint' ? [0.5, 1.5, 3] : [0.5, 2, 6]; // team sprint legs are short, so the gaps are smaller
    const finish = g < k[0] ? C.photoFinish : g < k[1] ? C.closeFinish : g < k[2] ? C.fairlyCloseFinish : 0;
    t.add(finish, `Won by ${s1(g)} s`);
    const who = f.kind === 'relay' || f.kind === 'teamSprint' ? 'teams' : '';
    if (f.gapP3 != null && f.gapP3 < 2) t.add(C.closePodium, `Third place ${s1(f.gapP3)} s behind`);
    else if (f.gapP3 != null && f.gapP3 - g < 1) t.add(C.podiumFight, `Second place decided by ${close(f.gapP3 - g)}`);
    else if (f.gapP4 != null && f.gapP4 - f.gapP3 < 1) t.add(C.podiumFight, `Third place decided by ${close(f.gapP4 - f.gapP3)}`);
    t.add(f.within5 >= 6 ? C.bigGroup : f.within5 >= 3 ? C.groupFinish : 0, `${f.within5} ${who} within 5 s at the finish`.replace('  ', ' '));
    const n = f.checkpoints || f.exchanges || 0;
    const late = n && (f.kind === 'relay' || f.kind === 'teamSprint' || f.lateOk) ? f.winnerBehindLate : 0;
    const where = f.kind === 'relay' || f.kind === 'teamSprint' ? 'at an exchange' : 'at a checkpoint';
    if (late >= 30) t.add(C.bigComeback, `The winner was ${Math.round(late)} s behind ${where} in the second half`);
    else if (f.kind === 'pursuit' && f.topBibs?.[0] >= 4) t.add(C.bigComeback, `Won from ${ordinal(f.topBibs[0])} at the start`);
    else if (late >= 10) t.add(C.comeback, `The winner was ${Math.round(late)} s behind ${where} in the second half`);
    else if (f.kind === 'pursuit' && f.topBibs?.[0] >= 2) t.add(C.comeback, `Won from ${ordinal(f.topBibs[0])} at the start`);
    if (f.exchanges && f.kind === 'relay') t.add(Math.min(C.leadChange * f.leadChanges, C.leadChangesMax), `The lead changed ${times(f.leadChanges)} at the exchanges`);
  } else {
    const k = f.kind === 'heats' ? [1, 3, 6, 3] : [3, 8, 15, 10];
    const finish = g < k[0] ? C.clockUnder3 : g < k[1] ? C.clockUnder8 : g < k[2] ? C.clockUnder15 : 0;
    t.add(finish, `Won by ${s1(g)} s`);
    if (f.gapP3 != null && f.gapP3 < k[3]) t.add(C.closePodium, `Third place ${s1(f.gapP3)} s behind`);
    if (f.kind === 'heats') { if (f.within5 >= 5) t.add(C.groupFinish, `${f.within5} within 5 s of the winner`); }
    else {
      if (f.within15 >= 5) t.add(C.groupFinish, `${f.within15} within 15 s of the winner`);
      if (f.checkpoints && f.lateOk) {
        if (!f.lastLeaderWon) t.add(C.comeback, `The winner was ${s1(f.winnerGaps.at(-1))} s behind at the last checkpoint`);
        else if (f.leadGaps.at(-1) < 2) t.add(C.openLate, `The top two were ${s1(f.leadGaps.at(-1))} s apart at the last checkpoint`);
      }
    }
  }
  // From stage 3. Skipped in a pursuit that started on the Tour's own gaps: there the finish order is the overall order,
  // so the lines above already count it (seen as: the gap between first and second is the same in both, within 2 s).
  const sameAsRace = f.kind === 'pursuit' && tour && Math.abs(tour.gap - f.gapP2) <= 2;
  if (tour && tour.stage >= 3 && !sameAsRace) {
    const lines = [];
    const add = (p, l) => { if (p) lines.push([p, l]); };
    if (tour.leaderChanged) add(C.tourLeadChange, 'The Tour de Ski got a new leader');
    const G = tour.gap;
    if (tour.lastStage) add(G < 10 ? C.tourFinalPhoto : G < 30 ? C.tourFinalClose : G < 60 ? C.tourFinalFairlyClose : 0, `The Tour de Ski was won by ${s1(G)} s`);
    else add(G < 10 ? C.tourTight : G < 30 ? C.tourFairlyTight : 0, `The top two of the Tour de Ski were ${Math.round(G)} s apart after this stage`);
    if (!tour.leaderChanged && tour.gapBefore - G >= 20 && G <= tour.gapBefore / 2) add(C.tourChase, `The Tour de Ski leader's margin shrank from ${Math.round(tour.gapBefore)} to ${Math.round(G)} s`);
    // cap the block at tourMax: scale the last line down
    let room = C.tourMax;
    for (const [p, l] of lines) { const q = Math.min(p, room); room -= q; if (q > 0) t.add(Math.round(q * 10) / 10, l); }
  }
  const score = finalScore(t.total);
  return { score, segments: [], advice: crossCountryAdvice(score, f), reasons: t.reasons, result: f.result };
}

// Skip tips. Nothing here looks at who won: only at the score and at how the early part of the race went.
function crossCountryAdvice(score, f) {
  if (score < 3) return { code: 'highlights' };
  if (f.kind === 'interval' && f.topBibs?.length) return { code: 'watch', unit: 'bib', ranges: bibWindows(f.topBibs) };
  if (score >= 9) return { code: 'full' };
  if (f.kind === 'sprint') {
    // Quiet quarter-finals: at most one tight one, and none of the three fastest qualifiers went out there.
    if (f.tightQF <= 1 && !f.top3OutQF) return { code: 'skip', unit: 'quarterfinals', ranges: [[1, 1]] }; // "Start from the semi-finals"
    return { code: score >= 5 ? 'full' : 'highlights' };
  }
  // Mass start and skiathlon, score 5 or more, quiet first part: "Skip the first half" / "Skip the first third"
  if (f.kind === 'mass' && score >= 5 && f.quietShare >= 1 / 3) return { code: 'skip', unit: f.quietShare >= 0.5 ? 'half' : 'third', ranges: [[1, 1]] };
  if (f.kind === 'relay' && score >= 5 && f.quietLegs) return { code: 'skip', unit: 'leg', ranges: [[1, f.quietLegs]] }; // "Start at leg 3"
  return { code: score >= 5 ? 'full' : 'highlights' };
}

// Ski jumping. The final round goes in reverse order (the leader last), like run 2 in slalom.
// The strip is one block per round, and the tip is the same kind whether or not the wind
// stopped the final round: that would be a spoiler too.
export function scoreJumping(f) {
  const t = tally();
  t.add(J.base, 'Base');
  const wide = f.team ? 2 : 1;
  const g = f.gapP2;
  if (g != null) t.add(g < wide ? J.under1 : g < 3 * wide ? J.under3 : g < 6 * wide ? J.under6 : g < 10 * wide ? J.under10 : 0, `Won by ${g.toFixed(1)} points`);
  if (f.gapP3 != null && f.gapP3 < 5 * wide) t.add(J.closePodium, `Third place ${f.gapP3.toFixed(1)} points behind`);
  if (f.spreadBefore != null && f.spreadBefore < 15 * wide) t.add(f.spreadBefore < 8 * wide ? J.tightBefore : J.closeBefore, `Top 5 within ${f.spreadBefore.toFixed(1)} points before the final round`);
  if (f.winnerBefore >= 8) t.add(J.bigComeback, `Won from ${ordinal(f.winnerBefore)} before the final round`);
  else if (f.winnerBefore >= 4) t.add(J.comeback, `Won from ${ordinal(f.winnerBefore)} before the final round`);
  if (f.winnerBefore > 1) t.add(J.leaderLost, `The leader before the final round finished ${ordinal(f.leaderFinish)}`);
  if (f.overall) {
    const o = f.overall;
    t.add(o.final < 5 ? J.overallClose : o.final < 15 ? J.overallFairlyClose : 0, `The Four Hills overall was decided by ${o.final.toFixed(1)} points`);
    if (o.changed) t.add(J.overallChanged, 'The overall leader before the last stop lost the tournament');
  }
  const score = finalScore(t.total);
  const early = f.spreadBefore != null ? Math.max(0, 1.5 - f.spreadBefore / (10 * wide)) : 0.5;
  const segments = heat([...Array(Math.max(1, f.rounds - 1)).fill(early), 1 + (t.total - J.base)]);
  return { score, segments, advice: jumpingAdvice(score, f), reasons: t.reasons, result: f.result };
}

// "Skip round 1" only looks at round 1 (a big spread at the top). Teams and events with more than two rounds have no "last 10".
function jumpingAdvice(score, f) {
  if (score < 3) return { code: 'highlights' };
  const twoRounds = f.rounds === 2;
  const skip = twoRounds && score < 9 && (f.spreadBefore ?? 0) > (f.team ? 40 : 12);
  if (f.team || !twoRounds || score >= 9) return skip ? { code: 'skip', unit: 'round', ranges: [[1, 1]] } : { code: 'full' };
  const last = run2Last(f.finalLast);
  return last === 30 && !skip ? { code: 'full' } : { code: 'watch', unit: 'round', ranges: skip ? [] : [[1, 1]], last };
}
