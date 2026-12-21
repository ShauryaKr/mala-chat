/** "now", "5m", "3h", "2d", "4w": how long ago, in the shortest form. */
export function shortAgo(iso: string, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`;
}

/** Which notification group a time belongs to, by calendar day. */
export function dayGroup(iso: string, now = new Date()) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const gap = Math.round((day(now) - day(new Date(iso))) / 86400000);
  return gap <= 0 ? 'Today' : gap === 1 ? 'Yesterday' : gap <= 7 ? 'Last 7 days' : 'Last 30 days';
}
