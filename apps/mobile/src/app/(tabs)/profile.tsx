import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { NoPostsYet, PostGrid } from '@/components/post-grid';
import { Brand, Languages, themed } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { PressableLabel } from '@/components/pressable-label';
import { Stats } from '@/components/stats';
import { StoryFace } from '@/components/story-row';
import { countPosts, usePosts } from '@/lib/posts';
import { useCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';

/** Your profile as others see it. Everything about the app itself lives in Settings (gear, top right). */
export default function ProfileScreen() {
  const { profile, settings, reloadProfile } = useSession();
  const [counts = { posts: 0, followers: 0, following: 0 }, setCounts] = useCopy<{ posts: number; followers: number; following: number }>('my-counts');
  const { load: loadPosts } = usePosts(profile!.id);
  const me = profile!.id;
  const loadCounts = useCallback(async () => {
    const [{ data }, posts] = await Promise.all([supabase.rpc('my_counts'), countPosts(me)]);
    const row = (data as { followers: number; following: number }[] | null)?.[0];
    if (row) setCounts((old) => ({ posts: posts ?? old?.posts ?? 0, followers: row.followers, following: row.following }));
  }, [me, setCounts]);
  useFocusEffect(
    useCallback(() => {
      loadCounts();
      // The grid shows what went wrong, if anything did.
      loadPosts().catch(() => undefined);
    }, [loadCounts, loadPosts]),
  );
  const reload = () => Promise.all([reloadProfile(), loadCounts(), loadPosts(true)]);
  const name = (code: string) => Languages.find((language) => language.code === code)?.label ?? code;
  const spoken = [profile!.language, ...settings.understood.filter((code) => code !== profile!.language)];
  return (
    <Page title={profile!.username ? `@${profile!.username}` : profile!.display_name} action={[{ label: 'Saved posts', icon: 'bookmark-outline', onPress: () => router.push('/saved') }, { label: 'Settings', icon: 'settings-outline', onPress: () => router.push('/settings') }]}>
      <PageScroll onRefresh={reload} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.tabSheet]}>
        <View style={styles.top}>
          <StoryFace user={me} path={profile!.avatar_path} name={profile!.display_name} size={88} />
          <Stats posts={counts.posts} followers={counts.followers} following={counts.following} onFollowers={() => router.push({ pathname: '/follow-list/[id]', params: { id: profile!.id, kind: 'followers' } })} onFollowing={() => router.push({ pathname: '/follow-list/[id]', params: { id: profile!.id, kind: 'following' } })} />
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
        <PostGrid user={profile!.id} empty={<NoPostsYet />} />
      </PageScroll>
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
}));
