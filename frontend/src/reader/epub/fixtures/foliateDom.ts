// The few browser features foliate's paginator uses that jsdom does not have.

import { vi } from "vitest";

/** Like the browser's, it refuses to watch or unwatch anything but an element. */
class StrictResizeObserver {
  observe(target: unknown) {
    elementOnly(target);
  }
  unobserve(target: unknown) {
    elementOnly(target);
  }
  disconnect() {}
}

function elementOnly(target: unknown) {
  if (!target || (target as Node).nodeType !== Node.ELEMENT_NODE) throw new TypeError("parameter 1 is not of type 'Element'.");
}

/** Call before the book is opened; `vi.unstubAllGlobals()` undoes it. */
export function stubFoliateDom() {
  vi.stubGlobal("ResizeObserver", StrictResizeObserver);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    "CSSStyleSheet",
    class {
      replaceSync() {}
      replace() {
        return Promise.resolve(this);
      }
    },
  );
}
