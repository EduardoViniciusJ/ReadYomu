import type { BookViewControls } from "../types";

/** The same controls, telling `moved` when the user goes somewhere else in the book. */
export function pausingOnMove(controls: BookViewControls, moved: () => void): BookViewControls {
  const after =
    <A extends unknown[], R>(go: (...args: A) => R) =>
    (...args: A): R => {
      moved();
      return go(...args);
    };
  const { goToProgress, showHighlight } = controls;
  return {
    ...controls,
    goLeft: after(controls.goLeft),
    goRight: after(controls.goRight),
    goTo: after(controls.goTo),
    goToPage: after(controls.goToPage),
    goToProgress: goToProgress && after(goToProgress),
    goToPlace: after(controls.goToPlace),
    show: after(controls.show),
    showHighlight: showHighlight && after(showHighlight),
  };
}
