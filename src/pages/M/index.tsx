import ChapterScreen from './components/ChapterScreen'
import HomeScreen from './components/HomeScreen'
import PracticeScreen from './components/PracticeScreen'
import ResultScreen from './components/ResultScreen'
import StatsScreen from './components/StatsScreen'
import SyncPanel from './components/SyncPanel'
import { usePronunciation } from './hooks/usePronunciation'
import type { MobileScreen, RoundResult } from './types'
import { isOpenDarkModeAtom } from '@/store'
import type { CloudSyncConfig } from '@/utils/cloud-sync'
import {
  MOBILE_DICTS,
  MOBILE_ROUND_SIZE,
  MOBILE_ROUND_SIZES,
  computeMobileOverview,
  getChapterWords,
  getMobileSyncStatus,
  loadChapterBundle,
  loadCrossDeviceStats,
  loadMobileReviews,
  loadMobileSyncConfig,
  loadPracticeSessionsLite,
  loadSpeakConfig,
  prepareCustomWordsRound,
  prepareReviewRound,
  previewReviewPools,
  recordRoundFinished,
  saveMobileSyncConfig,
  saveSpeakConfig,
  syncMobileData,
} from '@/utils/mobile'
import type {
  ChapterProgress,
  ChapterSummary,
  CrossDeviceStatsBundle,
  MobileDictId,
  MobileMode,
  MobileOverview,
  MobileQuestion,
  MobileSpeakConfig,
  MobileSpeakType,
  MobileSyncStatus,
  QueueBreakdown,
} from '@/utils/mobile'
import { useAtom } from 'jotai'
import { BarChart3, Home, Layers } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 手机端点按背词页（/m）
 *
 * 四态：home（首页）/ stats（跨端统计）/ practice（练习）/ result（结算）。
 * - 练习：音节词块（推荐）/ 字母块拼词 / 四选一，全部由真实数据选词（错词优先 + 阶梯 SRS + 新词）
 * - 统计：手机 + 电脑跨端汇总（连续天数、14 天趋势、高频错词、易错字母）
 */
type Pools = QueueBreakdown & { total: number }

const PREF_KEY = 'mobilePrefs:v1'

type MobilePrefs = { dictId: MobileDictId; mode: MobileMode; roundSize: number; speak: MobileSpeakConfig }

function loadPrefs(): MobilePrefs {
  const fallback: MobilePrefs = {
    dictId: 'cet6',
    mode: 'chunk',
    roundSize: MOBILE_ROUND_SIZE,
    speak: loadSpeakConfig(),
  }
  try {
    const raw = localStorage.getItem(PREF_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<MobilePrefs>
    const dictId: MobileDictId = parsed.dictId === 'cet4' || parsed.dictId === 'cet6' ? parsed.dictId : fallback.dictId
    const mode: MobileMode = parsed.mode === 'chunk' || parsed.mode === 'spell' || parsed.mode === 'choice' ? parsed.mode : fallback.mode
    const roundSize =
      typeof parsed.roundSize === 'number' && (MOBILE_ROUND_SIZES as readonly number[]).includes(parsed.roundSize)
        ? parsed.roundSize
        : fallback.roundSize
    return { dictId, mode, roundSize, speak: loadSpeakConfig() }
  } catch {
    return fallback
  }
}

function savePrefs(prefs: MobilePrefs) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs))
  } catch {
    // 隐私模式忽略
  }
}

export default function MobilePracticePage() {
  const initialPrefs = useRef<MobilePrefs | null>(null)
  if (initialPrefs.current === null) initialPrefs.current = loadPrefs()

  const [screen, setScreen] = useState<MobileScreen>('home')
  const [dictId, setDictId] = useState<MobileDictId>(initialPrefs.current.dictId)
  const [mode, setMode] = useState<MobileMode>(initialPrefs.current.mode)
  const [roundSize, setRoundSize] = useState<number>(initialPrefs.current.roundSize)
  const [speak, setSpeak] = useState<MobileSpeakConfig>(initialPrefs.current.speak)
  const [questions, setQuestions] = useState<MobileQuestion[]>([])
  const [result, setResult] = useState<RoundResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pools, setPools] = useState<Pools | null>(null)
  const [homeOverview, setHomeOverview] = useState<MobileOverview | null>(null)

  // 章节进度（电脑 + 手机合并）
  const [chapters, setChapters] = useState<ChapterProgress[] | null>(null)
  const [chapterSummary, setChapterSummary] = useState<ChapterSummary | null>(null)
  const [chaptersLoading, setChaptersLoading] = useState(false)
  const [startingChapter, setStartingChapter] = useState<number | null>(null)
  const chapterWordsRef = useRef<Record<string, string[]>>({})

  useEffect(() => {
    savePrefs({ dictId, mode, roundSize, speak })
  }, [dictId, mode, roundSize, speak])

  // 首次进入就把发音默认值落盘，后续刷新/换设备时读得到一致配置
  useEffect(() => {
    saveSpeakConfig(speak)
    // 只在挂载时写一次；之后的改动由各交互自己持久化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 统计页数据
  const [stats, setStats] = useState<CrossDeviceStatsBundle | null>(null)
  const [statsLoading, setStatsLoading] = useState(false)
  const [startingWeakRound, setStartingWeakRound] = useState(false)

  // 深色模式（与桌面端共用 jotai atom）
  const [isOpenDarkMode, setIsOpenDarkMode] = useAtom(isOpenDarkModeAtom)
  useEffect(() => {
    if (isOpenDarkMode) document.documentElement.classList.add('dark')
    else document.documentElement.classList.remove('dark')
  }, [isOpenDarkMode])

  // 云同步状态（与电脑共用同一份配置）
  const [syncConfig, setSyncConfig] = useState<CloudSyncConfig>(() => loadMobileSyncConfig())
  const [syncStatus, setSyncStatus] = useState<MobileSyncStatus>(() => getMobileSyncStatus())
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)

  const { play, stop } = usePronunciation(speak.type)

  // 防止连点「开始/重试」时旧请求后到，把新状态覆盖掉
  const requestRef = useRef(0)

  const loadStats = useCallback(async () => {
    setStatsLoading(true)
    try {
      const bundle = await loadCrossDeviceStats(dictId)
      setStats(bundle)
    } catch {
      setStats(null)
    } finally {
      setStatsLoading(false)
    }
  }, [dictId])

  const loadChapters = useCallback(async () => {
    setChaptersLoading(true)
    try {
      const bundle = await loadChapterBundle(dictId)
      setChapters(bundle.chapters)
      setChapterSummary(bundle.summary)
      const map: Record<string, string[]> = {}
      for (const item of bundle.chapters) {
        map[String(item.chapter)] = getChapterWords(bundle.dictWords, item.chapter).map((w) => w.name)
      }
      chapterWordsRef.current = map
    } catch {
      setChapters([])
      setChapterSummary(null)
    } finally {
      setChaptersLoading(false)
    }
  }, [dictId])

  const refreshPools = useCallback(async () => {
    try {
      const [next, allReviews, sessions] = await Promise.all([previewReviewPools(dictId), loadMobileReviews(), loadPracticeSessionsLite()])
      setPools(next)
      setHomeOverview(computeMobileOverview(allReviews, sessions))
      void loadChapters()
    } catch {
      setPools(null)
    }
  }, [dictId, loadChapters])

  useEffect(() => {
    void refreshPools()
  }, [refreshPools])

  const startRound = useCallback(async () => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId

    setLoading(true)
    setError(null)

    try {
      const round = await prepareReviewRound(dictId, mode, roundSize)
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
  }, [dictId, mode, roundSize])

  /** 专练一批词（本轮错词 / 高频错词） */
  const startCustomRound = useCallback(
    async (wordNames: string[]) => {
      if (wordNames.length === 0) return
      const requestId = requestRef.current + 1
      requestRef.current = requestId

      setStartingWeakRound(true)
      setError(null)
      try {
        const round = await prepareCustomWordsRound(dictId, mode, wordNames)
        if (requestId !== requestRef.current) return
        if (round.empty) {
          setError('这些词不在当前词典里，换个词典试试')
          return
        }
        setQuestions(round.questions)
        setResult(null)
        setScreen('practice')
      } catch {
        if (requestId === requestRef.current) setError('词库加载失败，请检查网络后重试')
      } finally {
        if (requestId === requestRef.current) setStartingWeakRound(false)
      }
    },
    [dictId, mode],
  )

  /** 练习结算：记一轮完成 → 结果页；若开了自动同步，后台推一次 */
  const handleFinish = useCallback(
    (nextResult: RoundResult) => {
      stop()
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
    [refreshPools, stop],
  )

  const goHome = useCallback(() => {
    stop()
    setScreen('home')
    setError(null)
    void refreshPools()
  }, [refreshPools, stop])

  const goChapters = useCallback(() => {
    stop()
    setScreen('chapters')
    void loadChapters()
  }, [loadChapters, stop])

  const goStats = useCallback(() => {
    stop()
    setScreen('stats')
    void loadStats()
  }, [loadStats, stop])

  const startChapterRound = useCallback(
    (chapter: number) => {
      const words = chapterWordsRef.current[String(chapter)] ?? []
      if (words.length === 0) return
      setStartingChapter(chapter)
      void startCustomRound(words).finally(() => setStartingChapter(null))
    },
    [startCustomRound],
  )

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
        if (syncResult.dataChanged) {
          void refreshPools()
          if (screen === 'stats') void loadStats()
        }
        // 重新读一次配置：同步过程中开关等字段可能被写回
        setSyncConfig(loadMobileSyncConfig())
      })
      .finally(() => setSyncBusy(false))
  }, [loadStats, refreshPools, screen])

  const handleSelectDict = useCallback((id: MobileDictId) => {
    setDictId(id)
    setError(null)
  }, [])

  const handleSelectMode = useCallback((nextMode: MobileMode) => {
    setMode(nextMode)
    setError(null)
  }, [])

  const handleToggleAutoSpeak = useCallback(() => {
    setSpeak((old) => saveSpeakConfig({ ...old, autoSpeak: !old.autoSpeak }))
  }, [])

  const handleSelectSpeakType = useCallback(
    (type: MobileSpeakType) => {
      setSpeak((old) => saveSpeakConfig({ ...old, type }))
      // 点一下就试听，显式传新口音：此时 state 还没更新，不能依赖闭包里的旧 type
      play('vocabulary', type)
    },
    [play],
  )

  const handleToggleDark = useCallback(() => {
    setIsOpenDarkMode((old) => !old)
  }, [setIsOpenDarkMode])

  const dictLabel = MOBILE_DICTS.find((dict) => dict.id === dictId)?.label ?? 'CET-6'
  const showBottomNav = screen === 'home' || screen === 'chapters' || screen === 'stats'

  return (
    <div className="min-h-[100dvh] bg-gray-50 text-gray-900 transition-colors dark:bg-gray-900 dark:text-gray-100">
      {screen === 'home' && (
        <HomeScreen
          dictId={dictId}
          mode={mode}
          loading={loading}
          error={error}
          roundSize={roundSize}
          roundSizeOptions={MOBILE_ROUND_SIZES}
          pools={pools ?? undefined}
          overview={homeOverview}
          autoSpeak={speak.autoSpeak}
          speakType={speak.type}
          darkMode={isOpenDarkMode}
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
          onSelectRoundSize={setRoundSize}
          onToggleAutoSpeak={handleToggleAutoSpeak}
          onSelectSpeakType={handleSelectSpeakType}
          onToggleDark={handleToggleDark}
          onStart={() => {
            void startRound()
          }}
        />
      )}

      {screen === 'chapters' && (
        <ChapterScreen
          dictLabel={dictLabel}
          chapters={chapters}
          summary={chapterSummary}
          loading={chaptersLoading}
          startingChapter={startingChapter}
          onRefresh={() => {
            void loadChapters()
          }}
          onPracticeChapter={startChapterRound}
        />
      )}

      {screen === 'stats' && (
        <StatsScreen
          dictLabel={dictLabel}
          stats={stats}
          loading={statsLoading}
          startingWeakRound={startingWeakRound}
          onRefresh={() => {
            void loadStats()
          }}
          onSpeak={play}
          onPracticeWeakWords={(words) => {
            void startCustomRound(words)
          }}
        />
      )}

      {screen === 'practice' && questions.length > 0 && (
        <PracticeScreen
          questions={questions}
          dictId={dictId}
          mode={mode}
          autoSpeak={speak.autoSpeak}
          speakType={speak.type}
          onExit={goHome}
          onFinish={handleFinish}
        />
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
          onPracticeWrong={() => {
            void startCustomRound(result.wrongWords.map((w) => w.name))
          }}
          onSpeak={play}
          onHome={goHome}
        />
      )}

      {/* 底部 Tab 栏：首页 / 统计（仅在这两个页面显示） */}
      {showBottomNav && (
        <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-gray-800 dark:bg-gray-900/95">
          <div className="mx-auto flex w-full max-w-md items-center justify-around">
            <button
              type="button"
              onClick={goHome}
              aria-current={screen === 'home' ? 'page' : undefined}
              className={[
                'flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium transition',
                screen === 'home' ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-400 dark:text-gray-500',
              ].join(' ')}
            >
              <Home className="h-5 w-5" aria-hidden="true" />
              背词
            </button>
            <button
              type="button"
              onClick={goChapters}
              aria-current={screen === 'chapters' ? 'page' : undefined}
              className={[
                'flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium transition',
                screen === 'chapters' ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-400 dark:text-gray-500',
              ].join(' ')}
            >
              <Layers className="h-5 w-5" aria-hidden="true" />
              章节
            </button>
            <button
              type="button"
              onClick={goStats}
              aria-current={screen === 'stats' ? 'page' : undefined}
              className={[
                'flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium transition',
                screen === 'stats' ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-400 dark:text-gray-500',
              ].join(' ')}
            >
              <BarChart3 className="h-5 w-5" aria-hidden="true" />
              统计
            </button>
          </div>
        </nav>
      )}
    </div>
  )
}
