import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import '@/lib/supabase';

// The last thing each page showed, kept on this device, so the page opens at once and is then updated quietly.
//
// Everything belongs to the person who is signed in and is erased when they sign out, or when someone else signs in.
// On the website it is in the browser's own storage, on phones in the app's own database.
const START = 'mala-copy:';
const INDEX = 'mala-copies';
/** Raise this when what is saved changes shape: older copies are then ignored and erased. */
const VERSION = 1;
/** Browsers give a website about 5 million characters in all. The oldest copies go first. */
const MOST = 2_500_000;
const LARGEST = 400_000;
const LONGEST_MS = 14 * 24 * 3600_000;
const WRITE_AFTER_MS = 500;

type Index = { version: number; owner: string; copies: Record<string, { at: number; size: number }> };
let index: Index | undefined;
const waiting = new Map<string, unknown>();
let timer: ReturnType<typeof setTimeout> | undefined;

function readIndex(): Index | undefined {
  if (index) return index;
  try {
    const found = JSON.parse(localStorage.getItem(INDEX) ?? 'null') as Index | null;
    if (found && found.version === VERSION && found.owner && found.copies) index = found;
    else if (found) erase(found);
  } catch {
    // Storage is blocked, or not ours: pages simply load as if for the first time.
  }
  return index;
}
function erase(old: Index) {
  try {
    for (const name of Object.keys(old.copies ?? {})) localStorage.removeItem(START + name);
    localStorage.removeItem(INDEX);
  } catch {
    // Nothing more can be done.
  }
}

/** Signed out: nothing of this person stays on the device. */
export function eraseCopies() {
  clearTimeout(timer);
  timer = undefined;
  waiting.clear();
  const old = readIndex();
  index = undefined;
  if (old) erase(old);
}

/** Says whose copies these are. Anyone else's are erased first. */
export function copiesBelongTo(owner: string) {
  const now = readIndex();
  if (now?.owner === owner) return;
  eraseCopies();
  index = { version: VERSION, owner, copies: {} };
}

/** What was saved under this name for the person who is signed in. */
export function readCopy<T>(name: string): T | undefined {
  if (waiting.has(name)) return waiting.get(name) as T;
  const saved = readIndex()?.copies[name];
  if (!saved || Date.now() - saved.at > LONGEST_MS) return undefined;
  try {
    const text = localStorage.getItem(START + name);
    return text ? (JSON.parse(text) as T) : undefined;
  } catch {
    return undefined;
  }
}
/** When it was saved, or 0. */
export const copyTime = (name: string) => (waiting.has(name) ? Date.now() : (readIndex()?.copies[name]?.at ?? 0));

function drop(now: Index, name: string) {
  delete now.copies[name];
  localStorage.removeItem(START + name);
}
function writeAll() {
  timer = undefined;
  const now = readIndex();
  const all = [...waiting];
  waiting.clear();
  if (!now) return;
  try {
    for (const [name, value] of all) {
      const text = value === undefined ? '' : JSON.stringify(value);
      if (!text || text.length > LARGEST) {
        drop(now, name);
        continue;
      }
      now.copies[name] = { at: Date.now(), size: text.length };
      let total = Object.values(now.copies).reduce((sum, copy) => sum + copy.size, 0);
      const oldest = Object.entries(now.copies).sort((a, b) => a[1].at - b[1].at);
      while (total > MOST && oldest.length > 1) {
        const [gone, copy] = oldest.shift()!;
        drop(now, gone);
        total -= copy.size;
      }
      try {
        localStorage.setItem(START + name, text);
      } catch {
        drop(now, name);
      }
    }
    localStorage.setItem(INDEX, JSON.stringify(now));
  } catch {
    // Not remembered this time.
  }
}
/** Saves what a page shows. Written a moment later, several together, so it never slows down what you are doing. */
export function saveCopy(name: string, value: unknown) {
  if (!readIndex()) return;
  waiting.set(name, value);
  timer ??= setTimeout(writeAll, WRITE_AFTER_MS);
}

// Closing the page or leaving the app: what is waiting is written now.
const writeNow = () => {
  if (!waiting.size) return;
  clearTimeout(timer);
  writeAll();
};
if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('pagehide', writeNow);
else if (Platform.OS !== 'web') AppState.addEventListener('change', (state) => state !== 'active' && writeNow());

/** Forgets every copy whose name starts like this. */
export function dropCopies(start: string) {
  for (const name of waiting.keys()) if (name.startsWith(start)) waiting.delete(name);
  const now = readIndex();
  if (!now) return;
  try {
    for (const name of Object.keys(now.copies)) if (name.startsWith(start)) drop(now, name);
    localStorage.setItem(INDEX, JSON.stringify(now));
  } catch {
    // Not remembered this time.
  }
}

type Next<T> = T | undefined | ((old: T | undefined) => T | undefined);
/** Like useState, but it starts with the last copy saved under this name, and saves every new value. */
export function useCopy<T>(name: string): [T | undefined, (next: Next<T>) => void] {
  const [state, setState] = useState(() => ({ name, value: readCopy<T>(name), changed: false }));
  let now = state;
  if (state.name !== name) {
    now = { name, value: readCopy<T>(name), changed: false };
    setState(now);
  }
  useEffect(() => {
    if (state.changed) saveCopy(state.name, state.value);
  }, [state]);
  const set = useCallback((next: Next<T>) => setState((old) => {
    const value = typeof next === 'function' ? (next as (old: T | undefined) => T | undefined)(old.value) : next;
    return value === old.value ? old : { name: old.name, value, changed: true };
  }), []);
  return [now.value, set];
}
