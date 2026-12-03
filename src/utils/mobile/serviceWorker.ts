import { getDeployBasePath } from '@/utils/deployBase'

/**
 * 注册手机端 Service Worker（只在生产构建里做）
 *
 * - 让 Android Chrome / Edge 判定站点「可安装」，并支持断网打开 /m
 * - 开发环境不注册，避免缓存住 vite 的模块导致热更新失效
 * - sw.js 放在 public/ 根目录，构建后位于部署基路径下，scope 默认就是该目录
 */
export function registerMobileServiceWorker() {
  if (typeof window === 'undefined') return
  if (!('serviceWorker' in navigator)) return
  if (process.env.NODE_ENV !== 'production') return

  const base = getDeployBasePath()
  const swUrl = `${base}/sw.js`
  const scope = `${base}/`

  const register = () => {
    navigator.serviceWorker.register(swUrl, { scope }).catch((error) => {
      // 注册失败不影响正常使用（只是不能离线），不要在控制台刷红字
      console.warn('[sw] 离线缓存注册失败', error)
    })
  }

  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
