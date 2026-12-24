import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, StyleSheet, Text, View } from 'react-native';

import { CreateCamera, type Mode } from '@/components/create-camera';
import { CreateDetails, type Details } from '@/components/create-details';
import { CreatePost, useShapes } from '@/components/create-post';
import { CreateReel } from '@/components/create-reel';
import { CreateStory } from '@/components/create-story';
import { Button, LinkButton } from '@/components/form';
import { GlassDialog } from '@/components/glass';
import { Brand, themed } from '@/constants/brand';
import { pickForPost, pickForReel, type Attachment, type Picked } from '@/lib/media';
import { goBack } from '@/lib/nav';
import { addShared } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { POST_MAX, POST_VIDEO, sharePost, STORY_VIDEO, type Uploaded } from '@/lib/share-post';

type Step = 'camera' | 'story' | 'edit' | 'details';
/** What the camera was last used for, for as long as the app is open. */
let lastMode: Mode = 'story';

/**
 * Everything behind the + button: the camera, then the photo or video over the whole screen, then sharing it as a
 * story, a post or a reel. It is one page, so going back never loses what you made.
 */
export default function Create() {
  const { profile } = useSession();
  const asked = useLocalSearchParams<{ mode?: Mode }>().mode;
  const [mode, setMode] = useState<Mode>(asked && ['post', 'story', 'reel'].includes(asked) ? asked : lastMode);
  const [step, setStep] = useState<Step>('camera');
  const [story, setStory] = useState<Attachment>();
  const [items, setItems] = useState<Attachment[]>([]);
  /** Which one the editor opens on. */
  const [startAt, setStartAt] = useState(0);
  const [frame, setFrame] = useState<number>();
  const [details, setDetails] = useState<Details>({ caption: '', place: '', people: [] });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ words: string; share: number }>();
  const [leaving, setLeaving] = useState<'camera' | null>(null);
  // What is already uploaded, for when sharing has to be tried again.
  const [done] = useState(() => new Map<string, Uploaded>());
  const { shape, photoShape } = useShapes(items, frame);
  const reel = items.length === 1 && items[0].kind === 'video';
  const adding = items.length > 0;

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(''), 4200);
    return () => clearTimeout(timer);
  }, [note]);

  const choose = (next: Mode) => {
    lastMode = next;
    setMode(next);
    setNote('');
  };
  const take = (files: Attachment[]) => {
    if (!files.length) return;
    if (mode === 'story' && !adding) {
      setStory(files[0]);
      return setStep('story');
    }
    setStartAt(Math.min(items.length, POST_MAX - 1));
    setItems((all) => [...all, ...files.filter((one) => !all.some((old) => old.uri === one.uri))].slice(0, POST_MAX));
    setStep('edit');
  };
  const pick = async (from: () => Promise<Picked>) => {
    setNote('');
    try {
      const { files, skipped } = await from();
      take(files.filter((one) => one.kind !== 'file'));
      setNote(skipped.join(' '));
    } catch {
      setNote('Couldn’t open that. Try again.');
    }
  };
  const gallery = () => pick(() => (adding || mode === 'post' ? pickForPost(POST_MAX - items.length, POST_VIDEO) : mode === 'reel' ? pickForReel(POST_VIDEO) : pickForPost(1, STORY_VIDEO)));

  const drop = () => {
    setItems([]);
    setFrame(undefined);
    setDetails({ caption: '', place: '', people: [] });
    setError('');
    done.clear();
    setStep('camera');
  };
  const back = () => {
    if (progress) return;
    if (step === 'details') return setStep('edit');
    if (step === 'edit') return setLeaving('camera');
    if (step === 'story') return setLeaving('camera');
    if (adding) return setStep('edit');
    goBack('/');
  };
  const latestBack = useRef(back);
  useEffect(() => {
    latestBack.current = back;
  });
  useEffect(() => {
    if (Platform.OS === 'android') {
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
        latestBack.current();
        return true;
      });
      return () => listener.remove();
    }
  }, []);

  const share = async () => {
    Keyboard.dismiss();
    setError('');
    setProgress({ words: 'Getting ready…', share: 0 });
    try {
      const id = await sharePost(items, { caption: details.caption, place: details.place, tags: details.people.map((one) => one.id), frame: reel ? undefined : frame, shape }, done, (words, part) => setProgress({ words, share: part }));
      await addShared(id, profile!.id);
      router.dismissTo('/profile');
    } catch (problem) {
      setError((problem as Error).message);
      setProgress(undefined);
    }
  };
  const shape1 = (part: Partial<Attachment>) => setItems((all) => all.map((one, i) => (i === 0 ? { ...one, ...part } : one)));

  return (
    <View style={styles.screen}>
      {/* White clock and battery on the black screens, whatever the look. */}
      {step === 'details' ? null : <StatusBar style="light" />}
      {step === 'camera' ? (
        <CreateCamera mode={adding ? 'post' : mode} onMode={choose} most={mode === 'story' && !adding ? STORY_VIDEO : POST_VIDEO} held={false} adding={adding} note={note}
          onClose={back} onGallery={() => void gallery()} onText={() => { setStory(undefined); setStep('story'); }} onShot={(file) => take([file])} onProblem={setNote} />
      ) : step === 'story' ? (
        <CreateStory first={story} onBack={back} onShared={() => router.dismissTo('/')} />
      ) : step === 'edit' ? (
        reel && mode === 'reel' ? (
          <CreateReel file={items[0]} onChange={shape1} onBack={back} onNext={() => setStep('details')} />
        ) : (
          <CreatePost items={items} start={Math.min(startAt, items.length - 1)} frame={frame} note={note} onItems={setItems} onFrame={setFrame} onAdd={() => void gallery()} onCamera={() => setStep('camera')} onBack={back} onNext={() => setStep('details')} />
        )
      ) : (
        <CreateDetails items={items} shape={shape} photoShape={photoShape} details={details} step={progress} error={error} onDetails={(part) => setDetails((old) => ({ ...old, ...part }))} onCover={(cover) => shape1({ cover })} onBack={back} onShare={() => void share()} />
      )}
      <GlassDialog visible={!!leaving} onClose={() => setLeaving(null)}>
        <Text style={styles.title}>Discard this {step === 'story' ? 'story' : reel ? 'reel' : 'post'}?</Text>
        <Text style={styles.text}>What you chose from your gallery stays there. Anything you just took with this camera is lost.</Text>
        <Button label="Discard" onPress={() => { setLeaving(null); drop(); }} />
        <LinkButton label="Keep editing" onPress={() => setLeaving(null)} />
      </GlassDialog>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1 },
  title: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  text: { color: Brand.silver, fontSize: 14, lineHeight: 20 },
}));
