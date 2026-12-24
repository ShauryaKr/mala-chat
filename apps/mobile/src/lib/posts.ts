import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { forgetViews, sendViews } from '@/lib/post-views';
import { nearDatabase } from '@/lib/near-database';
import { copyTime, readCopy, saveCopy } from '@/lib/saved-copy';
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
  likes: number;
  comments: number;
  shares: number;
  liked: boolean;
  saved: boolean;
  /** Whether I follow the author. */
  follow: 'me' | 'yes' | 'requested' | 'no';
  /** The author and I have no language in common, so the caption is translated by itself. */
  foreign_words: boolean;
  /** The caption in my language, once it exists. */
  translation: string | null;
  /** Where it is, in the words of the person who shared it. */
  place?: string | null;
  /** The shape chosen for the whole post, if one was. */
  frame?: number | null;
  /** The people in it. */
  tags?: { id: string; name: string; username: string | null }[];
  /** Only on Home: a public post by someone I don't follow, and one I have already seen. */
  suggested?: boolean;
  seen?: boolean;
  /** Which words I chose to read. Until I choose: the translation only when we share no language. */
  show?: 'translation' | 'original';
};

export const MAX_CAPTION = 2200;

/** Asks the "posts" server function. Throws words that can be shown. */
export async function askPosts<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(nearDatabase('posts'), { body });
  if (!error) return data as T;
  let said: string | undefined;
  try {
    said = ((await (error as { context?: Response }).context?.json()) as { error?: string } | undefined)?.error;
  } catch {
    // Not an answer from our function.
  }
  throw new Error(said ?? 'Couldn’t connect. Check your internet and try again.');
}

// ---- What this device has already loaded, so Home or a profile shows its posts at once when you come back to it.
// The first posts of a list are also kept on this device, so it shows at once the next time the app is opened.
// Each list has a name: 'home', 'reels', 'saved', a person's id, or 'one:' and a post's id for a post opened on its own.
// A post can be in several lists; a change (a like, a new caption) goes into all of them.
export const HOME = 'home';
export const REELS = 'reels';
export const SAVED = 'saved';
/** `old` when it came from this device's copy: it is shown, and always asked again. */
type List = { posts: Post[]; more: boolean; at: number; old?: boolean };
const lists = new Map<string, List>();
const listeners = new Set<() => void>();
/** Links to pictures work for 2 to 3 hours. Older lists are loaded again from the start. */
const STALE_MS = 90 * 60_000;
/** Coming back to a page sooner than this doesn't ask the server again. */
const FRESH_MS = 45_000;
/** Home stays as it was while you look at other pages, so you don't lose your place. */
const isFeed = (name: string) => name === HOME || name === REELS;
const freshFor = (name: string) => (isFeed(name) ? STALE_MS : FRESH_MS);
const question = (name: string) => (isFeed(name) ? { action: name } : name === SAVED ? { action: 'saved' } : { action: 'list', user: name });

const watch = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function find(id: string) {
  for (const list of lists.values()) {
    const found = list.posts.find((post) => post.id === id);
    if (found) return found;
  }
  return undefined;
}

// Reels aren't kept: the first thing you see there would be a video whose link has ended.
const KEEP = 12;
const kept = (name: string) => name !== REELS && !name.startsWith('one:');
const copyName = (name: string) => `posts:${name}`;
const looked = new Set<string>();
function keep(name: string, list: List | undefined) {
  if (kept(name)) saveCopy(copyName(name), list && { posts: list.posts.slice(0, KEEP), more: list.more || list.posts.length > KEEP, at: list.at });
}
/** What there is of a list; the first time, that is this device's copy. */
function listOf(name: string): List | undefined {
  const list = lists.get(name);
  if (list || looked.has(name) || !kept(name)) return list;
  looked.add(name);
  const copy = readCopy<List>(copyName(name));
  if (copy?.posts?.length) lists.set(name, { posts: copy.posts, more: copy.more, at: copy.at ?? copyTime(copyName(name)), old: true });
  return lists.get(name);
}

function put(user: string, list: List | undefined) {
  if (list) lists.set(user, list);
  else lists.delete(user);
  keep(user, list);
  listeners.forEach((listener) => listener());
}
function change(edit: (post: Post) => Post | undefined) {
  for (const [user, list] of lists) {
    const posts = list.posts.map(edit).filter((post): post is Post => !!post);
    if (posts.length === list.posts.length && posts.every((post, i) => post === list.posts[i])) continue;
    lists.set(user, { ...list, posts });
    keep(user, lists.get(user));
  }
  listeners.forEach((listener) => listener());
}
let scrolled = false;
/** Whether someone is reading further down on Home. Then new posts don't push away what they are looking at. */
export const readingHome = (on: boolean) => {
  scrolled = on;
};
const running = new Map<string, Promise<void>>();

function loadPosts(user: string, again?: boolean): Promise<void> {
  const had = listOf(user);
  if (!again && had && !had.old && Date.now() - had.at < freshFor(user)) return Promise.resolve();
  const busy = running.get(user);
  if (busy) return busy;
  const request = (isFeed(user) ? sendViews() : Promise.resolve())
    .then(() => askPosts<{ posts: Post[]; more: boolean }>(question(user)))
    .then(({ posts, more }) => {
      const old = lists.get(user);
      // Home and Reels always start again: their order is new each time.
      if (isFeed(user)) {
        if (user !== HOME || !old?.old || !scrolled || Date.now() - old.at > STALE_MS) return put(user, { posts, more, at: Date.now() });
        const fresh = new Map(posts.map((post) => [post.id, post]));
        const above = old.posts.map((post) => fresh.get(post.id) ?? post);
        const known = new Set(above.map((post) => post.id));
        return put(user, { posts: [...above, ...posts.filter((post) => !known.has(post.id))], more, at: old.at });
      }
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
  const next = isFeed(user) ? { skip: list.posts.map((post) => post.id).slice(-1000), last: last.author_id } : { before: last.id };
  const request = askPosts<{ posts: Post[]; more: boolean }>({ ...question(user), ...next })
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

/** The posts of one list. `load(true)` always asks the server; `load()` only if the last time was a while ago. */
export function usePosts(user: string) {
  const list = useSyncExternalStore(
    watch,
    () => listOf(user),
    () => undefined,
  );
  const load = useCallback((again?: boolean) => loadPosts(user, again), [user]);
  const more = useCallback(() => loadMore(user), [user]);
  return { posts: list?.posts, more: list?.more ?? false, load, loadMore: more };
}

/** Gets the first reels before anyone opens Reels, so they are there at once. */
export const warmReels = () => void loadPosts(REELS).catch(() => undefined);

/** Forgets what was loaded when someone else signs in. */
export function useForgetPosts(user: string | undefined) {
  useEffect(() => () => {
    lists.clear();
    looked.clear();
    forgetViews();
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
export async function loadPost(id: string) {
  const { post } = await askPosts<{ post: Post | null }>({ action: 'one', id });
  put(`one:${id}`, post ? { posts: [post], more: false, at: Date.now() } : undefined);
  return post;
}
/** A post as it is now, wherever it was loaded: follows likes, edits and so on. */
export function useKnownPost(id: string | undefined): Post | undefined {
  return useSyncExternalStore(
    watch,
    () => (id ? find(id) : undefined),
    () => undefined,
  );
}

/** Puts a post you just shared at the top of your own list and of Home. */
export async function addShared(id: string, me: string) {
  const post = lists.has(me) || lists.has(HOME) || lists.has(REELS) ? await loadPost(id).catch(() => null) : null;
  for (const name of [me, HOME, REELS]) {
    if (name === REELS && post?.kind !== 'reel') continue;
    const list = lists.get(name);
    // Not known: the page loads it.
    if (!list || !post) put(name, undefined);
    else put(name, { ...list, posts: [post, ...list.posts.filter((other) => other.id !== id)] });
  }
}

export async function deletePost(id: string) {
  await askPosts({ action: 'delete', id });
  change((post) => (post.id === id ? undefined : post));
}
export async function editCaption(id: string, words: string): Promise<string | null> {
  const caption = words.trim() || null;
  const { error } = await supabase.rpc('edit_post', { p_post: id, p_caption: caption });
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Couldn’t save. Check your internet and try again.');
  change((post) => (post.id === id ? { ...post, caption, translation: null } : post));
  return caption;
}
export async function reportPost(id: string, reason: string, note?: string) {
  const { error } = await supabase.rpc('report_post', { p_post: id, p_reason: reason, p_note: note ?? null });
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Couldn’t send the report. Check your internet and try again.');
}

// ---- Likes, saves and follows. The screen changes at once; if the server says no, it changes back.
const queues = new Map<string, Promise<unknown>>();
/** Quick taps on the same thing reach the server one after another, in order. */
export function inOrder<T>(name: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(name) ?? Promise.resolve()).then(work, work);
  const done = next.catch(() => undefined).then(() => {
    if (queues.get(name) === done) queues.delete(name);
  });
  queues.set(name, done);
  return next;
}
export async function callPosts(name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Couldn’t do that. Check your internet and try again.');
  return data as unknown;
}
const one = (id: string, edit: (post: Post) => Post) => change((post) => (post.id === id ? edit(post) : post));

export async function likePost(id: string, on: boolean) {
  const set = (to: boolean) => one(id, (post) => (post.liked === to ? post : { ...post, liked: to, likes: Math.max(0, post.likes + (to ? 1 : -1)) }));
  set(on);
  try {
    await inOrder(`like:${id}`, () => callPosts('like_post', { p_post: id, p_on: on }));
  } catch (problem) {
    set(!on);
    throw problem;
  }
}
export async function savePost(id: string, on: boolean) {
  const set = (to: boolean) => {
    const post = find(id);
    if (!post) return;
    one(id, (old) => ({ ...old, saved: to }));
    const list = lists.get(SAVED);
    if (list) put(SAVED, { ...list, posts: [...(to ? [{ ...post, saved: true }] : []), ...list.posts.filter((other) => other.id !== id)] });
  };
  set(on);
  try {
    await inOrder(`save:${id}`, () => callPosts('save_post', { p_post: id, p_on: on }));
  } catch (problem) {
    set(!on);
    throw problem;
  }
}
/** Follow, or stop following, the person who posted. A private account gets a request first. */
export async function followAuthor(author: string, on: boolean) {
  const before = [...lists.values()].flatMap((list) => list.posts).find((post) => post.author_id === author)?.follow ?? 'no';
  const set = (to: Post['follow']) => change((post) => (post.author_id === author ? { ...post, follow: to } : post));
  set(on ? 'yes' : 'no');
  try {
    const said = await inOrder(`follow:${author}`, () => callPosts(on ? 'follow_user' : 'unfollow_user', { p_user: author }));
    if (on && said === 'requested') set('requested');
  } catch {
    set(before);
    throw new Error('Couldn’t do that. Check your internet and try again.');
  }
}
export const noteShared = (id: string) => callPosts('note_post_share', { p_post: id }).then(() => one(id, (post) => ({ ...post, shares: (post.shares ?? 0) + 1 })), () => undefined);
export const countComments = (id: string, by: number) => one(id, (post) => ({ ...post, comments: Math.max(0, (post.comments ?? 0) + by) }));
export const showWords = (id: string, show: 'translation' | 'original') => one(id, (post) => ({ ...post, show }));
/** The translation, when that is what should be read. */
export const readsTranslated = (post: Post) => !!post.translation && post.translation !== post.caption && (post.show ? post.show === 'translation' : post.foreign_words);
export const setTranslation = (id: string, translation: string) => one(id, (post) => ({ ...post, translation }));

/** How many posts someone has, or nothing if that couldn't be asked. */
export async function countPosts(user: string): Promise<number | undefined> {
  const { data } = await supabase.rpc('post_count', { p_user: user });
  return typeof data === 'number' ? data : undefined;
}

/** The feed and the grid show media at its own shape, but never taller than 3:4 or wider than 1.91:1. */
export const frameShape = (width: number, height: number) => Math.min(1.91, Math.max(3 / 4, width / height || 1));
/** The shape of a whole post on Home. */
export const shapeOf = (post: Post) => (post.frame ? Number(post.frame) : frameShape(post.media[0].width, post.media[0].height));

/** Takes my name off someone's post. */
export async function removeMyTag(id: string, me: string) {
  await callPosts('remove_my_tag', { p_post: id });
  one(id, (post) => ({ ...post, tags: post.tags?.filter((person) => person.id !== me) }));
}
