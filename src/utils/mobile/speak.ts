/**
 * 手机端发音偏好（与电脑端「设置 → 美音/英音」对齐）
 *
 * 存在 localStorage：`mobileSpeak:v1`
 * - autoSpeak: 每换一个词是否自动读一遍（电脑端默认开，这里也默认开）
 * - type: 美音（有道 type=2）/ 英音（有道 type=1）
 *
 * 纯函数 + localStorage 读写，不依赖 React，方便在 Node 里断言。
 */

export type MobileSpeakType = 'us' | 'uk'

export type MobileSpeakConfig = {
  autoSpeak: boolean
  type: MobileSpeakType
}

export const SPEAK_STORAGE_KEY = 'mobileSpeak:v1'

export const DEFAULT_SPEAK_CONFIG: MobileSpeakConfig = { autoSpeak: true, type: 'us' }

export const SPEAK_TYPE_OPTIONS: { id: MobileSpeakType; label: string }[] = [
  { id: 'us', label: '美音' },
  { id: 'uk', label: '英音' },
]

/** 把任意读到的值收敛成合法配置（防手改 localStorage / 旧版本数据） */
export function normalizeSpeakConfig(input: unknown): MobileSpeakConfig {
  if (!input || typeof input !== 'object') return { ...DEFAULT_SPEAK_CONFIG }
  const raw = input as Partial<MobileSpeakConfig>
  const type: MobileSpeakType = raw.type === 'uk' ? 'uk' : 'us'
  const autoSpeak = typeof raw.autoSpeak === 'boolean' ? raw.autoSpeak : DEFAULT_SPEAK_CONFIG.autoSpeak
  return { autoSpeak, type }
}

export function loadSpeakConfig(): MobileSpeakConfig {
  try {
    const raw = localStorage.getItem(SPEAK_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SPEAK_CONFIG }
    return normalizeSpeakConfig(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SPEAK_CONFIG }
  }
}

export function saveSpeakConfig(config: MobileSpeakConfig): MobileSpeakConfig {
  const safe = normalizeSpeakConfig(config)
  try {
    localStorage.setItem(SPEAK_STORAGE_KEY, JSON.stringify(safe))
  } catch {
    // 隐私模式 / 存储写满时忽略，本次会话仍生效
  }
  return safe
}
