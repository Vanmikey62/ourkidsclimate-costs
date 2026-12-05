// Sitemap for search engines (listed in public/robots.txt): the tracker, Methods and one page per event.
import { EVENTS, UPDATED } from '../lib/data.js';

const SITE = 'https://ourkidsclimate.ca';
export function GET() {
  const urls = ['/', '/methods/', ...EVENTS.map((e) => `/events/${e.id}/`)];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}
</urlset>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
