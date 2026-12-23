import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { FlatList, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatMedia } from '@/components/chat-media';
import { prepareVideo } from '@/lib/video-edit';
import { AttachPanel } from '@/components/attach-panel';
import { ComposerBar } from '@/components/composer-bar';
import { LiftedMenu, type Rect } from '@/components/lifted-menu';
import { MediaPreview } from '@/components/media-preview';
import { WebCamera } from '@/components/web-camera';
import { LinkCard, LinkPreviewBar, LinkText } from '@/components/link-text';
import { ReportSheet } from '@/components/report-sheet';
import { GlassDialog, GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Button, ErrorText, LinkButton } from '@/components/form';
import { Page } from '@/components/page';
import { Ticks, type TickState } from '@/components/ticks';
import { UsageBar } from '@/components/usage';
import { Brand } from '@/constants/brand';
import { languageName, TRANSLATION_WARNING } from '@/lib/calls';
import { canPickFiles, canRecord, MAX_AT_ONCE, pickFiles, pickPhotos, pickVideos, preparePhoto, resolveGallery, takeWithCamera, uploadToChat, type Attachment, type GalleryAsset, type Picked } from '@/lib/media';
import { emojiOnly, emojiSize } from '@/lib/emoji';
import { usePresence } from '@/lib/presence';
import { useSession } from '@/lib/session';
import { useStartCall } from '@/lib/start-call';
import { useLiveReload } from '@/lib/live';
import { canCache, canSaveToGallery, downloadInBrowser, downloadMedia, getMode, saveToGallery, type MediaMode } from '@/lib/media-cache';
import { tick } from '@/lib/haptics';
import { fetchPreview, firstUrl, isOnlyLink, looksFinished, type LinkPreview } from '@/lib/link-preview';
import { supabase } from '@/lib/supabase';
import { useUnread } from '@/lib/unread';
import { useUsage } from '@/lib/translation';

type Message = {
  id: string;
  sender_id: string;
  kind: 'text' | 'voice' | 'image' | 'video' | 'file';
  original_text: string | null;
  original_language: string;
  audio_path: string | null;
  media_path: string | null;
  media_name: string | null;
  media_type?: string | null;
  media_size: number | null;
  duration_seconds: number | null;
  edited_at: string | null;
  deleted_at: string | null;
  reply_to: string | null;
  forwarded: boolean;
  link_preview?: LinkPreview | null;
  created_at: string;
};
const COLUMNS =
  'id, sender_id, kind, original_text, original_language, audio_path, media_path, media_name, media_type, media_size, duration_seconds, edited_at, deleted_at, reply_to, forwarded, link_preview, created_at';

// The recorder and the player need expo-audio, which an older phone app may not have.
const Recorder = canRecord
  ? (require('@/components/voice-recorder') as typeof import('@/components/voice-recorder')).VoiceRecorder
  : undefined;
const Player = canRecord
  ? (require('@/components/voice-player') as typeof import('@/components/voice-player')).VoicePlayer
  : undefined;
type Row = Message & { message_translations?: { language: string; body: string }[] };

const MAX_FORWARD_CHATS = 5;
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
type Reaction = { message_id: string; user_id: string; emoji: string };
const EDIT_WINDOW_MS = 60 * 60 * 1000;
type Member = { user_id: string; display_name: string; avatar_path: string | null; language: string; role: string; banned_until?: string | null };
// A message counts as "on screen" once it has been mostly visible for a moment. Fast scrolling past doesn't count.
const VIEWABILITY = { itemVisiblePercentThreshold: 40, minimumViewTime: 250 };
const EMPTY_CONTENT = { original_text: null, audio_path: null, media_path: null, media_name: null, media_size: null, duration_seconds: null };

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

/** Newest first, without duplicates. */
function merge(current: Message[], incoming: Message[]) {
  const byId = new Map([...current, ...incoming].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export default function Chat() {
  const { id, name, community, group, at } = useLocalSearchParams<{ id: string; name?: string; community?: string; group?: string; at?: string }>();
  // A community is a group chat. Everything else works as in a one-to-one chat.
  const isGroup = group === '1';
  const isCommunity = community === '1' || isGroup;
  const { profile, settings, saveSettings } = useSession();
  const insets = useSafeAreaInsets();
  const { usage, refresh, reset } = useUsage();
  const [wanted, setWanted] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [originals, setOriginals] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState('');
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
  const [previewOpen, setPreviewOpen] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const { height: windowHeight } = useWindowDimensions();
  const [pending, setPending] = useState<Attachment[]>([]);
  const [progress, setProgress] = useState('');
  const [menu, setMenu] = useState<{ item: Message; confirm?: boolean; note?: string; rect?: Rect } | null>(null);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { key: string }[] }) => {
    setVisible(Object.fromEntries(viewableItems.map((v) => [v.key, true])));
  }, []);
  const [editing, setEditing] = useState<Message | null>(null);
  const [error, setError] = useState('');
  const [peer, setPeer] = useState<{ language: string }>();
  const [personId, setPersonId] = useState<string>();
  // 'request' or 'declined' = not a normal chat yet (a message request).
  const [chatState, setChatState] = useState<{ status: string; requested_by: string | null }>();
  const [members, setMembers] = useState<Member[]>([]);
  const [reporting, setReporting] = useState<Message | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [quotes, setQuotes] = useState<Record<string, Message | null>>({});
  // Forwarding: first tick the messages, then pick up to 5 chats.
  const [selected, setSelected] = useState<string[] | null>(null);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardList, setForwardList] = useState<{ conversation_id: string; name: string }[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const listRef = useRef<FlatList<Message>>(null);
  const [notice, setNotice] = useState('');
  const triedMembers = useRef('');
  const startCall = useStartCall(setError);
  const me = profile!.id;
  const [mediaMode, setMediaMode] = useState<MediaMode>(() => getMode(profile!.id, id));
  // The setting is changed on the chat info page; pick it up when coming back.
  useFocusEffect(useCallback(() => setMediaMode(getMode(me, id)), [me, id]));
  const language = profile!.language;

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

  const load = useCallback(async () => {
    const { data, error: problem } = await supabase
      .from('messages')
      .select(`${COLUMNS}, message_translations(language, body)`)
      .eq('conversation_id', id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (problem) return setError(problem.message);
    const rows = data as Row[];
    setMessages((current) => merge(current, rows));
    setTranslations((current) => {
      const next = { ...current };
      for (const row of rows) {
        const saved = row.message_translations?.find((t) => t.language === language);
        if (saved) next[row.id] = saved.body;
      }
      return next;
    });
  }, [id, language]);

  const loadReactions = useCallback(async () => {
    const { data } = await supabase.rpc('chat_reactions', { p_conversation: id });
    if (data) setReactions(data as Reaction[]);
  }, [id]);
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
    supabase.from('messages').select(COLUMNS).in('id', missing).then(({ data }) => {
      if (data) setQuotes((current) => ({ ...current, ...Object.fromEntries((data as Message[]).map((m) => [m.id, m])) }));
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
  }, [id, load]);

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
      if (data && typeof (data as { status?: unknown }).status === 'string') setChatState(data as { status: string; requested_by: string | null });
    });
  }, [id]);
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
      supabase.rpc('chat_peer', { p_conversation: id }).then(({ data }) => setPeer(data?.[0]));
      supabase.rpc('chat_person', { p_conversation: id }).then(({ data }) => setPersonId((data as string | null) ?? undefined));
    }
  }, [id, isCommunity]);

  // Ticks: which of my messages the others have received and read. Asked again every few seconds while the chat is open.
  // (Groups count as communities in this screen, but they do get ticks; Hyperlocal and public communities don't.)
  type Receipts = { show_delivered: boolean; show_read: boolean; delivered_upto: string | null; read_upto: string | null };
  const [receipts, setReceipts] = useState<Receipts | null>(null);
  const showTicks = !isCommunity || isGroup;
  const loadReceipts = useCallback(() => {
    if (!showTicks) return;
    supabase.rpc('chat_receipts', { p_conversation: id }).then(({ data }) => setReceipts((data as Receipts[] | null)?.[0] ?? null));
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

  const loadMembers = useCallback(async () => {
    const { data } = await supabase.rpc(isGroup ? 'group_members_list' : 'community_members_list', { p_conversation: id });
    if (data) setMembers(data as Member[]);
  }, [id, isGroup]);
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
    m.sender_id !== me && !m.deleted_at && (m.kind === 'voice' || /[\p{L}&]/u.test(m.original_text ?? ''));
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
      .select(COLUMNS)
      .single();
    if (problem) throw new Error(problem.message);
    setMessages((current) => merge(current, [data as Message]));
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
    : m.original_text ? (translations[m.id] ?? m.original_text)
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
    setReactions((current) => {
      const rest = current.filter((r) => !(r.message_id === message.id && r.user_id === me));
      return mineNow?.emoji === emoji ? rest : [...rest, { message_id: message.id, user_id: me, emoji }];
    });
    const { error: problem } = await supabase.rpc('react_message', { p_message: message.id, p_emoji: emoji });
    if (problem) setError('Couldn’t add that reaction.');
    loadReactions();
  }

  const forwardable = (m: Message) =>
    !m.deleted_at && (m.kind === 'text' ? !!m.original_text : m.kind === 'voice' ? !!m.audio_path : !!m.media_path);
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

  // Coming from Search chat: scroll to the message that was tapped, once.
  const jumped = useRef('');
  useEffect(() => {
    if (!at || jumped.current === at || messages.length === 0) return;
    const index = messages.findIndex((m) => m.id === at);
    jumped.current = at;
    if (index < 0) return setNotice('That message is further up.');
    setTimeout(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 300);
  }, [at, messages]);

  function jumpTo(messageId: string) {
    const index = messages.findIndex((m) => m.id === messageId);
    if (index < 0) return setNotice('That message is further up.');
    listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
  }

  /** While choosing messages to forward, each row gets a circle on its left. */
  const withSelect = (item: Message, bubble: ReactNode) => {
    if (!selected) return bubble;
    const can = forwardable(item);
    const on = selected.includes(item.id);
    return (
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !can }} accessibilityLabel={`Select message${can ? '' : ' (can’t be forwarded)'}`} onPress={() => toggleSelect(item)} style={styles.selectRow}>
        <View style={[styles.tick, on && styles.tickOn, !can && styles.tickOff]}>{on ? <Ionicons name="checkmark" size={16} color={Brand.onSaffron} /> : null}</View>
        <View style={styles.selectBody} pointerEvents="none">{bubble}</View>
      </Pressable>
    );
  };

  const canEdit = (m: Message) =>
    m.sender_id === me && !m.deleted_at && m.kind !== 'voice' && Date.now() - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;
  // Long-press on a phone, right-click on the website.
  const menuProps = (m: Message) =>
    (Platform.OS === 'web'
      ? { onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault(); openMenu(m); } }
      : {}) as object;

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

  /** One message bubble. `lifted` is the copy shown floating above the blur while the menu is open. */
  const renderBubble = (item: Message, lifted = false): ReactNode => {
    const mine = item.sender_id === me;
    const translated = mine ? undefined : translations[item.id];
    const original = originals[item.id];
    const needs = translatable(item);
    // Only emoji: one alone sits big with no bubble, several sit big in a snug bubble.
    const emojis = item.kind === 'text' && !item.reply_to && !item.forwarded && !item.link_preview ? emojiOnly(item.original_text) : 0;
    const clock = new Date(item.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const meta = (onDark: boolean) => (
      <View style={styles.meta}>
        <Text style={[styles.time, mine && !onDark && styles.timeMine]}>{clock}</Text>
        {mine && showTicks ? <Ticks state={tickFor(item)} onDark={onDark} /> : null}
      </View>
    );
    // Only a message in another language gets a visible link. In your own language, use the hold menu.
    const differs = !readable(item.original_language);
    const waiting = item.id === next || wanted[item.id];
    const voice = item.kind === 'voice';
    // Text, and the caption of a photo, video or file. A voice note has only its translation.
    const text = !voice;
    const same = !!translated && translated === item.original_text;
    const shown = !same && !!translated && !(text && original);
    const body = text ? (translated && !original ? translated : item.original_text) : translated;
    const noteStyle = [styles.note, mine && styles.noteMine];
    const link = (label: string, onPress: () => void) => (
      <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6}>
        <Text style={styles.link}>{label}</Text>
      </Pressable>
    );
    if (item.deleted_at) {
      return (
        <Pressable
          onLongPress={lifted ? undefined : () => openMenu(item)}
          {...(lifted ? {} : menuProps(item))}
          ref={lifted ? undefined : (node: ComponentRef<typeof View> | null) => { bubbleRefs.current[item.id] = node; }}
          style={[styles.bubble, styles.deleted, mine ? styles.mineSide : styles.theirs, lifted && styles.liftedBubble]}>
          <Text style={styles.deletedText}>This message was deleted</Text>
        </Pressable>
      );
    }
    if (emojis === 1) {
      return (
        <Pressable
          onLongPress={lifted ? undefined : () => openMenu(item)}
          delayLongPress={350}
          {...(lifted ? {} : menuProps(item))}
          ref={lifted ? undefined : (node: ComponentRef<typeof View> | null) => { bubbleRefs.current[item.id] = node; }}
          style={[styles.bigEmoji, mine ? styles.mineSide : styles.theirs, styles.noBackground, lifted && styles.liftedBubble]}>
          <Text style={{ fontSize: emojiSize(1), lineHeight: emojiSize(1) + 14 }}>{item.original_text?.trim()}</Text>
          <View style={styles.timePill}>{meta(true)}</View>
          {(() => {
            const reacted = reactions.filter((r) => r.message_id === item.id);
            if (!reacted.length) return null;
            const groups = REACTIONS.map((e) => [e, reacted.filter((r) => r.emoji === e)] as const).filter(([, list]) => list.length);
            return (
              <View style={[styles.chips, mine ? styles.chipsMine : styles.chipsTheirs, styles.chipsBig]}>
                {groups.map(([emoji, list]) => (
                  <View key={emoji} style={styles.chip}>
                    <Text style={styles.chipText}>{emoji}{list.length > 1 ? ` ${list.length}` : ''}</Text>
                  </View>
                ))}
              </View>
            );
          })()}
        </Pressable>
      );
    }
    return (
      <Pressable
        onLongPress={lifted ? undefined : () => openMenu(item)}
        delayLongPress={350}
        {...(lifted ? {} : menuProps(item))}
        ref={lifted ? undefined : (node: ComponentRef<typeof View> | null) => { bubbleRefs.current[item.id] = node; }}
        style={[styles.bubble, mine ? styles.mine : styles.theirs, lifted && styles.liftedBubble, emojis > 1 && styles.emojiBubble, reactions.some((r) => r.message_id === item.id) && styles.withReactions]}>
        {isCommunity && !mine && memberName(item.sender_id) ? (
          <Text style={styles.sender}>{memberName(item.sender_id)}</Text>
        ) : null}
        {item.forwarded ? <Text style={noteStyle}>↪ Forwarded</Text> : null}
        {item.reply_to ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Go to the original message" onPress={() => jumpTo(item.reply_to!)} style={[styles.quote, mine && styles.quoteMine]}>
            {find(item.reply_to) ? (
              <>
                <Text style={[styles.quoteName, mine && styles.textMine]} numberOfLines={1}>{senderName(find(item.reply_to)!)}</Text>
                <Text style={[styles.quoteText, mine && styles.textMine]} numberOfLines={2}>{preview(find(item.reply_to)!)}</Text>
              </>
            ) : (
              <Text style={[styles.quoteText, mine && styles.textMine]}>Original message unavailable</Text>
            )}
          </Pressable>
        ) : null}
        {voice ? (
          Player && item.audio_path ? (
            <Player path={item.audio_path} seconds={item.duration_seconds} mine={mine} />
          ) : (
            <Text style={[styles.text, mine && styles.textMine]}>Voice note · update the app to play it</Text>
          )
        ) : null}
        {item.kind === 'image' || item.kind === 'video' || item.kind === 'file' ? (
          <ChatMedia item={{ ...item, kind: item.kind }} mine={mine} conversation={id} messageId={item.id} mode={mediaMode} onLongPress={lifted ? undefined : () => openMenu(item)} />
        ) : null}
        {needs && translated && !same && text
          ? link(original ? 'Translate' : 'Show original', () => setOriginals((c) => ({ ...c, [item.id]: !original })))
          : needs && !translated && failed[item.id]
            ? link(`Couldn’t translate · ${failed[item.id]} · Retry`, () => {
                setFailed((c) => ({ ...c, [item.id]: '' }));
                setWanted((c) => ({ ...c, [item.id]: true }));
              })
            : needs && !translated && waiting
              ? <Text style={noteStyle}>Translating…</Text>
              : needs && !translated && differs && !out
                ? link('Translate', () => setWanted((c) => ({ ...c, [item.id]: true })))
                : null}
        {item.link_preview && text && firstUrl(item.original_text) === item.link_preview.url ? (
          <LinkCard preview={item.link_preview} mine={mine} onLongPress={lifted ? undefined : () => openMenu(item)} />
        ) : null}
        {emojis > 1 ? <Text style={{ fontSize: emojiSize(emojis), lineHeight: emojiSize(emojis) + 8 }}>{item.original_text?.trim()}</Text> : null}
        {!emojis && body && !(item.link_preview && text && firstUrl(item.original_text) === item.link_preview.url && isOnlyLink(body)) ? <LinkText text={body} mine={mine} style={[styles.text, mine && styles.textMine]} onLongPress={lifted ? undefined : () => openMenu(item)} /> : null}
        {same ? <Text style={noteStyle}>Already in your language</Text> : null}
        {shown ? (
          <Text style={noteStyle}>
            {text ? 'Translated by AI · may not be exact' : 'Translated from voice by AI · may not be exact'}
          </Text>
        ) : null}
        {item.edited_at ? <Text style={noteStyle}>edited</Text> : null}
        {meta(false)}
        {(() => {
          const mine_ = reactions.filter((r) => r.message_id === item.id);
          if (!mine_.length) return null;
          const groups = REACTIONS.map((e) => [e, mine_.filter((r) => r.emoji === e)] as const).filter(([, list]) => list.length);
          return (
            <View style={[styles.chips, mine ? styles.chipsMine : styles.chipsTheirs]}>
              {groups.map(([emoji, list]) => {
                const own = list.some((r) => r.user_id === me);
                return (
                  <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={`${emoji} ${list.length}`} onPress={() => (own ? react(item, emoji) : undefined)} style={[styles.chip, own && styles.chipOwn]}>
                    <Text style={styles.chipText}>{emoji}{list.length > 1 ? ` ${list.length}` : ''}</Text>
                  </Pressable>
                );
              })}
            </View>
          );
        })()}
      </Pressable>
    );
  };

  return (
    <Page
      title={name ?? (isGroup ? 'Group' : isCommunity ? 'Community' : 'Chat')}
      subtitle={
        isCommunity
          ? members.length ? `${members.length} ${members.length === 1 ? 'member' : 'members'}` : undefined
          : [presence, peer ? `Speaks ${languageName(peer.language)}` : ''].filter(Boolean).join(' · ') || undefined
      }
      back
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
      <UsageBar usage={usage} onReset={reset} />
      <GlassDialog visible={askConsent} onClose={() => choose(false)}>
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
              <Ionicons name="close" size={22} color={Brand.white} />
            </Pressable>
            <Text style={styles.sendTitle}>Send to</Text>
            <View style={styles.sendClose} />
          </View>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={Brand.gray} />
            <TextInput value={search} onChangeText={setSearch} placeholder="Search" placeholderTextColor={Brand.gray} accessibilityLabel="Search chats" style={styles.searchInput} />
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
          bubble={renderBubble(menu.item, true)}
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
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        keyboardVerticalOffset={insets.top}>
        <FlatList keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          ref={listRef}
          inverted
          data={messages}
          onScrollToIndexFailed={() => setNotice('That message is further up.')}
          keyExtractor={(m) => m.id}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={VIEWABILITY}
          contentContainerStyle={[styles.list, { paddingTop: floorHeight + 8 }]}
          extraData={selected}
          renderItem={({ item }) => withSelect(item, renderBubble(item))}
        />
        {/* Everything under the messages floats over them, so messages scroll visibly (blurred) beneath the glass buttons. */}
        <View style={[styles.floor, { marginTop: -floorHeight }]} pointerEvents="box-none" onLayout={(event) => setFloorHeight(event.nativeEvent.layout.height)}>
        {notice ? <Text style={styles.warning}>{notice}</Text> : null}
        {iAsked ? <Text style={styles.warning}>Message request sent. They’ll see your messages if they accept. You can send up to 3 until then.</Text> : null}
        {notActive && !iAsked ? (
          <View style={styles.card}>
            <Text style={styles.text}>This person isn’t in your chats yet. Accept to reply.</Text>
            <Button label="Accept" onPress={acceptRequest} />
          </View>
        ) : null}
        {progress ? <Text style={styles.warning}>{progress}</Text> : <ErrorText message={error} />}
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
              <Ionicons name="close" size={24} color={Brand.white} />
            </Pressable>
            <Text style={styles.selectCount}>{selected.length} Selected</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Forward selected" onPress={openForward} hitSlop={8} style={styles.selectSide}>
              <Ionicons name="arrow-redo-outline" size={24} color={Brand.saffron} />
            </Pressable>
          </GlassPanel>
        ) : banned ? (
          <View style={styles.bar} accessibilityRole="alert">
            <Text style={styles.warning}>You can read this group but not write until {new Date(myBan!).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</Text>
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
              height={Math.round(Math.min(460, windowHeight * 0.55))}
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
      {Platform.OS === 'web' ? <WebCamera /> : null}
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Sits in the normal flow (so the keyboard pushes it up) but is pulled up over the bottom of the message list.
  floor: {},
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 20, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
  cardTitle: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  list: { gap: 8, paddingVertical: 8 },
  warning: { color: Brand.gray, fontSize: 12, textAlign: 'center' },
  sender: { color: Brand.saffron, fontSize: 12, fontWeight: '700' },
  liftedBubble: { maxWidth: '100%', alignSelf: 'stretch' },
  meta: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 4 },
  time: { color: Brand.white, opacity: 0.6, fontSize: 11 },
  timeMine: { color: Brand.onSaffron, opacity: 0.65 },
  timePill: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, marginTop: 2, alignSelf: 'flex-end' },
  bigEmoji: { maxWidth: '80%', gap: 2 },
  noBackground: { backgroundColor: 'transparent' },
  emojiBubble: { paddingVertical: 6 },
  bubble: { maxWidth: '80%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: Brand.saffron },
  theirs: { alignSelf: 'flex-start', backgroundColor: Brand.surface },
  mineSide: { alignSelf: 'flex-end' },
  deleted: { backgroundColor: 'transparent', borderWidth: 1, borderColor: Brand.raised },
  deletedText: { color: Brand.gray, fontSize: 14, fontStyle: 'italic' },
  trayScroll: { flexGrow: 0, flexShrink: 0, height: 98 },
  tray: { gap: 8, paddingVertical: 8, paddingRight: 8 },
  tile: { width: 76, height: 76, borderRadius: 12, backgroundColor: Brand.surface, overflow: 'visible' },
  tileImage: { width: 76, height: 76, borderRadius: 12 },
  tileInfo: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, padding: 6 },
  tileName: { color: Brand.silver, fontSize: 11, textAlign: 'center' },
  add: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Brand.raised },
  remove: { position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: Brand.dangerFill, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, minHeight: 36, backgroundColor: Brand.surface, borderRadius: 12 },
  bannerText: { color: Brand.silver, fontSize: 14 },
  attachTitle: { color: Brand.white, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16 },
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
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  tickOff: { opacity: 0.25 },
  sendPanel: { paddingVertical: 12 },
  sendHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 8 },
  sendClose: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  sendTitle: { color: Brand.white, fontSize: 18, fontWeight: '700' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14, minHeight: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.1)' },
  searchInput: { flex: 1, color: Brand.white, fontSize: 16 },
  sendNote: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingVertical: 8 },
  sendSection: { color: Brand.silver, fontSize: 14, fontWeight: '700', paddingHorizontal: 20, paddingVertical: 6 },
  sendBtn: { marginHorizontal: 16, marginTop: 8, minHeight: 48, borderRadius: 24, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  sendBtnText: { color: Brand.onSaffron, fontSize: 16, fontWeight: '700' },
  selectRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  selectBody: { flex: 1 },
  selectBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 56, marginVertical: 8 },
  selectSide: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  selectCount: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  quote: { borderLeftWidth: 3, borderLeftColor: Brand.saffron, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, gap: 2 },
  quoteMine: { borderLeftColor: Brand.onSaffron, backgroundColor: 'rgba(0,0,0,0.12)' },
  quoteName: { color: Brand.saffron, fontSize: 12, fontWeight: '700' },
  quoteNameBar: { color: Brand.saffron, fontSize: 13, fontWeight: '700' },
  quoteText: { color: Brand.silver, fontSize: 13 },
  replyWords: { flex: 1, paddingVertical: 4 },
  // Reactions sit in small pills that overlap the bottom edge of the bubble, like iMessage and WhatsApp.
  withReactions: { marginBottom: 16 },
  chips: { position: 'absolute', bottom: -16, flexDirection: 'row', gap: 4 },
  chipsBig: { bottom: 24 },
  chipsTheirs: { left: 8 },
  chipsMine: { right: 8 },
  chip: { borderRadius: 14, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: '#1C1C1E', borderWidth: 2, borderColor: Brand.black },
  chipOwn: { borderColor: Brand.saffron },
  chipText: { color: Brand.white, fontSize: 16 },
  text: { color: Brand.white, fontSize: 16 },
  textMine: { color: Brand.onSaffron },
  note: { color: Brand.white, opacity: 0.6, fontSize: 12 },
  link: { color: Brand.saffron, fontSize: 13, fontWeight: '600' },
  noteMine: { color: Brand.onSaffron, opacity: 0.75 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  input: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 16,
    backgroundColor: Brand.surface,
    color: Brand.white,
    fontSize: 16,
  },
  send: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.surface },
  sendText: { color: Brand.saffron, fontSize: 16, fontWeight: '600' },
});
