import SpeakerButton from './SpeakerButton'
import type { CrossDeviceStatsBundle } from '@/utils/mobile'
import { formatDurationText } from '@/utils/practice'
import { BarChart3, Flame, Monitor, RefreshCw, Smartphone, Sparkles } from 'lucide-react'
import { useState } from 'react'

export type StatsScreenProps = {
  dictLabel: string
  stats: CrossDeviceStatsBundle | null
  loading: boolean
  startingWeakRound: boolean
  onRefresh: () => void
  onSpeak: (word: string) => void
  /** 点击「专练高频错词」时回调，把前 N 个错词名传回去 */
  onPracticeWeakWords: (words: string[]) => void
}

const WEAK_ROUND_LIMIT = 12
const TOP_CONFUSED_LIMIT = 6

function safeCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
}

function safePercent(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0
}

function LoadingSkeleton(): JSX.Element {
  return (
    <div role="status" aria-live="polite" className="mt-2 flex flex-col gap-4">
      <div className="shadow-indigo-600/15 rounded-3xl bg-gradient-to-br from-indigo-500/80 to-violet-600/80 p-5 text-white shadow-lg">
        <div className="flex items-center justify-between">
          <div className="h-6 w-28 animate-pulse rounded-full bg-white/25" />
          <div className="h-4 w-24 animate-pulse rounded-full bg-white/20" />
        </div>
        <div className="mt-4 h-5 w-48 animate-pulse rounded-lg bg-white/25" />
        <div className="mt-5 grid grid-cols-3 gap-3">
          <div className="h-11 animate-pulse rounded-xl bg-white/20" />
          <div className="h-11 animate-pulse rounded-xl bg-white/20" />
          <div className="h-11 animate-pulse rounded-xl bg-white/20" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-800/60">
          <div className="h-3.5 w-20 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          <div className="mt-3 h-6 w-24 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          <div className="mt-2 h-3 w-28 animate-pulse rounded bg-gray-100 dark:bg-gray-700/70" />
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-800/60">
          <div className="h-3.5 w-20 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          <div className="mt-3 h-6 w-24 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          <div className="mt-2 h-3 w-20 animate-pulse rounded bg-gray-100 dark:bg-gray-700/70" />
        </div>
      </div>

      <div className="rounded-3xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-800/60">
        <div className="flex items-center justify-between">
          <div className="h-4 w-24 animate-pulse rounded bg-gray-200 dark:bg-gray-700" />
          <div className="h-3.5 w-20 animate-pulse rounded bg-gray-100 dark:bg-gray-700/70" />
        </div>
        <div className="mt-4 flex h-28 items-end gap-1.5">
          {[32, 48, 22, 60, 40, 75, 52, 28, 66, 84, 44, 58, 70, 36].map((pct, index) => (
            <div key={index} style={{ height: `${pct}%` }} className="flex-1 animate-pulse rounded-t-md bg-gray-200 dark:bg-gray-700" />
          ))}
        </div>
        <p className="mt-3 text-center text-xs text-gray-500 dark:text-gray-400">正在汇总电脑与手机学习统计…</p>
      </div>
    </div>
  )
}

/** 手机端跨端学习统计页（电脑 + 手机合并总览、14 天柱图、易错字母、高频错词榜） */
export default function StatsScreen({
  dictLabel,
  stats,
  loading,
  startingWeakRound,
  onRefresh,
  onSpeak,
  onPracticeWeakWords,
}: StatsScreenProps): JSX.Element {
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null)

  const recentDays = stats?.recentDays ?? []
  const selectedDay = recentDays.find((item) => item.day === selectedDayKey) ?? recentDays[recentDays.length - 1] ?? null
  const maxDayWords = recentDays.reduce((max, item) => Math.max(max, safeCount(item.totalWords)), 0)

  const topConfused = (stats?.confusedLetters ?? []).slice(0, TOP_CONFUSED_LIMIT)
  const weakWords = stats?.weakWords ?? []

  const streakDays = stats ? safeCount(stats.overview.streakDays) : 0
  const mobileTotalWords = stats ? safeCount(stats.overview.total.reviewCount) : 0
  const mobileTotalAccuracy = stats ? safePercent(stats.overview.total.accuracy) : 0
  const mobileTodayWords = stats ? safeCount(stats.overview.today.reviewCount) : 0
  const mobileWeekWords = stats ? safeCount(stats.overview.week.reviewCount) : 0
  const mobileUniqueWords = stats ? safeCount(stats.overview.total.uniqueWordCount) : 0
  const desktopTotalWords = stats ? safeCount(stats.desktopTotalWords) : 0
  const desktopSessionCount = stats ? safeCount(stats.desktopSessionCount) : 0

  const firstDayLabel = recentDays[0]?.shortLabel ?? ''
  const midDayLabel = recentDays.length > 2 ? recentDays[Math.floor((recentDays.length - 1) / 2)]?.shortLabel ?? '' : ''
  const lastDayLabel = recentDays[recentDays.length - 1]?.shortLabel ?? ''

  const handlePracticeWeakWords = () => {
    const words = weakWords.slice(0, WEAK_ROUND_LIMIT).map((item) => item.word)
    if (words.length > 0) {
      onPracticeWeakWords(words)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-5 pb-28 pt-8">
      <header className="flex items-center justify-between gap-3 pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/25 dark:bg-indigo-500">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-50">学习统计</h1>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">电脑与手机合并统计</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="刷新学习统计"
          aria-busy={loading}
          className="flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-2xl border border-gray-200 bg-white text-gray-600 shadow-sm transition active:scale-95 active:border-indigo-400 active:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:active:border-indigo-500 dark:active:text-indigo-300"
        >
          <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </header>

      {loading && !stats ? (
        <LoadingSkeleton />
      ) : !stats ? (
        <section
          aria-label="暂无统计数据"
          className="mt-2 rounded-3xl border border-gray-200 bg-white px-5 py-8 text-center shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
        >
          <p className="text-sm text-gray-600 dark:text-gray-300">暂时还没有可展示的统计数据</p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-4 inline-flex h-11 min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm transition active:scale-95 dark:bg-indigo-500"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            重新加载
          </button>
        </section>
      ) : (
        <>
          <section aria-label="跨端学习总览">
            <div className="rounded-3xl bg-gradient-to-br from-indigo-500 to-violet-600 p-5 text-white shadow-lg shadow-indigo-600/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="bg-white/15 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white">
                  <Flame className="h-3.5 w-3.5 text-amber-200" aria-hidden="true" />
                  连续学习 <span className="tabular-nums">{streakDays}</span> 天
                </span>
                <span className="text-xs text-indigo-100">跨端打卡</span>
              </div>

              <p className="mt-3.5 text-sm leading-relaxed text-indigo-50">
                手机累计 <span className="text-lg font-bold tabular-nums text-white">{mobileTotalWords}</span> 词
                <span className="ml-1 text-xs text-indigo-100">（正确率 {mobileTotalAccuracy}%）</span>
              </p>

              <div className="divide-white/15 border-white/15 mt-4 grid grid-cols-3 divide-x border-t pt-4 text-center">
                <div className="px-1">
                  <p className="text-lg font-bold tabular-nums">
                    {mobileTodayWords}
                    <span className="ml-0.5 text-xs font-normal text-indigo-100">词</span>
                  </p>
                  <p className="mt-0.5 text-xs text-indigo-100">今日</p>
                </div>
                <div className="px-1">
                  <p className="text-lg font-bold tabular-nums">
                    {mobileWeekWords}
                    <span className="ml-0.5 text-xs font-normal text-indigo-100">词</span>
                  </p>
                  <p className="mt-0.5 text-xs text-indigo-100">近7天</p>
                </div>
                <div className="px-1">
                  <p className="text-lg font-bold tabular-nums">
                    {desktopTotalWords}
                    <span className="ml-0.5 text-xs font-normal text-indigo-100">词</span>
                  </p>
                  <p className="mt-0.5 text-xs text-indigo-100">电脑累计</p>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-gray-200 bg-white p-3.5 shadow-sm dark:border-gray-700/80 dark:bg-gray-800/60">
                <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
                  <Smartphone className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
                  <span>手机估算时长</span>
                </div>
                <p className="mt-2 truncate text-base font-bold tabular-nums text-gray-900 dark:text-gray-50">
                  {formatDurationText(stats.overview.total.activeSeconds)}
                </p>
                <p className="mt-1 text-xs tabular-nums text-gray-500 dark:text-gray-400">覆盖 {mobileUniqueWords} 个不重复词</p>
              </div>

              <div className="rounded-2xl border border-gray-200 bg-white p-3.5 shadow-sm dark:border-gray-700/80 dark:bg-gray-800/60">
                <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
                  <Monitor className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
                  <span>电脑活跃时长</span>
                </div>
                <p className="mt-2 truncate text-base font-bold tabular-nums text-gray-900 dark:text-gray-50">
                  {formatDurationText(stats.desktopTotalSeconds)}
                </p>
                <p className="mt-1 text-xs tabular-nums text-gray-500 dark:text-gray-400">{desktopSessionCount} 次会话</p>
              </div>
            </div>
          </section>

          <section
            aria-label="近 14 天词量趋势"
            className="mt-5 rounded-3xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">近 14 天词量</h2>
              <div className="flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500 dark:bg-indigo-400" aria-hidden="true" />
                  手机
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500 dark:bg-emerald-400" aria-hidden="true" />
                  电脑
                </span>
              </div>
            </div>

            {recentDays.length > 0 ? (
              <>
                <div className="mt-4 flex h-28 items-end gap-1" role="group" aria-label="近 14 天每日词量柱状图">
                  {recentDays.map((day) => {
                    const isSelected = selectedDay?.day === day.day
                    const total = safeCount(day.totalWords)
                    const mobile = safeCount(day.mobileWords)
                    const desktop = safeCount(day.desktopWords)
                    const heightPct = total > 0 && maxDayWords > 0 ? Math.max(8, Math.round((total / maxDayWords) * 100)) : 0

                    return (
                      <button
                        key={day.day}
                        type="button"
                        onClick={() => setSelectedDayKey(day.day)}
                        aria-pressed={isSelected}
                        aria-label={`${day.shortLabel} ${day.weekday}，手机 ${mobile} 词，电脑 ${desktop} 词`}
                        className={[
                          'group flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-lg px-0.5 py-1 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                          isSelected
                            ? 'dark:bg-indigo-500/15 bg-indigo-50/90 ring-1 ring-indigo-300/80 dark:ring-indigo-400/40'
                            : 'hover:bg-gray-50 dark:hover:bg-gray-700/40',
                        ].join(' ')}
                      >
                        <div className="flex h-full w-full items-end justify-center">
                          {total === 0 ? (
                            <span className="h-1 w-full max-w-[14px] rounded-full bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
                          ) : (
                            <div
                              style={{ height: `${heightPct}%` }}
                              className="flex min-h-[6px] w-full max-w-[14px] flex-col-reverse overflow-hidden rounded-t-md"
                              aria-hidden="true"
                            >
                              {mobile > 0 && (
                                <span
                                  style={{ flexGrow: mobile }}
                                  className="min-h-[2px] w-full bg-indigo-500 transition-opacity dark:bg-indigo-400"
                                />
                              )}
                              {desktop > 0 && (
                                <span
                                  style={{ flexGrow: desktop }}
                                  className="min-h-[2px] w-full bg-emerald-500 transition-opacity dark:bg-emerald-400"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>

                <div className="mt-1.5 flex items-center justify-between px-0.5 text-[11px] tabular-nums text-gray-400 dark:text-gray-500">
                  <span>{firstDayLabel}</span>
                  {midDayLabel && <span>{midDayLabel}</span>}
                  <span>{lastDayLabel}</span>
                </div>

                {selectedDay && (
                  <p className="mt-3 rounded-xl bg-gray-50 px-3 py-2 text-center text-xs tabular-nums text-gray-600 dark:bg-gray-900/60 dark:text-gray-300">
                    <span className="font-medium text-gray-800 dark:text-gray-100">
                      {selectedDay.shortLabel} {selectedDay.weekday}
                    </span>{' '}
                    · 手机 <b className="font-semibold text-indigo-600 dark:text-indigo-400">{safeCount(selectedDay.mobileWords)}</b> 词 /
                    电脑 <b className="font-semibold text-emerald-600 dark:text-emerald-400">{safeCount(selectedDay.desktopWords)}</b> 词
                  </p>
                )}
              </>
            ) : (
              <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">暂无近 14 天练习记录</p>
            )}
          </section>

          <section
            aria-label="易错字母"
            className="mt-5 rounded-3xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">易错字母 Top 6</h2>
              {topConfused.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  自动用于陷阱块
                </span>
              )}
            </div>

            {topConfused.length > 0 ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {topConfused.map((item) => (
                  <div
                    key={`${item.expected}-${item.actual}`}
                    className="flex items-center justify-between gap-2 rounded-full border border-gray-200 bg-gray-50/80 px-3.5 py-2 dark:border-gray-700 dark:bg-gray-900/50"
                  >
                    <span className="font-mono text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {item.expected}
                      <span className="mx-1.5 font-sans text-xs font-normal text-gray-400 dark:text-gray-500">→</span>
                      <span className="text-rose-600 dark:text-rose-400">{item.actual}</span>
                    </span>
                    <span className="dark:bg-rose-500/15 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-medium tabular-nums text-rose-600 dark:text-rose-300">
                      {safeCount(item.count)}次
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2.5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">多练几轮后会自动统计你的易错字母</p>
            )}
          </section>

          <section
            aria-label="高频错词榜"
            className="mt-5 overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
          >
            <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-4">
              <h2 className="min-w-0 truncate text-sm font-semibold text-gray-900 dark:text-gray-100">高频错词 · {dictLabel}</h2>
              {weakWords.length > 0 && (
                <button
                  type="button"
                  onClick={handlePracticeWeakWords}
                  disabled={startingWeakRound}
                  aria-busy={startingWeakRound}
                  className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 transition active:scale-95 active:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:active:bg-indigo-600"
                >
                  {startingWeakRound && (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
                  )}
                  {startingWeakRound ? '准备中…' : '专练错词'}
                </button>
              )}
            </div>

            {weakWords.length > 0 ? (
              <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
                {weakWords.map((item) => {
                  const desktopWrong = safeCount(item.desktopWrong)
                  const mobileWrong = safeCount(item.mobileWrong)
                  const totalWrong = safeCount(item.totalWrong)
                  const breakdownText = `电脑 ${desktopWrong} / 手机 ${mobileWrong}`

                  return (
                    <li key={`${item.dict}-${item.word}`} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-base font-bold text-gray-900 dark:text-gray-50">{item.word}</span>
                          <span
                            title={breakdownText}
                            className="dark:bg-rose-500/15 shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-rose-600 dark:text-rose-300"
                          >
                            错 {totalWrong}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-sm text-gray-600 dark:text-gray-300">
                          {item.trans.length > 0 ? item.trans.join('；') : '暂无释义'}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-gray-400 dark:text-gray-500">{breakdownText}</p>
                      </div>
                      <SpeakerButton onClick={() => onSpeak(item.word)} label={`播放 ${item.word} 发音`} />
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="border-t border-gray-100 px-4 py-6 text-center text-xs leading-relaxed text-gray-500 dark:border-gray-800 dark:text-gray-400">
                当前词典还没有错词记录，同步电脑数据或开始练习吧
              </p>
            )}
          </section>
        </>
      )}
    </div>
  )
}
