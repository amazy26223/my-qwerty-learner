import { usePronunciation } from '../hooks/usePronunciation'
import type { AnswerFeedback, RoundResult, WrongWord } from '../types'
import ChoiceQuestionView from './ChoiceQuestionView'
import ChunkQuestionView from './ChunkQuestionView'
import SpellQuestionView from './SpellQuestionView'
import type { Word } from '@/typings'
import { recordAnswerResult, saveMobileReview } from '@/utils/mobile'
import type { MobileDictId, MobileMode, MobileQuestion, MobileSpeakType } from '@/utils/mobile'
import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

type Props = {
  questions: MobileQuestion[]
  dictId: MobileDictId
  mode: MobileMode
  /** 每换一个词自动读一遍（与电脑端「自动发音」一致） */
  autoSpeak: boolean
  /** 美音 / 英音 */
  speakType: MobileSpeakType
  onExit: () => void
  onFinish: (result: RoundResult) => void
}

/** 反馈停留：答对短、答错留足看正确拼写/正确选项的时间 */
const CORRECT_DELAY_MS = 650
const WRONG_DELAY_MS = 1200

type WrongPair = { expected: string; actual: string }

export default function PracticeScreen({ questions, dictId, mode, autoSpeak, speakType, onExit, onFinish }: Props) {
  const [index, setIndex] = useState(0)
  const [feedback, setFeedback] = useState<AnswerFeedback>(null)
  const [streak, setStreak] = useState(0)

  const wrongWordsRef = useRef<WrongWord[]>([])
  const elapsedAccRef = useRef(0)
  const answeredRef = useRef(false)
  const finishedRef = useRef(false)
  const maxStreakRef = useRef(0)
  const streakRef = useRef(0)
  const questionStartedAtRef = useRef(Date.now())

  const { play, stop, prefetch } = usePronunciation(speakType)

  const total = questions.length
  const question = questions[index]
  const current = index + 1
  const progress = total > 0 ? (current / total) * 100 : 0

  /** 换题时停掉上一题的发音（错误时自动播放的那段） */
  useEffect(() => {
    stop()
  }, [index, stop])

  /** 预取下一题的发音，换题时自动播放不用等下载 */
  useEffect(() => {
    prefetch(questions[index + 1]?.word.name)
  }, [index, prefetch, questions])

  /**
   * 自动发音（与电脑端一致）：每换一个词，「看到题目」后自动读一遍。
   * 用 index + 词名做去重键，避免 React 重渲染时重复播放。
   */
  const lastAutoPlayedRef = useRef('')
  useEffect(() => {
    if (!autoSpeak || !question) return
    const key = `${index}|${question.word.name}`
    if (lastAutoPlayedRef.current === key) return
    lastAutoPlayedRef.current = key

    const timer = window.setTimeout(() => play(question.word.name), 180)
    return () => window.clearTimeout(timer)
  }, [autoSpeak, index, play, question])

  const handleAnswer = useCallback(
    (correct: boolean, word: Word, wrongLetters?: WrongPair[]) => {
      // 同一题只记录一次；子组件连点 / 反馈动画期间重复触发都在这里挡住
      if (answeredRef.current) return
      answeredRef.current = true

      const elapsedMs = Date.now() - questionStartedAtRef.current
      elapsedAccRef.current += elapsedMs

      if (correct) {
        streakRef.current += 1
        if (streakRef.current > maxStreakRef.current) maxStreakRef.current = streakRef.current
        setStreak(streakRef.current)
        navigator.vibrate?.(10)
      } else {
        streakRef.current = 0
        setStreak(0)
        navigator.vibrate?.([20, 40, 20])
        wrongWordsRef.current.push({ name: word.name, trans: word.trans.slice(), usphone: word.usphone })
        // 答错时自动读一遍正确单词，帮助建立声音记忆
        play(word.name)
      }

      recordAnswerResult(correct)
      // 落到 IndexedDB（mobileReviews 表），随云同步并集带回电脑
      void saveMobileReview({
        word: word.name,
        dict: dictId,
        mode,
        correct,
        wrongLetters: wrongLetters ?? [],
        elapsedMs,
      })

      setFeedback(correct ? 'correct' : 'wrong')
    },
    [dictId, mode, play],
  )

  /**
   * 反馈时序：650ms / 1200ms 后自动下一题；最后一题则结算。
   * 用 effect 管理 timer，退出页面或切题时能可靠清理。
   */
  useEffect(() => {
    if (feedback === null) return

    const timer = window.setTimeout(
      () => {
        if (index + 1 >= total) {
          if (finishedRef.current) return
          finishedRef.current = true
          onFinish({
            total,
            correct: total - wrongWordsRef.current.length,
            wrongWords: wrongWordsRef.current.slice(),
            elapsedMs: elapsedAccRef.current,
            maxStreak: maxStreakRef.current,
          })
          return
        }

        questionStartedAtRef.current = Date.now()
        setIndex((value) => value + 1)
        setFeedback(null)
        answeredRef.current = false
      },
      feedback === 'correct' ? CORRECT_DELAY_MS : WRONG_DELAY_MS,
    )

    return () => window.clearTimeout(timer)
  }, [feedback, index, onFinish, total])

  const handleExit = () => {
    stop()
    onExit()
  }

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-5 pb-[env(safe-area-inset-bottom)]">
      <header className="flex items-center gap-3 pt-4">
        <span className="w-20 shrink-0 text-sm font-semibold tabular-nums text-gray-700 dark:text-gray-300">
          第 {current} / {total}
        </span>

        <div
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
          role="progressbar"
          aria-label="本轮进度"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={current}
        >
          <div
            className="h-full rounded-full bg-indigo-500 transition-all duration-300 dark:bg-indigo-400"
            style={{ width: `${progress}%` }}
          />
        </div>

        <button
          type="button"
          onClick={handleExit}
          aria-label="退出本轮练习"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-gray-500 transition active:scale-95 active:bg-gray-100 dark:text-gray-400 dark:active:bg-gray-800"
        >
          <X className="h-6 w-6" aria-hidden="true" />
        </button>
      </header>

      <main className="flex flex-1 flex-col pb-6 pt-4">
        {question.mode === 'chunk' ? (
          <ChunkQuestionView
            key={`chunk-${index}`}
            question={question}
            feedback={feedback}
            streak={streak}
            onSpeak={play}
            onAnswer={handleAnswer}
          />
        ) : question.mode === 'spell' ? (
          <SpellQuestionView
            key={`spell-${index}`}
            question={question}
            feedback={feedback}
            streak={streak}
            onSpeak={play}
            onAnswer={handleAnswer}
          />
        ) : (
          <ChoiceQuestionView
            key={`choice-${index}`}
            question={question}
            feedback={feedback}
            streak={streak}
            onSpeak={play}
            onAnswer={handleAnswer}
          />
        )}
      </main>
    </div>
  )
}
