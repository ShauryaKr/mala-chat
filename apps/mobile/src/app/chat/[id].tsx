import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatMedia } from '@/components/chat-media';
import { Button, ErrorText, LinkButton } from '@/components/form';
import { Page } from '@/components/page';
import { UsageBar } from '@/components/usage';
import { Brand } from '@/constants/brand';
import { languageName, TRANSLATION_WARNING } from '@/lib/calls';
import { canPickFiles, canRecord, pickFile, pickPhotoOrVideo, uploadToChat, type Attachment } from '@/lib/media';
import { useSession } from '@/lib/session';
import { useStartCall } from '@/lib/start-call';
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
  media_size: number | null;
  duration_seconds: number | null;
  created_at: string;
};
const COLUMNS =
  'id, sender_id, kind, original_text, original_language, audio_path, media_path, media_name, media_size, duration_seconds, created_at';

// The recorder and the player need expo-audio, which an older phone app may not have.
const Recorder = canRecord
  ? (require('@/components/voice-recorder') as typeof import('@/components/voice-recorder')).VoiceRecorder
  : undefined;
const Player = canRecord
  ? (require('@/components/voice-player') as typeof import('@/components/voice-player')).VoicePlayer
  : undefined;
type Row = Message & { message_translations?: { language: string; body: string }[] };

/** Newest first, without duplicates. */
function merge(current: Message[], incoming: Message[]) {
  const byId = new Map([...current, ...incoming].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export default function Chat() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { profile, settings, saveSettings } = useSession();
  const insets = useSafeAreaInsets();
  const { usage, refresh, reset } = useUsage();
  const [wanted, setWanted] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [originals, setOriginals] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [error, setError] = useState('');
  const [peer, setPeer] = useState<{ language: string }>();
  const startCall = useStartCall(setError);
  const me = profile!.id;
  const language = profile!.language;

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

  useEffect(() => {
    const channel = supabase
      .channel(`chat-${id}-${Math.random()}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        ({ new: row }) => setMessages((current) => merge(current, [row as Message])),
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

  useEffect(() => {
    supabase.rpc('chat_peer', { p_conversation: id }).then(({ data }) => setPeer(data?.[0]));
  }, [id]);

  // Same language, or only emoji and numbers: show as sent, without AI.
  // A voice note in another language can be translated to text; photos, videos and files never are.
  const needsTranslation = (m: Message) =>
    m.sender_id !== me &&
    m.original_language !== language &&
    (m.kind === 'voice' || (m.kind === 'text' && /[\p{L}&]/u.test(m.original_text ?? '')));
  const auto = settings.auto_translate === true;
  const out = !!usage && usage.used >= usage.limit;
  // Ask once, the first time a message in another language arrives.
  const askConsent = settings.auto_translate === null && messages.some(needsTranslation);

  // One request at a time. Automatic mode covers only the 10 newest messages,
  // so opening an old chat doesn't use up the daily limit.
  const next = messages.find(
    (m, index) =>
      needsTranslation(m) && !translations[m.id] && !failed[m.id] && (wanted[m.id] || (auto && index < 10 && !out)),
  )?.id;

  useEffect(() => {
    if (!next) return;
    supabase.functions.invoke('translate', { body: { message_id: next } }).then(({ data, error: problem }) => {
      const result = data as { body?: string; limit_reached?: boolean } | null;
      const body = problem ? undefined : result?.body;
      if (body) setTranslations((current) => ({ ...current, [next]: body }));
      else if (!result?.limit_reached) setFailed((current) => ({ ...current, [next]: true }));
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
      .insert({ conversation_id: id, sender_id: me, original_language: language, ...fields })
      .select(COLUMNS)
      .single();
    if (problem) throw new Error(problem.message);
    setMessages((current) => merge(current, [data as Message]));
  }

  /** Runs one send, with the busy flag and a readable error. */
  async function run(job: () => Promise<void>) {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      await job();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not send.');
    }
    setSending(false);
  }

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    run(async () => {
      await insert({ kind: 'text', original_text: text });
      setDraft('');
    });
  };

  const sendAttachment = (file: Attachment) =>
    run(async () => {
      const path = await uploadToChat('chat-media', id, file, file.kind === 'image' ? 'jpg' : 'bin');
      await insert({
        kind: file.kind,
        media_path: path,
        media_name: file.name.slice(0, 200),
        media_type: file.type.slice(0, 100),
        media_size: file.size || null,
        duration_seconds: file.seconds ?? null,
      });
    });

  const sendVoice = (recorded: { uri: string; seconds: number }) => {
    setRecording(false);
    run(async () => {
      const type = recorded.uri.endsWith('.webm') ? 'audio/webm' : 'audio/mp4';
      const path = await uploadToChat('voice', id, { uri: recorded.uri, name: recorded.uri, type }, 'm4a');
      await insert({ kind: 'voice', audio_path: path, duration_seconds: recorded.seconds });
    });
  };

  async function attach(pick: () => Promise<Attachment | null>) {
    setAttaching(false);
    setError('');
    try {
      const file = await pick();
      if (file) await sendAttachment(file);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not attach that.');
    }
  }

  return (
    <Page
      title={name ?? 'Chat'}
      subtitle={peer ? `Speaks ${languageName(peer.language)}` : undefined}
      back
      action={[
        { label: auto ? 'Auto: On' : 'Auto: Off', onPress: () => choose(!auto) },
        { label: 'Voice call', icon: 'call-outline', onPress: () => startCall.start(id) },
      ]}>
      <UsageBar usage={usage} onReset={reset} />
      <Modal visible={askConsent} transparent animationType="fade" onRequestClose={() => choose(false)}>
        <View style={styles.shade}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Translate automatically?</Text>
            <Text style={styles.text}>
              This message may be in another language. Translating sends the message (text or voice) to Gemini. You get 50 free translations a day. {TRANSLATION_WARNING}
            </Text>
            <Button label="Yes, translate automatically" onPress={() => choose(true)} />
            <LinkButton label="Not now" onPress={() => choose(false)} />
          </View>
        </View>
      </Modal>
      <Modal visible={attaching} transparent animationType="fade" onRequestClose={() => setAttaching(false)}>
        <Pressable style={styles.shade} onPress={() => setAttaching(false)}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Send</Text>
            <Button label="Photo or video" onPress={() => attach(pickPhotoOrVideo)} />
            {canPickFiles ? <Button label="File" onPress={() => attach(pickFile)} /> : null}
            <LinkButton label="Cancel" onPress={() => setAttaching(false)} />
          </View>
        </Pressable>
      </Modal>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        keyboardVerticalOffset={insets.top}>
        <FlatList
          inverted
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => {
            const mine = item.sender_id === me;
            const translated = mine ? undefined : translations[item.id];
            const original = originals[item.id];
            const needs = needsTranslation(item);
            const waiting = item.id === next || wanted[item.id];
            const voice = item.kind === 'voice';
            const text = item.kind === 'text';
            // For a voice note the translation is all there is to show, so no "show original".
            const body = text ? (translated && !original ? translated : item.original_text) : voice ? translated : null;
            const noteStyle = [styles.note, mine && styles.noteMine];
            return (
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                {voice ? (
                  Player && item.audio_path ? (
                    <Player path={item.audio_path} seconds={item.duration_seconds} mine={mine} />
                  ) : (
                    <Text style={[styles.text, mine && styles.textMine]}>Voice note · update the app to play it</Text>
                  )
                ) : null}
                {item.kind === 'image' || item.kind === 'video' || item.kind === 'file' ? (
                  <ChatMedia item={{ ...item, kind: item.kind }} mine={mine} />
                ) : null}
                {body ? <Text style={[styles.text, mine && styles.textMine]}>{body}</Text> : null}
                {translated && translated === item.original_text ? null : translated ? (
                  text ? (
                    <Pressable accessibilityRole="button" onPress={() => setOriginals((c) => ({ ...c, [item.id]: !original }))}>
                      <Text style={noteStyle}>{original ? 'Show translation' : 'Translated · Show original'}</Text>
                    </Pressable>
                  ) : (
                    <Text style={noteStyle}>Translated from voice</Text>
                  )
                ) : needs && failed[item.id] ? (
                  <Pressable accessibilityRole="button" onPress={() => { setFailed((c) => ({ ...c, [item.id]: false })); setWanted((c) => ({ ...c, [item.id]: true })); }}>
                    <Text style={noteStyle}>Couldn’t translate · Retry</Text>
                  </Pressable>
                ) : needs && waiting ? (
                  <Text style={noteStyle}>Translating…</Text>
                ) : needs && !out ? (
                  <Pressable accessibilityRole="button" onPress={() => setWanted((c) => ({ ...c, [item.id]: true }))}>
                    <Text style={noteStyle}>Translate</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          }}
        />
        {messages.some((m) => m.sender_id !== me && translations[m.id] && translations[m.id] !== m.original_text) ? (
          <Text style={styles.warning}>{TRANSLATION_WARNING}</Text>
        ) : null}
        <ErrorText message={error} />
        {recording && Recorder ? (
          <Recorder onSend={sendVoice} onCancel={() => setRecording(false)} onError={setError} />
        ) : (
          <View style={styles.bar}>
            <Pressable accessibilityRole="button" accessibilityLabel="Attach" onPress={() => setAttaching(true)} disabled={sending} style={styles.round}>
              <Ionicons name="add" size={26} color={Brand.saffron} />
            </Pressable>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={send}
              submitBehavior="submit"
              placeholder="Message"
              placeholderTextColor={Brand.gray}
              accessibilityLabel="Message"
              maxLength={4000}
              returnKeyType="send"
              style={styles.input}
            />
            {draft.trim() || !Recorder ? (
              <Pressable accessibilityRole="button" onPress={send} disabled={!draft.trim() || sending} style={styles.send}>
                <Text style={styles.sendText}>Send</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="Record a voice note" onPress={() => { setError(''); setRecording(true); }} disabled={sending} style={styles.round}>
                <Ionicons name="mic" size={24} color={Brand.saffron} />
              </Pressable>
            )}
          </View>
        )}
      </KeyboardAvoidingView>
      {startCall.modal}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 20, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
  cardTitle: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  list: { gap: 8, paddingVertical: 8 },
  warning: { color: Brand.gray, fontSize: 12, textAlign: 'center' },
  bubble: { maxWidth: '80%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: Brand.saffron },
  theirs: { alignSelf: 'flex-start', backgroundColor: Brand.surface },
  text: { color: Brand.white, fontSize: 16 },
  textMine: { color: Brand.onSaffron },
  note: { color: Brand.white, opacity: 0.6, fontSize: 12 },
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
