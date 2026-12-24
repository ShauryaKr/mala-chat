/** Small sums behind cropping a photo. Everything is a share of the photo (0 to 1), so its size in pixels doesn't matter. */

/** How much bigger the photo was made (1 = as big as needed to fill the frame) and which point of it is in the middle. */
export type Crop = { zoom: number; x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };

export const WHOLE: Crop = { zoom: 1, x: 0.5, y: 0.5 };
export const MAX_ZOOM = 5;
const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** How much of the photo fits in the frame. `photo` and `frame` are width divided by height. */
function shown(photo: number, frame: number, zoom: number) {
  return { width: Math.min(1, frame / photo) / zoom, height: Math.min(1, photo / frame) / zoom };
}

/** Keeps the zoom sensible and the frame filled: never an empty edge. */
export function settle(crop: Crop, photo: number, frame: number): Crop {
  const zoom = between(crop.zoom, 1, MAX_ZOOM);
  const { width, height } = shown(photo, frame, zoom);
  return { zoom, x: between(crop.x, width / 2, 1 - width / 2), y: between(crop.y, height / 2, 1 - height / 2) };
}

/** The part of the photo that is in the frame. */
export function cropBox(crop: Crop | undefined, photo: number, frame: number): Box {
  const { zoom, x, y } = settle(crop ?? WHOLE, photo, frame);
  const { width, height } = shown(photo, frame, zoom);
  return { x: x - width / 2, y: y - height / 2, width, height };
}

/** After dragging by `dx`, `dy` points in a frame of `size` points. */
export function drag(crop: Crop, dx: number, dy: number, photo: number, size: { width: number; height: number }): Crop {
  const frame = size.width / size.height;
  const { width, height } = shown(photo, frame, crop.zoom);
  return settle({ ...crop, x: crop.x - (dx / size.width) * width, y: crop.y - (dy / size.height) * height }, photo, frame);
}

/** Where to draw the whole photo so that the chosen part fills a frame of `size` points. */
export function placeInFrame(crop: Crop | undefined, photo: number, size: { width: number; height: number }) {
  const box = cropBox(crop, photo, size.width / size.height);
  const width = size.width / box.width;
  const height = size.height / box.height;
  return { width, height, left: -box.x * width, top: -box.y * height };
}
