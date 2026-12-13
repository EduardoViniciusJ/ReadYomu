// The few parts of jsdom (a dev dependency without bundled types) hostile.test.ts uses.
declare module "jsdom" {
  export class JSDOM {
    constructor(html: string, options?: { runScripts?: "dangerously" | "outside-only"; contentType?: string; beforeParse?(window: Window): void });
    readonly window: Window & typeof globalThis;
  }
}
