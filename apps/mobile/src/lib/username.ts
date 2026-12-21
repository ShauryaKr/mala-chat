import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

export const USERNAME_MAX = 25;

/** "@Shaurya.K " becomes "shaurya.k". */
export const cleanUsername = (text: string) => text.trim().replace(/^@/, '').toLowerCase();

/** What's wrong with the shape of a username, or '' if it's fine. The server checks again. */
export function usernameProblem(username: string) {
  if (!username) return 'Choose a username.';
  if (username.length > USERNAME_MAX) return `At most ${USERNAME_MAX} characters.`;
  if (!/^[a-z0-9._]+$/.test(username)) return 'Use only letters, numbers, dots and underscores.';
  if (!/[a-z]/.test(username)) return 'Include at least one letter.';
  if (!/^[a-z_]/.test(username)) return 'Start with a letter or _.';
  if (username.endsWith('.')) return 'A username can’t end with a dot.';
  return '';
}

export type UsernameState = 'empty' | 'invalid' | 'checking' | 'available' | 'taken' | 'unknown' | 'own';

/** Checks while the person types (after a short pause). `own` is their current username, which counts as free. */
export function useUsernameCheck(raw: string, own?: string | null): { state: UsernameState; problem: string; value: string } {
  const value = cleanUsername(raw);
  const problem = value ? usernameProblem(value) : '';
  const [result, setResult] = useState<{ value: string; state: UsernameState }>();

  useEffect(() => {
    if (!value || problem || value === own) return;
    let current = true;
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc('username_available', { p_username: value });
      if (current) setResult({ value, state: error ? 'unknown' : data ? 'available' : 'taken' });
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [value, problem, own]);

  const state: UsernameState = !value ? 'empty'
    : problem ? 'invalid'
    : value === own ? 'own'
    : result?.value === value ? result.state
    : 'checking';
  return { state, problem, value };
}
