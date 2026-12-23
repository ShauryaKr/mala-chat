/**
 * Tapping the menu icon of the page you are on: the first tap goes to the top, and a tap at the top refreshes.
 * The list on the screen puts itself here while its page is in view.
 */
export type Here = { toTop: () => boolean; refresh: () => void };
let here: Here | undefined;

export function arrive(list: Here) {
  here = list;
  return () => {
    if (here === list) here = undefined;
  };
}

export function tapHere() {
  if (here && !here.toTop()) here.refresh();
}
