/* Qwerty Learner — 手机端 Service Worker
 *
 * 目的：
 *   1. 让站点满足「可安装」条件（Android Chrome 装成 WebAPK / 添加到主屏幕）
 *   2. 断网也能打开 /m 背单词：应用壳 + 词典 + 音效按需缓存
 *
 * 策略：
 *   - 页面导航：network-first（部署完立即拿新版本），失败时回退到缓存的 index.html
 *   - 带 hash 的静态资源（assets/*.js|css）：cache-first，文件名变了自然会重新下载
 *   - 词典 / 音效 / 图标：stale-while-revalidate（先用缓存，后台更新）
 *   - 跨域请求（GitHub API、有道发音）一律不拦，直接走网络
 *
 * 改动这个文件时把 VERSION 加一位，activate 里会清掉旧缓存。
 */
const VERSION = 'v1'
const SHELL_CACHE = `qwerty-shell-${VERSION}`
const RUNTIME_CACHE = `qwerty-runtime-${VERSION}`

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
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  // 跨域（GitHub Contents API、有道发音、GitHub Pages 统计等）不缓存，避免把鉴权请求写进缓存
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
