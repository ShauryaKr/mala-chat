import { Platform, useWindowDimensions } from 'react-native';

/** Wide browser windows get the desktop layout: a menu on the left and media beside its controls. */
export const DESKTOP_MIN_WIDTH = 800;

/** Width the floating menu takes on the left, including the gap around it. */
export const MENU_SPACE = 96;

/** Pages that fill the whole screen with a photo, a video or the camera: nothing floats over them. */
export const isFullScreen = (path: string) => /^\/(call|post|reel|create|story|stories)(\/|$)/.test(path);

export function useDesktop() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= DESKTOP_MIN_WIDTH;
}
