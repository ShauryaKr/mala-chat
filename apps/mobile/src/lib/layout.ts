import { Platform, useWindowDimensions } from 'react-native';

/** Wide browser windows get the desktop layout: a menu on the left and media beside its controls. */
export const DESKTOP_MIN_WIDTH = 800;

export function useDesktop() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= DESKTOP_MIN_WIDTH;
}
