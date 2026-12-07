import type { IMobileReview } from './types'
import { CHAPTER_LENGTH } from '@/constants'
import type { Word } from '@/typings'

/**
 * 跨端「章节」统一视图（纯函数，无浏览器依赖）
 *
 * 桌面端按词典顺序每 CHAPTER_LENGTH（20）词切一章（`wordList.slice(chapter*20, (chapter+1)*20)`，
 * chapter 从 0 开始）。手机端练习是从队列里随机抽词，本身没有章节概念，
 * 所以这里用**同一个词库顺序**把手机复习过的词也归回它所在章节，
 * 从而得到和电脑端完全一致的第 N 章划分。
 */

export type ChapterStatus = 'new' | 'learning' | 'mastered'

export type ChapterProgress = {
  /** 0 基章节号（与桌面 `wordRecords.chapter` 一致） */
  chapter: number
  /** 展示用的「第 N 章」 */
  label: string
  /** 该章在词库里的起止下标（含头不含尾） */
  startIndex: number
  endIndex: number
  /** 该章总词数（末章可能不足 20） */
  totalWords: number
  /** 电脑端练过的不同词数 */
  desktopPracticed: number
  /** 电脑端出过错的不同词数 */
  desktopWrong: number
  /** 手机端复习过的不同词数 */
  mobileReviewed: number
  /** 手机端答错过的不同词数 */
  mobileWrong: number
  /** 双端合并后接触过的不同词数 */
  coveredWords: number
  /** 双端合并覆盖率（0~100 整数） */
  coverage: number
  /** 双端合并按键正确率估算（0~100；无记录为 null） */
  accuracy: number | null
  status: ChapterStatus
}

export type ChapterSummary = {
  totalChapters: number
  /** 已开始（至少练过一个词）的章节数 */
  startedChapters: number
  /** 已掌握（整章都练过且零错）的章节数 */
  masteredChapters: number
  /** 当前所在章节（0 基，第一个未满覆盖的章；全满时为最后一章） */
  currentChapter: number
  /** 词库总词数 */
  totalWords: number
  /** 双端合并后接触过的不同词数 */
  coveredWords: number
  /** 总覆盖率（0~100 整数） */
  coverage: number
}

type ChapterWordInput = {
  word: string
  dict: string
  wrongCount: number
  timeStamp: number
}

/** 章节长度归一化：非法值（NaN/Infinity/0/负数）回退到 CHAPTER_LENGTH，最小 1 */
function normalizeChapterLength(value?: number): number {
  const raw = Math.floor(Number(value === undefined ? CHAPTER_LENGTH : value))
  if (!Number.isFinite(raw) || raw < 1) return CHAPTER_LENGTH
  return raw
}

/** 词 → 章节号（按词库顺序，同名只认第一次出现） */
export function buildWordChapterIndex(dictWords: Word[], chapterLength = CHAPTER_LENGTH): Map<string, number> {
  const index = new Map<string, number>()
  const size = normalizeChapterLength(chapterLength)
  for (let i = 0; i < dictWords.length; i++) {
    const name = dictWords[i]?.name
    if (!name || index.has(name)) continue
    index.set(name, Math.floor(i / size))
  }
  return index
}

/** 取某一章的全部单词（与桌面章节切换逻辑一致） */
export function getChapterWords(dictWords: Word[], chapter: number, chapterLength = CHAPTER_LENGTH): Word[] {
  const size = normalizeChapterLength(chapterLength)
  const start = chapter * size
  return dictWords.slice(start, start + size)
}

export type BuildChapterProgressInput = {
  dictWords: Word[]
  /** 桌面端词记录（只需 wrongCount / 词名；chapter 字段不用，统一按词库顺序推导） */
  wordRecords: ChapterWordInput[]
  /** 手机端答题记录 */
  mobileReviews: IMobileReview[]
  /** 当前词典 id，给了就只统计该词典的记录 */
  dict?: string
  chapterLength?: number
}

/**
 * 生成每一章的跨端进度。
 * 口径说明：
 * - `coveredWords` = 双端接触过的不同词数（电脑练过 ∪ 手机复习过）
 * - `accuracy` = coveredWords / (coveredWords + 双端错误总次数)，错误次数按词累加
 *   （桌面 wordRecords.wrongCount 求和 + 手机 result==='wrong' 计数）
 */
export function buildChapterProgress(input: BuildChapterProgressInput): ChapterProgress[] {
  const { dictWords, wordRecords, mobileReviews, dict } = input
  const size = normalizeChapterLength(input.chapterLength)
  if (dictWords.length === 0) return []

  const chapterOf = buildWordChapterIndex(dictWords, size)
  const totalChapters = Math.ceil(dictWords.length / size)

  const desktopPracticed = new Map<string, number>() // 章 → 不同词数
  const desktopWrong = new Map<string, number>()
  const desktopWrongTimes = new Map<string, number>()
  const mobileReviewed = new Map<string, number>()
  const mobileWrong = new Map<string, number>()
  const mobileWrongTimes = new Map<string, number>()

  const bump = (map: Map<string, number>, key: number) => {
    const k = String(key)
    map.set(k, (map.get(k) ?? 0) + 1)
  }

  // 桌面：同一词多条记录时「练过」只算一次，「错次」累加
  const desktopSeen = new Set<string>()
  const wrongWordSeen = new Set<string>()
  for (const record of wordRecords) {
    if (!record || !record.word) continue
    if (dict && record.dict !== dict) continue
    const chapter = chapterOf.get(record.word)
    if (chapter === undefined) continue

    if (!desktopSeen.has(record.word)) {
      desktopSeen.add(record.word)
      bump(desktopPracticed, chapter)
    }
    if ((record.wrongCount ?? 0) > 0) {
      if (!desktopWrong.has(String(chapter))) desktopWrong.set(String(chapter), 0)
      const wrongWordsKey = `${chapter}|${record.word}`
      if (!wrongWordSeen.has(wrongWordsKey)) {
        wrongWordSeen.add(wrongWordsKey)
        bump(desktopWrong, chapter)
      }
      desktopWrongTimes.set(String(chapter), (desktopWrongTimes.get(String(chapter)) ?? 0) + (record.wrongCount ?? 0))
    }
  }

  // 手机：同词多条 → 复习按词去重，答错按次累加
  const mobileSeen = new Set<string>()
  const mobileWrongWordSeen = new Set<string>()
  for (const review of mobileReviews) {
    if (!review || !review.word) continue
    if (dict && review.dict !== dict) continue
    const chapter = chapterOf.get(review.word)
    if (chapter === undefined) continue

    if (!mobileSeen.has(review.word)) {
      mobileSeen.add(review.word)
      bump(mobileReviewed, chapter)
    }
    if (review.result === 'wrong') {
      const wrongWordsKey = `${chapter}|${review.word}`
      if (!mobileWrongWordSeen.has(wrongWordsKey)) {
        mobileWrongWordSeen.add(wrongWordsKey)
        bump(mobileWrong, chapter)
      }
      mobileWrongTimes.set(String(chapter), (mobileWrongTimes.get(String(chapter)) ?? 0) + 1)
    }
  }

  const coveredByChapter = new Map<string, number>()
  const allCovered = new Set<string>(desktopSeen)
  mobileSeen.forEach((word) => allCovered.add(word))
  allCovered.forEach((word) => {
    const chapter = chapterOf.get(word)
    if (chapter === undefined) return
    coveredByChapter.set(String(chapter), (coveredByChapter.get(String(chapter)) ?? 0) + 1)
  })

  const result: ChapterProgress[] = []
  for (let chapter = 0; chapter < totalChapters; chapter++) {
    const key = String(chapter)
    const startIndex = chapter * size
    const endIndex = Math.min(startIndex + size, dictWords.length)
    const totalWords = endIndex - startIndex

    const coveredWords = coveredByChapter.get(key) ?? 0
    const wrongTimes = (desktopWrongTimes.get(key) ?? 0) + (mobileWrongTimes.get(key) ?? 0)
    const attempts = coveredWords + wrongTimes
    const coverage = totalWords > 0 ? Math.round((coveredWords / totalWords) * 100) : 0
    const accuracy = attempts > 0 ? Math.max(0, Math.min(100, Math.round((coveredWords / attempts) * 100))) : null

    let status: ChapterStatus = 'new'
    if (coveredWords > 0) {
      const wrongCount = (desktopWrong.get(key) ?? 0) + (mobileWrong.get(key) ?? 0)
      status = wrongCount > 0 ? 'learning' : coveredWords >= totalWords ? 'mastered' : 'learning'
    }

    result.push({
      chapter,
      label: `第 ${chapter + 1} 章`,
      startIndex,
      endIndex,
      totalWords,
      desktopPracticed: desktopPracticed.get(key) ?? 0,
      desktopWrong: desktopWrong.get(key) ?? 0,
      mobileReviewed: mobileReviewed.get(key) ?? 0,
      mobileWrong: mobileWrong.get(key) ?? 0,
      coveredWords,
      coverage,
      accuracy,
      status,
    })
  }

  return result
}

/** 章节总览（给卡片/首页展示「一共多少章、练到哪、覆盖多少」） */
export function summarizeChapters(chapters: ChapterProgress[]): ChapterSummary {
  const totalChapters = chapters.length
  let startedChapters = 0
  let masteredChapters = 0
  let totalWords = 0
  let coveredWords = 0
  let currentChapter = 0
  let foundCurrent = false

  for (const item of chapters) {
    totalWords += item.totalWords
    coveredWords += item.coveredWords
    if (item.coveredWords > 0) startedChapters += 1
    if (item.status === 'mastered') masteredChapters += 1
    if (!foundCurrent && item.coverage < 100) {
      currentChapter = item.chapter
      foundCurrent = true
    }
  }
  if (!foundCurrent && totalChapters > 0) currentChapter = totalChapters - 1

  return {
    totalChapters,
    startedChapters,
    masteredChapters,
    currentChapter,
    totalWords,
    coveredWords,
    coverage: totalWords > 0 ? Math.round((coveredWords / totalWords) * 100) : 0,
  }
}
