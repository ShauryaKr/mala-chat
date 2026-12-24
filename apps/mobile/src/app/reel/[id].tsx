import { useLocalSearchParams } from 'expo-router';

import { ReelFeed } from '@/components/reel-feed';

/** One reel, opened from Home or a profile. Swiping up goes on with the reels of the Reels page. */
export default function ReelPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ReelFeed key={id} start={id} />;
}
