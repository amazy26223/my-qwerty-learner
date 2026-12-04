import type { WordRecordLite } from './store'
import type { IMobileReview, MistakeProfile } from './types'
import type { IPracticeSession } from '@/utils/practice/types'
import dayjs from 'dayjs'

/**
 * 手机端 & 跨端（手机 + 电脑）学习统计（纯函数，无浏览器依赖）
 *
 * - 手机单题耗时用 `min(elapsedMs, 30_000)` 封顶，避免手机放口袋 10 分钟把时长撑爆；
 * - 连续天数取「手机答题日 ∪ 桌面会话日」的并集，两台设备任意一端练了都不断签；
 * - 14 天趋势同时包含手机复习词数与电脑练习词数，供手机统计页和桌面 /records 复用。
 */

const MAX_WORD_ELAPSED_MS = 30_000
const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export type MobilePeriodStats = {
  reviewCount: number
  correctCount: number
  wrongCount: number
  /** 0~100 整数 */
  accuracy: number
  /** 估算活跃时长（秒，单题上限 30s） */
  activeSeconds: number
  /** 去重词数 */
  uniqueWordCount: number
}

export type MobileOverview = {
  today: MobilePeriodStats
  week: MobilePeriodStats
  total: MobilePeriodStats
  /** 跨端连续学习天数（手机 ∪ 桌面） */
  streakDays: number
  /** 最近一次手机答题时间戳（unix 秒，没有为 0） */
  lastReviewAt: number
}

export type CombinedDayActivity = {
  /** YYYY-MM-DD */
  day: string
  /** MM-DD */
  shortLabel: string
  weekday: string
  mobileWords: number
  mobileCorrect: number
  desktopWords: number
  desktopActiveSeconds: number
  totalWords: number
}

export type WeakWordStat = {
  word: string
  dict: string
  desktopWrong: number
  mobileWrong: number
  mobileCorrect: number
  totalWrong: number
  lastWrongAt: number
}

export type ConfusedLetterStat = {
  expected: string
  actual: string
  count: number
}

export const EMPTY_MOBILE_PERIOD: MobilePeriodStats = {
  reviewCount: 0,
  correctCount: 0,
  wrongCount: 0,
  accuracy: 0,
  activeSeconds: 0,
  uniqueWordCount: 0,
}

function dayKeyOf(unixSec: number): string {
  return dayjs(unixSec * 1000).format('YYYY-MM-DD')
}

export function summarizeMobileReviews(reviews: IMobileReview[]): MobilePeriodStats {
  if (reviews.length === 0) return { ...EMPTY_MOBILE_PERIOD }

  let correctCount = 0
  let wrongCount = 0
  let totalMs = 0
  const words = new Set<string>()

  for (const r of reviews) {
    if (r.result === 'correct') correctCount += 1
    else wrongCount += 1
    const clamped = Math.min(Math.max(0, r.elapsedMs || 0), MAX_WORD_ELAPSED_MS)
    totalMs += clamped
    if (r.word) words.add(r.word)
  }

  const total = correctCount + wrongCount
  return {
    reviewCount: total,
    correctCount,
    wrongCount,
    accuracy: total > 0 ? Math.round((correctCount / total) * 100) : 0,
    activeSeconds: Math.round(totalMs / 1000),
    uniqueWordCount: words.size,
  }
}

/** 计算跨端连续天数（手机答题日 ∪ 桌面会话日）：今天练了从今天算，否则昨天练了从昨天算 */
export function computeCombinedStreakDays(reviews: IMobileReview[], sessions: IPracticeSession[] = [], nowMs: number = Date.now()): number {
  const activeDays = new Set<string>()
  for (const r of reviews) {
    if (r.timeStamp > 0) activeDays.add(dayKeyOf(r.timeStamp))
  }
  for (const s of sessions) {
    if (s.startTime > 0) activeDays.add(dayKeyOf(s.startTime))
  }
  if (activeDays.size === 0) return 0

  const today = dayjs(nowMs).startOf('day')
  let cursor = activeDays.has(today.format('YYYY-MM-DD')) ? today : today.subtract(1, 'day')
  if (!activeDays.has(cursor.format('YYYY-MM-DD'))) return 0

  let streak = 0
  while (activeDays.has(cursor.format('YYYY-MM-DD'))) {
    streak += 1
    cursor = cursor.subtract(1, 'day')
  }
  return streak
}

/** 手机端总览统计（今日 / 近 7 天 / 累计 + 跨端连续天数） */
export function computeMobileOverview(
  reviews: IMobileReview[],
  sessions: IPracticeSession[] = [],
  nowMs: number = Date.now(),
): MobileOverview {
  const todayStartSec = Math.floor(dayjs(nowMs).startOf('day').valueOf() / 1000)
  const weekStartSec = Math.floor(dayjs(nowMs).startOf('day').subtract(6, 'day').valueOf() / 1000)

  const todayList: IMobileReview[] = []
  const weekList: IMobileReview[] = []
  let lastReviewAt = 0

  for (const r of reviews) {
    if (r.timeStamp > lastReviewAt) lastReviewAt = r.timeStamp
    if (r.timeStamp >= todayStartSec) todayList.push(r)
    if (r.timeStamp >= weekStartSec) weekList.push(r)
  }

  return {
    today: summarizeMobileReviews(todayList),
    week: summarizeMobileReviews(weekList),
    total: summarizeMobileReviews(reviews),
    streakDays: computeCombinedStreakDays(reviews, sessions, nowMs),
    lastReviewAt,
  }
}

/** 最近 N 天（默认 14 天，升序）跨端每日练习统计 */
export function computeCombinedRecentDays(
  reviews: IMobileReview[],
  sessions: IPracticeSession[] = [],
  days = 14,
  nowMs: number = Date.now(),
): CombinedDayActivity[] {
  const today = dayjs(nowMs).startOf('day')
  const byDay = new Map<string, CombinedDayActivity>()

  for (let i = days - 1; i >= 0; i--) {
    const date = today.subtract(i, 'day')
    const day = date.format('YYYY-MM-DD')
    byDay.set(day, {
      day,
      shortLabel: date.format('MM-DD'),
      weekday: WEEKDAY_LABELS[date.day()],
      mobileWords: 0,
      mobileCorrect: 0,
      desktopWords: 0,
      desktopActiveSeconds: 0,
      totalWords: 0,
    })
  }

  for (const r of reviews) {
    const bucket = byDay.get(dayKeyOf(r.timeStamp))
    if (!bucket) continue
    bucket.mobileWords += 1
    if (r.result === 'correct') bucket.mobileCorrect += 1
    bucket.totalWords += 1
  }

  for (const s of sessions) {
    const bucket = byDay.get(dayKeyOf(s.startTime))
    if (!bucket) continue
    const words = s.wordCount || 0
    bucket.desktopWords += words
    bucket.desktopActiveSeconds += s.activeSeconds || 0
    bucket.totalWords += words
  }

  return Array.from(byDay.values())
}

/** 汇总高频错词榜（合并桌面 wordRecords 与手机 mobileReviews，按总错次降序） */
export function computeTopWeakWords(
  wordRecords: WordRecordLite[],
  mobileReviews: IMobileReview[],
  dict?: string,
  limit = 15,
): WeakWordStat[] {
  const map = new Map<string, WeakWordStat>()

  const getOrCreate = (word: string, itemDict: string): WeakWordStat => {
    const key = word.toLowerCase()
    let entry = map.get(key)
    if (!entry) {
      entry = {
        word,
        dict: itemDict,
        desktopWrong: 0,
        mobileWrong: 0,
        mobileCorrect: 0,
        totalWrong: 0,
        lastWrongAt: 0,
      }
      map.set(key, entry)
    }
    return entry
  }

  for (const rec of wordRecords) {
    if (!rec.word || (rec.wrongCount ?? 0) <= 0) continue
    if (dict && rec.dict !== dict) continue
    const entry = getOrCreate(rec.word, rec.dict)
    entry.desktopWrong += rec.wrongCount
    entry.totalWrong += rec.wrongCount
    if (rec.timeStamp > entry.lastWrongAt) entry.lastWrongAt = rec.timeStamp
  }

  for (const rev of mobileReviews) {
    if (!rev.word) continue
    if (dict && rev.dict !== dict) continue
    const entry = getOrCreate(rev.word, rev.dict)
    if (rev.result === 'wrong') {
      entry.mobileWrong += 1
      entry.totalWrong += 1
      if (rev.timeStamp > entry.lastWrongAt) entry.lastWrongAt = rev.timeStamp
    } else {
      entry.mobileCorrect += 1
    }
  }

  return Array.from(map.values())
    .filter((item) => item.totalWrong > 0)
    .sort((a, b) => b.totalWrong - a.totalWrong || b.lastWrongAt - a.lastWrongAt || (a.word < b.word ? -1 : 1))
    .slice(0, limit)
}

/** 汇总跨端最常按错的字母对 Top N（例如 e → i · 14次） */
export function computeTopConfusedLetters(wordRecords: WordRecordLite[], mobileReviews: IMobileReview[], limit = 6): ConfusedLetterStat[] {
  const counts = new Map<string, number>()

  const bump = (expectedRaw: string, actualRaw: string) => {
    const expected = expectedRaw.toLowerCase()
    const actual = actualRaw.toLowerCase()
    if (expected.length !== 1 || actual.length !== 1) return
    if (expected < 'a' || expected > 'z' || actual < 'a' || actual > 'z') return
    if (expected === actual) return
    const key = `${expected}|${actual}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  for (const rec of wordRecords) {
    if (!rec.mistakes || !rec.word) continue
    const lower = rec.word.toLowerCase()
    for (const [idxStr, keys] of Object.entries(rec.mistakes)) {
      const idx = Number(idxStr)
      if (!Number.isInteger(idx) || idx < 0 || idx >= lower.length) continue
      if (!Array.isArray(keys)) continue
      for (const actual of keys) {
        if (typeof actual === 'string') bump(lower[idx], actual)
      }
    }
  }

  for (const rev of mobileReviews) {
    if (!rev.wrongLetters) continue
    for (const pair of rev.wrongLetters) {
      if (pair && typeof pair.expected === 'string' && typeof pair.actual === 'string') {
        bump(pair.expected, pair.actual)
      }
    }
  }

  return Array.from(counts.entries())
    .map(([key, count]) => {
      const [expected, actual] = key.split('|')
      return { expected, actual, count }
    })
    .sort((a, b) => b.count - a.count || (a.expected + a.actual < b.expected + b.actual ? -1 : 1))
    .slice(0, limit)
}

function isAsciiLetter(ch: string): boolean {
  return ch.length === 1 && ch >= 'a' && ch <= 'z'
}

/**
 * 纯函数：从桌面 wordRecords.mistakes + 手机 mobileReviews.wrongLetters 汇总个人错因画像，
 * 给音节词块模式和字母拼词模式生成个性化干扰项。
 */
export function buildMistakeProfile(wordRecords: WordRecordLite[], mobileReviews: IMobileReview[]): MistakeProfile {
  const globalCounts = new Map<string, Map<string, number>>()
  const wordCounts = new Map<string, Map<string, number>>()

  const bump = (word: string, expectedRaw: string, actualRaw: string) => {
    const expected = expectedRaw.toLowerCase()
    const actual = actualRaw.toLowerCase()
    if (!isAsciiLetter(expected) || !isAsciiLetter(actual) || expected === actual) return

    let targets = globalCounts.get(expected)
    if (!targets) {
      targets = new Map<string, number>()
      globalCounts.set(expected, targets)
    }
    targets.set(actual, (targets.get(actual) ?? 0) + 1)

    const wKey = word.toLowerCase()
    const pairKey = `${expected}|${actual}`
    let wMap = wordCounts.get(wKey)
    if (!wMap) {
      wMap = new Map<string, number>()
      wordCounts.set(wKey, wMap)
    }
    wMap.set(pairKey, (wMap.get(pairKey) ?? 0) + 1)
  }

  for (const record of wordRecords) {
    if (!record.mistakes || !record.word) continue
    const lowerWord = record.word.toLowerCase()
    for (const [indexStr, wrongKeys] of Object.entries(record.mistakes)) {
      const idx = Number(indexStr)
      if (!Number.isInteger(idx) || idx < 0 || idx >= lowerWord.length) continue
      const expected = lowerWord[idx]
      if (!Array.isArray(wrongKeys)) continue
      for (const actual of wrongKeys) {
        if (typeof actual === 'string') bump(lowerWord, expected, actual)
      }
    }
  }

  for (const review of mobileReviews) {
    if (!review.wrongLetters || !review.word) continue
    for (const pair of review.wrongLetters) {
      if (pair && typeof pair.expected === 'string' && typeof pair.actual === 'string') {
        bump(review.word, pair.expected, pair.actual)
      }
    }
  }

  const globalConfusions: Record<string, string[]> = {}
  globalCounts.forEach((targets, expected) => {
    globalConfusions[expected] = Array.from(targets.entries())
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([actual]) => actual)
  })

  const wordConfusions: Record<string, { expected: string; actual: string }[]> = {}
  wordCounts.forEach((pairs, word) => {
    wordConfusions[word] = Array.from(pairs.entries())
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([key]) => {
        const [expected, actual] = key.split('|')
        return { expected, actual }
      })
  })

  return { globalConfusions, wordConfusions }
}
