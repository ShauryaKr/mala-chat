import { useEffect, useRef, useState } from 'react';
import { Image, PanResponder, StyleSheet, Text, View } from 'react-native';

import { Night as Brand } from '@/constants/brand';
import { clock, moveEnd, moveStart, type Range } from '@/lib/trim-math';

const HANDLE = 16;
const HEIGHT = 56;
const TILES = 10;

/**
 * The strip of pictures along a video with a handle at each end. Drag the handles to choose the part to send.
 * `frames` are little pictures that arrive one by one; the strip works before they do.
 */
export function TrimStrip({ frames, total, range, maxSpan, width, playhead, onChange, onDragStart, onScrub }: {
  frames: (string | undefined)[];
  total: number;
  range: Range;
  maxSpan: number;
  width: number;
  onChange: (range: Range) => void;
  /** Where the video is now (milliseconds): shown as a thin white bar moving along the strip. */
  playhead?: number;
  onDragStart?: () => void;
  /** The moment under the handle being dragged, so the picture can jump there. */
  onScrub?: (ms: number) => void;
}) {
  const track = width - HANDLE * 2;
  const live = useRef({ range, total, maxSpan, track, onChange, onDragStart, onScrub });
  live.current = { range, total, maxSpan, track, onChange, onDragStart, onScrub };
  const [dragging, setDragging] = useState(false);
  const from = useRef<Range>(range);

  const make = (side: 'start' | 'end') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from.current = live.current.range;
        setDragging(true);
        live.current.onDragStart?.();
      },
      onPanResponderMove: (_, gesture) => {
        const { total: all, maxSpan: span, track: pixels, onChange: change } = live.current;
        if (pixels <= 0 || all <= 0) return;
        const shift = (gesture.dx / pixels) * all;
        const base = from.current;
        const next = side === 'start' ? moveStart(base, base.start + shift, all, span) : moveEnd(base, base.end + shift, all, span);
        change(next);
        live.current.onScrub?.(side === 'start' ? next.start : Math.max(next.end - 100, next.start));
      },
      onPanResponderRelease: () => setDragging(false),
      onPanResponderTerminate: () => setDragging(false),
    });
  // Touching or dragging anywhere between the handles moves the playing position there.
  const seekFrom = useRef(0);
  const place = (ms: number) => {
    const { range: now, onScrub: scrub } = live.current;
    scrub?.(Math.min(Math.max(ms, now.start), Math.max(now.end - 50, now.start)));
  };
  const body = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        const { range: now, total: all, track: pixels, onDragStart: pause } = live.current;
        pause?.();
        seekFrom.current = pixels > 0 ? now.start + (event.nativeEvent.locationX / pixels) * all : now.start;
        place(seekFrom.current);
      },
      onPanResponderMove: (_, gesture) => {
        const { total: all, track: pixels } = live.current;
        if (pixels > 0) place(seekFrom.current + (gesture.dx / pixels) * all);
      },
    }),
  ).current;
  const left = useRef(make('start')).current;
  const right = useRef(make('end')).current;

  const [cache, setCache] = useState<(string | undefined)[]>([]);
  useEffect(() => setCache(frames), [frames]);

  const x = (ms: number) => (total > 0 ? (ms / total) * track : 0);
  const startX = x(range.start);
  const endX = x(range.end);
  return (
    <View style={{ width }} accessibilityLabel="Trim video">
      {dragging ? <Text style={styles.label}>{clock(range.start)} - {clock(range.end)}</Text> : null}
      <View style={[styles.strip, { width, height: HEIGHT }]}>
        <View style={[styles.tiles, { left: HANDLE, width: track }]}>
          {Array.from({ length: TILES }, (_, index) => (
            <View key={index} style={styles.tile}>
              {cache[index] ? <Image source={{ uri: cache[index] }} style={styles.tilePicture} resizeMode="cover" /> : null}
            </View>
          ))}
        </View>
        {/* Parts that will be cut off are dimmed. */}
        <View style={[styles.dim, { left: HANDLE, width: startX }]} pointerEvents="none" />
        <View style={[styles.dim, { left: HANDLE + endX, width: Math.max(track - endX, 0) }]} pointerEvents="none" />
        <View style={[styles.frame, { left: startX, width: endX - startX + HANDLE * 2 }]} pointerEvents="none" />
        {onScrub ? <View accessibilityLabel="Scrub playback" accessibilityRole="adjustable" style={[styles.body, { left: HANDLE + startX, width: Math.max(endX - startX, 0) }]} {...body.panHandlers} /> : null}
        {playhead !== undefined && playhead >= range.start - 50 && playhead <= range.end + 50 ? (
          <View accessibilityLabel="Playback position" style={[styles.playhead, { left: HANDLE + x(Math.min(Math.max(playhead, range.start), range.end)) - 2 }]} pointerEvents="none" />
        ) : null}
        <View accessibilityLabel="Trim start" accessibilityRole="adjustable" style={[styles.handle, styles.handleLeft, { left: startX }]} hitSlop={{ top: 14, bottom: 14, left: 18, right: 10 }} {...left.panHandlers}>
          <View style={styles.grip} />
        </View>
        <View accessibilityLabel="Trim end" accessibilityRole="adjustable" style={[styles.handle, styles.handleRight, { left: HANDLE + endX }]} hitSlop={{ top: 14, bottom: 14, left: 10, right: 18 }} {...right.panHandlers}>
          <View style={styles.grip} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: Brand.text, fontSize: 16, fontWeight: '600', textAlign: 'center', marginBottom: 10 },
  strip: { justifyContent: 'center' },
  tiles: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden', backgroundColor: '#1A1A1D' },
  tile: { flex: 1, backgroundColor: '#26262A' },
  tilePicture: { width: '100%', height: '100%' },
  dim: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
  frame: { position: 'absolute', top: 0, bottom: 0, borderTopWidth: 3, borderBottomWidth: 3, borderColor: Brand.saffron },
  handle: { position: 'absolute', top: 0, bottom: 0, width: HANDLE, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  handleLeft: { borderTopLeftRadius: 8, borderBottomLeftRadius: 8 },
  handleRight: { borderTopRightRadius: 8, borderBottomRightRadius: 8 },
  playhead: { position: 'absolute', top: -4, bottom: -4, width: 4, borderRadius: 2, backgroundColor: Brand.text },
  body: { position: 'absolute', top: 0, bottom: 0 },
  grip: { width: 3, height: 22, borderRadius: 2, backgroundColor: Brand.onSaffron },
});
