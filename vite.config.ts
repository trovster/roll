import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'

/** Emits sw.js: precaches every built and public file so the game runs offline once it has loaded online. */
const offline = {
  name: 'offline',
  apply: 'build' as const,
  generateBundle(_: unknown, bundle: Record<string, unknown>) {
    const list = (dir: string): string[] =>
      readdirSync(`public/${dir}`, { withFileTypes: true }).flatMap((e) =>
        e.name.startsWith('.') ? [] : e.isDirectory() ? list(`${dir}${e.name}/`) : [`${dir}${e.name}`],
      )
    const pub = list('').filter((f) => !f.startsWith('assets/startup/')) // launch images are only read by iOS at install
    const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html'), ...pub].sort()
    // Built files have hashed names. index.html and the public files don't, so hash their contents too.
    const hash = createHash('sha1').update(JSON.stringify(files))
    for (const f of ['index.html', 'brand/splash.svg', 'vite.config.ts', ...pub.map((f) => `public/${f}`)]) hash.update(readFileSync(f))
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: `const CACHE = 'roll-${hash.digest('hex').slice(0, 10)}'
const FILES = ${JSON.stringify(files)}
self.addEventListener('install', (e) => {
  // no-cache: check with the server, or a file the browser still holds from the last version ends up in this one
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('roll-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return
  e.respondWith(caches.match(e.request, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(e.request).catch(() => e.request.mode === 'navigate' ? caches.match('./') : Response.error())))
})
`,
    } as never)
  },
}

/** Fetches the script itself, counting the bytes as they arrive, for the wheel on the loading screen. It runs from memory, so it's never fetched twice. */
const loader = {
  name: 'loader',
  apply: 'build' as const,
  transformIndexHtml: {
    order: 'post' as const,
    handler(html: string, { bundle = {} }: { bundle?: Record<string, { code?: string }> }) {
      const tag = /\s*<script type="module" crossorigin src="([^"]+)"><\/script>/, file = tag.exec(html)?.[1], [script, ...more] = Object.values(bundle).filter((f) => f.code)
      if (!file || !script?.code || more.length) throw new Error('The loader expects one script')
      return html.replace(tag, '').replace('</body>', `  <script>
      (async () => {
        const answer = await fetch('${file}'), parts = []
        if (!answer.ok) throw new Error(answer.statusText)
        let got = 0
        // The last tenth is for building the park and the skater.
        for (let reader = answer.body.getReader(), part; !(part = await reader.read()).done;) { parts.push(part.value); loaded((got += part.value.length) / ${Buffer.byteLength(script.code)} * 0.9) }
        await import(URL.createObjectURL(new Blob(parts, { type: 'text/javascript' })))
      })().catch(error => { console.error(error); failed("Roll didn't finish loading. Check your connection, then reload.") })
    </script>
  </body>`)
    },
  },
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')
  const site = (env.VITE_SITE_URL || 'https://roll.games.trovster.com/').replace(/\/?$/, '/')
  return {
    // Works at a domain root or a GitHub Pages repository subpath.
    base: './',
    server: { host: '0.0.0.0', allowedHosts: ['roll.test'] },
    plugins: [offline, loader, { name: 'site-metadata', transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', site).replace('__SPLASH__', readFileSync('brand/splash.svg', 'utf8').trim()) }],
    build: {
      chunkSizeWarningLimit: 900, // three.js
      rolldownOptions: {
        output: {
          entryFileNames: 'assets/ui/[name]-[hash].js',
          assetFileNames: (asset) => `assets/${/\.css$/.test(asset.names[0] ?? '') ? 'css' : 'ui'}/[name]-[hash][extname]`,
        },
      },
    },
  }
})
