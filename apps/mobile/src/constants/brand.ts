export const Brand = {
  black: '#0B0B0D',
  surface: '#151518',
  red: '#D71920',
  redBright: '#F02A32',
  white: '#FFFFFF',
  gray: '#777777',
} as const;

// Must match the lang_code list in supabase/migrations/0001_init.sql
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
] as const;

export type LanguageCode = (typeof Languages)[number]['code'];
