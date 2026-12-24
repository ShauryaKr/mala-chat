import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, Text, View } from 'react-native';

import { CameraPicture, hasCamera, hasFlash, openCameraSettings, type CameraHandle, type CameraState, type Facing, type Flash } from '@/components/camera-picture';
import { Pressable } from '@/components/pressable';
import { PillButton, RoundTool, Stage, useStage } from '@/components/stage';
import { Night } from '@/constants/brand';
import { tick } from '@/lib/haptics';
import { newestPhoto, type Attachment, type VideoLimit } from '@/lib/media';
import { clock } from '@/lib/trim-math';

export type Mode = 'post' | 'story' | 'reel';
const MODES: [Mode, string][] = [['post', 'POST'], ['story', 'STORY'], ['reel', 'REEL']];
const FLASH: Record<Flash, { next: Flash; icon: keyof typeof Ionicons.glyphMap; label: string }> = {
  off: { next: 'on', icon: 'flash-off-outline', label: 'Flash off' },
  on: { next: 'auto', icon: 'flash', label: 'Flash on' },
  auto: { next: 'off', icon: 'flash-outline', label: 'Flash automatic' },
};
/** Holding the button this long starts a video. */
const HOLD_MS = 280;
const onComputer = Platform.OS === 'web' && typeof window !== 'undefined' && !window.matchMedia?.('(pointer: coarse)').matches;
/** Which camera was used last, for as long as the app is open. */
let lastFacing: Facing = onComputer ? 'front' : 'back';

/**
 * The camera, over the whole screen: the button takes a photo, holding it records a video. Below it you choose what it
 * is for (a post, a story or a reel) while the camera stays on.
 */
export function CreateCamera({ mode, onMode, most, held, adding, note, onClose, onGallery, onText, onShot, onProblem }: {
  mode: Mode;
  onMode: (mode: Mode) => void;
  most: VideoLimit;
  /** Something is on top of it: the camera is off. */
  held: boolean;
  /** Adding to a post that was already begun, so the kind can't change. */
  adding: boolean;
  note: string;
  onClose: () => void;
  onGallery: () => void;
  onText: () => void;
  onShot: (file: Attachment) => void;
  onProblem: (words: string) => void;
}) {
  const box = useStage();
  const camera = useRef<CameraHandle>(null);
  const [facing, setFacing] = useState<Facing>(lastFacing);
  const [flash, setFlash] = useState<Flash>('off');
  const [state, setState] = useState<CameraState>('starting');
  const [recording, setRecording] = useState(false);
  const [passed, setPassed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [newest, setNewest] = useState<string>();
  const holding = useRef(false);
  useEffect(() => {
    let alive = true;
    void newestPhoto().then((uri) => alive && setNewest(uri));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!recording) return;
    const from = Date.now();
    const timer = setInterval(() => setPassed(Date.now() - from), 200);
    return () => {
      clearInterval(timer);
      setPassed(0);
    };
  }, [recording]);

  const flip = () => {
    if (recording || busy) return;
    lastFacing = facing === 'front' ? 'back' : 'front';
    setState('starting');
    setFacing(lastFacing);
  };
  const photo = async () => {
    if (busy || recording || state !== 'ready' || !camera.current) return;
    setBusy(true);
    tick();
    try {
      onShot(await camera.current.photo());
    } catch {
      onProblem('Couldn’t take the photo. Try again.');
    }
    setBusy(false);
  };
  const film = async () => {
    if (busy || recording || state !== 'ready' || !camera.current) return;
    setBusy(true);
    tick();
    try {
      const file = await camera.current.record(most, () => setRecording(true));
      // A video this short was a slip of the finger.
      if (file && (file.durationMs ?? 0) >= 700) onShot(file);
      else onProblem(mode === 'reel' ? 'Record a little longer.' : 'Hold a little longer to record a video.');
    } catch {
      onProblem('Couldn’t record the video. Try again.');
    }
    setRecording(false);
    setBusy(false);
  };
  const reel = mode === 'reel';
  const press = () => {
    if (holding.current) return;
    if (reel) return void (recording ? camera.current?.stop() : film());
    void photo();
  };
  const hold = () => {
    if (reel || recording) return;
    holding.current = true;
    void film();
  };
  const letGo = () => {
    if (!holding.current) return;
    camera.current?.stop();
    // The press that ends a hold isn't a tap.
    setTimeout(() => {
      holding.current = false;
    }, 50);
  };

  const trouble = !hasCamera
    ? Platform.OS === 'web' ? 'This browser can’t use a camera here.' : 'The camera needs the newest version of the app. You can choose from your gallery until then.'
    : state === 'denied'
      ? `Mala.chat isn’t allowed to use the camera. Allow it in ${Platform.OS === 'web' ? 'the browser’s address bar and open this page again' : 'your phone’s settings'}.`
      : state === 'broken' ? 'The camera can’t be started. Another app may be using it.' : '';
  const kinds = (
    <View style={[styles.modes, { bottom: box.row }]} accessibilityRole="tablist">
      {MODES.map(([value, label]) => (
        <Pressable key={value} accessibilityRole="tab" accessibilityLabel={label.charAt(0) + label.slice(1).toLowerCase()} accessibilityState={{ selected: mode === value }} aria-selected={mode === value} onPress={() => onMode(value)} style={[styles.mode, mode === value && styles.modeOn]}>
          <Text style={[styles.modeText, mode === value && styles.modeTextOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <View style={styles.screen}>
      <Stage box={box} color="#101012">
        {hasCamera && !held && state !== 'denied' && state !== 'broken' ? <CameraPicture ref={camera} facing={facing} flash={flash} video={reel} whole={mode === 'post'} onState={setState} /> : null}
        {!trouble && state === 'starting' ? <View style={styles.middle} pointerEvents="none"><ActivityIndicator color={Night.text} /></View> : null}
        {trouble ? (
          <View style={styles.middle}>
            <Ionicons name="camera-outline" size={44} color={Night.silver} />
            <Text style={styles.trouble}>{trouble}</Text>
            <PillButton label="Choose from gallery" strong onPress={onGallery} />
            {state === 'denied' && openCameraSettings ? <PillButton label="Open settings" onPress={openCameraSettings} /> : null}
          </View>
        ) : null}
        {recording ? <View style={styles.track} pointerEvents="none"><View style={[styles.done, { width: `${Math.min(100, (passed / (most.seconds * 1000)) * 100)}%` }]} /></View> : null}
        <View style={[styles.top, { top: box.head }]} pointerEvents="box-none">
          {recording ? <View /> : <RoundTool icon="close" label="Close camera" onPress={onClose} />}
          {recording ? <View style={styles.time} accessibilityLabel="Recording"><View style={styles.dot} /><Text style={styles.timeText}>{clock(passed)} / {clock(most.seconds * 1000)}</Text></View> : null}
          {hasFlash && hasCamera && !recording && !trouble ? <RoundTool icon={FLASH[flash].icon} label={FLASH[flash].label} on={flash === 'on'} onPress={() => setFlash(FLASH[flash].next)} /> : <View style={styles.blank} />}
        </View>
        {mode === 'story' && !recording ? (
          <View style={[styles.left, !!trouble && { top: box.head + 60 }]}>
            <RoundTool label="Write on a colour" onPress={onText}><Text style={styles.aa}>Aa</Text></RoundTool>
          </View>
        ) : null}
        <View style={[styles.bottom, { bottom: box.foot + 4 }]} pointerEvents="box-none">
          {note ? <Text style={styles.note} accessibilityRole="alert">{note}</Text> : null}
          {!note && !recording && !trouble ? <Text style={styles.hint}>{reel ? 'Tap to start and stop' : 'Tap for a photo, hold for a video'}</Text> : null}
          <View style={styles.controls}>
            {recording ? <View style={styles.side} /> : (
              <Pressable accessibilityRole="button" accessibilityLabel="Gallery" onPress={onGallery} style={[styles.side, styles.gallery]}>
                {newest ? <Image source={{ uri: newest }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Ionicons name="images" size={22} color={Night.text} />}
              </Pressable>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={recording ? 'Stop recording' : reel ? 'Record a video' : 'Take a photo'} disabled={!!trouble} onPress={press} onLongPress={reel ? undefined : hold} delayLongPress={HOLD_MS} onPressOut={letGo} style={[styles.shutter, !!trouble && styles.off]}>
              <View style={[styles.button, reel && styles.buttonReel, recording && styles.buttonOn]} />
            </Pressable>
            {recording || trouble ? <View style={styles.side} /> : (
              <Pressable accessibilityRole="button" accessibilityLabel="Switch camera" onPress={flip} style={[styles.side, styles.flip]}>
                <Ionicons name="camera-reverse-outline" size={26} color={Night.text} />
              </Pressable>
            )}
          </View>
        </View>
        {box.desktop && !recording && !adding ? kinds : null}
      </Stage>
      {!box.desktop && !recording && !adding ? kinds : null}
    </View>
  );
}

const SHADOW = { textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 5, textShadowOffset: { width: 0, height: 1 } };
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28, paddingBottom: 120 },
  trouble: { color: Night.text, fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 320 },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  blank: { width: 46 },
  left: { position: 'absolute', left: 14, top: '42%', gap: 12 },
  aa: { color: Night.text, fontSize: 18, fontWeight: '800' },
  track: { position: 'absolute', left: 0, right: 0, top: 0, height: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
  done: { height: 4, backgroundColor: Night.saffron },
  time: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 12, paddingHorizontal: 12, height: 34 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#FF3B30' },
  timeText: { color: Night.text, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bottom: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 14 },
  hint: { color: Night.text, fontSize: 13, fontWeight: '600', ...SHADOW },
  note: { color: Night.text, fontSize: 14, fontWeight: '600', textAlign: 'center', overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.62)', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, marginHorizontal: 20 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', maxWidth: 340, paddingHorizontal: 22 },
  side: { width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  gallery: { borderWidth: 2, borderColor: Night.text, backgroundColor: 'rgba(20,20,24,0.5)' },
  flip: { backgroundColor: 'rgba(20,20,24,0.45)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.28)' },
  shutter: { width: 82, height: 82, borderRadius: 41, borderWidth: 5, borderColor: Night.text, alignItems: 'center', justifyContent: 'center' },
  button: { width: 64, height: 64, borderRadius: 32, backgroundColor: Night.text },
  buttonReel: { backgroundColor: Night.saffron },
  buttonOn: { width: 32, height: 32, borderRadius: 9, backgroundColor: '#FF3B30' },
  off: { opacity: 0.35 },
  modes: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 4, padding: 4, borderRadius: 19, backgroundColor: 'rgba(40,40,46,0.62)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.18)' },
  mode: { height: 40, minWidth: 76, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  modeOn: { backgroundColor: 'rgba(255,255,255,0.18)' },
  modeText: { color: Night.silver, fontSize: 13, fontWeight: '700', letterSpacing: 0.6 },
  modeTextOn: { color: Night.saffron },
});
