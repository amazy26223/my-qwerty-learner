import type { ChapterProgress, ChapterSummary } from '@/utils/mobile'
import { CheckCircle2, CircleDashed, Flame, Layers, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'

export type ChapterScreenProps = {
  dictLabel: string
  chapters: ChapterProgress[] | null
  summary: ChapterSummary | null
  loading: boolean
  /** 正在准备进入的章节（0 基），null 表示空闲 */
  startingChapter: number | null
  onRefresh: () => void
  /** 点「练这一章」；调用方负责取该章单词并开始一轮 */
  onPracticeChapter: (chapter: number) => void
}

/** 列表分批渲染的步长：CET-6 约 118 章，一次全渲染会明显掉帧 */
const PAGE_SIZE = 30

type FilterKey = 'all' | 'learning' | 'mastered' | 'new'

const FILTER_TABS: ReadonlyArray<{ key: FilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'learning', label: '进行中' },
  { key: 'mastered', label: '已掌握' },
  { key: 'new', label: '未开始' },
]

/** 百分比兜底：非数字归零，并夹到 0~100 的整数 */
function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** 计数兜底：非数字归零，负数与小数都收敛成非负整数 */
function safeCount(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.trunc(value))
}

/** 三种章节状态的图标 / 胶囊 / 进度条配色（浅色 + 暗色成对给出） */
const STATUS_STYLE: Record<
  ChapterProgress['status'],
  { icon: typeof CheckCircle2; iconClass: string; pill: string; bar: string; label: string }
> = {
  mastered: {
    icon: CheckCircle2,
    iconClass: 'text-emerald-500 dark:text-emerald-400',
    pill: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
    bar: 'bg-emerald-500 dark:bg-emerald-400',
    label: '已掌握',
  },
  learning: {
    icon: Flame,
    iconClass: 'text-amber-500 dark:text-amber-400',
    pill: 'bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
    bar: 'bg-amber-500 dark:bg-amber-400',
    label: '进行中',
  },
  new: {
    icon: CircleDashed,
    iconClass: 'text-gray-300 dark:text-gray-600',
    pill: 'bg-gray-100 text-gray-500 dark:bg-gray-700/60 dark:text-gray-400',
    bar: 'bg-gray-300 dark:bg-gray-600',
    label: '未开始',
  },
}

/** 加载骨架：3 个卡片位，形状与真实行一致 */
function LoadingSkeleton(): JSX.Element {
  return (
    <div role="status" aria-live="polite" className="mt-1 flex flex-col gap-3">
      {[0, 1, 2].map((index) => (
        <div key={index} className="rounded-2xl border border-gray-200 bg-white p-3.5 shadow-sm dark:border-gray-800 dark:bg-gray-800/60">
          <div className="flex items-start gap-3">
            <div className="h-6 w-6 shrink-0 animate-pulse rounded-full bg-gray-200 dark:bg-gray-700" />
            <div className="min-w-0 flex-1">
              <div className="h-5 w-24 animate-pulse rounded-lg bg-gray-200 dark:bg-gray-700" />
              <div className="mt-3 h-1.5 w-full animate-pulse rounded-full bg-gray-100 dark:bg-gray-700/70" />
              <div className="mt-2.5 h-3 w-40 animate-pulse rounded bg-gray-100 dark:bg-gray-700/70" />
            </div>
            <div className="h-10 w-20 shrink-0 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-700/70" />
          </div>
        </div>
      ))}
      <p className="mt-1 text-center text-xs text-gray-500 dark:text-gray-400">正在按词典顺序切分章节…</p>
    </div>
  )
}

/** 手机端章节进度页：汇总卡 + 状态筛选 + 章节卡片列表（电脑/手机统一章节口径） */
export default function ChapterScreen({
  dictLabel,
  chapters,
  summary,
  loading,
  startingChapter,
  onRefresh,
  onPracticeChapter,
}: ChapterScreenProps): JSX.Element {
  // 本地筛选态：仅影响渲染，不改动调用方数据
  const [filter, setFilter] = useState<FilterKey>('all')
  // 首屏只渲染 PAGE_SIZE 条，避免 100+ 章一次性挂载
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE)

  // chapters 为 null 时统一成空数组，顺便稳定引用，避免下游 useMemo 每轮重算
  const allChapters = useMemo<ChapterProgress[]>(() => chapters ?? [], [chapters])

  // 各状态数量从 chapters 现算，保证与列表内容一致
  const counts = useMemo(() => {
    let learning = 0
    let mastered = 0
    let pending = 0
    for (const item of allChapters) {
      if (item.status === 'mastered') mastered += 1
      else if (item.status === 'learning') learning += 1
      else pending += 1
    }
    return { all: allChapters.length, learning, mastered, new: pending }
  }, [allChapters])

  // 章节列表按章节号升序渲染（调用方理论上已排好，这里再兜一层）
  const filteredChapters = useMemo(() => {
    const sorted = [...allChapters].sort((a, b) => a.chapter - b.chapter)
    if (filter === 'all') return sorted
    return sorted.filter((item) => item.status === filter)
  }, [allChapters, filter])

  const visibleChapters = filteredChapters.slice(0, visibleCount)
  const remainingCount = Math.max(0, filteredChapters.length - visibleChapters.length)

  // 切换筛选时把渲染窗口收回第一批，避免「全部」展开后切到小分组时一次性铺满
  const handleFilterChange = (key: FilterKey) => {
    setFilter(key)
    setVisibleCount(PAGE_SIZE)
  }

  const summaryCoverage = summary ? clampPercent(summary.coverage) : 0
  const currentChapter = summary ? safeCount(summary.currentChapter) : 0
  // 非加载态且没有任何章节（null 与空数组同义）时走空状态，避免露出一个空列表
  const isEmpty = !loading && (chapters === null || chapters.length === 0)

  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-5 pb-28 pt-8">
      <header className="flex items-center justify-between gap-3 pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/25 dark:bg-indigo-500">
            <Layers className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-50">章节进度</h1>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">电脑与手机按同一套章节划分</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="刷新章节进度"
          aria-busy={loading}
          className="flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-2xl border border-gray-200 bg-white text-gray-600 shadow-sm transition active:scale-95 active:border-indigo-400 active:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:active:border-indigo-500 dark:active:text-indigo-300"
        >
          <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </header>

      {loading && !chapters ? (
        <LoadingSkeleton />
      ) : isEmpty ? (
        <section
          aria-label="暂无章节数据"
          className="mt-1 rounded-2xl border border-gray-200 bg-white px-5 py-8 text-center shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
        >
          <p className="text-sm text-gray-600 dark:text-gray-300">暂无章节数据，先同步电脑数据或开始练习</p>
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
          {summary && (
            <section aria-label="章节总览">
              <div className="rounded-3xl bg-gradient-to-br from-indigo-500 to-violet-600 p-5 text-white shadow-lg shadow-indigo-600/20">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 truncate text-sm font-semibold">
                    {dictLabel} · 共 {safeCount(summary.totalChapters)} 章
                  </p>
                  <p className="shrink-0 text-xs text-indigo-100">
                    覆盖率 <span className="text-sm font-bold tabular-nums text-white">{summaryCoverage}%</span>
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-3 divide-x divide-white/20 border-t border-white/20 pt-4 text-center">
                  <div className="px-1">
                    <p className="text-lg font-bold tabular-nums">{safeCount(summary.startedChapters)}</p>
                    <p className="mt-0.5 text-xs text-indigo-100">已开始</p>
                  </div>
                  <div className="px-1">
                    <p className="text-lg font-bold tabular-nums">{safeCount(summary.masteredChapters)}</p>
                    <p className="mt-0.5 text-xs text-indigo-100">已掌握</p>
                  </div>
                  <div className="px-1">
                    <p className="text-lg font-bold tabular-nums">第 {currentChapter + 1} 章</p>
                    <p className="mt-0.5 text-xs text-indigo-100">练到</p>
                  </div>
                </div>

                <div
                  className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/20"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={summaryCoverage}
                  aria-label="章节总覆盖率"
                >
                  <div className="h-full rounded-full bg-white transition-all" style={{ width: `${summaryCoverage}%` }} />
                </div>
              </div>
            </section>
          )}

          <div role="group" aria-label="章节筛选" className="mt-4 flex gap-1.5 overflow-x-auto pb-0.5">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleFilterChange(tab.key)}
                  aria-pressed={active}
                  className={[
                    'inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition active:scale-95',
                    active
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500/70 dark:bg-indigo-500/20 dark:text-indigo-200'
                      : 'border-gray-200 bg-white text-gray-600 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-300',
                  ].join(' ')}
                >
                  {tab.label}
                  <span className="tabular-nums opacity-70">{counts[tab.key]}</span>
                </button>
              )
            })}
          </div>

          <section aria-label="章节列表" className="mt-3 flex flex-col gap-3">
            {visibleChapters.length === 0 ? (
              <p className="rounded-2xl border border-gray-200 bg-white px-5 py-8 text-center text-sm text-gray-500 shadow-sm dark:border-gray-800 dark:bg-gray-800/60 dark:text-gray-400">
                该筛选下暂无章节
              </p>
            ) : (
              visibleChapters.map((item) => {
                const style = STATUS_STYLE[item.status]
                const StatusIcon = style.icon
                // 没有汇总数据时不猜「当前章」，避免把第 1 章误标成当前
                const isCurrent = summary !== null && item.chapter === currentChapter
                const isStarting = startingChapter === item.chapter
                const coverage = clampPercent(item.coverage)

                return (
                  <div
                    key={item.chapter}
                    data-chapter-row={item.chapter}
                    className={[
                      'rounded-2xl border border-gray-200 bg-white p-3.5 shadow-sm dark:border-gray-800 dark:bg-gray-800/60',
                      isCurrent ? 'ring-2 ring-indigo-400 dark:ring-indigo-500/70' : '',
                    ].join(' ')}
                  >
                    <div className="flex items-start gap-3">
                      <StatusIcon className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconClass}`} aria-hidden="true" />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-base font-semibold text-gray-900 dark:text-gray-50">{item.label}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${style.pill}`}>{style.label}</span>
                          {isCurrent && (
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
                              当前
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700/60">
                            <div className={`h-full rounded-full ${style.bar} transition-all`} style={{ width: `${coverage}%` }} />
                          </div>
                          <span className="shrink-0 text-xs tabular-nums text-gray-500 dark:text-gray-400">
                            {safeCount(item.coveredWords)}/{safeCount(item.totalWords)} 词
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        data-practice-chapter={item.chapter}
                        onClick={() => onPracticeChapter(item.chapter)}
                        disabled={isStarting}
                        aria-busy={isStarting}
                        aria-label={`练第 ${item.chapter + 1} 章`}
                        className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 transition active:scale-95 active:border-indigo-400 active:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:active:border-indigo-500 dark:active:text-indigo-300"
                      >
                        {isStarting ? (
                          <>
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            准备中…
                          </>
                        ) : (
                          '练这章'
                        )}
                      </button>
                    </div>

                    {/* 第三行：电脑/手机双端明细，独占整行宽度避免在 390px 下被按钮挤压换行 */}
                    <p className="mt-2 text-[11px] tabular-nums leading-relaxed text-gray-500 dark:text-gray-400">
                      电脑 {safeCount(item.desktopPracticed)} 词 · 错 {safeCount(item.desktopWrong)} · 手机 {safeCount(item.mobileReviewed)}{' '}
                      词 · 错 {safeCount(item.mobileWrong)} · 估算正确率 {item.accuracy === null ? '—' : clampPercent(item.accuracy)}%
                    </p>
                  </div>
                )
              })
            )}

            {remainingCount > 0 && (
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-white text-sm font-medium text-gray-600 transition active:scale-95 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-300"
              >
                显示更多（剩余 {remainingCount} 章）
              </button>
            )}
          </section>
        </>
      )}
    </div>
  )
}
