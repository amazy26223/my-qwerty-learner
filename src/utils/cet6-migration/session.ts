import type { RemoteVersion, Target } from './cloud'
import { packCloud, restoreCloud } from './cloud'
import type { Preferences, Rows, Snapshot } from './data'
import {
  OLD_DICT,
  TABLES,
  applyRows,
  canonical,
  capture,
  digest,
  exportDatabase,
  readRows,
  requireValid,
  takePreferences,
  writePreferences,
} from './data'
import { CANCELLED_PAUSE_PREFIX, JOURNAL_KEY, PAUSE_KEY, SYNC_LOCK_KEY } from './gate'
import type { CloudBackupPayload } from '@/utils/cloud-sync/types'
import type Dexie from 'dexie'

type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Phase = 'local' | 'rollback' | 'restored' | 'prepared' | 'submitted' | 'verified'
export type Journal = {
  operation: string
  role: 'primary' | 'secondary'
  phase: Phase
  oldRows: string
  newRows: string
  oldPreferences: Preferences
  newPreferences: Preferences
  inverse: Partial<Record<keyof Rows, Record<number, string[] | true>>>
  base?: { target: Target; version: RemoteVersion }
  expectedPayload?: string
  publishedHead?: string
}

export function loadJournal(storage: StoragePort = localStorage): Journal | undefined {
  const raw = storage.getItem(JOURNAL_KEY)
  if (raw === null) return undefined
  try {
    const value = JSON.parse(raw) as Journal
    requireValid(
      value &&
        ['local', 'rollback', 'restored', 'prepared', 'submitted', 'verified'].includes(value.phase) &&
        ['primary', 'secondary'].includes(value.role) &&
        typeof value.operation === 'string' &&
        value.inverse &&
        typeof value.inverse === 'object' &&
        /^[a-f0-9]{64}$/.test(value.oldRows) &&
        /^[a-f0-9]{64}$/.test(value.newRows) &&
        [value.oldPreferences, value.newPreferences].every(
          (prefs) =>
            prefs && canonical(prefs) === canonical(takePreferences((key) => (typeof prefs[key] === 'string' ? prefs[key] : null))),
        ),
      '迁移日志损坏',
    )
    return value
  } catch {
    throw new Error('迁移日志损坏，保持暂停并使用已验证的离线备份恢复')
  }
}

function persist(journal: Journal, storage: StoragePort) {
  storage.setItem(JOURNAL_KEY, JSON.stringify(journal))
  requireValid(canonical(loadJournal(storage)) === canonical(journal), '恢复锁未能持久化')
  return journal
}

type MigrationOptions = {
  storage?: StoragePort
  base?: Journal['base']
  verifyExclusive?: () => Promise<void>
}

export async function applyMigration(
  db: Dexie,
  role: Journal['role'],
  before: Snapshot,
  after: Snapshot,
  { storage = localStorage, base, verifyExclusive = async () => undefined }: MigrationOptions = {},
) {
  const previous = loadJournal(storage)
  requireValid(!previous || (role === 'secondary' && previous.phase === 'restored'), '请先完成当前恢复日志')
  if (canonical(before) === canonical(after)) return false
  const inverse: Journal['inverse'] = {}
  for (const table of TABLES) {
    for (let i = 0; i < before.rows[table].length; i++) {
      const row = before.rows[table][i]
      if (canonical(row) === canonical(after.rows[table][i])) continue
      const entries = inverse[table] ?? (inverse[table] = {})
      entries[row.id] = table === 'practiceSessions' ? (row.dicts as string[]) : true
    }
  }
  const journal: Journal = {
    operation: crypto.randomUUID(),
    role,
    phase: 'local',
    oldRows: await digest(before.rows),
    newRows: await digest(after.rows),
    oldPreferences: before.preferences,
    newPreferences: after.preferences,
    inverse,
    ...(base ? { base } : {}),
  }
  await verifyExclusive()
  requireValid(canonical(loadJournal(storage)) === canonical(previous), '另一项迁移已取得恢复锁')
  requireValid(canonical(takePreferences((key) => storage.getItem(key))) === canonical(before.preferences), '待应用偏好已发生变化')
  persist(journal, storage)
  await applyRows(db, before.rows, after.rows)
  await finishLocal(db, storage)
  return true
}

export async function finishLocal(db: Dexie, storage: StoragePort = localStorage) {
  const journal = loadJournal(storage)
  requireValid(journal?.phase !== 'rollback', '回退尚未完成，请继续核验原目标后回退')
  requireValid(journal?.phase === 'local', '没有待恢复的本地操作')
  // A crash can occur before or after the IDB commit. Read the rows without
  // validating the preferences until we have repaired their side of the operation.
  const actual = await digest(await db.transaction('r', db.tables, () => readRows(db)))
  const applied = actual === journal.newRows
  requireValid(applied || actual === journal.oldRows, '数据库与恢复日志两端均不匹配，请保持暂停')
  const current = takePreferences((key) => storage.getItem(key))
  requireValid(
    Object.keys(current).every((key) => {
      const preference = key as keyof Preferences
      return current[preference] === journal.oldPreferences[preference] || current[preference] === journal.newPreferences[preference]
    }),
    '偏好有日志之外的改动，请保持暂停',
  )
  const expected = applied ? journal.newPreferences : journal.oldPreferences
  writePreferences(expected, storage)
  const result = await capture(db, storage)
  requireValid((await digest(result.rows)) === actual && canonical(result.preferences) === canonical(expected), '本地恢复核验失败')
  if (applied) {
    return journal.role === 'primary'
      ? persist({ ...journal, phase: 'prepared' }, storage)
      : persist({ ...journal, phase: 'verified', ...(journal.base ? { publishedHead: journal.base.version.head } : {}) }, storage)
  }
  if (journal.role === 'secondary') return persist({ ...journal, phase: 'restored' }, storage)
  storage.removeItem(JOURNAL_KEY)
  return undefined
}

export async function rollbackLocal(db: Dexie, storage: StoragePort = localStorage) {
  const journal = loadJournal(storage)
  requireValid(journal && ['local', 'prepared', 'rollback'].includes(journal.phase), '当前状态无法执行未发布的本地回退')
  const current = await db.transaction('r', db.tables, () => readRows(db))
  const actual = await digest(current)
  requireValid(actual === journal.oldRows || actual === journal.newRows, '数据库与任一恢复基线不匹配')
  const prefs = takePreferences((key) => storage.getItem(key))
  for (const key of Object.keys(prefs) as Array<keyof Preferences>) {
    requireValid(prefs[key] === journal.oldPreferences[key] || prefs[key] === journal.newPreferences[key], '偏好已有其他改动')
  }
  if (journal.phase !== 'rollback') persist({ ...journal, phase: 'rollback' }, storage)
  if (actual !== journal.oldRows) {
    const original = {} as Rows
    for (const table of TABLES) {
      original[table] = current[table].map((row) => {
        const previous = journal.inverse[table]?.[row.id]
        if (!previous) return row
        return table === 'practiceSessions' ? { ...row, dicts: previous } : { ...row, dict: OLD_DICT }
      })
    }
    requireValid((await digest(original)) === journal.oldRows, '回退内容不符合原基线')
    await applyRows(db, current, original)
  }
  writePreferences(journal.oldPreferences, storage)
  const restored = await capture(db, storage)
  requireValid(
    (await digest(restored.rows)) === journal.oldRows && canonical(restored.preferences) === canonical(journal.oldPreferences),
    '回退结果无法核验',
  )
  if (journal.role === 'secondary') return persist({ ...journal, phase: 'restored' }, storage)
  storage.removeItem(JOURNAL_KEY)
  return undefined
}

type RemotePort = {
  read: () => Promise<{ version: RemoteVersion; payload: CloudBackupPayload }>
  publish: (version: RemoteVersion, content: string, operation: string) => Promise<string>
}

export async function publishOnce(
  db: Dexie,
  target: Target,
  remote: RemotePort,
  storage: StoragePort = localStorage,
  verifyExclusive: () => Promise<void> = async () => undefined,
) {
  const journal = loadJournal(storage)
  requireValid(
    journal?.phase === 'prepared' && journal.role === 'primary' && journal.base && canonical(journal.base.target) === canonical(target),
    '主端没有待上传的已核验迁移',
  )
  const current = await remote.read()
  requireValid(canonical(current.version) === canonical(journal.base.version), '云端基线已改变，停止写入')
  const snapshot = await capture(db, storage)
  requireValid(
    (await digest(snapshot.rows)) === journal.newRows && canonical(snapshot.preferences) === canonical(journal.newPreferences),
    '主端迁移结果已变化',
  )
  const config = { ...current.payload.config }
  for (const key of Object.keys(config)) {
    // Preserve the existing non-migration preferences as opaque values.
    // An unexpected sensitive key makes the entire publication ineligible.
    requireValid(
      key !== PAUSE_KEY &&
        key !== JOURNAL_KEY &&
        !/token|cookie|password|secret|credential|cloudSyncConfig|cloudSyncState/i.test(key) &&
        typeof config[key] === 'string',
      '云档含不允许继续发布的配置项',
    )
  }
  delete config[SYNC_LOCK_KEY]
  for (const key of Object.keys(config)) {
    if (key.startsWith(CANCELLED_PAUSE_PREFIX)) delete config[key]
  }
  for (const [key, value] of Object.entries(snapshot.preferences)) {
    if (value === null) delete config[key]
    else config[key] = value
  }
  const payload: CloudBackupPayload = {
    format: 'qwerty-learner-cloud-backup',
    version: 1,
    exportedAt: Date.now(),
    deviceTag: 'cet6-migration:' + journal.operation,
    config,
    database: await exportDatabase(db),
  }
  const verified = await restoreCloud(payload)
  requireValid(canonical(verified) === canonical(snapshot), '待上传数据库或偏好无法恢复')
  const content = packCloud(payload)
  const expectedPayload = await digest(payload)
  await verifyExclusive()
  requireValid(canonical(loadJournal(storage)) === canonical(journal), '单次发布锁已被其他操作占用')
  // Persist the one-shot barrier BEFORE sending the request. On crash or
  // uncertain response no code path can send again from this journal.
  persist({ ...journal, phase: 'submitted', expectedPayload }, storage)
  return remote.publish(journal.base.version, content, journal.operation)
}

export async function verifyPublished(target: Target, remote: Pick<RemotePort, 'read'>, storage: StoragePort = localStorage) {
  const journal = loadJournal(storage)
  requireValid(
    journal?.phase === 'submitted' && journal.base && journal.expectedPayload && canonical(journal.base.target) === canonical(target),
    '没有待核验的单次上传',
  )
  const current = await remote.read()
  requireValid(
    current.version.head !== journal.base.version.head &&
      current.version.blob !== journal.base.version.blob &&
      (await digest(current.payload)) === journal.expectedPayload,
    '云端仍未出现本次预期快照，继续暂停，不再写入',
  )
  await restoreCloud(current.payload)
  return persist({ ...journal, phase: 'verified', publishedHead: current.version.head }, storage)
}

export function clearVerifiedJournal(storage: StoragePort = localStorage) {
  const journal = loadJournal(storage)
  requireValid(!journal || journal.phase === 'verified', '迁移尚未核验，保持暂停')
  storage.removeItem(JOURNAL_KEY)
}
