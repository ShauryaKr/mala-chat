import { requireOptionalNativeModule } from 'expo';
import { Linking, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/** What a site says about itself, attached to a message by the sender's app. */
export type LinkPreview = {
  url: string;
  title: string | null;
  image: string | null;
  site: string | null;
  /** A line or two about the page, and the site's little icon. Older messages don't have them. */
  description?: string | null;
  icon?: string | null;
  /** True when the picture is just a logo or a square picture: shown as a small card instead of a wide one. */
  small?: boolean;
};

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

/** True once an address looks finished (it ends in something like .com or .edu), so half-typed "https://go" is left alone. */
export function looksFinished(url: string): boolean {
  try {
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** True when the message is nothing but that one link (so the card replaces the address). */
export function isOnlyLink(text: string | null | undefined): boolean {
  const pieces = splitLinks(text ?? '').filter((piece) => piece.url || piece.text.trim());
  return pieces.length === 1 && !!pieces[0].url;
}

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
    if (error || !data) {
      console.warn('[link-preview] lookup failed', error?.message ?? 'no answer');
      return null;
    }
    const image = typeof data.image === 'string' && data.image.startsWith('https://') ? data.image : null;
    const title = typeof data.title === 'string' && data.title ? data.title : null;
    // The card belongs to the link as typed, not to whatever address the server tidied it into.
    const description = typeof data.description === 'string' && data.description ? data.description.slice(0, 200) : null;
    const icon = typeof data.icon === 'string' && data.icon.startsWith('https://') ? data.icon.slice(0, 300) : null;
    const card: LinkPreview = { url, title, image, site: typeof data.site === 'string' ? data.site : null, description, icon, small: data.small === true };
    // The database keeps only small previews: drop the extras if the whole thing would be too long.
    return JSON.stringify(card).length > 1900 ? { ...card, description: null, icon: null } : card;
  } catch (problem) {
    console.warn('[link-preview] lookup crashed', problem instanceof Error ? problem.message : problem);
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
