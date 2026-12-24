import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Image, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { MessageBubble, MessageRow, type BubbleActions, type BubbleData, type Message } from '@/components/message-bubble';
import { Pressable } from '@/components/pressable';
import { prepareVideo } from '@/lib/video-edit';
import { AttachPanel } from '@/components/attach-panel';
import { ComposerBar } from '@/components/composer-bar';
import { LiftedMenu, type Rect } from '@/components/lifted-menu';
import { MediaPreview } from '@/components/media-preview';
import { LinkPreviewBar } from '@/components/link-text';
import { ReportSheet } from '@/components/report-sheet';
import { GlassDialog, GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Button, ErrorText, LinkButton } from '@/components/form';
import type { Mini } from '@/components/mini-chats';
import { Page, pageScroll } from '@/components/page';
import type { TickState } from '@/components/ticks';
import { UsageBar } from '@/components/usage';
import { Brand, themed, ink } from '@/constants/brand';
import { TRANSLATION_WARNING } from '@/lib/calls';
import { canPickFiles, canRecord, MAX_AT_ONCE, pickFiles, pickPhotos, pickVideos, preparePhoto, resolveGallery, takeWithCamera, uploadToChat, type Attachment, type GalleryAsset, type Picked } from '@/lib/media';
import { spokenShort, useSpoken } from '@/lib/languages';
import { usePresence } from '@/lib/presence';
import { useSession } from '@/lib/session';
import { useStartCall } from '@/lib/start-call';
import { keepSame } from '@/lib/lists';
import { columns, merge, useMessages, useOlderOnScroll } from '@/lib/messages';
import { GlassRing } from '@/components/glass-ring';
import { useLiveReload } from '@/lib/live';
import { canCache, canSaveToGallery, downloadInBrowser, downloadMedia, getMode, saveToGallery, type MediaMode } from '@/lib/media-cache';
import { draftOf, keepDraft } from '@/lib/drafts';
import { tick } from '@/lib/haptics';
import { sharedInLink, withoutPostLink } from '@/lib/post-link';
import { fetchPreview, firstUrl, looksFinished, type LinkPreview } from '@/lib/link-preview';
import { useCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';
import { useUnread } from '@/lib/unread';
import { useUsage } from '@/lib/translation';

// The recorder needs expo-audio, which an older phone app may not have.
const Recorder = canRecord
  ? (require('@/components/voice-recorder') as typeof import('@/components/voice-recorder')).VoiceRecorder
  : undefined;

const MAX_FORWARD_CHATS = 5;
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
type Reaction = { message_id: string; user_id: string; emoji: string };
const EDIT_WINDOW_MS = 60 * 60 * 1000;
type Member = { user_id: string; display_name: string; avatar_path: string | null; language: string; role: string; banned_until?: string | null };
// A message counts as "on screen" once it has been mostly visible for a moment. Fast scrolling past doesn't count.
const VIEWABILITY = { itemVisiblePercentThreshold: 40, minimumViewTime: 250 };
const EMPTY_CONTENT = { original_text: null, audio_path: null, media_path: null, media_name: null, media_size: null, duration_seconds: null };

const forwardable = (m: Message) =>
  !m.deleted_at && (m.kind === 'text' ? !!m.original_text : m.kind === 'voice' ? !!m.audio_path : !!m.media_path);
const rowKey = (row: BubbleData) => row.item.id;

/** A short, readable reason why the translate function failed. */
function reasonOf(problem: unknown) {
  const status = (problem as { context?: { status?: unknown } } | null)?.context?.status;
  if (typeof status !== 'number') return 'No connection';
  if (status === 401) return 'Please sign in again';
  if (status === 404) return 'Nothing to translate';
  if (status === 502) return 'Gemini didn’t answer';
  if (status >= 500) return 'Server problem';
  return 'Try again';
}

const NOBODY: Member[] = [];
const NO_REACTIONS: Reaction[] = [];

/** A whole chat: messages, message box and menus. Fills a page, or with `mini` a small window on the website. */
export function ChatView({ id, name, community, group, at, visits, mini }: { id: string; name?: string; community?: string; group?: string; at?: string; visits?: number; mini?: Mini }) {
  // A community is a group chat. Everything else works as in a one-to-one chat.
  const isGroup = group === '1';
  const isCommunity = community === '1' || isGroup;
  const { profile, settings, saveSettings } = useSession();
  const { usage, refresh, reset } = useUsage();
  const [wanted, setWanted] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [originals, setOriginals] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState(() => draftOf(id));
  // The card shown above the message box while a link is typed. `dismissed` remembers a link the person closed.
  const [linkCard, setLinkCard] = useState<LinkPreview | null>(null);
  // The address being looked up, shown in the bar until the site answers.
  const [linkLoading, setLinkLoading] = useState('');
  const dismissed = useRef<string | null>(null);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  // The + panel (replaces the keyboard) and the full-screen preview of what is about to be sent.
  const [panelOpen, setPanelOpen] = useState(false);
  const [floorHeight, setFloorHeight] = useState(72);
  // The glass header floats over the messages, so the oldest one needs this much room above it.
  const [headerHeight, setHeaderHeight] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const { height: windowHeight } = useWindowDimensions();
  const [pending, setPending] = useState<Attachment[]>([]);
  const [progress, setProgress] = useState('');
  const [menu, setMenu] = useState<{ item: Message; confirm?: boolean; note?: string; rect?: Rect } | null>(null);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  // Only automatic translation needs to know what is on screen, so wait until the scrolling settles.
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { key: string }[] }) => {
    clearTimeout(settle.current);
    settle.current = setTimeout(() => setVisible(keepSame<Record<string, boolean>>(Object.fromEntries(viewableItems.map((v) => [v.key, true])))), 250);
  }, []);
  useEffect(() => () => clearTimeout(settle.current), []);
  const [editing, setEditing] = useState<Message | null>(null);
  const [error, setError] = useState('');
  const me = profile!.id;
  const language = profile!.language;
  const { messages, setMessages, translations, setTranslations, more, loadingOlder, load, loadOlder, loadUntil } = useMessages({ me, id, language, onError: setError });
  const [personId, setPersonId] = useCopy<string>(`chat-person:${id}`);
  // 'request' or 'declined' = not a normal chat yet (a message request).
  const [chatState, setChatState] = useCopy<{ status: string; requested_by: string | null }>(`chat-state:${id}`);
  const [members = NOBODY, setMembers] = useCopy<Member[]>(`members:${id}`);
  const [reporting, setReporting] = useState<Message | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [reactions = NO_REACTIONS, setReactions] = useCopy<Reaction[]>(`reactions:${id}`);
  const [quotes, setQuotes] = useState<Record<string, Message | null>>({});
  // Forwarding: first tick the messages, then pick up to 5 chats.
  const [selected, setSelected] = useState<string[] | null>(null);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardList, setForwardList] = useState<{ conversation_id: string; name: string }[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const listRef = useRef<FlatList<BubbleData>>(null);
  const [notice, setNotice] = useState('');
  const triedMembers = useRef('');
  const startCall = useStartCall(setError);
  const [mediaMode, setMediaMode] = useState<MediaMode>(() => getMode(profile!.id, id));
  // The setting is changed on the chat info page; pick it up when coming back.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMediaMode(getMode(me, id));
  }, [me, id, visits]);

  // Unsent text goes along when the chat moves between its page and its mini window (but not text of a message being edited).
  useEffect(() => {
    if (!editing) keepDraft(id, draft);
  }, [id, draft, editing]);

  // While a link is being typed, look it up (after a short pause) and show its card above the box.
  useEffect(() => {
    if (editing || pending.length) {
      setLinkCard(null);
      setLinkLoading('');
      return;
    }
    const url = firstUrl(draft);
    // Wait until the address looks finished: "https://go" is still being typed, "https://google.com" is not.
    if (!url || !looksFinished(url)) {
      if (!url) dismissed.current = null;
      setLinkCard(null);
      setLinkLoading('');
      return;
    }
    if (url === dismissed.current || linkCard?.url === url) return;
    let alive = true;
    const timer = setTimeout(() => {
      setLinkLoading(url);
      fetchPreview(url).then((found) => {
        if (!alive) return;
        setLinkLoading('');
        setLinkCard(found && (found.title || found.image) ? found : null);
      });
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
      setLinkLoading('');
    };
  }, [draft, editing, pending.length, linkCard?.url]);

  const loadReactions = useCallback(async () => {
    const { data } = await supabase.rpc('chat_reactions', { p_conversation: id });
    if (data) setReactions(keepSame<Reaction[] | undefined>(data as Reaction[]));
  }, [id, setReactions]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadReactions();
  }, [loadReactions, messages.length]);
  useLiveReload(loadReactions);

  // A reply may point at an older message that isn't loaded yet. Fetch the missing ones once.
  useEffect(() => {
    const missing = [...new Set(messages.map((m) => m.reply_to).filter((r): r is string => !!r))].filter(
      (r) => !messages.some((m) => m.id === r) && !(r in quotes),
    );
    if (!missing.length) return;
    setQuotes((current) => ({ ...current, ...Object.fromEntries(missing.map((r) => [r, null])) }));
    supabase.from('messages').select(columns()).in('id', missing).then(({ data }) => {
      if (data) setQuotes((current) => ({ ...current, ...Object.fromEntries((data as unknown as Message[]).map((m) => [m.id, m])) }));
    });
  }, [messages, quotes]);

  useEffect(() => {
    const channel = supabase
      .channel(`chat-${id}-${Math.random()}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        ({ new: row }) => setMessages((current) => merge(current, [row as Message])),
      )
      // An edit or a delete: show the new version and ask for a fresh translation.
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        ({ new: row }) => {
          const changed = row as Message;
          setMessages((current) => merge(current, [changed]));
          const drop = <T,>(state: Record<string, T>) => {
            const copy = { ...state };
            delete copy[changed.id];
            return copy;
          };
          setTranslations(drop);
          setFailed(drop);
          setOriginals(drop);
        },
      )
      // Load after subscribing too, so nothing sent in between is missed.
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') load();
      });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, load, setMessages, setTranslations]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Reading this chat counts as seeing its messages, including ones that arrive while it is open.
  const unread = useUnread();
  const { refresh: refreshBadges } = unread;
  useEffect(() => {
    supabase.rpc('mark_chat_seen', { p_conversation: id }).then(() => refreshBadges());
  }, [id, messages.length, refreshBadges]);

  const loadState = useCallback(() => {
    supabase.from('conversations').select('status, requested_by').eq('id', id).maybeSingle().then(({ data }) => {
      if (data && typeof (data as { status?: unknown }).status === 'string') setChatState(keepSame<{ status: string; requested_by: string | null } | undefined>(data as { status: string; requested_by: string | null }));
    });
  }, [id, setChatState]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!isCommunity) loadState();
  }, [isCommunity, loadState]);
  useLiveReload(() => {
    if (!isCommunity) loadState();
  });
  const notActive = !isCommunity && !!chatState && chatState.status !== 'active';
  const iAsked = notActive && chatState?.requested_by === me;
  async function acceptRequest() {
    const { error: problem } = await supabase.rpc('respond_request', { p_conversation: id, p_action: 'accept' });
    if (problem) return setError('Couldn’t accept. Try again.');
    loadState();
  }

  useEffect(() => {
    if (!isCommunity) {
      supabase.rpc('chat_person', { p_conversation: id }).then(({ data }) => data && setPersonId(data as string));
    }
  }, [id, isCommunity, setPersonId]);

  // Ticks: which of my messages the others have received and read. Asked again every few seconds while the chat is open.
  // (Groups count as communities in this screen, but they do get ticks; Hyperlocal and public communities don't.)
  type Receipts = { show_delivered: boolean; show_read: boolean; delivered_upto: string | null; read_upto: string | null };
  const [receipts, setReceipts] = useState<Receipts | null>(null);
  const showTicks = !isCommunity || isGroup;
  const loadReceipts = useCallback(() => {
    if (!showTicks) return;
    supabase.rpc('chat_receipts', { p_conversation: id }).then(({ data }) => setReceipts(keepSame((data as Receipts[] | null)?.[0] ?? null)));
  }, [id, showTicks]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadReceipts();
    const timer = setInterval(loadReceipts, 4000);
    return () => clearInterval(timer);
  }, [loadReceipts, messages.length]);
  const tickFor = (item: Message): TickState => {
    const sentAt = Date.parse(item.created_at);
    const upTo = (value: string | null | undefined) => (value ? Date.parse(value) : Number.NaN);
    if (receipts?.show_read && sentAt <= upTo(receipts.read_upto)) return 'read';
    if (receipts?.show_delivered && sentAt <= upTo(receipts.delivered_upto)) return 'delivered';
    return 'sent';
  };
  const presence = usePresence(!isCommunity && !isGroup ? personId : undefined);
  // Asked again when the page comes back into view: a follow in between can show more languages.
  const spoken = useSpoken(!isCommunity && !isGroup ? personId : undefined, visits);

  const loadMembers = useCallback(async () => {
    const { data } = await supabase.rpc(isGroup ? 'group_members_list' : 'community_members_list', { p_conversation: id });
    if (data) setMembers(keepSame<Member[] | undefined>(data as Member[]));
  }, [id, isGroup, setMembers]);
  useLiveReload(() => {
    if (isGroup) loadMembers();
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isCommunity) loadMembers();
  }, [isCommunity, loadMembers]);
  // Someone joined since the list was loaded: ask again, once for each new set of unknown senders.
  useEffect(() => {
    if (!isCommunity || members.length === 0) return;
    const known = new Set(members.map((m) => m.user_id));
    const unknown = [...new Set(messages.map((m) => m.sender_id))].filter((u) => !known.has(u)).sort().join(',');
    if (unknown && unknown !== triedMembers.current) {
      triedMembers.current = unknown;
      loadMembers();
    }
  }, [isCommunity, members, messages, loadMembers]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const memberName = (userId: string) =>
    members.find((m) => m.user_id === userId)?.display_name ?? (members.length ? 'Former member' : '');
  const myRole = members.find((m) => m.user_id === me)?.role;
  // The people who may delete other people's messages: a community's creator, and a group's creator, admins and managers.
  const isOwner = isGroup ? myRole === 'creator' || myRole === 'admin' || myRole === 'manager' : myRole === 'owner';
  const myBan = isGroup ? members.find((m) => m.user_id === me)?.banned_until : null;
  const banned = !!myBan && new Date(myBan).getTime() > Date.now();

  // Received text, captions and voice notes can be translated. Only emoji and numbers, photos, videos and files can't.
  const translatable = (m: Message) =>
    m.sender_id !== me && !m.deleted_at && !sharedInLink(m.original_text) && (m.kind === 'voice' || /[\p{L}&]/u.test(m.original_text ?? ''));
  // The sender's profile language is only a hint: people also write in other languages. So every received message
  // gets a Translate button, and Gemini decides whether it needs translating. Automatic mode translates only messages
  // whose profile language differs from yours, so it doesn't spend the daily limit on every message.
  // Languages you also understand (set in Profile) count as yours.
  const readable = (code: string) => code === language || settings.understood.includes(code);
  const autoEligible = (m: Message) => translatable(m) && !readable(m.original_language);
  const auto = settings.auto_translate === true;
  const out = !!usage && usage.used >= usage.limit;
  // Ask once, the first time a message in another language arrives.
  const askConsent = settings.auto_translate === null && messages.some((m) => autoEligible(m) || (translatable(m) && wanted[m.id]));

  // One request at a time. Automatic mode covers only the messages on screen, and older ones as you scroll up to them,
  // so opening a long chat doesn't use up the daily limit.
  const next = messages.find(
    (m) =>
      translatable(m) && !translations[m.id] && !failed[m.id] && (wanted[m.id] || (auto && visible[m.id] && autoEligible(m) && !out)),
  )?.id;

  useEffect(() => {
    if (!next) return;
    supabase.functions.invoke('translate', { body: { message_id: next } }).then(({ data, error: problem }) => {
      const result = data as { body?: string; limit_reached?: boolean } | null;
      const body = problem ? undefined : result?.body;
      if (body) setTranslations((current) => ({ ...current, [next]: body }));
      else if (!result?.limit_reached) setFailed((current) => ({ ...current, [next]: problem ? reasonOf(problem) : 'Try again' }));
      setWanted((current) => ({ ...current, [next]: false }));
      refresh();
    });
  }, [next, refresh]);

  async function choose(on: boolean) {
    setError((await saveSettings({ auto_translate: on })) ?? '');
  }

  async function insert(fields: Record<string, unknown>) {
    const { data, error: problem } = await supabase
      .from('messages')
      .insert({ conversation_id: id, sender_id: me, original_language: language, ...(replyTo ? { reply_to: replyTo.id } : {}), ...fields })
      .select(columns())
      .single();
    if (problem) throw new Error(problem.message);
    setMessages((current) => merge(current, [data as unknown as Message]));
    setReplyTo(null);
  }

  /** Runs one send, with the busy flag and a readable error. */
  async function run(job: () => Promise<void>) {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      await job();
    } catch (problem) {
      const text = problem instanceof Error ? problem.message : 'Could not send.';
      setError(iAsked && /row-level security/i.test(text) ? 'You can send more messages after they accept your request.' : text);
    }
    setProgress('');
    setSending(false);
  }

  const send = () => {
    const text = draft.trim();
    if (editing) {
      const target = editing;
      if (target.kind === 'text' && !text) return;
      return run(async () => {
        const { error: problem } = await supabase.rpc('edit_message', {
          p_message: target.id,
          p_text: text,
          p_language: language,
        });
        if (problem) throw new Error(problem.message);
        const updated = { ...target, original_text: text || null, original_language: language, edited_at: new Date().toISOString() };
        setMessages((current) => merge(current, [updated]));
        setEditing(null);
        setDraft('');
      });
    }
    if (!text) return;
    // The card only goes with the message if it is for the first link still in the text.
    const attach = linkCard && linkCard.url === firstUrl(text) ? linkCard : null;
    run(async () => {
      await insert({ kind: 'text', original_text: text, ...(attach ? { link_preview: attach } : {}) });
      setDraft('');
      setLinkCard(null);
      dismissed.current = null;
    });
  };

  /** Sends everything in the preview, one message each, each with its own caption. Photos are made ready first (HD or smaller). */
  const sendPreview = (hd: boolean) =>
    run(async () => {
      const queue = [...pending];
      for (let index = 0; index < queue.length; index++) {
        const file = queue[index];
        setProgress(`Sending ${index + 1} of ${queue.length}…`);
        if (file.kind === 'video') setProgress(`Getting video ${index + 1} ready…`);
        const ready = file.kind === 'image' ? await preparePhoto(file, hd) : file.kind === 'video' ? await prepareVideo(file, hd) : file;
        const path = await uploadToChat('chat-media', id, ready, ready.kind === 'image' ? 'jpg' : ready.kind === 'video' ? 'mp4' : 'bin');
        await insert({
          kind: ready.kind,
          media_path: path,
          media_name: ready.name.slice(0, 200),
          media_type: ready.type.slice(0, 100),
          media_size: ready.size || null,
          duration_seconds: ready.seconds ?? null,
          original_text: file.caption?.trim() || null,
        });
        // Sent ones leave the preview, so a failure keeps only what is still unsent.
        setPending((current) => current.filter((item) => item !== file));
      }
      setPreviewOpen(false);
    });

  const sendVoice = (recorded: { uri: string; seconds: number }) => {
    setRecording(false);
    run(async () => {
      const type = recorded.uri.endsWith('.webm') ? 'audio/webm' : 'audio/mp4';
      const path = await uploadToChat('voice', id, { uri: recorded.uri, name: recorded.uri, type }, 'm4a');
      await insert({ kind: 'voice', audio_path: path, duration_seconds: recorded.seconds });
    });
  };

  /** Adds chosen items and shows the full-screen preview. Nothing is sent until Send is pressed there. */
  function addFiles(files: Attachment[], skipped: string[]) {
    if (files.length) {
      setPending((current) => [...current, ...files].slice(0, MAX_AT_ONCE));
      setPanelOpen(false);
      setPreviewOpen(true);
    }
    setError(skipped.join(' '));
  }
  async function attach(pick: (room: number) => Promise<Picked>) {
    setError('');
    const room = MAX_AT_ONCE - pending.length;
    if (room <= 0) return setError(`You can send up to ${MAX_AT_ONCE} at a time.`);
    try {
      const { files, skipped } = await pick(room);
      addFiles(files, skipped);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not attach that.');
    }
  }
  async function attachFromGallery(chosen: GalleryAsset[]) {
    setError('');
    setProgress('Getting your photos…');
    try {
      const { files, skipped } = await resolveGallery(chosen);
      addFiles(files, skipped);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not attach that.');
    }
    setProgress('');
  }
  const togglePanel = () => {
    if (panelOpen) {
      setPanelOpen(false);
      inputRef.current?.focus();
    } else {
      Keyboard.dismiss();
      setPanelOpen(true);
    }
  };

  function startEdit(message: Message) {
    setMenu(null);
    setPending([]);
    setPanelOpen(false);
    setEditing(message);
    setDraft(message.original_text ?? '');
  }

  async function remove(message: Message, everyone: boolean) {
    setMenu(null);
    setError('');
    const { error: problem } = await supabase.rpc('delete_message', { p_message: message.id, p_everyone: everyone });
    if (problem) return setError(problem.message);
    if (!everyone) return setMessages((current) => current.filter((m) => m.id !== message.id));
    setMessages((current) => merge(current, [{ ...message, ...EMPTY_CONTENT, deleted_at: new Date().toISOString() }]));
    if (editing?.id === message.id) {
      setEditing(null);
      setDraft('');
    }
    // The database has erased the message. This removes the stored file too.
    if (message.audio_path) supabase.storage.from('voice').remove([message.audio_path]);
    if (message.media_path) supabase.storage.from('chat-media').remove([message.media_path]);
  }

  async function report(message: Message, reason: string, note?: string) {
    setReporting(null);
    setError('');
    const { error: problem } = await supabase.rpc('report_message', { p_message: message.id, p_reason: reason, p_note: note ?? null });
    if (problem) return setError(problem.message);
    setNotice('Thanks. We’ll review it.');
  }

  /** Translate from the hold menu. */
  function translateFromMenu(message: Message) {
    if (out) return setMenu({ item: message, note: 'You have used all of today’s translations.' });
    setMenu(null);
    setError('');
    setFailed((c) => ({ ...c, [message.id]: '' }));
    setWanted((c) => ({ ...c, [message.id]: true }));
  }

  const find = (messageId: string) => messages.find((m) => m.id === messageId) ?? quotes[messageId] ?? undefined;
  const senderName = (m: Message) => (m.sender_id === me ? 'You' : isCommunity ? memberName(m.sender_id) || 'Member' : (name ?? 'Them'));
  const preview = (m: Message) =>
    m.deleted_at ? 'This message was deleted'
    : m.kind === 'voice' ? 'Voice message'
    : m.original_text ? withoutPostLink(translations[m.id] ?? m.original_text)
    : m.kind === 'image' ? 'Photo' : m.kind === 'video' ? 'Video' : 'File';

  function startReply(message: Message) {
    setMenu(null);
    setEditing(null);
    setReplyTo(message);
  }

  async function copyText(message: Message) {
    setMenu(null);
    const shown = translations[message.id] && !originals[message.id] && message.sender_id !== me ? translations[message.id] : message.original_text;
    if (!shown) return;
    try {
      await Clipboard.setStringAsync(shown);
      setNotice('Copied');
    } catch {
      setError('Couldn’t copy.');
    }
  }

  async function react(message: Message, emoji: string) {
    setMenu(null);
    setError('');
    const mineNow = reactions.find((r) => r.message_id === message.id && r.user_id === me);
    setReactions((current = NO_REACTIONS) => {
      const rest = current.filter((r) => !(r.message_id === message.id && r.user_id === me));
      return mineNow?.emoji === emoji ? rest : [...rest, { message_id: message.id, user_id: me, emoji }];
    });
    const { error: problem } = await supabase.rpc('react_message', { p_message: message.id, p_emoji: emoji });
    if (problem) setError('Couldn’t add that reaction.');
    loadReactions();
  }

  function startSelect(message: Message) {
    setMenu(null);
    setReplyTo(null);
    setSelected([message.id]);
  }
  function toggleSelect(message: Message) {
    if (!forwardable(message)) return;
    setSelected((current) => {
      if (!current) return current;
      const next = current.includes(message.id) ? current.filter((x) => x !== message.id) : [...current, message.id];
      return next.length ? next : null;
    });
  }
  async function openForward() {
    setForwardOpen(true);
    setChosen([]);
    setSearch('');
    setForwardList(undefined);
    const { data } = await supabase.rpc('chat_list');
    setForwardList(((data as { conversation_id: string; name: string }[] | null) ?? []).filter((c) => c.conversation_id !== id));
  }
  function toggleChat(target: string) {
    setChosen((current) => {
      if (current.includes(target)) return current.filter((x) => x !== target);
      if (current.length >= MAX_FORWARD_CHATS) {
        setNotice(`You can forward to ${MAX_FORWARD_CHATS} chats at a time.`);
        return current;
      }
      return [...current, target];
    });
  }
  /** Copies a stored file into another chat's folder (done by the server, nothing is downloaded), then sends it there. */
  async function forwardOne(message: Message, target: string) {
    const base = { conversation_id: target, sender_id: me, original_language: message.original_language, forwarded: true, ...(message.link_preview ? { link_preview: message.link_preview } : {}) };
    const copy = async (bucket: 'chat-media' | 'voice', from: string) => {
      const ext = /\.([A-Za-z0-9]{1,8})$/.exec(from)?.[1] ?? 'bin';
      const to = `${target}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: failed } = await supabase.storage.from(bucket).copy(from, to);
      return failed ? null : to;
    };
    if (message.kind === 'text') return supabase.from('messages').insert({ ...base, kind: 'text', original_text: message.original_text });
    if (message.kind === 'voice') {
      const to = message.audio_path ? await copy('voice', message.audio_path) : null;
      if (!to) return { error: { message: 'Could not copy the voice note.' } };
      return supabase.from('messages').insert({ ...base, kind: 'voice', audio_path: to, duration_seconds: message.duration_seconds });
    }
    const to = message.media_path ? await copy('chat-media', message.media_path) : null;
    if (!to) return { error: { message: 'Could not copy the file.' } };
    return supabase.from('messages').insert({
      ...base,
      kind: message.kind,
      original_text: message.original_text,
      media_path: to,
      media_name: message.media_name,
      media_type: message.media_type ?? null,
      media_size: message.media_size,
      duration_seconds: message.duration_seconds,
    });
  }
  async function sendForward() {
    const items = messages.filter((m) => selected?.includes(m.id) && forwardable(m)).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const targets = chosen;
    setForwardOpen(false);
    if (!items.length || !targets.length) return;
    setError('');
    let failedTargets = 0;
    for (const target of targets) {
      for (const message of items) {
        const { error: problem } = await forwardOne(message, target);
        if (problem) {
          failedTargets++;
          break;
        }
      }
    }
    setSelected(null);
    if (failedTargets) setError(failedTargets === targets.length ? 'You can’t send to those chats right now.' : `Couldn’t send to ${failedTargets} of ${targets.length} chats.`);
    else setNotice('Forwarded');
  }

  async function saveMediaToDevice(message: Message) {
    setMenu(null);
    if (!message.media_path) return;
    try {
      const uri = await downloadMedia(id, message.id, message.media_path);
      const result = await saveToGallery(uri);
      setNotice(result === 'saved' ? 'Saved to your gallery.' : result === 'denied' ? 'Allow Photos access in Settings to save.' : 'Saving to the gallery isn’t available in this version.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t save.');
    }
  }
  function downloadToComputer(message: Message) {
    setMenu(null);
    if (message.media_path) downloadInBrowser(message.media_path, message.media_name ?? (message.kind === 'image' ? 'photo.jpg' : 'file'));
  }

  // Go to one message (a tapped quote, or a search result), loading back to it first if needed.
  const target = useRef('');
  const tries = useRef(0);
  const scrollToTarget = useCallback((index: number) => listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: tries.current === 0 }), []);
  async function jumpTo(messageId: string) {
    target.current = messageId;
    tries.current = 0;
    const index = messages.findIndex((m) => m.id === messageId);
    if (index >= 0) {
      target.current = '';
      return scrollToTarget(index);
    }
    if (!(await loadUntil(messageId))) {
      target.current = '';
      setNotice('That message is too far up.');
    }
    // The effect below scrolls once it has been added to the list.
  }
  useEffect(() => {
    if (!target.current) return;
    const index = messages.findIndex((m) => m.id === target.current);
    if (index < 0) return;
    target.current = '';
    setTimeout(() => scrollToTarget(index), 80);
  }, [messages, scrollToTarget]);
  const jumped = useRef('');
  const jump = useRef(jumpTo);
  useEffect(() => {
    jump.current = jumpTo;
  });
  const any = messages.length > 0;
  useEffect(() => {
    if (!at || jumped.current === at || !any) return;
    jumped.current = at;
    const timer = setTimeout(() => jump.current(at), 300);
    return () => clearTimeout(timer);
  }, [at, any]);

  const canEdit = (m: Message) =>
    m.sender_id === me && !m.deleted_at && m.kind !== 'voice' && Date.now() - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;
  const bubbleRefs = useRef<Record<string, ComponentRef<typeof View> | null>>({});
  /** Holding a message: a tiny vibration, then the menu with the message lifted forward where it was. */
  const openMenu = (item: Message) => {
    tick();
    const node = bubbleRefs.current[item.id];
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => setMenu({ item, rect: width > 0 ? { x, y, width, height } : undefined }));
    } else {
      setMenu({ item });
    }
  };

  // The bubbles always get this same object, which calls whatever the screen's latest functions are.
  const latest = useRef({ openMenu, jumpTo, react, toggleSelect });
  useEffect(() => {
    latest.current = { openMenu, jumpTo, react, toggleSelect };
  });
  const [actions] = useState<BubbleActions>(() => ({
    openMenu: (item) => latest.current.openMenu(item),
    jumpTo: (messageId) => latest.current.jumpTo(messageId),
    react: (item, emoji) => latest.current.react(item, emoji),
    toggleSelect: (item) => latest.current.toggleSelect(item),
    register: (messageId, node) => {
      if (node) bubbleRefs.current[messageId] = node;
      else delete bubbleRefs.current[messageId];
    },
    showOriginal: (messageId, on) => setOriginals((c) => ({ ...c, [messageId]: on })),
    translate: (messageId) => {
      setFailed((c) => ({ ...c, [messageId]: '' }));
      setWanted((c) => ({ ...c, [messageId]: true }));
    },
  }));

  const describe = (item: Message): BubbleData => {
    const mine = item.sender_id === me;
    const translated = mine ? undefined : translations[item.id];
    const needs = translatable(item);
    const quoted = item.reply_to ? find(item.reply_to) : undefined;
    const reacted = reactions.filter((r) => r.message_id === item.id);
    return {
      item,
      mine,
      sender: (isCommunity && !mine && memberName(item.sender_id)) || undefined,
      quoteName: quoted && senderName(quoted),
      quoteText: quoted && preview(quoted),
      translated,
      original: !!originals[item.id],
      needs,
      waiting: item.id === next || !!wanted[item.id],
      // Only a message in another language gets a visible link. In your own language, use the hold menu.
      offer: needs && !translated && !readable(item.original_language) && !out,
      failed: failed[item.id] || undefined,
      tick: mine && showTicks ? tickFor(item) : undefined,
      reactions: REACTIONS.map((emoji) => {
        const list = reacted.filter((r) => r.emoji === emoji);
        return list.length ? `${emoji},${list.length},${list.some((r) => r.user_id === me) ? 1 : 0}` : '';
      }).filter(Boolean).join('|'),
    };
  };
  // Worked out again only when something a bubble shows has changed: not while typing, scrolling or opening a menu.
  const rows = useMemo(
    () => messages.map(describe),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [messages, translations, originals, failed, wanted, next, out, reactions, receipts, members, quotes, settings.understood, language, me, name, isCommunity, showTicks],
  );
  const renderRow = useCallback(
    ({ item: row }: { item: BubbleData }) => (
      <MessageRow
        {...row}
        conversation={id}
        mode={mediaMode}
        actions={actions}
        pick={!selected ? undefined : !forwardable(row.item) ? 'no' : selected.includes(row.item.id) ? 'on' : 'off'}
      />
    ),
    [id, mediaMode, actions, selected],
  );
  const listStyle = useMemo(() => [styles.list, pageScroll.content, { paddingTop: floorHeight + 8, paddingBottom: headerHeight + 8 }], [floorHeight, headerHeight]);
  // The message isn't drawn yet: move close to it by estimate, then try again.
  const tooFar = useCallback(
    ({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
      if (tries.current++ > 12) return setNotice('That message is too far up.');
      listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
      setTimeout(() => scrollToTarget(index), 90);
    },
    [scrollToTarget],
  );
  // Older messages, 15 at a time, as you scroll up. A chat too short to scroll fills the screen first.
  const older = useOlderOnScroll(loadOlder);

  return (
    <Page
      title={name ?? (isGroup ? 'Group' : isCommunity ? 'Community' : 'Chat')}
      subtitle={
        isCommunity
          ? members.length ? `${members.length} ${members.length === 1 ? 'member' : 'members'}` : undefined
          : presence
      }
      detail={!isCommunity && !notActive && spoken ? spokenShort(spoken) : undefined}
      back
      mini={mini}
      onOverlap={setHeaderHeight}
      under={mini ? undefined : <UsageBar usage={usage} onReset={reset} />}
      onTitlePress={isGroup ? () => router.push({ pathname: '/chat-info/[id]', params: { id, name: name ?? '', group: '1' } }) : !isCommunity ? () => router.push({ pathname: '/chat-info/[id]', params: { id, name: name ?? '', ...(personId ? { person: personId } : {}) } }) : undefined}
      action={[
        { label: auto ? 'Auto: On' : 'Auto: Off', onPress: () => choose(!auto) },
        isGroup
          ? {
              label: 'Group info',
              icon: 'information-circle-outline' as const,
              onPress: () => router.push({ pathname: '/group/[id]', params: { id, name: name ?? '' } }),
            }
          : isCommunity
          ? {
              label: 'Community info',
              icon: 'information-circle-outline' as const,
              onPress: () => router.push({ pathname: '/community/[id]', params: { id, name: name ?? '' } }),
            }
          : { label: 'Voice call', icon: 'call-outline' as const, onPress: () => startCall.start(id) },
      ]}>
      <GlassDialog visible={askConsent && !mini} onClose={() => choose(false)}>
        <Text style={styles.cardTitle}>Translate automatically?</Text>
        <Text style={styles.text}>
          This message may be in another language. Translating sends the message (text or voice) to Gemini. You get 50 free translations a day. {TRANSLATION_WARNING}
        </Text>
        <Button label="Yes, translate automatically" onPress={() => choose(true)} />
        <LinkButton label="Not now" onPress={() => choose(false)} />
      </GlassDialog>
      <ReportSheet visible={!!reporting} title="Report message" onClose={() => setReporting(null)} onPick={(reason, note) => reporting && report(reporting, reason, note)} />
      <GlassModal visible={forwardOpen} onClose={() => setForwardOpen(false)}>
        <GlassPanel style={styles.sendPanel}>
          <View style={styles.sendHead}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setForwardOpen(false)} style={styles.sendClose}>
              <Ionicons name="close" size={22} color={Brand.text} />
            </Pressable>
            <Text style={styles.sendTitle}>Send to</Text>
            <View style={[styles.sendClose, { backgroundColor: 'transparent' }]} />
          </View>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={Brand.gray} />
            <TextInput value={search} onChangeText={setSearch} placeholder="Search" placeholderTextColor={Brand.gray} accessibilityLabel="Search chats" testID="pill-input" style={styles.searchInput} />
          </View>
          {!forwardList ? <Text style={styles.sendNote}>Loading…</Text> : null}
          {forwardList && forwardList.length === 0 ? <Text style={styles.sendNote}>You have no other chats yet.</Text> : null}
          <Text style={styles.sendSection}>Recent chats</Text>
          <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" style={styles.forwardScroll}>
            {(forwardList ?? []).filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase())).map((c) => {
              const on = chosen.includes(c.conversation_id);
              return (
                <Pressable key={c.conversation_id} accessibilityRole="button" accessibilityLabel={c.name} accessibilityState={{ selected: on }} style={styles.forwardRow} onPress={() => toggleChat(c.conversation_id)}>
                  <Text style={[styles.text, styles.forwardName]} numberOfLines={1}>{c.name}</Text>
                  <View style={[styles.tick, on && styles.tickOn]}>{on ? <Ionicons name="checkmark" size={16} color={Brand.onSaffron} /> : null}</View>
                </Pressable>
              );
            })}
          </ScrollView>
          {chosen.length ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Send to ${chosen.length}`} onPress={sendForward} style={styles.sendBtn}>
              <Text style={styles.sendBtnText}>Send{chosen.length > 1 ? ` to ${chosen.length} chats` : ''}</Text>
            </Pressable>
          ) : null}
        </GlassPanel>
      </GlassModal>
      {menu?.confirm ? (
        <GlassModal visible onClose={() => setMenu(null)}>
            <GlassPanel style={styles.glassCard}>
              <Text style={styles.cardTitle}>Delete for everyone?</Text>
              <Text style={styles.text}>
                {isCommunity ? 'This erases the message for everyone.' : 'This erases the message for both of you.'} It can’t be undone.
              </Text>
              <GlassItem icon="trash-outline" label="Delete for everyone" danger onPress={() => remove(menu.item, true)} />
              <GlassItem icon="close-outline" label="Cancel" onPress={() => setMenu(null)} />
            </GlassPanel>
        </GlassModal>
      ) : null}
      {menu && !menu.confirm ? (
        <LiftedMenu
          rect={menu.rect}
          mine={menu.item.sender_id === me}
          bubble={<MessageBubble {...describe(menu.item)} conversation={id} mode={mediaMode} actions={actions} lifted />}
          onClose={() => setMenu(null)}
          reactions={
            !menu.item.deleted_at ? (
                <GlassPanel style={styles.emojiPanel}>
                  <View style={styles.emojiRow}>
                    {REACTIONS.map((emoji) => {
                      const on = reactions.some((r) => r.message_id === menu.item.id && r.user_id === me && r.emoji === emoji);
                      return (
                        <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={`React ${emoji}`} onPress={() => react(menu.item, emoji)} style={[styles.emojiBtn, on && styles.emojiOn]}>
                          <Text style={styles.emoji}>{emoji}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </GlassPanel>
            ) : null
          }>
              <GlassPanel>
                {menu.note ? <Text style={[styles.text, styles.glassNote]}>{menu.note}</Text> : null}
                {!menu.item.deleted_at ? <GlassItem icon="return-up-back-outline" label="Reply" onPress={() => startReply(menu.item)} /> : null}
                {forwardable(menu.item) ? (
                  <GlassItem icon="arrow-redo-outline" label="Forward" onPress={() => startSelect(menu.item)} />
                ) : null}
                {menu.item.original_text && !menu.item.deleted_at ? (
                  <GlassItem icon="copy-outline" label="Copy" onPress={() => copyText(menu.item)} />
                ) : null}
                {!menu.item.deleted_at && menu.item.media_path && (menu.item.kind === 'image' || menu.item.kind === 'video') && canCache && canSaveToGallery ? (
                  <GlassItem icon="download-outline" label="Save to device" onPress={() => saveMediaToDevice(menu.item)} />
                ) : null}
                {!menu.item.deleted_at && menu.item.media_path && Platform.OS === 'web' ? (
                  <GlassItem icon="download-outline" label="Download" onPress={() => downloadToComputer(menu.item)} />
                ) : null}
                {translatable(menu.item) && !translations[menu.item.id] ? (
                  <GlassItem icon="language-outline" label="Translate" onPress={() => translateFromMenu(menu.item)} />
                ) : null}
                {menu.item.sender_id !== me && !menu.item.deleted_at ? (
                  <GlassItem icon="sparkles-outline" label="Explain context" onPress={() => setMenu({ item: menu.item, note: 'Explain context is coming soon.' })} />
                ) : null}
                {canEdit(menu.item) ? <GlassItem icon="create-outline" label="Edit" onPress={() => startEdit(menu.item)} /> : null}
                {menu.item.sender_id !== me && !menu.item.deleted_at ? (
                  <GlassItem icon="flag-outline" label="Report" onPress={() => { setMenu(null); setReporting(menu.item); }} />
                ) : null}
                <GlassDivider />
                <GlassItem icon="trash-outline" label="Delete for me" danger onPress={() => remove(menu.item, false)} />
                {(menu.item.sender_id === me || (isCommunity && isOwner)) && !menu.item.deleted_at ? (
                  <GlassItem icon="trash-bin-outline" label="Delete for everyone" danger onPress={() => setMenu({ item: menu.item, confirm: true })} />
                ) : null}
              </GlassPanel>
        </LiftedMenu>
      ) : null}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'web' || mini ? undefined : 'padding'}>
        <FlatList keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          ref={listRef}
          inverted
          data={rows}
          onScrollToIndexFailed={tooFar}
          {...older}
          ListFooterComponent={more ? <View style={styles.older} accessibilityLabel="Loading older messages">{loadingOlder ? <GlassRing size={26} /> : null}</View> : undefined}
          keyExtractor={rowKey}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={VIEWABILITY}
          style={pageScroll.list}
          contentContainerStyle={listStyle}
          renderItem={renderRow}
          // Draw well ahead of the thumb, so a fast flick never runs out of messages and stops dead.
          initialNumToRender={20}
          maxToRenderPerBatch={20}
          updateCellsBatchingPeriod={16}
          windowSize={31}
        />
        {/* Everything under the messages floats over them, so messages scroll visibly (blurred) beneath the glass buttons. */}
        <View style={[styles.floor, { marginTop: -floorHeight }]} pointerEvents="box-none" onLayout={(event) => setFloorHeight(event.nativeEvent.layout.height)}>
        {notice ? <View pointerEvents="none" style={styles.strip}><Text style={styles.stripText}>{notice}</Text></View> : null}
        {iAsked ? <View pointerEvents="none" style={styles.strip}><Text style={styles.stripText}>Message request sent. They’ll see your messages if they accept. You can send up to 3 until then.</Text></View> : null}
        {notActive && !iAsked ? (
          <View style={styles.card}>
            <Text style={styles.text}>This person isn’t in your chats yet. Accept to reply.</Text>
            <Button label="Accept" onPress={acceptRequest} />
          </View>
        ) : null}
        {progress ? <View style={styles.strip}><Text style={styles.stripText}>{progress}</Text></View> : error ? <View style={styles.strip}><ErrorText message={error} /></View> : null}
        {replyTo ? (
          <View style={styles.banner}>
            <View style={styles.replyWords}>
              <Text style={styles.quoteNameBar} numberOfLines={1}>Replying to {senderName(replyTo)}</Text>
              <Text style={styles.bannerText} numberOfLines={1}>{preview(replyTo)}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={() => setReplyTo(null)} hitSlop={8}>
              <Ionicons name="close" size={20} color={Brand.silver} />
            </Pressable>
          </View>
        ) : null}
        {editing ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>Editing message</Text>
            <Pressable accessibilityRole="button" onPress={() => { setEditing(null); setDraft(''); }}>
              <Text style={styles.sendText}>Cancel</Text>
            </Pressable>
          </View>
        ) : null}
        {selected ? (
          <GlassPanel style={styles.selectBar}>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel selection" onPress={() => setSelected(null)} hitSlop={8} style={styles.selectSide}>
              <Ionicons name="close" size={24} color={Brand.text} />
            </Pressable>
            <Text style={styles.selectCount}>{selected.length} Selected</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Forward selected" onPress={openForward} hitSlop={8} style={styles.selectSide}>
              <Ionicons name="arrow-redo-outline" size={24} color={Brand.accent} />
            </Pressable>
          </GlassPanel>
        ) : banned ? (
          <View style={[styles.strip, styles.stripLast]} accessibilityRole="alert">
            <Text style={styles.stripText}>You can read this group but not write until {new Date(myBan!).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</Text>
          </View>
        ) : recording && Recorder ? (
          <Recorder onSend={sendVoice} onCancel={() => setRecording(false)} onError={setError} />
        ) : (
          <>
          {linkCard || linkLoading ? <LinkPreviewBar preview={linkCard} loading={linkLoading} onClose={() => { dismissed.current = linkCard?.url ?? linkLoading; setLinkCard(null); setLinkLoading(''); }} /> : null}
          <ComposerBar
            value={draft}
            onChange={setDraft}
            onSubmit={send}
            inputRef={inputRef}
            onFocus={() => setPanelOpen(false)}
            panelOpen={panelOpen}
            onTogglePanel={togglePanel}
            onCamera={() => attach(takeWithCamera)}
            onMic={() => { setError(''); setRecording(true); }}
            hasMic={!!Recorder}
            editing={!!editing}
            busy={sending}
            placeholder="Message"
          />
          {panelOpen && !editing ? (
            <AttachPanel
              height={mini ? Math.round(mini.height * 0.5) : Math.round(Math.min(460, windowHeight * 0.55))}
              room={MAX_AT_ONCE - pending.length}
              onPhotos={() => attach(pickPhotos)}
              onVideos={() => attach(pickVideos)}
              onCamera={() => attach(takeWithCamera)}
              onLocation={() => setNotice('Sharing your location is coming soon.')}
              onDocument={() => (canPickFiles ? attach(pickFiles) : setNotice('Update the app to send files.'))}
              onNext={attachFromGallery}
            />
          ) : null}
          </>
        )}
        </View>
      </KeyboardAvoidingView>
      {previewOpen && pending.length ? (
        <MediaPreview
          items={pending}
          onChange={setPending}
          onClose={() => { setPending([]); setPreviewOpen(false); setError(''); }}
          onAdd={() => { setPreviewOpen(false); setPanelOpen(true); }}
          onSend={sendPreview}
          sending={sending}
          progress={progress}
          error={error}
        />
      ) : null}
      {startCall.modal}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  // Sits in the normal flow (so the keyboard pushes it up) but is pulled up over the bottom of the message list.
  floor: {},
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: Brand.bubble, borderRadius: 16, padding: 20, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
  cardTitle: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  list: { gap: 8, paddingVertical: 8 },
  older: { height: 40, alignItems: 'center', justifyContent: 'center' },
  // Words that float over the wallpaper sit on a dark strip so they stay readable.
  strip: { alignSelf: 'center', maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 7, marginVertical: 3, borderRadius: 14, backgroundColor: Brand.picture ? Brand.bubble : Brand.glass },
  stripLast: { marginVertical: 14 },
  stripText: { color: Brand.text, fontSize: 13, textAlign: 'center' },
  trayScroll: { flexGrow: 0, flexShrink: 0, height: 98 },
  tray: { gap: 8, paddingVertical: 8, paddingRight: 8 },
  tile: { width: 76, height: 76, borderRadius: 12, backgroundColor: Brand.surface, overflow: 'visible' },
  tileImage: { width: 76, height: 76, borderRadius: 12 },
  tileInfo: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, padding: 6 },
  tileName: { color: Brand.silver, fontSize: 11, textAlign: 'center' },
  add: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Brand.raised },
  remove: { position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: Brand.dangerFill, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, minHeight: 36, backgroundColor: Brand.bubble, borderRadius: 12 },
  bannerText: { color: Brand.silver, fontSize: 14 },
  attachTitle: { color: Brand.text, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16 },
  emojiPanel: { paddingHorizontal: 10, paddingVertical: 8 },
  glassCard: { padding: 20, gap: 12 },
  glassNote: { paddingHorizontal: 20, paddingTop: 12 },
  emojiRow: { flexDirection: 'row', justifyContent: 'space-between' },
  emojiBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emojiOn: { backgroundColor: 'rgba(255,153,51,0.3)', borderWidth: 1, borderColor: Brand.saffron },
  emoji: { fontSize: 26 },
  forwardScroll: { maxHeight: 340 },
  forwardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 20 },
  forwardName: { flex: 1 },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: ink(0.4), alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  tickOff: { opacity: 0.25 },
  sendPanel: { paddingVertical: 12 },
  sendHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 8 },
  sendClose: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: ink(0.1) },
  sendTitle: { color: Brand.text, fontSize: 18, fontWeight: '700' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14, minHeight: 44, borderRadius: 22, backgroundColor: ink(0.1) },
  searchInput: { flex: 1, color: Brand.text, fontSize: 16 },
  sendNote: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingVertical: 8 },
  sendSection: { color: Brand.silver, fontSize: 14, fontWeight: '700', paddingHorizontal: 20, paddingVertical: 6 },
  sendBtn: { marginHorizontal: 16, marginTop: 8, minHeight: 48, borderRadius: 24, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  sendBtnText: { color: Brand.onSaffron, fontSize: 16, fontWeight: '700' },
  selectBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 56, marginVertical: 8 },
  selectSide: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  selectCount: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  quoteNameBar: { color: Brand.accent, fontSize: 13, fontWeight: '700' },
  replyWords: { flex: 1, paddingVertical: 4 },
  text: { color: Brand.text, fontSize: 16 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  input: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 16,
    backgroundColor: Brand.surface,
    color: Brand.text,
    fontSize: 16,
  },
  send: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.surface },
  sendText: { color: Brand.accent, fontSize: 16, fontWeight: '600' },
}));
