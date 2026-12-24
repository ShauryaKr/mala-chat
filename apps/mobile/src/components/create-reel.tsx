import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { LoopVideo, posterKey, useTrim, type Seek } from '@/components/loop-video';
import { Pressable } from '@/components/pressable';
import { PillButton, RoundTool, Stage, useStage } from '@/components/stage';
import { Shade, StoryBack } from '@/components/story-words';
import { TrimStrip } from '@/components/trim-strip';
import { useVideoPoster } from '@/components/video-poster';
import { Night } from '@/constants/brand';
import type { Attachment } from '@/lib/media';
import { pictureSize, POST_VIDEO } from '@/lib/share-post';
import { clock } from '@/lib/trim-math';

/** One video over the whole screen, the way it looks as a reel, with sound and trim on it. */
export function CreateReel({ file, onChange, onBack, onNext }: { file: Attachment; onChange: (part: Partial<Attachment>) => void; onBack: () => void; onNext: () => void }) {
  const box = useStage();
  const [cutting, setCutting] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [seek, setSeek] = useState<Seek>(null);
  const [playhead, setPlayhead] = useState(0);
  const [whole, setWhole] = useState(false);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const trim = useTrim(file, (ms) => onChange({ durationMs: ms }));
  const poster = useVideoPoster(posterKey(file), file.uri);
  useEffect(() => {
    if (!poster) return;
    let alive = true;
    pictureSize(poster).then(({ width, height }) => alive && setWhole(width / height > 0.8), () => undefined);
    return () => {
      alive = false;
    };
  }, [poster]);
  const next = (
    <View style={[styles.row, { bottom: box.row }]}>
      <Text style={styles.length}>{trim.total ? clock(trim.range.end - trim.range.start) : ''}</Text>
      <PillButton label="Next" strong onPress={onNext} style={styles.next} />
    </View>
  );
  return (
    <View style={styles.screen}>
      <Stage box={box}>
        {whole ? <StoryBack picture={poster} /> : null}
        <LoopVideo file={file} range={trim.range} cover={!whole} playing={playing && focused} seek={seek} onTime={cutting ? setPlayhead : undefined} />
        <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause video' : 'Play video'} style={StyleSheet.absoluteFill} onPress={() => setPlaying(!playing)} />
        <Shade at="top" height={130} />
        <Shade at="bottom" height={150} />
        <View style={[styles.top, { top: box.head }]} pointerEvents="box-none"><RoundTool icon="chevron-back" label="Back" onPress={onBack} /></View>
        {trim.canCut ? (
          <View style={[styles.tools, { top: box.head }]} pointerEvents="box-none">
            <RoundTool icon="cut-outline" label="Trim" name="Trim" on={cutting} onPress={() => { setCutting(!cutting); setPlaying(true); }} />
            <RoundTool icon={file.muted ? 'volume-mute' : 'volume-high'} label={file.muted ? 'Turn sound on' : 'Turn sound off'} name="Sound" onPress={() => onChange({ muted: !file.muted })} />
          </View>
        ) : null}
        {cutting ? (
          <View style={[styles.trim, { bottom: box.foot + 12 }]}>
            <TrimStrip frames={trim.frames} total={trim.total} range={trim.range} maxSpan={POST_VIDEO.seconds * 1000} width={box.width - 28} playhead={playhead}
              onDragStart={() => setPlaying(false)}
              onScrub={(ms) => setSeek((last) => ({ ms, n: (last?.n ?? 0) + 1 }))}
              // The cover has to stay inside the part that is left.
              onChange={(part) => onChange({ trimStart: part.start, trimEnd: part.end, cover: undefined })} />
          </View>
        ) : null}
        {box.roomy ? null : next}
      </Stage>
      {box.roomy ? next : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row' },
  tools: { position: 'absolute', right: 14, gap: 12, alignItems: 'flex-end' },
  trim: { position: 'absolute', left: 14, right: 14, alignItems: 'center' },
  row: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  length: { color: Night.text, fontSize: 15, fontWeight: '700', paddingLeft: 6 },
  next: { minWidth: 120 },
});
