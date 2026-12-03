import HomeScreen from './components/HomeScreen'
import PracticeScreen from './components/PracticeScreen'
import ResultScreen from './components/ResultScreen'
import SyncPanel from './components/SyncPanel'
import type { MobileScreen, RoundResult } from './types'
import type { CloudSyncConfig } from '@/utils/cloud-sync'
import {
  MOBILE_DICTS,
  MOBILE_ROUND_SIZE,
  getMobileSyncStatus,
  loadMobileSyncConfig,
  prepareReviewRound,
  previewReviewPools,
  recordRoundFinished,
  saveMobileSyncConfig,
  syncMobileData,
} from '@/utils/mobile'
import type { MobileDictId, MobileMode, MobileQuestion, MobileSyncStatus, QueueBreakdown } from '@/utils/mobile'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 手机端点按背词页（/m）
 *
 * 单页三态：home → practice → result。
 * 题目来自真实数据：桌面端 wordRecords（云同步拉下来的错词）+ 手机 mobileReviews（到期/已掌握）。
 */
type Pools = QueueBreakdown & { total: number }

export default function MobilePracticePage() {
  const [screen, setScreen] = useState<MobileScreen>('home')
  const [dictId, setDictId] = useState<MobileDictId>('cet6')
  const [mode, setMode] = useState<MobileMode>('spell')
  const [questions, setQuestions] = useState<MobileQuestion[]>([])
  const [result, setResult] = useState<RoundResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pools, setPools] = useState<Pools | null>(null)

  // 云同步状态（手机和电脑共用同一份配置）
  const [syncConfig, setSyncConfig] = useState<CloudSyncConfig>(() => loadMobileSyncConfig())
  const [syncStatus, setSyncStatus] = useState<MobileSyncStatus>(() => getMobileSyncStatus())
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)

  // 防止连点「开始/重试」时旧请求后到，把新状态覆盖掉
  const requestRef = useRef(0)

  const refreshPools = useCallback(async () => {
    try {
      const next = await previewReviewPools(dictId)
      setPools(next)
    } catch {
      setPools(null)
    }
  }, [dictId])

  useEffect(() => {
    void refreshPools()
  }, [refreshPools])

  const startRound = useCallback(async () => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId

    setLoading(true)
    setError(null)

    try {
      const round = await prepareReviewRound(dictId, mode, MOBILE_ROUND_SIZE)
      if (requestId !== requestRef.current) return

      if (round.empty || round.questions.length === 0) {
        setError('这个词典暂时没有可练的词，换个词典或先同步数据试试')
        return
      }

      setQuestions(round.questions)
      setResult(null)
      setScreen('practice')
    } catch {
      if (requestId === requestRef.current) setError('词库加载失败，请检查网络后重试')
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [dictId, mode])

  /** 练习结算：记一轮完成 → 结果页；若开了自动同步，后台推一次 */
  const handleFinish = useCallback(
    (nextResult: RoundResult) => {
      setResult(nextResult)
      setScreen('result')
      // 放在状态切换处而不是 ResultScreen 的 effect 里：StrictMode 会重复执行 mount effect
      recordRoundFinished()
      void refreshPools()

      const config = loadMobileSyncConfig()
      if (config.enabled && config.autoUpload) {
        setSyncBusy(true)
        syncMobileData()
          .then((syncResult) => setSyncMessage(syncResult.message))
          .finally(() => {
            setSyncStatus(getMobileSyncStatus())
            setSyncBusy(false)
          })
      }
    },
    [refreshPools],
  )

  const goHome = useCallback(() => {
    setScreen('home')
    setError(null)
    void refreshPools()
  }, [refreshPools])

  const handleSaveSyncConfig = useCallback((next: CloudSyncConfig) => {
    saveMobileSyncConfig(next)
    setSyncConfig(next)
    setSyncStatus(getMobileSyncStatus())
    setSyncMessage('配置已保存')
  }, [])

  const handleSyncNow = useCallback(() => {
    setSyncBusy(true)
    setSyncMessage(null)
    syncMobileData()
      .then((syncResult) => {
        setSyncMessage(syncResult.message)
        setSyncStatus(getMobileSyncStatus())
        if (syncResult.dataChanged) void refreshPools()
        // 重新读一次配置：同步过程中开关等字段可能被写回
        setSyncConfig(loadMobileSyncConfig())
      })
      .finally(() => setSyncBusy(false))
  }, [refreshPools])

  const handleSelectDict = useCallback((id: MobileDictId) => {
    setDictId(id)
    setError(null)
  }, [])

  const handleSelectMode = useCallback((nextMode: MobileMode) => {
    setMode(nextMode)
    setError(null)
  }, [])

  const dictLabel = MOBILE_DICTS.find((dict) => dict.id === dictId)?.label ?? 'CET-6'

  return (
    <div className="min-h-[100dvh] bg-gray-50 text-gray-900 dark:bg-gray-900 dark:text-gray-100">
      {screen === 'home' && (
        <HomeScreen
          dictId={dictId}
          mode={mode}
          loading={loading}
          error={error}
          roundSize={MOBILE_ROUND_SIZE}
          pools={pools ?? undefined}
          syncPanel={
            <SyncPanel
              config={syncConfig}
              lastSyncedAt={syncStatus.lastSyncedAt}
              busy={syncBusy}
              message={syncMessage}
              onSave={handleSaveSyncConfig}
              onSyncNow={handleSyncNow}
            />
          }
          onSelectDict={handleSelectDict}
          onSelectMode={handleSelectMode}
          onStart={() => {
            void startRound()
          }}
        />
      )}

      {screen === 'practice' && questions.length > 0 && (
        <PracticeScreen questions={questions} dictId={dictId} onExit={goHome} onFinish={handleFinish} />
      )}

      {screen === 'result' && result && (
        <ResultScreen
          result={result}
          dictLabel={dictLabel}
          mode={mode}
          restarting={loading}
          restartError={error}
          onRestart={() => {
            void startRound()
          }}
          onHome={goHome}
        />
      )}
    </div>
  )
}
