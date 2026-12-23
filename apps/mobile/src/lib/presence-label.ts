/** Wording for someone's online status. `at` is when they were last active. */
export function presenceLabel(shown: string, at: string | null | undefined, now: number = Date.now()): string | undefined {
  if (shown === 'online') return 'Online';
  if (shown !== 'time' || !at) return undefined;
  const then = new Date(at);
  if (Number.isNaN(then.getTime())) return undefined;
  const minutes = Math.max(0, Math.floor((now - then.getTime()) / 60000));
  // Steps, so the wording doesn't change every minute.
  if (minutes < 5) return 'Active 1 min ago';
  if (minutes < 10) return 'Active 5 min ago';
  if (minutes < 30) return 'Active 10 min ago';
  if (minutes < 60) return 'Active 30 min ago';
  const clock = then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = new Date(now);
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(then, today)) return `Last seen today at ${clock}`;
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (sameDay(then, yesterday)) return `Last seen yesterday at ${clock}`;
  const day = then.toLocaleDateString([], { day: 'numeric', month: 'short', ...(then.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
  return `Last seen ${day} at ${clock}`;
}
