import 'expo-sqlite/localStorage/install';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Chats you left that follow you to other pages as floating bubbles, and open as a small glass window. On the website
 * they are kept for the browser tab, on the phone until you remove them, and separately for each account.
 */
export type MiniChat = {
  id: string;
  name: string;
  community?: string;
  group?: string;
  open: boolean;
  /** Where the bubble was put: which edge, and how far down (0 to 1). Not set until it has a place. */
  right?: boolean;
  y?: number;
};
type Chat = Pick<MiniChat, 'id' | 'name' | 'community' | 'group'>;
/** At most this many follow you; the oldest one drops off. */
export const MAX_MINI = 5;
const NONE: MiniChat[] = [];

let owner = '';
let list: MiniChat[] = NONE;
/** The chat whose full page is open (or was, until its info pages are left too). */
let current: Chat | undefined;
const listeners = new Set<() => void>();
const key = () => `mala-mini-chats-${owner}`;
const store = () => (Platform.OS === 'web' ? sessionStorage : localStorage);

/** The Chat bubbles switch in Settings. It is on until someone turns it off, and is remembered on this device. */
const SWITCH = 'mala-chat-bubbles';
const readSwitch = () => {
  try {
    return localStorage.getItem(SWITCH) !== 'off';
  } catch {
    return true;
  }
};
let bubblesOn = readSwitch();

function set(next: MiniChat[]) {
  list = next;
  try {
    store().setItem(key(), JSON.stringify(list));
  } catch {
    // Not kept for next time.
  }
  listeners.forEach((listener) => listener());
}

export function useMiniChats() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => list,
    () => NONE,
  );
}

export function useBubblesOn() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => bubblesOn,
    () => true,
  );
}

/** Turning it off also takes away the ones that are following you now. */
function applySwitch(on: boolean) {
  bubblesOn = on;
  set(on ? list : NONE);
}
export function setBubblesOn(on: boolean) {
  try {
    localStorage.setItem(SWITCH, on ? 'on' : 'off');
  } catch {
    // Kept until the app is closed.
  }
  applySwitch(on);
}
// Changed in another browser tab.
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === SWITCH) applySwitch(readSwitch());
  });
}

export function loadMiniChats(user: string) {
  if (owner === user) return;
  owner = user;
  current = undefined;
  let saved: MiniChat[] = [];
  try {
    const found = JSON.parse(store().getItem(key()) ?? '[]');
    if (Array.isArray(found)) saved = found.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string').slice(0, MAX_MINI);
  } catch {
    // Start with none.
  }
  if (!bubblesOn) saved = [];
  // The phone app starts with bubbles only, never with a window over the page.
  set(Platform.OS === 'web' ? saved : saved.map((c) => ({ ...c, open: false })));
}

/** Opens the small window. The newest one is first. `only` closes the others (on a phone there is room for one). */
export function openMini(id: string, only?: boolean) {
  const chat = list.find((c) => c.id === id);
  if (chat) set([{ ...chat, open: true }, ...list.filter((c) => c.id !== id).map((c) => (only && c.open ? { ...c, open: false } : c))]);
}
export const minimiseMini = (id: string) => set(list.map((c) => (c.id === id ? { ...c, open: false } : c)));
export function closeMini(id: string) {
  if (current?.id === id) current = undefined;
  if (list.some((c) => c.id === id)) set(list.filter((c) => c.id !== id));
}
/** Remembers where bubbles were put. */
export const placeMini = (ids: string[], right: boolean, y: number) => set(list.map((c) => (ids.includes(c.id) ? { ...c, right, y } : c)));

/**
 * Called whenever the page changes. `chat` is set when the new page is a chat. Leaving a chat makes it follow you: as a
 * window where there is room (`roomy`, the website on a computer), otherwise as a bubble. When you went on to another
 * chat it is always a bubble, so nothing covers the chat you are reading.
 */
export function pageChanged(path: string, chat: Chat | undefined, roomy: boolean) {
  const left = current && !path.includes(current.id) ? current : undefined;
  if (left || !current || chat) current = chat;
  let next = list;
  if (left && bubblesOn) {
    const before = next.find((c) => c.id === left.id);
    next = [{ ...before, ...left, open: roomy && !chat }, ...next.filter((c) => c.id !== left.id)].slice(0, MAX_MINI);
  }
  if (chat && next.some((c) => c.open)) next = next.map((c) => (c.open ? { ...c, open: false } : c));
  if (next !== list) set(next);
}
