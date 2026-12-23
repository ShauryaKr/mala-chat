import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page, pageScroll } from '@/components/page';
import { Brand, Languages, themed } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { PressableLabel } from '@/components/pressable-label';
import { Stats } from '@/components/stats';
import { supabase } from '@/lib/supabase';

/** Your profile as others see it. Everything about the app itself lives in Settings (gear, top right). */
export default function ProfileScreen() {
  const { profile, settings } = useSession();
  const [counts, setCounts] = useState({ followers: 0, following: 0 });
  useFocusEffect(
    useCallback(() => {
      supabase.rpc('my_counts').then(({ data }) => {
        const row = (data as { followers: number; following: number }[] | null)?.[0];
        if (row) setCounts({ followers: row.followers, following: row.following });
      });
    }, []),
  );
  const name = (code: string) => Languages.find((language) => language.code === code)?.label ?? code;
  const spoken = [profile!.language, ...settings.understood.filter((code) => code !== profile!.language)];
  return (
    <Page title={profile!.username ? `@${profile!.username}` : profile!.display_name} action={{ label: 'Settings', icon: 'settings-outline', onPress: () => router.push('/settings') }}>
      <ScrollView style={pageScroll.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.tabSheet]}>
        <View style={styles.top}>
          <Avatar path={profile!.avatar_path} name={profile!.display_name} size={88} circle />
          <Stats followers={counts.followers} following={counts.following} onFollowers={() => router.push({ pathname: '/follow-list/[id]', params: { id: profile!.id, kind: 'followers' } })} onFollowing={() => router.push({ pathname: '/follow-list/[id]', params: { id: profile!.id, kind: 'following' } })} />
        </View>
        <View style={styles.who}>
          <Text style={styles.name} numberOfLines={2}>{profile!.display_name}</Text>
          <View style={styles.chips}>
            {spoken.map((code) => (
              <View key={code} style={styles.chip}><Text style={styles.chipText}>{name(code)}</Text></View>
            ))}
          </View>
        </View>
        {profile!.bio ? <Text style={styles.bio}>{profile!.bio}</Text> : null}
        <PressableLabel label="Edit profile" onPress={() => router.push('/edit-profile')} />
        <View style={styles.soon}>
          <Text style={styles.soonTitle}>Posts and reels are coming soon</Text>
          <Text style={styles.soonText}>They will appear here, with your highlights.</Text>
        </View>
      </ScrollView>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 16, paddingTop: 16, paddingBottom: TAB_BAR_SPACE },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  who: { gap: 6 },
  name: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: Brand.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { color: Brand.silver, fontSize: 13 },
  bio: { color: Brand.text, fontSize: 16, lineHeight: 22 },
  soon: { backgroundColor: Brand.surface, borderRadius: 16, padding: 24, alignItems: 'center', gap: 4, marginTop: 8 },
  soonTitle: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  soonText: { color: Brand.gray, fontSize: 14 },
}));
