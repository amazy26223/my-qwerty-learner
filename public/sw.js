/* Qwerty Learner — 手机端 Service Worker
 *
 * 目的：
 *   1. 让站点满足「可安装」条件（Android Chrome 装成 WebAPK / 添加到主屏幕）
 *   2. 断网也能打开 /m 背单词：应用壳 + 词典 + 音效 + 听过的有道发音按需缓存
 *
 * 策略：
 *   - 页面导航：network-first（部署完立即拿新版本），失败时回退到缓存的 index.html
 *   - 同源静态资源（js/css/字体/图片/词典 json/本地音效）：stale-while-revalidate
 *   - 有道词典发音（dict.youdao.com/dictvoice）：cache-first（支持 opaque 响应，上限 180 条），听过的词断网也能播
 *   - 其它跨域请求（GitHub Contents API 等）：一律不拦，避免把鉴权请求写进缓存
 *
 * 构建会将离线资源清单和发行标识写入此 Worker。
 */
const VERSION = 'v4'
const RELEASE = /* build-release */ null
const PRECACHE = /* build-precache */ []
const scope = self.registration.scope
const CACHE_PREFIX = `qwerty:${new URL(scope).pathname}:`
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}-${RELEASE}`
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${VERSION}`
const AUDIO_CACHE = `${CACHE_PREFIX}audio-${VERSION}`
const MAX_AUDIO_ENTRIES = 180

const SHELL_URLS = new Set(PRECACHE.map(([name]) => new URL(name, scope).href))

async function installShell() {
  if (!RELEASE || !SHELL_URLS.has(`${scope}index.html`)) throw new Error('Offline shell manifest is missing')
  const cache = await caches.open(SHELL_CACHE)
  try {
    for (let offset = 0; offset < PRECACHE.length; offset += 6) {
      // Verify the bytes, including anything a CDN might return as a successful
      // fallback page, before committing the batch to this release's cache.
      const batch = await Promise.all(PRECACHE.slice(offset, offset + 6).map(async ([name, expected]) => {
        const url = new URL(name, scope).href
        const response = await fetch(url, { cache: 'reload', redirect: 'error' })
        if (response.status !== 200) throw new Error(`Offline resource unavailable: ${name}`)
        const bytes = await response.clone().arrayBuffer()
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
        if (actual !== expected) throw new Error(`Offline resource changed: ${name}`)
        return [url, response]
      }))
      for (const [url, response] of batch) await cache.put(url, response)
    }
  } catch (error) {
    await caches.delete(SHELL_CACHE)
    throw error
  }
  await self.skipWaiting()
}

self.addEventListener('install', (event) => {
  event.waitUntil(installShell())
})

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([SHELL_CACHE, RUNTIME_CACHE, AUDIO_CACHE])
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && !activeCaches.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.migrationProtocol !== 'cet6-migration-v1' || !event.ports[0] || !event.source?.id) return
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const appClients = clients.filter((client) => new URL(client.url).origin === self.location.origin)
      event.ports[0].postMessage(appClients.length === 1 && appClients[0].id === event.source.id)
    }),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // 有道单词发音（纯公开只读音频，无鉴权）：缓存听过的词，断网也能发音
  if (url.origin === 'https://dict.youdao.com' && url.pathname === '/dictvoice') {
    event.respondWith(cacheFirstAudio(request))
    return
  }

  // 其它跨域（GitHub Contents API 等）一律不缓存，避免把鉴权请求写进缓存
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    if (url.href.startsWith(`${scope}m/`) && url.pathname.endsWith('/m/')) {
      // The cached entry points to relative assets under the deployment root.
      url.pathname = url.pathname.slice(0, -1)
      event.respondWith(Response.redirect(url.href, 302))
      return
    }
    if (url.searchParams.get('cet6Migration') === '1') {
      event.respondWith(fetch(request, { cache: 'no-store' }))
      return
    }
    event.respondWith(networkFirst(request))
    return
  }

  url.search = ''
  if (SHELL_URLS.has(url.href)) {
    event.respondWith(caches.open(SHELL_CACHE).then(async (cache) => (await cache.match(url.href)) || fetch(request)))
    return
  }

  if (/\.(?:js|mjs|css|woff2?|ttf|png|svg|jpe?g|webp|ico|json|wav|mp3)$/i.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request))
  }
})

async function networkFirst(request) {
  try {
    // Never replace the verified release shell with HTML from a later deploy.
    return await fetch(request)
  } catch (error) {
    const cache = await caches.open(SHELL_CACHE)
    const cached = (await cache.match(request)) || (await cache.match(`${scope}index.html`)) || (await cache.match(scope))
    if (cached) return cached
    throw error
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE)
  const cached = await cache.match(request)
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone())
      return response
    })
    .catch(() => undefined)

  if (cached) return cached
  const response = await network
  return response || Response.error()
}

async function cacheFirstAudio(request) {
  const cache = await caches.open(AUDIO_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached

  try {
    const response = await fetch(request)
    // Audio 元素触发的跨域请求可能是 opaque（status=0），这类响应同样可以安全缓存
    if (response && (response.ok || response.type === 'opaque')) {
      cache.put(request, response.clone()).then(() => trimCache(cache, MAX_AUDIO_ENTRIES))
    }
    return response
  } catch {
    return Response.error()
  }
}

async function trimCache(cache, maxEntries) {
  try {
    const keys = await cache.keys()
    if (keys.length <= maxEntries) return
    const overflow = keys.length - maxEntries
    for (let i = 0; i < overflow; i++) {
      await cache.delete(keys[i])
    }
  } catch {
    // 清理失败不影响主流程
  }
}
