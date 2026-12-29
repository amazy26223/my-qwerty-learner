import type { Word } from '@/typings'

/** 手机端复习的三种点按模式：音节词块（推荐）/ 字母块拼词 / 四选一 */
export type MobileMode = 'chunk' | 'spell' | 'choice'

/** 这个词进这一轮的原因 */
export type QueueSource = 'wrong' | 'due' | 'new'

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
  /** 拼词/词块模式点错时的「该点哪个 / 实际点了哪个」 */
  wrongLetters: { expected: string; actual: string }[]
  /** 本题耗时（毫秒） */
  elapsedMs: number
}

/** 手机端可选的词典 */
export type MobileDictId = 'cet6_plus_cet4core' | 'cet6' | 'cet4'

/** 题目来源元信息（展示「错词 · 错 5 次」「到期复习」「新词」徽章用） */
export type QuestionMeta = {
  source?: QueueSource
  wrongCount?: number
  lastWrongAt?: number
}

/** 全局 + 单字维度的个人易错字母画像，用于生成个性化干扰块/干扰字母 */
export type MistakeProfile = {
  /** 按频次降序排列：某个目标字母最常被用户误按成哪些字母，例如 { e: ['i', 'a'] } */
  globalConfusions: Record<string, string[]>
  /** 针对某个具体单词的历史误按对 */
  wordConfusions: Record<string, { expected: string; actual: string }[]>
}

/** 一次答题的结果快照 */
export type MobileAnswer = {
  word: string
  mode: MobileMode
  correct: boolean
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

export type SpellQuestion = QuestionMeta & {
  mode: 'spell'
  word: Word
  /** 打乱后的字母块（含 2 个干扰字母） */
  tiles: SpellTile[]
  /** 答案字母序列（小写） */
  answer: string[]
}

/** 音节词块拼词的一个词块按钮 */
export type ChunkTile = {
  /** 唯一 key（重复音节也各自独立） */
  id: string
  text: string
  /** 是否为陷阱干扰块 */
  distractor: boolean
  /** 若由个人历史错因生成，标明原因（如 "易混 e→i"） */
  trapReason?: string
}

export type ChunkQuestion = QuestionMeta & {
  mode: 'chunk'
  word: Word
  /** 按顺序排列的正确音节块（chunks.join('') === word.name.toLowerCase()） */
  chunks: string[]
  /** 打乱后的可选词块（含 2 个陷阱块） */
  tiles: ChunkTile[]
}

export type ChoiceOption = {
  text: string
  correct: boolean
}

export type ChoiceQuestion = QuestionMeta & {
  mode: 'choice'
  word: Word
  options: ChoiceOption[]
}

export type MobileQuestion = ChunkQuestion | SpellQuestion | ChoiceQuestion
