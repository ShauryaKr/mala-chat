import { requireOptionalNativeModule } from 'expo';
import { Linking, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/** What a site says about itself, attached to a message by the sender's app. */
export type LinkPreview = { url: string; title: string | null; image: string | null; site: string | null };

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>]+/gi;
// A full stop or bracket right after a link belongs to the sentence, not the link.
const trimEnd = (raw: string) => raw.replace(/[.,;:!?'")\]}]+$/, '');
/** Makes "www.site.com" into "https://www.site.com". */
const normalize = (raw: string) => (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);

export type Piece = { text: string; url?: string };

/** Splits a message into plain text and links, so links can be underlined and tapped. */
export function splitLinks(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const raw = trimEnd(match[0]);
    if (!raw || raw.length < 5) continue;
    const start = match.index ?? 0;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: raw, url: normalize(raw) });
    last = start + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** The first link in some text, ready to open. */
export const firstUrl = (text: string | null | undefined): string | null => splitLinks(text ?? '').find((piece) => piece.url)?.url ?? null;

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export async function fetchPreview(url: string): Promise<LinkPreview | null> {
  try {
    const { data, error } = await supabase.functions.invoke('link-preview', { body: { url } });
    if (error || !data) return null;
    const image = typeof data.image === 'string' && data.image.startsWith('https://') ? data.image : null;
    const title = typeof data.title === 'string' && data.title ? data.title : null;
    // The card belongs to the link as typed, not to whatever address the server tidied it into.
    return { url, title, image, site: typeof data.site === 'string' ? data.site : null };
  } catch {
    return null;
  }
}

const hasBrowser = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoWebBrowser');

/** Opens a web link: in a small browser window inside the app on phones, in a new tab on the website. */
export async function openLink(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  if (Platform.OS === 'web') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    if (hasBrowser) {
      const WebBrowser = require('expo-web-browser') as typeof import('expo-web-browser');
      await WebBrowser.openBrowserAsync(url);
      return;
    }
  } catch {
    // Fall through to the phone's browser.
  }
  Linking.openURL(url).catch(() => undefined);
}
