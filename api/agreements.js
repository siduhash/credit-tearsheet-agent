// GET /api/agreements?cik=0001971213: the company's credit-agreement exhibits on EDGAR, the latest full
// agreement picked, and the amendments filed after it.
import { clientIp, handler, query, rateLimit, sendJson } from '../server/http.mjs';
import { findAgreements } from '../server/sec.mjs';

export default handler(async (req, res) => {
  rateLimit(`agreements:${clientIp(req)}`, 30, 10 * 60_000);
  const result = await findAgreements(query(req).cik);
  sendJson(res, 200, result, 'public, max-age=600, s-maxage=21600');
});
