import 'expo-sqlite/localStorage/install';

import { DarkTheme, DefaultTheme, ThemeProvider, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Fragment, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Appearance, Platform, useColorScheme } from 'react-native';

import { activateTheme, Brand, palettes, THEMES, type ThemeName } from '@/constants/brand';

/** What the person picked: one of the six looks, or "system" = Dark or Light, whichever the phone or computer uses. */
export type ThemeChoice = ThemeName | 'system';
const KEY = 'mala-theme';
const listeners = new Set<() => void>();

export const isChoice = (value: unknown): value is ThemeChoice => value === 'system' || THEMES.includes(value as ThemeName);
const resolve = (choice: ThemeChoice, scheme: string | null | undefined): ThemeName => (choice === 'system' ? (scheme === 'light' ? 'light' : 'dark') : choice);

// Kept on this phone or browser too, so the right look is there from the first moment, before signing in.
let picked: ThemeChoice = 'system';
try {
  const saved = localStorage.getItem(KEY);
  if (isChoice(saved)) picked = saved;
} catch {
  // Storage is blocked: start with the system's look.
}
activateTheme(resolve(picked, Appearance.getColorScheme()));

export function chooseTheme(choice: ThemeChoice) {
  if (choice === picked) return;
  picked = choice;
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Not kept for next time.
  }
  listeners.forEach((listener) => listener());
}

// A message about the last change. Kept here because the page that asked is drawn again when the look changes.
let note = '';
export function setThemeNote(text: string) {
  note = text;
  listeners.forEach((listener) => listener());
}

export function useThemeNote() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => note,
    () => note,
  );
}

export function useThemeChoice() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => picked,
    () => picked,
  );
}

/**
 * Puts the chosen look on everything inside. A change draws all pages again from scratch (the page you are on stays
 * open). During a call it waits until the call is over, because drawing the call page again would drop the call.
 */
export function ThemeRoot({ children }: { children: ReactNode }) {
  const choice = useThemeChoice();
  const scheme = useColorScheme();
  const calling = usePathname().startsWith('/call/');
  const wanted = resolve(choice, scheme);
  const shown = useRef(wanted);
  // eslint-disable-next-line react-hooks/refs
  if (!calling) shown.current = wanted;
  // eslint-disable-next-line react-hooks/refs
  const name = shown.current;
  activateTheme(name);
  const look = palettes[name];
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.body.style.backgroundColor = look.base;
    // The loading cover, if it is still there, takes the look's colour too.
    document.documentElement.style.setProperty('--mala-base', look.base);
    document.documentElement.style.colorScheme = look.scheme;
  }, [look]);
  const base = look.scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, primary: Brand.accent, background: look.base, card: look.base, text: look.text } }}>
      <StatusBar style={look.scheme === 'dark' ? 'light' : 'dark'} />
      <Fragment key={name}>{children}</Fragment>
    </ThemeProvider>
  );
}
