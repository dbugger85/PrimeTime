// Where football xG and team stats come from: ESPN first (espn-xg.mjs, since 2026-12-09), then
// FotMob (fotmob.mjs: it has answered 401 to scripts since 2026-12-01, but costs only one failed
// request a day while it does, and comes back by itself if FotMob opens up again).
// Returns { xg, stats, source: 'espn' | 'fotmob' } (xg and stats may be null) or null; never throws.

import { espnXgFor } from './espn-xg.mjs';
import { fotmobFor } from './fotmob.mjs';

// `match` is a fetchDay() match ({ espnId, home, away, start }), `summary` its ESPN summary.
export async function xgFor(compKey, match, summary) {
  const espn = await espnXgFor(compKey, match.espnId, summary);
  if (espn?.xg) return { ...espn, source: 'espn' };
  const fm = await fotmobFor(match);
  if (fm?.xg) return { ...fm, source: 'fotmob' };
  if (espn) return { ...espn, source: 'espn' }; // team stats alone, from whichever has them
  return fm ? { ...fm, source: 'fotmob' } : null;
}
