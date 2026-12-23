/**
 * The app's six looks. Every colour in the app comes from `Brand`, which always answers with the look in use.
 *  - Dark and Light are plain, with saffron as the main colour.
 *  - The other four put a picture behind every page, with see-through glass on top: dark glass and white words on
 *    Green waves and Doodle wall, light glass and dark words on Pink beach and Sleepy moon.
 * Colours are checked for contrast against what they are used on. White words on saffron are only 2.1:1, so anything
 * drawn ON saffron uses `onSaffron`, and saffron WORDS use `accent`, which is darker on light looks.
 */
export const THEMES = ['dark', 'light', 'waves', 'beach', 'doodle', 'moon'] as const;
export type ThemeName = (typeof THEMES)[number];

const always = {
  saffron: '#FF9933',
  saffronBright: '#FFAD5C',
  /** Text and icons drawn on top of saffron, green or grey fills. */
  onSaffron: '#0B0B0D',
  green: '#2FBF71',
  /** Red fills (Decline, Hang up) with a white icon on top. */
  dangerFill: '#D71920',
  /** White on photos, videos and red fills, in every look. */
  onPhoto: '#FFFFFF',
};
const darkInk = {
  scheme: 'dark' as 'dark' | 'light',
  ink: '255,255,255',
  text: '#FFFFFF',
  accent: '#FF9933',
  danger: '#FF5A5F',
  good: '#4CC38A',
  warning: '#F2C94C',
};
const lightInk = {
  scheme: 'light' as 'dark' | 'light',
  ink: '20,16,10',
  text: '#17161A',
  accent: '#A84B00',
  danger: '#C1121F',
  good: '#177245',
  warning: '#8A5A00',
};
/** Dark glass over a picture. */
const darkGlass = {
  ...darkInk,
  picture: true,
  page: 'transparent',
  surface: 'rgba(10,14,14,0.50)',
  raised: 'rgba(255,255,255,0.16)',
  sheet: 'rgba(10,14,14,0.62)',
  bubble: 'rgba(10,14,14,0.70)',
  bar: 'rgba(10,14,14,0.46)',
  glass: 'rgba(18,22,22,0.66)',
  silver: '#DADAE0',
  gray: '#C6C6CE',
};
/** Light glass over a picture. */
const lightGlass = {
  ...lightInk,
  picture: true,
  page: 'transparent',
  surface: 'rgba(255,255,255,0.58)',
  raised: 'rgba(30,20,40,0.12)',
  sheet: 'rgba(255,255,255,0.70)',
  bubble: 'rgba(255,255,255,0.84)',
  bar: 'rgba(255,255,255,0.56)',
  glass: 'rgba(255,255,255,0.74)',
  silver: '#3F3C48',
  gray: '#4C4956',
};
type Look = typeof darkGlass & {
  /** A solid colour close to the picture, shown before it loads and between pages. */
  base: string;
};
const looks: Record<ThemeName, Look> = {
  dark: {
    ...darkInk,
    picture: false,
    base: '#0B0B0D',
    page: '#0B0B0D',
    surface: '#151518',
    raised: '#1F1F24',
    sheet: 'transparent',
    bubble: '#1B1B1F',
    bar: 'rgba(11,11,13,0.78)',
    glass: 'rgba(31,31,36,0.60)',
    silver: '#A9A9B0',
    gray: '#8E8E96',
  },
  light: {
    ...lightInk,
    picture: false,
    base: '#F6F4F0',
    page: '#F6F4F0',
    surface: '#FFFFFF',
    raised: '#E9E5DD',
    sheet: 'transparent',
    bubble: '#FFFFFF',
    bar: 'rgba(246,244,240,0.80)',
    glass: 'rgba(255,255,255,0.80)',
    silver: '#53525A',
    gray: '#66656E',
  },
  waves: { ...darkGlass, base: '#29553F' },
  doodle: { ...darkGlass, base: '#5A4632', sheet: 'rgba(12,12,14,0.82)', surface: 'rgba(12,12,14,0.72)', bar: 'rgba(12,12,14,0.74)', bubble: 'rgba(12,12,14,0.86)' },
  beach: { ...lightGlass, base: '#8FD8DA' },
  moon: { ...lightGlass, base: '#D2C4EC' },
};

export type Palette = typeof always & Look;
export const palettes = Object.fromEntries(THEMES.map((name) => [name, { ...always, ...looks[name] }])) as Record<ThemeName, Palette>;

let active: ThemeName = 'dark';
/** Only lib/theme.tsx calls this. It then draws every page again, so nothing keeps the old colours. */
export function activateTheme(name: ThemeName) {
  active = name;
}
export const activeTheme = () => active;

/** The colours of the look in use. */
export const Brand = Object.defineProperties({}, Object.fromEntries(
  Object.keys(palettes.dark).map((key) => [key, { enumerable: true, get: () => palettes[active][key as keyof Palette] }]),
)) as Readonly<Palette>;

/** The dark colours, whatever the look: for full-screen photos, videos and the camera, which always sit on black. */
export const Night: Readonly<Palette> = palettes.dark;

/** The text colour, see-through: for thin lines and faint fills. */
export const ink = (alpha: number) => `rgba(${Brand.ink},${alpha})`;

/** Like StyleSheet.create, for styles that use Brand: made once for each look, the first time that look needs them. */
export function themed<T extends object>(make: () => T): T {
  const made = new Map<ThemeName, T>();
  const current = () => {
    let sheet = made.get(active);
    if (!sheet) {
      sheet = make();
      made.set(active, sheet);
    }
    return sheet;
  };
  return new Proxy({} as T, {
    get: (_, key) => current()[key as keyof T],
    has: (_, key) => key in current(),
    ownKeys: () => Reflect.ownKeys(current()),
    getOwnPropertyDescriptor: (_, key) => ({ ...Object.getOwnPropertyDescriptor(current(), key), configurable: true }),
  });
}

// Must match the lang_code list in supabase/migrations/0004_calls_languages.sql
export const Languages = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'mr', label: 'मराठी' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'gu', label: 'ગુજરાતી' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'മലയാളം' },
  { code: 'pa', label: 'ਪੰਜਾਬੀ' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'zh', label: '中文' },
] as const;

export type LanguageCode = (typeof Languages)[number]['code'];
