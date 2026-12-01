// Adds a Wikimedia Commons picture to an event card.
// Usage: npm run add-image -- <event-id> <Commons file URL> ["alt text"] ["caption"]
// Reads the author and licence from Commons itself, saves a 1600x900 copy under
// public/img/events/, and writes the image record into data/events.json. Then check the
// card (npm run dev) and adjust "alt", "credit" and "position" by hand if needed.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const [id, url, altArg, captionArg] = process.argv.slice(2);
if (!id || !url) {
  console.error('Usage: npm run add-image -- <event-id> <Commons file URL> ["alt text"] ["caption"]');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const eventsPath = join(root, 'data/events.json');
const data = JSON.parse(readFileSync(eventsPath, 'utf8'));
const event = data.events.find((e) => e.id === id);
if (!event) throw new Error(`No event with id ${id}`);

const m = decodeURIComponent(url).match(/File:([^?#]+)/);
if (!m) throw new Error('Give the Commons file page, like https://commons.wikimedia.org/wiki/File:Example.jpg');
const title = `File:${m[1].replace(/_/g, ' ')}`;
const UA = { 'User-Agent': 'OurKidsClimate-costs/1.0 (add-image script)' };

const api = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=2560&titles=${encodeURIComponent(title)}`;
const page = Object.values((await (await fetch(api, { headers: UA })).json()).query.pages)[0];
if (!page.imageinfo) throw new Error(`Commons has no file called ${title}`);
const info = page.imageinfo[0];
const meta = Object.fromEntries(Object.entries(info.extmetadata).map(([k, v]) => [k, String(v.value).replace(/<[^>]+>/g, '').trim()]));

const licence = meta.LicenseShortName || '';
const ok = /^(CC0|Public domain|CC BY(-SA)? [\d.]+|Attribution)/i.test(licence) && !/NC|ND/.test(licence);
if (!ok) throw new Error(`Licence "${licence}" isn't one we can use (need public domain, CC0, CC BY or CC BY-SA)`);

const img = await fetch(info.thumburl || info.url, { headers: UA });
if (!img.ok) throw new Error(`Download failed: ${img.status} (Commons rate-limits; wait a minute and retry)`);
const file = `/img/events/${id}.jpg`;
await sharp(Buffer.from(await img.arrayBuffer()))
  .resize(1600, 900, { fit: 'cover', position: 'attention' })
  .jpeg({ quality: 78, mozjpeg: true })
  .toFile(join(root, 'public', file));

const date = (meta.DateTimeOriginal || '').replace(/\s*\(.*\)$/, '');
event.image = {
  file,
  position: 'center',
  alt: altArg || meta.ImageDescription.slice(0, 160),
  credit: captionArg || `${meta.ObjectName || m[1].replace(/\.\w+$/, '')}${date ? `, ${date}` : ''}. ${meta.Artist ? `Image: ${meta.Artist}` : ''}`.trim(),
  licence,
  licence_url: meta.LicenseUrl || null,
  source_url: info.descriptionurl,
};
writeFileSync(eventsPath, JSON.stringify(data, null, 2) + '\n');
console.log(`Saved public${file} and the image record for ${id}:`);
console.log(event.image);
