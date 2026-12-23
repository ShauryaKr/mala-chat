import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { ChatView } from '@/components/chat-view';

/** The full-page chat. The chat itself lives in ChatView, which the website's mini chat windows use too. */
export default function Chat() {
  const { id, name, community, group, at } = useLocalSearchParams<{ id: string; name?: string; community?: string; group?: string; at?: string }>();
  // Goes up each time the page comes back into view, so settings changed on the chat info page are picked up.
  const [visits, setVisits] = useState(0);
  useFocusEffect(useCallback(() => setVisits((n) => n + 1), []));
  return <ChatView key={id} id={id} name={name} community={community} group={group} at={at} visits={visits} />;
}
