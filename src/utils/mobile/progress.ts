import dayjs from 'dayjs'

/**
 * 手机端本地进度（原型阶段）
 *
 * 真正接数据后这里会被替换成 `mobileReviews` 表 + 云同步；现在先用 localStorage
 * 让首页的「今日 / 连续天数」有东西可显示，不碰 IndexedDB、不碰云备份。
 */

export type MobileDailyProgress = {
  /** YYYY-MM-DD */
  day: string
  words: number
  correct: number
  wrong: number
  rounds: number
}

export type MobileProgress = {
  daily: MobileDailyProgress
  /** 连续学习天数（含今天） */
  streakDays: number
  /** 最近一次练习的日期 */
  lastActiveDay: string
}

const STORAGE_KEY = 'mobilePractice:v1'

export function todayKey(): string {
  return dayjs().format('YYYY-MM-DD')
}

function emptyDaily(day = todayKey()): MobileDailyProgress {
  return { day, words: 0, correct: 0, wrong: 0, rounds: 0 }
}

export function loadMobileProgress(): MobileProgress {
  const fallback: MobileProgress = { daily: emptyDaily(), streakDays: 0, lastActiveDay: '' }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<MobileProgress>
    const daily = parsed.daily && parsed.daily.day === todayKey() ? parsed.daily : emptyDaily()
    return {
      daily: normalizeDaily(daily),
      streakDays: typeof parsed.streakDays === 'number' ? parsed.streakDays : 0,
      lastActiveDay: typeof parsed.lastActiveDay === 'string' ? parsed.lastActiveDay : '',
    }
  } catch {
    return fallback
  }
}

/** localStorage 可能被手动改坏/旧版本残留，读出来统一归一到非负整数 */
function normalizeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function normalizeDaily(daily: MobileDailyProgress): MobileDailyProgress {
  return {
    day: daily.day || todayKey(),
    words: normalizeCount(daily.words),
    correct: normalizeCount(daily.correct),
    wrong: normalizeCount(daily.wrong),
    rounds: normalizeCount(daily.rounds),
  }
}

function save(progress: MobileProgress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress))
  } catch {
    // 隐私模式下写不进去就算了，统计是锦上添花
  }
}

/** 记一次答题结果（顺带维护连续天数） */
export function recordAnswerResult(correct: boolean): MobileProgress {
  const progress = loadMobileProgress()
  const today = todayKey()
  const daily = progress.daily.day === today ? progress.daily : emptyDaily(today)
  daily.words += 1
  if (correct) daily.correct += 1
  else daily.wrong += 1

  let streakDays = progress.streakDays
  if (progress.lastActiveDay !== today) {
    const isYesterday = progress.lastActiveDay === dayjs(today).subtract(1, 'day').format('YYYY-MM-DD')
    streakDays = isYesterday ? progress.streakDays + 1 : 1
  }

  const next: MobileProgress = { daily, streakDays, lastActiveDay: today }
  save(next)
  return next
}

/** 一轮结束 */
export function recordRoundFinished(): MobileProgress {
  const progress = loadMobileProgress()
  const daily = { ...progress.daily, rounds: progress.daily.rounds + 1 }
  const next: MobileProgress = { ...progress, daily }
  save(next)
  return next
}

export function accuracyOf(progress: MobileDailyProgress): number {
  const total = progress.correct + progress.wrong
  return total > 0 ? Math.round((progress.correct / total) * 100) : 0
}
