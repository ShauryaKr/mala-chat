import { useLocalSearchParams } from 'expo-router';

import { StoryViewer } from '@/components/story-viewer';

/** One story: sent to a chat, or one that mentions me. */
export default function OneStory() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <StoryViewer key={id} one={id} />;
}
