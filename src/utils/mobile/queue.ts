import type { IMobileReview } from './types'
import type { Word } from '@/typings'

/**
 * 手机端「一轮考哪些词」的选词算法（纯函数）
 *
 * 纯函数：不读 storage、不写库、不看时间（`now` 由调用方注入），同样的输入必得同样的池子
 * （唯一的随机点是新词池的 Fisher-Yates 打乱），所以可以直接在 node 里跑断言。
 *
 * 三张数据表：
 * - 词库 `dicts`：当前词典的全部单词，是唯一可信的「词」白名单，记录里出现但词库没有的词一律忽略；
 * - 桌面 `wordRecords`：错词表，同一词可能多条（每次打错累加一条），需按词聚合；
 * - 手机 `mobileReviews`：答题流水，同一词多条，顺序不保证，需按时间排序后取最近几条。
 *
 * 三个池子（互斥，靠「到期出口 + used 集合」保证，所以最终队列天然不重复）：
 *   wrong  错词池：桌面出过错、且间隔还没到（现在就该重练）
 *   due    到期池：间隔到了该复习的词（含错词池「毕业」过来的）
 *   new    新词池：两张记录表里都没有的词
 * 配额 60% / 30% / 10%（size=12 → 7 / 4 / 1），某池不足时按 wrong → due → new 补齐。
 */

/** 这个词进这一轮的原因 */
export type QueueSource = 'wrong' | 'due' | 'new'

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
}

export type QueueInput = {
  /** 当前词典的全部单词 */
  dicts: Word[]
  /** 桌面端出过错 的词记录（可能同一词多条） */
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
/** 手机端最近一次答错 → 隔 1 天就该再考（当天没记住，次日必须复习） */
const WRONG_GAP = 1 * DAY
/** 手机端最近一次答对 → 隔 3 天才考（答对说明有印象，拉长间隔） */
const CORRECT_GAP = 3 * DAY
/** 只在桌面错过、手机从没练过 → 隔 2 天才转进到期池（否则留在错词池里马上重练） */
const DESKTOP_ONLY_GAP = 2 * DAY
/** 手机端连续答对多少次算「已掌握」，从错词池毕业 */
const MASTER_STREAK = 3
/** 默认一轮词数 */
const DEFAULT_SIZE = 12
/** 配额权重：错词 60% / 到期 30% / 新词 10% */
const WEIGHT_WRONG = 0.6
const WEIGHT_DUE = 0.3
/** 错词池排序分权重：错误次数排名 60% + 最近错误时间排名 40%（两者相加为 1） */
const SCORE_BY_COUNT = 0.6
const SCORE_BY_RECENCY = 0.4

/** 桌面端按词聚合后的统计 */
type DesktopStat = {
  /** 累计错误次数（多条相加） */
  wrongCount: number
  /** 最近一次错误时间（多条取最大） */
  lastWrongAt: number
}

/** 手机端一次答题的「时间 + 结果」 */
type ReviewMark = {
  timeStamp: number
  result: 'correct' | 'wrong'
}

/** 手机端按词聚合后的统计 */
type MobileStat = {
  /** 最近一次答题时间 */
  lastReviewAt: number
  /** 最近一次答题结果 */
  lastResult: 'correct' | 'wrong'
  /** 最近 MASTER_STREAK 次（按时间升序，最多 3 条），用来判断「连续答对」 */
  recent: ReviewMark[]
}

/** 中间态：一个候选词，池子里排序、最后转成 QueueItem */
type Candidate = {
  word: Word
  wrongCount: number
  lastWrongAt: number
  lastReviewAt: number
}

/**
 * 归一化桌面错词表：按词聚合（wrongCount 求和、lastWrongAt 取最大）。
 * `dictFilter` 给了就只认该词典的记录；词库里没有的词直接忽略。
 */
function aggregateDesktop(
  records: QueueInput['wordRecords'],
  dictFilter: string | undefined,
  isKnown: (name: string) => boolean,
): Map<string, DesktopStat> {
  const stats = new Map<string, DesktopStat>()

  for (const record of records) {
    if (!record || !record.word) continue
    if (dictFilter !== undefined && record.dict !== dictFilter) continue
    // 记录里的词不在词库中 → 忽略（词库是唯一白名单）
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

/**
 * 归一化手机答题流水：按词聚合，按时间升序排好后取「最近一次」和「最近 3 条」。
 * `dictFilter` 给了就只认该词典的记录；词库里没有的词直接忽略。
 */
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
    // 记录顺序不保证 → 按时间升序；同一秒的多条保持原相对顺序（sort 稳定）
    list.sort((a, b) => a.timeStamp - b.timeStamp)
    const last = list[list.length - 1]
    stats.set(word, {
      lastReviewAt: last.timeStamp,
      lastResult: last.result,
      recent: list.slice(Math.max(0, list.length - MASTER_STREAK)),
    })
  })

  return stats
}

/**
 * 「已掌握」判定（规则 3）：手机端最近连续 3 次都答对，且这 3 次都晚于最后一次桌面报错。
 * 只有晚于 lastWrongAt 的连对才说明「错的那次之后真的记住了」，否则不算。
 */
function isMastered(mobile: MobileStat, lastWrongAt: number): boolean {
  if (mobile.recent.length < MASTER_STREAK) return false
  return mobile.recent.every((mark) => mark.result === 'correct' && mark.timeStamp > lastWrongAt)
}

/**
 * 「到期」判定（规则 4），三条间隔规则取并集：
 * 1. 手机最近一次答错，距 now ≥ 1 天；
 * 2. 手机最近一次答对，距 now ≥ 3 天；
 * 3. 从没在手机上练过，但桌面端错过且最近一次错误距 now ≥ 2 天。
 * 注意未来的时间戳（now - ts < 0）不会算到期。
 */
function isDue(mobile: MobileStat | undefined, desktop: DesktopStat | undefined, now: number): boolean {
  if (mobile !== undefined) {
    const gap = now - mobile.lastReviewAt
    return mobile.lastResult === 'wrong' ? gap >= WRONG_GAP : gap >= CORRECT_GAP
  }
  // 手机没练过：只有「桌面错过 + 隔得够久」才到期，否则留在错词池里马上重练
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

/** 按名字比较，保证排序结果稳定可复现（不依赖 locale） */
function byName(a: Candidate, b: Candidate): number {
  if (a.word.name < b.word.name) return -1
  if (a.word.name > b.word.name) return 1
  return 0
}

/** 错词池排序（规则 2）：错误次数排名 * 0.6 + 最近错误时间排名 * 0.4，分小靠前 */
function sortWrongPool(candidates: Candidate[]): Candidate[] {
  if (candidates.length <= 1) return candidates.slice()

  const wrongRanks = rankOf(candidates.map((item) => item.wrongCount))
  const timeRanks = rankOf(candidates.map((item) => item.lastWrongAt))
  const fallback = candidates.length

  return candidates
    .map((candidate) => ({
      candidate,
      score:
        (wrongRanks.get(candidate.wrongCount) ?? fallback) * SCORE_BY_COUNT +
        (timeRanks.get(candidate.lastWrongAt) ?? fallback) * SCORE_BY_RECENCY,
    }))
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score
      // 同分时：错得多的先考 → 最近错的先考 → 名字兜底
      if (a.candidate.wrongCount !== b.candidate.wrongCount) return b.candidate.wrongCount - a.candidate.wrongCount
      if (a.candidate.lastWrongAt !== b.candidate.lastWrongAt) return b.candidate.lastWrongAt - a.candidate.lastWrongAt
      return byName(a.candidate, b.candidate)
    })
    .map((entry) => entry.candidate)
}

/**
 * 到期池排序（规则 4）：上次练习时间升序，越久没练越靠前。
 * 「上次练习」取手机最近答题与桌面最近报错的较大者 —— 桌面敲词也算一次练习，
 * 这样「手机没练过、只在桌面错过 3 天前」的词不会被排到「手机 5 天前答过」的词前面。
 */
function sortDuePool(candidates: Candidate[]): Candidate[] {
  return candidates.slice().sort((a, b) => {
    const practicedAtA = Math.max(a.lastReviewAt, a.lastWrongAt)
    const practicedAtB = Math.max(b.lastReviewAt, b.lastWrongAt)
    if (practicedAtA !== practicedAtB) return practicedAtA - practicedAtB
    if (a.wrongCount !== b.wrongCount) return b.wrongCount - a.wrongCount
    return byName(a, b)
  })
}

/** 新词 Fisher-Yates 打乱（原地不改入参，返回新数组） */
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
 * 配额（规则 6）：wrong 60% / due 30% / new 10%，均四舍五入。
 * 新词用「剩余量」而不是再四舍五入一次，保证三者之和正好等于 size
 * （size=12 → 7 + 4 + 1；若独立 round(0.1*size) 会在 size=5 时凑出 6 个）。
 */
function allocateQuota(size: number): { wrong: number; due: number; new: number } {
  const wrong = Math.round(size * WEIGHT_WRONG)
  const due = Math.round(size * WEIGHT_DUE)
  return { wrong, due, new: Math.max(0, size - wrong - due) }
}

/** 从池子头部取最多 count 条，跳过已经取过的词（保证同一词只出现一次） */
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
  }
}

/**
 * 生成一轮复习队列。纯函数：同样的入参（新词池随机除外）必得同样的结果。
 *
 * 分配顺序：先按 60/30/10 取，再按 wrong → due → new 用剩余词补齐，
 * 所以「池子不足」时不会出现空位，也不会超过 size 条。
 */
export function buildReviewQueue(input: QueueInput): QueueItem[] {
  const dicts = input.dicts || []
  if (dicts.length === 0) return []

  const size = Math.floor(input.size === undefined ? DEFAULT_SIZE : input.size)
  if (!Number.isFinite(size) || size <= 0) return []

  const now = input.now === undefined ? Math.floor(Date.now() / 1000) : input.now
  const dictFilter = input.dict

  // 1. 词库白名单：同名只保留第一次出现，保证最终队列不重复
  const words: Word[] = []
  const byWordName = new Map<string, Word>()
  for (const word of dicts) {
    if (!word || !word.name || byWordName.has(word.name)) continue
    byWordName.set(word.name, word)
    words.push(word)
  }
  if (words.length === 0) return []

  const isKnown = (name: string) => byWordName.has(name)

  // 2. 归一化两张记录表（同词聚合、按词典过滤、词库外的词丢弃）
  const desktopStats = aggregateDesktop(input.wordRecords || [], dictFilter, isKnown)
  const mobileStats = aggregateMobile(input.mobileReviews || [], dictFilter, isKnown)

  // 3. 分池：三池互斥（到期/已掌握的词从错词池出去，新词要求两张表都没有）
  const wrongCandidates: Candidate[] = []
  const dueCandidates: Candidate[] = []
  const newWords: Word[] = []

  for (const word of words) {
    const desktop = desktopStats.get(word.name)
    const mobile = mobileStats.get(word.name)
    const wrongCount = desktop === undefined ? 0 : desktop.wrongCount
    const lastWrongAt = desktop === undefined ? 0 : desktop.lastWrongAt
    const lastReviewAt = mobile === undefined ? 0 : mobile.lastReviewAt

    // 新词池（规则 5）：两张表都没碰过的词
    if (desktop === undefined && mobile === undefined) {
      newWords.push(word)
      continue
    }

    const candidate: Candidate = { word, wrongCount, lastWrongAt, lastReviewAt }

    if (isDue(mobile, desktop, now)) {
      // 到期池（规则 4）：间隔到了 → 复习，不再算「此刻该重练的错词」
      dueCandidates.push(candidate)
      continue
    }

    // 错词池（规则 2）：桌面出过错，且既没到期、也没被规则 3 判成已掌握
    if (wrongCount > 0 && !(mobile !== undefined && isMastered(mobile, lastWrongAt))) {
      wrongCandidates.push(candidate)
    }
    // 其余情况（桌面记录 wrongCount=0、手机练过但没到期、已掌握但还没到 3 天）→ 这轮不考
  }

  // 4. 池内排序：错词按加权排名分，到期按上次练习时间，新词打乱
  const wrongPool = sortWrongPool(wrongCandidates).map((candidate) => toItem(candidate, 'wrong'))
  const duePool = sortDuePool(dueCandidates).map((candidate) => toItem(candidate, 'due'))
  const newPool = shuffleWords(newWords).map((word): QueueItem => ({ word, source: 'new', wrongCount: 0, lastWrongAt: 0, lastReviewAt: 0 }))

  // 5. 按配额取词（used 集合兜住任何重叠，保证不重复）
  const quota = allocateQuota(size)
  const used = new Set<string>()
  const pickedWrong = takeFromPool(wrongPool, quota.wrong, used)
  const pickedDue = takeFromPool(duePool, quota.due, used)
  const pickedNew = takeFromPool(newPool, quota.new, used)

  // 6. 补齐：某池不足时按 wrong → due → new 的顺序用别的池填满，最多 size 条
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

  // 7. 输出顺序固定为 错词 → 到期 → 新词，UI 不需要再分组
  return pickedWrong.concat(pickedDue, pickedNew)
}
