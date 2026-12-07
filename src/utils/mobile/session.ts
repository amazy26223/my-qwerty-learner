import { buildChapterProgress, summarizeChapters } from './chapters'
import type { ChapterProgress, ChapterSummary } from './chapters'
import { loadMobileDict } from './dict'
import { buildReviewQueue } from './queue'
import type { QueueItem } from './queue'
import { buildRound } from './round'
import { computeCombinedRecentDays, computeMobileOverview, computeTopConfusedLetters, computeTopWeakWords } from './stats'
import type { CombinedDayActivity, ConfusedLetterStat, MobileOverview, WeakWordStat } from './stats'
import { buildMistakeProfile, loadAllWordRecords, loadMobileReviews, loadPracticeSessionsLite, loadWrongWordRecords } from './store'
import type { MobileDictId, MobileMode, MobileQuestion, QuestionMeta } from './types'
import type { Word } from '@/typings'

/**
 * 组一轮「真实数据」的练习 & 跨端统计加载器
 *
 * 数据来源三处：
 *   - 词库（CET-4/6）：候选词全集
 *   - 桌面端 wordRecords（云同步拉下来的）：错词池 + 字母错因画像
 *   - 手机 mobileReviews：阶梯 SRS 到期复习 / 已掌握判断 / 手机错因
 */

export type QueueBreakdown = { wrong: number; due: number; new: number }

export type ReviewRound = {
  questions: MobileQuestion[]
  items: QueueItem[]
  /** 本轮各来源的条数（给首页/结算页展示「错词 7 · 到期 4 · 新词 1」） */
  breakdown: QueueBreakdown
  /** 词库为空或其他原因导致没有题 */
  empty: boolean
}

export type CrossDeviceStatsBundle = {
  overview: MobileOverview
  recentDays: CombinedDayActivity[]
  weakWords: (WeakWordStat & { trans: string[] })[]
  confusedLetters: ConfusedLetterStat[]
  desktopTotalWords: number
  desktopTotalSeconds: number
  desktopSessionCount: number
}

function countSources(items: QueueItem[]): QueueBreakdown {
  const breakdown: QueueBreakdown = { wrong: 0, due: 0, new: 0 }
  for (const item of items) breakdown[item.source] += 1
  return breakdown
}

/**
 * 组一轮：优先错词（60%）→ 阶梯 SRS 到期（30%）→ 新词（10%）。
 * 同时基于桌面+手机历史错因生成个性化陷阱块/干扰字母。
 */
export async function prepareReviewRound(dictId: MobileDictId, mode: MobileMode, size = 12): Promise<ReviewRound> {
  const [dictWords, wordRecords, mobileReviews] = await Promise.all([
    loadMobileDict(dictId),
    loadWrongWordRecords(dictId),
    loadMobileReviews(dictId),
  ])

  if (dictWords.length === 0) {
    return { questions: [], items: [], breakdown: { wrong: 0, due: 0, new: 0 }, empty: true }
  }

  const items = buildReviewQueue({
    dicts: dictWords,
    wordRecords,
    mobileReviews,
    dict: dictId,
    size,
  })

  const mistakeProfile = buildMistakeProfile(wordRecords, mobileReviews)
  const metas: QuestionMeta[] = items.map((item) => ({
    source: item.source,
    wrongCount: item.wrongCount,
    lastWrongAt: item.lastWrongAt,
  }))

  return {
    items,
    breakdown: countSources(items),
    questions: buildRound(
      items.map((item) => item.word),
      mode,
      dictWords,
      { mistakeProfile, metas },
    ),
    empty: items.length === 0,
  }
}

/**
 * 专练指定的一批词（例如结算页「重练本轮错词」或统计页「专练高频错词」）。
 * 同样携带个性化错因画像，让陷阱块继续精准踩中用户的易错点。
 */
export async function prepareCustomWordsRound(dictId: MobileDictId, mode: MobileMode, targetWordNames: string[]): Promise<ReviewRound> {
  const [dictWords, wordRecords, mobileReviews] = await Promise.all([
    loadMobileDict(dictId),
    loadWrongWordRecords(dictId),
    loadMobileReviews(dictId),
  ])

  const byName = new Map<string, Word>()
  for (const w of dictWords) byName.set(w.name.toLowerCase(), w)

  const seen = new Set<string>()
  const words: Word[] = []
  for (const raw of targetWordNames) {
    const key = raw.toLowerCase()
    if (seen.has(key)) continue
    const found = byName.get(key)
    if (found) {
      seen.add(key)
      words.push(found)
    }
  }

  if (words.length === 0) {
    return { questions: [], items: [], breakdown: { wrong: 0, due: 0, new: 0 }, empty: true }
  }

  const wrongCountByWord = new Map<string, number>()
  for (const rec of wordRecords) {
    const key = rec.word.toLowerCase()
    wrongCountByWord.set(key, (wrongCountByWord.get(key) ?? 0) + rec.wrongCount)
  }

  const items: QueueItem[] = words.map((word) => ({
    word,
    source: 'wrong',
    wrongCount: wrongCountByWord.get(word.name.toLowerCase()) ?? 1,
    lastWrongAt: 0,
    lastReviewAt: 0,
    streak: 0,
  }))

  const mistakeProfile = buildMistakeProfile(wordRecords, mobileReviews)
  const metas: QuestionMeta[] = items.map((item) => ({
    source: 'wrong',
    wrongCount: item.wrongCount,
  }))

  return {
    items,
    breakdown: { wrong: items.length, due: 0, new: 0 },
    questions: buildRound(words, mode, dictWords, { mistakeProfile, metas }),
    empty: false,
  }
}

/** 首页展示用：当前词库里「错词 / 到期 / 新词」各有多少（不消耗队列） */ export async function previewReviewPools(
  dictId: MobileDictId,
): Promise<QueueBreakdown & { total: number }> {
  const [dictWords, wordRecords, mobileReviews] = await Promise.all([
    loadMobileDict(dictId),
    loadWrongWordRecords(dictId),
    loadMobileReviews(dictId),
  ])

  const all = buildReviewQueue({
    dicts: dictWords,
    wordRecords,
    mobileReviews,
    dict: dictId,
    size: Number.MAX_SAFE_INTEGER,
  })

  const breakdown = countSources(all)
  return { ...breakdown, total: all.length }
}

/** 手机统计页一次性加载跨端统计（手机 mobileReviews + 桌面 practiceSessions + 错词/易错字母） */
export async function loadCrossDeviceStats(dictId: MobileDictId): Promise<CrossDeviceStatsBundle> {
  const [dictWords, allReviews, allWrongRecords, sessions] = await Promise.all([
    loadMobileDict(dictId).catch(() => [] as Word[]),
    loadMobileReviews(),
    loadWrongWordRecords(),
    loadPracticeSessionsLite(),
  ])

  const transByWord = new Map<string, string[]>()
  for (const w of dictWords) transByWord.set(w.name.toLowerCase(), w.trans)

  const overview = computeMobileOverview(allReviews, sessions)
  const recentDays = computeCombinedRecentDays(allReviews, sessions, 14)
  const rawWeak = computeTopWeakWords(allWrongRecords, allReviews, dictId, 15)
  const weakWords = rawWeak.map((item) => ({
    ...item,
    trans: transByWord.get(item.word.toLowerCase()) ?? [],
  }))
  const confusedLetters = computeTopConfusedLetters(allWrongRecords, allReviews, 6)

  let desktopTotalWords = 0
  let desktopTotalSeconds = 0
  for (const s of sessions) {
    desktopTotalWords += s.wordCount || 0
    desktopTotalSeconds += s.activeSeconds || 0
  }

  return {
    overview,
    recentDays,
    weakWords,
    confusedLetters,
    desktopTotalWords,
    desktopTotalSeconds,
    desktopSessionCount: sessions.length,
  }
}

/** 章节视图的完整数据包（词库 + 双端记录合并后的每章进度） */
export type ChapterBundle = {
  dictWords: Word[]
  chapters: ChapterProgress[]
  summary: ChapterSummary
}

/**
 * 加载「电脑 + 手机」合并后的章节进度。
 *
 * 章节划分完全按词库顺序（每 20 词一章），与桌面端 `wordList.slice(chapter*20, ...)` 一致，
 * 所以手机上复习过的词也会落在它在电脑上的同一章里。
 */
export async function loadChapterBundle(dictId: MobileDictId): Promise<ChapterBundle> {
  // 章节覆盖要看「练过的全部词」，不能只用错词表（loadWrongWordRecords 只返回错过的词）
  const [dictWords, wordRecords, mobileReviews] = await Promise.all([loadMobileDict(dictId), loadAllWordRecords(), loadMobileReviews()])

  const chapters = buildChapterProgress({
    dictWords,
    wordRecords,
    mobileReviews,
    dict: dictId,
  })

  return { dictWords, chapters, summary: summarizeChapters(chapters) }
}
