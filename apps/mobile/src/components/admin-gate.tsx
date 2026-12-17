import type { ReactNode } from 'react';

// The admin gate only exists on the website (see admin-gate.web.tsx).
// The phone apps go straight on.
export function AdminGate({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
