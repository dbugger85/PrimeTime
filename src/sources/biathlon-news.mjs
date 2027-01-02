// The quick biathlon score: the first news article about a race on biathlon.com.ua (Ukrainian), which
// is out minutes after the finish, while the full result page can take hours (Pokljuka, 2 January
// 2027: the article came at 11:56 UTC and said "full results later"). Same site and terms as
// biathlon-ua.mjs: a link to biathlon.com.ua is required, and robots.txt allows these pages.
//   /news.php              the latest 30 headlines: "Поклюка-2027. Результати чоловічої естафети"
//   /comments/14784-…      one article, with the result as numbered lines under a heading:
//                            "Естафета. Чоловіки" / "1. Чехія (0+6) 1:21:17,6" / "2. Франція (0+7) +6,3"
//
// Articles are written by hand and short: the top 6 in relays (misses only as a total), the top 3 in
// the other races. Not who led, nor how many finished close. So these scores are `limited`, have no
// strip (`noStrip`), and are replaced once the full result is out. Anything that doesn't look right
// gives null, and the app waits for the full result as before.

import { createHash } from 'node:crypto';
import { getText } from '../http.mjs';
import { utcFromLocal } from './biathlon-calendar.mjs';

const SITE = 'https://www.biathlon.com.ua/';
const isRelay = (disc) => disc === 'RL' || disc === 'SR';
const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&hellip;/g, '…').replace(/&rsquo;|&#0?39;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const seconds = (s) => s.replace(',', '.').split(':').reduce((a, p) => a * 60 + Number(p), 0);

// Our place names (as in the calendar) -> how the headlines start. IBU Cup races can be held the same
// day, so the place must match. A World Cup place that's not here only misses out on the quick score.
const PLACES = [
  [/kontiolahti/i, /^Контіолахті/i], [/hochfilzen/i, /^[ХГ]охфільцен/i], [/annecy|bornand/i, /^(Анн?есі|Ансі|Ле[- ]Гран)/i],
  [/pokljuka/i, /^Поклюка/i], [/ruhpolding/i, /^Рупольд[иі]нг/i], [/antholz|anterselva/i, /^(Антерсельва|Антхольц|Антгольц)/i],
  [/oberhof/i, /^Обер[хг]оф/i], [/holmenkollen|oslo/i, /^(Холменколлен|Голменколлен|Осло)/i], [/otep/i, /^Отепя/i],
  [/nov.\s+m/i, /^Нове[- ]М[єе]сто/i], [/stersund/i, /^Е?[оес]*ст[еє]рсунд/i], [/lenzerheide/i, /^Ленцерха?[йі]де/i],
];
const placeFits = (title, { place, code }) => (code === 'CH__' && /^ЧС-/.test(title)) || (code === 'OG__' && /^(Олімпіада|ОІ)-/.test(title))
  || PLACES.some(([ours, theirs]) => ours.test(place) && theirs.test(title));

// "Гонка переслідування. Чоловіки" or "Результати чоловічої гонки переслідування" -> { cat: 'SM', disc: 'PU' }; else null.
export function codesOf(text) {
  if (/юніор|юнак|юнац|дівчат|старт[уі]?\s*-\s*60|супер/i.test(text)) return null;
  const disc = /одиночн\S* змішан/i.test(text) ? 'SR' : /естафет/i.test(text) ? 'RL' : /переслідуван/i.test(text) ? 'PU'
    : /мас-старт/i.test(text) ? 'MS' : /індивідуальн/i.test(text) ? 'IN' : /спринт/i.test(text) ? 'SP' : null;
  const men = /чолові/i.test(text);
  const women = /жін(ок|оч|к)/i.test(text);
  const cat = /змішан/i.test(text) ? 'MX' : men === women ? null : men ? 'SM' : 'SW';
  return disc && cat ? { cat, disc } : null;
}
const sameRace = (codes, ref) => codes?.cat === ref.cat && codes.disc === (ref.discipline === 'SI' ? 'IN' : ref.discipline);

// The headlines page -> the address of this race's article, or null.
export function articleFor(html, ref) {
  for (const [, path, raw] of html.matchAll(/<a href="(comments\/\d+[^"]*)"[^>]*>([^<]+)<\/a>/g)) {
    const title = plain(raw);
    if (/результати/i.test(title) && placeFits(title, ref) && sameRace(codesOf(title), ref)) return SITE + encodeURI(path);
  }
  return null;
}

// "2. Франція (0+7) +6,3" -> { rank: 2, name: 'Франція', shots: [0, 7], behind: 6.3 }. The winner's line has the full time.
function rowOf(line) {
  const text = plain(line);
  const m = /^(\d{1,3})\.\s*(.+?)\s*\((\d{1,2}(?:\+\d{1,2})+)\)\s*(\+?)\s*((?:\d{1,2}:){0,2}\d{1,2},\d)$/.exec(text);
  if (!m || (m[1] === '1') === (m[4] === '+')) return null;
  return { rank: Number(m[1]), name: m[2], profile: /profile\/(\d+)/.exec(line)?.[1] ?? null, shots: m[3].split('+').map(Number), behind: m[1] === '1' ? 0 : seconds(m[5]) };
}

// An article -> the race's top rows in order, or null if it isn't about this race, was published
// before it or much later, or the lines aren't a sensible result.
export function rowsFromArticle(html, ref) {
  const at = /news_date>\s*(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(html)?.slice(1).map(Number); // Kyiv time, the same as Finland's
  const body = /<span class="news_text news_text525">([\s\S]*?)<h1|<span class="news_text news_text525">([\s\S]*)/i.exec(html);
  if (!at || !body) return null;
  const published = Date.parse(utcFromLocal({ year: at[0], month: at[1] - 1, day: at[2], hour: at[3], minute: at[4] }, 'FIN'));
  const age = published - Date.parse(ref.start);
  if (!(age > 0 && age < 12 * 3600e3)) return null;
  const lines = (body[1] ?? body[2]).split(/<br\s*\/?>/i);
  const from = lines.findIndex((l) => { const t = plain(l); return t.length < 60 && !/^\d/.test(t) && sameRace(codesOf(t), ref); });
  if (from < 0) return null;
  const rows = [];
  for (const line of lines.slice(from + 1)) {
    const row = rowOf(line);
    if (!row || row.rank !== rows.length + 1) break; // "…", then only the Ukrainians
    rows.push(row);
  }
  const relay = isRelay(ref.discipline);
  const shots = relay || ref.discipline === 'SP' ? 2 : 4;
  const ok = rows.length >= (relay ? 6 : 3) && rows.every((r, i) => r.shots.length === shots && (!i || r.behind >= rows[i - 1].behind));
  return ok ? rows : null;
}

// The facts for scoreBiathlon(). What the article doesn't say stays unknown.
export function factsFrom(discipline, rows) {
  const relay = isRelay(discipline);
  return {
    format: discipline, h2h: !['SP', 'IN', 'SI'].includes(discipline), relay,
    limited: true, noStrip: true,
    gapP2: rows[1].behind, gapP3: rows[2].behind, gapP4: rows[3]?.behind ?? null,
    within10: rows.filter((r) => r.behind <= 10).length, // at least this many
    within30: rows.filter((r) => r.behind <= 30).length,
    missesByStage: [], leaders: [], leadChanges: 0, lastShootingLeaderWon: null, winnerStart: null, winnerWorst: 1,
    result: rows.slice(0, 3).map((r, i) => `${i + 1}. ${r.name}${i ? ` +${r.behind.toFixed(1)} s` : ''}${relay ? '' : ` (${r.shots.join('+')})`}`).join(', '),
  };
}

// Names in our letters: nations by their Ukrainian names, athletes from their profile page on the site.
const english = new Intl.DisplayNames(['en'], { type: 'region' });
const ukrainian = new Intl.DisplayNames(['uk'], { type: 'region' });
const NATIONS = new Map(['NO', 'FR', 'SE', 'IT', 'AT', 'FI', 'PL', 'UA', 'SI', 'EE', 'CA', 'BE', 'SK', 'LT', 'LV', 'BG', 'RO', 'JP', 'KR', 'CN', 'KZ', 'HR', 'GB', 'MD', 'GL', 'DE', 'CH', 'CZ', 'RS', 'BA', 'GR', 'ES', 'NL', 'DK']
  .map((c) => [ukrainian.of(c).toLowerCase(), english.of(c)]).concat([['сша', 'USA']]));
const titleCase = (s) => s.split(' ').map((w) => (w.length > 1 && w === w.toUpperCase() ? w.toLowerCase().replace(/(^|[-'])\p{L}/gu, (c) => c.toUpperCase()) : w)).join(' ');
async function named(rows, relay, get) {
  const out = [];
  for (const [i, r] of rows.entries()) {
    let name = relay ? NATIONS.get(r.name.toLowerCase()) : null;
    if (!relay && i < 3 && r.profile) name = titleCase(plain(/<h1>([^<]+)</i.exec(await get(`${SITE}en/profile/${r.profile}-`, { gapMs: 1000 }).catch(() => ''))?.[1] ?? ''));
    out.push({ ...r, name: name || r.name });
  }
  return out;
}

let headlines = null; // read once a run
async function findRows(ref, get) {
  headlines ??= await get(`${SITE}news.php`, { gapMs: 1000 });
  const url = articleFor(headlines, ref);
  return url ? rowsFromArticle(await get(url, { gapMs: 1000 }), ref) : null;
}
const facts = async (ref, rows, get) => factsFrom(ref.discipline, await named(rows, isRelay(ref.discipline), get));

// For the full build (the last resort): only for races of the last day, as older articles leave the first page.
export async function fetchFacts(ref, get = getText) {
  if (Date.now() - Date.parse(ref.start) > 24 * 3600e3) return null;
  const rows = await findRows(ref, get);
  return rows && facts(ref, rows, get);
}

// For the 5-minute check: like look() in biathlon-ua.mjs, facts only once two looks in a row agree.
// Adds to `seen`: { news, newsMark } (when an article with a result was first seen, and its fingerprint).
export async function look(ref, seen, now, get = getText) {
  const rows = await findRows(ref, get);
  if (!rows) return { facts: null, seen };
  const newsMark = createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 12);
  const next = { start: ref.start, ...seen, news: seen?.news ?? now.toISOString(), newsMark };
  return { facts: seen?.newsMark === newsMark ? await facts(ref, rows, get) : null, seen: next };
}
