// ─────────────────────────────────────────────────────────────────────────────
// SCORING WEIGHTS: the points each thing adds to an event's 0–10 score.
//
// How to change one (on github.com):
//   1. Open this file in the repo and click the pencil (✏️ "Edit this file").
//   2. Change a number, keeping the comma at the end of the line.
//   3. Click "Commit changes…". GitHub then re-scores every event with the new
//      weights, and the site updates about 15 minutes later.
//
// Safety net: the tests check every weight is a number from 0 to 5, and that
// known thrillers still beat known dull matches. If a change breaks that, the
// update stops (GitHub emails you), and the site keeps the old scores until
// you change it back. Weights marked "taken off" are subtracted, so keep them
// positive too. Scores above 10 are capped at 10.
// ─────────────────────────────────────────────────────────────────────────────

export const FOOTBALL = {
  // Goals
  goal: 1.2, //               each of the first 4 goals
  extraGoal: 0.6, //          each goal after the 4th
  closeMatch: 1.2, //         if it was within one goal the whole match, stoppage time included (less if only part of it)
  equaliser: 0.8, //          each equaliser
  leadChange: 1.0, //         each time the lead changed hands (up to 3 times)
  comeback: 1.0, //           a team 2 or more goals down got back to within one goal (once per match)
  lateGoal: 0.5, //           each goal from 75' to 85', while the result was still open
  veryLateGoal: 1.0, //       each goal from 85', while the result was still open
  lateDecider: 0.6, //        extra for each goal from 85' that changed the result: an equaliser, or a winner from level (up to 2)
  lateGoalsMax: 2.5, //       at most this much for late goals in total
  lateChance: 0.3, //         each big chance missed from 80' while the result was within one goal (up to 2; needs FotMob)

  // Team strength, from the pre-match betting odds
  teamStrength: 1.0, //       master dial for the upsets below and the odds behind suspense: 0 = ignore team strength, 1 = normal, 2 = double
  upsetWin: 3.0, //           the underdog won (the full amount when the favorite was 50+ points likelier to win)
  upsetDraw: 1.5, //          the underdog got a draw, or took the favorite to penalties (same scale)
  upsetShootout: 2.0, //      the underdog won on penalties (same scale)

  // Suspense, from the win chances minute by minute (the odds before kick-off, the score and the time left)
  suspense: 0.8, //           the result looked open for most of the match (nothing when it was decided early)
  swing: 0.5, //              the goals moved the win chances a lot (the full amount at 150 points in total)

  // Intensity and drama
  chances: 1.25, //           with xG: an open match full of good chances (nothing under 1.5 expected goals in total, the full amount at 4.0)
  directness: 0.5, //         direct play: lots of shots and corners for the passes played (nothing at 2.8 per 100 passes, the full amount at 5)
  endToEnd: 1.0, //           both teams attacking about equally (by shots), not one-way traffic (nothing under 40%, the full amount from 90%)
  bigChances: 0.8, //         with FotMob's stats: lots of big chances, scored or missed (nothing for 3 or fewer in total, the full amount at 9)
  shotQuality: 0.8, //        with FotMob's stats: shots that tested the keeper, by xG on target (nothing under 2.0 xGOT in total, the full amount at 4.5)
  boxTouches: 0.75, //        with FotMob's stats: play in the penalty boxes, by touches in the opposition box (nothing for 40 or fewer, the full amount at 90)
  againstTheRun: 1.0, //      with xG: the winner created the worse chances (half at 1 expected goal less, the full amount at 2)
  shotsOnTarget7: 0.5, //     without xG only: 7–9 shots on target
  shotsOnTarget10: 1.0, //    without xG only: 10 or more shots on target
  manyShots: 0.5, //          without xG only: 30 or more shots in total
  redCard: 0.6, //            each red card (up to 2)
  redCardAhead: 0.3, //       extra for each red card to the team ahead, or to either team when level from 60' (up to 2)
  banger: 0.3, //             each great goal: from outside the box, or an unlikely chance struck so well it went in (up to 2; needs FotMob)
  penalty: 0.3, //            each penalty (up to 2)
  varDisallowed: 0.6, //      each goal ruled out by VAR (up to 2)
  woodwork: 0.4, //           each shot off the post or bar (up to 3)
  manyCorners: 0.3, //        12 or more corners
  manyYellows: 0.3, //        6–8 yellow cards
  lotsOfYellows: 0.6, //      9 or more yellow cards
  extraTime: 1.0, //          went to extra time
  shootout: 1.5, //           decided on penalties

  // What was at stake, from the league table before kick-off (only for matches
  // seen in "Coming up" before they started)
  titleRace: 0.5, //          a title race
  relegationBattle: 0.4, //   a relegation battle
  otherRace: 0.2, //          top-4, top-8, European spots, play-off spots, top of the group, qualifying

  // The four pillars (football 20). Every line above belongs to one: Chances, Tempo, Tension or Drama.
  // Each pillar's points become a score from 0 to 10, and the match score is their weighted average.
  pillarChances: 0.25, //     how much Chances counts in the match score (the four are shares: 0.25 = 25%)
  pillarTempo: 0.25, //       how much Tempo counts
  pillarTension: 0.25, //     how much Tension counts
  pillarDrama: 0.25, //       how much Drama counts
  chancesScale: 1.4, //       Chances points that give a pillar score of about 6.3 out of 10 (twice as many: about 8.6; 10 is never quite reached)
  tempoScale: 0.57, //        the same for Tempo
  tensionScale: 2.1, //       the same for Tension
  dramaScale: 3.8, //         the same for Drama

  // Big match, from the teams' Elo ratings (not the odds): clubs are compared with the rest of
  // their own league, national teams with the whole world
  bigMatch: 0.15, //          two of the strongest teams: the match score ×1.15; an average pair: ×1 (0 = off)
  smallMatch: 0.27, //        two of the weakest teams: the match score ×0.73 (0 = off); a weak pair loses more than a strong pair gains
  leagueLevel: 0.5, //        how much the league's level counts in a club's strength: 0 = clubs only against their own league (the best of Eliteserien = the best of the Premier League), 1 = only the worldwide Elo scale (from 0 to 1)

  // The top end
  curveFrom: 7.7, //          above this, each point counts a bit less than the one before, so scores bend towards 10 and a 10 is almost impossible (lower = stricter; from 0 to 9)
};

export const TENNIS = {
  base: 1.0, //               every match starts with this
  allSets: 3.0, //            went the full distance (3 of 3, or 5 of 5 sets)
  fourSets: 1.5, //           a best-of-5 match that went to four sets
  closeSets: 1.2, //          per close set (a tiebreak or 7-5 counts fully, 6-4 a bit less, 6-1 hardly)
  closeSetsMax: 4.0, //       at most this much for close sets
  tiebreak: 0.8, //           each tiebreak (up to 3)
  decidingTiebreak: 1.0, //   a tiebreak in the final set
  comebackOneSet: 0.5, //     the winner lost the first set
  comebackTwoSets: 1.0, //    the winner lost the first two sets
  quarterfinal: 0.3, //       it's a quarterfinal
  semifinal: 0.5, //          it's a semifinal
  final: 0.8, //              it's the final
};

export const F1 = { // races and sprints (qualifying has no score)
  base: 1.0, //               every race starts with this
  overtakes: 3.0, //          for 60+ clean overtakes on track (fewer give a share of it)
  top5Overtake: 0.1, //       each overtake for a top-5 place
  top5OvertakesMax: 1.5, //   at most this much for top-5 overtakes in total
  frontFight: 0.5, //         each pass for 1st, 2nd or 3rd on track (not at the start)
  frontFightsMax: 2.0, //     at most this much for top-3 passes in total
  safetyCar: 0.7, //          each safety car
  virtualSafetyCar: 0.3, //   each virtual safety car
  redFlag: 1.0, //            each red flag
  neutralisedMax: 2.5, //     at most this much for safety cars and red flags together
  finishUnder1s: 1.5, //      the winner won by less than 1 second
  finishUnder3s: 1.0, //      … by 1–3 seconds
  finishUnder10s: 0.5, //     … by 3–10 seconds
  retirement: 0.2, //         each car that retired
  retirementsMax: 1.0, //     at most this much for retirements in total
  rain: 0.5, //               it rained during the race
  lateFight: 0.5, //          a fight at the front in the last 20% of the race
};

// Biathlon. "Head-to-head" races (pursuit, mass start, relays) are ones where
// the first across the line wins; in the others (sprint, individual) skiers
// start one by one and race the clock.
export const BIATHLON = {
  base: 2.0, //               every race starts with this (biathlon is rarely dull to watch)
  photoFinish: 3.0, //        head-to-head: won by less than 1 s
  closeFinish: 2.2, //        … by 1–3 s
  fairlyCloseFinish: 1.4, //  … by 3–8 s
  someFight: 0.6, //          … by 8–15 s
  // Individual races use three times these limits (6, 15, 30 and 60 s), since each miss costs a minute.
  clockUnder2: 2.5, //        against the clock: won by less than 2 s
  clockUnder5: 1.8, //        … by 2–5 s
  clockUnder10: 1.0, //       … by 5–10 s
  clockUnder20: 0.4, //       … by 10–20 s
  closePodium: 0.8, //        third place close too (5 s head-to-head, 10 s against the clock, 30 s in an individual)
  openRace: 1.2, //           against the clock: 6 or more within 30 s of the winner
  fairlyOpenRace: 0.6, //     … 4–5 within 30 s
  podiumFight: 0.6, //        head-to-head: 2nd or 3rd place decided by less than 1 s, when the podium wasn't close to the winner
  bigGroup: 0.8, //           head-to-head: 4 or more within 10 s at the finish
  leadChange: 0.5, //         each time the lead changed after a shooting (up to 2.5)
  leadChangesMax: 2.5, //     at most this much for lead changes in total
  lastShootingTwist: 1.5, //  the leader after the last shooting (or handover) didn't win
  comebackPursuit: 1.0, //    pursuit won from 6th or further back at the start
  bigComebackPursuit: 1.5, // … from 11th or further back
  comebackMassStart: 0.8, //  mass start won by someone who was 8th or worse after a shooting
  chaosAtRange: 0.6, //       head-to-head: 5+ misses by the top 10 at the last shooting (3+ penalty loops in relays)
  // Quick scores from a news article, which never says who led or how close the rest were: what those
  // usually add, so the score isn't always too low (average of 87 races, 2025–27). Gone with the full result.
  quickMassStart: 2.2,
  quickPursuit: 1.5,
  quickRelay: 1.0,
  quickSprint: 0.5, //        (individual: nothing)
};

// Alpine skiing. Slalom and giant slalom have two runs; downhill and super-G one.
export const ALPINE = {
  base: 2.5, //               every race starts with this
  under005: 3.0, //           won by less than 0.05 s
  under015: 2.3, //           … by 0.05–0.15 s
  under030: 1.6, //           … by 0.15–0.30 s
  under060: 0.8, //           … by 0.30–0.60 s
  tightTop5: 1.2, //          top 5 within 0.5 s
  closeTop5: 0.6, //          … within 1.0 s
  comeback: 1.2, //           two runs: won from 4th or worse after run 1
  bigComeback: 1.8, //        … from 8th or worse
  leaderLost: 1.0, //         two runs: the leader after run 1 didn't win
  lateBibPodium: 0.8, //      one run: someone starting 30th or later reached the podium
  bigMoverTop10: 0.5, //      two runs: someone climbed 10+ places into the top 10
};

// Cross-country skiing, from FIS's result sheets (designed by Fable, tested on 121 races, 2027-01-01).
export const CROSS_COUNTRY = {
  base: 2.5, //               every race starts with this
  photoFinish: 3.0, //        head-to-head (mass start, skiathlon, pursuit, relay, team sprint): won by less than 0.5 s
  //                          team sprint uses 0.5 / 1.5 / 3 s for the three steps (short legs, small gaps)
  closeFinish: 2.2, //        … by 0.5–2 s
  fairlyCloseFinish: 1.2, //  … by 2–6 s
  clockUnder3: 2.5, //        interval start: won by less than 3 s (5 km heats: 1 s)
  clockUnder8: 1.6, //        … by 3–8 s (5 km heats: 1–3 s)
  clockUnder15: 0.8, //       … by 8–15 s (5 km heats: 3–6 s)
  sprintPhoto: 2.5, //        sprint final: won by less than 0.15 s
  sprintClose: 1.6, //        … by 0.15–0.5 s
  sprintFairlyClose: 0.8, //  … by 0.5–1 s
  closePodium: 0.8, //        third place close to the winner: 2 s head-to-head, 10 s interval start, 3 s heats, 1 s sprint final
  podiumFight: 0.6, //        head-to-head, clear winner: 2nd or 3rd place decided by less than 1 s
  bigGroup: 1.2, //           head-to-head: 6 or more within 5 s at the finish
  groupFinish: 0.6, //        … 3–5 within 5 s. Also: sprint final 4+ within 1 s; interval start 5+ within 15 s; heats 5+ within 5 s
  comeback: 1.0, //           the winner came from behind: 10 s or more behind the lead in the second half (head-to-head), not first at the start (pursuit), or behind at the last checkpoint (interval start)
  bigComeback: 1.5, //        … 30 s or more behind in the second half, or 4th or further back at the start of a pursuit
  openLate: 0.6, //           interval start: the top two within 2 s at the last checkpoint
  leadChange: 0.4, //         relay: each time the lead changed at an exchange (or between the last exchange and the finish)
  leadChangesMax: 1.2, //     at most this much for lead changes in total
  tightHeat: 0.2, //          sprint: each quarter-final or semi-final with its first three within 0.5 s
  tightHeatsMax: 1.2, //      at most this much for tight heats
  sprintSurprise: 0.8, //     sprint: the winner was 10th or worse in the qualification
  favoritesOut: 0.5, //       sprint: four or more of the six fastest qualifiers missed the final
  tourLeadChange: 1.2, //     Tour de Ski, from stage 3: a new overall leader after this stage
  tourTight: 0.8, //          Tour de Ski: the top two overall within 10 s after this stage (from stage 3)
  tourFairlyTight: 0.4, //    … within 30 s
  tourChase: 0.6, //          Tour de Ski: the leader kept the lead but lost half of it or more (20 s or more)
  tourFinalPhoto: 2.0, //     Tour de Ski, last stage: the Tour was won by less than 10 s
  tourFinalClose: 1.2, //     … by 10–30 s
  tourFinalFairlyClose: 0.6, // … by 30–60 s
  tourMax: 2.0, //            at most this much for the Tour de Ski overall fight
};

// Ski jumping, in points. Team events have more jumps, so their limits are twice as wide.
export const SKI_JUMPING = {
  base: 2.5, //               every event starts with this
  under1: 3.0, //             won by less than 1 point (about half a metre)
  under3: 2.2, //             … by 1–3 points
  under6: 1.2, //             … by 3–6 points
  under10: 0.6, //            … by 6–10 points
  closePodium: 0.8, //        third place within 5 points of the winner
  tightBefore: 0.9, //        the top 5 within 8 points before the final round
  closeBefore: 0.4, //        … within 15 points
  leaderLost: 1.0, //         the leader before the final round didn't win
  comeback: 1.2, //           won from 4th or worse before the final round
  bigComeback: 1.8, //        … from 8th or worse
  overallClose: 1.5, //       the Four Hills decided by less than 5 points (last stop only)
  overallFairlyClose: 0.8, // … by 5–15 points
  overallChanged: 0.8, //     the overall leader before the last stop lost the tournament
};

// The "Promising" / "Could be quiet" outlook on upcoming football (src/prematch.mjs), from the
// odds before kick-off. A rough guess on purpose: tested on 130 matches, excitement is hard to
// predict. These don't change any score, so editing them doesn't re-score anything.
export const FOOTBALL_OUTLOOK = {
  expectedGoals: 0.4, //      per goal the bookmakers expect above 2.8 (or below: then taken off)
  mismatch: 1.8, //           taken off: times how much likelier the favorite is to win (0–1)
};

// "Excitement so far" on live football cards (tap to reveal; see docs/live.js). It reuses the
// goal, equaliser, card, VAR, woodwork, close-match, stakes and curve weights from FOOTBALL above,
// plus these. Nothing here changes a replay score, so editing them doesn't re-score anything.
export const FOOTBALL_LIVE = {
  // Shots come from ESPN's match stats (about twice the commentary's count, which these were first set for).
  // Refitted 2026-11-17 on 120 replays scored live at 90': mean error 0.62 -> 0.36.
  shotOnTarget: 0.1, //      each shot on target so far
  shotOffTarget: 0.04, //    each shot off target or blocked so far
  typicalMatch: 6.2, //       early on, each pillar is pulled towards this (a typical match: the pillars average about 6.2; from 0 to 9)
  settleMinutes: 45, //       how many minutes of play the "typical match" counts for at kick-off (it fades to nothing at 90'; from 0 to 90)
};

// Golf: how tense a live round is (the "heat" 0–3 on the tournament card at "Golf: how much to reveal"
// level 1 and up; docs/golf.js, heatOf). Worked out by the bot every 5 minutes from ESPN's leaderboard.
// Tuned on real final rounds replayed hole by hole (test/golf.test.mjs): the Masters 2025 and the
// Travelers 2026 (both playoffs) get red hot on the back nine; The Open 2025 (won by 4) stays quiet.
// Nothing here changes a replay score, so editing them doesn't re-score anything.
export const GOLF_LIVE = {
  reachEnd: 2.5, //       a chaser this many shots back counts nothing when neither has holes left…
  reachPerHole: 0.08, //  …and every hole the two of them still have to play adds this many shots of reach
  nextChaser: 0.5, //     the closest chaser counts fully, the next half, the next a quarter …
  lateFrom: 0.3, //       how much the chase counts when the leaders tee off (it grows to 1 at their last hole)
  heat1: 0.2, //          "Something brewing" from this much chase…
  heat2: 0.45, //         …"Heating up" from this much…
  heat3: 0.55, //         …and "Red hot" from this much,
  hotFrom: 0.55, //       but only once the leaders are this far into the round (0.55: about the 10th hole)
};

// Golf: the final round's score on a replay card (src/scoring/golf.mjs). Points added for what
// happened on the last day, judged from the leaderboard after every hole. A runaway gets little more
// than the base; a playoff after a back-nine chase gets close to 10.
export const GOLF = {
  base: 1.2, //               every final round starts with this
  playoff: 2.0, //            level after 72 holes, so a playoff (on top of "less than a shot")
  oneShot: 2.0, //            won by one shot (or a playoff)
  twoShots: 1.2, //           won by two shots
  threeShots: 0.5, //         won by three shots (four or more: nothing)
  inItAtTurn: 0.5, //         each player within 2 shots of the lead after the 9th hole, besides the leader…
  inItAtTurnMax: 1.5, //      …at most this much
  leadChange: 0.4, //         each time a new name reached the top of the leaderboard (alone or level)…
  leadChangesMax: 1.6, //     …at most this much
  tightBackNine: 1.5, //      the lead was a shot or less after every back-nine hole (less for fewer holes)
  comeback: 1.0, //           someone level for the lead at the end started the day 3 shots back…
  comebackPerShot: 0.25, //   …plus this for every shot more…
  comebackMax: 2.0, //        …at most this much
  lateEagle: 0.6, //          each eagle on the last six holes by a player within 3 shots of the lead…
  lateEaglesMax: 1.2, //      …at most this much
  major: 1.0, //              one of the four majors
  bigPurse: 0.5, //           one of the richest events ($20 million or more)
  curveFrom: 5, //            above this, each point counts a bit less ("Higher scores are harder to reach"; from 0 to 9)
  stripLeadChange: 1.5, //    heat strip: a lead change in a block counts like this many birdies
  stripTight: 1.0, //         heat strip: a lead of a shot or less at the end of a block
};
