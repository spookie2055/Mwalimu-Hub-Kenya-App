import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const rootDir = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));

const pkgJson = JSON.parse(
  fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8')
) as { version?: string };
const appVersion = pkgJson.version || '1.0.0';

export default defineConfig(({ command }) => {
  const commitRef = (
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.WORKERS_CI_BUILD_UUID ||
    process.env.GITHUB_SHA ||
    ''
  )
    .trim()
    .slice(0, 8);
  const buildTimestamp = Date.now().toString(36);
  const appBuildId =
    command === 'build'
      ? commitRef
        ? `${commitRef}-${buildTimestamp}`
        : buildTimestamp
      : 'dev';

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon-32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'brand/logo-stacked.jpg', 'brand/logo-wide.jpg', 'brand/logo-icon.jpg', 'brand/watermark-bw.jpg'],
        manifest: {
          id: '/',
          name: 'Mwalimu Hub',
          short_name: 'Mwalimu Hub',
          description: 'Mobile-first Competency-Based Curriculum (CBC) workspace for Kenyan schools.',
          theme_color: '#0029b7',
          background_color: '#f2f4f8',
          display: 'standalone',
          orientation: 'portrait-primary',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: '/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // [3] Low data use: cache-first static assets; NetworkFirst HTML avoids Cloudflare /index.html redirects and ERR_FAILED crashes
          skipWaiting: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          globPatterns: ['**/*.{js,mjs,css,ico,png,jpg,webp,svg,woff,woff2}'],
          globIgnores: ['**/index.html', '**/version.json', '**/*.apk', '**/assets/aistudio/**', '**/_headers'],
          cleanupOutdatedCaches: true,
          navigateFallback: null,
          runtimeCaching: [
            {
              urlPattern: /^\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/version\.json$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ request, url }) =>
                request.mode === 'navigate' &&
                !url.pathname.startsWith('/api/') &&
                !url.pathname.startsWith('/ws/') &&
                !url.pathname.endsWith('/version.json') &&
                !/\.apk$/i.test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'mh-pages-cache',
                networkTimeoutSeconds: 2,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 6,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'mh-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 90,
                },
              },
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|webp|svg|gif|ico)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'mh-images-cache',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ and stamps buildId into dist/version.json on every production build.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const distVersionFile = path.resolve(distDir, 'version.json');
          const publicVersionFile = path.resolve(rootDir, 'public/version.json');
          if (fs.existsSync(distDir)) {
            let baseManifest: Record<string, unknown> = {};
            const sourceFile = fs.existsSync(distVersionFile)
              ? distVersionFile
              : fs.existsSync(publicVersionFile)
                ? publicVersionFile
                : '';
            if (sourceFile) {
              try {
                baseManifest = JSON.parse(fs.readFileSync(sourceFile, 'utf8')) as Record<string, unknown>;
              } catch {
                baseManifest = {};
              }
            }
            const stampedManifest = {
              ...baseManifest,
              version: appVersion,
              buildId: appBuildId,
              releasedAt: new Date().toISOString(),
            };
            fs.writeFileSync(distVersionFile, `${JSON.stringify(stampedManifest, null, 2)}\n`, 'utf8');
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
