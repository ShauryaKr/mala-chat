// Saffron is the main colour. Everything sits on near-black, and every text colour is
// checked for contrast against the backgrounds it is used on:
//   saffron on black 9.2:1, dark text on saffron 9.2:1, white on black 19.7:1,
//   silver 8.4:1, hint grey 6.0:1, green 8.3:1, danger text 6.4:1, warning 12.4:1.
// White text on saffron is only 2.1:1, so anything drawn ON saffron uses `onSaffron`.
export const Brand = {
  // Backgrounds, darkest to lightest
  black: '#0B0B0D',
  surface: '#151518',
  raised: '#1F1F24',
  // Main colour
  saffron: '#FF9933',
  saffronBright: '#FFAD5C',
  /** Text and icons drawn on top of saffron, green or grey fills. */
  onSaffron: '#0B0B0D',
  // Text
  white: '#FFFFFF',
  silver: '#A9A9B0',
  /** Hints and disabled text. */
  gray: '#8E8E96',
  // Meaning
  green: '#2FBF71',
  /** Red text on dark backgrounds (errors, "Missed"). */
  danger: '#FF5A5F',
  /** Red fills (Decline, Hang up) with a white icon on top. */
  dangerFill: '#D71920',
  warning: '#F2C94C',
} as const;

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
