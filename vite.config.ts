import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Note: the Gemini API key is deliberately NOT injected here via `define`.
// Baking a key into `process.env.*` at build time means it ships inside the
// compiled JS bundle and is readable by anyone who loads the deployed site.
// Instead each user supplies their own key at runtime via the in-app
// Settings modal, stored in their browser and, if signed in, their account.
// See services/geminiChatService.ts and hooks/useLocalStorage.ts.
export default defineConfig(({ mode }) => {
    // What api/auth.ts does on Vercel.
    const neonUrl = loadEnv(mode, process.cwd()).VITE_NEON_URL || 'https://ep-still-violet-bimz7c8u.c-5.ap-southeast-1.aws.neon.tech/neondb';
    const proxy = {
      '/api/auth': {
        target: neonUrl.replace('.', '.neonauth.'),
        changeOrigin: true,
        rewrite: (url: string) => url.replace(/^\/api\/auth/, '/auth'),
      },
    };
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        proxy,
      },
      preview: { proxy },
      plugins: [
        react(),
        VitePWA({
          // 'prompt', not 'autoUpdate': a new version waits until
          // hooks/useAutoUpdate.ts finds a moment when reloading loses nothing.
          registerType: 'prompt',
          includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
          manifest: {
            id: '/',
            name: 'MindMapNote',
            short_name: 'MindMapNote',
            description: '把錄音整理成筆記和心智圖。上課、開會錄下來，AI 幫你寫成有標題、有重點的筆記，沒聽懂的地方可以點回去重聽。',
            lang: 'zh-Hant',
            start_url: '/',
            scope: '/',
            display: 'standalone',
            background_color: '#ffffff',
            theme_color: '#0071e3',
            icons: [
              { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
              { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
              { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          },
          workbox: {
            // Notes/images/tree live in localStorage, not the service worker
            // cache — this just precaches the app shell (JS/CSS/HTML) so the
            // app itself still loads with no network connection.
            globPatterns: ['**/*.{js,css,html,svg,png,ico}', '**/poppins-*.woff2'],
            // Loaded by the service worker itself, not by the page.
            globIgnores: ['sw-rescue.js'],
            importScripts: ['sw-rescue.js'],
            // Opening the app gets its page from the site, so it is always the
            // newest version. The saved copy, which would otherwise answer
            // first, is for no or a very slow connection.
            directoryIndex: 'unused',
            navigateFallbackDenylist: [/^\/(\?|$)/],
            runtimeCaching: [{
              urlPattern: ({ request, url, sameOrigin }) => sameOrigin && request.mode === 'navigate' && url.pathname === '/',
              // Copied as text into the service worker, so it stands alone.
              handler: async ({ request }) => {
                const fromSite = fetch(request);
                try {
                  const response = await Promise.race([
                    fromSite,
                    new Promise<never>((_resolve, reject) => { setTimeout(() => reject(new Error('slow')), 3000); }),
                  ]);
                  if (response.status < 500) return response;
                } catch { /* offline or slow */ }
                return (await caches.match('/index.html', { ignoreSearch: true })) ?? fromSite;
              },
            }],
          },
        }),
      ],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
