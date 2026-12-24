// Talks to Cloudflare R2 (where post photos and videos are kept) with its S3-style signed requests.
// Links are signed here on the server, so the keys never reach the app.

const encoder = new TextEncoder();
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
async function hmac(key, text) {
  const imported = await crypto.subtle.importKey('raw', typeof key === 'string' ? encoder.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', imported, encoder.encode(text));
}
/** Percent-encoding the way S3 wants it. */
const encode = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function makeR2({ endpoint, bucket, accessKeyId, secretAccessKey, fetch: send = fetch }) {
  // Accepts the address with or without a path or a slash at the end.
  const origin = new URL(endpoint.trim()).origin;
  const host = new URL(origin).host;
  const signingKeys = new Map();

  function signingKey(day) {
    if (!signingKeys.has(day)) {
      signingKeys.clear();
      signingKeys.set(day, (async () => {
        const date = await hmac(`AWS4${secretAccessKey}`, day);
        const region = await hmac(date, 'auto');
        return hmac(await hmac(region, 's3'), 'aws4_request');
      })());
    }
    return signingKeys.get(day);
  }

  /** A link that allows one kind of request on one file until it runs out. */
  async function sign(method, path, { seconds = 900, now = new Date(), type, query = {} } = {}) {
    const time = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const day = time.slice(0, 8);
    const scope = `${day}/auto/s3/aws4_request`;
    // The content type is part of the signature, so nothing else can be uploaded with the link.
    const headers = { ...(type ? { 'content-type': type } : {}), host };
    const signed = Object.keys(headers).sort().join(';');
    const params = {
      ...query,
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${accessKeyId}/${scope}`,
      'X-Amz-Date': time,
      'X-Amz-Expires': String(seconds),
      'X-Amz-SignedHeaders': signed,
    };
    const search = Object.keys(params).sort().map((name) => `${encode(name)}=${encode(params[name])}`).join('&');
    const place = `/${encode(bucket)}${path ? `/${path.split('/').map(encode).join('/')}` : ''}`;
    const request = [method, place, search, ...Object.keys(headers).sort().map((name) => `${name}:${headers[name]}`), '', signed, 'UNSIGNED-PAYLOAD'].join('\n');
    const words = ['AWS4-HMAC-SHA256', time, scope, await sha256(request)].join('\n');
    return `${origin}${place}?${search}&X-Amz-Signature=${hex(await hmac(await signingKey(day), words))}`;
  }

  return {
    sign,
    /** Lets the app upload one file of one type, for an hour. */
    uploadLink: (path, type) => sign('PUT', path, { type, seconds: 3600 }),
    /**
     * A link to see a file. It is signed as if at the start of the hour, so the same file keeps the same link for an
     * hour and phones and browsers don't download it again. It works for 2 to 3 hours.
     */
    viewLink(path, now = new Date()) {
      const hour = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
      return sign('GET', path, { seconds: 3 * 3600, now: hour });
    },
    /** Size and type of a stored file, or null if it isn't there. */
    async look(path) {
      const response = await send(await sign('HEAD', path), { method: 'HEAD', headers: { 'accept-encoding': 'identity' } });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`R2 HEAD ${response.status}`);
      return { size: Number(response.headers.get('content-length') ?? 0), type: (response.headers.get('content-type') ?? '').split(';')[0] };
    },
    /** Erases files. A file that is already gone counts as erased. */
    async erase(paths) {
      for (let from = 0; from < paths.length; from += 10) {
        await Promise.all(paths.slice(from, from + 10).map(async (path) => {
          const response = await send(await sign('DELETE', path), { method: 'DELETE' });
          await response.body?.cancel();
          if (!response.ok && response.status !== 404) throw new Error(`R2 DELETE ${response.status}`);
        }));
      }
    },
    /** Up to 1,000 files whose path starts with `prefix`. */
    async list(prefix) {
      const response = await send(await sign('GET', '', { query: { 'list-type': '2', prefix } }));
      if (!response.ok) throw new Error(`R2 LIST ${response.status}`);
      // Our paths only have letters, numbers, dashes, dots and slashes, so nothing in them is escaped.
      return [...(await response.text()).matchAll(/<Key>([^<]+)<\/Key>/g)].map((found) => found[1]);
    },
  };
}

/** R2 with the four secrets saved in Supabase, or null when they aren't all there. */
export function r2FromSecrets(get) {
  const [endpoint, bucket, accessKeyId, secretAccessKey] = ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].map((name) => get(name)?.trim());
  return endpoint && bucket && accessKeyId && secretAccessKey ? makeR2({ endpoint, bucket, accessKeyId, secretAccessKey }) : null;
}
