import { createElement, useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { useBooted } from '@/lib/boot';

const BEADS = [1, 0.86, 0.72, 0.58, 0.45, 0.33, 0.22];

/** The loading ring: a glass ring with saffron light running around it. The website draws it with the styles in public/index.html. */
export function GlassRing({ size = 104 }: { size?: number }) {
  if (Platform.OS === 'web') {
    return createElement('i', { className: 'mala-ring', role: 'progressbar', 'aria-label': 'Loading', style: { '--s': `${size}px` } }, createElement('b'), createElement('span'));
  }
  return <PhoneRing size={size} />;
}

function PhoneRing({ size }: { size: number }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 1250, easing: Easing.bezier(0.45, 0.2, 0.55, 0.8), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [turn]);
  const tube = size * 0.155;
  const bead = size * 0.13;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ width: size, height: size, borderRadius: size / 2, boxShadow: '0 12px 22px rgba(0,0,0,0.30)' }}>
      <View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: tube, borderColor: 'rgba(255,255,255,0.24)' }]} />
      <View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' }]} />
      <View style={{ position: 'absolute', left: tube, top: tube, right: tube, bottom: tube, borderRadius: size / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.32)' }} />
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>
        {BEADS.map((light, index) => (
          <View key={index} style={[StyleSheet.absoluteFill, { alignItems: 'center', transform: [{ rotate: `${-index * 15}deg` }] }]}>
            <View
              style={{
                width: bead * (0.62 + 0.38 * light),
                height: bead * (0.62 + 0.38 * light),
                marginTop: (tube - bead * (0.62 + 0.38 * light)) / 2,
                borderRadius: bead,
                opacity: light,
                backgroundColor: index ? Brand.saffron : '#FFC58A',
                ...(index ? {} : { boxShadow: '0 0 12px 3px rgba(255,153,51,0.75)' }),
              }}
            />
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

/** Shown in place of a page that is still downloading. Waits a moment first, so quick pages don't flash a ring. */
export function PageRing() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 220);
    return () => clearTimeout(timer);
  }, []);
  return late ? <View pointerEvents="none" style={styles.middle}><GlassRing size={64} /></View> : null;
}

/** Phone app: covers everything after the opening screen until the app is complete, then fades. The website's cover is in public/index.html. */
export function BootCover() {
  const booted = useBooted();
  const [gone, setGone] = useState(Platform.OS === 'web');
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!booted || gone) return;
    Animated.timing(fade, { toValue: 0, duration: 420, useNativeDriver: true }).start(() => setGone(true));
  }, [booted, gone, fade]);
  if (gone) return null;
  return (
    <Animated.View pointerEvents={booted ? 'none' : 'auto'} style={[styles.middle, { backgroundColor: Brand.base, opacity: fade }]}>
      <GlassRing />
    </Animated.View>
  );
}

const styles = StyleSheet.create({ middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' } });
