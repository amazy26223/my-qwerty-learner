import type { IMobileReview, QueueSource } from './types'
import type { Word } from '@/typings'

export type { QueueSource }

/**
 * 手机端「一轮考哪些词」的选词算法（纯函数 + 阶梯 SRS 排期）
 *
 * 纯函数：不读 storage、不写库、不看系统时间（`now` 由调用方注入），方便在 node 里直接断言。
 *
 * 三张数据表：
 * - 词库 `dicts`：当前词典的全部单词，是唯一可信的「词」白名单，记录里出现但词库没有的词一律忽略；
 * - 桌面 `wordRecords`：错词表，同一词可能多条（每次打错累加一条），需按词聚合；
 * - 手机 `mobileReviews`：答题流水，同一词多条，顺序不保证，需按时间排序后计算连对与间隔。
 *
 * 三个互斥池：
 *   wrong  错词池：桌面出过错、未毕业且尚未进入到期池（近期刚练过 < 10 分钟的降权排后）
 *   due    到期池：达到阶梯 SRS 复习间隔的词（答错 1 天；连对 1/2/3/4+ 次 → 2/4/7/15 天；桌面仅错 2 天）
 *   new    新词池：两张记录表里都没有的词（或仅桌面正确记录）
 * 配额 60% / 30% / 10%（size=12 → 7 / 4 / 1，size=20 → 12 / 6 / 2），某池不足时按 wrong → due → new 补齐。
 */

export type QueueItem = {
  word: Word
  /** 为什么进这轮：错词 / 到期复习 / 新词 */
  source: QueueSource
  /** 桌面端累计错误次数（没有记录为 0） */
  wrongCount: number
  /** 桌面端最近一次错误时间（unix 秒，没有为 0） */
  lastWrongAt: number
  /** 手机端最近一次答题时间（unix 秒，没有为 0） */
  lastReviewAt: number
  /** 手机端当前连续答对次数（用于展示或调试 SRS 阶段） */
  streak: number
}

export type QueueInput = {
  /** 当前词典的全部单词 */
  dicts: Word[]
  /** 桌面端出过错的词记录（可能同一词多条） */
  wordRecords: { word: string; dict: string; wrongCount: number; timeStamp: number }[]
  /** 手机端答题记录（可能同一词多条，顺序无所谓） */
  mobileReviews: IMobileReview[]
  /** 当前词典 id，例如 'cet6'；给了就只取该词典的记录 */
  dict?: string
  /** 一轮词数，默认 12 */
  size?: number
  /** 当前时间（unix 秒），默认 Math.floor(Date.now()/1000)，用于测试注入 */
  now?: number
}

/** 一天的秒数 */
const DAY = 24 * 60 * 60
/** 手机端最近一次答错 → 隔 1 天必须复习 */
const WRONG_GAP = 1 * DAY
/** 手机端连续答对 1 / 2 / 3 / 4+ 次对应的阶梯间隔（天） */
const SRS_CORRECT_GAPS = [2 * DAY, 4 * DAY, 7 * DAY, 15 * DAY]
/** 只在桌面错过、手机从没练过 → 隔 2 天转进到期池（近 2 天内留在错词池马上重练） */
const DESKTOP_ONLY_GAP = 2 * DAY
/** 刚在手机练过不到 10 分钟的词降权到池尾，避免立刻「再来一轮」反复出同一批词 */
const RECENT_COOLDOWN = 10 * 60
/** 手机端连续答对多少次算「已掌握」，从错词池毕业 */
const MASTER_STREAK = 3
/** 默认一轮词数 */
const DEFAULT_SIZE = 12
/** 配额权重：错词 60% / 到期 30% / 新词 10% */
const WEIGHT_WRONG = 0.6
const WEIGHT_DUE = 0.3
/** 错词池排序分权重：错误次数排名 60% + 最近错误时间排名 40% */
const SCORE_BY_COUNT = 0.6
const SCORE_BY_RECENCY = 0.4

type DesktopStat = {
  wrongCount: number
  lastWrongAt: number
}

type ReviewMark = {
  timeStamp: number
  result: 'correct' | 'wrong'
}

type MobileStat = {
  lastReviewAt: number
  lastResult: 'correct' | 'wrong'
  /** 从最后一条往前数的连续答对次数（最后一条为 wrong 时为 0） */
  consecutiveCorrect: number
  /** 最近 MASTER_STREAK 条（按时间升序），用于判断「晚于 lastWrongAt 的连对毕业」 */
  recent: ReviewMark[]
}

type Candidate = {
  word: Word
  wrongCount: number
  lastWrongAt: number
  lastReviewAt: number
  streak: number
}

function aggregateDesktop(
  records: QueueInput['wordRecords'],
  dictFilter: string | undefined,
  isKnown: (name: string) => boolean,
): Map<string, DesktopStat> {
  const stats = new Map<string, DesktopStat>()

  for (const record of records) {
    if (!record || !record.word) continue
    if (dictFilter !== undefined && record.dict !== dictFilter) continue
    if (!isKnown(record.word)) continue

    const prev = stats.get(record.word)
    if (prev === undefined) {
      stats.set(record.word, { wrongCount: record.wrongCount, lastWrongAt: record.timeStamp })
      continue
    }
    prev.wrongCount += record.wrongCount
    if (record.timeStamp > prev.lastWrongAt) prev.lastWrongAt = record.timeStamp
  }

  return stats
}

function aggregateMobile(
  reviews: IMobileReview[],
  dictFilter: string | undefined,
  isKnown: (name: string) => boolean,
): Map<string, MobileStat> {
  const grouped = new Map<string, ReviewMark[]>()

  for (const review of reviews) {
    if (!review || !review.word) continue
    if (dictFilter !== undefined && review.dict !== dictFilter) continue
    if (!isKnown(review.word)) continue

    const mark: ReviewMark = { timeStamp: review.timeStamp, result: review.result }
    const list = grouped.get(review.word)
    if (list === undefined) grouped.set(review.word, [mark])
    else list.push(mark)
  }

  const stats = new Map<string, MobileStat>()
  grouped.forEach((list, word) => {
    list.sort((a, b) => a.timeStamp - b.timeStamp)
    const last = list[list.length - 1]
    let consecutiveCorrect = 0
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].result === 'correct') consecutiveCorrect += 1
      else break
    }
    stats.set(word, {
      lastReviewAt: last.timeStamp,
      lastResult: last.result,
      consecutiveCorrect,
      recent: list.slice(Math.max(0, list.length - MASTER_STREAK)),
    })
  })

  return stats
}

/** 手机端阶梯 SRS 复习间隔（秒）：答错 1 天；连对 1/2/3/4+ 次 → 2/4/7/15 天 */
export function getSrsIntervalSeconds(lastResult: 'correct' | 'wrong', consecutiveCorrect: number): number {
  if (lastResult === 'wrong' || consecutiveCorrect <= 0) return WRONG_GAP
  const stageIndex = Math.min(consecutiveCorrect - 1, SRS_CORRECT_GAPS.length - 1)
  return SRS_CORRECT_GAPS[stageIndex]
}

/** 已掌握判定：手机端最近连续 3 次答对，且都晚于最后一次桌面报错 */
function isMastered(mobile: MobileStat, lastWrongAt: number): boolean {
  if (mobile.recent.length < MASTER_STREAK) return false
  return mobile.recent.every((mark) => mark.result === 'correct' && mark.timeStamp > lastWrongAt)
}

/** 到期判定（阶梯 SRS + 桌面 2 天转到期）；未来时间戳不算到期 */
function isDue(mobile: MobileStat | undefined, desktop: DesktopStat | undefined, now: number): boolean {
  if (mobile !== undefined) {
    const gap = now - mobile.lastReviewAt
    if (gap < 0) return false
    return gap >= getSrsIntervalSeconds(mobile.lastResult, mobile.consecutiveCorrect)
  }
  if (desktop === undefined || desktop.wrongCount <= 0 || desktop.lastWrongAt <= 0) return false
  return now - desktop.lastWrongAt >= DESKTOP_ONLY_GAP
}

/** 越差越靠前的名次（1..N，相同值同名次）：值越大名次越小 */
function rankOf(values: number[]): Map<number, number> {
  const distinct = values.slice().sort((a, b) => b - a)
  const ranks = new Map<number, number>()
  let rank = 0
  let prev: number | undefined

  for (const value of distinct) {
    if (value !== prev) {
      rank += 1
      prev = value
      ranks.set(value, rank)
    }
  }

  return ranks
}

function byName(a: Candidate, b: Candidate): number {
  if (a.word.name < b.word.name) return -1
  if (a.word.name > b.word.name) return 1
  return 0
}

/** 是否处在 10 分钟短期冷却内（刚在手机上练完，避免立刻再来一轮重复出现） */
function isInCooldown(candidate: Candidate, now: number): boolean {
  if (candidate.lastReviewAt <= 0) return false
  const elapsed = now - candidate.lastReviewAt
  return elapsed >= 0 && elapsed < RECENT_COOLDOWN
}

/** 错词池排序：非冷却词优先，池内按「错误次数排名 * 0.6 + 最近错误时间排名 * 0.4」升序 */
function sortWrongPool(candidates: Candidate[], now: number): Candidate[] {
  if (candidates.length <= 1) return candidates.slice()

  const wrongRanks = rankOf(candidates.map((item) => item.wrongCount))
  const timeRanks = rankOf(candidates.map((item) => item.lastWrongAt))
  const fallback = candidates.length

  return candidates
    .map((candidate) => ({
      candidate,
      cooling: isInCooldown(candidate, now) ? 1 : 0,
      score:
        (wrongRanks.get(candidate.wrongCount) ?? fallback) * SCORE_BY_COUNT +
        (timeRanks.get(candidate.lastWrongAt) ?? fallback) * SCORE_BY_RECENCY,
    }))
    .sort((a, b) => {
      if (a.cooling !== b.cooling) return a.cooling - b.cooling
      if (a.score !== b.score) return a.score - b.score
      if (a.candidate.wrongCount !== b.candidate.wrongCount) return b.candidate.wrongCount - a.candidate.wrongCount
      if (a.candidate.lastWrongAt !== b.candidate.lastWrongAt) return b.candidate.lastWrongAt - a.candidate.lastWrongAt
      return byName(a.candidate, b.candidate)
    })
    .map((entry) => entry.candidate)
}

/** 到期池排序：上次练习时间升序（越久没练越靠前） */
function sortDuePool(candidates: Candidate[]): Candidate[] {
  return candidates.slice().sort((a, b) => {
    const practicedAtA = Math.max(a.lastReviewAt, a.lastWrongAt)
    const practicedAtB = Math.max(b.lastReviewAt, b.lastWrongAt)
    if (practicedAtA !== practicedAtB) return practicedAtA - practicedAtB
    if (a.wrongCount !== b.wrongCount) return b.wrongCount - a.wrongCount
    return byName(a, b)
  })
}

function shuffleWords(words: Word[]): Word[] {
  const result = words.slice()
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = result[i]
    result[i] = result[j]
    result[j] = tmp
  }
  return result
}

/**
 * 配额：wrong 60% / due 30% / new 10%，三者之和恰好等于 size；
 * size >= 5 时至少保底 1 个新词名额，避免小轮次新词归零。
 */
function allocateQuota(size: number): { wrong: number; due: number; new: number } {
  let wrong = Math.round(size * WEIGHT_WRONG)
  const due = Math.round(size * WEIGHT_DUE)
  let newQuota = Math.max(0, size - wrong - due)
  if (size >= 5 && newQuota === 0 && wrong > 1) {
    wrong -= 1
    newQuota = 1
  }
  return { wrong, due, new: newQuota }
}

function takeFromPool(pool: QueueItem[], count: number, used: Set<string>): QueueItem[] {
  const picked: QueueItem[] = []
  if (count <= 0) return picked

  for (const item of pool) {
    if (picked.length >= count) break
    const name = item.word.name
    if (used.has(name)) continue
    used.add(name)
    picked.push(item)
  }

  return picked
}

function toItem(candidate: Candidate, source: QueueSource): QueueItem {
  return {
    word: candidate.word,
    source,
    wrongCount: candidate.wrongCount,
    lastWrongAt: candidate.lastWrongAt,
    lastReviewAt: candidate.lastReviewAt,
    streak: candidate.streak,
  }
}

export function buildReviewQueue(input: QueueInput): QueueItem[] {
  const dicts = input.dicts || []
  if (dicts.length === 0) return []

  const size = Math.floor(input.size === undefined ? DEFAULT_SIZE : input.size)
  if (!Number.isFinite(size) || size <= 0) return []

  const now = input.now === undefined ? Math.floor(Date.now() / 1000) : input.now
  const dictFilter = input.dict

  // 1. 词库白名单：同名只保留第一次出现
  const words: Word[] = []
  const byWordName = new Map<string, Word>()
  for (const word of dicts) {
    if (!word || !word.name || byWordName.has(word.name)) continue
    byWordName.set(word.name, word)
    words.push(word)
  }
  if (words.length === 0) return []

  const isKnown = (name: string) => byWordName.has(name)

  // 2. 归一化两张记录表
  const desktopStats = aggregateDesktop(input.wordRecords || [], dictFilter, isKnown)
  const mobileStats = aggregateMobile(input.mobileReviews || [], dictFilter, isKnown)

  // 3. 分池：三池互斥
  const wrongCandidates: Candidate[] = []
  const dueCandidates: Candidate[] = []
  const newWords: Word[] = []

  for (const word of words) {
    const desktop = desktopStats.get(word.name)
    const mobile = mobileStats.get(word.name)
    const wrongCount = desktop === undefined ? 0 : desktop.wrongCount
    const lastWrongAt = desktop === undefined ? 0 : desktop.lastWrongAt
    const lastReviewAt = mobile === undefined ? 0 : mobile.lastReviewAt
    const streak = mobile === undefined ? 0 : mobile.consecutiveCorrect

    if ((desktop === undefined || desktop.wrongCount <= 0) && mobile === undefined) {
      newWords.push(word)
      continue
    }

    const candidate: Candidate = { word, wrongCount, lastWrongAt, lastReviewAt, streak }

    if (isDue(mobile, desktop, now)) {
      dueCandidates.push(candidate)
      continue
    }

    if (wrongCount > 0 && !(mobile !== undefined && isMastered(mobile, lastWrongAt))) {
      wrongCandidates.push(candidate)
    }
  }

  // 4. 池内排序
  const wrongPool = sortWrongPool(wrongCandidates, now).map((candidate) => toItem(candidate, 'wrong'))
  const duePool = sortDuePool(dueCandidates).map((candidate) => toItem(candidate, 'due'))
  const newPool = shuffleWords(newWords).map(
    (word): QueueItem => ({ word, source: 'new', wrongCount: 0, lastWrongAt: 0, lastReviewAt: 0, streak: 0 }),
  )

  // 5. 按配额取词
  const quota = allocateQuota(size)
  const used = new Set<string>()
  const pickedWrong = takeFromPool(wrongPool, quota.wrong, used)
  const pickedDue = takeFromPool(duePool, quota.due, used)
  const pickedNew = takeFromPool(newPool, quota.new, used)

  // 6. 补齐
  const groups = [
    { pool: wrongPool, picked: pickedWrong },
    { pool: duePool, picked: pickedDue },
    { pool: newPool, picked: pickedNew },
  ]
  for (const group of groups) {
    const remaining = size - (pickedWrong.length + pickedDue.length + pickedNew.length)
    if (remaining <= 0) break
    for (const item of takeFromPool(group.pool, remaining, used)) group.picked.push(item)
  }

  return pickedWrong.concat(pickedDue, pickedNew)
}
