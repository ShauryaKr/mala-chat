import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Message = {
  id: string;
  sender_id: string;
  original_text: string;
  original_language: string;
  created_at: string;
};
type Row = Message & { message_translations?: { language: string; body: string }[] };

/** Newest first, without duplicates. */
function merge(current: Message[], incoming: Message[]) {
  const byId = new Map([...current, ...incoming].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export default function Chat() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { profile } = useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [originals, setOriginals] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const me = profile!.id;
  const language = profile!.language;

  const load = useCallback(async () => {
    const { data, error: problem } = await supabase
      .from('messages')
      .select('id, sender_id, original_text, original_language, created_at, message_translations(language, body)')
      .eq('conversation_id', id)
      .eq('kind', 'text')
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

  // Translate incoming messages one at a time, so each is requested only once.
  const next = messages.find(
    (m) => m.sender_id !== me && m.original_language !== language && !translations[m.id] && !failed[m.id],
  )?.id;

  useEffect(() => {
    if (!next) return;
    supabase.functions.invoke('translate', { body: { message_id: next } }).then(({ data, error: problem }) => {
      const body = (data as { body?: string } | null)?.body;
      if (problem || !body) setFailed((current) => ({ ...current, [next]: true }));
      else setTranslations((current) => ({ ...current, [next]: body }));
    });
  }, [next]);

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    const { data, error: problem } = await supabase
      .from('messages')
      .insert({ conversation_id: id, sender_id: me, original_text: text, original_language: language })
      .select('id, sender_id, original_text, original_language, created_at')
      .single();
    setSending(false);
    if (problem) return setError(problem.message);
    setDraft('');
    setMessages((current) => merge(current, [data as Message]));
  }

  return (
    <Page title={name ?? 'Chat'} back>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          inverted
          data={messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => {
            const mine = item.sender_id === me;
            const translated = mine ? undefined : translations[item.id];
            const original = originals[item.id];
            const needs = !mine && item.original_language !== language;
            return (
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                <Text style={styles.text}>{translated && !original ? translated : item.original_text}</Text>
                {translated ? (
                  <Pressable accessibilityRole="button" onPress={() => setOriginals((c) => ({ ...c, [item.id]: !original }))}>
                    <Text style={styles.note}>{original ? 'Show translation' : 'Translated · Show original'}</Text>
                  </Pressable>
                ) : needs && failed[item.id] ? (
                  <Pressable accessibilityRole="button" onPress={() => setFailed((c) => ({ ...c, [item.id]: false }))}>
                    <Text style={styles.note}>Couldn’t translate · Retry</Text>
                  </Pressable>
                ) : needs ? (
                  <Text style={styles.note}>Translating…</Text>
                ) : null}
              </View>
            );
          }}
        />
        <ErrorText message={error} />
        <View style={styles.bar}>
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
          <Pressable accessibilityRole="button" onPress={send} disabled={!draft.trim() || sending} style={styles.send}>
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: 8, paddingVertical: 8 },
  bubble: { maxWidth: '80%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: Brand.red },
  theirs: { alignSelf: 'flex-start', backgroundColor: Brand.surface },
  text: { color: Brand.white, fontSize: 16 },
  note: { color: Brand.white, opacity: 0.6, fontSize: 12 },
  bar: { flexDirection: 'row', gap: 8, paddingVertical: 8 },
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
  sendText: { color: Brand.redBright, fontSize: 16, fontWeight: '600' },
});
