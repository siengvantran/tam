// Finding an act's photo (and a Bandcamp player) from the links they sent us, so a page made from an
// email or EPK isn't bare (Vivian, 29 Dec: "make good use of it, including their bio, photos, music,
// videos, social links"). Best effort and quick: a press photo linked in the kit, else the picture
// their Spotify, Bandcamp or website shares (og:image), else their YouTube video's thumbnail.
// The fetcher is injectable (ctx.webFetch), so tests never touch the network.

import dns from 'node:dns/promises';
import net from 'node:net';

export const PHOTO_KB = 600; // the most an artist photo can be (as for uploads)
const MAX_HTML = 800 * 1024;
const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.watch|tiktok\.com|youtube\.com|youtu\.be|twitter\.com|x\.com|threads\.net|soundcloud\.com|music\.apple\.com|open\.spotify\.com|spotify\.com|vimeo\.com|linktr\.ee|google\.com|drive\.google\.com|dropbox\.com|wetransfer\.com)$/i;

// no fetching anything on our own network or the cloud's metadata address
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const s = ip.toLowerCase();
  return s === '::1' || s === '::' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80') || (s.startsWith('::ffff:') && privateIp(s.slice(7)));
}
async function safeHost(host) {
  if (!host || /^(localhost|.*\.local|.*\.internal)$/i.test(host)) return false;
  if (net.isIP(host)) return !privateIp(host);
  const all = await dns.lookup(host, { all: true }).catch(() => []);
  return all.length > 0 && all.every((x) => !privateIp(x.address));
}

// The real fetcher: https only, public hosts only, a few redirects, a short timeout and a size cap.
// Resolves to { url, type, body } or null; never throws.
export function webFetcher({ timeoutMs = 6000 } = {}) {
  return async function webFetch(url, { maxBytes = MAX_HTML, accept = '*/*' } = {}) {
    try {
      let u = new URL(url);
      for (let hop = 0; hop < 4; hop++) {
        if (u.protocol !== 'https:' || !(await safeHost(u.hostname))) return null;
        const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { accept, 'user-agent': 'Mozilla/5.0 (compatible; TAM-artist-pages)' } });
        if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
        if (!r.ok || Number(r.headers.get('content-length') || 0) > maxBytes) return null;
        const chunks = [];
        let n = 0;
        for await (const c of r.body) { n += c.length; if (n > maxBytes) return null; chunks.push(c); }
        return { url: u.href, type: String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), body: Buffer.concat(chunks) };
      }
    } catch { /* timeouts, DNS, TLS: try the next place */ }
    return null;
  };
}

// what an image's bytes are (never trust the content-type alone)
export function imageType(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return '';
}

const attr = (tag, name) => { const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? (m[2] ?? m[3]) : ''; };
const unent = (s) => String(s || '').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// A page's share picture, and (on Bandcamp) the album or track its player plays.
export function pageMeta(html, base) {
  const out = { image: '', bandcamp: null };
  for (const tag of String(html || '').match(/<meta\b[^>]*>/gi) || []) {
    const key = (attr(tag, 'property') || attr(tag, 'name')).toLowerCase();
    const content = unent(attr(tag, 'content'));
    if (!out.image && ['og:image', 'og:image:secure_url', 'twitter:image'].includes(key) && content) { try { out.image = new URL(content, base).href; } catch { /* skip */ } }
    if (key === 'bc-page-properties') {
      try { const p = JSON.parse(content); if (['a', 't'].includes(p.item_type) && Number.isSafeInteger(p.item_id)) out.bandcamp = { type: p.item_type === 'a' ? 'album' : 'track', id: p.item_id }; } catch { /* skip */ }
    }
  }
  if (out.image.startsWith('http:')) out.image = out.image.replace(/^http:/, 'https:');
  return out;
}

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const isSpotifyArtist = (u) => /^https:\/\/open\.spotify\.com\/(intl-[\w-]+\/)?artist\//i.test(u);
const isBandcamp = (u) => /(^|\.)bandcamp\.com$/i.test(hostOf(u));
const isWebsite = (u) => hostOf(u) && !SOCIAL.test(hostOf(u)) && !isBandcamp(u);

// Look for a photo, best effort. kit: image links from the press kit; links: their public links; youtube: a video id.
// Resolves to { photo: { type, body, from } | null, bandcamp: { url, type, id } | null }.
export async function findMedia(fetcher, { kit = [], links = [], youtube = '', photo = true } = {}) {
  const out = { photo: null, bandcamp: null };
  if (!fetcher) return out;
  const image = async (url, from) => {
    if (out.photo || !/^https:\/\//.test(url)) return;
    const r = await fetcher(url, { maxBytes: PHOTO_KB * 1024, accept: 'image/*' });
    const type = r && imageType(r.body);
    if (type && r.body.length >= 2048) out.photo = { type, body: r.body, from };
  };
  if (photo) for (const u of kit.slice(0, 3)) await image(u, 'press kit');
  const pages = [
    ...links.filter(isSpotifyArtist).slice(0, 1).map((u) => [u, 'Spotify']),
    ...links.filter(isBandcamp).slice(0, 1).map((u) => [u, 'Bandcamp']),
    ...links.filter(isWebsite).slice(0, 1).map((u) => [u, 'their website']),
  ];
  for (const [u, from] of pages) {
    if (out.photo && (out.bandcamp || from !== 'Bandcamp')) continue;
    const r = await fetcher(u, { accept: 'text/html' });
    if (!r || !/html/.test(r.type || 'text/html')) continue;
    const meta = pageMeta(r.body.toString('utf8'), r.url || u);
    if (from === 'Bandcamp' && meta.bandcamp) out.bandcamp = { url: u, ...meta.bandcamp };
    if (photo && meta.image) await image(meta.image, from);
  }
  if (photo && youtube && /^[\w-]{11}$/.test(youtube)) await image(`https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`, 'YouTube');
  return out;
}
