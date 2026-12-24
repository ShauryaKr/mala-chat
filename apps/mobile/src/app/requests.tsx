import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { SmallButton } from '@/components/small-button';
import { Brand, themed } from '@/constants/brand';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';
import { shortAgo } from '@/lib/time';

export type Request = {
  conversation_id: string;
  user_id: string;
  display_name: string;
  username: string | null;
  language: string;
  avatar_path: string | null;
  preview: string | null;
  last_at: string;
  known: boolean;
};

/**
 * Message requests: a plain list. Tap one to read it and Accept, Delete or Block. The pencil selects several
 * to accept or delete together. "You may know" = they follow me or we share a community; the rest is "Spam".
 */
export default function Requests() {
  const [requests, setRequests] = useState<Request[]>();
  const [tab, setTab] = useState<'known' | 'spam'>('known');
  const [error, setError] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [deleteAllAsk, setDeleteAllAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('message_requests');
    if (failed) return setError('Couldn’t load your message requests. Check your internet.');
    setError('');
    setRequests(data as Request[]);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useLiveReload(load);

  const list = (requests ?? []).filter((request) => request.known === (tab === 'known'));

  async function respond(ids: string[], action: 'accept' | 'decline') {
    setBusy(true);
    setError('');
    const { error: failed } = await supabase.rpc('respond_requests', { p_conversations: ids, p_action: action });
    setBusy(false);
    setDeleteAllAsk(false);
    if (failed) return setError('Couldn’t do that. Check your internet and try again.');
    setPicked([]);
    setSelecting(false);
    setRequests((current) => current?.filter((request) => !ids.includes(request.conversation_id)));
  }

  const toggle = (id: string) => setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  const pickTab = (next: 'known' | 'spam') => {
    setTab(next);
    setPicked([]);
    setDeleteAllAsk(false);
  };

  return (
    <Page
      title="Message requests"
      back
      action={selecting ? { label: 'Cancel', onPress: () => { setSelecting(false); setPicked([]); } } : { label: 'Select requests', icon: 'create-outline', onPress: () => setSelecting(true) }}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {([['known', 'You may know'], ['spam', 'Spam']] as const).map(([value, label]) => (
          <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} style={[styles.tab, tab === value && styles.tabOn]} onPress={() => pickTab(value)}>
            <Text style={[styles.tabText, tab === value && styles.tabTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <Text style={styles.note}>Open a chat to get more info about who’s messaging you. They won’t know that you’ve seen it until you accept.</Text>
        <Pressable accessibilityRole="link" style={styles.linkTap} onPress={() => router.push('/settings')}>
          <Text style={styles.link}>Decide who can message you</Text>
        </Pressable>
        <ErrorText message={error} />
        {requests === undefined ? (
          error ? null : <ActivityIndicator color={Brand.accent} style={styles.wait} />
        ) : list.length === 0 ? (
          <Text style={styles.empty}>{tab === 'known' ? 'No message requests.' : 'Nothing here.'}</Text>
        ) : (
          list.map((request) => {
            const on = picked.includes(request.conversation_id);
            return (
              <Pressable
                key={request.conversation_id}
                accessibilityRole="button"
                accessibilityLabel={selecting ? `${on ? 'Unselect' : 'Select'} ${request.display_name}` : `Open request from ${request.display_name}`}
                style={styles.row}
                onPress={() => (selecting ? toggle(request.conversation_id) : router.push({ pathname: '/request/[id]', params: { id: request.conversation_id } }))}>
                <Avatar path={request.avatar_path} name={request.display_name} size={56} />
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={1}>{request.display_name}</Text>
                  <Text style={styles.preview} numberOfLines={1}>{request.preview ?? ''} · {shortAgo(request.last_at)}</Text>
                </View>
                {selecting ? <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={on ? Brand.accent : Brand.silver} /> : null}
              </Pressable>
            );
          })
        )}
      </PageScroll>
      {selecting ? (
        <View style={styles.bar}>
          <View style={styles.flex}><SmallButton quiet label={`Delete (${picked.length})`} accessibilityLabel={`Delete ${picked.length} selected`} disabled={busy || picked.length === 0} onPress={() => respond(picked, 'decline')} /></View>
          <View style={styles.flex}><SmallButton label={`Accept (${picked.length})`} accessibilityLabel={`Accept ${picked.length} selected`} disabled={busy || picked.length === 0} onPress={() => respond(picked, 'accept')} /></View>
        </View>
      ) : list.length > 0 ? (
        <View style={styles.bar}>
          <Pressable
            accessibilityRole="button"
            style={styles.deleteAll}
            disabled={busy}
            onPress={() => (deleteAllAsk ? respond(list.map((r) => r.conversation_id), 'decline') : setDeleteAllAsk(true))}>
            <Text style={styles.deleteAllText}>{deleteAllAsk ? 'Tap again to delete all' : 'Delete all'}</Text>
          </Pressable>
        </View>
      ) : null}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  tabs: { flexDirection: 'row', gap: 10, marginTop: 4 },
  tab: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: Brand.saffron },
  tabText: { color: Brand.silver, fontSize: 15, fontWeight: '700' },
  tabTextOn: { color: Brand.onSaffron },
  content: { gap: 4, paddingTop: 16, paddingBottom: 24 },
  note: { color: Brand.gray, fontSize: 14, textAlign: 'center' },
  linkTap: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  link: { color: Brand.accent, fontSize: 15, fontWeight: '700' },
  wait: { marginTop: 32 },
  empty: { color: Brand.gray, fontSize: 14, textAlign: 'center', marginTop: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72 },
  name: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  preview: { color: Brand.gray, fontSize: 14 },
  bar: { flexDirection: 'row', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: Brand.surface },
  deleteAll: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  deleteAllText: { color: Brand.danger, fontSize: 17, fontWeight: '700' },
}));
