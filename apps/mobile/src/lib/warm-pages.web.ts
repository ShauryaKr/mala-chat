// On the website each page's code is a separate file, downloaded when the page is first opened. Once Home is up, the
// others are downloaded quietly one after another, the ones people open most first, so they open without a wait.
const PAGES: (() => Promise<unknown>)[] = [
  () => import('@/app/notifications'),
  () => import('@/app/(tabs)/chats'),
  () => import('@/app/chat/[id]'),
  () => import('@/app/(tabs)/reels'),
  () => import('@/app/(tabs)/profile'),
  () => import('@/app/person/[id]'),
  () => import('@/app/(tabs)/search'),
  () => import('@/app/(tabs)/communities'),
  () => import('@/app/stories/[user]'),
  () => import('@/app/story/[id]'),
  () => import('@/app/reel/[id]'),
  () => import('@/app/post/[id]'),
  () => import('@/app/create'),
  () => import('@/app/settings'),
  () => import('@/app/follow-list/[id]'),
  () => import('@/app/follow-requests'),
  () => import('@/app/saved'),
  () => import('@/app/chat-info/[id]'),
  () => import('@/app/edit-profile'),
  () => import('@/app/community/[id]'),
  () => import('@/app/group/[id]'),
];
const START_AFTER_MS = 1200;
let next = 0;
let on = false;

/** Starts, or goes on, downloading. Returns how to stop. */
export function warmPages(): (() => void) | undefined {
  // Someone who asked their browser to save data gets each page only when they open it.
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return undefined;
  on = true;
  const go = async () => {
    while (on && next < PAGES.length) {
      try {
        await PAGES[next]();
      } catch {
        // No internet just now: the page is downloaded when it is opened, as before.
      }
      next++;
    }
  };
  const timer = setTimeout(go, START_AFTER_MS);
  return () => {
    on = false;
    clearTimeout(timer);
  };
}
