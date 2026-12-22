import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

// Phone apps built before expo-haptics was added don't have the native part. Check first.
const canVibrate = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoHaptics');

/** The tiny tick you feel when you hold a message. Does nothing on the website or on older app builds. */
export function tick() {
  if (!canVibrate) return;
  try {
    const Haptics = require('expo-haptics') as typeof import('expo-haptics');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  } catch {
    // Not worth an error.
  }
}
