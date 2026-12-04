import type { AnswerFeedback } from '../types'
import QuestionMetaBar from './QuestionMetaBar'
import SpeakerButton from './SpeakerButton'
import type { Word } from '@/typings'
import type { ChunkQuestion, ChunkTile } from '@/utils/mobile'
import { CheckCircle2, Lightbulb } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'

type Props = {
  question: ChunkQuestion
  feedback: AnswerFeedback
  streak: number
  onSpeak: (word: string) => void
  onAnswer: (correct: boolean, word: Word, wrongLetters?: { expected: string; actual: string }[]) => void
}

type FilledChunk = {
  tileId: string
  text: string
}

const SHAKE_DURATION_MS = 450

function isAsciiLower(ch: string): boolean {
  return ch.length === 1 && ch >= 'a' && ch <= 'z'
}

/** 提取目标音节块与误点块之间的首个不同 ASCII 小写字母对 */
function extractWrongLetterPair(expectedChunk: string, actualChunk: string): { expected: string; actual: string } | null {
  const expected = expectedChunk.toLowerCase()
  const actual = actualChunk.toLowerCase()
  const minLen = Math.min(expected.length, actual.length)

  for (let i = 0; i < minLen; i++) {
    const expChar = expected[i]
    const actChar = actual[i]
    if (expChar !== actChar && isAsciiLower(expChar) && isAsciiLower(actChar)) {
      return { expected: expChar, actual: actChar }
    }
  }

  if (expected.length !== actual.length) {
    const expChar = expected[minLen] ?? expected[0] ?? ''
    const actChar = actual[minLen] ?? actual[0] ?? ''
    if (expChar !== actChar && isAsciiLower(expChar) && isAsciiLower(actChar)) {
      return { expected: expChar, actual: actChar }
    }
  }

  return null
}

/**
 * 音节词块拼词题：按音节顺序点选词块拼出单词，避开陷阱干扰块。
 *
 * 判定策略：点错不消耗槽位，当场标红抖动并提示错因，同时记为有过失误（诚实计入 SRS）；
 * 必须选对当前音节（或点提示）才能推进到下一槽位，全部拼完后自动结算。
 */
export default function ChunkQuestionView({ question, feedback, streak, onSpeak, onAnswer }: Props): JSX.Element {
  const [filled, setFilled] = useState<FilledChunk[]>([])
  const [hadMistake, setHadMistake] = useState(false)
  const [wrongTileId, setWrongTileId] = useState<string | null>(null)
  const [wrongMessage, setWrongMessage] = useState<string | null>(null)

  const hadMistakeRef = useRef(false)
  const answeredRef = useRef(false)
  const wrongPairsRef = useRef<{ expected: string; actual: string }[]>([])
  const shakeTimerRef = useRef<number | null>(null)

  const usedIds = new Set(filled.map((item) => item.tileId))
  const transText = question.word.trans.join('；')
  const trapCount = Math.max(0, question.tiles.length - question.chunks.length)
  const gridColsClass = question.tiles.length <= 4 ? 'grid-cols-2' : 'grid-cols-3'

  const clearShakeTimer = () => {
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current)
      shakeTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      clearShakeTimer()
    }
  }, [])

  const handlePickTile = (tile: ChunkTile) => {
    if (answeredRef.current || feedback !== null) return
    if (usedIds.has(tile.id)) return
    if (filled.length >= question.chunks.length) return

    const expectedChunk = question.chunks[filled.length]
    if (tile.text === expectedChunk) {
      clearShakeTimer()
      const nextFilled = filled.concat({ tileId: tile.id, text: tile.text })
      setFilled(nextFilled)
      setWrongTileId(null)
      setWrongMessage(null)
      navigator.vibrate?.(8)

      if (nextFilled.length === question.chunks.length) {
        answeredRef.current = true
        const hasAnyMistake = hadMistake || hadMistakeRef.current
        onAnswer(!hasAnyMistake, question.word, wrongPairsRef.current.slice())
      }
      return
    }

    // 点错顺序或点中陷阱块：不填入槽位，记一次失误并红色抖动提示
    hadMistakeRef.current = true
    setHadMistake(true)
    setWrongTileId(tile.id)
    setWrongMessage(tile.distractor && tile.trapReason ? `陷阱块（${tile.trapReason}），再想想` : '不是这一块，再试试')
    navigator.vibrate?.([15, 30, 15])

    const diffPair = extractWrongLetterPair(expectedChunk, tile.text)
    if (diffPair) {
      wrongPairsRef.current.push(diffPair)
    }

    clearShakeTimer()
    shakeTimerRef.current = window.setTimeout(() => {
      setWrongTileId(null)
      shakeTimerRef.current = null
    }, SHAKE_DURATION_MS)
  }

  const handleHintNext = () => {
    if (answeredRef.current || feedback !== null) return
    if (filled.length >= question.chunks.length) return

    const expectedChunk = question.chunks[filled.length]
    const match =
      question.tiles.find((tile) => !usedIds.has(tile.id) && !tile.distractor && tile.text === expectedChunk) ??
      question.tiles.find((tile) => !usedIds.has(tile.id) && tile.text === expectedChunk)
    if (!match) return

    clearShakeTimer()
    hadMistakeRef.current = true
    setHadMistake(true)
    setWrongTileId(null)
    setWrongMessage(null)

    const nextFilled = filled.concat({ tileId: match.id, text: match.text })
    setFilled(nextFilled)
    navigator.vibrate?.(8)

    if (nextFilled.length === question.chunks.length) {
      answeredRef.current = true
      onAnswer(false, question.word, wrongPairsRef.current.slice())
    }
  }

  return (
    <div className="flex flex-1 select-none flex-col justify-center">
      <div
        className={[
          'flex flex-col items-center justify-center gap-4 rounded-3xl border-2 px-4 py-6 text-center transition-colors',
          feedback === 'correct'
            ? 'border-green-500/70 bg-green-50/70 dark:border-green-500/60 dark:bg-green-500/5'
            : feedback === 'wrong'
            ? 'animate__animated animate__shakeX border-red-500/70 bg-red-50/70 dark:border-red-500/60 dark:bg-red-500/5'
            : 'border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-800/60',
        ].join(' ')}
      >
        <QuestionMetaBar source={question.source} wrongCount={question.wrongCount} streak={streak} />

        <p className="text-xs font-medium tracking-wide text-gray-400 dark:text-gray-500">按音节顺序拼出单词</p>

        <p
          className={['font-semibold leading-snug text-gray-900 dark:text-gray-50', transText.length > 14 ? 'text-xl' : 'text-2xl'].join(
            ' ',
          )}
        >
          {transText}
        </p>

        <div className="flex items-center justify-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          {question.word.usphone.length > 1 && <span>[{question.word.usphone}]</span>}
          <SpeakerButton onClick={() => onSpeak(question.word.name)} />
        </div>

        <div className="mt-1 flex max-w-full flex-wrap items-center justify-center gap-1.5 px-1" aria-live="polite">
          {question.chunks.map((_, index) => {
            const slot = filled[index]
            const isFilled = slot !== undefined
            const isCurrent = index === filled.length && feedback === null

            const slotTone = isFilled
              ? feedback === 'correct'
                ? 'border-green-400 bg-green-50 text-green-700 dark:border-green-500/50 dark:bg-green-500/15 dark:text-green-300'
                : 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200'
              : isCurrent
              ? 'border-indigo-500 bg-indigo-50/40 text-indigo-400 dark:border-indigo-400 dark:bg-indigo-500/10 dark:text-indigo-300'
              : 'border-dashed border-gray-300 bg-transparent text-gray-300 dark:border-gray-700 dark:text-gray-600'

            return (
              <Fragment key={index}>
                {index > 0 && (
                  <span className="text-sm font-bold text-gray-300 dark:text-gray-600" aria-hidden="true">
                    ·
                  </span>
                )}
                <span
                  data-chunk-slot=""
                  data-filled={isFilled ? 'true' : 'false'}
                  className={[
                    'inline-flex min-h-[2.5rem] min-w-[3rem] items-center justify-center rounded-xl border-2 px-3 py-1 text-lg font-semibold transition-colors',
                    slotTone,
                  ].join(' ')}
                >
                  {slot ? slot.text : '\u00A0'}
                </span>
              </Fragment>
            )
          })}
        </div>

        <div className="flex min-h-[3.5rem] w-full items-center justify-center" aria-live="polite">
          {feedback === 'wrong' ? (
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-xs text-gray-500 dark:text-gray-400">正确拼写</span>
              <span className="text-2xl font-bold text-green-600 dark:text-green-400">{question.word.name}</span>
              <span className="text-xs font-medium tracking-wide text-gray-400 dark:text-gray-500">{question.chunks.join(' · ')}</span>
            </div>
          ) : feedback === 'correct' ? (
            <p className="flex items-center gap-1 text-sm font-semibold text-green-600 dark:text-green-400">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              一次拼对
            </p>
          ) : wrongMessage ? (
            <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{wrongMessage}</p>
          ) : null}
        </div>
      </div>

      <div className="mt-5 pb-1">
        <div className={['grid gap-2.5', gridColsClass].join(' ')} role="group" aria-label="音节词块">
          {question.tiles.map((tile) => {
            const used = usedIds.has(tile.id)
            const isWrong = wrongTileId === tile.id

            const tileTone = used
              ? 'border-gray-200 bg-gray-100 text-gray-300 opacity-40 dark:border-gray-800 dark:bg-gray-800/60 dark:text-gray-600'
              : isWrong
              ? 'animate__animated animate__shakeX border-red-500 bg-red-50 text-red-600 dark:border-red-500 dark:bg-red-500/15 dark:text-red-300'
              : 'border-gray-200 bg-white text-gray-900 shadow-sm active:scale-95 active:border-indigo-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'

            return (
              <button
                key={tile.id}
                type="button"
                data-chunk-tile=""
                data-chunk-text={tile.text}
                data-distractor={tile.distractor ? 'true' : 'false'}
                onClick={() => handlePickTile(tile)}
                disabled={feedback !== null || used}
                aria-label={`词块 ${tile.text}`}
                className={[
                  'min-h-[56px] rounded-2xl border-2 px-3 py-2 text-lg font-semibold transition disabled:cursor-not-allowed',
                  tileTone,
                ].join(' ')}
              >
                {tile.text}
              </button>
            )
          })}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {question.chunks.length} 块拼成 · {trapCount} 个陷阱
          </span>
          <button
            type="button"
            onClick={handleHintNext}
            disabled={feedback !== null || filled.length >= question.chunks.length}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 text-sm font-medium text-amber-700 transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
          >
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
            提示下一块
          </button>
        </div>
      </div>
    </div>
  )
}
