import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { goBack } from '@/lib/nav';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Brand } from '@/constants/brand';
import { DEMO_POSTS } from '@/lib/demo-posts';
import { useDesktop } from '@/lib/layout';

function Count({ icon, count, label }: { icon: ReactNode; count: number; label: string }) {
  return (
    <View style={styles.count} accessibilityLabel={`${label}, ${count}`}>
      {icon}
      <Text style={styles.countText}>{count.toLocaleString('en-IN')}</Text>
    </View>
  );
}

/** One photo or video, full screen, in its original shape. Controls sit on top of it. */
export default function PostViewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = DEMO_POSTS.find((candidate) => candidate.id === id);
  const [translated, setTranslated] = useState(false);
  const [muted, setMuted] = useState(true);
  const [more, setMore] = useState(false);
  const desktop = useDesktop();
  const window = useWindowDimensions();
  const index = DEMO_POSTS.findIndex((candidate) => candidate.id === id);

  function go(step: number) {
    const next = DEMO_POSTS[(index + step + DEMO_POSTS.length) % DEMO_POSTS.length];
    if (next) router.replace({ pathname: '/post/[id]', params: { id: next.id } });
  }

  // On a computer: Esc closes, the up and down arrow keys move between posts.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') goBack();
      else if (event.key === 'ArrowDown') go(1);
      else if (event.key === 'ArrowUp') go(-1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  if (!post) {
    return (
      <SafeAreaView style={styles.screen}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.back} onPress={() => goBack()}>
          <Ionicons name="chevron-back" size={26} color={Brand.white} />
        </Pressable>
        <Text style={styles.missing}>This post isn’t available.</Text>
      </SafeAreaView>
    );
  }

  const canTranslate = post.translation !== '';
  const caption = translated ? post.translation : post.caption;

  const info = (
    <View style={styles.info} pointerEvents="box-none">
      <View style={styles.who}>
        <Avatar name={post.name} size={44} />
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>{post.name}</Text>
          <View style={styles.chips}>
            <View style={styles.chip}><Text style={styles.chipText}>{post.lang}</Text></View>
            <View style={styles.chip}><Ionicons name="location-outline" size={11} color={Brand.silver} /><Text style={styles.chipText}>{post.place}</Text></View>
          </View>
        </View>
        <View style={styles.follow}><Text style={styles.followText}>Follow</Text></View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={more ? 'Show less' : 'Show more'} onPress={() => setMore((on) => !on)}>
        <Text style={styles.caption} numberOfLines={more ? undefined : 2}>{caption}</Text>
      </Pressable>
      {canTranslate ? (
        <Pressable accessibilityRole="button" accessibilityLabel={translated ? 'See original' : 'Translate'} style={styles.translate} onPress={() => setTranslated((on) => !on)}>
          <MaterialCommunityIcons name="translate" size={17} color={Brand.onSaffron} />
          <Text style={styles.translateText}>{translated ? 'See original' : 'Translate'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
  const rail = (
    <View style={styles.rail}>
      <Count label="Likes" count={post.likes} icon={<Ionicons name="heart-outline" size={30} color={Brand.white} />} />
      <Count label="Comments" count={post.comments} icon={<MaterialCommunityIcons name="message-text-outline" size={27} color={Brand.white} />} />
      <Count label="Reposts" count={post.reposts} icon={<MaterialCommunityIcons name="repeat-variant" size={28} color={Brand.white} />} />
      <Count label="Shares" count={post.shares} icon={<MaterialCommunityIcons name="share-outline" size={28} color={Brand.white} />} />
      <View accessibilityLabel="Save"><MaterialCommunityIcons name="bookmark-outline" size={28} color={Brand.white} /></View>
    </View>
  );

  if (desktop) {
    // Own shape, as tall as the window allows; controls sit beside it.
    const ratio = post.width / post.height;
    const maxHeight = window.height - 48;
    const maxWidth = Math.min(window.width - 2 * 120, 900);
    const mediaWidth = Math.min(maxHeight * ratio, maxWidth);
    const mediaHeight = mediaWidth / ratio;
    return (
      <View style={styles.screen}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={[styles.back, styles.backDesktop]} onPress={() => goBack()}>
          <Ionicons name="close" size={26} color={Brand.white} />
        </Pressable>
        <View style={styles.deskStage}>
          <View style={[styles.deskMedia, { width: mediaWidth, height: mediaHeight, backgroundColor: post.tint }]} accessibilityLabel={`${post.kind} by ${post.name}, full screen`}>
            <Text style={styles.mediaLabel}>{post.label.replace(/ \(.*\)$/, '')}</Text>
            {post.kind === 'video' ? (
              <Pressable accessibilityRole="button" accessibilityLabel={muted ? 'Unmute' : 'Mute'} style={[styles.back, styles.muteDesktop]} onPress={() => setMuted((on) => !on)}>
                <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={22} color={Brand.white} />
              </Pressable>
            ) : null}
            <View style={styles.deskInfo} pointerEvents="box-none">{info}</View>
            {post.kind === 'video' ? <View style={[styles.progress, styles.progressDesktop]} accessibilityLabel="Video progress"><View style={styles.progressDone} /></View> : null}
          </View>
          <View style={styles.deskRail}>{rail}</View>
        </View>
        <View style={styles.arrows}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous post" style={styles.arrow} onPress={() => go(-1)}>
            <Ionicons name="chevron-up" size={24} color={Brand.white} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next post" style={styles.arrow} onPress={() => go(1)}>
            <Ionicons name="chevron-down" size={24} color={Brand.white} />
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {/* The whole photo or video, never cropped: its own shape, as large as fits. */}
      <View style={styles.stage}>
        <View style={[styles.media, { aspectRatio: post.width / post.height, backgroundColor: post.tint }]} accessibilityLabel={`${post.kind} by ${post.name}, full screen`}>
          <Text style={styles.mediaLabel}>{post.label.replace(/ \(.*\)$/, '')}</Text>
        </View>
      </View>

      <SafeAreaView style={styles.overlay} pointerEvents="box-none">
        <View style={styles.top} pointerEvents="box-none">
          <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.back} onPress={() => goBack()}>
            <Ionicons name="chevron-back" size={26} color={Brand.white} />
          </Pressable>
          {post.kind === 'video' ? (
            <Pressable accessibilityRole="button" accessibilityLabel={muted ? 'Unmute' : 'Mute'} style={styles.back} onPress={() => setMuted((on) => !on)}>
              <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={22} color={Brand.white} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.bottom} pointerEvents="box-none">
          <View style={styles.info} pointerEvents="box-none">
            <View style={styles.who}>
              <Avatar name={post.name} size={44} />
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>{post.name}</Text>
                <View style={styles.chips}>
                  <View style={styles.chip}><Text style={styles.chipText}>{post.lang}</Text></View>
                  <View style={styles.chip}><Ionicons name="location-outline" size={11} color={Brand.silver} /><Text style={styles.chipText}>{post.place}</Text></View>
                </View>
              </View>
              <View style={styles.follow}><Text style={styles.followText}>Follow</Text></View>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={more ? 'Show less' : 'Show more'} onPress={() => setMore((on) => !on)}>
              <Text style={styles.caption} numberOfLines={more ? undefined : 2}>{caption}</Text>
            </Pressable>
            {canTranslate ? (
              <Pressable accessibilityRole="button" accessibilityLabel={translated ? 'See original' : 'Translate'} style={styles.translate} onPress={() => setTranslated((on) => !on)}>
                <MaterialCommunityIcons name="translate" size={17} color={Brand.onSaffron} />
                <Text style={styles.translateText}>{translated ? 'See original' : 'Translate'}</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.rail}>
            <Count label="Likes" count={post.likes} icon={<Ionicons name="heart-outline" size={30} color={Brand.white} />} />
            <Count label="Comments" count={post.comments} icon={<MaterialCommunityIcons name="message-text-outline" size={27} color={Brand.white} />} />
            <Count label="Reposts" count={post.reposts} icon={<MaterialCommunityIcons name="repeat-variant" size={28} color={Brand.white} />} />
            <Count label="Shares" count={post.shares} icon={<MaterialCommunityIcons name="share-outline" size={28} color={Brand.white} />} />
            <View accessibilityLabel="Save"><MaterialCommunityIcons name="bookmark-outline" size={28} color={Brand.white} /></View>
          </View>
        </View>

        {post.kind === 'video' ? (
          <View style={styles.progress} accessibilityLabel="Video progress"><View style={styles.progressDone} /></View>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: '#000' },
  stage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  media: { width: '100%', maxHeight: '100%', alignItems: 'center', justifyContent: 'center' },
  mediaLabel: { color: Brand.silver, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingHorizontal: 20 },
  overlay: { flex: 1, justifyContent: 'space-between' },
  top: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 4 },
  back: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  missing: { color: Brand.silver, textAlign: 'center', marginTop: 40 },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 14, paddingBottom: 18, backgroundColor: 'rgba(0,0,0,0.35)', paddingTop: 12 },
  info: { flex: 1, gap: 10 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: Brand.white, fontSize: 16, fontWeight: '800' },
  chips: { flexDirection: 'row', gap: 6, marginTop: 3 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  chipText: { color: Brand.silver, fontSize: 11, fontWeight: '600' },
  follow: { borderWidth: 1.5, borderColor: Brand.white, borderRadius: 12, paddingHorizontal: 12, height: 34, alignItems: 'center', justifyContent: 'center' },
  followText: { color: Brand.white, fontSize: 13, fontWeight: '800' },
  caption: { color: Brand.white, fontSize: 15, lineHeight: 21 },
  translate: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: Brand.saffron, borderRadius: 12, paddingHorizontal: 12, height: 34 },
  translateText: { color: Brand.onSaffron, fontSize: 13, fontWeight: '800' },
  rail: { alignItems: 'center', gap: 18, paddingBottom: 4 },
  count: { alignItems: 'center', gap: 3 },
  countText: { color: Brand.white, fontSize: 13, fontWeight: '700' },
  backDesktop: { position: 'absolute', top: 16, left: 16, zIndex: 2 },
  muteDesktop: { position: 'absolute', top: 12, right: 12 },
  deskStage: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  deskMedia: { borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  deskInfo: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingTop: 40, backgroundColor: 'rgba(0,0,0,0.4)' },
  deskRail: { width: 96, alignSelf: 'flex-end', paddingBottom: 24, alignItems: 'center' },
  progressDesktop: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  arrows: { position: 'absolute', right: 24, top: 0, bottom: 0, justifyContent: 'center', gap: 12 },
  arrow: { width: 48, height: 48, borderRadius: 16, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  progress: { height: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  progressDone: { width: '35%', height: 3, backgroundColor: Brand.saffron },
});
