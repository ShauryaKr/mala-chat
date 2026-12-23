import Ionicons from '@expo/vector-icons/Ionicons';

export type TickState = 'sent' | 'delivered' | 'read';
export const READ_BLUE = '#1E6FE8';
export const READ_BLUE_ON_DARK = '#53BDEB';

const LABELS: Record<TickState, string> = { sent: 'Sent', delivered: 'Delivered', read: 'Read' };

/** One grey tick = sent, two grey = delivered, two blue = read. */
export function Ticks({ state, onDark }: { state: TickState; onDark?: boolean }) {
  const grey = onDark ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.5)';
  const blue = onDark ? READ_BLUE_ON_DARK : READ_BLUE;
  return (
    <Ionicons
      accessibilityLabel={LABELS[state]}
      name={state === 'sent' ? 'checkmark' : 'checkmark-done'}
      size={16}
      color={state === 'read' ? blue : grey}
    />
  );
}
