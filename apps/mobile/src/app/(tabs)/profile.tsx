import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page } from '@/components/page';
import { Brand, Languages } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { PressableLabel } from '@/components/pressable-label';
import { Stats } from '@/components/stats';

/** Your profile as others see it. Everything about the app itself lives in Settings (gear, top right). */
export default function ProfileScreen() {
  const { profile, settings } = useSession();
  const name = (code: string) => Languages.find((language) => language.code === code)?.label ?? code;
  const spoken = [profile!.language, ...settings.understood.filter((code) => code !== profile!.language)];
  return (
    <Page title="Profile" action={{ label: 'Settings', icon: 'settings-outline', onPress: () => router.push('/settings') }}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.top}>
          <Avatar path={profile!.avatar_path} name={profile!.display_name} size={88} />
          <Stats />
        </View>
        <View style={styles.who}>
          <Text style={styles.name} numberOfLines={2}>{profile!.display_name}</Text>
          {profile!.username ? <Text style={styles.username}>@{profile!.username}</Text> : null}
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

const styles = StyleSheet.create({
  content: { gap: 16, paddingTop: 16, paddingBottom: TAB_BAR_SPACE },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  who: { gap: 6 },
  name: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  username: { color: Brand.silver, fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: Brand.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { color: Brand.silver, fontSize: 13 },
  bio: { color: Brand.white, fontSize: 16, lineHeight: 22 },
  soon: { backgroundColor: Brand.surface, borderRadius: 16, padding: 24, alignItems: 'center', gap: 4, marginTop: 8 },
  soonTitle: { color: Brand.white, fontSize: 16, fontWeight: '600' },
  soonText: { color: Brand.gray, fontSize: 14 },
});
