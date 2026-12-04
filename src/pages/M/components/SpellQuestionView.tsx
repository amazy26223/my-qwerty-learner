import type { AnswerFeedback } from '../types'
import QuestionMetaBar from './QuestionMetaBar'
import SpeakerButton from './SpeakerButton'
import SpellTiles from './SpellTiles'
import type { Word } from '@/typings'
import type { SpellQuestion, SpellTile } from '@/utils/mobile'
import { CheckCircle2 } from 'lucide-react'
import { useState } from 'react'

type Props = {
  question: SpellQuestion
  feedback: AnswerFeedback
  streak: number
  onSpeak: (word: string) => void
  onAnswer: (correct: boolean, word: Word, wrongLetters?: { expected: string; actual: string }[]) => void
}

type PlacedLetter = {
  /** 用 tile.id 而不是字符，重复字母才不会互相干扰 */
  tileId: string
  char: string
  /** 这个位置点的字母与答案不一致 */
  wrong: boolean
}

/**
 * 拼词题：看中文释义，按顺序点字母块。
 *
 * 判定逻辑：每次点按都跟 `answer[已填数量]` 对比，错误位置立即标红；
 * 等所有槽位填满后再给整题结果（全对 = 成功，否则展示正确拼写）。
 * 这样既保留"点错当场知道"的反馈，也满足"全部字母点完自动判定"。
 */
export default function SpellQuestionView({ question, feedback, streak, onSpeak, onAnswer }: Props) {
  const [placed, setPlaced] = useState<PlacedLetter[]>([])

  const usedIds = new Set(placed.map((item) => item.tileId))
  const dense = question.answer.length > 7

  const handlePick = (tile: SpellTile) => {
    if (feedback !== null) return
    if (usedIds.has(tile.id)) return
    if (placed.length >= question.answer.length) return

    const wrong = tile.char !== question.answer[placed.length]
    const next = placed.concat({ tileId: tile.id, char: tile.char, wrong })
    setPlaced(next)

    // 槽位填满 = 自动判题
    if (next.length === question.answer.length) {
      // 把点错的字母对一起抛给上层：桌面端热图 & 手机端"错因陷阱"都要用
      const wrongLetters = next
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.wrong)
        .map(({ item, index }) => ({ expected: question.answer[index], actual: item.char }))
      onAnswer(
        next.every((item) => !item.wrong),
        question.word,
        wrongLetters,
      )
    }
  }

  return (
    <div className="flex flex-1 select-none flex-col justify-center">
      <div
        className={[
          'flex flex-col items-center justify-center gap-4 rounded-3xl border-2 px-4 py-8 text-center transition-colors',
          feedback === 'correct'
            ? 'border-green-500/70 bg-green-50/70 dark:border-green-500/60 dark:bg-green-500/5'
            : feedback === 'wrong'
            ? 'animate__animated animate__shakeX border-red-500/70 bg-red-50/70 dark:border-red-500/60 dark:bg-red-500/5'
            : 'border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-800/60',
        ].join(' ')}
      >
        <QuestionMetaBar source={question.source} wrongCount={question.wrongCount} streak={streak} />
        <p className="text-xs font-medium tracking-wide text-gray-400 dark:text-gray-500">看释义，拼出单词</p>
        <p
          className={[
            'font-semibold leading-snug text-gray-900 dark:text-gray-50',
            // 释义太长时收一号字，避免把卡片撑满
            question.word.trans.join('；').length > 14 ? 'text-xl' : 'text-2xl',
          ].join(' ')}
        >
          {question.word.trans.join('；')}
        </p>

        <div className="flex items-center justify-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          {question.word.usphone.length > 1 && <span>[{question.word.usphone}]</span>}
          <SpeakerButton onClick={() => onSpeak(question.word.name)} />
        </div>

        <div className="mt-1 flex max-w-full flex-wrap justify-center gap-x-0.5 gap-y-2 px-1" aria-live="polite">
          {question.answer.map((_, index) => {
            const slot = placed[index]
            const filled = slot !== undefined
            const tone = !filled
              ? 'border-gray-300 text-gray-300 dark:border-gray-700 dark:text-gray-600'
              : slot.wrong
              ? 'animate__animated animate__shakeX border-red-500 text-red-600 dark:border-red-500 dark:text-red-400'
              : feedback === 'correct'
              ? 'border-green-500 text-green-600 dark:border-green-500 dark:text-green-400'
              : feedback === 'wrong'
              ? 'border-gray-300 text-gray-500 dark:border-gray-700 dark:text-gray-400'
              : 'border-gray-500 text-gray-900 dark:border-gray-400 dark:text-gray-100'

            return (
              <span
                key={index}
                data-slot=""
                data-filled={filled ? 'true' : 'false'}
                className={[
                  'flex h-12 items-end justify-center border-b-[3px] pb-1 font-semibold tabular-nums',
                  dense ? 'w-6 text-2xl' : 'w-8 text-3xl',
                  tone,
                ].join(' ')}
              >
                {slot ? slot.char : '_'}
              </span>
            )
          })}
        </div>

        <div className="flex min-h-[4rem] w-full items-center justify-center">
          {feedback === 'wrong' ? (
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-xs text-gray-500 dark:text-gray-400">正确拼写</span>
              <span className="text-3xl font-bold text-green-600 dark:text-green-400">{question.word.name}</span>
            </div>
          ) : feedback === 'correct' ? (
            <p className="flex items-center gap-1 text-sm font-semibold text-green-600 dark:text-green-400">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              拼对了
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-6 pb-1">
        <SpellTiles tiles={question.tiles} usedIds={usedIds} disabled={feedback !== null} onPick={handlePick} />
      </div>
    </div>
  )
}
