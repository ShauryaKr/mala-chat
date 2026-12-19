import { requireOptionalNativeModule } from 'expo';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { cellsToMultiPolygon, gridDisk, latLngToCell } from 'h3-js';

import { disableBackgroundChecks, enableBackgroundChecks, ensureBackgroundChecks } from '@/lib/background-location';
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

/** One community area on the map: a 3 km hexagon, or several merged until 50,000 people live in it. */
export type Area = {
  locality_id: string;
  name: string;
  city: string;
  conversation_id: string | null;
  members: number;
  joined: boolean;
  leaves_at: string | null;
  lat: number;
  lng: number;
  population: number | null;
  /** The 3 km hexagons that make up the area. */
  cells: string[];
};

export type Position = { lat: number; lng: number };

/** The 3 km hexagon (H3 size 6) that holds a position, then its 6 neighbours: what the server is asked about. */
export function cellsAround(position: Position) {
  const own = latLngToCell(position.lat, position.lng, 6);
  return [own, ...gridDisk(own, 1).filter((cell) => cell !== own)];
}

/** The outline of an area as [lat, lng] rings, ready for a map. Holes and separate pieces are kept. */
export function areaOutline(area: Pick<Area, 'cells'>): [number, number][][][] {
  try {
    return cellsToMultiPolygon(area.cells, false) as [number, number][][][];
  } catch {
    return [];
  }
}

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

const MAP_KEY = 'mala-map-hidden';
/** Whether the person chose to fold the map away to save room. Remembered on this device. */
export function getMapHidden() {
  try {
    return localStorage.getItem(MAP_KEY) === '1';
  } catch {
    return false;
  }
}
export function setMapHidden(hidden: boolean) {
  try {
    localStorage.setItem(MAP_KEY, hidden ? '1' : '0');
  } catch {
    // Not remembering only means the map is open next time.
  }
}

export type HyperlocalState = 'idle' | 'checking' | 'denied' | 'unavailable' | 'error';

type Hyperlocal = {
  /** undefined: not checked yet. null: outside every neighbourhood we cover. */
  here: Here | null | undefined;
  /** Where this phone is, kept in memory only. Used to draw the dot on the map. */
  position: Position | undefined;
  /** The community areas around you. */
  areas: Area[];
  state: HyperlocalState;
  message: string;
  /** Find the neighbourhood. `ask` shows the location permission prompt if needed. */
  check: (options?: { ask?: boolean; force?: boolean }) => Promise<void>;
  /** Join an area on the map (default: the one you are in). Returns the community's id. */
  join: (localityId?: string) => Promise<string>;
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
  position: undefined,
  areas: [],
  state: 'idle',
  message: '',
  check: async () => {},
  join: async () => '',
  dismiss: async () => {},
});
export const useHyperlocal = () => useContext(HyperlocalContext);

/**
 * Notices which neighbourhood you are in, when location is already allowed (it never asks
 * by itself). Checking also tells the server you are still in the area.
 * The position stays in memory and is never saved on the phone.
 */
export function HyperlocalProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [here, setHere] = useState<Here | null | undefined>(undefined);
  const [position, setPosition] = useState<Position>();
  const [areas, setAreas] = useState<Area[]>([]);
  const [state, setState] = useState<HyperlocalState>('idle');
  const [message, setMessage] = useState('');
  const fix = useRef<Fix>(undefined);
  const cells = useRef<string[]>([]);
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
      if (Platform.OS !== 'web') {
        // "All the time" also needs the phone's separate background permission, asked once at the refresh button.
        if (ask && getConsent() === 'always') await enableBackgroundChecks();
        else if (ask) await disableBackgroundChecks();
        else await ensureBackgroundChecks();
      }
      setState('checking');
      setMessage('');
      const position = await readPosition(L, ask || force);
      fix.current = position;
      // Only hexagon ids go to the server, never the coordinates.
      const around = cellsAround(position);
      cells.current = around;
      const [detected, nearby] = await Promise.all([
        supabase.rpc('hex_detect', { p_cells: around }),
        supabase.rpc('hex_nearby', { p_cells: around }),
      ]);
      if (detected.error) throw new Error(detected.error.message);
      if (nearby.error) throw new Error(nearby.error.message);
      lastCheck.current = Date.now();
      setPosition({ lat: position.lat, lng: position.lng });
      setAreas((nearby.data as Area[] | null) ?? []);
      setHere(((detected.data as Here[] | null) ?? [])[0] ?? null);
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

  const join = useCallback(async (localityId?: string) => {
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
      cells.current = cellsAround(position);
    }
    const target = localityId ?? here?.locality_id;
    if (!target) throw new Error('Find your area first.');
    const { data, error } = await supabase.rpc('hex_join', { p_cells: cells.current, p_locality: target });
    if (error) throw new Error(error.message);
    const id = data as string;
    const leaves = new Date(Date.now() + HYPERLOCAL_DAYS * 86400000).toISOString();
    setAreas((list) =>
      list.map((a) =>
        a.locality_id === target ? { ...a, conversation_id: id, joined: true, members: a.joined ? a.members : a.members + 1, leaves_at: leaves } : a,
      ),
    );
    setHere((current) =>
      current && current.locality_id === target
        ? { ...current, conversation_id: id, joined: true, suggest: false, members: current.joined ? current.members : current.members + 1, leaves_at: leaves }
        : current,
    );
    return id;
  }, [here?.locality_id]);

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
      setPosition(undefined);
      setAreas([]);
      setState('idle');
      lastCheck.current = 0;
      fix.current = undefined;
      cells.current = [];
      return;
    }
    check();
    const watch = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => watch.remove();
  }, [enabled, check]);

  return <HyperlocalContext.Provider value={{ here, position, areas, state, message, check, join, dismiss }}>{children}</HyperlocalContext.Provider>;
}
