import type { ChapterProgress, ChapterSummary } from '@/utils/mobile'
import { Layers } from 'lucide-react'
import { useState } from 'react'

/** 收起状态下默认展示的章节数（CET-6 约 118 章，其余靠「展开全部」） */
const COLLAPSED_CHAPTERS = 24

/** 覆盖率统一夹到 0~100 的整数，脏数据也不会把进度条撑出格子 */
function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** 章节状态 → 细进度条颜色：已掌握绿 / 进行中琥珀 / 未开始灰 */
function barClassOf(status: ChapterProgress['status']): string {
  if (status === 'mastered') return 'bg-emerald-500'
  if (status === 'learning') return 'bg-amber-500'
  return 'bg-gray-300 dark:bg-gray-600'
}

/** 悬停提示：第 N 章 · 覆盖 X/Y 词（Z%）· 电脑练 A 词(错 B) · 手机 C 词(错 D) · 正确率 E% */
function tooltipOf(chapter: ChapterProgress): string {
  const accuracyText = chapter.accuracy === null ? '—' : `${Math.round(chapter.accuracy)}%`
  return [
    chapter.label,
    `覆盖 ${chapter.coveredWords}/${chapter.totalWords} 词（${clampPercent(chapter.coverage)}%）`,
    `电脑练 ${chapter.desktopPracticed} 词(错 ${chapter.desktopWrong})`,
    `手机 ${chapter.mobileReviewed} 词(错 ${chapter.mobileWrong})`,
    `估算正确率 ${accuracyText}`,
  ].join(' · ')
}

function SummaryStat({ label, value, unit }: { label: string; value: number | string; unit?: string }): JSX.Element {
  return (
    <div className="rounded-md bg-gray-50 px-3 py-2 dark:bg-gray-800/60">
      <div className="text-xs text-gray-500 dark:text-gray-300">{label}</div>
      <div className="mt-0.5 text-xl font-bold tabular-nums text-gray-700 dark:text-gray-100">
        {value}
        {unit && <span className="ml-1 text-xs font-medium text-gray-500 dark:text-gray-300">{unit}</span>}
      </div>
    </div>
  )
}

function ChapterTile({ chapter, isCurrent }: { chapter: ChapterProgress; isCurrent: boolean }): JSX.Element {
  const coverage = clampPercent(chapter.coverage)

  return (
    <div
      data-chapter-tile={chapter.chapter}
      title={tooltipOf(chapter)}
      className={[
        'rounded-md bg-gray-50 px-2 py-2 text-center transition-shadow dark:bg-gray-800/60',
        isCurrent ? 'ring-2 ring-indigo-400' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="truncate text-xs text-gray-500 dark:text-gray-300">{chapter.label}</div>
      <div className="mt-0.5 text-sm font-bold tabular-nums text-gray-700 dark:text-gray-100">{coverage}%</div>
      <div className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
        <div className={`h-full rounded-full transition-all ${barClassOf(chapter.status)}`} style={{ width: `${coverage}%` }} />
      </div>
    </div>
  )
}

export type ChapterProgressCardProps = {
  dictLabel: string
  chapters: ChapterProgress[]
  summary: ChapterSummary | null
}

export default function ChapterProgressCard({ dictLabel, chapters, summary }: ChapterProgressCardProps): JSX.Element {
  const [expanded, setExpanded] = useState(false)

  const totalChapters = summary?.totalChapters ?? chapters.length
  const currentChapter = summary?.currentChapter ?? -1
  const canExpand = chapters.length > COLLAPSED_CHAPTERS
  const visibleChapters = expanded ? chapters : chapters.slice(0, COLLAPSED_CHAPTERS)

  // summary 缺失时用章节明细兜底算一个总覆盖率，避免头部出现 0%
  const pooledTotal = chapters.reduce((sum, item) => sum + item.totalWords, 0)
  const pooledCovered = chapters.reduce((sum, item) => sum + item.coveredWords, 0)
  const coverage = summary ? clampPercent(summary.coverage) : pooledTotal > 0 ? clampPercent((pooledCovered / pooledTotal) * 100) : 0

  return (
    <section className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-700 dark:bg-opacity-50">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-gray-700 dark:text-gray-100">章节进度（电脑 + 手机）</h2>
          </div>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-300">
            {dictLabel} · 共 {totalChapters} 章 · 同一套章节划分
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-sm font-medium tabular-nums text-gray-700 dark:text-gray-100">覆盖率 {coverage}%</span>
          {canExpand && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {expanded ? '收起' : '展开全部'}
            </button>
          )}
        </div>
      </div>

      {chapters.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-300">暂无章节数据</p>
      ) : (
        <>
          {summary && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <SummaryStat label="已开始" value={summary.startedChapters} unit="章" />
              <SummaryStat label="已掌握" value={summary.masteredChapters} unit="章" />
              <SummaryStat label="接触单词" value={summary.coveredWords} unit={`/ ${summary.totalWords}`} />
              <SummaryStat label="当前" value={`第 ${summary.currentChapter + 1} 章`} />
            </div>
          )}

          <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {visibleChapters.map((chapter) => (
              <ChapterTile key={chapter.chapter} chapter={chapter} isCurrent={chapter.chapter === currentChapter} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
