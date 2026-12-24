// Permanently deletes the signed-in user's account, chats and files.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { r2FromSecrets } from '../_shared/r2.mjs';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

const secretKey = () => {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  return raw ? (JSON.parse(raw).default as string) : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey());
  // The account to delete comes from the login token, never from the request.
  const token = (request.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const { data: auth } = await admin.auth.getUser(token);
  if (!auth.user) return reply({ error: 'Not signed in' }, 401);
  const userId = auth.user.id;

  // Files are not removed by the database, so delete them first.
  const emptyFolder = async (bucket: string, folder: string) => {
    const files = admin.storage.from(bucket);
    for (;;) {
      const { data, error } = await files.list(folder, { limit: 100 });
      if (error) throw error;
      if (!data.length) return;
      const removed = await files.remove(data.map((file) => `${folder}/${file.name}`));
      if (removed.error) throw removed.error;
      if (!removed.data.length) throw new Error(`Could not empty ${bucket}/${folder}`);
    }
  };

  try {
    await emptyFolder('avatars', userId);

    // Voice notes are stored per chat, and the chats are deleted with the account.
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin.from('conversations').select('id')
        .or(`user_a.eq.${userId},user_b.eq.${userId}`)
        .order('id').range(from, from + 999);
      if (error) throw error;
      for (const chat of data) {
        await emptyFolder('voice', chat.id);
        await emptyFolder('chat-media', chat.id);
      }
      if (data.length < 1000) break;
    }

    // Photos and videos of their posts are in Cloudflare R2.
    const r2 = r2FromSecrets((name: string) => Deno.env.get(name));
    if (r2) {
      for (;;) {
        const files = await r2.list(`posts/${userId}/`);
        if (!files.length) break;
        await r2.erase(files);
      }
    }

    // Removing the login also removes every database row linked to it.
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) throw error;
  } catch (error) {
    console.error('Delete account failed', error);
    return reply({ error: 'Could not delete the account' }, 500);
  }
  return reply({ deleted: true });
});
