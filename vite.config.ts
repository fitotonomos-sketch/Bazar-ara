import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({mode}) => {
  const isProd = mode === 'production';
  const firebaseDefault =
    (process.env.VITE_FIREBASE_ENABLED || 'true').trim().toLowerCase() !== 'false';

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Writes the build-time runtime flag file (Firebase on/off default).
      {
        name: 'write-runtime-config',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          if (!fs.existsSync(distDir)) {
            return;
          }
          const runtimeFlag = `(function(){var enabled=${
            firebaseDefault ? 'true' : 'false'
          };try{var saved=window.localStorage.getItem('bazarara_firebase_enabled');if(saved==='0')enabled=false;else if(saved==='1')enabled=true;}catch(e){}window.__BAZARARA_FIREBASE_ENABLED__=enabled;})();\n`;
          fs.writeFileSync(path.join(distDir, 'runtime-config.js'), runtimeFlag);
        },
      },
    ],
    // Strip logs, debugger statements and legal comments from the production bundle.
    esbuild: isProd
      ? {
          legalComments: 'none',
          drop: ['console', 'debugger'],
        }
      : undefined,
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    build: {
      target: 'es2020',
      sourcemap: 'hidden',
      cssMinify: true,
      cssCodeSplit: true,
      reportCompressedSize: false,
      assetsInlineLimit: 4096,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'vendor-react';
            return undefined;
          },
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
