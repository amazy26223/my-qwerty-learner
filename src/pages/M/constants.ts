import type { MobileMode } from '@/utils/mobile'
import { Keyboard, Layers, ListChecks } from 'lucide-react'

export type ModeOption = {
  id: MobileMode
  title: string
  desc: string
  badge?: string
  icon: typeof Keyboard
}

/** 首页的模式卡片，chunk（音节词块）在前 = 默认推荐 */
export const MODE_OPTIONS: ModeOption[] = [
  {
    id: 'chunk',
    title: '音节词块拼词',
    desc: '按音节块点选，融合历史错因陷阱，长词更省力',
    badge: '推荐',
    icon: Layers,
  },
  {
    id: 'spell',
    title: '字母块拼词',
    desc: '逐字母顺序点选，强化精准拼写记忆',
    icon: Keyboard,
  },
  {
    id: 'choice',
    title: '四选一',
    desc: '看词选义，通勤碎片时间快速过词',
    icon: ListChecks,
  },
]

/** 结果页顶部展示的模式名 */
export const MODE_LABELS: Record<MobileMode, string> = {
  chunk: '音节词块',
  spell: '字母块拼词',
  choice: '四选一',
}
