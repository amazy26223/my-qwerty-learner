import { loadMobileDict } from './dict'
import { buildRound, pickRandomWords } from './round'
import type { MobileDictId, MobileMode, MobileQuestion } from './types'
import type { Word } from '@/typings'

/**
 * 手机端点按背词的对外入口
 *
 * 层职责：
 *   - `dict.ts`    词库加载（复用桌面端的 wordListFetcher，处理部署子路径）
 *   - `round.ts`   纯函数：拼词题/四选一题 + 整轮生成（可直接在 node 里测）
 *   - `progress.ts` 本地进度（localStorage，原型阶段）
 *   - `serviceWorker.ts` 离线缓存注册（可安装 + 断网可用）
 *   - `index.ts`   组合给页面用的门面
 *
 * 下一阶段：把 `progress.ts` 换成 `mobileReviews` 表 + 云同步（读写同一个 data.gz）。
 */

export type { Word } from '@/typings'
export * from './types'
export { getMobileDictMeta, loadMobileDict, MOBILE_DICTS } from './dict'
export { buildChoiceQuestion, buildRound, buildSpellQuestion, lettersOf, pickRandomWords, shuffle } from './round'
export { accuracyOf, loadMobileProgress, recordAnswerResult, recordRoundFinished, todayKey } from './progress'
export { loadMobileReviews, loadWrongWordRecords, saveMobileReview } from './store'
export { getMobileSyncStatus, loadMobileSyncConfig, saveMobileSyncConfig, syncMobileData } from './sync'
export type { MobileSyncResult, MobileSyncStatus } from './sync'
export { prepareReviewRound, previewReviewPools } from './session'
export type { QueueBreakdown, ReviewRound } from './session'
export type { MobileDailyProgress, MobileProgress } from './progress'

/** 一轮题目的词数 */
export const MOBILE_ROUND_SIZE = 12

/**
 * 组一轮题：从词库里随机取 12 个词，按模式生成题目。
 * 接真实数据后，这里会换成「错词优先 + 到期复习 + 新词」的队列。
 */
export async function prepareRound(dictId: MobileDictId, mode: MobileMode): Promise<{ words: Word[]; questions: MobileQuestion[] }> {
  const dict = await loadMobileDict(dictId)
  const words = pickRandomWords(dict, MOBILE_ROUND_SIZE)
  return { words, questions: buildRound(words, mode, dict) }
}
