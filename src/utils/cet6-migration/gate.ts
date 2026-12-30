import { getDeployBasePath } from '@/utils/deployBase'

export const PAUSE_KEY = 'qwerty:cet6-migration:paused'
export const JOURNAL_KEY = 'qwerty:cet6-migration:journal'
export const SYNC_LOCK_KEY = 'cloudSyncLock'
export const MIGRATION_PROTOCOL = 'cet6-migration-v1'
export const CANCELLED_PAUSE_PREFIX = 'qwerty:cet6-migration:cancelled:'
// A v3 request can outlive its ordinary 15-second lease. Allow time for all
// attempts in one sync plus backoff before treating its timestamp as abandoned.
const LEGACY_SYNC_SETTLE_MS = 15 * 60 * 1000

function activePause(storage: Pick<Storage, 'getItem'>) {
  const id = storage.getItem(PAUSE_KEY)
  return id !== null && storage.getItem(CANCELLED_PAUSE_PREFIX + id) !== '1' ? id : null
}

export function migrationPaused(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const source = storage ?? localStorage
    return activePause(source) !== null || source.getItem(JOURNAL_KEY) !== null
  } catch {
    return true
  }
}

export function migrationUrl(href = location.href) {
  const url = new URL(href)
  url.searchParams.set('cet6Migration', '1')
  return url.href
}

export function assertOrdinarySync() {
  if (migrationPaused()) throw new Error('迁移模式已暂停普通同步')
}

export function bootstrapMigration(): boolean {
  if (new URL(location.href).searchParams.get('cet6Migration') === '1') {
    try {
      if (activePause(localStorage) === null) {
        const previous = localStorage.getItem(PAUSE_KEY)
        localStorage.setItem(PAUSE_KEY, crypto.randomUUID())
        if (previous !== null) localStorage.removeItem(CANCELLED_PAUSE_PREFIX + previous)
      }
    } catch {
      // Render the isolated view even if the pause could not be persisted.
    }
    return true
  }
  return migrationPaused()
}

export function currentPause() {
  try {
    return activePause(localStorage)
  } catch {
    return null
  }
}

export function assertCurrentPause(expected: string | null) {
  if (expected === null || !/^(1|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/.test(expected) || currentPause() !== expected) {
    throw new Error('当前页面的暂停状态已改变或无法确认，请重新打开迁移页')
  }
}

export function releaseMigration(expected: string | null, clearVerifiedJournal?: () => void) {
  assertCurrentPause(expected)
  if (!clearVerifiedJournal && localStorage.getItem(JOURNAL_KEY) !== null) throw new Error('迁移仍有未完成的恢复或远端核验')
  // Mark just our generation inactive. An older tab cannot clear a pause
  // established by another tab, even without Web Locks.
  localStorage.setItem(CANCELLED_PAUSE_PREFIX + expected, '1')
  // A verified journal continues to block ordinary sync if persisting the
  // cancellation or clearing the journal fails.
  clearVerifiedJournal?.()
  location.replace(new URL(`${getDeployBasePath()}/`, location.origin).href)
}

export async function cancelUnstartedPause(expected: string | null) {
  const cancel = () => {
    assertCurrentPause(expected)
    const lock = localStorage.getItem(SYNC_LOCK_KEY)
    const startedAt = Number(lock)
    if (
      lock !== null &&
      (!/^\d+$/.test(lock) || !Number.isSafeInteger(startedAt) || startedAt <= 0 || Date.now() - startedAt < LEGACY_SYNC_SETTLE_MS)
    ) {
      throw new Error('仍有进行中或状态未知的普通同步，请保持暂停')
    }
    // This is synchronous, including the raw journal check inside releaseMigration.
    // Never parse away a damaged journal or remove a legacy sync lock.
    releaseMigration(expected)
  }
  if (!navigator.locks) return cancel()
  return navigator.locks.request(MIGRATION_PROTOCOL, { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error('另一项迁移或同步正在运行，请保持暂停')
    cancel()
  })
}

export async function assertExclusiveMigrationPage(allowOffline = false) {
  const loopback = location.hostname === '127.0.0.1' || location.hostname === 'localhost'
  if (!loopback && (location.origin !== 'https://amazy26223.github.io' || !/^\/my-qwerty-learner(?:\/|$)/.test(location.pathname))) {
    throw new Error('当前页面不是事项 99 的已知 Pages 数据容器')
  }
  if (!currentPause() || localStorage.getItem(SYNC_LOCK_KEY) !== null) {
    throw new Error('暂停未持久化，或仍有同步锁，请先确认所有旧页面和在途操作均已退出')
  }

  const controller = navigator.serviceWorker?.controller
  if (!controller || (!allowOffline && !navigator.onLine)) throw new Error('需要由新版 Service Worker 控制的安全页面，远端操作须在线')
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration || registration.waiting || registration.installing || registration.active !== controller) {
    throw new Error('Service Worker 版本尚未稳定')
  }
  const channel = new MessageChannel()
  try {
    const result = await new Promise<unknown>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('无法核验应用版本或其他页面，请停止切换')), 3000)
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timer)
        resolve(event.data)
      }
      controller.postMessage({ migrationProtocol: MIGRATION_PROTOCOL }, [channel.port2])
    })
    if (result !== true || controller !== navigator.serviceWorker.controller) {
      throw new Error('应用版本已变更或该容器仍有其他页面，请先关闭其他页面')
    }
  } finally {
    channel.port1.close()
  }
}

export async function withMigrationLock<T>(action: () => Promise<T>, allowOffline = false): Promise<T> {
  if (!navigator.locks) throw new Error('浏览器不支持迁移互斥')
  return navigator.locks.request(MIGRATION_PROTOCOL, { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error('另一项迁移检查正在运行')
    await assertExclusiveMigrationPage(allowOffline)
    return action()
  })
}
