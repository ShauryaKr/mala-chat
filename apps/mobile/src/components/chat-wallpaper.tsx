import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import { useDesktop } from '@/lib/layout';

const TALL = require('../../assets/images/chat-wallpaper.jpg');
const WIDE = require('../../assets/images/chat-wallpaper-wide.jpg');

/** The green layered picture behind every chat. The rest of the app keeps its black look. */
export function ChatWallpaper({ mini }: { mini?: boolean }) {
  const desktop = useDesktop();
  return <Image source={desktop && !mini ? WIDE : TALL} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} pointerEvents="none" accessible={false} />;
}
