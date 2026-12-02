// GET /api/companies?q=sinclair: companies on SEC EDGAR matching a name or ticker.
import { clientIp, handler, query, rateLimit, sendJson } from '../server/http.mjs';
import { searchEntities } from '../server/sec.mjs';

export default handler(async (req, res) => {
  rateLimit(`companies:${clientIp(req)}`, 120, 10 * 60_000);
  const results = await searchEntities(query(req).q);
  sendJson(res, 200, { results }, 'public, max-age=300, s-maxage=3600');
});
