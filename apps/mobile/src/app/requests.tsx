import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, LinkButton } from '@/components/form';
import { Page } from '@/components/page';
import { PressableLabel } from '@/components/pressable-label';
import { Brand } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { supabase } from '@/lib/supabase';

type Request = { conversation_id: string; user_id: string; display_name: string; username: string | null; language: string; messages: number; last_at: string };
type Line = { id: string; kind: string; original_text: string | null };

const describe = (line: Line) =>
  line.kind === 'text' || line.original_text ? (line.original_text ?? '') : line.kind === 'voice' ? 'Voice message' : line.kind === 'image' ? 'Photo' : line.kind === 'video' ? 'Video' : 'File';

/** One request: who sent it, what they said (in their own words, not translated), and Accept, Decline or Block. */
function RequestCard({ request, onDone }: { request: Request; onDone: (id: string, opened?: boolean) => void }) {
  const [lines, setLines] = useState<Line[]>();
  const [busy, setBusy] = useState('');
  const [blockAsk, setBlockAsk] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.from('messages').select('id, kind, original_text').eq('conversation_id', request.conversation_id)
      .is('deleted_at', null).order('created_at', { ascending: true }).limit(3)
      .then(({ data }) => setLines((data as Line[] | null) ?? []));
  }, [request.conversation_id]);

  async function respond(action: 'accept' | 'decline' | 'block') {
    if (action === 'block' && !blockAsk) return setBlockAsk(true);
    setBusy(action);
    setError('');
    const { error: failed } = await supabase.rpc('respond_request', { p_conversation: request.conversation_id, p_action: action });
    setBusy('');
    if (failed) return setError('Couldn’t do that. Check your internet and try again.');
    onDone(request.conversation_id, action === 'accept');
    if (action === 'accept') router.push({ pathname: '/chat/[id]', params: { id: request.conversation_id, name: request.display_name } });
  }

  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${request.display_name}’s profile`} style={styles.who} onPress={() => router.push({ pathname: '/person/[id]', params: { id: request.user_id } })}>
        <Avatar name={request.display_name} />
        <View style={styles.words}>
          <Text style={styles.name} numberOfLines={1}>{request.display_name}</Text>
          <Text style={styles.sub} numberOfLines={1}>{request.username ? `@${request.username} · ` : ''}{languageName(request.language)}</Text>
        </View>
      </Pressable>
      {lines === undefined ? <ActivityIndicator color={Brand.saffron} /> : lines.map((line) => <Text key={line.id} style={styles.bubble}>{describe(line)}</Text>)}
      <ErrorText message={error} />
      <Button label="Accept" onPress={() => respond('accept')} busy={busy === 'accept'} disabled={!!busy} />
      <PressableLabel label="Decline" onPress={() => !busy && respond('decline')} />
      <LinkButton label={blockAsk ? 'Tap again to block. They won’t be told.' : 'Block'} onPress={() => respond('block')} disabled={!!busy} />
    </View>
  );
}

export default function Requests() {
  const [requests, setRequests] = useState<Request[]>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('message_requests');
    if (failed) return setError('Couldn’t load your message requests. Check your internet.');
    setError('');
    setRequests(data as Request[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return (
    <Page title="Message requests" back>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.hint}>These people aren’t in your chats yet. They can’t see if you read their messages, and they aren’t told if you decline. Messages stay in their own language until you accept.</Text>
        <ErrorText message={error} />
        {requests === undefined ? (
          error ? null : <ActivityIndicator color={Brand.saffron} style={styles.wait} />
        ) : requests.length === 0 ? (
          <Text style={styles.hint}>No message requests.</Text>
        ) : (
          requests.map((request) => (
            <RequestCard key={request.conversation_id} request={request} onDone={(id) => setRequests((list) => list?.filter((r) => r.conversation_id !== id))} />
          ))
        )}
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingTop: 16, paddingBottom: 48 },
  wait: { marginTop: 32 },
  hint: { color: Brand.gray, fontSize: 14 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 16, gap: 12 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  sub: { color: Brand.gray, fontSize: 14 },
  bubble: { color: Brand.white, fontSize: 16, backgroundColor: Brand.raised, borderRadius: 12, padding: 12, overflow: 'hidden' },
});
