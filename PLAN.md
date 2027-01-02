# PrimeTime plan and decisions (2026-09-26)

Planned with Fable, then built with Opus.

## Why the first attempt (branch `old-nextjs`) never worked
- It ran on mock data unless a football-data.org key was set, and the free tier of that API has no minute-by-minute events.
- It scored matches live when you clicked, calling rate-limited APIs through a Next.js server that was never deployed. The repo was private, so free GitHub Pages wasn't possible.
- Results were sent to the browser, and texts like "late goals" leaked outcomes.
- Some rights data was wrong, and there were no tests.

## Approach
A static site on GitHub Pages, fed by a scheduled GitHub Action that fetches free data (ESPN, OpenF1), scores it with fixed formulas (no AI), and publishes one spoiler-free `events.json`.

## Owner's decisions
1. The repo is **public**, so free Pages hosting works.
2. Relying on ESPN's unofficial API is **OK**.
3. Skip tips may hint "quiet until X". **OK**, with a toggle to hide them.
4. Where rights are unclear (La Liga), **show both services**.
5. Tennis scored from set scores only is **good enough**.
6. **Competitions:** the Premier League, Champions League, Nations League, European (EURO and World Cup) qualifiers, EURO, World Cup, Eliteserien, the tennis Grand Slams and F1. (La Liga, Bundesliga, Serie A, Ligue 1, the Championship, the Europa League and the Conference League were added on 2026-10-15.)
7. **Country:** Norway.

## Build phases
0. Repo reset, Pages and the scheduled workflow. ✅
1. Football end to end. ✅
2. F1. ✅
3. Tennis. ✅
4. Installable app (home-screen icon; no offline mode, by the owner's choice). ✅
5. Favorites (2026-09-29): follow teams and tennis players, or F1 as a whole, and filter to them. Tennis favorites only filter "Coming up" (spoilers). ✅
6. "Share my settings" link to move settings to another device, with no accounts (2026-09-29). ✅
7. Team strength from betting odds in football scores; all weights in `src/scoring/weights.mjs`, editable on GitHub (2026-09-29). ✅
8. F1 qualifying, and underdog shocks score higher (2026-09-29). ✅
9. F1 sprints and sprint qualifying (2026-09-29). ✅
10. Later ideas: a few preset "scoring styles" users can pick (worked out at build time, so no spoilers); Norwegian UI text, more leagues (La Liga etc.), upcoming fixtures, per-event rights overrides.

## Winter sports plan (2026-09-29)

**Scope:** biathlon, cross-country and alpine skiing, men and women. The competitions are the World Cup (including the Tour de Ski), the World Championships and the Olympics. Snowboard, freestyle, ski jumping and Nordic combined are left out for now (owner's choice).

**Data:**
- Biathlon: the IBU results API (biathlonresults.com/modules/sportapi/api). It has times, gaps, misses per shooting and split times, and it works.
- Cross-country and alpine: the fis-ski.com results pages (HTML, unofficial). Final times work. Split times from FIS live timing still have to be checked.

**Owner's decisions:**
1. The competitions: World Cup, Tour de Ski, World Championships and Olympics.
2. One "Winter" tab, with chips for Biathlon, Cross-country and Alpine, plus a Men/Women/Mixed filter.
3. Favorites follow a sport or discipline (★ Biathlon, ★ Alpine women), not athletes. Start lists and qualifying would spoil earlier results.

**Spoiler rules to keep:**
- No athlete names on cards. Pursuit start order, mass start fields and the alpine run-2 order all give away earlier results.
- Strips have a fixed length per race type.
- Tips never skip the last shooting or the finish.
- Alpine speed events only get "Watch it all" or "Highlights".

**Phases:**
0. Check FIS split times and the Norwegian rights (NRK, TV 2, Viaplay, HBO Max/Eurosport). ✅ FIS has no split times; rights are in norway.json.
1. Biathlon. ✅
2. Alpine. ✅
3. Cross-country. ✅ No sprints: FIS gives no times for sprint finals.

The alpine season starts in Sölden in late October. Each sport keeps about a year of races. The owner will name some remembered thrillers and duds to check the scores against.

## Later decisions (2026-10-01)
- **Line-ups:** from ESPN, not X. Shown on upcoming, live and replay cards behind a button, each bench behind its own button. Substitutions only behind the "Show the result" warning.
- **Pre-match hints:** a forecast from the odds ("looks even on paper", "could be lively", "looks one-sided", no question mark) on upcoming matches only, and what's at stake from the table before kick-off, also kept on replays. Publishing the 3-level forecast code is OK; raw odds stay private.
- **Stakes score bonus:** yes, small (title 0.5, relegation 0.4, other races 0.2).
- **Calendar:** per-team subscription feeds linked from My favorites, no per-card button.

## Later decisions (2026-10-09): big matches, a non-linear score, Elo and win chances
- **Big matches score higher** (football 16): all points are multiplied by ×0.8 (two of the weakest teams) to ×1.2 (two of the strongest), from Elo ratings. **Clubs are rated against their own league** (the best of Eliteserien counts like the best of the PL); **national teams on the world scale**. Research (TV-audience studies of the PL and CL) found team quality draws viewers more than an even match, so the mean of the two teams' strengths is used.
- **Non-linear top:** a smooth curve above 5 replaces "points above 7 count less". **A 10 is practically never given**; the best thrillers land around 9.3–9.6.
- **Ratings:** Club Elo for clubs, eloratings.net for national teams, **refreshed once a week** (not every build). Club Elo was down on 2026-10-09, so a saved copy from January 2025 is used until it answers; the bot switches by itself.
- **"Show Elo ratings"** setting, **off by default**: the latest number in brackets after each team name, the same on every card (so two cards can't reveal a result).
- **"Show win chances"** setting, **off by default**: "Win chance: Arsenal 69% · draw 19% · Leeds United 12%" from the odds, Coming up only, frozen at kick-off. This replaces "raw odds stay private" for the percentages only; the odds themselves stay private.
- Fable reviewed the plan before the build and the code after it.

## Later decisions (2026-10-10): live clock and excitement so far
- **Live cards** show when the event started and how far in it is: the match minute for football, the time since the start for F1 and winter, and only "listed 14:00" for tennis (the owner agreed: ESPN's tennis times are the court's slot, and a set number would spoil).
- **"Excitement so far"** on live football: **tap to reveal**, and a **pace** (how much has happened per minute, scaled up to a full match), not "as if it ended now". Nothing before 15', "early and rough" before 30'. Fable tuned the starting weights against the test matches (the owner's choice).
- **Fresher updates:** the page asks ESPN itself while a live match is on screen: the minute once a minute, and the match details when "Excitement so far" is open, worked out on the phone (the owner chose this, "version 2"). The bot's number every 5 minutes is the fallback ("version 1"). The bot's own rhythm stays at 5 minutes (Fable advised against more Pages deploys).
- **Extra time:** fine that a live "105'" or "Pens" shows a knockout match was level after 90.
- The "Coming up" tab is now **"Coming up/ongoing"**.

## Later decisions (2026-10-10): football 17
- **FotMob's match stats join the score:** touches in the opposition box, big chances and xG on target (xGOT), as team totals, so they change the score but not the strip or the skip tips. Optional like xG. **Big chances missed get nothing extra** (keep it simple; FotMob's "Big chances" already includes them).
- **One-sided matches are punished about half as much:** `blowout` 1.5 → 0.75, the "already 2+ up" cuts 0.35/0.14 → 0.25/0.1 (Chelsea 5–1 Bournemouth 5.0 → 6.1). Routs like Croatia 0–7 England rising to about 7.6 is fine.
- **Two weak teams lose more than two strong ones gain:** ×0.6 for the weakest pair (`smallMatch` 0.4), ×1.25 for the strongest (`bigMatch` 0.25). Kazakhstan 2–2 Faroe Islands 8.0 → 6.9.
- **The league's level counts half** (`leagueLevel` 0.5): a club's strength is half its rank in its own league and half the worldwide Club Elo scale. This replaces the 2026-10-09 "clubs against their own league" rule, because on current Elo Manchester United–Tottenham was a below-average PL pair and could not beat that day's Eliteserien matches otherwise (7.5 → 7.8; Rosenborg–Sandefjord 8.0 → 7.3). National teams stay on the world scale.
- **Club Elo seed:** the API is still down; the ranking page saved by web.archive.org on 2026-09-27 replaces the January 2025 copy. Clubs under its 1500 cutoff are ordered by points per game from the table.
- Fable back-tested on the 149 matches of the last 30 days (mean 5.96 → 5.91, 9+ share 2% → 3%, no 10s) and the tests were updated on purpose where the owner's choices moved known matches.
- **Same evening, after seeing the numbers:** scores felt too high overall, and Man Utd 1–1 Tottenham (great: end to end, a 90th-minute equaliser) too low. Added "end to end" (both teams attacking about equally, by shots) and "a goal from 85' that changed the result"; the owner then asked for chances (xG, big chances, xG on target, box touches) to weigh more and the late equaliser less, and chose "in between" (lateDecider 0.6). Overall level "clearly lower" (curveFrom 2.5): about 1 in 10 matches gets 8+.

## Later decisions (2026-10-10): look and small changes
- **Glass look** like ProQuiz, **on by default**, with a "Glass look" switch under More filters/settings for people who don't like it. The original, smaller corner rounding stays. No em dashes in the page's text.
- **Labels:** "More filters/settings" and "Add favorites to calendar".
- **"Why this score?"** has no underline, and a ✕ in the panel's top-right corner hides the spoilers again.
- **Install card** made like the Substitutor app's: icon, "Install the app", an Install button and a ✕ that hides it for good.

## Custom scoring plan (2026-10-11, built the same day as football 18)
Fable's plan, with the owner's choices. Football only. Advanced users tune the score on their own phone; everyone else keeps the bot's scores.

**Owner's decisions**
- **10 sliders**, each Off (×0) to Double (×2), Normal = the bot's scoring. **Steps of 0.2** (11 positions; the owner wanted something between quarters and tenths). Labels show "Off", "Normal", "Double", otherwise "×1.2" and so on. The sliders are greyed out until "Use my own scoring" is on.
  1. Goals (goal, extraGoal) 2. Tight match and swings (closeMatch, equaliser, leadChange) 3. Late drama (lateGoal, veryLateGoal, lateDecider, lateGoalsMax, extraTime, shootout) 4. Chances and intensity (chances, bigChances, shotQuality, boxTouches, endToEnd, againstTheRun, shotsOnTarget7/10, manyShots, manyCorners) 5. Cards, penalties and VAR (redCard, penalty, varDisallowed, woodwork, manyYellows, lotsOfYellows) 6. One-sided matches, taken off (alreadyDecided, nearlyDecided, blowout, dullGoalless; shares capped at 1) 7. Upsets and team strength (teamStrength, the master dial) 8. Big match (bigMatch, smallMatch; smallMatch capped at 1) 9. What's at stake (titleRace, relegationBattle, otherRace) 10. Top end, Strict to Generous (sets curveFrom directly, 0 to 9 in steps of 0.5; default = weights.js). leagueLevel stays the bot's (used before the facts are saved). A test checks every football weight belongs to a slider.
- **League boost:** per football competition, **−2 to +2 points** in half-point steps, added just before the curve (so a 10 stays almost impossible), clamped 0–10, shown as its own line in "Why this score?".
- **Spoilers:** allowed, with **one warning** when switching it on. The facts file is downloaded only after the user agrees; events.json stays as spoiler-free as today.
- **"Why this score?"** shows the user's own breakdown while custom scoring is on.
- Re-scored cards get a dashed outline on the badge, "yours", and "standard score 6.4" on the grey line. Sorting, minimum rating and counts use the custom scores. Skip tips and the heat strip stay the bot's. Settings live in `pt-prefs` (browser only), travel with "Share my settings", and "Reset filters" doesn't touch them; "Reset to standard" resets sliders and boosts.

**Changed the same day:** the sliders became **absolute, in points on one 0 to 7 scale** (how much each part typically adds when it happens), instead of 0× to 2× each with "standard" in the middle for all: the owner pointed out the parts aren't equally big. The standard marks sit at the measured values.

**Added the same day (owner's requests)**
- **Default shown on the sliders:** each slider has a small tick and the word "standard" at the bot's setting (Normal, or the curveFrom value from weights.js for Top end). In calibration mode each slider also lists the weights it moves, with standard and yours (e.g. "goal 1.2 → 1.44").
- **Live matches too:** "Excitement so far" (already worked out on the phone in `docs/live.js`) uses the tweaked weights: Goals, Tight match, Cards/VAR, One-sided, Stakes and Top end map straight onto the live weights, Chances and intensity scales `shotOnTarget`/`shotOffTarget`, Big match scales the published factor (`1 + (factor − 1) × slider`; exact, since the factor is linear in bigMatch/smallMatch), and the league boost is added before the curve. Late drama and Upsets have no live part (upsets would give away who leads). When the page falls back to the bot's live number, it shows that standard number without the "yours" marker.
- **Calibration mode** (a separate switch in the Custom scoring panel, works with or without custom scoring): after a clear spoiler warning, **every card shows its result** (replays: the final score from results.json; live: the current score from ESPN), and each replay gets a "Facts and calculation" expander:
  - **Facts:** goals with minute, side and running score; xG, big chances, xGOT, box touches, shots per team; cards, penalties, VAR, woodwork, corners; pre-match win chances; team strength; what was at stake.
  - **Calculation:** every scoring line with its slider, the weight used (standard and yours), the points, the running total, then the big-match factor, the league boost, the curve, and the final score next to the standard score. This needs `tally.add` to record each line's weight key (an optional third argument), which also helps the tests.
  - It loads facts.json, results.json and reasons.json in one go after the warning. Switching it off hides everything again (and on reload it starts off, so the page never opens full of results by surprise).

**Build order (technical)**
1. **Shared scoring code, no visible change:** move `src/scoring/weights.mjs` to `docs/weights.js` (old file becomes `export * from '../../docs/weights.js'`), and the pure helpers, `STAKES` and `scoreFootball(f, W = FOOTBALL, { boost, boostLabel })` to `docs/scoring.js` (imports only weights.js and live.js). `common.mjs` keeps `fingerprint`/`SCORING_VERSIONS` (node:crypto) and re-exports the helpers. `stamp()` must cache-bust every `docs/*.js` import. Check: football version still `17.c0368165`.
2. **Facts file** (built with full precision instead of rounding, so the page's score always equals the bot's): `trimFacts(f)` whitelist in `src/publish.mjs` (goal minutes and sides, odds, reds, pens, disallowed, woodwork, corners, yellows, shot counts, shotsBy, extraTime, shootout(Winner), stakes, xg home/away, stats, strength; no names, no result, no shot arrays; about 750 bytes a match, ~25 KB gzipped). `store.mjs` reads/writes `docs/data/facts.json`, pruned to current events; build.mjs and live.mjs pass the facts to `saver` (also switch live.mjs to `fotmobFor` so live-scored matches get the FotMob stats). Add the file to the workflow's `git add`. Bump football to 18 to back-fill 30 days (one or two full builds). Spoiler test: allowed keys and shapes, no team or player names.
3. **The page:** `applyTweaks`, `cleanTweaks` (also used by `decodeSettings`/import), `recompute()` + `viewEvents()` in app.js, lazy `ensureFacts()`, re-render on slider release only, a `<details id="tuning">` panel, markers, status line "140 of 149 matches re-scored". Tests: browser scorer equals bot score and reasons for every event with facts; applyTweaks/boost/clean unit tests; e2e (no facts.json request before consent, marker, Goals Off changes the score, boost line, Best first sorted, reset, reload keeps it), screenshots.
4. Live "Excitement so far" with the sliders and boost; calibration mode (warning, results on cards, facts and calculation expander; e2e: nothing fetched before the warning, screenshots).
5. CLAUDE.md section; later idea: presets.

## Later decisions (2026-10-14): football 19, four pillars
A friend proposed "Primetime Plus" (four pillars with fixed weights, 30/25/25/20, a sigmoid and a 6.8 blowout cap), then a Norwegian "MEI" version with xG. Fable reviewed both and back-tested them on 151 matches: good concept, but goals counted three times, pillars that saturate, too generous (30% at 8+), no team strength (Kazakhstan 2–2 Faroe Islands 9.6), fouls penalties that hit most matches, and a red-card penalty that would have punished Man Utd 1–1 Spurs.

**Owner's decisions**
- Pillars **Chances, Tempo, Tension, Drama**, with the existing lines sorted into them; big match, stakes, boosts and the curve are "the occasion".
- Pillar sliders are **relative weights from 0 to 3, continuous** (2.1 allowed), not points, and **must not change the expected average**: the mix is evened out to the same average and spread.
- New lines: suspense and swing from the odds (closeMatch lowered), a red-card bonus for the team ahead (never a penalty), directness (no fouls penalty), stoppage time, and from MEI: great goals ("bangers") and big chances missed late while it was close.
- Rejected: the 6.8 cap, the friend's sigmoid, fouls/offsides penalties, ball speed, pressing and effective playing time (no free data).
- Pillar values only in "Why this score?" (grouped, with subtotals) and calibration mode, never on cards.
- Presets: Standard, Goals and drama, Chances and tempo, Nail-biters.
- The detailed sliders are re-grouped under each pillar in an "Advanced" section (saved sliders reset once). Each pillar has a description, folded behind an ⓘ to keep the panel short.
- Keep the level: mean about 5.8, about 1 in 10 matches at 8+ (curveFrom 2.5 → 2.0 did it).
- Live "Excitement so far" follows the pillars too (suspense, swing and the red-card bonus live; great goals, late big chances and directness need FotMob, so replays only).

## Later decisions (2026-10-14, evening): football 20, pillar scores
The owner wanted "Why this score?" to be intuitive: each pillar as a score from 0 to 10, its weight in brackets, its lines below, combined into one score by a weighting. Football 19 only added points, so the formula changed to match (option B, chosen over a display-only change).
- Each pillar gets a 0–10 score with a soft ceiling; the match score is their weighted average; then the occasion (stakes, big match, boost, a gentle top-end curve).
- Constants fitted so scores stay in line with football 19 (the owner's condition): RMSE 0.26 on 152 matches, same level.
- Pillar sliders show each pillar's share in percent and start at the standard weights, not at 1 (the owner).
- The fit gave Drama 47%; the owner found that too much and chose **25% each** (no need to match historic scores).
- Pillars keep a common average of about 6.2 (option C), not 5.0: with 5.0 the scores would have dropped to an average of 4.7 with 8+ only 2%.
- A comeback line under Tension (France 4–6 England after 0–4).

## Later decisions (2026-10-14, late): football 21 and a settings clean-up
- The owner felt Drama and Tension overlapped and LASK 3–6 Liverpool (6.8) was too low. Found double counting: one-sided cuts in Drama on top of a low Tension, the favourite/underdog goal adjustments on top of the swing line, "evenly matched" on top of suspense, the dull 0–0 cut on top of low Chances. All removed; weights stay 25% each.
- Settings: one "Filters and settings" panel (My services, Filters and display, Custom scoring). A Standard button resets all custom scoring; the mix presets were removed (the owner). Goals stay under Drama (Chances is the quality of the opportunities, scored or not).
- Each slider's "standard" mark resets that slider; the Advanced groups are framed boxes; the Top end slider moves in tenths (standard 7.7).

## Later decisions (2026-10-15): more leagues and "My competitions"
- **Seven competitions added** (the owner): La Liga, Bundesliga, Serie A, Ligue 1, the Championship, the Europa League and the Conference League. The owner wrote "League One"; read as Ligue 1 (the French top flight), not English League One. The new ones fill in the last 30 days over the next few full builds.
- **Rights in Norway** (researched 2026-10-15): La Liga on TV 2 Play; Bundesliga, Ligue 1, the Championship, the Europa League and the Conference League on Viaplay; Serie A on **VG+ Sport** (confirmed by the owner; a new service in the list). Viaplay and TV 2 shared some of these matches in 2025/26; no renewal was found, so only the rights holder is shown.
- **What's at stake:** La Liga and Serie A like the Premier League; Bundesliga and Ligue 1 with 16th in a relegation play-off; the Championship gets a new "Promotion race" label (top 2 go up, 3–6 play off); the Europa and Conference League tables like the Champions League.
- No direct "▶ play this match" links for the new competitions yet (they go to the service's front page).
- **"My competitions"** (the owner: with so many leagues, choosing them should be easier than the chip row under the sport picker): a section in Filters and settings with every football competition as a chip, grouped Leagues / European cups / National teams. None picked means all. Football from the others is hidden on every tab, but a favorite team's matches always show. It folds up (closed by default, remembered), showing "all" or "3 of 15" while closed. The chip row under the sport picker stays, and only offers the followed competitions.
- **Suggestions** (the owner): a "Suggest an idea" button in the footer opens a GitHub issue form (needs a GitHub account; a no-account form via a small free helper service can come later if people use it), plus a link to the code on GitHub. The owner reads a suggestion and comments `@claude` on the good ones; Claude (on the owner's subscription) makes the change on a branch and links a pull request; the owner merges. Only the owner can start Claude, because suggestions are written by strangers.
- **OBOS-ligaen:** ESPN lists it ("nor.2") but has no matches or table. NIFS (`api.nifs.no`, free JSON: tournament 6, matches with goal/card minutes, team shots, corners and chances, tables; no odds or xG) could be a source. The owner chose **not now** (2026-10-15).
- **Footer:** "✓ 100% free · No ads · No tracking · No account" at the top (the owner), and the texts sit beside the Share and Suggest buttons to save space.


## Later decisions (2026-11-10): Team view
Planned with Fable before building; the owner chose the defaults.
- **Tap a team name** on any football card to open its page (`#team=…` in the address, so Back works and the link can be shared): its matches in every competition, coming up and replays, as the usual cards. The filters don't apply there; the display settings do. It covers what the site keeps: the last 30 days and the next 14 (a full season would make the data several times bigger).
- **League tables behind a ⚠⚠ warning**, this visit only, per team: the full table of each league or group the team plays in (leagues, UEFA league phases, Nations League and qualifier groups; not EURO/World Cup groups for now), its own row highlighted, columns # Team P W D L GD Pts, ESPN's legend (Champions League, relegation …). No up/down arrows: they'd hint at the last result.
- **Fresh tables** (the owner asked why not more often than every 3 hours): the full build refreshes all tables, and after a match ends the live check re-fetches just that league's table every 5 minutes until it shows the match (ESPN lags behind full-time), giving up after 3 hours. Built by the bot into its own spoiler file, not fetched by the phone from ESPN.

## Golf plan (2026-11-14): guidance during the tournament
Planned with Fable (two rounds); the owner rejected "one card, rated after it's over" as the main idea: golf should tell you **when to watch while it's on**, taking your favorite players into account, with a setting for how much to reveal. The owner's answers:
- **Scope:** PGA Tour official individual stroke-play events plus the four majors (about 40 a year), from ESPN (`golf/pga/scoreboard`, hole-by-hole by round, `?dates=` ranges work; `site.web.api.espn.com/apis/site/v2/sports/golf/leaderboard?league=pga&event=<id>` for tee times in real UTC, positions, cut, `major`, purse). Leave out team events, the Presidents Cup, Q-School and unofficial events. DP World Tour not now (ESPN had round totals only, no holes, in the one event checked).
- **Rights:** PGA Tour on HBO Max (to 2030); the Masters and the US Open on Viaplay; the PGA Championship and The Open unconfirmed, so **show both HBO Max and Viaplay** until checked (like Austrian alpine races).
- **One tournament card all week** in "Coming up/ongoing", always about today's round: round, first and last tee time, "the last group reaches the back nine about 21:50" (last tee time plus about 2 h 10). Round-4 tee times only exist once round 3 is over, so before then the card shows the day only.
- **"Golf: how much to reveal"** (`prefs.golfSpoilers`, golf only):
  - **0, schedule only:** rounds, tee windows, the back-nine time, the field.
  - **1, how tense it is, no names or positions (the default for new visitors):** before a round an outlook code from the state after the last one ("Tight at the top: tune in for the back nine"); live a heat level 0–3 ("Quiet so far", "Heating up now: several players still in it"). Rounds 1–2 capped low; the heat mustn't drop a level within 15 minutes.
  - **2, also my favorites, in plain words (the owner's choice, not positions):** "in contention" (within 3 shots or top 5), "playing the weekend", "near the cut line", "missed the cut", weekend tee times.
  - **3, everything:** positions ("★ Hovland T3, 2 shots back, through 12") and a leaderboard panel (top 10 plus favorites).
  - Levels 2 and 3 show a warning once and are then remembered (like custom scoring); "Share my settings" brings it capped at 1. Above your level, a "⚠⚠ Leaderboard" button with a per-visit warning, like the league tables.
- **The outlook and heat codes go in `events.json`** (the owner: yes, like football's live number); they never name anyone. Names and positions never go in `events.json`: at levels 2–3 the page asks ESPN itself (CORS allowed, about 21 KB gzipped) once a minute while a golf card is visible, with shared maths in a new `docs/golf.js` used by page and bot (like `docs/live.js`), and a bot-made spoiler file `docs/data/golf.json` as a fallback and for pushes.
- **Favorites:** golfers go in `favs.players` (a `golfers` list in `events.json` feeds the search). "★ Viktor Hovland tees off 14:10" and round 1–2 tee times show **at every level** (the field is public before Thursday); the field is frozen at the first tee shot so no name disappears at the cut. Weekend tee times are level 2.
- **Replay rating** of the final round, no names: playoff, margin after 72 holes, players in it on the back nine, lead changes, comebacks, late eagles, `major` / big purse. Heat strip always 6 blocks (playoff folded into the last); skip tips in holes for the last group, only "start at hole 7/10/13", never the last 6 holes, never depending on who won. Scored by the full build only, so a playoff doesn't show as a late result.
- **Notifications, explicit wording (the owner's choice):** "Round 3 is starting", "The last group is reaching the back nine", "The RSM Classic: tight at the top, good time to tune in", "Hovland is in contention" (the last one only for phones at level 2+). The push helper will store a favorite player per phone for that.
- **Build all five pieces** (the owner): schedule cards, tension, favorites and leaderboard, the replay rating, notifications. Fix the known e2e failure first so the new e2e steps run.
- **ESPN traps** found in the real data: the scoreboard's tee times have the wrong time zone (use the leaderboard's ISO `teeTime`); `score` includes playoff holes (sum rounds 1–4 for the margin); Monday playoffs move `endDate` and add a phantom `period: 402`; `STATUS_PLAY_COMPLETE` (between rounds) also says `completed: true`, only `STATUS_FINAL` means over; placeholder start times `T04:00Z` with `timeValid: false`.

## Later decisions (2026-12-09): xG from ESPN after FotMob closed
The owner noticed every card said "limited info: no xG". FotMob had answered `401 Unauthorized` to scripts since 2026-12-01 (every match from 1 to 8 December was scored from shot counts).
- **Don't get around FotMob's lock** (like IBU in November): it's treated as closed on purpose. FotMob stays as a fallback in case it opens again.
- **xG from ESPN's core API** (the owner: "Build it!"): the same free, keyless ESPN data PrimeTime already uses, with Opta's xG per shot and per team, xG on target, big chances missed and box touches. Back-tested on 52 November matches against FotMob: scores moved 0.01 on average, at most 0.1. Big chances = missed big chances plus goals of 0.15 xG or more (fits FotMob's totals best).
- **Accepted:** Eliteserien and most national-team matches have no xG on ESPN, so they stay "limited info: no xG" (Eliteserien's season was over by then). Rejected: Understat (top 5 leagues only), Sofascore and other sites that block scripts.
- **Catch-up:** the matches since 30 November were re-scored once with xG (89 of 97; the 8 left are Eliteserien). Pushed and live the same day.
- **The e2e "no numbers in the hints" check** now allows the digit in "Top-4 race" and "Top-8 race" (the Champions League label tripped it); it still catches odds and percentages.

## Ski jumping (2027-01-01, built)

Owner's decisions: add ski jumping as a fourth winter sport, and keep Nordic combined out. Men, women and mixed; individual and team events; World Cup with the Four Hills Tournament and ski flying, World Championships and Olympics. Qualifying is left out.

The score is in points: the winning margin, a close third place, a tight top 5 before the final round, and turnarounds in the final round. The last stop of the Four Hills gets a bonus when the overall was close or changed hands. Weights tested on 100 events from two seasons. How it works: CLAUDE.md, "Winter sports".

Found along the way: NRK links had stopped matching this season, because NRK no longer puts the date in the title. Fixed for all winter sports.

## Cross-country and biathlon scoring (2027-01-01, designed by Fable)

The owner wants every cross-country race included, and asked Fable for better scoring. FIS's PDF result sheets turned out to have the times the web pages lack, so sprints, team sprints, relays and heat mass starts are now scored, and distance races also count comebacks from the checkpoints. The Tour de Ski's overall fight counts from stage 3. Biathlon only got wider limits for individuals and points for a fight for 2nd or 3rd. Weights and reasons: `CROSS_COUNTRY` and `BIATHLON` in weights.mjs, and CLAUDE.md, "Winter sports".

Biathlon results come from biathlon.com.ua since 2027-01-01, with German Wikipedia as backup (IBU closed its sheets). The live check looks every 5 minutes after a race. Open: see in `state.biathlonSeen` after Pokljuka (2–3 January 2027) how fast biathlon.com.ua publishes.

## Later decisions (2027-01-01): biathlon sources, the quick check and ATP rights

- **Biathlon sources** (the owner): biathlon.com.ua first, because it may be reused with a link (keep the links in the footer and the docs), then German Wikipedia (top 10 only, so "limited info"). Rejected: snow-online.de, whose terms forbid reuse. It would need their permission, and is the next thing to try if biathlon.com.ua is slow.
- **The 5-minute biathlon check** (the owner said yes): the site shows no publish times, so PrimeTime measures them itself while it looks for results. A result is scored only when two looks in a row agree, so standings posted during a race are never scored. Rehearsed on the Le Grand-Bornand men's mass start: 7.1, the same as the full build.
- **ATP tennis on VG+ Sport from 2027** (the owner said yes): VG bought the rights for three years. Matches from before 2027 keep TV 2 Play. VG gave no exact end date, so "to the end of 2029" is our reading.

Still to check:
1. After Pokljuka (relays 2 January, sprints 3 January 2027): the scores, that biathlon.com.ua gets new results, and how fast (`state.biathlonSeen`).
2. After the first days of Indian Wells (3–14 March 2027): whether VG offers full ATP matches afterwards. If not, decide what finished ATP matches should show. Also whether ATP needs the VG+ Sport subscription, and whether VG shows every match (its article doesn't say).

## Later decisions (2027-01-02): quick biathlon scores

- **Quick score from news articles** (the owner said yes): on the first race day biathlon.com.ua had an article with the top 6 long before its result page. The app now scores from the article, marked "limited info", and replaces it when the full result is out.
- **No strip on a quick score**: the articles don't say where in the race things happened.
- **A typical amount is added for what's unknown** (lead changes and so on), because quick scores were otherwise about 1 point too low, and over 2 in mass starts.
- Found on the way: winter cards never got their "limited info" mark, not with German Wikipedia either, so such scores would never have been replaced. Fixed.
