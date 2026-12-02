// GET /api/document?url=https://www.sec.gov/Archives/...: the exhibit's text, decoded to UTF-8. The browser
// parses it, so the same parser serves EDGAR documents and uploaded files.
import { clientIp, handler, query, rateLimit } from '../server/http.mjs';
import { fetchDocument } from '../server/sec.mjs';

export default handler(async (req, res) => {
  rateLimit(`document:${clientIp(req)}`, 40, 10 * 60_000);
  const html = await fetchDocument(query(req).url);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=2592000, immutable'); // filed exhibits never change
  res.end(html);
});
