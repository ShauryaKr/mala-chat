// AI for posts: translating captions and comments, explaining a post and checking its facts. See handler.mjs.
// Uses the same secrets as "translate" (GEMINI_API_KEY) and "posts" (the four R2 ones). No key ever reaches the app.
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
import { createClient } from 'npm:@supabase/supabase-js@2';

import { r2FromSecrets } from '../_shared/r2.mjs';
import { DEFAULT_MODEL } from '../translate/gemini.mjs';
import { answer } from './handler.mjs';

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
const url = Deno.env.get('SUPABASE_URL')!;
const r2 = r2FromSecrets((name: string) => Deno.env.get(name));

/** One request to Gemini. Null when it fails. */
async function ask(request: unknown) {
  const model = Deno.env.get('GEMINI_MODEL') ?? DEFAULT_MODEL;
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': Deno.env.get('GEMINI_API_KEY')! },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(60_000),
  }).catch((problem) => {
    console.error('Gemini not reached', problem);
    return null;
  });
  if (!response) return null;
  if (!response.ok) {
    console.error('Gemini error', response.status, await response.text());
    return null;
  }
  return await response.json();
}

/** A stored file, or null if it is missing or bigger than `room` bytes. */
async function load(path: string, room: number) {
  const response = await fetch(await r2!.viewLink(path));
  const size = Number(response.headers.get('content-length') ?? NaN);
  if (!response.ok || !(size <= room)) {
    await response.body?.cancel();
    return null;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { size: bytes.length, type: (response.headers.get('content-type') ?? 'image/jpeg').split(';')[0], base64: encodeBase64(bytes) };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  const admin = createClient(url, key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'));
  const authorization = request.headers.get('Authorization') ?? '';
  const { data: claimed } = await admin.auth.getClaims(authorization.replace('Bearer ', ''));
  const userId = claimed?.claims?.role === 'authenticated' ? (claimed.claims.sub as string | undefined) : undefined;
  if (!userId) return reply({ error: 'Not signed in' }, 401);
  if (!r2 || !Deno.env.get('GEMINI_API_KEY')) return reply({ error: 'Ask AI isn’t set up yet.' }, 503);

  // Runs as the person who asked, so the database decides what they may see.
  const asUser = createClient(url, key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), { global: { headers: { Authorization: authorization } } });
  const { status, body } = await answer({ body: await request.json().catch(() => ({})), userId, asUser, admin, ask, load });
  return reply(body, status);
});
