import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ReelFeed } from '@/components/reel-feed';

/** Height of the floating bar. */
const BAR = 58;

export default function Reels() {
  const insets = useSafeAreaInsets();
  return <ReelFeed bar={Math.max(insets.bottom, 12) + BAR} />;
}
