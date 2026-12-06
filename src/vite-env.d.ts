/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** "true" in demo builds: no update checks and no update card. */
  readonly VITE_DEMO_MODE?: string;
}
