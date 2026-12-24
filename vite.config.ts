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
 * 2. Expands `:is()` / `:where()` selectors into standard selector lists (Chrome < 88 ignores them).
 * 3. Adds physical fallbacks before logical properties and `vh` fallbacks before `dvh` declarations.
 * 4. Runs LightningCSS targeting Chrome 70 / Safari 14 to downgrade `oklch()` colors to RGB/hex.
 */
function androidLegacyCssCompat(): Plugin {
  const splitTopLevel = (val: string, sep: 'space' | 'comma'): string[] => {
    const parts: string[] = [];
    let cur = '';
    let parenDepth = 0;
    let bracketDepth = 0;
    let quote: string | null = null;
    for (let i = 0; i < val.length; i += 1) {
      const ch = val[i];
      if (quote) {
        cur += ch;
        if (ch === '\\' && i + 1 < val.length) {
          cur += val[i + 1];
          i += 1;
        } else if (ch === quote) {
          quote = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        cur += ch;
        continue;
      }
      if (ch === '\\' && i + 1 < val.length) {
        cur += ch + val[i + 1];
        i += 1;
        continue;
      }
      if (ch === '(') parenDepth += 1;
      else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
      else if (ch === '[') bracketDepth += 1;
      else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
      const isSep =
        parenDepth === 0 &&
        bracketDepth === 0 &&
        (sep === 'comma' ? ch === ',' : /\s/.test(ch));
      if (isSep) {
        if (cur.trim()) {
          parts.push(sep === 'comma' ? cur.trim() : cur);
        }
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(sep === 'comma' ? cur.trim() : cur);
    return parts;
  };

  const findIsWhere = (sel: string): {start: number; openEnd: number; close: number} | null => {
    let bracketDepth = 0;
    let quote: string | null = null;
    for (let i = 0; i < sel.length; i += 1) {
      const ch = sel[i];
      if (quote) {
        if (ch === '\\' && i + 1 < sel.length) i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '\\' && i + 1 < sel.length) {
        i += 1;
        continue;
      }
      if (ch === '[') bracketDepth += 1;
      else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
      if (bracketDepth !== 0) continue;

      let matchLen = 0;
      if (sel.startsWith(':where(', i)) matchLen = 7;
      else if (sel.startsWith(':is(', i)) matchLen = 4;
      if (!matchLen) continue;

      let depth = 1;
      let innerQuote: string | null = null;
      let j = i + matchLen;
      while (j < sel.length && depth > 0) {
        const c = sel[j];
        if (innerQuote) {
          if (c === '\\' && j + 1 < sel.length) j += 1;
          else if (c === innerQuote) innerQuote = null;
        } else if (c === '"' || c === "'") {
          innerQuote = c;
        } else if (c === '\\' && j + 1 < sel.length) {
          j += 1;
        } else if (c === '(') {
          depth += 1;
        } else if (c === ')') {
          depth -= 1;
          if (depth === 0) return {start: i, openEnd: i + matchLen, close: j};
        }
        j += 1;
      }
    }
    return null;
  };

  const expandIsWhere = (sel: string, budget = 64): string[] => {
    const found = findIsWhere(sel);
    if (!found) return [sel];
    const prefix = sel.slice(0, found.start);
    const inner = sel.slice(found.openEnd, found.close);
    const suffix = sel.slice(found.close + 1);
    const branches = splitTopLevel(inner, 'comma');
    if (branches.length === 0) return [sel];
    const out: string[] = [];
    for (const branch of branches) {
      const candidate =
        prefix.endsWith(' ') && branch.startsWith('.dark ') && !prefix.trimStart().startsWith('.dark')
          ? `.dark ${prefix}${branch.slice(6)}${suffix}`
          : `${prefix}${branch}${suffix}`;
      const expanded = expandIsWhere(candidate, Math.max(1, budget - out.length));
      for (const item of expanded) {
        if (!out.includes(item)) out.push(item);
        if (out.length >= budget) return out;
      }
    }
    return out;
  };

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
        root.walkRules((rule) => {
          if (!rule.selector.includes(':where(') && !rule.selector.includes(':is(')) return;
          // Leave :-moz-focusring rules isolated so unsupported pseudo-classes don't poison valid selectors.
          if (rule.selector.includes(':-moz-focusring')) return;
          const expanded: string[] = [];
          for (const sel of rule.selectors) {
            for (const item of expandIsWhere(sel)) {
              if (!expanded.includes(item)) expanded.push(item);
            }
          }
          if (expanded.length > 0) {
            rule.selectors = expanded;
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
          'padding-block-start': 'padding-top',
          'padding-block-end': 'padding-bottom',
          'margin-inline-start': 'margin-left',
          'margin-inline-end': 'margin-right',
          'margin-block-start': 'margin-top',
          'margin-block-end': 'margin-bottom',
          'inset-inline-start': 'left',
          'inset-inline-end': 'right',
          'inset-block-start': 'top',
          'inset-block-end': 'bottom',
        };
        root.walkDecls((decl) => {
          const pair = logicalShims[decl.prop];
          if (pair) {
            const parts = splitTopLevel(decl.value.trim(), 'space');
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
  let appVersion = '1.0.3';
  try {
    const pkgRaw = fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8');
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
          shortcuts: [
            {
              name: 'Shorts',
              short_name: 'Shorts',
              url: '/shorts',
              icons: [{src: '/icon-192x192.png', sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'ស្វែងរក',
              short_name: 'ស្វែងរក',
              url: '/search',
              icons: [{src: '/icon-192x192.png', sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'ការជាវ',
              short_name: 'ការជាវ',
              url: '/subscriptions',
              icons: [{src: '/icon-192x192.png', sizes: '192x192', type: 'image/png'}],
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
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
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
        '@': path.resolve(import.meta.dirname, '.'),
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
