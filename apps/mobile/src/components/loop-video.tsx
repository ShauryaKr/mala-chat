import { useEffect, useRef, useState } from 'react';
import { Image, Platform, StyleSheet } from 'react-native';

import { canPlayVideo } from '@/components/media-viewer';
import { useVideoPoster } from '@/components/video-poster';
import type { Attachment } from '@/lib/media';
import type { Range } from '@/lib/trim-math';
import { canEditVideo, chosenRange, videoFrames, videoLength } from '@/lib/video-edit';

const PreviewVideo = canPlayVideo || Platform.OS === 'web' ? (require('@/components/preview-video') as typeof import('@/components/preview-video')).PreviewVideo : undefined;
export const posterKey = (file: Attachment) => `pending-${file.uri}`;
export type Seek = { ms: number; n: number } | null;

/** A video you just chose or recorded: its chosen part plays again and again. */
export function LoopVideo({ file, range, cover, playing, seek = null, onTime }: { file: Attachment; range: Range; cover: boolean; playing: boolean; seek?: Seek; onTime?: (ms: number) => void }) {
  const poster = useVideoPoster(posterKey(file), file.uri);
  const [round, setRound] = useState(false);
  useEffect(() => {
    // Stopping for a moment is what makes it start again.
    if (round) setRound(false);
  }, [round]);
  return (
    <>
      {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode={cover ? 'cover' : 'contain'} /> : null}
      {PreviewVideo ? (
        <PreviewVideo key={file.uri} cover={cover} uri={file.uri} start={range.start} end={range.end} muted={!!file.muted} playing={playing && !round} seek={seek} onTime={onTime ?? (() => undefined)} onEnded={() => setRound(true)} onReady={() => undefined} />
      ) : null}
    </>
  );
}

/** The length of a video and the little pictures along it, for cutting it. `onLength` gets the length when it wasn't known. */
export function useTrim(file: Attachment | undefined, onLength: (ms: number) => void) {
  const video = file?.kind === 'video' ? file : undefined;
  const [frames, setFrames] = useState<{ uri: string; pictures: (string | undefined)[] }>();
  const tell = useRef(onLength);
  useEffect(() => {
    tell.current = onLength;
  });
  const uri = video?.uri;
  const known = video?.shot ? undefined : video?.durationMs;
  useEffect(() => {
    if (!uri || !canEditVideo) return;
    let alive = true;
    (async () => {
      const total = known || (await videoLength(uri));
      if (!alive || !total) return;
      if (!known) tell.current(total);
      const pictures: (string | undefined)[] = [];
      await videoFrames(uri, total, 10, (i, picture) => {
        pictures[i] = picture;
        setFrames({ uri, pictures: [...pictures] });
      }, () => alive);
    })();
    return () => {
      alive = false;
    };
    // The little pictures are made once for each video.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);
  const total = video ? (video.durationMs ?? (video.seconds ?? 0) * 1000) : 0;
  return { total, range: video ? chosenRange(video, total) : { start: 0, end: 0 }, frames: frames?.uri === uri ? (frames?.pictures ?? []) : [], canCut: !!video && canEditVideo && total > 0 };
}
