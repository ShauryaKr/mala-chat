import { useCallback, useEffect, useRef, useState } from 'react';

import type { Message } from '@/components/message-bubble';
import { dropCopies, readCopy, saveCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';

/**
 * A chat's messages, 15 at a time. What has been loaded is remembered until the app is closed (on the website, until the
 * page is reloaded), for the full page, the small window and the preview in the chat list alike. The newest 15 are also
 * kept on this device until sign-out (see saved-copy.ts), so a chat opens at once.
 * Reading messages here never marks them as read; only opening the chat does.
 */
export const PAGE = 15;
/** More new messages than this since last time: start again from the newest instead of filling the gap. */
const GAP_LIMIT = 300;
/** How far back a tap on an old quoted message may load in one go. */
const JUMP_LIMIT = 500;

export const COLUMNS =
  'id, sender_id, kind, original_text, original_language, audio_path, media_path, media_name, media_type, media_size, duration_seconds, edited_at, deleted_at, reply_to, forwarded, link_preview, created_at, story_id';
type Row = Message & { message_translations?: { language: string; body: string }[] };
/** `old` when it came from this device's copy: the server's newest messages then take its place. */
type Saved = { messages: Message[]; translations: Record<string, string>; more: boolean; old?: boolean };
const copyName = (key: string) => `chat:${key}`;

/** Until the latest database update is applied there is no `story_id`: ask without it, so chats keep working. */
let storyColumn = true;
export const columns = () => (storyColumn ? COLUMNS : COLUMNS.replace(', story_id', ''));
export function noStoryColumn(error: { code?: string; message?: string } | null) {
  if (!storyColumn || error?.code !== '42703' || !error.message?.includes('story_id')) return false;
  storyColumn = false;
  return true;
}

const FIELDS = COLUMNS.split(', ') as (keyof Message)[];
const sameMessage = (a: Message, b: Message) => FIELDS.every((f) => (a[f] ?? null) === (b[f] ?? null) || (f === 'link_preview' && JSON.stringify(a[f]) === JSON.stringify(b[f])));

/** Newest first, without duplicates. A message that didn't change stays the very same object, so it isn't drawn again. */
export function merge(current: Message[], incoming: Message[]) {
  const byId = new Map(current.map((m) => [m.id, m]));
  let changed = false;
  for (const m of incoming) {
    const old = byId.get(m.id);
    if (old && sameMessage(old, m)) continue;
    byId.set(m.id, m);
    changed = true;
  }
  if (!changed) return current;
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

const EMPTY: Saved = { messages: [], translations: {}, more: false };
const store = new Map<string, Saved>();
const listeners = new Set<(id: string) => void>();
let owner = '';

/** The chat was cleared or deleted for me: forget what was loaded, also where it is on the screen right now. */
export function forgetMessages(id: string) {
  for (const key of store.keys()) if (key.startsWith(`${id}:`)) store.delete(key);
  dropCopies(copyName(`${id}:`));
  listeners.forEach((listener) => listener(id));
}

export function useMessages({ me, id, language, onError }: { me: string; id: string; language: string; onError?: (message: string) => void }) {
  const key = `${id}:${language}`;
  const [start] = useState(() => {
    if (owner !== me) {
      owner = me;
      store.clear();
    }
    const copy = store.get(key) ?? readCopy<Saved>(copyName(key));
    return copy?.messages ? copy : EMPTY;
  });
  const fromCopy = useRef(!!start.old);
  const [messages, setMessages] = useState<Message[]>(start.messages);
  const [translations, setTranslations] = useState<Record<string, string>>(start.translations);
  const [more, setMore] = useState(start.more);
  const [loaded, setLoaded] = useState(start !== EMPTY);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const busy = useRef(false);
  const latest = useRef({ messages, more, onError });
  useEffect(() => {
    latest.current = { messages, more, onError };
    if (loaded) store.set(key, { messages, translations, more, old: fromCopy.current });
  });
  useEffect(() => {
    if (!loaded || fromCopy.current) return;
    const newest = messages.slice(0, PAGE);
    saveCopy(copyName(key), {
      messages: newest,
      translations: Object.fromEntries(newest.filter((m) => translations[m.id]).map((m) => [m.id, translations[m.id]])),
      more: more || messages.length > PAGE,
      old: true,
    });
  }, [key, loaded, messages, translations, more]);

  useEffect(() => {
    const cleared = (which: string) => {
      if (which !== id) return;
      setMessages([]);
      setMore(false);
    };
    listeners.add(cleared);
    return () => void listeners.delete(cleared);
  }, [id]);

  const query = useCallback(
    () => supabase.from('messages').select(`${columns()}, message_translations(language, body)`).eq('conversation_id', id).order('created_at', { ascending: false }),
    [id],
  );
  const keepTranslations = useCallback(
    (rows: Row[]) =>
      setTranslations((current) => {
        const next = { ...current };
        let changed = false;
        for (const row of rows) {
          const saved = row.message_translations?.find((t) => t.language === language);
          if (!saved || next[row.id] === saved.body) continue;
          next[row.id] = saved.body;
          changed = true;
        }
        return changed ? next : current;
      }),
    [language],
  );

  /** The newest messages, plus whatever changed among the ones already here. */
  const load = useCallback(async () => {
    const known = latest.current.messages;
    let { data, error } = await query().limit(PAGE);
    if (noStoryColumn(error)) ({ data, error } = await query().limit(PAGE));
    if (error) return latest.current.onError?.(error.message);
    const rows = (data ?? []) as unknown as Row[];
    keepTranslations(rows);
    setLoaded(true);
    if (rows.length < PAGE || fromCopy.current) {
      // That is the whole chat, or takes the place of the copy. Keep only it, and anything that arrived meanwhile.
      if (fromCopy.current) {
        fromCopy.current = false;
        const was = new Map(known.map((m) => [m.id, m]));
        const stale = rows.filter((m) => was.has(m.id) && !sameMessage(was.get(m.id)!, m) && !m.message_translations?.length).map((m) => m.id);
        if (stale.length) setTranslations((current) => Object.fromEntries(Object.entries(current).filter(([m]) => !stale.includes(m))));
      }
      const before = new Set(known.map((m) => m.id));
      const now = new Set(rows.map((m) => m.id));
      setMessages((current) => {
        const kept = current.filter((m) => now.has(m.id) || !before.has(m.id));
        return merge(kept.length === current.length ? current : kept, rows);
      });
      setMore(rows.length >= PAGE);
      return;
    }
    if (!known.length) {
      setMessages((current) => merge(current, rows));
      setMore(true);
      return;
    }
    let fresh = rows;
    if (rows[rows.length - 1].created_at > known[0].created_at) {
      const gap = await query().gt('created_at', known[0].created_at).limit(GAP_LIMIT);
      const between = (gap.data ?? []) as unknown as Row[];
      if (gap.error || between.length >= GAP_LIMIT) {
        setMessages(rows);
        setMore(true);
        return;
      }
      keepTranslations(between);
      fresh = [...rows, ...between];
    }
    setMessages((current) => merge(current, fresh));
    // Edits and deletions that happened while this chat was not open. A minute of overlap costs nothing.
    const stamp = known.reduce((max, m) => [m.created_at, m.edited_at ?? '', m.deleted_at ?? ''].reduce((a, b) => (b > a ? b : a), max), '');
    const since = new Date(Date.parse(stamp) - 60_000).toISOString();
    const changed = await query().gte('created_at', known[known.length - 1].created_at).or(`edited_at.gt."${since}",deleted_at.gt."${since}"`).limit(GAP_LIMIT);
    const edited = (changed.data ?? []) as unknown as Row[];
    if (!edited.length) return;
    const old = new Map(known.map((m) => [m.id, m]));
    const stale = edited.filter((m) => old.has(m.id) && !sameMessage(old.get(m.id)!, m)).map((m) => m.id);
    setMessages((current) => merge(current, edited));
    if (stale.length) setTranslations((current) => Object.fromEntries(Object.entries(current).filter(([m]) => !stale.includes(m))));
    keepTranslations(edited);
  }, [query, keepTranslations]);

  /** 15 more, further back. */
  const loadOlder = useCallback(async () => {
    const { messages: known, more: any } = latest.current;
    if (busy.current || !any || !known.length) return;
    busy.current = true;
    setLoadingOlder(true);
    // The oldest one comes along again, so messages with exactly the same time are never skipped.
    const { data, error } = await query().lte('created_at', known[known.length - 1].created_at).limit(PAGE + 1);
    if (!error) {
      const rows = (data ?? []) as unknown as Row[];
      keepTranslations(rows);
      setMessages((current) => merge(current, rows));
      setMore(rows.length > PAGE);
    }
    setLoadingOlder(false);
    // After the new ones are drawn, so one flick doesn't load page after page.
    setTimeout(() => {
      busy.current = false;
    }, 120);
  }, [query, keepTranslations]);

  /** Loads back to one particular message (a tapped quote or search result). False if that isn't possible. */
  const loadUntil = useCallback(
    async (messageId: string) => {
      const known = latest.current.messages;
      if (known.some((m) => m.id === messageId)) return true;
      const { data } = await supabase.from('messages').select('created_at').eq('id', messageId).maybeSingle();
      const at = (data as { created_at?: string } | null)?.created_at;
      if (!at || !known.length) return false;
      const older = await query().gte('created_at', at).lte('created_at', known[known.length - 1].created_at).limit(JUMP_LIMIT);
      const rows = (older.data ?? []) as unknown as Row[];
      keepTranslations(rows);
      setMessages((current) => merge(current, rows));
      return rows.some((m) => m.id === messageId);
    },
    [query, keepTranslations],
  );

  return { messages, setMessages, translations, setTranslations, more, loaded, loadingOlder, load, loadOlder, loadUntil };
}

type ScrollEvent = { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } };
/** For an upside-down message list: loads 15 more when the oldest loaded message is close, or when they don't fill the screen. */
export function useOlderOnScroll(loadOlder: () => void) {
  const size = useRef({ list: 0, content: 0 });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const fill = useCallback(() => {
    clearTimeout(timer.current);
    // Rows are drawn in steps, so wait until the height stops growing.
    timer.current = setTimeout(() => {
      if (size.current.list && size.current.content < size.current.list + 40) loadOlder();
    }, 300);
  }, [loadOlder]);
  const onScroll = useCallback(
    ({ nativeEvent: e }: ScrollEvent) => {
      if (e.contentOffset.y > 24 && e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y < 500) loadOlder();
    },
    [loadOlder],
  );
  const onLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number } } }) => {
      const first = !size.current.list;
      size.current.list = event.nativeEvent.layout.height;
      if (first) fill();
    },
    [fill],
  );
  const onContentSizeChange = useCallback(
    (_: number, tall: number) => {
      size.current.content = tall;
      fill();
    },
    [fill],
  );
  return { onScroll, onLayout, onContentSizeChange, scrollEventThrottle: 32 };
}
