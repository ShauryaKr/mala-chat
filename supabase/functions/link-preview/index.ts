// Link preview: reads the page behind a link (title, picture, site name) so the app can show a card.
// Only signed-in people can use it. It refuses addresses inside private networks, follows at most 3 redirects,
// waits at most 5 seconds and reads at most 300 KB.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_BYTES = 300_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

const key = (dictionary: string, legacy: string) => {
  const raw = Deno.env.get(dictionary);
  return raw ? (JSON.parse(raw).default as string) : Deno.env.get(legacy)!;
};

/** True for addresses that are not on the public internet. */
function isPrivateIp(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const lower = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPrivateIp(mapped[1]);
  return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
}

async function assertPublic(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web links');
  if (url.username || url.password) throw new Error('Link has a login in it');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Private address');
  if (/^[\d.]+$/.test(host) || host.includes(':')) {
    if (isPrivateIp(host)) throw new Error('Private address');
    return;
  }
  if (typeof Deno.resolveDns !== 'function') return;
  for (const type of ['A', 'AAAA'] as const) {
    try {
      const found = await Deno.resolveDns(host, type);
      if (found.some((ip) => isPrivateIp(ip))) throw new Error('Private address');
    } catch (problem) {
      if (problem instanceof Error && problem.message === 'Private address') throw problem;
    }
  }
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&([a-z]+);/gi, (whole, name) => entities[name.toLowerCase()] ?? whole)
    .replace(/\s+/g, ' ')
    .trim();

async function readPage(start: URL): Promise<{ html: string; finalUrl: URL; type: string }> {
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(current);
    const response = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MalaChatLinkPreview/1.0; +https://mala.chat)',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en',
      },
    });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      current = new URL(response.headers.get('location')!, current);
      continue;
    }
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !response.body || !/html|xml/i.test(type)) {
      await response.body?.cancel();
      return { html: '', finalUrl: current, type };
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.length;
    }
    await reader.cancel().catch(() => undefined);
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    return { html: new TextDecoder('utf-8', { fatal: false }).decode(bytes), finalUrl: current, type };
  }
  throw new Error('Too many redirects');
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return out;
}

function parse(html: string, base: URL) {
  const meta: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const a = attributes(tag);
    const name = (a.property ?? a.name ?? '').toLowerCase();
    if (name && a.content && !(name in meta)) meta[name] = a.content;
  }
  // The site's icon: a touch icon first, then a PNG/SVG icon. Old-style .ico files often don't show on phones, so those are skipped.
  let icon = '';
  let plain = '';
  for (const [tag] of html.matchAll(/<link\s[^>]*>/gi)) {
    const a = attributes(tag);
    const rel = (a.rel ?? '').toLowerCase();
    if (a.href && /apple-touch-icon/.test(rel)) { icon = a.href; break; }
    if (a.href && /(^|\s)icon(\s|$)/.test(rel) && !plain && !/\.ico(\?|$)/i.test(a.href) && !/image\/(x-icon|vnd\.microsoft\.icon)/i.test(a.type ?? '')) plain = a.href;
  }
  if (!icon) icon = plain;
  // No usable icon on the page: use a favicon lookup for the site, so there is always a picture.
  const fallbackIcon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(base.hostname)}&sz=128`;
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const title = decode(meta['og:title'] ?? meta['twitter:title'] ?? titleTag ?? '').slice(0, 200);
  const site = decode(meta['og:site_name'] ?? '').slice(0, 80);
  const description = decode(meta['og:description'] ?? meta['twitter:description'] ?? meta['description'] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const httpsUrl = (raw: string | undefined, max: number): string | null => {
    if (!raw) return null;
    try {
      const resolved = new URL(decode(raw), base);
      return resolved.protocol === 'https:' ? resolved.toString().slice(0, max) : null;
    } catch {
      return null;
    }
  };
  const picture = meta['og:image'] ?? meta['og:image:url'] ?? meta['twitter:image'];
  const pageIcon = httpsUrl(icon, 600) ?? fallbackIcon;
  const image = httpsUrl(picture, 600) ?? pageIcon;
  const siteIcon = pageIcon.slice(0, 300);
  // A small square card is used when the only picture is the site's icon, or the page says its picture is not wide.
  const width = Number(meta['og:image:width']);
  const height = Number(meta['og:image:height']);
  const small = !httpsUrl(picture, 600) || (width > 0 && height > 0 && width / height < 1.3);
  return { title: title || null, site: site || null, image, description: description || null, icon: siteIcon, small };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'));
  const authorization = request.headers.get('Authorization') ?? '';
  const { data: claimed } = await admin.auth.getClaims(authorization.replace('Bearer ', ''));
  const userId = claimed?.claims?.role === 'authenticated' ? (claimed.claims.sub as string | undefined) : undefined;
  if (!userId) return reply({ error: 'Not signed in' }, 401);

  const body = await request.json().catch(() => ({}));
  const input = typeof body.url === 'string' ? body.url.trim().slice(0, 2000) : '';
  let url: URL;
  try {
    url = new URL(input);
    await assertPublic(url);
  } catch {
    return reply({ error: 'That link can’t be previewed.' }, 400);
  }

  try {
    const { html, finalUrl, type } = await readPage(url);
    const host = url.hostname.replace(/^www\./, '');
    // A link straight to a picture previews as that picture.
    if (/^image\//i.test(type) && finalUrl.protocol === 'https:') {
      return reply({ url: input, title: null, image: finalUrl.toString(), site: host, small: false });
    }
    const found = parse(html, finalUrl);
    return reply({ url: input, title: found.title, image: found.image, site: found.site ?? host, description: found.description, icon: found.icon, small: found.small });
  } catch {
    // Slow, blocked or broken sites simply get no card. The link itself still works.
    return reply({ url: input, title: null, image: null, site: url.hostname.replace(/^www\./, '') });
  }
});
