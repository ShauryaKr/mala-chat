// Gives a signed-in user a short-lived pass into the audio room of their own call,
// and tells the translator (through the room's metadata) what to do.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { AccessToken, RoomServiceClient } from 'npm:livekit-server-sdk@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

const publishableKey = () => {
  const raw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  return raw ? (JSON.parse(raw).default as string) : Deno.env.get('SUPABASE_ANON_KEY')!;
};

// Harmless facts about a token (never the token itself), to explain a refusal.
const describeToken = (token: string) => {
  try {
    const [head, body] = token.split('.');
    const decode = (part: string) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    const { alg } = decode(head);
    const claims = decode(body);
    return {
      alg,
      role: claims.role,
      aud: claims.aud,
      iss: claims.iss,
      expiresInSeconds: typeof claims.exp === 'number' ? claims.exp - Math.floor(Date.now() / 1000) : undefined,
      hasSession: typeof claims.session_id === 'string',
    };
  } catch {
    return { unreadable: true, length: token.length };
  }
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  // Everything is read as the user, so the database rules decide what they may see.
  const authorization = request.headers.get('Authorization') ?? '';
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
    global: { headers: { Authorization: authorization } },
  });
  // Checks the login token's signature and expiry (the same check the database makes).
  // It does not ask the sign-in service whether the session row still exists: on the
  // website that row was going missing while the token was still valid.
  const bearer = authorization.replace('Bearer ', '');
  const { data: claimed, error: authError } = await supabase.auth.getClaims(bearer);
  const userId = claimed?.claims?.role === 'authenticated' ? (claimed.claims.sub as string | undefined) : undefined;
  if (!userId) {
    // Log why, without ever logging the token itself.
    console.error('Not signed in', JSON.stringify({ reason: authError?.message, ...describeToken(bearer) }));
    return reply({ error: 'Not signed in' }, 401);
  }

  const { call_id, action } = await request.json().catch(() => ({}));
  if (typeof call_id !== 'string') return reply({ error: 'call_id is required' }, 400);
  const { data: call } = await supabase
    .from('calls').select('id, conversation_id, status').eq('id', call_id).maybeSingle();
  if (call?.status !== 'active') return reply({ error: 'No such call' }, 404);
  const { data: allowed } = await supabase.rpc('can_send', { conv: call.conversation_id });
  if (!allowed) return reply({ error: 'Not allowed' }, 403);

  const url = Deno.env.get('LIVEKIT_URL');
  const apiKey = Deno.env.get('LIVEKIT_API_KEY');
  const apiSecret = Deno.env.get('LIVEKIT_API_SECRET');
  if (!url || !apiKey || !apiSecret) return reply({ error: 'Calls are not set up yet' }, 503);

  // Room settings come from the database, never from the request. Only this
  // server can write them, so nobody can switch translation on by themselves.
  const { data: state } = await supabase.rpc('call_state', { p_call: call.id });
  const metadata = JSON.stringify(state ?? {});
  const rooms = new RoomServiceClient(url.replace(/^ws/, 'http'), apiKey, apiSecret);
  try {
    await rooms.createRoom({ name: call.id, emptyTimeout: 60, maxParticipants: 3, metadata });
    await rooms.updateRoomMetadata(call.id, metadata);
  } catch (error) {
    console.error('LiveKit room error', error);
    return reply({ error: 'Couldn’t reach the call server' }, 502);
  }
  // "sync" only refreshes the settings after someone changed them.
  if (action === 'sync') return reply({ ok: true });

  const token = new AccessToken(apiKey, apiSecret, { identity: userId, ttl: '10m' });
  token.addGrant({ roomJoin: true, room: call.id, canPublish: true, canSubscribe: true });
  return reply({ url, token: await token.toJwt() });
});
