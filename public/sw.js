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
 * 改动这个文件时把 VERSION 加一位，activate 里会清掉旧缓存。
 */
const VERSION = 'v2'
const SHELL_CACHE = `qwerty-shell-${VERSION}`
const RUNTIME_CACHE = `qwerty-runtime-${VERSION}`
const AUDIO_CACHE = `qwerty-audio-${VERSION}`
const MAX_AUDIO_ENTRIES = 180

const scope = self.registration.scope
const SHELL_URLS = [
  scope,
  `${scope}index.html`,
  `${scope}manifest.json`,
  `${scope}favicon.ico`,
  `${scope}android-chrome-192x192.png`,
  `${scope}android-chrome-512x512.png`,
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([SHELL_CACHE, RUNTIME_CACHE, AUDIO_CACHE])
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !activeCaches.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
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
    event.respondWith(networkFirst(request))
    return
  }

  if (/\.(?:js|mjs|css|woff2?|ttf|png|svg|jpe?g|webp|ico|json|wav|mp3)$/i.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request))
  }
})

async function networkFirst(request) {
  try {
    const response = await fetch(request)
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE)
      // 统一用固定 key 存壳，避免 ?v=xxx 这类查询串把缓存撑成几十份
      cache.put(`${scope}index.html`, response.clone())
    }
    return response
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
