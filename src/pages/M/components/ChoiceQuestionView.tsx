import type { AnswerFeedback } from '../types'
import QuestionMetaBar from './QuestionMetaBar'
import SpeakerButton from './SpeakerButton'
import type { Word } from '@/typings'
import type { ChoiceQuestion } from '@/utils/mobile'
import { useRef, useState } from 'react'

type Props = {
  question: ChoiceQuestion
  feedback: AnswerFeedback
  streak: number
  onSpeak: (word: string) => void
  onAnswer: (correct: boolean, word: Word, wrongLetters?: { expected: string; actual: string }[]) => void
}

/** 四选一：看英文单词选中文释义；选错时错项标红、正确项标绿 */
export default function ChoiceQuestionView({ question, feedback, streak, onSpeak, onAnswer }: Props) {
  const [selected, setSelected] = useState<number | null>(null)
  const answeredRef = useRef(false)

  const handleSelect = (index: number) => {
    // 同一帧内的连点也要挡住：React 的 feedback 状态更新是异步的
    if (answeredRef.current || feedback !== null) return
    answeredRef.current = true

    const option = question.options[index]
    setSelected(index)
    onAnswer(option.correct, question.word)
  }

  return (
    <div className="flex flex-1 select-none flex-col">
      <div
        className={[
          'flex flex-1 flex-col items-center justify-center gap-4 rounded-3xl border-2 px-4 py-6 text-center transition-colors',
          feedback === 'correct'
            ? 'border-green-500/70 bg-green-50/70 dark:border-green-500/60 dark:bg-green-500/5'
            : feedback === 'wrong'
            ? 'border-red-500/70 bg-red-50/70 dark:border-red-500/60 dark:bg-red-500/5'
            : 'border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-800/60',
        ].join(' ')}
      >
        <QuestionMetaBar source={question.source} wrongCount={question.wrongCount} streak={streak} />
        <p className="text-xs font-medium tracking-wide text-gray-400 dark:text-gray-500">看单词，选释义</p>
        <p className="break-all text-4xl font-bold tracking-tight text-gray-900 dark:text-gray-50">{question.word.name}</p>

        <div className="flex items-center justify-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          {question.word.usphone.length > 1 && <span>[{question.word.usphone}]</span>}
          <SpeakerButton onClick={() => onSpeak(question.word.name)} />
        </div>

        <p
          className={[
            'min-h-[1.25rem] text-sm font-medium',
            feedback === 'wrong' ? 'text-red-500 dark:text-red-400' : 'text-green-600 dark:text-green-400',
          ].join(' ')}
          aria-live="polite"
        >
          {feedback === 'wrong' ? '答错了，看看绿色答案' : feedback === 'correct' ? '答对了' : ''}
        </p>
      </div>

      <div
        className={['mt-6 flex flex-col gap-3 pb-1', feedback === 'wrong' ? 'animate__animated animate__shakeX' : ''].join(' ')}
        role="group"
        aria-label="释义选项"
      >
        {question.options.map((option, index) => {
          const revealed = feedback !== null
          const isSelected = selected === index
          const tone = revealed
            ? option.correct
              ? 'border-green-500 bg-green-50 text-green-800 dark:border-green-500/70 dark:bg-green-500/10 dark:text-green-300'
              : isSelected
              ? 'border-red-500 bg-red-50 text-red-800 dark:border-red-500/70 dark:bg-red-500/10 dark:text-red-300'
              : 'border-gray-200 bg-white text-gray-400 opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-500'
            : 'border-gray-200 bg-white text-gray-900 shadow-sm active:scale-[0.99] active:border-indigo-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'

          return (
            <button
              key={`${index}-${option.text}`}
              type="button"
              onClick={() => handleSelect(index)}
              disabled={revealed}
              aria-label={`选项 ${index + 1}：${option.text}`}
              className={[
                'flex min-h-[56px] w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left text-base font-medium leading-snug transition disabled:cursor-not-allowed',
                tone,
              ].join(' ')}
            >
              <span
                className={[
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                  revealed && option.correct
                    ? 'border-green-500 text-green-700 dark:border-green-400 dark:text-green-300'
                    : revealed && isSelected
                    ? 'border-red-500 text-red-700 dark:border-red-400 dark:text-red-300'
                    : 'border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400',
                ].join(' ')}
                aria-hidden="true"
              >
                {String.fromCharCode(65 + index)}
              </span>
              <span className="flex-1">{option.text}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
