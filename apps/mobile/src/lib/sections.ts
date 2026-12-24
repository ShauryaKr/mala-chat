export type Section = 'index' | 'reels' | 'chats' | 'communities' | 'search' | 'profile';

/** Which of the menu items a page belongs to, so the menu can show where you are. */
export function sectionOf(path: string, community: boolean): Section | undefined {
  const first = path.split('/')[1] ?? '';
  if (['chat', 'chat-info', 'chat-media', 'chat-storage', 'chat-search', 'chat-sounds'].includes(first)) return community ? 'communities' : 'chats';
  if (['chats', 'group', 'request', 'requests'].includes(first)) return 'chats';
  if (first === 'reels') return first;
  if (['communities', 'community'].includes(first)) return 'communities';
  if (['search', 'person'].includes(first)) return 'search';
  if (['profile', 'settings', 'appearance', 'edit-profile', 'follow-list', 'saved', 'close-friends', 'restricted', 'my-reports'].includes(first)) return 'profile';
  if (['', 'notifications', 'follow-requests', 'post', 'create', 'story', 'stories'].includes(first)) return 'index';
  return undefined;
}
