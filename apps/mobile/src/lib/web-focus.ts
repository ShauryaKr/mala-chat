import { Platform } from 'react-native';

/**
 * The website only: swap the browser's blue focus rectangle for a thin saffron line that follows each box's own rounded corners.
 * Phones have no such outline, so nothing happens there.
 */
export function installWebFocusStyle() {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('mala-focus')) return;
  const style = document.createElement('style');
  style.id = 'mala-focus';
  style.textContent = `
    /* Text boxes on a glass panel: without this the browser draws the panel's blur over them. */
    input, textarea { position: relative; }
    input:focus, textarea:focus, input:focus-visible, textarea:focus-visible { outline: none !important; }
    input:focus-visible, textarea:focus-visible { box-shadow: inset 0 0 0 1.5px #FF9933; }
    input[data-testid="pill-input"]:focus-visible { box-shadow: none; }
    div:has(> input[data-testid="pill-input"]:focus-visible) { box-shadow: inset 0 0 0 1.5px #FF9933; }
  `;
  document.head.appendChild(style);
}
