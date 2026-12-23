import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import {transform as lightningTransform} from 'lightningcss';
import path from 'path';
import postcss from 'postcss';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA, type ManifestOptions} from 'vite-plugin-pwa';

/**
 * Ensures compiled Tailwind v4 CSS works on Android 8–10 System WebViews (Chrome 70+):
 * 1. Unwraps `@layer` blocks in cascade order (Chrome < 99 ignores `@layer`).
 * 2. Adds `vh` fallbacks immediately before `dvh` declarations (Chrome < 108 ignores `dvh`).
 * 3. Runs LightningCSS targeting Chrome 70 / Safari 13 to downgrade `oklch()` colors to RGB/hex.
 */
function androidLegacyCssCompat(): Plugin {
  const unwrapLayersAndDvhFallback = postcss([
    {
      postcssPlugin: 'camtube-unwrap-layers-and-dvh-fallback',
      Once(root) {
        root.walkAtRules('layer', (rule) => {
          if (rule.nodes && rule.nodes.length > 0) {
            rule.replaceWith(rule.nodes);
          } else {
            rule.remove();
          }
        });
        const logicalShims: Record<string, [string, string]> = {
          'padding-inline': ['padding-left', 'padding-right'],
          'padding-block': ['padding-top', 'padding-bottom'],
          'margin-inline': ['margin-left', 'margin-right'],
          'margin-block': ['margin-top', 'margin-bottom'],
          'inset-inline': ['left', 'right'],
          'inset-block': ['top', 'bottom'],
        };
        const logicalSingle: Record<string, string> = {
          'padding-inline-start': 'padding-left',
          'padding-inline-end': 'padding-right',
          'margin-inline-start': 'margin-left',
          'margin-inline-end': 'margin-right',
          'inset-inline-start': 'left',
          'inset-inline-end': 'right',
        };
        const splitTopLevelSpaces = (val: string): string[] => {
          const parts: string[] = [];
          let cur = '';
          let depth = 0;
          for (let i = 0; i < val.length; i += 1) {
            const ch = val[i];
            if (ch === '(') depth += 1;
            else if (ch === ')' && depth > 0) depth -= 1;
            if (/\s/.test(ch) && depth === 0) {
              if (cur) {
                parts.push(cur);
                cur = '';
              }
            } else {
              cur += ch;
            }
          }
          if (cur) parts.push(cur);
          return parts;
        };
        root.walkDecls((decl) => {
          const pair = logicalShims[decl.prop];
          if (pair) {
            const parts = splitTopLevelSpaces(decl.value.trim());
            const first = parts[0];
            const second = parts[1] ?? first;
            decl.cloneBefore({prop: pair[0], value: first});
            decl.cloneBefore({prop: pair[1], value: second});
          } else if (logicalSingle[decl.prop]) {
            decl.cloneBefore({prop: logicalSingle[decl.prop], value: decl.value});
          }
          if (/(\d*\.?\d+)dvh\b/.test(decl.value)) {
            const fallbackVal = decl.value.replace(/(\d*\.?\d+)dvh\b/g, '$1vh');
            if (fallbackVal !== decl.value) {
              const prev = decl.prev();
              if (!prev || prev.type !== 'decl' || prev.prop !== decl.prop || prev.value !== fallbackVal) {
                decl.cloneBefore({value: fallbackVal});
              }
            }
          }
        });
      },
    },
  ]);

  return {
    name: 'camtube-android-legacy-css-compat',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type !== 'asset' || !fileName.endsWith('.css')) continue;
        const source =
          typeof asset.source === 'string'
            ? asset.source
            : Buffer.from(asset.source).toString('utf8');
        const downgraded = lightningTransform({
          filename: fileName,
          code: Buffer.from(source, 'utf8'),
          targets: {
            chrome: 70 << 16,
            safari: 14 << 16,
          },
          minify: true,
        });
        const unwrapped = await unwrapLayersAndDvhFallback.process(
          Buffer.from(downgraded.code).toString('utf8'),
          {from: fileName}
        );
        asset.source = unwrapped.css;
      }
    },
  };
}

export default defineConfig(() => {
  let appVersion = '1.0.1';
  try {
    const pkgRaw = fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {version?: unknown};
    if (typeof pkg.version === 'string' && pkg.version.trim()) {
      const cleaned = pkg.version.trim().replace(/^v+/i, '');
      if (cleaned) {
        appVersion = cleaned;
      }
    }
  } catch {
    // Fallback if package.json cannot be read
  }

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        manifestFilename: 'manifest.json',
        includeAssets: [
          'favicon.ico',
          'favicon-16x16.png',
          'favicon-32x32.png',
          'logo.png',
          'logo.svg',
          'apple-touch-icon.png',
          'icon-192x192.png',
          'icon-512x512.png',
          'icon-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'CamTube',
          short_name: 'CamTube',
          version: appVersion,
          description:
            'CamTube — Video & Music Streaming App with Khmer & English support, Shorts, background audio playback, and playlists.',
          theme_color: '#FF0000',
          background_color: '#0F0F0F',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          share_target: {
            action: '/share-target',
            method: 'GET',
            enctype: 'application/x-www-form-urlencoded',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
            },
          },
          icons: [
            {
              src: '/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        } as Partial<ManifestOptions> & {version: string},
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/uploads\//],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              urlPattern: /\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/.*(?:piped|invidious|yewtu\.be|nadeko\.net).*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/www\.youtube\.com\/feeds\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/(?:i\d?\.ytimg\.com|img\.youtube\.com|yt3\.ggpht\.com|yt3\.googleusercontent\.com)\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'camtube-thumbnails-cache',
                expiration: {
                  maxEntries: 320,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      androidLegacyCssCompat(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      emptyOutDir: true,
      target: ['chrome70', 'safari14'],
      cssTarget: 'chrome70',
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
