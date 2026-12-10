// Browser test on a phone-sized screen, using the real docs/data/events.json.
//
//   npm install && npm run e2e                                    # tests local files
//   BASE_URL=https://dbugger85.github.io/PrimeTime/ npm run e2e   # tests the live site
//
// Needs Chromium (CHROMIUM=/path/to/chromium if not /usr/bin/chromium).
// Screenshots go to test/screenshots/ (ignored by git).

import { spawn } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { liveWeightsFrom } from '../docs/live.js';
import * as WEIGHTS from '../src/scoring/weights.mjs';
import { parseLeaderboard, HEAT_TEXT, roundsOf } from '../docs/golf.js';
import { golfCard, withSeries, holesFromScoreboard } from '../src/sources/espn-golf.mjs';
import { upcomingGolf, publishGolf } from '../src/publish.mjs';
import { scoreGolf, golfFacts } from '../src/scoring/golf.mjs';

// Services and custom scoring live inside "Filters and settings": open it first when it's closed.
const openSettings = async (page) => { if (!(await page.$eval('#filters', (d) => d.open))) await page.click('#filters summary'); };
const docs = fileURLToPath(new URL('../docs', import.meta.url));
const shots = fileURLToPath(new URL('./screenshots', import.meta.url));
mkdirSync(shots, { recursive: true });

let server = null;
let base = process.env.BASE_URL;
if (!base) {
  server = spawn('python3', ['-m', 'http.server', '8766', '--bind', '127.0.0.1'], { cwd: docs, stdio: 'ignore' });
  base = 'http://127.0.0.1:8766/';
  for (let i = 0; i < 50; i++) {
    try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
}

// Follows a team, player or sport with the search box in "My favorites" (cards only
// show a ★ for things you follow). `label` is the suggestion's text if it's not `query`.
async function follow(page, query, label = query) {
  if (await page.$eval('#favs-body', (e) => e.hidden)) await page.click('#favs-toggle');
  await page.fill('#fav-q', query);
  await page.click(`#fav-hits .chip:has-text("${label}")`);
  await page.fill('#fav-q', '');
}

// Line-ups stay closed until the button is tapped, then show 11 players per team.
async function checkLineups(page, name) {
  const card = await page.$('.card:has(.lineup-btn:not([hidden]))');
  if (!card) return console.log(`no ${name} card with line-ups to test`);
  assert.ok(await card.$eval('.lineups', (e) => e.hidden), 'line-ups start closed');
  await card.$eval('.lineup-btn', (e) => e.scrollIntoView({ block: 'start' }));
  await (await card.$('.lineup-btn')).click();
  const open = await page.$(`.card[data-id="${await card.getAttribute('data-id')}"]`);
  assert.equal(await open.$eval('.lineup-btn', (e) => e.getAttribute('aria-expanded')), 'true');
  assert.equal(await open.$$eval('.lineups li', (els) => els.length), 22, '11 players per team');
  assert.equal(await open.$$eval('.lineups .bench', (els) => els.length), 0, 'benches start closed');
  await open.screenshot({ path: `${shots}/lineups-${name}.png` });
  const benchBtn = await open.$('.bench-btn');
  if (benchBtn) {
    await benchBtn.click();
    const opened = await page.$(`.card[data-id="${await open.getAttribute('data-id')}"]`);
    assert.equal(await opened.$$eval('.lineups .bench', (els) => els.length), 1, 'only that team\'s bench opens');
    await opened.screenshot({ path: `${shots}/lineups-${name}-bench.png` });
  }
  await (await page.$(`.card[data-id="${await open.getAttribute('data-id')}"] .lineup-btn`)).click();
  assert.ok(await page.$eval(`.card[data-id="${await open.getAttribute('data-id')}"] .lineups`, (e) => e.hidden), 'tapping again closes them');
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
try {
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme });
    const errors = [];
    const reasonRequests = [];
    const resultRequests = [];
    page.on('request', (r) => r.url().includes('reasons.json') && reasonRequests.push(r.url()));
    page.on('request', (r) => r.url().includes('results.json') && resultRequests.push(r.url()));
    const tableRequests = [];
    page.on('request', (r) => r.url().includes('standings.json') && tableRequests.push(r.url()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(base);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.card');
    await page.screenshot({ path: `${shots}/home-${scheme}.png` });

    const cards = await page.$$eval('.card', (els) => els.length);
    assert.ok(cards > 0 && cards <= 40, `first page shows up to 40 cards, got ${cards}`);

    // No result-like text in the card titles or subtitles (skip tips like "laps 4–15" are fine).
    const text = await page.$$eval('.title, .sub', (els) => els.map((e) => e.textContent).join('\n'));
    assert.doesNotMatch(text, /\b\d+\s*[-–]\s*\d+\b/, 'something that looks like a score is shown');

    if (scheme === 'dark') {
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }

    // Sport tabs.
    for (const sport of ['football', 'tennis', 'f1']) {
      await page.click(`#sports [data-sport="${sport}"]`);
      const metas = await page.$$eval('.card .sport', (els) => [...new Set(els.map((e) => e.textContent))]);
      assert.ok(metas.length <= 1, `${sport} tab shows only ${sport}`);
      await page.screenshot({ path: `${shots}/${sport}.png` });
    }

    // F1: races and qualifying, with a filter for each.
    await page.click('#sports [data-sport="f1"]');
    await page.click('#filters summary');
    await page.selectOption('#f-days', '400');
    await page.selectOption('#f-f1session', 'qualifying');
    const qTitles = await page.$$eval('.card .title', (els) => els.map((e) => e.textContent));
    if (qTitles.length) {
      assert.ok(qTitles.every((t) => /qualifying/.test(t)), 'only qualifying shows');
      assert.match(await page.$eval('.card .sub', (e) => e.textContent), /^Formula 1 · Qualifying · /);
      await page.$eval('.card', (e) => e.scrollIntoView());
      await page.screenshot({ path: `${shots}/f1-qualifying.png` });
    }
    await page.selectOption('#f-f1session', 'sprint');
    const sTitles = await page.$$eval('.card .title', (els) => els.map((e) => e.textContent));
    if (sTitles.length) {
      assert.ok(sTitles.every((t) => /sprint/.test(t)), 'only sprints and sprint qualifying show');
      await page.$eval('.card', (e) => e.scrollIntoView());
      await page.screenshot({ path: `${shots}/f1-sprint.png` });
    }
    await page.selectOption('#f-f1session', 'race');
    assert.ok((await page.$$eval('.card .title', (els) => els.map((e) => e.textContent))).every((t) => !/qualifying/.test(t)));
    await page.selectOption('#f-f1session', '');
    await page.click('#filters summary');

    // Winter: one tab, chips per sport, a gender filter, and favorites per sport and gender.
    await page.click('#sports [data-sport="winter"]');
    await page.click('#filters summary');
    await page.selectOption('#f-days', '400');
    if (await page.$('.card')) {
      const chips = await page.$$eval('#comps .chip', (els) => els.map((e) => e.firstChild.textContent));
      assert.ok(chips.includes('Biathlon') && chips.includes('Alpine'), `winter chips: ${chips}`);
      await page.click('#comps .chip:has-text("Biathlon")');
      assert.ok((await page.$$eval('.card .sport', (els) => els.map((e) => e.textContent))).every((t) => t === 'Biathlon'));
      await page.selectOption('#f-gender', 'women');
      assert.ok((await page.$$eval('.card .title', (els) => els.map((e) => e.textContent))).every((t) => /^Women/.test(t)));
      await page.$eval('.card', (e) => e.scrollIntoView());
      await page.screenshot({ path: `${shots}/winter.png` });
      await follow(page, 'biathlon', 'Biathlon (women)');
      assert.ok(await page.$('#favs .fav:has-text("Biathlon (women)")'), 'following a winter sport');
      assert.ok(await page.$('.card .title .star'), 'its cards get a ★');
      await page.click('#favs .fav:has-text("Biathlon (women)")');
      await page.selectOption('#f-gender', '');
      await page.click('#comps .chip:has-text("All")');
    }
    await page.click('#filters summary');

    // Tennis names are hidden until tapped.
    await page.click('#sports [data-sport="tennis"]');
    await page.click('#filters summary');
    await page.selectOption('#f-days', '400');
    if (await page.$('.card .reveal')) {
      await page.click('.card .reveal');
      const title = await page.$eval('.card .title', (e) => e.textContent);
      assert.match(title, / vs /);
    }

    // Dynamic filters: each tab only offers what applies to it.
    await page.click('#sports [data-sport="f1"]');
    const f1Services = await page.$$eval('#services .chip', (els) => els.map((e) => e.firstChild.textContent));
    assert.deepEqual(f1Services, ['Viaplay', 'F1 TV']);
    assert.ok(await page.$eval('#comps', (e) => e.hidden), 'no competition chips for F1');
    assert.ok(await page.$eval('#f-round', (e) => e.closest('label').hidden), 'tennis rounds hidden on F1');
    await page.click('#sports [data-sport="football"]');
    assert.ok(!(await page.$eval('#comps', (e) => e.hidden)), 'competition chips for football');
    assert.deepEqual(await page.$$eval('#f-days option', (els) => els.map((e) => e.value)), ['7', '30']);
    await page.click('#comps .chip:nth-child(2)');
    const comp = await page.$eval('#comps .chip[aria-pressed="true"]', (e) => e.firstChild.textContent);
    const shownComps = await page.$$eval('.card .sub', (els) => [...new Set(els.map((e) => e.textContent.split(' · ')[0]))]); // stakes tags follow the name
    assert.deepEqual(shownComps, [comp]);
    assert.equal(await page.$eval('#filter-count', (e) => e.textContent), '1 on');
    await page.screenshot({ path: `${shots}/football-filtered.png` });
    await page.click('#f-reset');
    assert.ok(await page.$eval('#filter-count', (e) => e.hidden));

    // Footer: the suggestion button and the GitHub link open GitHub in a new tab.
    assert.match(await page.$eval('#suggest', (a) => a.href), /github\.com\/dbugger85\/PrimeTime\/issues\/new\?template=suggestion\.yml$/);
    assert.equal(await page.$eval('.gh a', (a) => a.target), '_blank');
    await (await page.$('.foot')).screenshot({ path: `${shots}/footer.png` });

    // "My competitions": following one competition hides the others' football (no favorites yet).
    await openSettings(page);
    assert.ok(!(await page.$eval('#leagues-box', (d) => d.open)), 'My competitions starts closed');
    await page.click('#leagues-box summary');
    const league = await page.$eval('#leagues .chip', (e) => e.firstChild.textContent);
    await page.click('#leagues .chip');
    assert.match(await page.$eval('#leagues-hint', (e) => e.textContent), /^1 of \d+$/);
    const followed = await page.$$eval('.card .sub', (els) => [...new Set(els.map((e) => e.textContent.split(' · ')[0]))]);
    assert.deepEqual(followed, [league]);
    await (await page.$('.leagues')).screenshot({ path: `${shots}/my-competitions.png` });
    await page.click('#leagues-all');
    assert.ok(await page.$eval('#leagues-all', (e) => e.hidden));
    assert.equal(await page.$eval('#leagues-hint', (e) => e.textContent), 'all');
    await page.click('#leagues-box summary');
    await (await page.$('.leagues')).screenshot({ path: `${shots}/my-competitions-closed.png` });
    await page.click('#leagues-box summary');
    await page.click('#filters summary');

    // Services filter: with only HBO Max chosen (tennis), the F1 tab is empty. Between Grand Slams the
    // default period can hold no tennis at all, and then there's no chip to choose.
    await page.click('#sports [data-sport="tennis"]');
    await openSettings(page);
    if (await page.locator('#services .chip:has-text("HBO Max")').count()) {
      await page.click('#services .chip:has-text("HBO Max")');
      await page.click('#sports [data-sport="f1"]');
      assert.equal(await page.$$eval('.card', (els) => els.length), 0);
      await page.click('#sports [data-sport="tennis"]');
      await page.click('#services .chip:has-text("HBO Max")');
    } else console.log('no tennis in the default period: the services filter is not tested');

    // Skip tips can be switched off.
    await page.uncheck('#f-hints');
    assert.equal(await page.$$eval('.advice:not([hidden])', (els) => els.length), 0);
    await page.check('#f-hints');

    // "Why this score?" warns first, and the spoiler file isn't even downloaded until you agree.
    await page.click('#sports [data-sport="football"]');
    assert.equal(reasonRequests.length, 0, 'reasons.json loaded before any warning');
    await page.click('.card .why-btn');
    await page.waitForSelector('#spoiler-dlg[open]');
    await page.screenshot({ path: `${shots}/spoiler-warning.png` });
    await page.click('#spoiler-dlg button[value="cancel"]');
    assert.equal(reasonRequests.length, 0, 'reasons.json loaded after cancelling');
    assert.equal(await page.$$eval('.why:not([hidden])', (els) => els.length), 0);
    await page.click('.card .why-btn');
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForSelector('.why:not([hidden]) li');
    assert.equal(await page.$$eval('.why:not([hidden])', (els) => els.length), 1, 'only the tapped card is revealed');
    await page.screenshot({ path: `${shots}/spoiler-shown.png` });
    assert.equal(resultRequests.length, 0, 'results.json loaded before the second warning');

    // Second level: the actual result, behind a second warning.
    await page.click('.why:not([hidden]) .result-btn');
    await page.waitForSelector('#spoiler-dlg[open]');
    assert.match(await page.$eval('#spoiler-dlg h2', (e) => e.textContent), /result/i);
    await page.click('#spoiler-dlg button[value="cancel"]');
    assert.equal(resultRequests.length, 0, 'results.json loaded after cancelling');
    await page.click('.why:not([hidden]) .result-btn');
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForSelector('.why .result');
    assert.equal(await page.$$eval('.why .result', (els) => els.length), 1);
    await page.screenshot({ path: `${shots}/result-shown.png` });
    if (await page.$('.why .subs-btn')) { // football: substitutions stay closed until tapped
      assert.equal(await page.$$eval('.why .subs', (els) => els.length), 0, 'substitutions start closed');
      await page.click('.why .subs-btn');
      assert.ok(await page.$$eval('.why .subs li', (els) => els.length) > 0);
      await page.$eval('.why .result', (e) => e.scrollIntoView());
      await page.screenshot({ path: `${shots}/result-subs.png` });
    }
    // ✕ hides the spoilers again, and they come back only through the warning.
    const shownId = await page.$eval('.why:not([hidden])', (e) => e.closest('.card').dataset.id);
    await page.click('.why:not([hidden]) .why-close');
    assert.equal(await page.$$eval('.why:not([hidden])', (els) => els.length), 0, 'spoilers still shown after ✕');
    await page.click(`.card[data-id="${shownId}"] .why-btn`);
    await page.waitForSelector('#spoiler-dlg[open]');
    await page.click('#spoiler-dlg button[value="ok"]');
    assert.equal(await page.$$eval('.why .result', (els) => els.length), 0, 'the result came back without its own warning');

    // Coming up: no scores, just times (or LIVE) and services, grouped by day.
    await page.click('#views [data-view="upcoming"]');
    await page.click('#sports [data-sport="all"]');
    if (await page.$('.card.soon')) {
      assert.equal(await page.$$eval('.card .num', (els) => els.length), 0, 'a score is shown on an upcoming event');
      assert.ok(await page.$('.day'));
      await page.screenshot({ path: `${shots}/upcoming.png` });
    }
    await checkLineups(page, 'upcoming');
    // Pre-match hints: one quiet line on some football cards, gone when switched off.
    await page.click('#sports [data-sport="football"]');
    const hints = await page.$$eval('.card.soon .sub:not([hidden])', (els) => els.map((e) => e.textContent));
    assert.ok(hints.every((t) => /^(Title race|Relegation battle|Top-4 race|Top-8 race|European spots|Play-off spots|Top of the group|Qualifying race|Looks even on paper|Could be lively|Looks one-sided|Promising|Could be quiet)/.test(t)), `odd hint: ${hints}`);
    // No odds or percentages; the digit in the race names "Top-4 race" and "Top-8 race" is fine.
    assert.doesNotMatch(hints.join(' ').replace(/\bTop-[48] race\b/g, ''), /\d|%/, 'no numbers in the hints');
    if (hints.length) {
      await page.$eval('.card.soon:has(.sub:not([hidden]))', (e) => e.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: `${shots}/upcoming-hints.png` });
      const wasOpen = await page.$eval('#filters', (d) => d.open);
      await page.$eval('#filters', (d) => { d.open = true; });
      await page.click('#f-prehints');
      assert.equal(await page.$$eval('.card.soon .sub:not([hidden])', (els) => els.length), 0, 'switch hides the hints');
      await page.click('#f-prehints');
      await page.$eval('#filters', (d, open) => { d.open = open; }, wasOpen);
    }
    // "Show win chances": off by default; on, one line per upcoming football match with odds.
    assert.equal(await page.$$eval('.card.soon .chances:not([hidden])', (els) => els.length), 0, 'no chances by default');
    await page.$eval('#filters', (d) => { d.open = true; });
    await page.click('#f-chances');
    const chances = await page.$$eval('.card.soon .chances:not([hidden])', (els) => els.map((e) => e.textContent));
    assert.ok(chances.length && chances.every((t) => /^Win chance: .+ \d+% · draw \d+% · .+ \d+%$/.test(t)), `odd chances: ${chances.slice(0, 3)}`);
    await page.$eval('.card.soon:has(.chances:not([hidden]))', (e) => e.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: `${shots}/upcoming-chances.png` });
    await page.click('#f-chances');
    await page.$eval('#filters', (d) => { d.open = false; });
    await page.click('#sports [data-sport="all"]');
    await page.click('#views [data-view="replays"]');
    await page.waitForSelector('.card .num');
    // "Show Elo ratings": off by default; on, a number in brackets after football team names.
    assert.equal(await page.$$eval('.title .elo', (els) => els.length), 0, 'no ratings by default');
    await page.$eval('#filters', (d) => { d.open = true; });
    await page.click('#f-elo');
    const elos = await page.$$eval('.title .elo', (els) => els.map((e) => e.textContent));
    assert.ok(elos.length && elos.every((t) => /^ \(\d{3,4}\)$/.test(t)), `odd Elo: ${elos.slice(0, 5)}`);
    await page.screenshot({ path: `${shots}/elo-ratings.png` });
    await page.click('#f-elo');
    await page.$eval('#filters', (d) => { d.open = false; });
    await checkLineups(page, 'replay');
    // Direct links: a ▶ on the button, straight to the match on the service's own site.
    const direct = await page.$$eval('.card .svc a.pill:has(.go)', (els) => els.map((a) => a.href));
    if (direct.length) assert.ok(direct.every((u) => /^https:\/\/(play\.tv2\.no|viaplay\.no|tv\.nrk\.no)\//.test(u)), `odd direct link: ${direct[0]}`);

    // Starring a team after "Show more" keeps your place (it used to jump back to 40 cards).
    await page.click('#sports [data-sport="football"]');
    if (await page.$('.more')) {
      await page.click('.more');
      const shownBefore = await page.$$eval('#cards > .card', (els) => els.length);
      const lastTeam = await page.$eval('#cards > .card:last-child .title .name', (e) => e.dataset.name);
      await follow(page, lastTeam);
      assert.equal(await page.$$eval('#cards > .card', (els) => els.length), shownBefore, 'still the same cards after following');
      await page.click(`#favs .fav:has-text("${lastTeam}")`); // unfollow again
      await page.click('#sports [data-sport="all"]');
      await page.click('#sports [data-sport="football"]');
    }

    // Team view: tap a team name for its matches in every competition; the league table is behind a warning.
    {
      await page.click('#sports [data-sport="football"]');
      const name = await page.$eval('.card:nth-child(3) .title .name.team-link', (e) => e.dataset.name); // a card a bit down the list
      await page.$eval(`.card .title .name.team-link[data-name="${name}"]`, (e) => e.scrollIntoView({ block: 'center' }));
      const before = await page.evaluate(() => scrollY);
      await page.click(`.card .title .name.team-link[data-name="${name}"]`);
      await page.waitForSelector('.team-head h2');
      assert.match(await page.evaluate(() => location.hash), /^#team=[a-z0-9-]+$/);
      assert.equal(await page.$eval('.team-head h2', (e) => e.textContent), name);
      assert.ok(await page.$eval('#filters', (e) => getComputedStyle(e).display === 'none'), 'no filters in the Team view');
      const titles = await page.$$eval('#cards > .card .title', (els) => els.map((e) => e.textContent));
      assert.ok(titles.length > 0 && titles.every((t) => t.toLowerCase().includes(name.toLowerCase())), `only ${name} matches: ${titles}`);
      const text = await page.$eval('#cards', (e) => e.innerText);
      assert.doesNotMatch(text.replace(/\d{1,2}:\d{2}/g, ''), /\b\d+\s*[-–]\s*\d+\b/, 'a score-like text in the Team view');
      assert.equal(await page.$$eval(`.team-head ~ .card .name.team-link[data-name="${name}"]`, (els) => els.length), 0, 'the team itself isn\'t a link on its own page');
      await page.screenshot({ path: `${shots}/team-view-${scheme}.png` });
      const tableBtn = await page.$('.table-btn');
      if (tableBtn) {
        assert.equal(tableRequests.length, 0, 'standings.json loaded before any warning');
        await tableBtn.click();
        await page.waitForSelector('#spoiler-dlg[open]');
        await page.click('#spoiler-dlg button[value="cancel"]');
        assert.equal(tableRequests.length, 0, 'standings.json loaded after cancelling');
        assert.equal(await page.$$eval('.standings', (els) => els.length), 0);
        await page.click('.table-btn');
        await page.click('#spoiler-dlg button[value="ok"]');
        await page.waitForSelector('.team-tables .why');
        if (existsSync(new URL('../docs/data/standings.json', import.meta.url)) || process.env.BASE_URL) {
          await page.waitForSelector('.standings tr.me');
          assert.ok((await page.$$eval('.standings tbody tr', (els) => els.length)) >= 4, 'the whole table');
          assert.equal(await page.$$eval('.standings tr.me', (els) => els.length), await page.$$eval('.standings', (els) => els.length), 'the team is marked in each table');
          const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
          assert.ok(!wide, 'the table fits a phone');
          await page.screenshot({ path: `${shots}/team-table-${scheme}.png`, fullPage: true });
          // Another team in the table opens its own page; Back returns here.
          const otherTeam = await page.$('.standings th.team-link');
          if (otherTeam) {
            const otherName = await otherTeam.textContent();
            await otherTeam.click();
            await page.waitForFunction((n) => document.querySelector('.team-head h2')?.textContent === n, otherName);
            assert.equal(await page.$$eval('.standings', (els) => els.length), 0, 'another team\'s tables need their own warning');
            await page.goBack();
            await page.waitForFunction((n) => document.querySelector('.team-head h2')?.textContent === n, name);
          }
        }
        await page.click('.team-tables .why-close');
        assert.ok(await page.$('.table-btn'), '✕ hides the tables again');
      } else console.log(`${name} has no league table to test`);
      await page.click('.team-back');
      await page.waitForFunction(() => !location.hash && document.querySelector('#filters').offsetParent !== null);
      assert.ok(Math.abs((await page.evaluate(() => scrollY)) - before) < 5, 'back at the same place in the list');
    }

    // Favorites: no stars until you follow something; follow a team, filter to favorites only, search, remove.
    assert.ok(await page.$eval('#fav-only', (e) => e.disabled), '"Only favorites" is off until you have one');
    assert.equal(await page.$$eval('.card .star', (els) => els.length), 0, 'no stars on names you don\'t follow');
    const team = await page.$eval('.card .title .name', (e) => e.dataset.name);
    const other = await page.$eval('.card .title .name:nth-child(2)', (e) => e.dataset.name);
    await follow(page, team);
    assert.equal(await page.$eval('.card .title .name .star', (e) => e.textContent), '★');
    const named = await page.$eval('.card .title .name', (e) => e.textContent);
    assert.ok(named === `${team}★` || new RegExp(`^${team.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\d+\\)★$`).test(named), `the star sits right after the name (and its Elo): ${named}`);
    await page.click('#fav-only');
    const titles = await page.$$eval('.card .title', (els) => els.map((e) => e.textContent));
    assert.ok(titles.length > 0 && titles.every((t) => t.includes(team)), `only ${team} matches show`);
    await page.screenshot({ path: `${shots}/favorites.png` });

    // Calendar: closed until tapped, then a webcal link to a feed that exists.
    assert.ok(await page.$eval('#cal-body', (e) => e.hidden), 'calendar starts closed');
    await page.click('#cal-btn');
    const feed = await page.$eval('#cal-links a', (a) => a.href);
    assert.match(feed, /^webcal:\/\/.+\/cal\/[a-z0-9-]+\.ics$/);
    if (process.env.BASE_URL || existsSync(new URL('../docs/cal/', import.meta.url))) { // made by the bot, or a local build
      const res = await page.evaluate(async (u) => { const r = await fetch(u); return [r.status, (await r.text()).slice(0, 15)]; }, feed.replace(/^webcal:/, new URL(base).protocol));
      assert.deepEqual(res, [200, 'BEGIN:VCALENDAR'], `${feed} is served`);
    }
    await page.$eval('#cal', (e) => e.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${shots}/favorites-calendar.png` });
    await page.click('#cal-btn');
    await page.$eval('.card', (e) => e.scrollIntoView());
    await page.screenshot({ path: `${shots}/favorites-cards.png` });
    await page.fill('#fav-q', 'f1');
    await page.click('#fav-hits .chip:has-text("F1")');
    await page.click('#sports [data-sport="f1"]');
    assert.ok((await page.$$eval('.card', (els) => els.length)) > 0, 'followed F1 races show');
    await page.click('#favs .fav:has-text("F1")');
    assert.equal(await page.$$eval('.card', (els) => els.length), 0, 'unfollowed F1 races are gone');
    await page.fill('#fav-q', other.slice(0, 4));
    assert.ok(await page.$(`#fav-hits .chip:has-text("${other}")`), 'search suggests the other team');
    await page.fill('#fav-q', team);
    assert.match(await page.$eval('#fav-hits', (e) => e.textContent), /Already/);
    await page.fill('#fav-q', other.slice(0, 4));
    await page.screenshot({ path: `${shots}/favorites-search.png` });
    await page.fill('#fav-q', '');
    await page.click(`#favs .fav:has-text("${team}")`);
    assert.ok(await page.$eval('#fav-only', (e) => e.disabled && e.getAttribute('aria-pressed') === 'false'), 'removing the last favorite turns the filter off');
    // The section folds up, but "Only favorites" stays reachable, and it remembers.
    await page.click('#sports [data-sport="football"]');
    await follow(page, team);
    await page.click('#favs-toggle');
    assert.ok(await page.$eval('#favs-body', (e) => e.hidden));
    assert.ok(await page.$eval('#fav-only', (e) => !e.disabled && e.offsetParent !== null));
    assert.equal(await page.$eval('#favs-count', (e) => e.textContent), '1');
    await page.screenshot({ path: `${shots}/favorites-closed.png` });
    await page.reload();
    await page.waitForSelector('.card');
    assert.ok(await page.$eval('#favs-body', (e) => e.hidden), 'stays folded after a reload');
    await page.click('#favs-toggle');
    await page.click('#favs .fav');
    await page.click('#sports [data-sport="all"]');

    // Mark watched survives a reload.
    const firstId = await page.$eval('.card', (e) => e.dataset.id);
    await page.click('.card .watched');
    await page.reload();
    await page.waitForSelector('.card');
    assert.ok(await page.$eval(`.card[data-id="${firstId}"]`, (e) => e.classList.contains('is-watched')));

    // Installable as an app: Chrome's own check finds nothing missing, and every icon loads.
    const cdp = await page.context().newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    // The test browser is always incognito, which Chrome never installs from; anything else is our fault.
    const problems = installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito');
    assert.deepEqual(problems, [], 'the page is not installable');
    const manifest = await (await fetch(new URL('manifest.webmanifest', base))).json();
    for (const icon of manifest.icons) {
      assert.ok((await fetch(new URL(icon.src, base))).ok, `icon ${icon.src} is missing`);
    }
    assert.ok(await page.$eval('#install-card', (e) => e.hidden), 'the install card shows without an install offer (not iPhone, no beforeinstallprompt)');

    assert.deepEqual(errors, []);
    await page.close();
  }

  // "Share my settings": copy the link on one device, open it on another (a fresh browser profile).
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(() => { delete Navigator.prototype.share; }); // use the "copy" path
    const one = await ctx.newPage();
    await one.goto(base);
    await one.waitForSelector('.card');
    await one.evaluate(() => { const p = JSON.parse(localStorage.getItem('pt-prefs') ?? '{}'); p.golfSpoilers = 3; localStorage.setItem('pt-prefs', JSON.stringify(p)); });
    await one.reload();
    await one.waitForSelector('.card');
    await one.click('#sports [data-sport="football"]');
    const team = await one.$eval('.card .title .name', (e) => e.dataset.name);
    await follow(one, team);
    await one.click('.card .watched');
    await one.click('#share-btn');
    await one.waitForSelector('#share-note:has-text("copied")');
    const link = await one.evaluate(() => navigator.clipboard.readText());
    assert.match(link, /#s=[\w-]+$/);

    const other = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await other.goto(link);
    await other.waitForSelector('#import-dlg[open]');
    assert.match(await other.$eval('#import-dlg .dlg-text', (e) => e.textContent), /1 favorite, 0 streaming services and 1 watched mark/);
    await other.screenshot({ path: `${shots}/import-settings.png` });
    await other.click('#import-dlg button[value="ok"]');
    await other.waitForSelector('#favs .fav');
    assert.equal(await other.$eval('#favs .fav', (e) => e.firstChild.textContent), team);
    assert.equal(await other.$eval('#sports [aria-pressed="true"]', (e) => e.dataset.sport), 'football');
    assert.equal(new URL(other.url()).hash, '', 'the address bar is tidied');
    assert.equal(await other.$$eval('.card.is-watched', (els) => els.length), 1);
    assert.equal(await other.evaluate(() => JSON.parse(localStorage.getItem('pt-prefs')).golfSpoilers), 1, 'golf arrives at level 1 at most: its warning comes first');
    await other.goto(base + '#s=abc');
    await other.waitForSelector('#import-dlg[open]');
    assert.match(await other.$eval('#import-dlg h2', (e) => e.textContent), /broken/);
    await other.close();
    await ctx.close();
  }

  // "Glass look": on by default, can be switched off, and stays off after a reload (no flash of glass).
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await page.goto(base);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.card');
    assert.ok(await page.$eval('body', (b) => b.classList.contains('glass')), 'glass is on by default');
    await page.click('.filters summary');
    assert.ok(await page.$eval('#f-glass', (e) => e.checked));
    await page.click('#f-glass');
    assert.ok(!(await page.$eval('body', (b) => b.classList.contains('glass'))), 'glass still on after switching it off');
    await page.reload();
    assert.ok(!(await page.$eval('body', (b) => b.classList.contains('glass'))), 'glass came back after a reload');
    await page.waitForSelector('.card');
    await page.screenshot({ path: `${shots}/glass-off.png` });
    await page.close();
  }

  // Custom scoring (football): off by default, the facts file only after the warning, your scores
  // marked on the cards and used for sorting, competition boosts, reset, and calibration mode.
  if (existsSync(`${docs}/data/facts.json`) || process.env.BASE_URL) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const errors = [];
    const factRequests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => r.url().includes('facts.json') && factRequests.push(r.url()));
    await page.goto(base);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.click('#sports [data-sport="football"]');
    await page.waitForSelector('.card');
    await openSettings(page);
    await page.click('#tuning summary');
    assert.ok(await page.$eval('#t-s-goals', (e) => e.disabled), 'sliders work only when it is on');
    assert.equal(await page.$$eval('#t-pillars .slider', (els) => els.length), 4, 'four pillar sliders');
    assert.equal(await page.$$eval('#t-pillars .s-hint', (els) => els.filter((e) => e.textContent.length > 20 && e.hidden).length), 4, 'each pillar has a description, folded away');
    await page.click('#t-pillars .s-info');
    assert.ok(await page.$eval('#t-pillars .s-hint', (e) => !e.hidden), 'ⓘ shows the description');
    await page.click('#t-pillars .s-info');
    assert.equal(await page.$$eval('#t-sliders .slider', (els) => els.length), 13, '12 detailed sliders and the top end');
    assert.deepEqual(await page.$$eval('#t-sliders h4', (els) => els.map((e) => e.textContent)), ['Chances', 'Tempo', 'Tension', 'Drama', 'The occasion']);
    assert.equal(await page.$$eval('.card.custom', (els) => els.length), 0);
    await page.click('#t-on');
    await page.waitForSelector('#spoiler-dlg[open]');
    await page.click('#spoiler-dlg button[value="cancel"]');
    assert.ok(!(await page.$eval('#t-on', (e) => e.checked)), 'still off after cancelling');
    assert.equal(factRequests.length, 0, 'facts.json loaded before agreeing');
    await page.click('#t-on');
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForSelector('.card.custom');
    assert.equal(factRequests.length, 1);
    // Standard sliders: every re-scored card shows the same number as the standard one.
    const pairs = () => page.$$eval('.card.custom', (els) => els.map((c) => [Number(c.querySelector('.num').textContent), Number(c.dataset.std)]));
    assert.ok((await pairs()).every(([mine, std]) => mine === std), 'standard sliders give the standard scores');
    await page.locator('#tuning').screenshot({ path: `${shots}/custom-scoring.png` });
    // Hard to move by accident: a tap on the track does nothing, a vertical swipe neither; dragging the knob does.
    {
      const box = await page.locator('#t-p-chances').boundingBox();
      const before = await page.$eval('#t-p-chances', (e) => e.value);
      const y = box.y + box.height / 2;
      await page.mouse.click(box.x + box.width - 10, y);
      assert.equal(await page.$eval('#t-p-chances', (e) => e.value), before, 'a tap on the track moved the slider');
      const knob = box.x + 13 + (Number(before) / 100) * (box.width - 26);
      await page.mouse.move(knob, y);
      await page.mouse.down();
      await page.mouse.move(knob + 3, y + 40, { steps: 5 }); // mostly down: scrolling
      await page.mouse.up();
      assert.equal(await page.$eval('#t-p-chances', (e) => e.value), before, 'a vertical swipe moved the slider');
      await page.mouse.move(knob, y);
      await page.mouse.down();
      await page.mouse.move(knob + 80, y, { steps: 8 });
      await page.mouse.up();
      assert.ok(Number(await page.$eval('#t-p-chances', (e) => e.value)) > Number(before), 'dragging the knob did not move it');
      await page.click('#t-standard');
    }
    // The pillars: shares in percent; more Drama reorders the matches but keeps the average; pillar values never on a card.
    {
      assert.match(await page.$eval('#t-p-drama', (e) => e.closest('.slider').querySelector('.s-val').textContent), /^\d+% \(standard\)$/);
      assert.ok(await page.$eval('#t-standard', (e) => e.disabled), 'Standard is greyed out while it is standard');
      await page.$eval('#t-p-drama', (e) => { e.value = '60'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
      await page.waitForFunction(() => !/standard/.test(document.querySelector('#t-p-drama').closest('.slider').querySelector('.s-val').textContent));
      const pct = await page.$$eval('#t-pillars .s-val', (els) => els.map((e) => Number(e.textContent.match(/\d+/)[0])));
      assert.ok(Math.abs(pct.reduce((a, b) => a + b, 0) - 100) <= 2, `shares add up to 100: ${pct}`);
      const p = await pairs();
      assert.ok(p.some(([mine, std]) => mine !== std), 'a different mix changes some scores');
      const avg = (i) => p.reduce((a, x) => a + x[i], 0) / p.length;
      assert.ok(Math.abs(avg(0) - avg(1)) < 0.4, `the average stays about the same (${avg(0).toFixed(2)} vs ${avg(1).toFixed(2)})`);
      assert.doesNotMatch(await page.$eval('#cards', (e) => e.innerText), /Chances|Tension|Drama|Tempo/, 'pillar names on a card');
      await page.locator('#tuning').screenshot({ path: `${shots}/pillars.png` });
      // Tapping "standard" under one slider puts just that one back.
      await page.click('#t-p-drama ~ .s-std');
      await page.waitForFunction(() => /standard/.test(document.querySelector('#t-p-drama').closest('.slider').querySelector('.s-val').textContent));
      assert.ok((await pairs()).every(([mine, std]) => mine === std), 'the standard mark brings back the standard scores');
      assert.ok(await page.$eval('#t-standard', (e) => e.disabled), 'all standard again: the Standard button is greyed out');
    }
    const setSlider = (key, v) => page.$eval(`#t-s-${key}`, (e, x) => { e.value = String(x); e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }, v);
    await setSlider('goals', 0);
    await page.waitForFunction(() => document.querySelector('#t-s-goals').closest('.slider').querySelector('.s-val').textContent === 'Off');
    assert.ok((await pairs()).some(([mine, std]) => mine < std), 'Goals off lowers the scores');
    // A competition boost shows in "Why this score?".
    await page.evaluate(() => window.scrollTo(0, 0));
    const first = await page.$eval('.card.custom', (c) => c.dataset.id);
    const comp = await page.$eval('.card.custom', (c) => c.dataset.comp);
    await page.selectOption(`#t-boosts select[data-comp="${comp}"]`, '2');
    await page.$eval(`.card[data-id="${first}"] .why-btn`, (b) => b.scrollIntoView({ block: 'center' }));
    await page.click(`.card[data-id="${first}"] .why-btn`);
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForSelector(`.card[data-id="${first}"] .why li`);
    const whyText = await page.$eval(`.card[data-id="${first}"] .why`, (e) => e.textContent);
    assert.match(whyText, /: your boost/);
    assert.ok(await page.$$eval(`.card[data-id="${first}"] .why li.group`, (els) => els.some((e) => /The occasion/.test(e.textContent))), 'lines grouped by pillar');
    await page.screenshot({ path: `${shots}/custom-cards.png` });
    // Best first follows your scores.
    await openSettings(page);
    await page.selectOption('#f-sort', 'score');
    const nums = await page.$$eval('.card .num', (els) => els.map((e) => Number(e.textContent)).filter(Number.isFinite));
    assert.deepEqual(nums, [...nums].sort((a, b) => b - a), 'Best first sorts by your scores');
    await page.selectOption('#f-sort', 'date');
    // Reset to standard, and the setting survives a reload.
    await page.click('#t-standard');
    assert.ok((await pairs()).every(([mine, std]) => mine === std), 'reset brings back the standard scores');
    await page.reload();
    await page.waitForSelector('.card.custom');
    // Calibration mode: a stronger warning, then every result, and the facts and calculation.
    await openSettings(page);
    await page.click('#tuning summary');
    await page.click('#t-calib');
    await page.waitForSelector('#spoiler-dlg[open]');
    assert.match(await page.$eval('#spoiler-dlg h2', (e) => e.textContent), /Calibration/);
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForSelector('.card .calib-result:not([hidden])');
    assert.match(await page.$eval('.card .calib-result', (e) => e.textContent), /^Result: /);
    assert.ok(!(await page.$eval('#t-sliders .s-weights', (e) => e.hidden)), 'the weights show under the sliders');
    await page.click('#t-advanced summary');
    await page.locator('#tuning').screenshot({ path: `${shots}/calibration-panel.png` });
    await page.$eval('.card .calc-btn:not([hidden])', (b) => b.scrollIntoView({ block: 'start' }));
    const calcCard = await page.$eval('.card .calc-btn:not([hidden])', (b) => b.closest('.card').dataset.id);
    await page.click(`.card[data-id="${calcCard}"] .calc-btn`);
    await page.waitForSelector(`.card[data-id="${calcCard}"] .calc-lines li:nth-child(2)`);
    assert.match(await page.$eval(`.card[data-id="${calcCard}"] .calc-sum`, (e) => e.textContent), /score \d+\.\d/i);
    await page.locator(`.card[data-id="${calcCard}"]`).screenshot({ path: `${shots}/calibration-card.png` });
    await page.reload();
    await page.waitForSelector('.card');
    assert.equal(await page.$$eval('.calib-result:not([hidden])', (els) => els.length), 0, 'calibration mode is off after a reload');
    await page.close();
    assert.deepEqual(errors, []);
  } else {
    console.log('no docs/data/facts.json yet: custom scoring not tested in the browser');
  }

  // Live cards, with a made-up live match: the minute counts up and is refreshed from ESPN (routed
  // to test data here), "Excitement so far" only shows after a tap, and no score ever shows.
  {
    const now = Date.parse('2026-10-10T15:10:00Z');
    const real = JSON.parse(readFileSync(`${docs}/data/events.json`, 'utf8'));
    const liveMatch = {
      id: 'fb-999001', sport: 'football', comp: 'eng.1', compName: 'Premier League', start: '2026-10-10T14:00:00Z', status: 'live',
      services: ['viaplay'], teams: ['Testford United', 'Mockham City'], stakes: 'title', factor: 1.1,
      clock: { min: 67, plus: 0, period: 2, paused: false, at: new Date(now).toISOString() }, pace: 5.2,
    };
    const liveRace = { id: 'f1-999002', sport: 'f1', comp: 'f1', compName: 'Test Grand Prix', start: '2026-10-10T13:47:00Z', status: 'live', services: ['viaplay'], circuit: 'Testville' };
    const fake = { ...real, liveWeights: liveWeightsFrom(WEIGHTS.FOOTBALL, WEIGHTS.FOOTBALL_LIVE), upcoming: [liveMatch, liveRace, ...real.upcoming.filter((e) => e.status !== 'live')] };
    const status = (state, name, clock, displayClock, period) => ({ type: { state, name, completed: state === 'post' }, clock, displayClock, period });
    // The summary of a real thriller (France 4–6 England), pretending it's still on at 70'.
    const summary = JSON.parse(readFileSync(new URL('./fixtures/football/760516.json', import.meta.url), 'utf8'));
    summary.header.competitions[0].status = status('in', 'STATUS_SECOND_HALF', 4200, "70'", 2);
    const scoreboard = { events: [
      { id: '999001', date: liveMatch.start, status: status('in', 'STATUS_SECOND_HALF', 4200, "70'", 2), competitions: [{ competitors: [{ homeAway: 'home', score: '3' }, { homeAway: 'away', score: '2' }] }] },
    ] };
    const openLive = async (espn) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      page.errors = [];
      page.on('pageerror', (e) => page.errors.push(e.message));
      await page.clock.install({ time: now });
      await page.route('**/data/events.json', (r) => r.fulfill({ json: fake }));
      await page.route('https://site.api.espn.com/**', espn);
      await page.goto(base);
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.click('#views [data-view="upcoming"]');
      return page;
    };
    const paceOf = (page) => page.waitForFunction(() => {
      const t = document.querySelector('.card[data-id="fb-999001"] .pace')?.textContent ?? '';
      return /≈ \d+\.\d out of 10/.test(t) && t;
    }).then((h) => h.jsonValue());

    const page = await openLive((r) => r.fulfill({ json: r.request().url().includes('/summary') ? summary : scoreboard, headers: { 'access-control-allow-origin': '*' } }));
    assert.equal(await page.$eval('#views [data-view="upcoming"]', (e) => e.textContent), 'Coming up/ongoing');
    const card = page.locator('.card.soon.live[data-id="fb-999001"]');
    await card.waitFor();
    assert.equal(await card.locator('.tier').textContent(), "67'", 'the bot\'s minute');
    assert.match(await card.locator('.comp').textContent(), /started \d\d:\d\d/);
    assert.equal(await page.locator('.card.soon.live[data-id="f1-999002"] .tier').textContent(), '1 h 23');
    assert.ok(await card.locator('.pace').isHidden(), 'excitement shown before the tap');
    await page.clock.fastForward(61e3); // the page asks ESPN once a minute
    await page.waitForFunction(() => document.querySelector('.card[data-id="fb-999001"] .tier').textContent === "70'");
    await card.locator('.pace-btn').click();
    const pace = await paceOf(page);
    assert.doesNotMatch(pace, /few minutes old/, 'worked out from ESPN, not the bot\'s number');
    // Only the fake match's card: the real data can have France or England matches coming up.
    const text = await card.innerText();
    assert.doesNotMatch(text, /\b\d+\s*[-–]\s*\d+\b/, 'a score-like text on the card');
    for (const leak of ['Kane', 'Mbapp', 'France', 'England']) assert.ok(!text.includes(leak), `"${leak}" from the summary on the card`);
    const pageText = await page.$eval('#cards', (e) => e.innerText);
    for (const leak of ['Kane', 'Mbapp']) assert.ok(!pageText.includes(leak), `"${leak}" from the summary on the page`);
    await card.screenshot({ path: `${shots}/live-card.png` });
    // Custom scoring changes the live number too (Goals doubled, a boost for the Premier League).
    await page.evaluate(() => {
      const p = JSON.parse(localStorage.getItem('pt-prefs') ?? '{}');
      p.tweaks = { v: 4, on: true, sliders: { goals: 2 }, curveFrom: null, comps: { 'eng.1': 1 } };
      localStorage.setItem('pt-prefs', JSON.stringify(p));
    });
    await page.reload();
    await page.locator('.card[data-id="fb-999001"] .pace-btn').click();
    const mine = await paceOf(page);
    assert.ok(Number(mine.match(/[\d.]+/)[0]) > Number(pace.match(/[\d.]+/)[0]), 'more for goals and the boost');
    // Calibration mode shows the live score from ESPN.
    assert.equal(await page.$$eval('.calib-result:not([hidden])', (els) => els.length), 0, 'a live score before calibration mode');
    await openSettings(page);
    await page.click('#tuning summary');
    await page.click('#t-calib');
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForFunction(() => document.querySelector('.card[data-id="fb-999001"] .calib-result')?.textContent === 'Now: Testford United 3–2 Mockham City');
    await page.close();
    assert.deepEqual(page.errors, []);

    // ESPN refuses: the bot's minute and number (marked as a few minutes old).
    const off = await openLive((r) => r.abort());
    await off.locator('.card[data-id="fb-999001"] .pace-btn').click();
    assert.match(await paceOf(off), /≈ 5\.2 out of 10 \(a few minutes old\)/);
    await off.clock.fastForward(61e3);
    assert.equal(await off.locator('.card[data-id="fb-999001"] .tier').textContent(), "68'", 'the bot\'s minute, counted up');
    await off.close();
  }

  // Golf: one tournament card about today's round, made from a real ESPN leaderboard (the Austin
  // Championship, round 3), at two moments. Nothing golf-related is asked from ESPN or golf.json.
  {
    const t = withSeries(parseLeaderboard(JSON.parse(readFileSync(new URL('./fixtures/golf/leaderboard-austin-2026-round3.json', import.meta.url), 'utf8'))));
    const live = upcomingGolf(t, golfCard(t, null, new Date('2026-11-14T17:00Z')));
    const thursday = { ...live, status: 'upcoming', round: 1, start: live.rounds[0].first };
    const rsm = upcomingGolf(withSeries(parseLeaderboard(JSON.parse(readFileSync(new URL('./fixtures/golf/leaderboard-rsm-2026-before.json', import.meta.url), 'utf8')))), { round: 1, rounds: [1, 2, 3, 4].map((n) => ({ n, day: `2026-11-${18 + n}` })), field: [], tees: {} });
    const real = JSON.parse(readFileSync(`${docs}/data/events.json`, 'utf8'));
    const fav = live.field.find((n) => live.tees[n]?.[0] > '2026-11-12T14:00Z');
    const golfRequests = [];
    const board = JSON.parse(readFileSync(new URL('./fixtures/golf/leaderboard-austin-2026-round3.json', import.meta.url), 'utf8'));
    const cutName = t.players.find((p) => p.status === 'cut').name;
    const golfPage = async (now, card, favs = [fav]) => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      page.errors = [];
      page.on('pageerror', (e) => page.errors.push(e.message));
      page.on('request', (r) => /golf\/leaderboard|sports\/golf|golf\.json/.test(r.url()) && golfRequests.push(r.url()));
      await page.route('https://site.web.api.espn.com/**', (r) => r.fulfill({ json: board, headers: { 'access-control-allow-origin': '*' } }));
      await page.clock.install({ time: Date.parse(now) });
      await page.route('**/data/events.json', (r) => r.fulfill({ json: { ...real, upcoming: [card, rsm, ...real.upcoming.filter((e) => e.sport !== 'golf')], golfers: live.field } }));
      await page.goto(base);
      await page.evaluate((names) => localStorage.setItem('pt-prefs', JSON.stringify({ view: 'upcoming', sport: 'golf', favs: { teams: [], players: names, f1: false, winter: [] } })), favs);
      await page.reload();
      await page.waitForSelector(`.card[data-id="${card.id}"]`);
      return page;
    };
    let page = await golfPage('2026-11-11T18:00:00Z', thursday);
    const card = page.locator(`.card[data-id="${live.id}"]`);
    assert.equal(await card.locator('.title').textContent(), 'Austin Championship');
    assert.match(await card.locator('.sub:not(.chances)').first().textContent(), /^Round 1 · Thu \d\d:\d\d–\d\d:\d\d$/);
    assert.match(await card.locator('.golf-fav').textContent(), new RegExp(`★ ${fav} tees off \\d\\d:\\d\\d`));
    assert.ok(await card.locator('.bell').isVisible(), 'a bell before the round starts');
    assert.match(await page.locator(`.card[data-id="${rsm.id}"] .sub`).first().textContent(), /Round 1 · Thu · tee times not out yet/);
    assert.ok(await page.locator(`.card[data-id="${rsm.id}"] .bell`).isVisible(), 'a golf bell follows the tournament, tee times or not');
    assert.ok((await page.$$eval('.card .sport', (els) => els.map((e) => e.textContent))).every((x) => x === 'Golf'), 'the Golf tab shows only golf');
    await page.screenshot({ path: `${shots}/golf-schedule.png` });
    // Favorites search finds golfers.
    await page.click('#favs-toggle');
    await page.fill('#fav-q', live.field[1].slice(0, 5));
    assert.ok(await page.locator(`#fav-hits .chip:has-text("${live.field[1]}")`).count(), 'a golfer in the search');
    assert.deepEqual(page.errors, []);
    await page.close();
    page = await golfPage('2026-11-14T19:00:00Z', live, [fav, 'Chad Ramey', cutName]);
    const liveCard = page.locator(`.card.live[data-id="${live.id}"]`);
    assert.equal(await liveCard.locator('.time').textContent(), 'LIVE');
    // Level 1 (the default): how tense it is, from the bot's code.
    assert.equal(await liveCard.locator('.sub:not(.chances)').first().textContent(), `Round 3 · ${HEAT_TEXT[live.heat]}`);
    await liveCard.screenshot({ path: `${shots}/golf-live-level1.png` });
    await openSettings(page);
    await page.selectOption('#f-golf', '0');
    assert.equal(await liveCard.locator('.sub:not(.chances)').first().textContent(), 'Round 3 · the last group is on the back nine', 'level 0: the schedule only');
    assert.match(await liveCard.locator(`.golf-fav:has-text("${fav}")`).textContent(), new RegExp(`★ ${fav} in the field`), 'no weekend tee time at level 0');
    const text = await liveCard.innerText();
    assert.doesNotMatch(text.replace(/Leaderboard/, ''), /\b(T?\d+(st|nd|rd|th)|[-+]\d+|thru|cut|leader|contention)\b/i, 'a position or a score on the card');
    await liveCard.screenshot({ path: `${shots}/golf-live.png` });
    // Below level 2 the page never asks ESPN or golf.json about golf, even with a live card on screen for minutes.
    await page.selectOption('#f-golf', '1');
    await page.clock.fastForward(130e3);
    assert.deepEqual(golfRequests, [], 'nothing about golf asked from ESPN or golf.json below level 2');
    // "⚠⚠ Leaderboard": a warning first (keeping it secret asks nothing), then the top 10 plus favorites.
    const boardBtn = liveCard.locator('.golf-board-btn');
    assert.equal(await boardBtn.textContent(), '⚠⚠ Leaderboard');
    await boardBtn.click();
    await page.waitForSelector('#spoiler-dlg[open]');
    assert.match(await page.textContent('#spoiler-dlg h2'), /Leaderboard/);
    await page.click('#spoiler-dlg button[value="cancel"]');
    assert.deepEqual(golfRequests, [], 'asked before the warning was accepted');
    await boardBtn.click();
    await page.click('#spoiler-dlg button[value="ok"]');
    await liveCard.locator('.golf-board table').waitFor();
    assert.equal(golfRequests.length, 1, 'one leaderboard request after the warning');
    assert.ok(await liveCard.locator('.golf-board tbody tr').count() >= 10, 'the top 10');
    assert.ok(await liveCard.locator('.golf-board tr.me:has-text("Chad Ramey")').count(), 'a favorite highlighted');
    await liveCard.screenshot({ path: `${shots}/golf-leaderboard.png` });
    await liveCard.locator('.golf-board .why-close').click();
    assert.ok(await liveCard.locator('.golf-board').isHidden(), '✕ hides it');
    assert.match(await liveCard.locator(`.golf-fav:has-text("${fav}")`).textContent(), /in the field/, 'still level 1 on the card');
    // Level 2: a warning, then the favorites in plain words, never a position.
    await page.selectOption('#f-golf', '2');
    await page.waitForSelector('#spoiler-dlg[open]');
    assert.match(await page.textContent('#spoiler-dlg h2'), /favorites/);
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForFunction(() => /in contention/.test(document.querySelector('.card[data-id^="gf-"] .golf-favs')?.textContent ?? ''));
    const words = await liveCard.locator('.golf-favs').innerText();
    assert.match(words, /Chad Ramey is in contention: watch now/);
    assert.match(words, new RegExp(`${cutName} missed the cut`));
    assert.doesNotMatch(words, /\bT?\d+(st|nd|rd|th)?\b,|shots? back|through \d|leads by/, 'a position at level 2');
    await liveCard.screenshot({ path: `${shots}/golf-level2.png` });
    assert.equal(await page.$eval('#f-golf', (s) => s.value), '2');
    // Level 3: positions and the leaderboard without a further warning on the card.
    await page.selectOption('#f-golf', '3');
    await page.click('#spoiler-dlg button[value="ok"]');
    await page.waitForFunction(() => /Chad Ramey T1, tied for the lead, through 14/.test(document.querySelector('.card[data-id^="gf-"] .golf-favs')?.textContent ?? ''));
    await liveCard.locator('.golf-board-btn').click();
    await liveCard.locator('.golf-board table').waitFor();
    await liveCard.screenshot({ path: `${shots}/golf-level3.png` });
    // Remembered after a reload.
    await page.reload();
    await page.waitForFunction(() => /tied for the lead/.test(document.querySelector('.card[data-id^="gf-"] .golf-favs')?.textContent ?? ''));
    assert.deepEqual(page.errors, []);
    await page.close();

    // 🔔 on a golf card: one bell for the whole tournament; the helper gets this phone's level and, at
    // level 2+, the followed golfers in the field (never at level 1).
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await ctx.addInitScript(() => {
        const fake = { endpoint: 'https://fcm.googleapis.com/fcm/send/golf', toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BPub', auth: 'sec' } }; } };
        PushManager.prototype.getSubscription = async () => null;
        PushManager.prototype.subscribe = async () => fake;
      });
      await ctx.grantPermissions(['notifications']);
      const calls = [];
      await ctx.route('https://primetime-push.dbugger85.workers.dev/**', async (r) => {
        calls.push(JSON.parse(r.request().postData() || '{}'));
        await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
      });
      await ctx.route('**/data/events.json', (r) => r.fulfill({ json: { ...real, upcoming: [live, ...real.upcoming.filter((e) => e.sport !== 'golf')] } }));
      await ctx.route('https://site.web.api.espn.com/**', (r) => r.fulfill({ json: board, headers: { 'access-control-allow-origin': '*' } }));
      const bp = await ctx.newPage();
      await bp.goto(base);
      await bp.evaluate(() => localStorage.setItem('pt-prefs', JSON.stringify({ view: 'upcoming', sport: 'golf', golfSpoilers: 1, favs: { teams: [], players: ['Chad Ramey'], f1: false, winter: [] } })));
      await bp.reload();
      const bell = bp.locator(`.card[data-id="${live.id}"] .bell`);
      await bell.click();
      await bp.waitForFunction((id) => document.querySelector(`.card[data-id="${id}"] .bell`)?.getAttribute('aria-pressed') === 'true', live.id);
      assert.deepEqual([calls[0].title, calls[0].level, calls[0].players], ['Austin Championship', 1, []], 'level 1: no golfer names to the helper');
      // Going up to level 2 sends the bell again, now with the followed golfer.
      await openSettings(bp);
      await bp.selectOption('#f-golf', '2');
      await bp.click('#spoiler-dlg button[value="ok"]');
      await bp.waitForFunction(() => document.querySelectorAll('.card .golf-fav').length);
      for (let i = 0; i < 50 && calls.length < 2; i++) await bp.waitForTimeout(100);
      assert.deepEqual([calls[1].level, calls[1].players], [2, ['Chad Ramey']]);
      await bp.close();
      await ctx.close();
    }

    // A replay: the final round rated (the Masters 2025, a playoff), the same for every level, no names.
    const mt = withSeries(parseLeaderboard(JSON.parse(readFileSync(new URL('./fixtures/golf/leaderboard-masters-2025.json', import.meta.url), 'utf8'))));
    const mHoles = holesFromScoreboard(JSON.parse(readFileSync(new URL('./fixtures/golf/holes-masters-2025.json', import.meta.url), 'utf8')).events[0]);
    const mScored = scoreGolf(golfFacts(mHoles, { winner: mt.players.find((p) => p.pos === '1')?.name, major: mt.major, purse: mt.purse }));
    const replay = publishGolf({ ...mt, rounds: roundsOf(mt) }, mScored);
    const rp = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    rp.errors = [];
    rp.on('pageerror', (e) => rp.errors.push(e.message));
    await rp.clock.install({ time: Date.parse('2025-04-20T12:00:00Z') }); // inside "Last year"
    await rp.route('**/data/events.json', (r) => r.fulfill({ json: { ...real, events: [replay, ...real.events.filter((e) => e.sport !== 'golf')] } }));
    await rp.route('**/data/reasons.json', (r) => r.fulfill({ json: { [replay.id]: mScored.reasons } }));
    await rp.route('**/data/results.json', (r) => r.fulfill({ json: { [replay.id]: mScored.result } }));
    await rp.goto(base);
    await rp.evaluate(() => localStorage.setItem('pt-prefs', JSON.stringify({ view: 'replays', sport: 'golf', days: 400, golfSpoilers: 3 })));
    await rp.reload();
    const rc = rp.locator(`.card[data-id="${replay.id}"]`);
    await rc.waitFor();
    assert.equal(await rc.locator('.num').textContent(), mScored.score.toFixed(1));
    assert.equal(await rc.locator('.strip i').count(), 6, 'six blocks');
    assert.match(await rc.locator('.sub').textContent(), /^Major · Final round · Augusta National/);
    const rtext = await rc.innerText();
    for (const p of mHoles.slice(0, 6)) assert.ok(!rtext.includes(p.name.split(' ').at(-1)), `${p.name} on a replay card, even at level 3`);
    await rc.locator('.why-btn').click();
    await rp.click('#spoiler-dlg button[value="ok"]');
    await rc.locator('.why li').first().waitFor();
    assert.match(await rc.locator('.why').innerText(), /playoff/);
    await rc.locator('.why .result-btn').click();
    await rp.click('#spoiler-dlg button[value="ok"]');
    await rc.locator('.result-text').waitFor();
    assert.match(await rc.locator('.result-text').textContent(), /^Rory McIlroy won at -11, beating Justin Rose in a playoff/);
    await rc.screenshot({ path: `${shots}/golf-replay.png` });
    assert.deepEqual(rp.errors, []);
    await rp.close();
  }

  // "🔔 Notify me when it starts": a bell on Coming up cards that haven't started. Our own dialog
  // comes before the browser's question; the push service and the helper are stubbed here.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => {
      const fake = { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BPub', auth: 'sec' } }; } };
      // Like a real browser, the address stays after a reload (the page checks it's still there).
      PushManager.prototype.getSubscription = async () => (localStorage.getItem('e2e-sub') ? fake : null);
      PushManager.prototype.subscribe = async () => { localStorage.setItem('e2e-sub', '1'); return fake; };
    });
    const calls = [];
    await ctx.route('https://primetime-push.dbugger85.workers.dev/**', async (r) => {
      calls.push({ method: r.request().method(), body: JSON.parse(r.request().postData() || '{}') });
      await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.waitForSelector('.card');
    await page.click('#views [data-view="upcoming"]');
    const later = page.locator('.card.soon:not(.live) .bell:not([hidden])').first();
    if (await later.count()) {
      assert.equal(await page.locator('.card.soon.live:not([data-id^="gf-"]) .bell:not([hidden])').count(), 0, 'a bell on a live event (golf bells follow a whole tournament)');
      const id = await later.evaluate((b) => b.closest('.card').dataset.id);
      const bell = page.locator(`.card[data-id="${id}"] .bell`);
      await bell.click();
      await page.waitForSelector('#notify-dlg[open]');
      assert.equal(await page.textContent('#notify-ok'), 'Turn on notifications');
      await page.screenshot({ path: `${shots}/bell-dialog.png` });
      await page.click('#notify-cancel');
      assert.equal(calls.length, 0, 'saved without permission');
      assert.equal(await bell.getAttribute('aria-pressed'), 'false');

      await ctx.grantPermissions(['notifications']);
      await bell.click();
      await page.waitForFunction((i) => document.querySelector(`.card[data-id="${i}"] .bell`)?.getAttribute('aria-pressed') === 'true', id);
      assert.equal(calls[0].method, 'POST');
      assert.equal(calls[0].body.id, id);
      assert.equal(calls[0].body.sub.endpoint, 'https://fcm.googleapis.com/fcm/send/e2e');
      assert.match(calls[0].body.body, /^Starting now/);
      assert.doesNotMatch(JSON.stringify(calls[0].body), /\d+\s*[–-]\s*\d+/, 'a score in the notification');
      await page.locator(`.card[data-id="${id}"]`).screenshot({ path: `${shots}/bell-on.png` });
      await page.reload();
      await page.waitForSelector(`.card[data-id="${id}"] .bell[aria-pressed="true"]`); // remembered
      await page.click(`.card[data-id="${id}"] .bell`);
      await page.waitForSelector(`.card[data-id="${id}"] .bell[aria-pressed="false"]`);
      assert.deepEqual([calls[1].method, calls[1].body.id], ['DELETE', id]);
      // Tennis never names the players in a notification.
      const tennis = page.locator('.card.soon:not(.live)[data-id^="tn-"] .bell:not([hidden])').first();
      if (await tennis.count()) {
        await tennis.click();
        await page.waitForFunction(() => document.querySelector('.card.soon[data-id^="tn-"] .bell[aria-pressed="true"]'));
        const sent = calls.at(-1).body;
        const players = await page.evaluate(async (i) => (await (await fetch('./data/events.json')).json()).upcoming.find((e) => e.id === i).players, sent.id);
        for (const p of players) assert.ok(!sent.title.includes(p) && !sent.body.includes(p), 'a player named in a notification');
      }
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // iPhone outside the installed app: the bell explains that it has to be installed first.
  {
    const ip = await browser.newPage({
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });
    await ip.addInitScript(() => { delete window.PushManager; });
    await ip.goto(base);
    await ip.waitForSelector('.card');
    await ip.click('#views [data-view="upcoming"]');
    const bell = ip.locator('.card.soon:not(.live) .bell:not([hidden])').first();
    if (await bell.count()) {
      await bell.click();
      await ip.waitForSelector('#notify-dlg[open]');
      assert.equal(await ip.textContent('#notify-dlg h2'), 'Install PrimeTime first');
      await ip.screenshot({ path: `${shots}/bell-iphone.png` });
      await ip.click('#notify-extra');
      await ip.waitForSelector('#ios-install-dlg[open]');
    }
    await ip.close();
  }

  // iPhone Safari has no install popup, so the card's Install button shows the steps; ✕ hides it for good.
  const iphone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await iphone.goto(base);
  await iphone.waitForSelector('.card');
  assert.ok(await iphone.$eval('#install-card', (e) => !e.hidden), 'no install card on iPhone');
  await iphone.locator('#install-card').screenshot({ path: `${shots}/install-card.png` });
  await iphone.click('#install-btn');
  await iphone.waitForSelector('#ios-install-dlg[open]');
  await iphone.screenshot({ path: `${shots}/install-steps-iphone.png` });
  await iphone.click('#ios-install-close');
  await iphone.click('#install-hide');
  assert.ok(await iphone.$eval('#install-card', (e) => e.hidden));
  await iphone.reload();
  await iphone.waitForSelector('.card');
  assert.ok(await iphone.$eval('#install-card', (e) => e.hidden), '"Not now" is remembered');
  await iphone.close();

  console.log('e2e passed');
} finally {
  await browser.close();
  server?.kill();
}
