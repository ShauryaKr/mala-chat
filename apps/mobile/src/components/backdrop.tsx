import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { activeTheme, Brand, type ThemeName } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';

type Picture = { tall: number; wide: number };
export const PICTURES: Partial<Record<ThemeName, Picture>> = {
  waves: { tall: require('../../assets/images/theme-waves.jpg'), wide: require('../../assets/images/theme-waves-wide.jpg') },
  beach: { tall: require('../../assets/images/theme-beach.jpg'), wide: require('../../assets/images/theme-beach-wide.jpg') },
  doodle: { tall: require('../../assets/images/theme-doodle.jpg'), wide: require('../../assets/images/theme-doodle-wide.jpg') },
  moon: { tall: require('../../assets/images/theme-moon.jpg'), wide: require('../../assets/images/theme-moon-wide.jpg') },
};

/** The look's picture (or plain colour) behind a page. Every page sits on its own, in the same place, so it seems to stand still. */
export function Backdrop({ children, small }: { children: ReactNode; small?: boolean }) {
  const desktop = useDesktop();
  const picture = PICTURES[activeTheme()];
  return (
    <View style={{ flex: 1, backgroundColor: Brand.base }}>
      {picture ? <Image source={desktop && !small ? picture.wide : picture.tall} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} pointerEvents="none" accessible={false} /> : null}
      {children}
    </View>
  );
}
