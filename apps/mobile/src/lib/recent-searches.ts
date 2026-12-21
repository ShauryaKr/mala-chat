/** The last people I opened from New chat search. Kept only on this phone or browser, per account. */
export type RecentPerson = { id: string; display_name: string; username: string | null; language: string; avatar_path: string | null };

const MAX = 10;
const key = (me: string) => `mala-recent-searches-${me}`;

export function loadRecents(me: string): RecentPerson[] {
  try {
    const list = JSON.parse(localStorage.getItem(key(me)) ?? '[]');
    return Array.isArray(list) ? (list as RecentPerson[]).filter((p) => p && typeof p.id === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function save(me: string, list: RecentPerson[]) {
  try {
    localStorage.setItem(key(me), JSON.stringify(list));
  } catch {
    // Storage full or blocked: recent searches just won't be kept.
  }
  return list;
}

/** Newest first, no duplicates, at most 10. */
export const addRecent = (me: string, person: RecentPerson) =>
  save(me, [person, ...loadRecents(me).filter((p) => p.id !== person.id)].slice(0, MAX));

export const removeRecent = (me: string, id: string) => save(me, loadRecents(me).filter((p) => p.id !== id));

export const clearRecents = (me: string) => save(me, []);

// Words I searched (pressed Enter on). Also kept only on this phone or browser, per account.
const queryKey = (me: string) => `mala-recent-queries-${me}`;

export function loadQueries(me: string): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(queryKey(me)) ?? '[]');
    return Array.isArray(list) ? (list as unknown[]).filter((q): q is string => typeof q === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function saveQueries(me: string, list: string[]) {
  try {
    localStorage.setItem(queryKey(me), JSON.stringify(list));
  } catch {
    // Storage full or blocked: recent searches just won't be kept.
  }
  return list;
}

export const addQuery = (me: string, query: string) =>
  saveQueries(me, [query, ...loadQueries(me).filter((q) => q !== query)].slice(0, MAX));

export const removeQuery = (me: string, query: string) => saveQueries(me, loadQueries(me).filter((q) => q !== query));

export const clearQueries = (me: string) => saveQueries(me, []);
