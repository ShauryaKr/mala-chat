import { useLocalSearchParams } from 'expo-router';

import { PostView } from '@/components/post-view';

/** One post, full screen. `n` is the photo or video it opens on. */
export default function PostPage() {
  const { id, n } = useLocalSearchParams<{ id: string; n?: string }>();
  return <PostView key={id} id={id} start={Number(n) || 0} />;
}
