import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { PostGrid } from '@/components/post-grid';
import { Brand, themed } from '@/constants/brand';
import { SAVED, usePosts } from '@/lib/posts';

/** Posts you saved. Nobody else can see this list, and people aren't told that you saved their post. */
export default function Saved() {
  const { load } = usePosts(SAVED);
  return (
    <Page title="Saved" back>
      <PageScroll onRefresh={() => load(true)} contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <Text style={styles.text}>Only you can see what you saved.</Text>
        <PostGrid
          user={SAVED}
          empty={
            <View style={styles.none}>
              <Ionicons name="bookmark-outline" size={34} color={Brand.accent} />
              <Text style={styles.title}>Nothing saved yet</Text>
              <Text style={[styles.text, styles.middle]}>Tap the bookmark on a post to keep it here.</Text>
            </View>
          }
        />
      </PageScroll>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 14, paddingTop: 12, paddingBottom: 48 },
  none: { alignItems: 'center', gap: 8, paddingVertical: 56 },
  title: { color: Brand.text, fontSize: 17, fontWeight: '700' },
  text: { color: Brand.gray, fontSize: 14 },
  middle: { textAlign: 'center' },
}));
