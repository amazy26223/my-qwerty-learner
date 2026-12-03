import { loadMobileDict } from './dict'
import { buildReviewQueue } from './queue'
import type { QueueItem } from './queue'
import { buildRound } from './round'
import { loadMobileReviews, loadWrongWordRecords } from './store'
import type { MobileDictId, MobileMode, MobileQuestion } from './types'

/**
 * 组一轮"真实数据"的练习
 *
 * 数据来源三处：
 *   - 词库（CET-4/6）：候选词全集
 *   - 桌面端 wordRecords（云同步拉下来的）：错词池
 *   - 手机 mobileReviews：到期复习 / 已掌握判断
 *
 * 选词算法本身是纯函数（`queue.ts`），这里只负责读库、调用、组题。
 */

export type QueueBreakdown = { wrong: number; due: number; new: number }

export type ReviewRound = {
  questions: MobileQuestion[]
  items: QueueItem[]
  /** 本轮各来源的条数（给首页/结算页展示"错词 7 · 到期 4 · 新词 1"） */
  breakdown: QueueBreakdown
  /** 词库为空或其他原因导致没有题 */
  empty: boolean
}

function countSources(items: QueueItem[]): QueueBreakdown {
  const breakdown: QueueBreakdown = { wrong: 0, due: 0, new: 0 }
  for (const item of items) breakdown[item.source] += 1
  return breakdown
}

/**
 * 组一轮：优先错词（60%）→ 到期复习（30%）→ 新词（10%）。
 * @param size 一轮词数，默认 12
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

  return {
    items,
    breakdown: countSources(items),
    questions: buildRound(
      items.map((item) => item.word),
      mode,
      dictWords,
    ),
    empty: items.length === 0,
  }
}

/** 首页展示用：当前词库里「错词 / 到期 / 新词」各有多少（不消耗队列） */
export async function previewReviewPools(dictId: MobileDictId): Promise<QueueBreakdown & { total: number }> {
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
