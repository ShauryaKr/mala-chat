import { useEffect, useRef, useState } from 'react';
import { Image, PanResponder, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { clock, moveEnd, moveStart, type Range } from '@/lib/trim-math';

const HANDLE = 16;
const HEIGHT = 56;
const TILES = 10;

/**
 * The strip of pictures along a video with a handle at each end. Drag the handles to choose the part to send.
 * `frames` are little pictures that arrive one by one; the strip works before they do.
 */
export function TrimStrip({ frames, total, range, maxSpan, width, onChange }: {
  frames: (string | undefined)[];
  total: number;
  range: Range;
  maxSpan: number;
  width: number;
  onChange: (range: Range) => void;
}) {
  const track = width - HANDLE * 2;
  const live = useRef({ range, total, maxSpan, track, onChange });
  live.current = { range, total, maxSpan, track, onChange };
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
      },
      onPanResponderMove: (_, gesture) => {
        const { total: all, maxSpan: span, track: pixels, onChange: change } = live.current;
        if (pixels <= 0 || all <= 0) return;
        const shift = (gesture.dx / pixels) * all;
        const base = from.current;
        change(side === 'start' ? moveStart(base, base.start + shift, all, span) : moveEnd(base, base.end + shift, all, span));
      },
      onPanResponderRelease: () => setDragging(false),
      onPanResponderTerminate: () => setDragging(false),
    });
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
  label: { color: Brand.white, fontSize: 16, fontWeight: '600', textAlign: 'center', marginBottom: 10 },
  strip: { justifyContent: 'center' },
  tiles: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden', backgroundColor: '#1A1A1D' },
  tile: { flex: 1, backgroundColor: '#26262A' },
  tilePicture: { width: '100%', height: '100%' },
  dim: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
  frame: { position: 'absolute', top: 0, bottom: 0, borderTopWidth: 3, borderBottomWidth: 3, borderColor: Brand.saffron },
  handle: { position: 'absolute', top: 0, bottom: 0, width: HANDLE, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  handleLeft: { borderTopLeftRadius: 8, borderBottomLeftRadius: 8 },
  handleRight: { borderTopRightRadius: 8, borderBottomRightRadius: 8 },
  grip: { width: 3, height: 22, borderRadius: 2, backgroundColor: Brand.onSaffron },
});
