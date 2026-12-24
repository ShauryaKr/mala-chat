import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, LinkButton } from '@/components/form';
import { GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { GlassRing } from '@/components/glass-ring';
import { canPlayVideo } from '@/components/media-viewer';
import { Pressable } from '@/components/pressable';
import { ReportSheet } from '@/components/report-sheet';
import { PillButton, RoundTool, Stage, useStage } from '@/components/stage';
import { StoryAnswer } from '@/components/story-answer';
import { PAPERS, Shade, StoryBack, StoryWord } from '@/components/story-words';
import { Brand, Night, themed } from '@/constants/brand';
import { useKeyboardHeight } from '@/lib/keyboard';
import { goBack } from '@/lib/nav';
import { translateStory } from '@/lib/post-ai';
import { useSession } from '@/lib/session';
import { deleteStory, loadStories, loadStory, noteStorySeen, railNow, reportStory, storyViewers, type Story, type Viewer } from '@/lib/stories';
import { shortAgo } from '@/lib/time';

const PostVideo = canPlayVideo || Platform.OS === 'web' ? (require('@/components/post-video') as typeof import('@/components/post-video')).PostVideo : undefined;
/** How long a photo stays. Words get longer, the more there are. */
const PHOTO_MS = 5000;
const STEP_MS = 50;
const HAS_WORDS = /\p{L}/u;
/** Sound stays the way you left it. */
let soundOff = false;

const wordsOf = (story: Story) => [story.caption ?? '', ...story.texts.map((item) => item.text)];
const timeFor = (story: Story) => PHOTO_MS + Math.min(7000, Math.max(0, wordsOf(story).join(' ').length - 60) * 55);

/**
 * Stories over the whole screen. With `user`: all of theirs, then the next person in the row on Home. With `one`: a
 * single story, for one that was sent to a chat or that mentioned me.
 */
export function StoryViewer({ user, one }: { user?: string; one?: string }) {
  const { profile } = useSession();
  const box = useStage();
  // The order of the row as it was when this opened, so it doesn't change while you watch.
  const [people] = useState(() => {
    const row = railNow();
    const start = row.find((person) => person.user_id === user);
    // From someone with something new, only the ones with something new come next.
    return start ? row.filter((person) => person.user_id === user || (!person.mine && !start.mine && person.fresh === start.fresh)).map((person) => person.user_id) : user ? [user] : [];
  });
  const [who, setWho] = useState(user);
  const [stories, setStories] = useState<Story[]>();
  const [index, setIndex] = useState(0);
  const [problem, setProblem] = useState('');
  const [turn, setTurn] = useState(0);
  /** Going backwards to someone starts at their last one. */
  const fromEnd = useRef(false);

  useEffect(() => {
    let alive = true;
    setStories(undefined);
    setProblem('');
    (one ? loadStory(one).then((story) => (story ? [story] : [])) : loadStories(who!)).then(
      (got) => {
        if (!alive) return;
        const unseen = got.findIndex((story) => !story.seen);
        setIndex(fromEnd.current ? Math.max(0, got.length - 1) : Math.max(0, unseen));
        fromEnd.current = false;
        setStories(got);
      },
      (caught: Error) => alive && setProblem(caught.message),
    );
    return () => {
      alive = false;
    };
  }, [who, one, turn]);

  const close = useCallback(() => goBack('/'), []);
  const person = (by: 1 | -1) => {
    const next = who ? people[people.indexOf(who) + by] : undefined;
    if (next) {
      fromEnd.current = by < 0;
      setWho(next);
    } else if (by > 0) close();
    else setIndex(0);
  };
  const go = (by: 1 | -1) => {
    const to = index + by;
    if (stories?.[to]) setIndex(to);
    else person(by);
  };
  const story = stories?.[index];
  const waiting = !story;
  useEffect(() => {
    if (Platform.OS !== 'web' || !waiting) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [waiting, close]);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      {story ? (
        <Shown key={story.id} story={story} mine={story.author_id === profile?.id} index={index} total={stories.length}
          last={!stories.some((other) => other.id !== story.id && !other.seen)}
          onGo={go} onPerson={person} onClose={close}
          onGone={() => {
            const left = stories.filter((other) => other.id !== story.id);
            if (!left.length) return close();
            setIndex(Math.min(index, left.length - 1));
            setStories(left);
          }} />
      ) : (
        <Stage box={box} color="#101012">
          <View style={styles.middle}>
            {problem ? <><Text style={styles.gone}>{problem}</Text><LinkButton label="Try again" onPress={() => setTurn(turn + 1)} /></> : stories ? <Text style={styles.gone}>This story isn’t available. Stories last 24 hours.</Text> : <GlassRing size={56} />}
          </View>
          <View style={[styles.head, { top: box.head }]}><View style={styles.flex} /><RoundTool icon="close" label="Close" onPress={close} /></View>
        </Stage>
      )}
    </View>
  );
}

type Open = 'menu' | 'viewers' | 'report' | 'delete';

function Shown({ story, mine, index, total, last, onGo, onPerson, onClose, onGone }: {
  story: Story;
  mine: boolean;
  index: number;
  total: number;
  /** Everything else from this person has been seen. */
  last: boolean;
  onGo: (by: 1 | -1) => void;
  onPerson: (by: 1 | -1) => void;
  onClose: () => void;
  onGone: () => void;
}) {
  const box = useStage();
  const [ready, setReady] = useState(story.kind === 'text');
  const [failed, setFailed] = useState(false);
  const [held, setHeld] = useState(false);
  const [focused, setFocused] = useState(true);
  const [share, setShare] = useState(0);
  const [muted, setMuted] = useState(soundOff);
  const [open, setOpen] = useState<Open | null>(null);
  const [note, setNote] = useState('');
  /** The reply box and the emoji are up. */
  const [answering, setAnswering] = useState(false);
  const keyboard = useKeyboardHeight();
  const [translation, setTranslation] = useState(story.translation);
  const [original, setOriginal] = useState(!story.foreign_words);
  const [translating, setTranslating] = useState(false);
  const pressedAt = useRef(0);
  const video = story.kind === 'video';
  const still = !focused || held || !!open || answering;
  /** Dragging up: the emoji on someone else's story, who saw it on mine. */
  const onUp = () => (mine ? setOpen('viewers') : setAnswering(true));
  const live = useRef({ onGo, onPerson, onClose, onUp });
  useEffect(() => {
    live.current = { onGo, onPerson, onClose, onUp };
  });
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  // Seen once its picture is really there.
  useEffect(() => {
    if (ready && !mine) noteStorySeen(story, last);
  }, [ready, mine, story, last]);

  // Photos and words move on by themselves. A video tells how far it is.
  const timed = !video || failed;
  const moving = timed && (ready || failed) && !still;
  useEffect(() => {
    if (!moving) return;
    const length = timeFor(story);
    const timer = setInterval(() => setShare((now) => now + STEP_MS / length), STEP_MS);
    return () => clearInterval(timer);
  }, [moving, story]);
  const over = timed && share >= 1;
  useEffect(() => {
    if (over) live.current.onGo(1);
  }, [over]);

  const own = wordsOf(story);
  const readable = story.texts.some((item) => !item.user && HAS_WORDS.test(item.text)) || HAS_WORDS.test(story.caption ?? '');
  const translate = useCallback(async () => {
    setTranslating(true);
    const got = await translateStory(story.id);
    setTranslating(false);
    if (got) setTranslation(got);
    return !!got;
  }, [story.id]);
  // By itself only when its writer and I share no language.
  useEffect(() => {
    if (!mine && story.foreign_words && readable && !story.translation) void translate();
  }, [mine, story, readable, translate]);
  const words = !original && translation?.length === own.length ? translation : own;
  const changed = words !== own && words.some((one, i) => one !== own[i]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(''), 3000);
    return () => clearTimeout(timer);
  }, [note]);

  useEffect(() => {
    if (Platform.OS !== 'web' || open) return;
    const onKey = (event: KeyboardEvent) => {
      if (answering) return event.key === 'Escape' ? setAnswering(false) : undefined;
      if (event.key === 'Escape') live.current.onClose();
      else if (event.key === 'ArrowUp') live.current.onUp();
      else if (event.key === 'ArrowRight') live.current.onGo(1);
      else if (event.key === 'ArrowLeft') live.current.onGo(-1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, answering]);

  // Down closes, up answers; sideways goes to the next or previous person.
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 14 || Math.abs(dy) > 14,
      onPanResponderRelease: (_, { dx, dy, vx, vy }) => {
        setHeld(false);
        if (dy > Math.abs(dx) && (dy > 90 || vy > 0.8)) live.current.onClose();
        else if (-dy > Math.abs(dx) && (dy < -50 || vy < -0.5)) live.current.onUp();
        else if (Math.abs(dx) > Math.abs(dy) && (Math.abs(dx) > 60 || Math.abs(vx) > 0.5)) live.current.onPerson(dx < 0 ? 1 : -1);
      },
      onPanResponderTerminate: () => setHeld(false),
    }),
  );
  const side = (by: 1 | -1) => ({
    accessibilityRole: 'button' as const,
    accessibilityLabel: by > 0 ? 'Next story' : 'Previous story',
    onPressIn: () => {
      pressedAt.current = Date.now();
      setHeld(true);
    },
    onPressOut: () => setHeld(false),
    // Holding only makes it wait.
    onPress: () => {
      if (Date.now() - pressedAt.current < 300) onGo(by);
    },
  });
  const person = (id: string) => router.push({ pathname: '/person/[id]', params: { id } });
  const sound = () => {
    soundOff = !muted;
    setMuted(soundOff);
  };
  const hidden = held ? styles.away : undefined;
  // On a long phone the box is under the picture, otherwise on it.
  const answer = mine || held ? null : <StoryAnswer story={story} open={answering} onOpen={setAnswering} keyboard={keyboard} bottom={box.roomy ? box.row + 4 : box.desktop ? 16 : box.row} width={box.width} say={setNote} />;
  return (
    <>
      <Stage box={box} color={story.kind === 'text' ? (PAPERS[story.background] ?? PAPERS[0]) : '#000'}>
        <View {...pan.panHandlers} style={StyleSheet.absoluteFill}>
          {story.kind !== 'text' && story.fit === 'contain' ? <StoryBack picture={story.thumbUrl} cacheKey={story.thumbKey ?? undefined} /> : null}
          {story.kind === 'image' ? (
            <Image source={failed ? { uri: story.thumbUrl!, cacheKey: story.thumbKey! } : { uri: story.url!, cacheKey: story.key! }} placeholder={{ uri: story.thumbUrl!, cacheKey: story.thumbKey! }} placeholderContentFit={story.fit} style={StyleSheet.absoluteFill} contentFit={story.fit} cachePolicy="disk" accessibilityLabel={`Photo by ${story.name}`} onLoad={() => setReady(true)} onError={() => { setFailed(true); setReady(true); }} />
          ) : null}
          {video ? (
            <>
              {ready ? null : <Image source={{ uri: story.thumbUrl!, cacheKey: story.thumbKey! }} style={StyleSheet.absoluteFill} contentFit={story.fit} cachePolicy="memory-disk" />}
              {PostVideo && !failed ? (
                <PostVideo cover={story.fit === 'cover'} uri={story.url!} playing={!still} muted={muted} onReady={() => setReady(true)} onFail={() => setFailed(true)} onSilenced={() => setMuted(true)}
                  onTime={setShare} onEnd={() => live.current.onGo(1)} />
              ) : null}
              {!ready && !failed && PostVideo ? <View style={styles.middle} pointerEvents="none"><GlassRing size={48} /></View> : null}
              {failed || !PostVideo ? <View style={styles.middle} pointerEvents="none"><Text style={styles.gone}>{PostVideo ? 'This video can’t be played right now.' : 'Update the app to play videos.'}</Text></View> : null}
            </>
          ) : null}
          <Pressable {...side(-1)} style={[styles.side, styles.before]} />
          <Pressable {...side(1)} style={[styles.side, styles.after]} />
          {story.texts.map((item, i) => (
            <StoryWord key={i} item={item} words={item.user ? undefined : words[i + 1]} width={box.width} height={box.height}>
              {(look) => (item.user ? <Pressable accessibilityRole="button" accessibilityLabel={`Open the profile of ${item.text}`} onPress={() => person(item.user!)}>{look}</Pressable> : <View pointerEvents="none">{look}</View>)}
            </StoryWord>
          ))}
        </View>
        <View style={[StyleSheet.absoluteFill, hidden]} pointerEvents="box-none">
          <Shade at="top" height={150} />
          <Shade at="bottom" height={170} />
          <View style={[styles.bars, { top: box.head - 4 }]} accessibilityLabel={`Story ${index + 1} of ${total}`}>
            {Array.from({ length: total }, (_, i) => (
              <View key={i} style={styles.bar}><View style={[styles.barDone, { width: `${i < index ? 100 : i > index ? 0 : Math.min(100, share * 100)}%` }]} /></View>
            ))}
          </View>
          <View style={[styles.head, { top: box.head + 8 }]} pointerEvents="box-none">
            <Pressable accessibilityRole="button" accessibilityLabel={`Open the profile of ${story.name}`} style={styles.who} onPress={() => (mine ? router.dismissTo('/profile') : person(story.author_id))}>
              <Avatar path={story.avatar_path} name={story.name} size={38} circle />
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>{mine ? 'Your story' : story.name}</Text>
                <Text style={styles.when}>{shortAgo(story.created_at)}</Text>
              </View>
            </Pressable>
            {story.audience === 'close' ? <View style={styles.close} accessibilityLabel="Close Friends"><Ionicons name="star" size={12} color="#FFFFFF" /></View> : null}
            {video ? <RoundTool icon={muted ? 'volume-mute' : 'volume-high'} label={muted ? 'Turn sound on' : 'Turn sound off'} onPress={sound} /> : null}
            <RoundTool icon="ellipsis-horizontal" label="More" onPress={() => setOpen('menu')} />
            <RoundTool icon="close" label="Close" onPress={onClose} />
          </View>
          <View style={[styles.foot, { bottom: (box.roomy ? 14 : box.desktop ? 18 : box.row) + (!mine && !box.roomy ? 60 : 0) }, answering && styles.away]} pointerEvents={answering ? 'none' : 'box-none'}>
            {note ? <Text style={styles.note} accessibilityRole="alert">{note}</Text> : null}
            {words[0] ? <Text style={styles.caption}>{words[0]}</Text> : null}
            {!mine && readable && (changed || translation || !story.foreign_words || !translating) ? (
              <PillButton
                label={translating ? 'Translating…' : changed ? 'Translated by AI · See original' : 'Translate'}
                icon={changed || translating ? undefined : 'language'}
                disabled={translating}
                style={styles.translate}
                onPress={() => {
                  if (changed) return setOriginal(true);
                  setOriginal(false);
                  if (translation) return translation.every((one, i) => one === own[i]) ? setNote('It is already in your language.') : undefined;
                  void translate().then((ok) => !ok && setNote('Couldn’t translate just now.'));
                }} />
            ) : null}
            {mine ? <PillButton label={`${story.views === 1 ? '1 view' : `${story.views ?? 0} views`}${story.likes ? ` · ${story.likes} ${story.likes === 1 ? 'like' : 'likes'}` : ''}`} icon="eye-outline" onPress={() => setOpen('viewers')} style={styles.translate} /> : null}
          </View>
        </View>
        {box.roomy ? null : answer}
      </Stage>
      {box.roomy ? answer : null}
      {box.desktop ? (
        <>
          <RoundTool icon="chevron-back" label="Previous" onPress={() => onGo(-1)} style={{ position: 'absolute', top: '50%', left: box.left - 66 }} />
          <RoundTool icon="chevron-forward" label="Next" onPress={() => onGo(1)} style={{ position: 'absolute', top: '50%', left: box.left + box.width + 20 }} />
        </>
      ) : null}
      <StoryMenus story={story} mine={mine} open={open} onOpen={setOpen} say={setNote} onGone={onGone} onPerson={person} />
    </>
  );
}
const AFTER_CLOSING = Platform.OS === 'ios' ? 450 : 0;

function StoryMenus({ story, mine, open, onOpen, say, onGone, onPerson }: { story: Story; mine: boolean; open: Open | null; onOpen: (open: Open | null) => void; say: (words: string) => void; onGone: () => void; onPerson: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewers, setViewers] = useState<Viewer[]>();
  const close = () => {
    if (busy) return;
    setError('');
    onOpen(null);
  };
  useEffect(() => {
    if (open !== 'viewers') return;
    let alive = true;
    storyViewers(story.id).then((got) => alive && setViewers(got), (caught: Error) => alive && setError(caught.message));
    return () => {
      alive = false;
    };
  }, [open, story.id]);
  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await deleteStory(story.id);
      onOpen(null);
      setTimeout(onGone, AFTER_CLOSING);
    } catch (caught) {
      setBusy(false);
      setError((caught as Error).message);
    }
  };
  return (
    <>
      <GlassModal visible={open === 'menu' || open === 'delete' || open === 'viewers'} onClose={close}>
        <GlassPanel style={open === 'delete' ? themedStyles.dialog : undefined}>
          {open === 'delete' ? (
            <>
              <Text style={themedStyles.title}>Delete this story?</Text>
              <Text style={themedStyles.text}>It disappears for everyone. This can’t be undone.</Text>
              <ErrorText message={error} />
              <Button label="Delete" onPress={() => void remove()} busy={busy} />
              <LinkButton label="Cancel" onPress={close} disabled={busy} />
            </>
          ) : open === 'viewers' ? (
            <View style={themedStyles.viewers}>
              <Text style={themedStyles.title} accessibilityRole="header">Seen by {viewers?.length ?? story.views ?? 0}</Text>
              <ErrorText message={error} />
              <ScrollView style={themedStyles.list}>
                {!viewers && !error ? <Text style={themedStyles.text}>Loading…</Text> : null}
                {viewers && !viewers.length ? <Text style={themedStyles.text}>Nobody has seen it yet.</Text> : null}
                {viewers?.map((viewer) => (
                  <Pressable key={viewer.user_id} accessibilityRole="button" accessibilityLabel={`Open the profile of ${viewer.display_name}`} style={themedStyles.row} onPress={() => { onOpen(null); setTimeout(() => onPerson(viewer.user_id), AFTER_CLOSING); }}>
                    <Avatar path={viewer.avatar_path} name={viewer.display_name} size={40} />
                    <Text style={themedStyles.name} numberOfLines={1}>{viewer.display_name}</Text>
                    {viewer.liked ? <Ionicons name="heart" size={18} color="#FF3B4E" accessibilityLabel="Liked it" /> : null}
                    <Text style={themedStyles.text}>{shortAgo(viewer.seen_at)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : mine ? (
            <GlassItem icon="trash-outline" label="Delete story" danger onPress={() => onOpen('delete')} />
          ) : (
            <GlassItem icon="flag-outline" label="Report story" danger onPress={() => { onOpen(null); setTimeout(() => onOpen('report'), AFTER_CLOSING); }} />
          )}
        </GlassPanel>
      </GlassModal>
      <ReportSheet visible={open === 'report'} title="Report this story" onClose={close}
        onPick={(reason, text) => {
          onOpen(null);
          reportStory(story.id, reason, text).then(() => say('Reported. Thanks, we’ll review it.'), (caught: Error) => say(caught.message));
        }} />
    </>
  );
}

const SHADOW = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 5, textShadowOffset: { width: 0, height: 1 } };
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 28 },
  gone: { color: Night.text, fontSize: 15, textAlign: 'center' },
  side: { position: 'absolute', top: 0, bottom: 0 },
  before: { left: 0, width: '32%' },
  after: { right: 0, width: '68%' },
  away: { opacity: 0 },
  bars: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.32)' },
  barDone: { height: 3, backgroundColor: Night.saffron },
  head: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 },
  name: { color: Night.text, fontSize: 15, fontWeight: '800', ...SHADOW },
  when: { color: Night.text, opacity: 0.85, fontSize: 12, ...SHADOW },
  close: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#1FA463', alignItems: 'center', justifyContent: 'center' },
  foot: { position: 'absolute', left: 14, right: 14, gap: 10, alignItems: 'center' },
  caption: { color: Night.text, fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center', ...SHADOW },
  note: { color: Night.text, fontSize: 14, fontWeight: '600', overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.68)', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 },
  translate: { height: 40, borderRadius: 14 },
});
const themedStyles = themed(() => StyleSheet.create({
  dialog: { padding: 20, gap: 12 },
  viewers: { padding: 18, gap: 10 },
  list: { height: 320, flexGrow: 0 },
  title: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  text: { color: Brand.silver, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  name: { flex: 1, color: Brand.text, fontSize: 16, fontWeight: '600' },
}));
