import { Image } from 'expo-image';
import { useEffect, useState, type ComponentRef, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { PageRing } from '@/components/glass-ring';
import { activeTheme, Brand, type ThemeName } from '@/constants/brand';
import { pageWaiting, pictureReady } from '@/lib/boot';
import { useDesktop } from '@/lib/layout';

type Picture = { tall: number; wide: number };
export const PICTURES: Partial<Record<ThemeName, Picture>> = {
  waves: { tall: require('../../assets/images/theme-waves.jpg'), wide: require('../../assets/images/theme-waves-wide.jpg') },
  beach: { tall: require('../../assets/images/theme-beach.jpg'), wide: require('../../assets/images/theme-beach-wide.jpg') },
  doodle: { tall: require('../../assets/images/theme-doodle.jpg'), wide: require('../../assets/images/theme-doodle-wide.jpg') },
  moon: { tall: require('../../assets/images/theme-moon.jpg'), wide: require('../../assets/images/theme-moon-wide.jpg') },
};

/**
 * On the website each page's code is downloaded when it is first opened, and until then the router shows nothing at
 * all. This notices whether the page has put anything on the screen yet.
 */
function useArrived() {
  const [arrived, setArrived] = useState(Platform.OS !== 'web');
  const [node, setNode] = useState<ComponentRef<typeof View> | null>(null);
  useEffect(() => {
    if (arrived || !node) return;
    const box = node as unknown as HTMLElement;
    pageWaiting(1);
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      pageWaiting(-1);
    };
    const look = () => {
      // The box for swiping between pages is there from the start: it is what's inside it that counts.
      if (!(box.querySelector(':scope > [data-testid="tab-swipe"]') ?? box).childElementCount) return;
      watcher.disconnect();
      end();
      setArrived(true);
    };
    const watcher = new MutationObserver(look);
    watcher.observe(box, { childList: true, subtree: true });
    look();
    return () => {
      watcher.disconnect();
      end();
    };
  }, [arrived, node]);
  return { arrived, setNode };
}

/** The look's picture (or plain colour) behind a page. Every page sits on its own, in the same place, so it seems to stand still. */
export function Backdrop({ children }: { children: ReactNode }) {
  const desktop = useDesktop();
  const name = activeTheme();
  const picture = PICTURES[name];
  const { arrived, setNode } = useArrived();
  return (
    <View style={{ flex: 1, backgroundColor: Brand.base }}>
      {picture ? <Image source={desktop ? picture.wide : picture.tall} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} pointerEvents="none" accessible={false} onLoad={() => pictureReady(name)} onError={() => pictureReady(name)} /> : null}
      {arrived ? null : <PageRing />}
      <View ref={setNode} style={styles.page}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
