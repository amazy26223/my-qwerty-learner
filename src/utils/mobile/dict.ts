import type { MobileDictId } from './types'
import type { Word } from '@/typings'
import { wordListFetcher } from '@/utils/wordListFetcher'

/**
 * 手机端词库加载
 *
 * 复用桌面端的 `wordListFetcher`（它已经处理了 GitHub Pages 子路径部署），
 * 只在内存里缓存一份，避免每轮练习重复拉 470KB 的词库。
 * 离线能力由 Service Worker 负责缓存（见 public/sw.js）。
 */

export const MOBILE_DICTS: { id: MobileDictId; label: string; file: string }[] = [
  { id: 'cet6_plus_cet4core', label: '六级+四级核心', file: '/dicts/CET6_plus_CET4Core.json' },
  { id: 'cet6', label: 'CET-6', file: '/dicts/CET6_T.json' },
  { id: 'cet4', label: 'CET-4', file: '/dicts/CET4_T.json' },
]

const cache = new Map<MobileDictId, Word[]>()
const inflight = new Map<MobileDictId, Promise<Word[]>>()

export function getMobileDictMeta(id: MobileDictId) {
  return MOBILE_DICTS.find((dict) => dict.id === id) ?? MOBILE_DICTS[0]
}

export async function loadMobileDict(id: MobileDictId): Promise<Word[]> {
  const cached = cache.get(id)
  if (cached) return cached
  const pending = inflight.get(id)
  if (pending) return pending

  const task = wordListFetcher(getMobileDictMeta(id).file)
    .then((words) => {
      cache.set(id, words)
      inflight.delete(id)
      return words
    })
    .catch((error) => {
      inflight.delete(id)
      throw error
    })
  inflight.set(id, task)
  return task
}
