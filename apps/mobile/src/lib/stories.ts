import { useEffect, useSyncExternalStore } from 'react';

import type { Attachment } from '@/lib/media';
import { storyLink } from '@/lib/post-link';
import { inOrder } from '@/lib/posts';
import { lostFiles, uploadAll, type Uploaded } from '@/lib/share-post';
import { nearDatabase } from '@/lib/near-database';
import { readCopy, saveCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';

/** Words on a story. `x` and `y` are where their middle is, from 0 to 1. `user` makes them a mention. */
export type StoryText = { text: string; x: number; y: number; size: 1 | 2 | 3; color: number; style: 0 | 1 | 2; user?: string };
export type Audience = 'all' | 'close' | 'sent';
export type Story = {
  id: string;
  author_id: string;
  name: string;
  username: string | null;
  avatar_path: string | null;
  kind: 'image' | 'video' | 'text';
  width: number | null;
  height: number | null;
  seconds: number | null;
  fit: 'cover' | 'contain';
  background: number;
  caption: string | null;
  texts: StoryText[];
  audience: Audience;
  created_at: string;
  seen: boolean;
  /** Only on my own. */
  views: number | null;
  /** Whether I liked it; and, only on my own, how many people did. */
  liked?: boolean;
  likes?: number | null;
  foreign_words: boolean;
  /** The caption and the texts in my language, once they exist. */
  translation: string[] | null;
  key: string | null;
  url: string | null;
  thumbKey: string | null;
  thumbUrl: string | null;
};
/** Someone in the row on Home. */
export type RailPerson = {
  user_id: string;
  name: string;
  username: string | null;
  avatar_path: string | null;
  mine: boolean;
  /** There is something I haven't seen. */
  fresh: boolean;
  /** Some of that is only for Close Friends. */
  close: boolean;
  kind: Story['kind'];
  background: number;
  words: string | null;
  latest_at: string;
  thumbKey: string | null;
  thumbUrl: string | null;
};
export type Draft = { media?: Attachment; fit: 'cover' | 'contain'; background: number; caption: string; texts: StoryText[] };

export const MAX_STORY_CAPTION = 500;
export const MAX_STORY_TEXTS = 10;

async function askStories<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(nearDatabase('stories'), { body });
  if (!error) return data as T;
  let said: string | undefined;
  try {
    said = ((await (error as { context?: Response }).context?.json()) as { error?: string } | undefined)?.error;
  } catch {
    // Not an answer from our function.
  }
  throw new Error(said ?? 'Couldn’t connect. Check your internet and try again.');
}

// ---- The row on Home, kept while the app is open.
let rail: RailPerson[] | undefined;
let railAt = 0;
const listeners = new Set<() => void>();
const DAY_MS = 24 * 3600_000;
let looked = false;
/** The first time: the copy on this device, without stories that have ended meanwhile. */
function railOf() {
  if (!rail && !looked) {
    looked = true;
    rail = readCopy<RailPerson[]>('rail')?.filter((person) => Date.now() - Date.parse(person.latest_at) < DAY_MS);
  }
  return rail;
}
const setRail = (next: RailPerson[] | undefined) => {
  rail = next;
  if (next) saveCopy('rail', next);
  else {
    looked = false;
    railAt = 0;
  }
  listeners.forEach((listener) => listener());
};
const watch = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useRail = () => useSyncExternalStore(watch, railOf, () => undefined);
export const railNow = () => rail ?? [];
/** Asks again, unless that was less than half a minute ago. */
export async function loadRail(again?: boolean) {
  if (!again && rail && Date.now() - railAt < 30_000) return;
  railAt = Date.now();
  try {
    setRail((await askStories<{ people: RailPerson[] }>({ action: 'rail' })).people);
  } catch (problem) {
    railAt = 0;
    if (!rail) setRail([]);
    throw problem;
  }
}
/** Forgets the row when someone else signs in. */
export function useForgetStories(user: string | undefined) {
  useEffect(() => () => setRail(undefined), [user]);
}

export const loadStories = async (user: string) => (await askStories<{ stories: Story[] }>({ action: 'of', user })).stories;
export const loadStory = async (id: string) => (await askStories<{ stories: Story[] }>({ action: 'one', id })).stories[0] ?? null;

/** Remembers that I saw a story. `last` when there is nothing new left from that person. */
export function noteStorySeen(story: Story, last: boolean) {
  if (story.seen) return;
  story.seen = true;
  void supabase.rpc('note_story_view', { p_story: story.id }).then(() => undefined);
  if (last && rail?.some((person) => person.user_id === story.author_id && person.fresh)) {
    setRail(rail.map((person) => (person.user_id === story.author_id ? { ...person, fresh: false, close: false } : person)));
  }
}

export async function deleteStory(id: string) {
  await askStories({ action: 'delete', id });
  void loadRail(true).catch(() => undefined);
}
export async function reportStory(id: string, reason: string, note?: string) {
  const { error } = await supabase.rpc('report_story', { p_story: id, p_reason: reason, p_note: note ?? null });
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Couldn’t send the report. Check your internet and try again.');
}
export type Viewer = { user_id: string; display_name: string; username: string | null; avatar_path: string | null; seen_at: string; liked?: boolean };
export async function storyViewers(id: string): Promise<Viewer[]> {
  const { data, error } = await supabase.rpc('story_viewers', { p_story: id });
  if (error) throw new Error('Couldn’t load who saw it. Check your internet.');
  return (data as Viewer[] | null) ?? [];
}

// ---- Answers
const words = (error: { code?: string; message: string }) => new Error(error.code === 'P0001' ? error.message : 'Couldn’t send. Check your internet and try again.');
export async function likeStory(story: Story, on: boolean) {
  const { error } = await inOrder(`story-like:${story.id}`, async () => supabase.rpc('like_story', { p_story: story.id, p_on: on }));
  if (error) throw words(error);
  story.liked = on;
}
/** Sends words or an emoji about a story to the chat with whoever shared it. */
export async function replyToStory(id: string, text: string) {
  const { error } = await supabase.rpc('send_story_reply', { p_story: id, p_text: text });
  if (error) throw words(error);
}

// ---- Close Friends
export type CloseFriend = { user_id: string; display_name: string; username: string | null; avatar_path: string | null; close: boolean };
export async function closeFriends(): Promise<CloseFriend[]> {
  const { data, error } = await supabase.rpc('close_friend_list');
  if (error) throw new Error('Couldn’t load the list. Check your internet and try again.');
  return (data as CloseFriend[] | null) ?? [];
}
export async function setCloseFriend(user: string, on: boolean) {
  const { error } = await supabase.rpc('set_close_friend', { p_user: user, p_on: on });
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Couldn’t save. Check your internet and try again.');
}

// ---- Sharing
function newId() {
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
/** What one story remembers between tries: what was uploaded, and an id for each way it was shared. */
export type Tries = { done: Map<string, Uploaded>; ids: Map<string, string> };
export const newTries = (): Tries => ({ done: new Map(), ids: new Map() });

/** Uploads the photo or video and shares the story. Trying again never makes a second one. Returns its id. */
export async function shareStory(draft: Draft, audience: Audience, chats: string[], tries: Tries, onStep: (words: string, share: number) => void): Promise<string> {
  const which = `${audience}:${[...chats].sort().join()}`;
  const id = tries.ids.get(which) ?? newId();
  tries.ids.set(which, id);
  const [file] = draft.media ? await uploadAll([draft.media], () => undefined, tries.done, onStep) : [];
  onStep('Sharing…', 1);
  try {
    await askStories({
      action: 'publish',
      id,
      chats,
      story: { ...(file ?? { kind: 'text' }), audience, fit: draft.fit, background: draft.background, caption: draft.caption.trim() || null, texts: draft.texts },
    });
  } catch (problem) {
    if (lostFiles(problem)) tries.done.clear();
    throw problem;
  }
  if (audience !== 'sent') void loadRail(true).catch(() => undefined);
  return id;
}
/** Puts the story's card in a chat. */
export async function sendStoryTo(id: string, chat: string, me: { id: string; language: string }) {
  const { error } = await supabase.from('messages').insert({ conversation_id: chat, sender_id: me.id, kind: 'text', original_text: storyLink(id), original_language: me.language });
  return !error;
}
