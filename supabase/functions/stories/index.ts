// Stories: sharing one, the row on Home, and links to see them. See handler.mjs. Files are uploaded with "posts".
// Needs four secrets: R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT and R2_BUCKET.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { r2FromSecrets } from '../_shared/r2.mjs';
import { answer } from './handler.mjs';

declare const EdgeRuntime: { waitUntil: (work: Promise<unknown>) => void };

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

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  const admin = createClient(url, key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'));
  const authorization = request.headers.get('Authorization') ?? '';
  const { data: claimed } = await admin.auth.getClaims(authorization.replace('Bearer ', ''));
  const userId = claimed?.claims?.role === 'authenticated' ? (claimed.claims.sub as string | undefined) : undefined;
  if (!userId) return reply({ error: 'Not signed in' }, 401);
  if (!r2) return reply({ error: 'Photo storage isn’t set up yet.' }, 503);

  // Runs as the person who asked, so the database decides what they may see.
  const asUser = createClient(url, key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), { global: { headers: { Authorization: authorization } } });
  const { status, body } = await answer({ body: await request.json().catch(() => ({})), userId, r2, asUser, admin,
    later: (work: Promise<unknown>) => EdgeRuntime.waitUntil(work) });
  return reply(body, status);
});
