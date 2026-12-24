import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { supabase } from '@/lib/supabase';

export type PostItem = {
  kind: 'image' | 'video';
  width: number;
  height: number;
  seconds: number | null;
  /** The file's own name: stays the same when its link changes, so a picture is downloaded once. */
  key: string;
  url: string;
  thumbKey: string;
  thumbUrl: string;
};
export type Post = {
  id: string;
  author_id: string;
  name: string;
  username: string | null;
  avatar_path: string | null;
  /** A reel is one video on its own. */
  kind: 'post' | 'reel';
  caption: string | null;
  created_at: string;
  edited_at: string | null;
  media: PostItem[];
};

export const MAX_CAPTION = 2200;

/** Asks the "posts" server function. Throws words that can be shown. */
export async function askPosts<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('posts', { body });
  if (!error) return data as T;
  let said: string | undefined;
  try {
    said = ((await (error as { context?: Response }).context?.json()) as { error?: string } | undefined)?.error;
  } catch {
    // Not an answer from our function.
  }
  throw new Error(said ?? 'Couldn’t connect. Check your internet and try again.');
}

// ---- What this device has already loaded, so a profile shows its posts at once when you come back to it.
type List = { posts: Post[]; more: boolean; at: number };
const lists = new Map<string, List>();
const listeners = new Set<() => void>();
/** Links to pictures work for 2 to 3 hours. Older lists are loaded again from the start. */
const STALE_MS = 90 * 60_000;
/** Coming back to a page sooner than this doesn't ask the server again. */
const FRESH_MS = 45_000;

function put(user: string, list: List | undefined) {
  if (list) lists.set(user, list);
  else lists.delete(user);
  listeners.forEach((listener) => listener());
}
function change(edit: (post: Post) => Post | undefined) {
  for (const [user, list] of lists) {
    const posts = list.posts.map(edit).filter((post): post is Post => !!post);
    lists.set(user, { ...list, posts });
  }
  listeners.forEach((listener) => listener());
}
const running = new Map<string, Promise<void>>();

function loadPosts(user: string, again?: boolean): Promise<void> {
  const had = lists.get(user);
  if (!again && had && Date.now() - had.at < FRESH_MS) return Promise.resolve();
  const busy = running.get(user);
  if (busy) return busy;
  const request = askPosts<{ posts: Post[]; more: boolean }>({ action: 'list', user })
    .then(({ posts, more }) => {
      const old = lists.get(user);
      const last = posts[posts.length - 1];
      // Pages loaded further down stay, unless their links are getting old.
      const at = last && more && old && Date.now() - old.at < STALE_MS ? old.posts.findIndex((post) => post.id === last.id) : -1;
      const below = at >= 0 ? old!.posts.slice(at + 1) : [];
      put(user, { posts: [...posts, ...below], more: below.length ? old!.more : more, at: Date.now() });
    })
    .finally(() => running.delete(user));
  running.set(user, request);
  return request;
}

async function loadMore(user: string): Promise<void> {
  const list = lists.get(user);
  const last = list?.posts[list.posts.length - 1];
  if (!list?.more || !last || running.has(user)) return;
  const request = askPosts<{ posts: Post[]; more: boolean }>({ action: 'list', user, before: last.id })
    .then(({ posts, more }) => {
      const now = lists.get(user);
      if (!now) return;
      const known = new Set(now.posts.map((post) => post.id));
      put(user, { ...now, posts: [...now.posts, ...posts.filter((post) => !known.has(post.id))], more });
    })
    .finally(() => running.delete(user));
  running.set(user, request);
  return request;
}

/** A person's posts. `load(true)` always asks the server; `load()` only if the last time was a while ago. */
export function usePosts(user: string) {
  const list = useSyncExternalStore(
    useCallback((listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }, []),
    () => lists.get(user),
    () => undefined,
  );
  const load = useCallback((again?: boolean) => loadPosts(user, again), [user]);
  const more = useCallback(() => loadMore(user), [user]);
  return { posts: list?.posts, more: list?.more ?? false, load, loadMore: more };
}

/** Forgets what was loaded when someone else signs in. */
export function useForgetPosts(user: string | undefined) {
  useEffect(() => () => {
    lists.clear();
  }, [user]);
}

/** A post this device already has, with links that still work. */
export function knownPost(id: string): Post | undefined {
  for (const list of lists.values()) {
    if (Date.now() - list.at > STALE_MS) continue;
    const found = list.posts.find((post) => post.id === id);
    if (found) return found;
  }
  return undefined;
}
/** The posts before and after this one on the same profile. */
export function neighbours(post: Post): { newer?: string; older?: string } {
  const posts = lists.get(post.author_id)?.posts ?? [];
  const at = posts.findIndex((other) => other.id === post.id);
  return at < 0 ? {} : { newer: posts[at - 1]?.id, older: posts[at + 1]?.id };
}
export const loadPost = async (id: string) => (await askPosts<{ post: Post | null }>({ action: 'one', id })).post;

/** Puts a post you just shared at the top of your own list. */
export async function addShared(id: string, me: string) {
  const list = lists.get(me);
  if (list) {
    const post = await loadPost(id).catch(() => null);
    if (post) return put(me, { ...list, posts: [post, ...list.posts.filter((other) => other.id !== id)] });
  }
  // Not known: the profile loads it.
  put(me, undefined);
}

export async function deletePost(id: string) {
  await askPosts({ action: 'delete', id });
  change((post) => (post.id === id ? undefined : post));
}
export async function editCaption(id: string, words: string): Promise<string | null> {
  const caption = words.trim() || null;
  const { error } = await supabase.rpc('edit_post', { p_post: id, p_caption: caption });
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Couldn’t save. Check your internet and try again.');
  change((post) => (post.id === id ? { ...post, caption } : post));
  return caption;
}
export async function reportPost(id: string, reason: string, note?: string) {
  const { error } = await supabase.rpc('report_post', { p_post: id, p_reason: reason, p_note: note ?? null });
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Couldn’t send the report. Check your internet and try again.');
}
export async function countPosts(user: string): Promise<number> {
  const { data } = await supabase.rpc('post_count', { p_user: user });
  return typeof data === 'number' ? data : 0;
}

/** The feed and the grid show media at its own shape, but never taller than 3:4 or wider than 1.91:1. */
export const frameShape = (width: number, height: number) => Math.min(1.91, Math.max(3 / 4, width / height || 1));
