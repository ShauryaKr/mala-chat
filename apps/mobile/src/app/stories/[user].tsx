import { useLocalSearchParams } from 'expo-router';

import { StoryViewer } from '@/components/story-viewer';

/** Someone's stories, then those of the next person in the row on Home. */
export default function Stories() {
  const { user } = useLocalSearchParams<{ user: string }>();
  return <StoryViewer key={user} user={user} />;
}
