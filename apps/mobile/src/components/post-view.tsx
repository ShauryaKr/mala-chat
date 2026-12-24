import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { GlassRing } from '@/components/glass-ring';
import { canPlayVideo } from '@/components/media-viewer';
import { PictureCount, PictureDots } from '@/components/post-pictures';
import { ReportSheet } from '@/components/report-sheet';
import { Brand as Theme, Night as Brand, themed } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';
import { goBack } from '@/lib/nav';
import { deletePost, editCaption, knownPost, loadPost, MAX_CAPTION, neighbours, reportPost, type Post, type PostItem } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { shortAgo } from '@/lib/time';

const PostVideo = canPlayVideo || Platform.OS === 'web' ? (require('@/components/post-video') as typeof import('@/components/post-video')).PostVideo : undefined;
/** Sound stays the way you left it from one post to the next. */
let soundOff = false;

function Slide({ item, label, active, held, muted, onSilenced, onTime }: { item: PostItem; label: string; active: boolean; /** Waits while a menu is open or another page is on top. */ held: boolean; muted: boolean; onSilenced: () => void; onTime: (share: number) => void }) {
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const video = item.kind === 'video';
  // Swiped away: next time it starts again from its still.
  useEffect(() => {
    if (active) return () => {
      setReady(false);
      setPaused(false);
    };
  }, [active]);
  const still = <Image source={{ uri: item.thumbUrl, cacheKey: item.thumbKey }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" />;
  if (!video) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.fill}>
        {failed ? still : <Image source={{ uri: item.url, cacheKey: item.key }} placeholder={{ uri: item.thumbUrl, cacheKey: item.thumbKey }} placeholderContentFit="contain" style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="disk" transition={120} onError={() => setFailed(true)} />}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${paused ? 'Play' : 'Pause'}`} onPress={() => setPaused((on) => !on)} style={styles.fill}>
      {ready ? null : still}
      {/* Only the video you are looking at is loaded. */}
      {active && PostVideo && !failed ? (
        <PostVideo uri={item.url} playing={!paused && !held} muted={muted} onTime={onTime} onReady={() => setReady(true)} onFail={() => setFailed(true)} onSilenced={onSilenced} />
      ) : null}
      {active && !ready && !failed && PostVideo ? <View style={styles.centre} pointerEvents="none"><GlassRing size={48} /></View> : null}
      {failed || !PostVideo ? <View style={styles.centre} pointerEvents="none"><Text style={styles.failed}>{PostVideo ? 'This video can’t be played right now.' : 'Update the app to play videos.'}</Text></View> : null}
      {paused && !failed ? <View style={styles.centre} pointerEvents="none"><View style={styles.play}><Ionicons name="play" size={34} color={Brand.text} style={styles.playIcon} /></View></View> : null}
    </Pressable>
  );
}

/** A real post, full screen: swipe sideways through its photos and videos, with the caption and the ⋯ menu on top. */
export function PostView({ id }: { id: string }) {
  const { profile } = useSession();
  const [post, setPost] = useState<Post | null | undefined>(() => knownPost(id));
  const [problem, setProblem] = useState('');
  const load = useCallback(() => {
    setProblem('');
    loadPost(id).then(setPost, (caught: Error) => setProblem(caught.message));
  }, [id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!knownPost(id)) load();
  }, [id, load]);
  if (!post) {
    return (
      <SafeAreaView style={styles.screen}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={[styles.round, styles.alone]} onPress={() => goBack()}>
          <Ionicons name="chevron-back" size={26} color={Brand.text} />
        </Pressable>
        <View style={styles.wait}>
          {problem ? (
            <>
              <Text style={styles.failed}>{problem}</Text>
              <LinkButton label="Try again" onPress={load} />
            </>
          ) : post === null ? <Text style={styles.failed}>This post isn’t available.</Text> : <GlassRing size={64} />}
        </View>
      </SafeAreaView>
    );
  }
  return <Shown key={post.id} post={post} mine={post.author_id === profile?.id} onCaption={(caption) => setPost({ ...post, caption })} />;
}

function Shown({ post, mine, onCaption }: { post: Post; mine: boolean; onCaption: (caption: string | null) => void }) {
  const desktop = useDesktop();
  const screen = useWindowDimensions();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [index, setIndex] = useState(0);
  const [share, setShare] = useState(0);
  const [muted, setMuted] = useState(soundOff);
  const [more, setMore] = useState(false);
  const [sheet, setSheet] = useState<'menu' | 'edit' | 'delete' | 'report' | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const total = post.media.length;
  const now = post.media[index];

  const move = useCallback((to: number, animated = true) => pager.current?.scrollTo({ x: to * size.width, animated }), [size.width]);
  // Stay on the same one when the window changes size.
  const at = useRef(0);
  useEffect(() => {
    if (size.width) move(at.current, false);
  }, [size.width, move]);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!size.width) return;
    const to = Math.min(total - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / size.width)));
    if (to === at.current) return;
    at.current = to;
    setIndex(to);
    setShare(0);
  };
  const { newer, older } = neighbours(post);
  const visit = (to?: string) => to && router.replace({ pathname: '/post/[id]', params: { id: to } });

  // On a computer: Esc closes, left and right move through this post, up and down go to the person's other posts.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || sheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') goBack();
      else if (event.key === 'ArrowRight' && at.current < total - 1) move(at.current + 1);
      else if (event.key === 'ArrowLeft' && at.current > 0) move(at.current - 1);
      else if (event.key === 'ArrowDown') visit(older);
      else if (event.key === 'ArrowUp') visit(newer);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const sound = (off: boolean) => {
    soundOff = off;
    setMuted(off);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (caught) {
      setError((caught as Error).message);
    }
    setBusy(false);
  };
  const saveCaption = () => run(async () => {
    onCaption(await editCaption(post.id, words));
    setSheet(null);
  });
  const remove = () => run(async () => {
    await deletePost(post.id);
    setSheet(null);
    // The pop-up has to be gone before the page under it can go.
    setTimeout(goBack, Platform.OS === 'ios' ? 350 : 0);
  });
  const report = async (reason: string, text?: string) => {
    setSheet(null);
    try {
      await reportPost(post.id, reason, text);
      setNote('Reported. Thanks, we’ll review it.');
    } catch (caught) {
      setNote((caught as Error).message);
    }
  };
  const close = () => {
    if (busy) return;
    setSheet(null);
    setError('');
  };

  const box = desktop
    ? (() => {
        const ratio = post.media[0].width / post.media[0].height;
        const width = Math.min((screen.height - 48) * ratio, screen.width - 240, 900);
        return { width, height: Math.min(width / ratio, screen.height - 48) };
      })()
    : undefined;

  return (
    <View style={styles.screen}>
      <View style={desktop ? styles.deskStage : styles.fill}>
        <View style={desktop ? [styles.deskBox, box] : styles.fill} onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
          <ScrollView ref={pager} horizontal pagingEnabled scrollEnabled={total > 1} showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} style={styles.fill} accessibilityLabel={`${total} by ${post.name}`}>
            {size.width
              ? post.media.map((item, i) => (
                  <View key={item.key} style={size}>
                    {/* The ones further away wait, so a long post opens quickly. */}
                    {Math.abs(i - index) <= 1 ? (
                      <Slide item={item} active={i === index} held={!!sheet || !focused} muted={muted} onTime={setShare} onSilenced={() => setMuted(true)}
                        label={`${item.kind === 'video' ? 'Video' : 'Photo'}${total > 1 ? ` ${i + 1} of ${total}` : ''} by ${post.name}`} />
                    ) : null}
                  </View>
                ))
              : null}
          </ScrollView>
          {desktop && index > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Previous in this post" style={[styles.side, { left: 12 }]} onPress={() => move(index - 1)}><Ionicons name="chevron-back" size={22} color={Brand.text} /></Pressable>
          ) : null}
          {desktop && index < total - 1 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Next in this post" style={[styles.side, { right: 12 }]} onPress={() => move(index + 1)}><Ionicons name="chevron-forward" size={22} color={Brand.text} /></Pressable>
          ) : null}
        </View>
      </View>

      <SafeAreaView style={styles.over} pointerEvents="box-none">
        <View style={styles.top} pointerEvents="box-none">
          <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.round} onPress={() => goBack()}>
            <Ionicons name={desktop ? 'close' : 'chevron-back'} size={26} color={Brand.text} />
          </Pressable>
          {total > 1 ? <PictureCount index={index} total={total} /> : null}
          <View style={styles.right}>
            {now.kind === 'video' ? (
              <Pressable accessibilityRole="button" accessibilityLabel={muted ? 'Turn sound on' : 'Turn sound off'} style={styles.round} onPress={() => sound(!muted)}>
                <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={22} color={Brand.text} />
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel="More" style={styles.round} onPress={() => setSheet('menu')}>
              <Ionicons name="ellipsis-horizontal" size={22} color={Brand.text} />
            </Pressable>
          </View>
        </View>

        <View pointerEvents="box-none">
          {total > 1 ? <View style={styles.dots} pointerEvents="none"><PictureDots index={index} total={total} onPhoto /></View> : null}
          <View style={[styles.bottom, desktop && styles.deskBottom]}>
            {note ? <Text style={styles.note} accessibilityRole="alert">{note}</Text> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={`Open the profile of ${post.name}`} style={styles.who} onPress={() => (mine ? router.dismissTo('/profile') : router.push({ pathname: '/person/[id]', params: { id: post.author_id } }))}>
              <Avatar path={post.avatar_path} name={post.name} size={42} />
              <View style={styles.names}>
                <Text style={styles.name} numberOfLines={1}>{post.name}</Text>
                <Text style={styles.when} numberOfLines={1}>{post.username ? `@${post.username} · ` : ''}{shortAgo(post.created_at)}</Text>
              </View>
            </Pressable>
            {post.caption ? (
              <ScrollView style={[styles.words, more && { maxHeight: screen.height * 0.4 }]} scrollEnabled={more} showsVerticalScrollIndicator={false}>
                <Pressable accessibilityRole="button" accessibilityLabel={more ? 'Show less' : 'Show the whole caption'} onPress={() => setMore((on) => !on)}>
                  <Text style={styles.caption} numberOfLines={more ? undefined : 2}>{post.caption}</Text>
                </Pressable>
              </ScrollView>
            ) : null}
          </View>
          {now.kind === 'video' ? <View style={styles.track} accessibilityLabel="Video progress"><View style={[styles.done, { width: `${Math.round(Math.min(1, share) * 1000) / 10}%` }]} /></View> : null}
        </View>
      </SafeAreaView>

      {desktop && (newer || older) ? (
        <View style={styles.jump}>
          <Pressable accessibilityRole="button" accessibilityLabel="Newer post" disabled={!newer} style={[styles.jumpButton, !newer && styles.off]} onPress={() => visit(newer)}><Ionicons name="chevron-up" size={24} color={Brand.text} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Older post" disabled={!older} style={[styles.jumpButton, !older && styles.off]} onPress={() => visit(older)}><Ionicons name="chevron-down" size={24} color={Brand.text} /></Pressable>
        </View>
      ) : null}

      {/* One pop-up whose content changes: an iPhone can't close one and open another at the same moment. */}
      <GlassModal visible={sheet === 'menu' || sheet === 'edit' || sheet === 'delete'} onClose={close}>
        <GlassPanel style={sheet === 'menu' ? undefined : menu.dialog}>
          {sheet === 'edit' ? (
            <>
              <Text style={menu.title}>Caption</Text>
              <Field accessibilityLabel="Caption" value={words} onChangeText={setWords} placeholder="Write a caption" multiline maxLength={MAX_CAPTION} style={menu.field} autoFocus />
              <ErrorText message={error} />
              <Button label="Save" onPress={saveCaption} busy={busy} disabled={words.trim() === (post.caption ?? '')} />
              <LinkButton label="Cancel" onPress={close} disabled={busy} />
            </>
          ) : sheet === 'delete' ? (
            <>
              <Text style={menu.title}>Delete this post?</Text>
              <Text style={menu.text}>Its photos and videos are deleted for everyone. This can’t be undone.</Text>
              <ErrorText message={error} />
              <Button label="Delete" onPress={remove} busy={busy} />
              <LinkButton label="Cancel" onPress={close} disabled={busy} />
            </>
          ) : mine ? (
            <>
              <GlassItem icon="create-outline" label={post.caption ? 'Edit caption' : 'Add a caption'} onPress={() => { setWords(post.caption ?? ''); setError(''); setSheet('edit'); }} />
              <GlassDivider />
              <GlassItem icon="trash-outline" label="Delete post" danger onPress={() => { setError(''); setSheet('delete'); }} />
            </>
          ) : (
            <GlassItem icon="flag-outline" label="Report post" danger onPress={() => { setSheet(null); setTimeout(() => setSheet('report'), Platform.OS === 'ios' ? 450 : 0); }} />
          )}
        </GlassPanel>
      </GlassModal>
      <ReportSheet visible={sheet === 'report'} title="Report this post" onClose={close} onPick={report} />
    </View>
  );
}

const menu = themed(() => StyleSheet.create({
  dialog: { padding: 20, gap: 12 },
  title: { color: Theme.text, fontSize: 20, fontWeight: '700' },
  text: { color: Theme.silver, fontSize: 15, lineHeight: 21 },
  field: { minHeight: 120, maxHeight: 240, textAlignVertical: 'top' },
}));
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  fill: { flex: 1 },
  centre: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  wait: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  failed: { color: Brand.silver, fontSize: 15, textAlign: 'center', paddingHorizontal: 24 },
  play: { width: 76, height: 76, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 4 },
  over: { ...StyleSheet.absoluteFill, justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 6 },
  right: { flexDirection: 'row', gap: 8 },
  round: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  alone: { marginLeft: 12, marginTop: 6 },
  dots: { paddingBottom: 10 },
  bottom: { gap: 10, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14, backgroundColor: 'rgba(0,0,0,0.45)' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  names: { flex: 1 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '800' },
  when: { color: Brand.silver, fontSize: 13 },
  words: { flexGrow: 0 },
  caption: { color: Brand.text, fontSize: 15, lineHeight: 21 },
  note: { color: Brand.saffronBright, fontSize: 14, fontWeight: '600' },
  track: { height: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  done: { height: 3, backgroundColor: Brand.saffron },
  side: { position: 'absolute', top: '50%', marginTop: -20, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  deskStage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  deskBox: { borderRadius: 16, overflow: 'hidden', backgroundColor: '#0E0E10' },
  deskBottom: { width: '100%', maxWidth: 560, alignSelf: 'center', borderRadius: 18, marginBottom: 14 },
  jump: { position: 'absolute', right: 24, top: 0, bottom: 0, justifyContent: 'center', gap: 12, pointerEvents: 'box-none' },
  jumpButton: { width: 48, height: 48, borderRadius: 16, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.35 },
});
