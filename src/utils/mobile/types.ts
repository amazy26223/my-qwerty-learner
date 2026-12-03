import type { Word } from '@/typings'

/** 手机端复习的两种点按模式 */
export type MobileMode = 'spell' | 'choice'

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
