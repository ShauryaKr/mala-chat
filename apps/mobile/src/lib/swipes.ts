/** The main pages in the order of the bar. */
export const ORDER = ['index', 'reels', 'chats', 'communities', 'search', 'profile'] as const;
const PATHS: Record<(typeof ORDER)[number], string> = { index: '/', reels: '/reels', chats: '/chats', communities: '/communities', search: '/search', profile: '/profile' };

/** Where a sideways swipe goes. Right on Home opens a new post; there is nothing left of that or right of Profile. */
export function besideOf(page: string, step: 1 | -1): string | undefined {
  const at = ORDER.indexOf(page as (typeof ORDER)[number]);
  if (at < 0) return undefined;
  if (at === 0 && step === -1) return '/new-post';
  const next = ORDER[at + step];
  return next && PATHS[next];
}
/** How far, or how fast, a finger must go for it to count. */
export const FAR = 70;
export const FAST = 500;

let held = false;
/** For something you drag around inside a page, like the map: swiping there doesn't change the page. */
export const keepSwipe = {
  onTouchStart: () => {
    held = true;
  },
  onTouchEnd: () => {
    held = false;
  },
};
export const swipeHeld = () => held;
/** The finger is up. (A cancelled touch isn't enough: the phone cancels it as soon as a swipe begins.) */
export const releaseSwipe = () => {
  held = false;
};
