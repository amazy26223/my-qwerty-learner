import { MODE_OPTIONS } from '../constants'
import { migrationUrl } from '@/utils/cet6-migration/gate'
import { MOBILE_DICTS, SPEAK_TYPE_OPTIONS, accuracyOf, loadMobileProgress } from '@/utils/mobile'
import type { MobileDictId, MobileMode, MobileOverview, MobileProgress, MobileSpeakType, QueueBreakdown } from '@/utils/mobile'
import { BookOpenCheck, Check, ChevronRight, Moon, Sun, Volume2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

type Props = {
  dictId: MobileDictId
  mode: MobileMode
  loading: boolean
  error: string | null
  roundSize: number
  roundSizeOptions: readonly number[]
  /** 当前词库里「错词 / 到期 / 新词」的池子大小（同步来的真实数据） */
  pools?: QueueBreakdown & { total: number }
  /** IndexedDB + 桌面会话汇总的跨端统计（同步后立即生效） */
  overview?: MobileOverview | null
  /** 每换一个词自动发音 */
  autoSpeak: boolean
  /** 美音 / 英音 */
  speakType: MobileSpeakType
  /** 深色模式当前值 */
  darkMode: boolean
  /** 数据同步卡片（由页面注入，保持本组件纯展示） */
  syncPanel?: ReactNode
  onSelectDict: (id: MobileDictId) => void
  onSelectMode: (mode: MobileMode) => void
  onSelectRoundSize: (size: number) => void
  onToggleAutoSpeak: () => void
  onSelectSpeakType: (type: MobileSpeakType) => void
  onToggleDark: () => void
  onStart: () => void
}

/** 首页：今日数据 + 词典/模式/轮次选择 + 同步入口 + 开始按钮 */
export default function HomeScreen({
  dictId,
  mode,
  loading,
  error,
  roundSize,
  roundSizeOptions,
  pools,
  overview,
  autoSpeak,
  speakType,
  darkMode,
  syncPanel,
  onSelectDict,
  onSelectMode,
  onSelectRoundSize,
  onToggleAutoSpeak,
  onSelectSpeakType,
  onToggleDark,
  onStart,
}: Props) {
  // 每次回到首页都会重新挂载，这里读到的就是最新进度
  const [progress] = useState<MobileProgress>(() => loadMobileProgress())
  const { daily } = progress

  // 优先用 IndexedDB 真实跨端数据（新手机同步后立即有数），localStorage 作为即时兜底
  const localWords = Number.isFinite(daily.words) ? Math.max(0, Math.trunc(daily.words)) : 0
  const localStreak = Number.isFinite(progress.streakDays) ? Math.max(0, Math.trunc(progress.streakDays)) : 0
  const dbToday = overview?.today
  const useDbToday = Boolean(dbToday && dbToday.reviewCount >= localWords && dbToday.reviewCount > 0)

  const words = useDbToday && dbToday ? dbToday.reviewCount : localWords
  const rawAccuracy = useDbToday && dbToday ? dbToday.accuracy : accuracyOf(daily)
  const accuracy = Number.isFinite(rawAccuracy) ? Math.min(100, Math.max(0, Math.round(rawAccuracy))) : 0
  const streak = Math.max(localStreak, overview?.streakDays ?? 0)
  const rounds = Number.isFinite(daily.rounds) ? Math.max(0, Math.trunc(daily.rounds)) : 0

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-5 pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <header className="flex items-center gap-3 pb-6 pt-10">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/25">
          <BookOpenCheck className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-50">手机背词</h1>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">点一点，也能背</p>
        </div>
        <button
          type="button"
          onClick={onToggleDark}
          aria-label={darkMode ? '切换到浅色模式' : '切换到深色模式'}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-500 transition active:scale-95 active:bg-gray-100 dark:text-gray-400 dark:active:bg-gray-800"
        >
          {darkMode ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
        </button>
      </header>

      <section
        aria-label="今日学习数据"
        className="rounded-3xl bg-gradient-to-br from-indigo-500 to-violet-600 p-5 text-white shadow-lg shadow-indigo-600/20"
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-indigo-100">今日</p>
          <span className="rounded-full bg-white/20 px-2.5 py-1 text-xs text-indigo-50">已练 {rounds} 轮</span>
        </div>
        <div className="mt-4 grid grid-cols-3 divide-x divide-white/20 text-center">
          <div>
            <p className="text-2xl font-bold tabular-nums">{words}</p>
            <p className="mt-1 text-xs text-indigo-100">今日词数</p>
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{accuracy}%</p>
            <p className="mt-1 text-xs text-indigo-100">正确率</p>
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{streak}</p>
            <p className="mt-1 text-xs text-indigo-100">连续天数</p>
          </div>
        </div>
      </section>

      {pools && pools.total > 0 && (
        <div className="mt-3 flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
          <span>
            复习池：错词 <b className="text-rose-500 dark:text-rose-400">{pools.wrong}</b> · 到期{' '}
            <b className="text-amber-500 dark:text-amber-400">{pools.due}</b> · 新词{' '}
            <b className="text-indigo-500 dark:text-indigo-400">{pools.new}</b>
          </span>
          <span className="tabular-nums">{pools.total} 词可练</span>
        </div>
      )}

      <section className="mt-7" aria-labelledby="mobile-dict-title">
        <h2 id="mobile-dict-title" className="text-sm font-semibold text-gray-500 dark:text-gray-400">
          选择词典
        </h2>
        <div className="mt-3 flex gap-3">
          {MOBILE_DICTS.map((dict) => {
            const active = dict.id === dictId
            return (
              <button
                key={dict.id}
                type="button"
                onClick={() => onSelectDict(dict.id)}
                disabled={loading}
                aria-pressed={active}
                className={[
                  'min-h-[48px] flex-1 rounded-full border-2 px-2 text-xs font-semibold transition disabled:opacity-60 sm:px-4 sm:text-sm',
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm shadow-indigo-600/30 dark:border-indigo-500 dark:bg-indigo-500'
                    : 'border-gray-200 bg-white text-gray-700 active:border-indigo-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200',
                ].join(' ')}
              >
                {dict.label}
              </button>
            )
          })}
        </div>
      </section>

      <section className="mt-7" aria-labelledby="mobile-mode-title">
        <h2 id="mobile-mode-title" className="text-sm font-semibold text-gray-500 dark:text-gray-400">
          选择模式
        </h2>
        <div className="mt-3 flex flex-col gap-3">
          {MODE_OPTIONS.map((option) => {
            const active = option.id === mode
            const Icon = option.icon
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onSelectMode(option.id)}
                disabled={loading}
                aria-pressed={active}
                className={[
                  'flex min-h-[76px] items-center gap-4 rounded-2xl border-2 px-4 py-3 text-left transition disabled:opacity-60',
                  active
                    ? 'border-indigo-500 bg-indigo-50/80 ring-2 ring-indigo-500/20 dark:border-indigo-500 dark:bg-indigo-500/10'
                    : 'border-gray-200 bg-white active:border-indigo-300 dark:border-gray-700 dark:bg-gray-800',
                ].join(' ')}
              >
                <span
                  className={[
                    'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                    active
                      ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                      : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300',
                  ].join(' ')}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-base font-semibold text-gray-900 dark:text-gray-50">{option.title}</span>
                    {option.badge && (
                      <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
                        {option.badge}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{option.desc}</span>
                </span>
                <span
                  className={[
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border',
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                      : 'border-gray-300 dark:border-gray-600',
                  ].join(' ')}
                  aria-hidden="true"
                >
                  {active && <Check className="h-4 w-4" />}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="mt-6" aria-labelledby="mobile-size-title">
        <h2 id="mobile-size-title" className="text-sm font-semibold text-gray-500 dark:text-gray-400">
          每轮词数
        </h2>
        <div className="mt-2.5 flex gap-2">
          {roundSizeOptions.map((size) => {
            const active = size === roundSize
            return (
              <button
                key={size}
                type="button"
                onClick={() => onSelectRoundSize(size)}
                disabled={loading}
                aria-pressed={active}
                className={[
                  'min-h-[48px] flex-1 rounded-xl border-2 text-sm font-semibold transition disabled:opacity-60',
                  active
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-500/20 dark:text-indigo-300'
                    : 'border-gray-200 bg-white text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300',
                ].join(' ')}
              >
                {size} 词
              </button>
            )
          })}
        </div>
      </section>

      <section className="mt-6" aria-labelledby="mobile-speak-title">
        <h2 id="mobile-speak-title" className="text-sm font-semibold text-gray-500 dark:text-gray-400">
          发音
        </h2>

        <button
          type="button"
          onClick={onToggleAutoSpeak}
          disabled={loading}
          aria-pressed={autoSpeak}
          className="mt-2.5 flex min-h-[56px] w-full items-center gap-3 rounded-2xl border-2 border-gray-200 bg-white px-4 text-left transition active:border-indigo-300 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800"
        >
          <span
            className={[
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
              autoSpeak ? 'bg-indigo-600 text-white dark:bg-indigo-500' : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300',
            ].join(' ')}
          >
            <Volume2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-gray-900 dark:text-gray-50">自动发音</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              每换一个词自动读一遍，和电脑版一致
            </span>
          </span>
          <span
            aria-hidden="true"
            className={[
              'relative h-7 w-12 shrink-0 rounded-full transition-colors',
              autoSpeak ? 'bg-indigo-600 dark:bg-indigo-500' : 'bg-gray-300 dark:bg-gray-600',
            ].join(' ')}
          >
            <span
              className={[
                'absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all',
                autoSpeak ? 'left-[1.4rem]' : 'left-0.5',
              ].join(' ')}
            />
          </span>
        </button>

        <div className="mt-2.5 flex gap-2" role="group" aria-label="发音口音">
          {SPEAK_TYPE_OPTIONS.map((option) => {
            const active = option.id === speakType
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onSelectSpeakType(option.id)}
                disabled={loading}
                aria-pressed={active}
                className={[
                  'min-h-[48px] flex-1 rounded-xl border-2 text-sm font-semibold transition disabled:opacity-60',
                  active
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-500/20 dark:text-indigo-300'
                    : 'border-gray-200 bg-white text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300',
                ].join(' ')}
              >
                {option.label}
                {active && <span className="ml-1 text-[10px] font-normal opacity-70">试听</span>}
              </button>
            )
          })}
        </div>
      </section>

      {syncPanel && <div className="pb-4 pt-7">{syncPanel}</div>}

      <div className="mt-auto pb-4 pt-8">
        {error && (
          <p
            role="alert"
            className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm leading-relaxed text-red-600 dark:bg-red-500/10 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={onStart}
          disabled={loading}
          aria-busy={loading}
          className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 text-base font-semibold text-white shadow-lg shadow-indigo-600/25 transition active:scale-[0.99] active:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-70 dark:bg-indigo-500 dark:active:bg-indigo-600"
        >
          {loading && <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
          {loading ? '加载词库…' : error ? '重试' : `开始 ${roundSize} 词`}
        </button>

        {/* 用 React Router 的 Link：它会自动带上 GitHub Pages 的 basename，不写死 /qwerty-learner/ */}
        <Link
          to="/"
          className="mt-2 flex min-h-[48px] items-center justify-center gap-0.5 text-sm text-gray-500 transition active:text-indigo-600 dark:text-gray-400 dark:active:text-indigo-300"
        >
          电脑版
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <a href={migrationUrl()} className="flex min-h-[48px] items-center justify-center text-sm text-gray-500 dark:text-gray-400">
          迁移检查 / 仅下载
        </a>
      </div>
    </div>
  )
}
