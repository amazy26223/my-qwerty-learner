import type { CloudSyncConfig, SyncOutcome, SyncResult } from '@/utils/cloud-sync'
import {
  DEFAULT_CLOUD_SYNC_CONFIG,
  getCloudSyncStateLastSyncedAt,
  isSyncConfigUsable,
  loadCloudSyncConfig,
  saveCloudSyncConfig,
  syncNow,
} from '@/utils/cloud-sync'

/**
 * 手机端同步（薄封装）
 *
 * 直接复用桌面端那套云同步：同一个 localStorage 配置键（`cloudSyncConfig`）、
 * 同一个 GitHub 私有仓库里的 `data.gz`、同一套「记录级并集合并」。
 * 因此手机上拉/推的数据和电脑完全一致，不需要另写协议。
 *
 * 注意：`syncNow('auto')` 在拉取后会把合并结果整库导入本地（clearTablesBeforeImport），
 * 所以调用方要么在「首页」调用、要么调用后重置当前一轮，避免还用着旧的内存队列。
 */

export type MobileSyncStatus = {
  /** 是否配置过（有 owner/repo/token） */
  configured: boolean
  /** 云端同步开关 */
  enabled: boolean
  /** 上次成功同步时间（epoch ms） */
  lastSyncedAt?: number
}

export function loadMobileSyncConfig(): CloudSyncConfig {
  return loadCloudSyncConfig()
}

export function saveMobileSyncConfig(config: CloudSyncConfig): void {
  saveCloudSyncConfig(config)
}

export function getMobileSyncStatus(): MobileSyncStatus {
  const config = loadCloudSyncConfig()
  return {
    configured: isSyncConfigUsable(config),
    enabled: config.enabled,
    lastSyncedAt: getCloudSyncStateLastSyncedAt(),
  }
}

export type MobileSyncResult = {
  ok: boolean
  outcome: SyncOutcome | 'exception'
  message: string
  /** 数据是否可能发生变化（拉取/合并过），调用方应重置当前练习 */
  dataChanged: boolean
}

/** 触发一次智能同步：云端有更新就合并进来，本地有新记录就推上去 */
export async function syncMobileData(): Promise<MobileSyncResult> {
  const config = loadCloudSyncConfig()
  if (!isSyncConfigUsable(config)) {
    return {
      ok: false,
      outcome: 'no-config',
      message: '请先填写 Token 等同步配置再同步',
      dataChanged: false,
    }
  }

  try {
    const result: SyncResult = await syncNow('auto')
    return {
      ok: result.outcome !== 'error',
      outcome: result.outcome,
      message: result.message,
      dataChanged: result.outcome === 'pulled' || result.outcome === 'merged',
    }
  } catch (error) {
    return {
      ok: false,
      outcome: 'exception',
      message: error instanceof Error ? error.message : '同步失败，请稍后重试',
      dataChanged: false,
    }
  }
}

/** 首次使用：默认关闭自动上传，避免把空数据推上去（用户手动点同步即可） */
export function defaultMobileSyncConfig(): CloudSyncConfig {
  return { ...DEFAULT_CLOUD_SYNC_CONFIG }
}
