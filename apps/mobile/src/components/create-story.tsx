import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Keyboard, PanResponder, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ChatPicker } from '@/components/chat-picker';
import { LoopVideo, posterKey, useTrim, type Seek } from '@/components/loop-video';
import { PeoplePicker, type Person } from '@/components/people-picker';
import { Pressable } from '@/components/pressable';
import { NightGlass, PillButton, RoundTool, Stage, useStage } from '@/components/stage';
import { StoryTextEditor } from '@/components/story-text-editor';
import { PAPERS, Shade, StoryBack, StoryWord } from '@/components/story-words';
import { TrimStrip } from '@/components/trim-strip';
import { useVideoPoster } from '@/components/video-poster';
import { Night } from '@/constants/brand';
import { useKeyboardHeight } from '@/lib/keyboard';
import type { Attachment } from '@/lib/media';
import { downloadInBrowser, saveToGallery } from '@/lib/media-cache';
import { useSession } from '@/lib/session';
import { pictureSize, STORY_VIDEO } from '@/lib/share-post';
import { closeFriends, MAX_STORY_CAPTION, MAX_STORY_TEXTS, newTries, sendStoryTo, shareStory, type Audience, type Draft, type StoryText, type Tries } from '@/lib/stories';

/** A text you can push around with a finger. Dropped on the bin it goes away; a tap opens it. */
function MovableWord({ item, width, height, onMove, onTap, onDrag, onDrop }: {
  item: StoryText;
  width: number;
  height: number;
  onMove: (x: number, y: number) => void;
  onTap: () => void;
  onDrag: () => void;
  onDrop: (moved: boolean) => void;
}) {
  const live = useRef({ item, width, height, onMove, onTap, onDrag, onDrop });
  useEffect(() => {
    live.current = { item, width, height, onMove, onTap, onDrag, onDrop };
  });
  const from = useRef({ x: 0, y: 0, moved: false });
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from.current = { x: live.current.item.x, y: live.current.item.y, moved: false };
      },
      onPanResponderMove: (_, { dx, dy }) => {
        if (!from.current.moved && Math.hypot(dx, dy) < 6) return;
        if (!from.current.moved) live.current.onDrag();
        from.current.moved = true;
        const inside = (value: number) => Math.min(0.98, Math.max(0.02, value));
        live.current.onMove(inside(from.current.x + dx / live.current.width), inside(from.current.y + dy / live.current.height));
      },
      onPanResponderRelease: () => {
        if (from.current.moved) live.current.onDrop(true);
        else live.current.onTap();
      },
      onPanResponderTerminate: () => live.current.onDrop(false),
    }),
  );
  return (
    <StoryWord item={item} width={width} height={height}>
      {(look) => <View {...pan.panHandlers} accessible accessibilityRole="button" accessibilityLabel={`Text: ${item.text}. Tap to change, drag to move`} style={GRAB}>{look}</View>}
    </StoryWord>
  );
}
const GRAB = Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as object) : undefined;
/** Letting go of a text here removes it. */
const nearBin = (item: StoryText) => item.y > 0.84 && Math.abs(item.x - 0.5) < 0.2;

/** The photo or video over the whole screen, with tools on it and who may see it below. Without one: words on a colour. */
export function CreateStory({ first, onBack, onShared }: { first?: Attachment; onBack: () => void; onShared: (words: string) => void }) {
  const { profile } = useSession();
  const box = useStage();
  const keyboard = useKeyboardHeight();
  const [file, setFile] = useState(first);
  const [fit, setFit] = useState<Draft['fit']>('cover');
  const [background, setBackground] = useState(first ? 0 : 1);
  const [caption, setCaption] = useState('');
  const [texts, setTexts] = useState<StoryText[]>([]);
  /** Which text is open; the number of texts means a new one. */
  const [writing, setWriting] = useState<number | null>(first ? null : 0);
  const [dragging, setDragging] = useState<number | null>(null);
  const [naming, setNaming] = useState(false);
  const [sending, setSending] = useState(false);
  const [cutting, setCutting] = useState(false);
  const [seek, setSeek] = useState<Seek>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [note, setNote] = useState('');
  const [step, setStep] = useState<{ words: string; share: number }>();
  const [close, setClose] = useState<number>();
  const [focused, setFocused] = useState(true);
  const [tries] = useState<Tries>(newTries);
  /** Already shared with some chats, when only the messages failed. */
  const sent = useRef<{ id: string; chats: string[] }>(undefined);
  const video = file?.kind === 'video';
  const poster = useVideoPoster(file ? posterKey(file) : 'none', video ? file?.uri : undefined);
  const picture = file?.kind === 'image' ? file.uri : poster;
  const trim = useTrim(file, (ms) => setFile((old) => old && { ...old, durationMs: ms }));

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      // Asked again after coming back from the Close Friends page.
      closeFriends().then((people) => setClose(people.filter((one) => one.close).length), () => undefined);
      return () => setFocused(false);
    }, []),
  );
  // A tall photo fills the screen; a wide one is shown whole.
  useEffect(() => {
    if (!picture || first?.shot) return;
    let alive = true;
    pictureSize(picture).then(({ width, height }) => alive && setFit(width / height <= 0.8 ? 'cover' : 'contain'), () => undefined);
    return () => {
      alive = false;
    };
  }, [picture, first?.shot]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(''), 4200);
    return () => clearTimeout(timer);
  }, [note]);

  // Cutting: it stands still while a handle moves, and plays again a moment later.
  useEffect(() => {
    if (!scrubbing) return;
    const timer = setTimeout(() => setScrubbing(false), 1200);
    return () => clearTimeout(timer);
  }, [scrubbing, seek]);

  const change = (at: number, part: Partial<StoryText>) => setTexts((all) => all.map((one, i) => (i === at ? { ...one, ...part } : one)));
  const room = texts.length < MAX_STORY_TEXTS;
  const full = () => setNote(`A story can have up to ${MAX_STORY_TEXTS} texts.`);
  const written = (item: StoryText | undefined) => {
    const at = writing!;
    setWriting(null);
    setTexts((all) => (item ? (at < all.length ? all.map((one, i) => (i === at ? item : one)) : [...all, item]) : all.filter((_, i) => i !== at)));
  };
  const name = (person: Person) => {
    setNaming(false);
    if (texts.some((one) => one.user === person.id)) return;
    setTexts((all) => [...all, { text: person.username ? `@${person.username}` : person.name, user: person.id, x: 0.5, y: all.length ? Math.min(0.8, Math.max(...all.map((one) => one.y)) + 0.11) : 0.5, size: 1, color: 0, style: 2 }]);
  };
  const save = async () => {
    if (!file) return;
    const without = texts.length ? ', without the words on it' : '';
    try {
      if (Platform.OS === 'web') {
        await downloadInBrowser(file.uri, file.name);
        return setNote(`Downloaded${without}.`);
      }
      const result = await saveToGallery(file.uri);
      setNote(result === 'saved' ? `Saved to your photos${without}.` : result === 'denied' ? 'Allow photos in your phone’s settings to save here.' : 'Update the app to save photos.');
    } catch {
      setNote('Couldn’t save it. Try again.');
    }
  };

  const empty = !file && !texts.length;
  const publish = (audience: Audience, chats: string[]) => {
    Keyboard.dismiss();
    return shareStory({ media: file, fit, background, caption, texts }, audience, chats, tries, (words, share) => setStep({ words, share }));
  };
  const share = async (audience: 'all' | 'close') => {
    if (empty) return setNote('Write something first.');
    if (audience === 'close' && close === 0) {
      setNote('');
      return router.push('/close-friends');
    }
    setNote('');
    setStep({ words: 'Getting ready…', share: 0 });
    try {
      await publish(audience, []);
      onShared(audience === 'close' ? 'Shared with your Close Friends.' : 'Your story is up for 24 hours.');
    } catch (problem) {
      setStep(undefined);
      setNote((problem as Error).message);
    }
  };
  const send = async (chats: string[]) => {
    let shared = sent.current;
    if (!shared || !chats.every((chat) => shared!.chats.includes(chat))) {
      // Another chat was added after some were sent: that needs its own copy.
      if (shared) tries.done.clear();
      try {
        shared = { id: await publish('sent', chats), chats };
      } finally {
        setStep(undefined);
      }
      sent.current = shared;
    }
    const failed: string[] = [];
    for (const chat of chats) if (!(await sendStoryTo(shared.id, chat, profile!))) failed.push(chat);
    return failed;
  };

  const busy = !!step;
  const quiet = writing !== null || dragging !== null;
  const rowOnPicture = !box.roomy;
  const audienceRow = (
    <View style={[styles.row, rowOnPicture ? { bottom: box.row - 6 } : { bottom: box.row }]} pointerEvents={busy ? 'none' : 'auto'}>
      <PillButton label="Your story" onPress={() => void share('all')} style={styles.who}><Avatar path={profile!.avatar_path} name={profile!.display_name} size={24} circle /></PillButton>
      <PillButton label="Close Friends" onPress={() => void share('close')} style={styles.who}><View style={styles.star}><Ionicons name="star" size={13} color="#FFFFFF" /></View></PillButton>
      <Pressable accessibilityRole="button" accessibilityLabel="Send to chats" onPress={() => (empty ? setNote('Write something first.') : setSending(true))} style={styles.send}><Ionicons name="arrow-forward" size={24} color={Night.onSaffron} /></Pressable>
    </View>
  );
  const lifted = keyboard > 0 && writing === null;
  return (
    <View style={styles.screen}>
      <Stage box={box} color={file ? '#000' : PAPERS[background]}>
        {file && fit === 'contain' ? <StoryBack picture={picture} /> : null}
        {file?.kind === 'image' ? <Image source={{ uri: file.uri }} accessibilityLabel="Your photo" style={StyleSheet.absoluteFill} resizeMode={fit} /> : null}
        {file && video ? <LoopVideo file={file} range={trim.range} cover={fit === 'cover'} playing={focused && !scrubbing && !busy && !sending && !naming} seek={seek} onTime={cutting ? setPlayhead : undefined} /> : null}
        {!file && !quiet ? <Pressable accessibilityRole="button" accessibilityLabel="Write something" style={StyleSheet.absoluteFill} onPress={() => (room ? setWriting(texts.length) : full())} /> : null}
        {empty && !quiet ? <View style={styles.prompt} pointerEvents="none"><Text style={styles.promptText}>Tap to write</Text></View> : null}
        <Shade at="top" height={130} />
        <Shade at="bottom" height={170} />
        {writing === null
          ? texts.map((item, i) => (
              <MovableWord key={i} item={item} width={box.width} height={box.height}
                onMove={(x, y) => change(i, { x, y })}
                onTap={() => (item.user ? setNote('Drag the name to move it. Drag it to the bin to remove it.') : setWriting(i))}
                onDrag={() => { Keyboard.dismiss(); setDragging(i); }}
                onDrop={(ok) => {
                  setDragging(null);
                  if (ok) setTexts((all) => (all[i] && nearBin(all[i]) ? all.filter((_, n) => n !== i) : all));
                }} />
            ))
          : null}
        {dragging !== null && texts[dragging] ? (
          <View pointerEvents="none" style={[styles.bin, nearBin(texts[dragging]) && styles.binOn]}><Ionicons name="trash" size={24} color={Night.text} /></View>
        ) : null}

        {quiet ? null : (
          <>
            <View style={[styles.top, { top: box.head }]} pointerEvents="box-none">
              <RoundTool icon="chevron-back" label="Back" onPress={onBack} disabled={busy} />
            </View>
            <View style={[styles.tools, { top: box.head }]} pointerEvents={busy ? 'none' : 'box-none'}>
              <RoundTool label="Add text" name="Text" onPress={() => (room ? setWriting(texts.length) : full())}><Text style={styles.aa}>Aa</Text></RoundTool>
              <RoundTool icon="at" label="Mention someone" name="Mention" onPress={() => (room ? setNaming(true) : full())} />
              {file ? <RoundTool icon={fit === 'cover' ? 'contract-outline' : 'expand-outline'} label={fit === 'cover' ? 'Show all of it' : 'Fill the screen'} name={fit === 'cover' ? 'Fit' : 'Fill'} onPress={() => setFit(fit === 'cover' ? 'contain' : 'cover')} /> : null}
              {!file ? <RoundTool label="Change the colour" name="Colour" onPress={() => setBackground((background + 1) % PAPERS.length)}><View style={[styles.paper, { backgroundColor: PAPERS[(background + 1) % PAPERS.length] }]} /></RoundTool> : null}
              {trim.canCut ? <RoundTool icon="cut-outline" label="Trim" name="Trim" on={cutting} onPress={() => setCutting(!cutting)} /> : null}
              {trim.canCut ? <RoundTool icon={file?.muted ? 'volume-mute' : 'volume-high'} label={file?.muted ? 'Turn sound on' : 'Turn sound off'} name="Sound" onPress={() => setFile((old) => old && { ...old, muted: !old.muted })} /> : null}
              {file ? <RoundTool icon="download-outline" label="Save to this device" name="Save" onPress={() => void save()} /> : null}
            </View>
            <View style={[styles.foot, { bottom: lifted ? Math.max(12, keyboard - (box.roomy ? 90 : 0) + 8) : box.foot + (rowOnPicture ? 6 : 0) }]} pointerEvents="box-none">
              {note ? <Text style={styles.note} accessibilityRole="alert">{note}</Text> : null}
              {step ? (
                <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={step.words}>
                  <NightGlass />
                  <View style={styles.between}><Text style={styles.progressText}>{step.words}</Text><Text style={styles.progressText}>{Math.round(step.share * 100)}%</Text></View>
                  <View style={styles.track}><View style={[styles.done, { width: `${Math.round(step.share * 100)}%` }]} /></View>
                </View>
              ) : cutting ? (
                <View style={styles.trim}>
                  <TrimStrip frames={trim.frames} total={trim.total} range={trim.range} maxSpan={STORY_VIDEO.seconds * 1000} width={box.width - 28} playhead={playhead}
                    onDragStart={() => setScrubbing(true)}
                    onScrub={(ms) => { setSeek((last) => ({ ms, n: (last?.n ?? 0) + 1 })); }}
                    onChange={(next) => setFile((old) => old && { ...old, trimStart: next.start, trimEnd: next.end })} />
                  <PillButton label="Done" onPress={() => setCutting(false)} style={styles.trimDone} />
                </View>
              ) : file ? (
                <View style={styles.caption}>
                  <NightGlass />
                  <TextInput value={caption} onChangeText={setCaption} placeholder="Add a caption…" placeholderTextColor={Night.silver} accessibilityLabel="Caption" maxLength={MAX_STORY_CAPTION} style={styles.input} returnKeyType="done" />
                </View>
              ) : null}
            </View>
            {rowOnPicture && !lifted ? audienceRow : null}
          </>
        )}
        {writing !== null ? <StoryTextEditor box={box} item={texts[writing] ?? { text: '', x: 0.5, y: 0.42, size: 2, color: 0, style: 0 }} onDone={written} /> : null}
      </Stage>
      {!rowOnPicture && writing === null ? audienceRow : null}
      <PeoplePicker visible={naming} title="Mention someone" onPick={name} onClose={() => setNaming(false)} />
      <ChatPicker visible={sending} note={step ? `${step.words} ${Math.round(step.share * 100)}%` : 'Only these chats see it, for 24 hours.'} send={send} onClose={() => setSending(false)} onDone={(words) => { setSending(false); setTimeout(() => onShared(words), Platform.OS === 'ios' ? 450 : 0); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  prompt: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  promptText: { color: 'rgba(255,255,255,0.7)', fontSize: 26, fontWeight: '800' },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row' },
  tools: { position: 'absolute', right: 14, alignItems: 'flex-end', gap: 12 },
  aa: { color: Night.text, fontSize: 18, fontWeight: '800' },
  paper: { width: 24, height: 24, borderRadius: 9, borderWidth: 2, borderColor: Night.text },
  bin: { position: 'absolute', bottom: '7%', alignSelf: 'center', width: 58, height: 58, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  binOn: { backgroundColor: Night.dangerFill, transform: [{ scale: 1.25 }] },
  foot: { position: 'absolute', left: 14, right: 14, gap: 10 },
  note: { alignSelf: 'center', color: Night.text, fontSize: 14, fontWeight: '600', textAlign: 'center', overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.68)', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 },
  caption: { minHeight: 48, borderRadius: 17, overflow: 'hidden', justifyContent: 'center', backgroundColor: 'rgba(30,30,34,0.42)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.26)' },
  input: { color: Night.text, fontSize: 16, minHeight: 48, paddingHorizontal: 16 },
  trim: { gap: 12, alignItems: 'center' },
  trimDone: { minWidth: 110 },
  progress: { borderRadius: 17, overflow: 'hidden', padding: 14, gap: 8, backgroundColor: 'rgba(30,30,34,0.5)' },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  progressText: { color: Night.text, fontSize: 14, fontWeight: '700' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.22)' },
  done: { height: 6, borderRadius: 3, backgroundColor: Night.saffron },
  row: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  // As wide as its words need, sharing what is left.
  who: { flexGrow: 1, flexShrink: 1, paddingHorizontal: 9 },
  star: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#1FA463', alignItems: 'center', justifyContent: 'center' },
  send: { width: 48, height: 48, borderRadius: 17, backgroundColor: Night.saffron, alignItems: 'center', justifyContent: 'center' },
});
