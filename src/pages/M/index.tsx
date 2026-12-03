import HomeScreen from './components/HomeScreen'
import PracticeScreen from './components/PracticeScreen'
import ResultScreen from './components/ResultScreen'
import type { MobileScreen, RoundResult } from './types'
import { MOBILE_DICTS, MOBILE_ROUND_SIZE, prepareRound, recordRoundFinished } from '@/utils/mobile'
import type { MobileDictId, MobileMode, MobileQuestion } from '@/utils/mobile'
import { useCallback, useRef, useState } from 'react'

/**
 * 手机端点按背词页（/m）
 *
 * 单页三态：home → practice → result，用 useState 切，不拆路由。
 * 练习数据全部来自 @/utils/mobile，这里只负责编排与本地交互状态。
 */
export default function MobilePracticePage() {
  const [screen, setScreen] = useState<MobileScreen>('home')
  const [dictId, setDictId] = useState<MobileDictId>('cet6')
  const [mode, setMode] = useState<MobileMode>('spell')
  const [questions, setQuestions] = useState<MobileQuestion[]>([])
  const [result, setResult] = useState<RoundResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 防止连点「开始/重试」时旧请求后到，把新状态覆盖掉
  const requestRef = useRef(0)

  const startRound = useCallback(async () => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId

    setLoading(true)
    setError(null)

    try {
      const { questions: nextQuestions } = await prepareRound(dictId, mode)
      if (requestId !== requestRef.current) return

      if (nextQuestions.length === 0) {
        setError('词库里暂时没有可用的单词，请稍后重试')
        return
      }

      setQuestions(nextQuestions)
      setResult(null)
      setScreen('practice')
    } catch {
      if (requestId === requestRef.current) setError('词库加载失败，请检查网络后重试')
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [dictId, mode])

  /** 练习页结算：记录一次「本轮完成」并进入结果页 */
  const handleFinish = useCallback((nextResult: RoundResult) => {
    setResult(nextResult)
    setScreen('result')
    // 放在状态切换处而不是 ResultScreen 的 effect 里：
    // React 18 StrictMode 会重复执行 mount effect，会让轮次被记两次。
    recordRoundFinished()
  }, [])

  const goHome = useCallback(() => {
    setScreen('home')
    setError(null)
  }, [])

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
          onSelectDict={handleSelectDict}
          onSelectMode={handleSelectMode}
          onStart={() => {
            void startRound()
          }}
        />
      )}

      {screen === 'practice' && questions.length > 0 && <PracticeScreen questions={questions} onExit={goHome} onFinish={handleFinish} />}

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
