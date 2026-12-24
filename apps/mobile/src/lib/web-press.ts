import { Platform } from 'react-native';

import { growth } from '@/components/pressable';

/**
 * The website only: anything you can click is magnified a little under the mouse, and a little more while pressed.
 * The `scale` property is separate from `transform`, so it never fights with an element's own movement.
 */
export function installWebPress() {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('mala-press')) return;
  const which = '[role="button"], [role="tab"], [role="link"], [role="switch"], [role="checkbox"], [role="radio"]';
  const style = document.createElement('style');
  style.id = 'mala-press';
  style.textContent = `
    :is(${which}) { transition: scale 160ms cubic-bezier(0.2, 0.9, 0.3, 1.3); }
    @media (prefers-reduced-motion: reduce) { :is(${which}) { scale: none !important; } }
  `;
  document.head.appendChild(style);

  let now: HTMLElement | null = null;
  const set = (element: HTMLElement | null, pressed: boolean) => {
    if (now && now !== element) now.style.scale = '';
    now = element;
    if (!element) return;
    // offsetWidth leaves out the magnifying itself.
    const size = growth(element.offsetWidth, element.offsetHeight, pressed ? 8 : 5, pressed ? 0.16 : 0.1);
    element.style.scale = size > 1 ? size.toFixed(4) : '';
  };
  const under = (event: PointerEvent) => {
    const found = (event.target as Element | null)?.closest?.<HTMLElement>(which) ?? null;
    return found?.getAttribute('aria-disabled') === 'true' ? null : found;
  };
  const listen = { passive: true, capture: true } as const;
  document.addEventListener('pointerover', (event) => event.pointerType === 'mouse' && set(under(event), event.buttons > 0), listen);
  document.addEventListener('pointerdown', (event) => set(under(event), true), listen);
  document.addEventListener('pointerup', (event) => set(event.pointerType === 'mouse' ? under(event) : null, false), listen);
  document.addEventListener('pointercancel', () => set(null, false), listen);
  document.documentElement.addEventListener('pointerleave', () => set(null, false));
}
