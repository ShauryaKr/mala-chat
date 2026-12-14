export type Call = {
  call_id: string;
  conversation_id: string;
  name: string;
  avatar_path: string | null;
  outgoing: boolean;
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'declined';
  started_at: string;
  seconds: number | null;
};

/** 75 → "1:15" */
export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
