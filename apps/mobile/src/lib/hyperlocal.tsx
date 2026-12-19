import { requireOptionalNativeModule } from 'expo';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/** Where the phone is, as far as Mala.chat cares: the neighbourhood, never the coordinates. */
export type Here = {
  locality_id: string;
  name: string;
  city: string;
  /** The neighbourhood community, once someone has created it by joining. */
  conversation_id: string | null;
  members: number;
  joined: boolean;
  /** Been around here for 6 hours or more and not joined yet. */
  suggest: boolean;
  /** When the community removes you (15 days after joining), or null if you have not joined. */
  leaves_at: string | null;
};

export const HYPERLOCAL_DAYS = 15;

/** "Leaves in 3 days", "Leaves today" or "" when not joined. */
export function leavesText(leavesAt: string | null | undefined) {
  if (!leavesAt) return '';
  const days = Math.ceil((Date.parse(leavesAt) - Date.now()) / 86400000);
  return days <= 0 ? 'Leaves today' : `Leaves in ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** What the person agreed to in our own popup, before the phone's own permission prompt. */
export type Consent = 'always' | 'while';
const CONSENT_KEY = 'mala-location-consent';
export function getConsent(): Consent | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    return value === 'always' || value === 'while' ? value : null;
  } catch {
    return null;
  }
}
export function setConsent(value: Consent) {
  try {
    localStorage.setItem(CONSENT_KEY, value);
  } catch {
    // Not being able to remember the choice only means we ask again.
  }
}

export type HyperlocalState = 'idle' | 'checking' | 'denied' | 'unavailable' | 'error';

type Hyperlocal = {
  /** undefined: not checked yet. null: outside every neighbourhood we cover. */
  here: Here | null | undefined;
  state: HyperlocalState;
  message: string;
  /** Find the neighbourhood. `ask` shows the location permission prompt if needed. */
  check: (options?: { ask?: boolean; force?: boolean }) => Promise<void>;
  /** Join the neighbourhood you are in. Returns the community's id. */
  join: () => Promise<string>;
  /** Stop suggesting this neighbourhood for a week. */
  dismiss: () => Promise<void>;
};

type Location = typeof import('expo-location');
type Fix = { lat: number; lng: number; at: number };

const CHECK_EVERY_MS = 10 * 60 * 1000;
const FIX_FRESH_MS = 5 * 60 * 1000;
const READ_TIMEOUT_MS = 20 * 1000;

/** The location module, or null in an older app build that was made without it. */
function loadLocation(): Location | null {
  try {
    if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoLocation')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-location') as Location;
  } catch {
    return null;
  }
}

export const locationAvailable = () => !!loadLocation();

async function readPosition(L: Location, fresh: boolean): Promise<Fix> {
  if (!fresh) {
    const last = await L.getLastKnownPositionAsync({ maxAge: 30 * 60 * 1000, requiredAccuracy: 2000 }).catch(() => null);
    if (last) return { lat: last.coords.latitude, lng: last.coords.longitude, at: Date.now() };
  }
  const now = await Promise.race([
    L.getCurrentPositionAsync({ accuracy: L.Accuracy.Balanced }),
    new Promise<never>((_, stop) => setTimeout(() => stop(new Error('Could not find your location. Try again outside or near a window.')), READ_TIMEOUT_MS)),
  ]);
  return { lat: now.coords.latitude, lng: now.coords.longitude, at: Date.now() };
}

/** What went wrong, in plain words. Browsers reject with a plain object that has a numeric code. */
function explain(problem: unknown): { denied: boolean; text: string } {
  const code = (problem as { code?: unknown } | null)?.code;
  if (code === 1) return { denied: true, text: '' };
  if (code === 2)
    return {
      denied: false,
      text:
        Platform.OS === 'web'
          ? 'Your computer could not work out where it is. On a Mac, open System Settings, Privacy & Security, Location Services, and turn on your browser. Also check that Wi-Fi is on, then try again.'
          : 'Your phone could not work out where it is. Turn on Location in its settings, go near a window, and try again.',
    };
  if (code === 3) return { denied: false, text: 'Finding your location took too long. Try again.' };
  return { denied: false, text: problem instanceof Error ? problem.message : 'Could not find your location. Try again.' };
}

const HyperlocalContext = createContext<Hyperlocal>({
  here: undefined,
  state: 'idle',
  message: '',
  check: async () => {},
  join: async () => '',
  dismiss: async () => {},
});
export const useHyperlocal = () => useContext(HyperlocalContext);

/**
 * Notices which neighbourhood you are in, when location is already allowed (it never asks
 * by itself). Checking is also what keeps you in a neighbourhood community: 7 days away and
 * the server removes you. The position stays in memory and is never saved on the phone.
 */
export function HyperlocalProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [here, setHere] = useState<Here | null | undefined>(undefined);
  const [state, setState] = useState<HyperlocalState>('idle');
  const [message, setMessage] = useState('');
  const fix = useRef<Fix>(undefined);
  const lastCheck = useRef(0);
  const running = useRef(false);

  const check = useCallback(async ({ ask = false, force = false }: { ask?: boolean; force?: boolean } = {}) => {
    if (running.current) return;
    if (!force && Date.now() - lastCheck.current < CHECK_EVERY_MS) return;
    const L = loadLocation();
    if (!L) {
      if (ask) setState('unavailable');
      return;
    }
    running.current = true;
    try {
      let permission = await L.getForegroundPermissionsAsync();
      if (!permission.granted && ask) permission = await L.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        // On the web, "granted" without a position means the device itself could not find one.
        if (ask && permission.status === 'granted') throw explain({ code: 2 });
        if (ask) setState('denied');
        return;
      }
      setState('checking');
      setMessage('');
      const position = await readPosition(L, ask || force);
      fix.current = position;
      const { data, error } = await supabase.rpc('hyperlocal_detect', { p_lat: position.lat, p_lng: position.lng });
      if (error) throw new Error(error.message);
      lastCheck.current = Date.now();
      setHere(((data as Here[] | null) ?? [])[0] ?? null);
      setState('idle');
    } catch (problem) {
      if (problem && typeof problem === 'object' && 'text' in problem && 'denied' in problem) {
        setMessage((problem as { text: string }).text);
        setState('error');
      } else {
        const why = explain(problem);
        setMessage(why.text);
        setState(why.denied ? 'denied' : 'error');
      }
    } finally {
      running.current = false;
    }
  }, []);

  const join = useCallback(async () => {
    const L = loadLocation();
    if (!L) throw new Error('Update the app to use Hyperlocal.');
    let position = fix.current;
    if (!position || Date.now() - position.at > FIX_FRESH_MS) {
      try {
        position = await readPosition(L, true);
      } catch (problem) {
        throw new Error(explain(problem).text || 'Location is off for Mala.chat. Allow it and try again.');
      }
      fix.current = position;
    }
    const { data, error } = await supabase.rpc('hyperlocal_join', { p_lat: position.lat, p_lng: position.lng });
    if (error) throw new Error(error.message);
    const id = data as string;
    setHere((current) =>
      current && {
        ...current,
        conversation_id: id,
        joined: true,
        suggest: false,
        members: current.joined ? current.members : current.members + 1,
        leaves_at: new Date(Date.now() + HYPERLOCAL_DAYS * 86400000).toISOString(),
      },
    );
    return id;
  }, []);

  const dismiss = useCallback(async () => {
    const id = here?.locality_id;
    if (!id) return;
    setHere((current) => current && { ...current, suggest: false });
    await supabase.rpc('hyperlocal_dismiss', { p_locality: id });
  }, [here?.locality_id]);

  useEffect(() => {
    if (!enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHere(undefined);
      setState('idle');
      lastCheck.current = 0;
      fix.current = undefined;
      return;
    }
    check();
    const watch = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => watch.remove();
  }, [enabled, check]);

  return <HyperlocalContext.Provider value={{ here, state, message, check, join, dismiss }}>{children}</HyperlocalContext.Provider>;
}
