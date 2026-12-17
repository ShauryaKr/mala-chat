// Plain-language names for the logins listed on the "signed in somewhere else" screen.

export type Login = {
  id: string;
  user_agent: string | null;
  created_at: string;
  last_active: string;
};

/** "Chrome on Windows", "Mala.chat app (Android)" and so on, from the browser's own description. */
export function describeLogin(userAgent: string | null | undefined): string {
  const ua = userAgent ?? '';
  if (!ua) return 'Unknown device';
  // The phone apps talk to the server directly, without a browser.
  if (/okhttp/i.test(ua)) return 'Mala.chat app (Android)';
  if (/CFNetwork|Darwin/i.test(ua) && !/Mozilla/i.test(ua)) return 'Mala.chat app (iPhone)';
  const browser =
    /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : '';
  const system =
    /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iPhone'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac'
    : /Linux|X11/.test(ua) ? 'Linux'
    : '';
  if (browser && system) return `${browser} on ${system}`;
  return browser || system || 'Unknown device';
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function timeAgo(when: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(when).getTime()) / 1000));
  if (Number.isNaN(seconds)) return 'a while ago';
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
