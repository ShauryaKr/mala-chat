import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { StoryText } from '@/lib/stories';

/** Colours for words on a story. Only their place in this list is saved, so add new ones at the end. */
export const INKS = ['#FFFFFF', '#0B0B0D', '#FF9933', '#F02A32', '#2FBF71', '#3E8BFF', '#FFD84D', '#FF7AB8'];
/** Colours behind a story of only words, or around a photo that is shown whole. The same rule. */
export const PAPERS = ['#1B1B20', '#D71920', '#B85C00', '#17694A', '#1D4E9E', '#5B2A86', '#8A1F4B', '#0F5C66'];
const SIZES = { 1: 0.052, 2: 0.076, 3: 0.112 } as const;
/** Which ink is readable on a filled label of this colour. */
const onInk = (color: number) => ([1, 3, 5].includes(color) ? '#FFFFFF' : '#0B0B0D');

export function wordStyle(item: Pick<StoryText, 'size' | 'color' | 'style'>, width: number) {
  const size = Math.round(width * SIZES[item.size]);
  const color = INKS[item.color] ?? INKS[0];
  return {
    text: {
      fontSize: size,
      lineHeight: Math.round(size * 1.28),
      fontWeight: '800' as const,
      textAlign: 'center' as const,
      color: item.style === 1 ? onInk(item.color) : color,
      ...(item.style === 0 ? { textShadowColor: item.color === 1 ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.55)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } } : {}),
    },
    box: {
      borderRadius: Math.round(size * 0.4),
      paddingHorizontal: Math.round(size * 0.5),
      paddingVertical: Math.round(size * 0.2),
      backgroundColor: item.style === 1 ? color : item.style === 2 ? 'rgba(10,10,14,0.55)' : 'transparent',
    },
  };
}

/** The widest a text gets, as a share of the story. It breaks into the same lines wherever it is moved. */
const WIDEST = 0.88;

/** One text, with its middle at its place on the story. `children` replaces the plain words (to make them movable). */
export function StoryWord({ item, words, width, height, children }: { item: StoryText; words?: string; width: number; height: number; children?: (look: ReactNode) => ReactNode }) {
  const style = wordStyle(item, width);
  const look = <View style={style.box}><Text style={style.text}>{words ?? item.text}</Text></View>;
  return (
    <View pointerEvents="box-none" style={[styles.place, { left: (item.x - WIDEST / 2) * width, top: item.y * height, width: width * WIDEST }]}>
      {children ? children(look) : look}
    </View>
  );
}

/** What is around a photo that is shown whole: the same photo, out of focus. */
export function StoryBack({ picture, cacheKey }: { picture?: string | null; cacheKey?: string }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {picture ? <Image source={{ uri: picture, cacheKey }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={30} cachePolicy="memory-disk" /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.42)' }]} />
    </View>
  );
}
/** A soft shade so white words and buttons stay readable on a bright photo. */
export const Shade = ({ at, height }: { at: 'top' | 'bottom'; height: number }) => (
  <View pointerEvents="none" style={[styles.shade, { height, backgroundImage: `linear-gradient(${at === 'top' ? '180deg' : '0deg'}, rgba(0,0,0,0.5), rgba(0,0,0,0))` }, at === 'top' ? { top: 0 } : { bottom: 0 }]} />
);

const styles = StyleSheet.create({
  place: { position: 'absolute', alignItems: 'center', transform: [{ translateY: '-50%' }] },
  shade: { position: 'absolute', left: 0, right: 0, backgroundColor: 'transparent' },
});
