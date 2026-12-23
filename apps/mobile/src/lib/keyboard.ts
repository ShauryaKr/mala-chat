import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/** How much of the bottom of the screen the on-screen keyboard covers right now. */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const view = typeof window === 'undefined' ? undefined : window.visualViewport;
      if (!view) return;
      const measure = () => {
        const covered = Math.round(window.innerHeight - view.height - view.offsetTop);
        // Less than this is a browser bar, not a keyboard.
        setHeight(covered > 120 ? covered : 0);
      };
      view.addEventListener('resize', measure);
      return () => view.removeEventListener('resize', measure);
    }
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (event) => setHeight(event.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
