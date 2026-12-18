import { useEffect } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { Platform, Vibration } from 'react-native';

type AudioModule = typeof import('expo-audio');

// The sound needs expo-audio, which is a native part of the app. A phone app built before it
// was added doesn't have it, so load it carefully and fall back to vibrating only.
function loadAudio(): AudioModule | undefined {
  // Ask first. Loading expo-audio without its native part makes the dev app show a red error
  // before a try/catch can help. (Web has no native part, so only phones are checked.)
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoAudio')) return undefined;
  try {
    return require('expo-audio') as AudioModule;
  } catch {
    return undefined;
  }
}

/**
 * Rings (sound, and vibration on phones) while `ringing` is true, and stops the moment
 * it becomes false or the screen goes away. Works only while the app or tab is open.
 * Browsers only allow sound after the person has tapped or clicked the page once.
 */
export function useRinger(ringing: boolean) {
  useEffect(() => {
    if (!ringing) return;
    let stopped = false;
    let player: ReturnType<AudioModule['createAudioPlayer']> | undefined;

    (async () => {
      const audio = loadAudio();
      if (!audio) return;
      try {
        await audio.setAudioModeAsync({
          playsInSilentMode: true,
          interruptionMode: 'duckOthers',
          shouldPlayInBackground: false,
          shouldRouteThroughEarpiece: false,
        });
        if (stopped) return;
        player = audio.createAudioPlayer(require('../../assets/sounds/ring.wav'));
        player.loop = true;
        player.volume = 1;
        player.play();
      } catch {
        // No sound is better than a crash on the call screen.
      }
    })();

    // Android repeats a pattern by itself; iPhone only buzzes once, so repeat it by hand.
    let buzz: ReturnType<typeof setInterval> | undefined;
    if (Platform.OS === 'android') {
      Vibration.vibrate([0, 800, 1500], true);
    } else if (Platform.OS === 'ios') {
      Vibration.vibrate();
      buzz = setInterval(() => Vibration.vibrate(), 2300);
    }

    return () => {
      stopped = true;
      if (buzz) clearInterval(buzz);
      Vibration.cancel();
      try {
        player?.pause();
        player?.remove();
      } catch {
        // Already gone.
      }
    };
  }, [ringing]);
}
