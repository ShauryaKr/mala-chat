import Ionicons from '@expo/vector-icons/Ionicons';
import * as Font from 'expo-font';
import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { WORDMARK } from '@/constants/wordmark';
import { activeTheme, Brand, type ThemeName } from '@/constants/brand';

/**
 * Knows when the app is really ready to be seen: something to show has been drawn, no page is still downloading, and
 * the icons and the look's picture are there. Until then the glass ring covers everything.
 */
const LONGEST_MS = 10_000;
let shown = false;
let waiting = 0;
let icons = false;
let done = false;
const pictures = new Set<ThemeName>();
const listeners = new Set<() => void>();
let quiet: ReturnType<typeof setTimeout> | undefined;

function finish() {
  if (done) return;
  done = true;
  clearTimeout(quiet);
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const cover = document.getElementById('mala-load');
    cover?.classList.add('gone');
    setTimeout(() => cover?.remove(), 500);
  }
  listeners.forEach((listener) => listener());
}

function check() {
  if (done) return;
  clearTimeout(quiet);
  if (!shown || waiting > 0 || !icons || (Brand.picture && !pictures.has(activeTheme()))) return;
  // One page can bring in another, so make sure it stays complete for a moment.
  quiet = setTimeout(finish, 160);
}

Promise.all([Ionicons.loadFont(), Font.loadAsync({ [WORDMARK]: require('../../assets/fonts/mala-wordmark.ttf') })]).then(
  () => undefined,
  () => undefined,
).then(() => {
  icons = true;
  check();
});

export const pictureReady = (name: ThemeName) => {
  pictures.add(name);
  check();
};
/** A page started (+1) or finished (-1) downloading. */
export const pageWaiting = (by: 1 | -1) => {
  waiting += by;
  check();
};

/** Put in whatever the person should see first: the app itself, or a sign-in or error page that comes before it. */
export function Shown() {
  useEffect(() => {
    shown = true;
    check();
    // A slow picture or icon must never keep anyone out.
    const enough = setTimeout(finish, LONGEST_MS);
    return () => clearTimeout(enough);
  }, []);
  return null;
}

export function useBooted() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => done,
    () => done,
  );
}
