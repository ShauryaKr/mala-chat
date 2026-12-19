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
