import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { sizeText } from '@/lib/media';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Row = { id: string; sender_id: string; kind: 'image' | 'video' | 'file'; media_name: string | null; media_size: number | null; created_at: string };

/** Photos, videos and files in this chat, biggest first. You can delete the ones you sent. */
export default function ChatStorage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useSession();
  const me = profile!.id;
  const [rows, setRows] = useState<Row[]>();
  const [picked, setPicked] = useState<string[]>([]);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase
      .from('messages')
      .select('id, sender_id, kind, media_name, media_size, created_at')
      .eq('conversation_id', id)
      .in('kind', ['image', 'video', 'file'])
      .is('deleted_at', null)
      .not('media_size', 'is', null)
      .order('media_size', { ascending: false })
      .limit(300);
    if (failed) setError('Couldn’t load this. Check your internet.');
    setRows((data as Row[] | null) ?? []);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const total = (rows ?? []).reduce((sum, row) => sum + (row.media_size ?? 0), 0);
  const chosen = (rows ?? []).filter((row) => picked.includes(row.id));
  const chosenSize = chosen.reduce((sum, row) => sum + (row.media_size ?? 0), 0);
  const toggle = (row: Row) => {
    setAsk(false);
    setPicked((current) => (current.includes(row.id) ? current.filter((p) => p !== row.id) : [...current, row.id]));
  };

  async function remove() {
    if (!ask) return setAsk(true);
    setAsk(false);
    setBusy(true);
    setError('');
    let failedCount = 0;
    for (const row of chosen) {
      const { data, error: failed } = await supabase.rpc('delete_message', { p_message: row.id, p_everyone: true });
      if (failed) {
        failedCount++;
        continue;
      }
      const paths = (data as string[] | null) ?? [];
      if (paths.length) await supabase.storage.from('chat-media').remove(paths);
    }
    setBusy(false);
    setPicked([]);
    if (failedCount) setError(`Couldn’t delete ${failedCount} of ${chosen.length}.`);
    load();
  }

  return (
    <Page title="Manage storage" back>
      <Text style={styles.total}>{rows ? `${sizeText(total) || '0 KB'} in this chat` : 'Loading…'}</Text>
      <Text style={styles.hint}>Biggest first. You can delete what you sent. It disappears for everyone in the chat.</Text>
      <ErrorText message={error} />
      {rows && rows.length === 0 ? <Text style={styles.hint}>Nothing shared yet.</Text> : null}
      <FlatList
        data={rows ?? []}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const mine = item.sender_id === me;
          const on = picked.includes(item.id);
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: !mine }}
              accessibilityLabel={`${item.media_name ?? (item.kind === 'image' ? 'Photo' : item.kind === 'video' ? 'Video' : 'File')}, ${sizeText(item.media_size)}${mine ? '' : ', sent by them'}`}
              disabled={!mine}
              style={[styles.row, !mine && styles.dim]}
              onPress={() => toggle(item)}>
              <Ionicons name={item.kind === 'image' ? 'image' : item.kind === 'video' ? 'videocam' : 'document-text'} size={30} color={Brand.saffron} />
              <View style={styles.words}>
                <Text style={styles.name} numberOfLines={1}>{item.media_name ?? (item.kind === 'image' ? 'Photo' : item.kind === 'video' ? 'Video' : 'File')}</Text>
                <Text style={styles.sub}>{[sizeText(item.media_size), mine ? 'You' : 'Them', new Date(item.created_at).toLocaleDateString()].join(' · ')}</Text>
              </View>
              {mine ? <View style={[styles.tick, on && styles.tickOn]}>{on ? <Ionicons name="checkmark" size={16} color={Brand.onSaffron} /> : null}</View> : null}
            </Pressable>
          );
        }}
      />
      {chosen.length > 0 ? (
        <View style={styles.bar}>
          <Button
            label={ask ? `Tap again to delete ${chosen.length} (${sizeText(chosenSize)})` : `Delete ${chosen.length} selected (${sizeText(chosenSize)})`}
            onPress={remove}
            busy={busy}
          />
        </View>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  total: { color: Brand.white, fontSize: 22, fontWeight: '700', paddingTop: 8 },
  hint: { color: Brand.gray, fontSize: 14, paddingVertical: 6 },
  list: { paddingBottom: 100 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8 },
  dim: { opacity: 0.6 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 16, fontWeight: '600' },
  sub: { color: Brand.gray, fontSize: 13 },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: Brand.gray, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 16 },
});
