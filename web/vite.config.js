import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// The AWS SDK still references a few node globals (Buffer, global, process) even in its
// browser build; polyfill them so the bundle runs cleanly in the browser.
export default defineConfig({
  plugins: [
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true },
      protocolImports: true,
    }),
  ],
  define: { global: 'globalThis' },
  build: {
    rollupOptions: {
      input: {
        // recorder (untouched) + the Relevnt product app (the handoff screens)
        main: 'index.html',
        app: 'app.html',
      },
    },
  },
});
