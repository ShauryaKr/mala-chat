import { useSyncExternalStore } from 'react';

/**
 * The website's mini chats: chats you left that follow you to other pages, as a small window (open) or a rounded
 * square (minimised). Kept for the browser tab, so they survive a refresh, and separately for each account.
 */
export type MiniChat = { id: string; name: string; community?: string; group?: string; open: boolean };
const MAX = 8;
const NONE: MiniChat[] = [];

let owner = '';
let list: MiniChat[] = NONE;
/** The chat whose full page is open (or was, until its info pages are left too). */
let current: Omit<MiniChat, 'open'> | undefined;
const listeners = new Set<() => void>();
const key = () => `mala-mini-chats-${owner}`;

function set(next: MiniChat[]) {
  list = next;
  try {
    sessionStorage.setItem(key(), JSON.stringify(list));
  } catch {
    // Not kept across a refresh.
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

export function loadMiniChats(user: string) {
  if (owner === user) return;
  owner = user;
  current = undefined;
  let saved: MiniChat[] = [];
  try {
    const found = JSON.parse(sessionStorage.getItem(key()) ?? '[]');
    if (Array.isArray(found)) saved = found.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string').slice(0, MAX);
  } catch {
    // Start with none.
  }
  set(saved);
}

/** Shows the small window. The newest one is first. */
export function openMini(id: string) {
  const chat = list.find((c) => c.id === id);
  if (chat) set([{ ...chat, open: true }, ...list.filter((c) => c.id !== id)]);
}
export const minimiseMini = (id: string) => set(list.map((c) => (c.id === id ? { ...c, open: false } : c)));
export function closeMini(id: string) {
  if (current?.id === id) current = undefined;
  if (list.some((c) => c.id === id)) set(list.filter((c) => c.id !== id));
}

/**
 * Called whenever the page changes. `chat` is set when the new page is a chat. Leaving a chat turns it into a mini
 * window, or into a square when you went on to another chat, so nothing covers the chat you are reading.
 */
export function pageChanged(path: string, chat?: Omit<MiniChat, 'open'>) {
  const left = current && !path.includes(current.id) ? current : undefined;
  if (left || !current) current = chat;
  else if (chat) current = chat;
  let next = list;
  if (left) next = [{ ...left, open: !chat }, ...next.filter((c) => c.id !== left.id)].slice(0, MAX);
  if (chat && next.some((c) => c.open)) next = next.map((c) => (c.open ? { ...c, open: false } : c));
  if (next !== list) set(next);
}
