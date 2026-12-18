// Translates one received message into the signed-in user's language and saves it.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

import { buildAudioRequest, buildRequest, DEFAULT_MODEL, readReply } from './gemini.mjs';

const DAILY_LIMIT = 50;

// Emoji, numbers and symbols read the same in every language ("&" means "and").
const HAS_WORDS = /[\p{L}&]/u;
// Ignores capitals, spaces and punctuation when checking if anything changed.
const plain = (text: string) => text.toLowerCase().replace(/[\p{P}\s]/gu, '');

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

const key = (dictionary: string, legacy: string) => {
  const raw = Deno.env.get(dictionary);
  return raw ? (JSON.parse(raw).default as string) : Deno.env.get(legacy)!;
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'));
  const authorization = request.headers.get('Authorization') ?? '';
  // Checks the login token's signature and expiry (the same check the database makes).
  const { data: claimed } = await admin.auth.getClaims(authorization.replace('Bearer ', ''));
  const userId = claimed?.claims?.role === 'authenticated' ? (claimed.claims.sub as string | undefined) : undefined;
  if (!userId) return reply({ error: 'Not signed in' }, 401);

  const { message_id, action } = await request.json().catch(() => ({}));

  // TEST ONLY: the reset works only while the ALLOW_TEST_RESET secret is "true".
  const canReset = Deno.env.get('ALLOW_TEST_RESET') === 'true';
  const today = new Date().toISOString().slice(0, 10);
  const status = async () => {
    const { data } = await admin.from('translation_usage')
      .select('used').eq('user_id', userId).eq('day', today).maybeSingle();
    return { used: (data?.used as number) ?? 0, limit: DAILY_LIMIT, can_reset: canReset };
  };
  if (action === 'status') return reply(await status());
  if (action === 'reset') {
    if (!canReset) return reply({ error: 'Not allowed' }, 403);
    await admin.from('translation_usage').delete().eq('user_id', userId).eq('day', today);
    return reply(await status());
  }

  // Free translated call time, shown in the Calls tab.
  const callStatus = async () => {
    const { data } = await admin.rpc('call_seconds_left', { p_user: userId });
    return { seconds_left: (data as number) ?? 0, can_reset: canReset };
  };
  if (action === 'call_status') return reply(await callStatus());
  if (action === 'call_reset') {
    if (!canReset) return reply({ error: 'Not allowed' }, 403);
    const { error } = await admin.rpc('reset_call_seconds', { p_user: userId });
    if (error) return reply({ error: 'Reset failed' }, 500);
    return reply(await callStatus());
  }

  if (typeof message_id !== 'string') return reply({ error: 'message_id is required' }, 400);

  // Read as the user, so only members of the chat can see the message.
  const asUser = createClient(url, key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: authorization } },
  });
  const { data: message } = await asUser
    .from('messages')
    .select('sender_id, kind, original_text, original_language, audio_path')
    .eq('id', message_id)
    .maybeSingle();
  const isVoice = message?.kind === 'voice' && !!message.audio_path;
  if (!message || message.sender_id === userId || (!isVoice && !message.original_text)) {
    return reply({ error: 'Nothing to translate' }, 404);
  }

  // The target language comes from the profile, never from the request.
  const { data: profile } = await admin
    .from('profiles').select('language').eq('id', userId).single();
  const language = profile?.language as string | undefined;
  if (!language) return reply({ error: 'No profile' }, 400);
  // Same language on both sides, or no words: no AI and no charge.
  if (isVoice) {
    // A voice note in the reader's own language is just played, with no AI.
    if (language === message.original_language) return reply({ error: 'Nothing to translate' }, 404);
  } else if (language === message.original_language || !HAS_WORDS.test(message.original_text!)) {
    return reply({ body: message.original_text });
  }

  const { data: saved } = await admin
    .from('message_translations').select('body')
    .eq('message_id', message_id).eq('language', language).maybeSingle();
  if (saved) return reply({ body: saved.body });

  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) return reply({ error: 'GEMINI_API_KEY is not set' }, 500);
  const model = Deno.env.get('GEMINI_MODEL') ?? DEFAULT_MODEL;

  // Saved translations above are free. Only a new Gemini request counts.
  const { data: allowed, error: usageError } = await admin
    .rpc('use_translation', { p_user: userId, p_limit: DAILY_LIMIT });
  if (usageError) return reply({ error: 'Translation failed' }, 500);
  if (!allowed) return reply({ limit_reached: true });
  const fail = async () => {
    await admin.rpc('refund_translation', { p_user: userId });
    return reply({ error: 'Translation failed' }, 502);
  };

  let request;
  if (isVoice) {
    const audio = await admin.storage.from('voice').download(message.audio_path!);
    if (audio.error || !audio.data) return fail();
    const extension = message.audio_path!.split('.').pop()?.toLowerCase() ?? '';
    const mime = ({ webm: 'audio/webm', ogg: 'audio/ogg', mp3: 'audio/mp3', wav: 'audio/wav' } as Record<string, string>)[extension] ?? 'audio/mp4';
    request = buildAudioRequest(language, encodeBase64(new Uint8Array(await audio.data.arrayBuffer())), mime);
  } else {
    request = buildRequest(language, message.original_text);
  }
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(request),
    },
  ).catch(() => null);
  if (!response?.ok) {
    console.error('Gemini error', response?.status, await response?.text());
    return fail();
  }
  const body = readReply(await response.json());
  if (!body) return fail();
  // Already readable as it was: don't count it against the daily limit.
  if (message.original_text && plain(body) === plain(message.original_text)) {
    await admin.rpc('refund_translation', { p_user: userId });
  }

  await admin.from('message_translations')
    .upsert({ message_id, language, body }, { ignoreDuplicates: true });
  return reply({ body });
});
