import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  // Relative base so the built index.html loads over file:// inside Electron.
  base: './',
  plugins: [react(), tailwindcss()],
  // Three pages: the Electron app (index.html), the TV screen served at /tv on the Secondary port (tv.html), and the Musicians View served at
  // /musician on its own port (musician.html).
  build: {
    // Older syntax, so a Smart TV's browser can run the TV page and an old tablet the Musicians View. The app itself runs the same code on a newer engine.
    target: 'es2017',
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        tv: fileURLToPath(new URL('./tv.html', import.meta.url)),
        musician: fileURLToPath(new URL('./musician.html', import.meta.url)),
      },
    },
  },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5173, strictPort: true },
});
