import { supabase } from '@/lib/supabase';

// Which posts were on the screen and for how long. Home uses it to show new posts first and to learn what you like.
// Collected here and sent together, so scrolling doesn't mean a request per post.
const waiting = new Map<string, number>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** A post counts as seen after this long on the screen. */
export const SEEN_MS = 800;
const SEND_AFTER_MS = 8000;

export function noteView(id: string, ms: number) {
  if (ms < SEEN_MS) return;
  waiting.set(id, (waiting.get(id) ?? 0) + Math.round(ms));
  if (waiting.size >= 40) void sendViews();
  else timer ??= setTimeout(sendViews, SEND_AFTER_MS);
}

export async function sendViews() {
  clearTimeout(timer);
  timer = undefined;
  if (!waiting.size) return;
  const views = [...waiting].slice(0, 50).map(([id, ms]) => ({ id, ms }));
  views.forEach(({ id }) => waiting.delete(id));
  // Not worth telling anyone if it fails: the post just shows again later.
  await supabase.rpc('note_post_views', { p_views: views });
}

/** Someone else signs in: what was seen belongs to the person before. */
export function forgetViews() {
  waiting.clear();
}
