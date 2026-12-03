import type { MobileMode } from '@/utils/mobile'
import { Keyboard, ListChecks } from 'lucide-react'

export type ModeOption = {
  id: MobileMode
  title: string
  desc: string
  icon: typeof Keyboard
}

/** 首页的模式卡片，spell 在前 = 默认选中 */
export const MODE_OPTIONS: ModeOption[] = [
  {
    id: 'spell',
    title: '字母块拼词',
    desc: '按顺序点字母，保留拼写记忆',
    icon: Keyboard,
  },
  {
    id: 'choice',
    title: '四选一',
    desc: '看词选义，碎片时间快速过词',
    icon: ListChecks,
  },
]

/** 结果页顶部展示的模式名 */
export const MODE_LABELS: Record<MobileMode, string> = {
  spell: '字母块拼词',
  choice: '四选一',
}
