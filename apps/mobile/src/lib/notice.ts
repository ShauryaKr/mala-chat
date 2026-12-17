import { useSyncExternalStore } from 'react';

// A one-line message to show on the sign-in screen (for example, why you were signed out).
let message = '';
const listeners = new Set<() => void>();

export function setNotice(text: string) {
  message = text;
  listeners.forEach((listener) => listener());
}

export function useNotice() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => message,
    () => message,
  );
}
