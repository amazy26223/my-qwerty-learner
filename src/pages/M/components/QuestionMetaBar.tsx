import type { QueueSource } from '@/utils/mobile'
import { Flame } from 'lucide-react'

export type QuestionMetaBarProps = {
  source?: QueueSource
  wrongCount?: number
  streak: number
}

const SOURCE_STYLE: Record<QueueSource, string> = {
  wrong: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
  due: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  new: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
}

function getSourceLabel(source: QueueSource, wrongCount?: number): string {
  if (source === 'wrong') {
    return wrongCount && wrongCount > 0 ? `错词 · 错 ${wrongCount} 次` : '重点错词'
  }
  if (source === 'due') {
    return '到期复习'
  }
  return '新词'
}

/** 题目卡片顶部的轻量元信息栏：左侧来源胶囊，右侧连击徽章 */
export default function QuestionMetaBar({ source, wrongCount, streak }: QuestionMetaBarProps): JSX.Element | null {
  const showStreak = streak >= 2
  if (!source && !showStreak) return null

  return (
    <div className="flex w-full items-center justify-between text-xs">
      {source ? (
        <span
          className={['inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium tabular-nums', SOURCE_STYLE[source]].join(' ')}
        >
          {getSourceLabel(source, wrongCount)}
        </span>
      ) : (
        <span />
      )}

      {showStreak ? (
        <span className="dark:bg-orange-500/15 inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 font-medium tabular-nums text-orange-600 dark:text-orange-300">
          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
          连击 {streak}
        </span>
      ) : null}
    </div>
  )
}
