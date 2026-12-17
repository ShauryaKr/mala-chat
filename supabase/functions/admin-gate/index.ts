// The admin gate. Checks the admin username and password on the server,
// and hands back a signed pass that the website keeps for 12 hours.
// Set ADMIN_USERNAME, ADMIN_PASSWORD_HASH and ADMIN_TOKEN_SECRET with scripts/make-admin-hash.mjs.
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  checkLogin,
  checkToken,
  isLocked,
  makeToken,
  WINDOW_MINUTES,
} from './gate.mjs';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });

const secretKey = () => {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  return raw ? (JSON.parse(raw).default as string) : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
};

const PASS_HOURS = 12;

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  // If anything is missing the gate stays shut.
  const adminUser = Deno.env.get('ADMIN_USERNAME');
  const adminHash = Deno.env.get('ADMIN_PASSWORD_HASH');
  const tokenSecret = Deno.env.get('ADMIN_TOKEN_SECRET');
  if (!adminUser || !adminHash || !tokenSecret || tokenSecret.length < 32) {
    return reply({ error: 'The admin gate is not set up yet.' }, 503);
  }

  const body = await request.json().catch(() => ({}));

  if (body.action === 'check') {
    return reply({ ok: await checkToken(tokenSecret, body.token) });
  }
  if (body.action !== 'login') return reply({ error: 'Unknown request' }, 400);

  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey());
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();
  const count = (query: { count: number | null; error: unknown }) => (query.error ? null : query.count ?? 0);
  const [fromAddress, inTotal] = await Promise.all([
    db.from('admin_gate_failures').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('at', since),
    db.from('admin_gate_failures').select('id', { count: 'exact', head: true }).gte('at', since),
  ]).then(([a, b]) => [count(a), count(b)]);
  // If the tries can't be counted, nobody gets in.
  if (fromAddress === null || inTotal === null) return reply({ error: 'Try again in a moment.' }, 503);
  if (isLocked(fromAddress, inTotal)) {
    return reply({ error: `Too many wrong tries. Wait ${WINDOW_MINUTES} minutes and try again.` }, 429);
  }

  // Counted before it is checked, so several tries at once can't slip through.
  const noted = await db.from('admin_gate_failures').insert({ ip }).select('id').single();
  if (noted.error) return reply({ error: 'Try again in a moment.' }, 503);

  const ok = await checkLogin(
    { username: String(body.username ?? '').slice(0, 200), password: String(body.password ?? '').slice(0, 200) },
    { adminUser, adminHash },
  );
  if (!ok) return reply({ error: 'Wrong username or password.' }, 401);

  await db.from('admin_gate_failures').delete().eq('ip', ip);
  // Old rows are not needed any more.
  await db.from('admin_gate_failures').delete().lt('at', new Date(Date.now() - 86_400_000).toISOString());
  return reply({ token: await makeToken(tokenSecret, PASS_HOURS * 3600) });
});
