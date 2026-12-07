import dayjs from 'dayjs'
import { ChevronDown } from 'lucide-react'
import type { FormEvent } from 'react'
import { useEffect, useId, useState } from 'react'

export type SyncPanelProps = {
  /** 当前配置（来自 @/utils/cloud-sync 的 CloudSyncConfig） */
  config: {
    enabled: boolean
    owner: string
    repo: string
    path: string
    token: string
    autoUpload: boolean
    autoDownload: boolean
  }
  /** 上次成功同步时间（epoch ms），undefined 表示从未同步 */
  lastSyncedAt?: number
  /** 正在同步/保存 */
  busy: boolean
  /** 操作结果文案（成功/失败都从这里来），null/undefined 不显示 */
  message?: string | null
  /** 保存配置（完整 config 对象） */
  onSave: (config: SyncPanelProps['config']) => void
  /** 立即同步 */
  onSyncNow: () => void
}

type SyncConfig = SyncPanelProps['config']

const DEFAULT_BACKUP_PATH = 'qwerty-learner-backup/data.gz'

/** 输入框公共样式：h-11 + text-base 兼顾触屏热区与防止 iOS 聚焦自动放大 */
const INPUT_CLASS =
  'h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-base text-gray-900 placeholder:text-gray-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-100 dark:placeholder:text-gray-500 dark:focus:border-indigo-400 dark:focus:bg-gray-900'

/** 根据关键词判断提示文案是否为错误态 */
function isErrorMessage(text: string): boolean {
  return /失败|错误|无效|异常|超时|无法|不存在|过期|权限不足|请先|拒绝|冲突|error|fail/i.test(text)
}

/** 构造表单草稿，path 为空时回填默认路径 */
function toDraft(config: SyncConfig): SyncConfig {
  return {
    enabled: config.enabled,
    owner: config.owner,
    repo: config.repo,
    path: config.path || DEFAULT_BACKUP_PATH,
    token: config.token,
    autoUpload: config.autoUpload,
    autoDownload: config.autoDownload,
  }
}

/** 手机端「数据同步」折叠卡片（纯展示组件，不触碰存储与网络） */
export default function SyncPanel({ config, lastSyncedAt, busy, message, onSave, onSyncNow }: SyncPanelProps): JSX.Element {
  // 默认折叠，点击标题栏展开
  const [expanded, setExpanded] = useState(false)
  const [draft, setDraft] = useState<SyncConfig>(() => toDraft(config))

  const idPrefix = useId()
  const contentId = `${idPrefix}-content`
  const ownerId = `${idPrefix}-owner`
  const repoId = `${idPrefix}-repo`
  const pathId = `${idPrefix}-path`
  const tokenId = `${idPrefix}-token`
  const autoUploadLabelId = `${idPrefix}-auto-upload`

  // 外部 config 变化时同步到本地表单草稿（按基础字段订阅，避免父组件浅拷贝对象冲掉正在输入的内容）
  useEffect(() => {
    setDraft(
      toDraft({
        enabled: config.enabled,
        owner: config.owner,
        repo: config.repo,
        path: config.path,
        token: config.token,
        autoUpload: config.autoUpload,
        autoDownload: config.autoDownload,
      }),
    )
  }, [config.enabled, config.owner, config.repo, config.path, config.token, config.autoUpload, config.autoDownload])

  // 与云同步可用性口径一致：已启用且仓库信息与 Token 齐全视为「已配置」
  const isConfigured =
    config.enabled &&
    config.owner.trim().length > 0 &&
    config.repo.trim().length > 0 &&
    config.path.trim().length > 0 &&
    config.token.trim().length > 0

  const hasValidLastSyncedAt = typeof lastSyncedAt === 'number' && Number.isFinite(lastSyncedAt) && lastSyncedAt > 0
  const lastSyncedText = hasValidLastSyncedAt ? `上次同步：${dayjs(lastSyncedAt).format('YYYY-MM-DD HH:mm')}` : '尚未同步'

  const trimmedMessage = message?.trim() ?? ''
  const messageIsError = trimmedMessage.length > 0 && isErrorMessage(trimmedMessage)

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const owner = draft.owner.trim()
    const repo = draft.repo.trim()
    const path = draft.path.trim() || DEFAULT_BACKUP_PATH
    const token = draft.token.trim()
    // 手机端不单设总开关：填齐必填项保存即启用，清空则停用
    const enabled = owner.length > 0 && repo.length > 0 && path.length > 0 && token.length > 0

    onSave({
      ...draft,
      enabled,
      owner,
      repo,
      path,
      token,
    })
  }

  return (
    <section
      aria-label="数据同步"
      className="w-full rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-800/60"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls={contentId}
        className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition active:opacity-80"
      >
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">☁️ 数据同步</span>
        <span className="flex shrink-0 items-center gap-2">
          <span
            className={
              isConfigured
                ? 'rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700 dark:bg-green-500/20 dark:text-green-300'
                : 'rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-500 dark:bg-gray-700 dark:text-gray-300'
            }
          >
            {isConfigured ? '已配置' : '未配置'}
          </span>
          <ChevronDown
            className={`h-4 w-4 text-gray-400 transition-transform duration-200 dark:text-gray-500 ${expanded ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {expanded && (
        <div id={contentId} className="border-t border-gray-100 px-4 pb-4 pt-3 dark:border-gray-700/70">
          <form onSubmit={handleSave} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={ownerId} className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Owner
              </label>
              <input
                id={ownerId}
                type="text"
                value={draft.owner}
                onChange={(e) => setDraft((prev) => ({ ...prev, owner: e.target.value }))}
                placeholder="GitHub 用户名"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="username"
                spellCheck={false}
                disabled={busy}
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={repoId} className="text-sm font-medium text-gray-700 dark:text-gray-300">
                仓库名
              </label>
              <input
                id={repoId}
                type="text"
                value={draft.repo}
                onChange={(e) => setDraft((prev) => ({ ...prev, repo: e.target.value }))}
                placeholder="qwerty-learner-backup"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={busy}
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={pathId} className="text-sm font-medium text-gray-700 dark:text-gray-300">
                文件路径
              </label>
              <input
                id={pathId}
                type="text"
                value={draft.path}
                onChange={(e) => setDraft((prev) => ({ ...prev, path: e.target.value }))}
                placeholder={DEFAULT_BACKUP_PATH}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={busy}
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={tokenId} className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Token
              </label>
              <input
                id={tokenId}
                type="password"
                value={draft.token}
                onChange={(e) => setDraft((prev) => ({ ...prev, token: e.target.value }))}
                placeholder="github_pat_..."
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex min-h-[44px] items-center justify-between gap-3 pt-1">
              <span id={autoUploadLabelId} className="text-sm text-gray-700 dark:text-gray-300">
                自动同步（练习后上传）
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.autoUpload}
                aria-labelledby={autoUploadLabelId}
                disabled={busy}
                onClick={() => setDraft((prev) => ({ ...prev, autoUpload: !prev.autoUpload }))}
                className={[
                  'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60',
                  draft.autoUpload ? 'bg-indigo-600 dark:bg-indigo-500' : 'bg-gray-300 dark:bg-gray-600',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform',
                    draft.autoUpload ? 'translate-x-6' : 'translate-x-1',
                  ].join(' ')}
                />
              </button>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="flex h-11 flex-1 items-center justify-center rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 transition active:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:active:bg-gray-700"
              >
                保存配置
              </button>
              <button
                type="button"
                onClick={onSyncNow}
                disabled={busy}
                aria-busy={busy}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition active:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-indigo-500 dark:active:bg-indigo-600"
              >
                {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
                {busy ? '同步中…' : '立即同步'}
              </button>
            </div>

            <p className="pt-1 text-xs text-gray-500 dark:text-gray-400">{lastSyncedText}</p>

            {trimmedMessage.length > 0 && (
              <p
                role={messageIsError ? 'alert' : 'status'}
                className={
                  messageIsError
                    ? 'text-xs leading-relaxed text-red-600 dark:text-red-400'
                    : 'text-xs leading-relaxed text-green-600 dark:text-green-400'
                }
              >
                {trimmedMessage}
              </p>
            )}

            <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              Token 只保存在本机浏览器 localStorage，不会随备份上传；建议用只授权该仓库 Contents 读写的 Fine-grained Token。
            </p>
          </form>
        </div>
      )}
    </section>
  )
}
