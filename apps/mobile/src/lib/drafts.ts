// Text typed but not sent yet, per chat. It follows the chat between its full page and its mini window. Never stored on disk.
const drafts = new Map<string, string>();
export const draftOf = (chat: string) => drafts.get(chat) ?? '';
export function keepDraft(chat: string, text: string) {
  if (text) drafts.set(chat, text);
  else drafts.delete(chat);
}
