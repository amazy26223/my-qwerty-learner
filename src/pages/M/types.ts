import type { Word } from '@/typings'

/** 页面三态：首页 → 练习 → 结果 */
export type MobileScreen = 'home' | 'practice' | 'result'

/** 单题反馈状态：null 表示还没作答 */
export type AnswerFeedback = 'correct' | 'wrong' | null

/** 结果页要复习的错词（只保留页面需要的字段） */
export type WrongWord = Pick<Word, 'name' | 'trans'>

/** 一轮练习的结果快照 */
export type RoundResult = {
  total: number
  correct: number
  wrongWords: WrongWord[]
  elapsedMs: number
}
