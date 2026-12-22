import type { Attachment } from '@/lib/media';

/** The website's camera screen registers itself here; "Camera" in the attach panel calls it. */
type Opener = () => Promise<{ file?: Attachment; problem?: string; pickFile?: boolean }>;
let opener: Opener | undefined;
export const registerWebCamera = (fn: Opener | undefined) => {
  opener = fn;
};
export const openWebCamera: Opener = async () => (opener ? opener() : { pickFile: true });
