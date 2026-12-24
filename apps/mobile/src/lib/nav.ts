import { router, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { useEffect } from 'react';

/**
 * The app's own memory of the pages you visited. The phone's or browser's history is lost when a page is
 * refreshed or opened from a link, and then "Back" used to land on Home. This list survives a refresh
 * (it is kept for the tab on the website), so Back still returns to the page you really came from.
 */
const KEY = 'mala-nav-trail';
const MAX = 40;
let trail: string[] = [];
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    if (Array.isArray(saved)) trail = saved.filter((item): item is string => typeof item === 'string').slice(-MAX);
  } catch {
    // No storage here: the list just lives while the app is open.
  }
}

function save() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    // Not kept across a refresh.
  }
}

/** Called whenever the page changes. Going to the page before the last one counts as going back. */
export function noteVisit(href: string) {
  load();
  if (trail[trail.length - 1] === href) return;
  if (trail[trail.length - 2] === href) trail.pop();
  else trail.push(href);
  if (trail.length > MAX) trail = trail.slice(-MAX);
  save();
}

/** Where Back goes when nothing was remembered: the natural parent of this page, never just Home. */
export function parentOf(path: string): string {
  const first = '/' + (path.split('/')[1] ?? '');
  const parents: Record<string, string> = {
    '/chat': '/chats',
    '/chat-info': '/chats',
    '/chat-media': '/chats',
    '/chat-storage': '/chats',
    '/chat-search': '/chats',
    '/chat-sounds': '/chats',
    '/call': '/chats',
    '/group': '/chats',
    '/request': '/chats',
    '/requests': '/chats',
    '/community': '/communities',
    '/person': '/search',
    '/follow-list': '/profile',
    '/edit-profile': '/profile',
    '/settings': '/profile',
    '/saved': '/profile',
    '/close-friends': '/settings',
    '/restricted': '/settings',
    '/appearance': '/settings',
    '/my-reports': '/settings',
    '/follow-requests': '/notifications',
  };
  return parents[first] ?? '/';
}

/** The Back button. Uses the normal history when there is one, then the remembered pages, then the page's parent. */
export function goBack(fallback?: string) {
  if (router.canGoBack()) return router.back();
  load();
  const here = trail[trail.length - 1];
  const before = trail[trail.length - 2];
  router.replace((before && before !== here ? before : fallback ?? parentOf((here ?? '/').split('?')[0])) as Href);
}

/** Put once in the root layout: records every page you open. Draws nothing. */
export function NavTrail() {
  const path = usePathname();
  const params = useGlobalSearchParams();
  useEffect(() => {
    const query = Object.entries(params)
      .filter(([name]) => name !== 'id' && name !== 'screen')
      .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(Array.isArray(value) ? value.join(',') : String(value))}`)
      .join('&');
    noteVisit(query ? `${path}?${query}` : path);
  }, [path, params]);
  return null;
}
