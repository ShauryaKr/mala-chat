import { router, useLocalSearchParams } from 'expo-router';
import { goBack } from '@/lib/nav';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { BlockSheet, type BlockKind } from '@/components/block-sheet';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PressableLabel } from '@/components/pressable-label';
import { SmallButton } from '@/components/small-button';
import { Brand, themed } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { supabase } from '@/lib/supabase';
import type { Request } from '../requests';

type Line = { id: string; kind: string; original_text: string | null; created_at: string };
type Relation = { followers: number; following: number; i_follow: boolean; follows_me: boolean };

const describe = (line: Line) =>
  line.original_text ? line.original_text : line.kind === 'voice' ? 'Voice message' : line.kind === 'image' ? 'Photo' : line.kind === 'video' ? 'Video' : 'File';

const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} at ${d.toLocaleString('en', { hour: 'numeric', minute: '2-digit' })}`.toUpperCase();
};

/** One message request, read-only: who it is, what they wrote (not translated yet), and Block, Delete or Accept. */
export default function RequestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [request, setRequest] = useState<Request | null>();
  const [relation, setRelation] = useState<Relation>();
  const [lines, setLines] = useState<Line[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [blockOpen, setBlockOpen] = useState(false);

  useEffect(() => {
    let current = true;
    (async () => {
      const { data, error: failed } = await supabase.rpc('message_requests');
      if (!current) return;
      if (failed) return setError('Couldn’t load this request. Check your internet.');
      const found = (data as Request[]).find((r) => r.conversation_id === id) ?? null;
      setRequest(found);
      if (!found) return;
      supabase.rpc('person_relation', { p_user: found.user_id }).then((result) => {
        const row = (result.data as Relation[] | null)?.[0];
        if (current && row) setRelation(row);
      });
      supabase.from('messages').select('id, kind, original_text, created_at').eq('conversation_id', id)
        .is('deleted_at', null).order('created_at', { ascending: true }).limit(20)
        .then(({ data: rows }) => current && setLines((rows as Line[] | null) ?? []));
    })();
    return () => {
      current = false;
    };
  }, [id]);

  async function respond(action: 'accept' | 'decline' | 'block', kind: BlockKind = 'personal') {
    setBlockOpen(false);
    setBusy(action);
    setError('');
    const { error: failed } = await supabase.rpc('respond_request', { p_conversation: id, p_action: action === 'decline' ? 'decline' : action });
    setBusy('');
    if (failed) return setError('Couldn’t do that. Check your internet and try again.');
    if (action === 'block' && kind === 'complete' && request) await supabase.rpc('block_user', { p_user: request.user_id, p_kind: 'complete' });
    if (action === 'accept' && request) router.replace({ pathname: '/chat/[id]', params: { id, name: request.display_name } });
    else goBack('/requests');
  }

  if (request === undefined) {
    return <Page title="" back>{error ? <ErrorText message={error} /> : <ActivityIndicator color={Brand.accent} style={styles.wait} />}</Page>;
  }
  if (request === null) {
    return <Page title="" back><Text style={styles.hint}>This request is no longer available.</Text></Page>;
  }

  const name = request.display_name;
  const handle = request.username ? `@${request.username}` : '';
  const tie = relation?.i_follow && relation.follows_me ? 'You follow each other on Mala.chat'
    : relation?.follows_me ? `${name} follows you on Mala.chat`
    : relation?.i_follow ? `You follow ${name} on Mala.chat`
    : 'You don’t follow each other on Mala.chat';

  return (
    <Page title={name} back leading={<Avatar path={request.avatar_path} name={name} size={36} />}>
      <ScrollView style={pageScroll.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <View style={styles.intro}>
          <Avatar path={request.avatar_path} name={name} size={120} />
          <Text style={styles.big}>{name}</Text>
          {handle ? <Text style={styles.sub}>{handle}</Text> : null}
          <Text style={styles.sub}>{relation ? `${relation.followers} follower${relation.followers === 1 ? '' : 's'} · ` : ''}Speaks {languageName(request.language)}</Text>
          <Text style={styles.sub}>{tie}</Text>
          <View style={styles.view}><PressableLabel label="View profile" onPress={() => router.push({ pathname: '/person/[id]', params: { id: request.user_id } })} /></View>
        </View>
        {lines === undefined ? <ActivityIndicator color={Brand.accent} /> : null}
        {lines && lines.length > 0 ? <Text style={styles.stamp}>{stamp(lines[0].created_at)}</Text> : null}
        {(lines ?? []).map((line) => (
          <View key={line.id} style={styles.message}>
            <Avatar path={request.avatar_path} name={name} size={28} />
            <Text style={styles.bubble}>{describe(line)}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.panel}>
        <Text style={styles.ask}>Accept message request from {name}{handle ? ` (${handle})` : ''}?</Text>
        <Text style={styles.warn}>If you accept, they will also be able to call you, and their messages will be translated for you.</Text>
        <ErrorText message={error} />
        <View style={styles.buttons}>
          <Pressable accessibilityRole="button" style={styles.red} disabled={!!busy} onPress={() => setBlockOpen(true)}>
            <Text style={styles.redText}>Block</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.red} disabled={!!busy} onPress={() => respond('decline')}>
            <Text style={styles.redText}>Delete</Text>
          </Pressable>
          <SmallButton label="Accept" disabled={!!busy} onPress={() => respond('accept')} />
        </View>
      </View>
      <BlockSheet visible={blockOpen} name={name} onClose={() => setBlockOpen(false)} onChoose={(kind) => respond('block', kind)} />
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  wait: { marginTop: 32 },
  hint: { color: Brand.gray, fontSize: 14, marginTop: 24 },
  content: { gap: 12, paddingTop: 16, paddingBottom: 24 },
  intro: { alignItems: 'center', gap: 4, paddingBottom: 12 },
  big: { color: Brand.text, fontSize: 24, fontWeight: '800', marginTop: 8 },
  sub: { color: Brand.silver, fontSize: 14, textAlign: 'center' },
  view: { marginTop: 12, minWidth: 160 },
  stamp: { color: Brand.gray, fontSize: 12, textAlign: 'center', marginTop: 12 },
  message: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  bubble: { maxWidth: '80%', color: Brand.text, fontSize: 16, backgroundColor: Brand.raised, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, overflow: 'hidden' },
  panel: { gap: 8, paddingVertical: 12, borderTopWidth: 1, borderTopColor: Brand.surface },
  ask: { color: Brand.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  warn: { color: Brand.gray, fontSize: 13, textAlign: 'center' },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  red: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
  redText: { color: Brand.danger, fontSize: 16, fontWeight: '700' },
}));
