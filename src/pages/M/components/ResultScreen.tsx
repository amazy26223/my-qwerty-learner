import { MODE_LABELS } from '../constants'
import type { RoundResult } from '../types'
import type { MobileMode } from '@/utils/mobile'
import { CheckCircle2, Home, RotateCcw } from 'lucide-react'

type Props = {
  result: RoundResult
  dictLabel: string
  mode: MobileMode
  restarting: boolean
  restartError: string | null
  onRestart: () => void
  onHome: () => void
}

/** 结果页：正确率、用时、错词复习，再练一轮 / 回首页 */
export default function ResultScreen({ result, dictLabel, mode, restarting, restartError, onRestart, onHome }: Props) {
  const percent = result.total > 0 ? Math.round((result.correct / result.total) * 100) : 0
  const seconds = Math.max(0, Math.round(result.elapsedMs / 1000))
  const accuracy = Math.min(100, Math.max(0, percent))
  const wrongCount = result.wrongWords.length

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-5 pb-[env(safe-area-inset-bottom)]">
      <header className="pb-2 pt-10">
        <p className="text-sm font-medium text-indigo-600 dark:text-indigo-400">本轮完成</p>
        <h1 className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-50">练习结果</h1>
      </header>

      <section
        aria-label="本轮正确率"
        className="mt-5 rounded-3xl border border-gray-200 bg-white p-6 text-center shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
      >
        <p className="text-sm text-gray-500 dark:text-gray-400">正确率</p>
        <p className="mt-2 text-6xl font-bold tabular-nums text-gray-900 dark:text-gray-50">
          {accuracy}
          <span className="ml-1 text-3xl font-bold">%</span>
        </p>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          答对 <span className="font-semibold text-gray-900 dark:text-gray-100">{result.correct}</span> / {result.total}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-600 dark:bg-gray-700 dark:text-gray-300">{dictLabel}</span>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-600 dark:bg-gray-700 dark:text-gray-300">
            {MODE_LABELS[mode]}
          </span>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-600 dark:bg-gray-700 dark:text-gray-300">用时 {seconds} 秒</span>
        </div>
      </section>

      <section
        aria-label="错词复习"
        className="mt-5 flex min-h-0 flex-col rounded-3xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400">错词复习</h2>
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium tabular-nums text-gray-500 dark:bg-gray-700 dark:text-gray-300">
            {wrongCount}
          </span>
        </div>

        {wrongCount === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 pb-8 pt-4 text-center">
            <CheckCircle2 className="h-10 w-10 text-green-500 dark:text-green-400" aria-hidden="true" />
            <p className="text-lg font-semibold text-green-600 dark:text-green-400">全对，漂亮！</p>
          </div>
        ) : (
          <ul className="max-h-[40vh] divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
            {result.wrongWords.map((word, index) => (
              <li key={`${word.name}-${index}`} className="px-4 py-3">
                <p className="text-base font-semibold text-gray-900 dark:text-gray-100">{word.name}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-gray-500 dark:text-gray-400">{word.trans.join('；')}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-auto pb-6 pt-8">
        {restartError && (
          <p
            role="alert"
            className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm leading-relaxed text-red-600 dark:bg-red-500/10 dark:text-red-300"
          >
            {restartError}
          </p>
        )}

        <button
          type="button"
          onClick={onRestart}
          disabled={restarting}
          aria-busy={restarting}
          className="min-h-14 flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 text-base font-semibold text-white shadow-lg shadow-indigo-600/25 transition active:scale-[0.99] active:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-70 dark:bg-indigo-500 dark:active:bg-indigo-600"
        >
          {restarting ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
          ) : (
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
          )}
          {restarting ? '加载词库…' : '再来一轮'}
        </button>

        <button
          type="button"
          onClick={onHome}
          className="min-h-12 mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-gray-200 bg-white px-5 text-base font-semibold text-gray-700 transition active:border-indigo-400 active:text-indigo-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:active:border-indigo-500 dark:active:text-indigo-300"
        >
          <Home className="h-5 w-5" aria-hidden="true" />
          回首页
        </button>
      </div>
    </div>
  )
}
