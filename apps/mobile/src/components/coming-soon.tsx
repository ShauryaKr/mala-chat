import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Brand, themed } from '@/constants/brand';

/** A page that is only a placeholder for now. */
export function ComingSoon({ title, icon, text }: { title: string; icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <Page title={title}>
      <PageScroll onRefresh={() => undefined} contentContainerStyle={[{ paddingBottom: TAB_BAR_SPACE }, pageScroll.tabSheet]}>
        <View style={styles.box}>
          <View style={styles.icon}><Ionicons name={icon} size={40} color={Brand.accent} /></View>
          <Text style={styles.title}>{title} is coming soon</Text>
          <Text style={styles.text}>{text}</Text>
        </View>
      </PageScroll>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  box: { alignItems: 'center', gap: 10, paddingVertical: 72, paddingHorizontal: 12 },
  icon: { width: 84, height: 84, borderRadius: 26, backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  title: { color: Brand.text, fontSize: 19, fontWeight: '700', textAlign: 'center' },
  text: { color: Brand.gray, fontSize: 15, textAlign: 'center', maxWidth: 320 },
}));
