import type { Word } from '@/typings'

/** 手机端复习的两种点按模式 */
export type MobileMode = 'spell' | 'choice'

/**
 * 手机上的一次答题记录（写入 RecordDB v5 的 mobileReviews 表）
 * 与桌面的 wordRecords 分开存，避免污染桌面端的 WPM/正确率统计；
 * 云同步按 `merge.ts` 里的自然键（word|dict|timeStamp）做并集，不覆盖不丢。
 */
export interface IMobileReview {
  id?: number
  word: string
  dict: string
  /** unix 秒 */
  timeStamp: number
  mode: MobileMode
  result: 'correct' | 'wrong'
  /** 拼词模式点错时的「该点哪个 / 实际点了哪个」 */
  wrongLetters: { expected: string; actual: string }[]
  /** 本题耗时（毫秒） */
  elapsedMs: number
}

/** 手机端可选的词典 */
export type MobileDictId = 'cet4' | 'cet6'

/** 一次答题的结果（原型阶段只存在内存/localStorage，后续接 mobileReviews 表） */
export type MobileAnswer = {
  word: string
  mode: MobileMode
  correct: boolean
  /** 拼词模式下点错时，记录「该点哪个字母却点了哪个」 */
  wrongLetters: { expected: string; actual: string }[]
  elapsedMs: number
}

/** 拼词题的一个字母块 */
export type SpellTile = {
  /** 唯一 key（重复字母也各自独立） */
  id: string
  char: string
  /** 是否为干扰字母（不在答案里） */
  distractor: boolean
}

export type SpellQuestion = {
  mode: 'spell'
  word: Word
  /** 打乱后的字母块（含 2~3 个干扰字母） */
  tiles: SpellTile[]
  /** 答案字母序列（小写） */
  answer: string[]
}

export type ChoiceOption = {
  text: string
  correct: boolean
}

export type ChoiceQuestion = {
  mode: 'choice'
  word: Word
  options: ChoiceOption[]
}

export type MobileQuestion = SpellQuestion | ChoiceQuestion
