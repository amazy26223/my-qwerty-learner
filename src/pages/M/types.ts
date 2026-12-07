import type { Word } from '@/typings'
import type { QueueBreakdown } from '@/utils/mobile'

/** 页面四态：首页 / 统计 / 练习 / 结果 */
export type MobileScreen = 'home' | 'chapters' | 'stats' | 'practice' | 'result'

/** 单题反馈状态：null 表示还没作答 */
export type AnswerFeedback = 'correct' | 'wrong' | null

/** 结果页要复习的错词（支持点击发音与一键重练） */
export type WrongWord = Pick<Word, 'name' | 'trans' | 'usphone'>

/** 一轮练习的结果快照 */
export type RoundResult = {
  total: number
  correct: number
  wrongWords: WrongWord[]
  elapsedMs: number
  maxStreak: number
  breakdown?: QueueBreakdown
}
