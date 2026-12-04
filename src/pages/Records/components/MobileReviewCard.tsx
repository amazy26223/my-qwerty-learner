import type { MobileOverview, MobilePeriodStats } from '@/utils/mobile'
import { formatDurationText } from '@/utils/practice'
import dayjs from 'dayjs'
import { Smartphone } from 'lucide-react'
import { Link } from 'react-router-dom'

type PeriodKey = 'today' | 'week' | 'total'

const PERIODS: { key: PeriodKey; title: string; showUniqueWords?: boolean }[] = [
  { key: 'today', title: '今日' },
  { key: 'week', title: '近 7 天' },
  { key: 'total', title: '累计', showUniqueWords: true },
]

export type MobileReviewCardProps = {
  overview: MobileOverview
}

function PeriodStatBlock({
  title,
  stats,
  showUniqueWords = false,
}: {
  title: string
  stats: MobilePeriodStats
  showUniqueWords?: boolean
}): JSX.Element {
  const reviewCount = stats.reviewCount || 0
  const accuracy = stats.accuracy || 0
  const activeSeconds = stats.activeSeconds || 0
  const uniqueWordCount = stats.uniqueWordCount || 0

  return (
    <div className="rounded-md bg-gray-50 px-4 py-3 dark:bg-gray-800/60">
      <div className="text-xs font-medium text-gray-500 dark:text-gray-300">{title}</div>
      <div className="mt-1 flex items-baseline gap-1 text-gray-700 dark:text-gray-100">
        <span className="text-xl font-bold tracking-tight">{reviewCount}</span>
        <span className="text-xs text-gray-500 dark:text-gray-300">词</span>
      </div>
      <div className="mt-1.5 text-xs text-gray-500 dark:text-gray-300">
        正确率 {accuracy}% · {formatDurationText(activeSeconds)}
      </div>
      {showUniqueWords && <div className="mt-1 text-xs text-gray-400 dark:text-gray-400">覆盖 {uniqueWordCount} 词</div>}
    </div>
  )
}

export default function MobileReviewCard({ overview }: MobileReviewCardProps): JSX.Element {
  const hasRecords = (overview.total.reviewCount || 0) > 0
  const lastReviewAt = overview.lastReviewAt || 0

  return (
    <section className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-700 dark:bg-opacity-50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Smartphone className="h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-gray-700 dark:text-gray-100">手机点按复习</h2>
          {lastReviewAt > 0 && (
            <span className="text-xs text-gray-400 dark:text-gray-400">最近：{dayjs(lastReviewAt * 1000).format('MM-DD HH:mm')}</span>
          )}
        </div>
        <Link to="/m" className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
          打开手机版 →
        </Link>
      </div>

      {!hasRecords ? (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-300">
          还没有手机端复习记录。用手机打开本站并开启云同步，碎片时间点按复习的记录会自动并集到这里。
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {PERIODS.map((period) => (
            <PeriodStatBlock key={period.key} title={period.title} stats={overview[period.key]} showUniqueWords={period.showUniqueWords} />
          ))}
        </div>
      )}
    </section>
  )
}
