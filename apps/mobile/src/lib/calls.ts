import { Languages } from '@/constants/brand';

export type Call = {
  call_id: string;
  conversation_id: string;
  name: string;
  avatar_path: string | null;
  language: string;
  outgoing: boolean;
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'declined';
  started_at: string;
  seconds: number | null;
};

/** 75 → "1:15" */
export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** From the database: who agreed, whose turn it is, and the free time left. */
export type CallState = {
  translate: boolean;
  speaker: string | null;
  until: number | null;
  seconds_left: number;
  differ: boolean;
  i_am_caller: boolean;
  i_agreed: boolean;
  they_agreed: boolean;
};

export const TRANSLATION_WARNING =
  'Translation can make mistakes. Always verify important information such as numbers, payments and ID details.';

export const languageName = (code: string) => Languages.find((l) => l.code === code)?.label ?? code;
