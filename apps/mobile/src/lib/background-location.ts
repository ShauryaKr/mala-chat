import { requireOptionalNativeModule } from 'expo';
import { gridDisk, latLngToCell } from 'h3-js';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * "All the time" location: about every 2 hours the phone wakes the app for a moment, looks up the
 * 3 km hexagon you are in, and tells the server (hex_detect). That is what lets Mala.chat know you
 * have been in an area for 6 hours. Only hexagon ids are sent. Nothing is stored on the phone.
 *
 * Android decides the exact time (it saves battery), so "about every 2 hours" is a minimum, not a promise.
 * This file is loaded first thing when the app starts (see index.ts), because a background task
 * has to be defined before the app wakes up.
 */
const TASK = 'mala-area-check';
const CONSENT_KEY = 'mala-location-consent'; // same key as lib/hyperlocal.tsx
const EVERY_MINUTES = 120;

// The modules may be missing in an older app build, and none of this exists on the web.
function modules() {
  if (Platform.OS === 'web') return null;
  if (!requireOptionalNativeModule('ExpoTaskManager') || !requireOptionalNativeModule('ExpoBackgroundTask') || !requireOptionalNativeModule('ExpoLocation')) return null;
  return {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    TaskManager: require('expo-task-manager') as typeof import('expo-task-manager'),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    BackgroundTask: require('expo-background-task') as typeof import('expo-background-task'),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Location: require('expo-location') as typeof import('expo-location'),
  };
}

const wanted = () => {
  try {
    return localStorage.getItem(CONSENT_KEY) === 'always';
  } catch {
    return false;
  }
};

const m = modules();
if (m) {
  m.TaskManager.defineTask(TASK, async () => {
    const { BackgroundTaskResult } = m.BackgroundTask;
    try {
      if (!wanted()) return BackgroundTaskResult.Success;
      const { data } = await supabase.auth.getSession();
      if (!data.session) return BackgroundTaskResult.Success;
      if (!(await m.Location.getBackgroundPermissionsAsync()).granted) return BackgroundTaskResult.Success;
      const here = await m.Location.getCurrentPositionAsync({ accuracy: m.Location.Accuracy.Balanced });
      const own = latLngToCell(here.coords.latitude, here.coords.longitude, 6);
      const cells = [own, ...gridDisk(own, 1).filter((cell) => cell !== own)];
      const { error } = await supabase.rpc('hex_detect', { p_cells: cells });
      return error ? BackgroundTaskResult.Failed : BackgroundTaskResult.Success;
    } catch {
      return BackgroundTaskResult.Failed;
    }
  });
}

export type BackgroundResult = 'on' | 'denied' | 'unavailable';

/** Turn on the checks: asks for "Allow all the time" (Android sends the person to settings for it). */
export async function enableBackgroundChecks(): Promise<BackgroundResult> {
  if (!m) return 'unavailable';
  try {
    let permission = await m.Location.getBackgroundPermissionsAsync();
    if (!permission.granted) permission = await m.Location.requestBackgroundPermissionsAsync();
    if (!permission.granted) return 'denied';
    await m.BackgroundTask.registerTaskAsync(TASK, { minimumInterval: EVERY_MINUTES });
    return 'on';
  } catch {
    return 'unavailable';
  }
}

/** Turn them off (the person chose "only while using the app"). */
export async function disableBackgroundChecks() {
  if (!m) return;
  try {
    if (await m.TaskManager.isTaskRegisteredAsync(TASK)) await m.BackgroundTask.unregisterTaskAsync(TASK);
  } catch {
    // Nothing to turn off.
  }
}

/** On app start: keep the checks registered if they are wanted and allowed, without asking anything. */
export async function ensureBackgroundChecks() {
  if (!m) return;
  try {
    if (!wanted()) return disableBackgroundChecks();
    if (!(await m.Location.getBackgroundPermissionsAsync()).granted) return;
    if (!(await m.TaskManager.isTaskRegisteredAsync(TASK))) await m.BackgroundTask.registerTaskAsync(TASK, { minimumInterval: EVERY_MINUTES });
  } catch {
    // Try again at the next start.
  }
}
