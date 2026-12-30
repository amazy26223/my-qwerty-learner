import Loading from './components/Loading'
import './index.css'
import { ErrorBook } from './pages/ErrorBook'
import { FriendLinks } from './pages/FriendLinks'
import TypingPage from './pages/Typing'
import { isOpenDarkModeAtom } from '@/store'
import { bootstrapMigration, migrationPaused } from '@/utils/cet6-migration/gate'
import { initCloudSyncOnFocus, initCloudSyncOnStartup } from '@/utils/cloud-sync'
import { getDeployBasePath } from '@/utils/deployBase'
import { registerMobileServiceWorker } from '@/utils/mobile/serviceWorker'
import { initPracticeSessions } from '@/utils/practice'
import { Analytics } from '@vercel/analytics/react'
import 'animate.css'
import { useAtomValue } from 'jotai'
import mixpanel from 'mixpanel-browser'
import process from 'process'
import React, { Suspense, lazy, useEffect, useState } from 'react'
import 'react-app-polyfill/stable'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

const AnalysisPage = lazy(() => import('./pages/Analysis'))
const GalleryPage = lazy(() => import('./pages/Gallery-N'))
const RecordsPage = lazy(() => import('./pages/Records'))
const MobilePracticePage = lazy(() => import('./pages/M'))
const Cet6Migration = lazy(() => import('./pages/Migration'))
const migrating = bootstrapMigration()

if (!migrating && process.env.NODE_ENV === 'production') {
  // for prod
  mixpanel.init('bdc492847e9340eeebd53cc35f321691')
} else if (!migrating) {
  // for dev
  mixpanel.init('5474177127e4767124c123b2d7846e2a', { debug: true })
}

// 这个修改版不向第三方上报使用数据: 这两个 token 是上游作者的 Mixpanel 项目,
// 继续上报等于把本机练习数据写进别人的统计里。初始化后立刻 disable(), 让所有 track 变成空操作
// (保留 init 是为了不让散落各处的 mixpanel.track 调用抛错)。
if (!migrating) mixpanel.disable()

function Root() {
  const darkMode = useAtomValue(isOpenDarkModeAtom)
  useEffect(() => {
    darkMode ? document.documentElement.classList.add('dark') : document.documentElement.classList.remove('dark')
  }, [darkMode])

  const [isMobile, setIsMobile] = useState(window.innerWidth <= 600)

  useEffect(() => {
    const handleResize = () => {
      // Routes already switch on this flag. Reloading here drops the
      // current practice and, on GitHub Pages, leaves the basename.
      setIsMobile(window.innerWidth <= 600)
    }

    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    // 学习记录: 先用已有的 wordRecords/chapterRecords 重建历史会话(只读原始记录),
    // 再启动实时记录器。顺序很重要——回填必须早于记录器挂上 Dexie 写入钩子。
    // 完成后再启动云同步, 避免整库导入和回填抢同一批表 (导入会 clearTablesBeforeImport)。
    if (migrationPaused()) return
    initPracticeSessions()
      .catch(() => undefined)
      .finally(() => {
        if (migrationPaused()) return
        // 云同步: 启动时后台拉取云端较新的数据 (可在 设置 → 数据 中配置/关闭)
        initCloudSyncOnStartup()
        // 云同步: 切回页面时自动检查云端更新 (别的设备练完上传后, 这台电脑无需手动刷新)
        initCloudSyncOnFocus()
      })
  }, [])

  useEffect(() => {
    // 手机端离线缓存 / 让站点可安装 (仅生产构建注册)
    registerMobileServiceWorker()
  }, [])

  // GitHub Pages 部署时按实际访问路径推导路由 basename (上游写死了官方站仓库名)
  const pagesBaseName = getDeployBasePath()

  return (
    <React.StrictMode>
      <BrowserRouter basename={pagesBaseName}>
        <Suspense fallback={<Loading />}>
          <Routes>
            {/* 手机端点按背词页: 手机和桌面都允许直接访问(方便在电脑上预览/调试) */}
            <Route path="/m" element={<MobilePracticePage />} />
            {isMobile ? (
              // 手机默认进点按背词页; 原来的宣传页保留在 /mobile 可手动访问
              <Route path="/*" element={<Navigate to="/m" replace />} />
            ) : (
              <>
                <Route index element={<TypingPage />} />
                <Route path="/gallery" element={<GalleryPage />} />
                <Route path="/analysis" element={<AnalysisPage />} />
                <Route path="/records" element={<RecordsPage />} />
                <Route path="/error-book" element={<ErrorBook />} />
                <Route path="/friend-links" element={<FriendLinks />} />
                <Route path="/*" element={<Navigate to="/" />} />
              </>
            )}
            {/* 上游的宣传落地页已不再使用，/mobile 统一跳到点按背词页 */}
            <Route path="/mobile" element={<Navigate to="/m" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
      {/* Vercel 统计脚本仅存在于 Vercel 部署上, GitHub Pages 下请求会 404, 故按部署环境关闭 */}
      {REACT_APP_DEPLOY_ENV !== 'pages' && <Analytics />}
    </React.StrictMode>
  )
}

const container = document.getElementById('root')
if (container) {
  if (migrating) registerMobileServiceWorker()
  createRoot(container).render(
    migrating ? (
      <Suspense fallback={<Loading />}>
        <Cet6Migration />
      </Suspense>
    ) : (
      <Root />
    ),
  )
}
