import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/form';
import { GlassModal, GlassPanel } from '@/components/glass';
import { Pressable } from '@/components/pressable';
import { Brand, ink, themed } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export type Person = { id: string; name: string; username: string | null; avatar_path: string | null };
type Row = { id?: string; user_id?: string; display_name: string; username: string | null; avatar_path: string | null };
const person = (row: Row): Person => ({ id: (row.id ?? row.user_id)!, name: row.display_name, username: row.username, avatar_path: row.avatar_path });

/**
 * Finds people by name or username; at first it shows the ones you follow. With `chosen` you can pick several and tap
 * Done; without it, tapping someone picks them at once.
 */
export function PeoplePicker({ visible, title, chosen, most = 20, onPick, onClose }: { visible: boolean; title: string; chosen?: Person[]; most?: number; onPick: (person: Person) => void; onClose: () => void }) {
  const { profile } = useSession();
  const me = profile!.id;
  const [search, setSearch] = useState('');
  const [known, setKnown] = useState<Person[]>();
  const [found, setFound] = useState<{ query: string; people: Person[] }>();
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setSearch('');
    supabase.rpc('follow_list', { p_user: me, p_kind: 'following' }).then(({ data }) => alive && setKnown(((data as Row[] | null) ?? []).map(person)));
    return () => {
      alive = false;
    };
  }, [visible, me]);
  const query = search.trim();
  useEffect(() => {
    if (!query) return;
    let alive = true;
    const timer = setTimeout(() => {
      supabase.rpc('search_people', { p_query: query, p_limit: 20 }).then(({ data }) => alive && setFound({ query, people: ((data as Row[] | null) ?? []).map(person) }));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);
  const list = query ? (found?.query === query ? found.people : undefined) : known;
  const people = list?.filter((one) => one.id !== me);
  const full = !!chosen && chosen.length >= most;
  return (
    <GlassModal visible={visible} onClose={onClose}>
      <GlassPanel>
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {chosen?.length ? <Text style={styles.count}>{chosen.length} of {most}</Text> : null}
        </View>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Brand.gray} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Name or username" placeholderTextColor={Brand.gray} accessibilityLabel="Search people" testID="pill-input" autoCorrect={false} autoCapitalize="none" style={styles.input} />
        </View>
        <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" style={styles.list}>
          {!people ? <Text style={styles.note}>{query ? 'Searching…' : 'Loading…'}</Text> : !people.length ? <Text style={styles.note}>{query ? 'Nobody found.' : 'Search for someone by name or username.'}</Text> : null}
          {people?.map((one) => {
            const on = !!chosen?.some((other) => other.id === one.id);
            return (
              <Pressable key={one.id} accessibilityRole={chosen ? 'checkbox' : 'button'} accessibilityLabel={one.name} accessibilityState={chosen ? { checked: on, disabled: full && !on } : undefined} disabled={full && !on} style={[styles.row, full && !on && styles.off]} onPress={() => onPick(one)}>
                <Avatar path={one.avatar_path} name={one.name} size={40} />
                <View style={styles.words}>
                  <Text style={styles.name} numberOfLines={1}>{one.name}</Text>
                  {one.username ? <Text style={styles.user} numberOfLines={1}>@{one.username}</Text> : null}
                </View>
                {chosen ? <View style={[styles.tick, on && styles.tickOn]}>{on ? <Ionicons name="checkmark" size={16} color={Brand.onSaffron} /> : null}</View> : null}
              </Pressable>
            );
          })}
        </ScrollView>
        {chosen ? <View style={styles.foot}><Button label="Done" onPress={onClose} /></View> : null}
      </GlassPanel>
    </GlassModal>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 6 },
  title: { color: Brand.text, fontSize: 18, fontWeight: '700' },
  count: { color: Brand.silver, fontSize: 14, fontWeight: '600' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginVertical: 6, paddingHorizontal: 14, minHeight: 44, borderRadius: 14, backgroundColor: ink(0.08) },
  input: { flex: 1, color: Brand.text, fontSize: 16, minHeight: 44 },
  list: { height: 300, flexGrow: 0, flexShrink: 1 },
  note: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 20 },
  off: { opacity: 0.4 },
  words: { flex: 1 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  user: { color: Brand.silver, fontSize: 13 },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: ink(0.4), alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  foot: { padding: 16 },
}));
