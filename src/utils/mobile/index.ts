import { loadMobileDict } from './dict'
import { buildRound, pickRandomWords } from './round'
import type { MobileDictId, MobileMode, MobileQuestion } from './types'
import type { Word } from '@/typings'

/**
 * 手机端点按背词的对外入口
 *
 * 层职责：
 *   - `dict.ts`          词库加载（复用桌面端 wordListFetcher，处理部署子路径）
 *   - `syllable.ts`      纯函数：英文单词音节切分（CET-6 拼回一致性 100%）
 *   - `round.ts`         纯函数：音节词块 / 字母块拼词 / 四选一题目生成（含个性化错因陷阱）
 *   - `queue.ts`         纯函数：错词优先 + 阶梯 SRS（1/2/4/7/15 天）+ 10 分钟冷却选词队列
 *   - `store.ts`         IndexedDB 读写（mobileReviews / wordRecords / practiceSessions）+ 错因画像
 *   - `stats.ts`         纯函数：跨端统计（今日/本周/累计、14 天趋势、高频错词、易错字母）
 *   - `session.ts`       组装真实数据练习轮次、错词专练轮次与统计包
 *   - `sync.ts`          复用桌面云同步（同一个 cloudSyncConfig & data.gz，并集不覆盖）
 *   - `progress.ts`      本地进度（localStorage 兜底，含今日轮数）
 *   - `serviceWorker.ts` 生产环境注册 sw.js（可安装 + 离线 + 发音缓存）
 */

export type { Word } from '@/typings'
export * from './types'
export { getMobileDictMeta, loadMobileDict, MOBILE_DICTS } from './dict'
export { splitSyllables, joinChunks } from './syllable'
export { buildChoiceQuestion, buildChunkQuestion, buildRound, buildSpellQuestion, lettersOf, pickRandomWords, shuffle } from './round'
export type { BuildRoundOptions } from './round'
export { buildReviewQueue, getSrsIntervalSeconds } from './queue'
export type { QueueInput, QueueItem } from './queue'
export { buildChapterProgress, buildWordChapterIndex, getChapterWords, summarizeChapters } from './chapters'
export type { ChapterProgress, ChapterStatus, ChapterSummary, BuildChapterProgressInput } from './chapters'
export { accuracyOf, loadMobileProgress, recordAnswerResult, recordRoundFinished, todayKey } from './progress'
export type { MobileDailyProgress, MobileProgress } from './progress'
export {
  buildMistakeProfile,
  loadAllWordRecords,
  loadMobileReviews,
  loadPracticeSessionsLite,
  loadWrongWordRecords,
  saveMobileReview,
} from './store'
export type { MobileReviewInput, WordRecordLite } from './store'
export {
  computeCombinedRecentDays,
  computeCombinedStreakDays,
  computeMobileOverview,
  computeTopConfusedLetters,
  computeTopWeakWords,
  EMPTY_MOBILE_PERIOD,
  summarizeMobileReviews,
} from './stats'
export type { CombinedDayActivity, ConfusedLetterStat, MobileOverview, MobilePeriodStats, WeakWordStat } from './stats'
export {
  DEFAULT_SPEAK_CONFIG,
  SPEAK_STORAGE_KEY,
  SPEAK_TYPE_OPTIONS,
  loadSpeakConfig,
  normalizeSpeakConfig,
  saveSpeakConfig,
} from './speak'
export type { MobileSpeakConfig, MobileSpeakType } from './speak'
export { getMobileSyncStatus, loadMobileSyncConfig, saveMobileSyncConfig, syncMobileData } from './sync'
export type { MobileSyncResult, MobileSyncStatus } from './sync'
export { loadChapterBundle, loadCrossDeviceStats, prepareCustomWordsRound, prepareReviewRound, previewReviewPools } from './session'
export type { ChapterBundle, CrossDeviceStatsBundle, QueueBreakdown, ReviewRound } from './session'

/** 默认每轮词数与可选档位 */
export const MOBILE_ROUND_SIZE = 12
export const MOBILE_ROUND_SIZES = [12, 20] as const

/** 随机抽词组一轮（原型/兜底） */
export async function prepareRound(dictId: MobileDictId, mode: MobileMode): Promise<{ words: Word[]; questions: MobileQuestion[] }> {
  const dict = await loadMobileDict(dictId)
  const words = pickRandomWords(dict, MOBILE_ROUND_SIZE)
  return { words, questions: buildRound(words, mode, dict) }
}
