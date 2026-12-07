import type { IMobileReview, MobileMode } from './types'
import { db } from '@/utils/db'
import type { LetterMistakes } from '@/utils/db/record'
import type { IPracticeSession } from '@/utils/practice/types'

export { buildMistakeProfile } from './stats'

/**
 * 手机答题记录与跨端数据的读写
 *
 * 为什么不写进 `wordRecords`：
 *   桌面端的 Analysis / 学习记录用 `wordRecords.timing` 算 WPM，手机点按没有逐键时间戳，
 *   写进去会把统计算坏（timing 为空 → 除零）。所以单独一张 `mobileReviews` 表（DB v5），
 *   云同步会整库带走，并按 `merge.ts` 的自然键做并集。
 */

export type MobileReviewInput = {
  word: string
  dict: string
  mode: MobileMode
  correct: boolean
  wrongLetters?: { expected: string; actual: string }[]
  elapsedMs?: number
  /** 默认取当前时间（unix 秒） */
  timeStamp?: number
}

/** 写一条答题记录（Dexie 写钩子会自动标记「本地有改动」，下次同步会带上） */
export async function saveMobileReview(input: MobileReviewInput): Promise<number | undefined> {
  const record: IMobileReview = {
    word: input.word,
    dict: input.dict,
    timeStamp: input.timeStamp ?? Math.floor(Date.now() / 1000),
    mode: input.mode,
    result: input.correct ? 'correct' : 'wrong',
    wrongLetters: input.wrongLetters ?? [],
    elapsedMs: Math.max(0, Math.round(input.elapsedMs ?? 0)),
  }
  try {
    const id = await db.mobileReviews.add(record)
    return typeof id === 'number' ? id : undefined
  } catch (error) {
    console.error('[mobile] 保存答题记录失败', error)
    return undefined
  }
}

/** 读某个词典（或全部）的手机答题记录，按时间升序 */
export async function loadMobileReviews(dict?: string): Promise<IMobileReview[]> {
  try {
    const records = dict ? await db.mobileReviews.where('dict').equals(dict).toArray() : await db.mobileReviews.toArray()
    return records.sort((a, b) => a.timeStamp - b.timeStamp)
  } catch (error) {
    console.error('[mobile] 读取答题记录失败', error)
    return []
  }
}

export type WordRecordLite = {
  word: string
  dict: string
  wrongCount: number
  timeStamp: number
  mistakes?: LetterMistakes
}

/**
 * 读桌面端**全部**词记录（章节覆盖统计用：练过但没错的词也要算已覆盖）。
 * 错词队列/错因画像请用 `loadWrongWordRecords`（只返回 wrongCount > 0 的）。
 */
export async function loadAllWordRecords(dict?: string): Promise<WordRecordLite[]> {
  try {
    const records = await db.wordRecords.toArray()
    return records
      .filter((record) => !dict || record.dict === dict)
      .map((record) => ({
        word: record.word,
        dict: record.dict,
        wrongCount: record.wrongCount ?? 0,
        timeStamp: record.timeStamp ?? 0,
        mistakes: record.mistakes,
      }))
  } catch (error) {
    console.error('[mobile] 读取全部词记录失败', error)
    return []
  }
}

/** 读桌面端词记录里「出过错」的部分（错词队列 + 个性化陷阱块的原料） */
export async function loadWrongWordRecords(dict?: string): Promise<WordRecordLite[]> {
  try {
    const records = await db.wordRecords.toArray()
    return records
      .filter((record) => (record.wrongCount ?? 0) > 0 && (!dict || record.dict === dict))
      .map((record) => ({
        word: record.word,
        dict: record.dict,
        wrongCount: record.wrongCount ?? 0,
        timeStamp: record.timeStamp ?? 0,
        mistakes: record.mistakes,
      }))
  } catch (error) {
    console.error('[mobile] 读取词记录失败', error)
    return []
  }
}

/** 读桌面端学习会话（手机端跨端统计 & 连续天数用） */
export async function loadPracticeSessionsLite(): Promise<IPracticeSession[]> {
  try {
    return await db.practiceSessions.orderBy('startTime').toArray()
  } catch (error) {
    console.error('[mobile] 读取桌面会话失败', error)
    return []
  }
}
