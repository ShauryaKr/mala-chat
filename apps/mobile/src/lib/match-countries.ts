import { getCountryCallingCode, type CountryCode } from 'libphonenumber-js';

import { Countries } from '@/constants/countries';

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Short names people type that aren't in the country's full name. */
const ALSO: Partial<Record<CountryCode, string>> = { US: 'usa america', GB: 'uk britain england scotland wales', AE: 'uae dubai emirates', TR: 'turkey', CZ: 'czech republic', KR: 'korea south', CI: 'ivory coast', MM: 'burma', SZ: 'swaziland', NL: 'holland' };

/** Codes shared by several countries: the one most people mean comes first. */
const MAIN: CountryCode[] = ['US', 'GB', 'RU', 'IT', 'AU', 'NO', 'FI', 'MA'];

/**
 * Countries for what was typed: a number ("91", "+91", "0091") finds calling codes that start with it, words find names.
 * The best match comes first: an exact code or a name that starts with the words, then the rest.
 */
export function matchCountries(typed: string) {
  const text = plain(typed.trim());
  if (!text) return Countries;
  const rank = (code: CountryCode, name: string) => {
    if (/^[+\d][\d\s()-]*$/.test(text)) {
      const digits = text.replace(/\D/g, '').replace(/^00/, '');
      const calling = getCountryCallingCode(code);
      return !digits ? 1 : calling === digits ? (MAIN.includes(code) ? -0.5 : 0) : calling.startsWith(digits) ? 1 : -1;
    }
    const full = plain(name);
    if ((ALSO[code] ?? '').split(' ').includes(text)) return -0.5;
    if (full.startsWith(text) || text === code.toLowerCase()) return 0;
    if (`${full} ${ALSO[code] ?? ''}`.split(/[\s&()-]+/).some((word) => word.startsWith(text)) || (ALSO[code] ?? '').includes(text)) return 1;
    return full.includes(text) ? 2 : -1;
  };
  return Countries.map((entry) => ({ entry, at: rank(entry[0], entry[1]) }))
    .filter(({ at }) => at > -1)
    .sort((a, b) => a.at - b.at)
    .map(({ entry }) => entry);
}
