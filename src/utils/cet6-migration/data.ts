import type { DexieExportJSON } from '@/utils/cloud-sync/types'
import Dexie from 'dexie'
import { exportDB, importDB } from 'dexie-export-import'
import { gzip, ungzip } from 'pako'

export const OLD_DICT = 'cet6'
export const NEW_DICT = 'cet6_plus_cet4core'
export const TABLES = ['wordRecords', 'chapterRecords', 'reviewRecords', 'mobileReviews', 'practiceSessions'] as const
export const SCHEMA = {
  wordRecords: '++id,word,timeStamp,dict,chapter,wrongCount,[dict+chapter]',
  chapterRecords: '++id,timeStamp,dict,chapter,time,[dict+chapter]',
  reviewRecords: '++id,dict,createTime,isFinished',
  mobileReviews: '++id,word,dict,timeStamp,result,[dict+word]',
  practiceSessions: '++id,startTime,endTime,endedBy',
}
const PREFS = ['currentDict', 'currentChapter', 'mobilePrefs:v1', 'reviewModeInfo'] as const
type TableName = (typeof TABLES)[number]
type Preference = (typeof PREFS)[number]
type Row = Record<string, unknown> & { id: number }
export type Rows = Record<TableName, Row[]>
export type Preferences = Record<Preference, string | null>
export type Snapshot = { rows: Rows; preferences: Preferences }

export function requireValid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export function canonical(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (typeof value === 'number') requireValid(Number.isFinite(value), '记录含异常数字')
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  const proto = Object.getPrototypeOf(value)
  requireValid(proto === Object.prototype || proto === null, '记录含不支持的值类型')
  const object = value as Record<string, unknown>
  return (
    '{' +
    Object.keys(object)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonical(object[key]))
      .join(',') +
    '}'
  )
}

export async function digest(value: unknown) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value)))
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}

export function takePreferences(read: (key: Preference) => string | null): Preferences {
  return Object.fromEntries(PREFS.map((key) => [key, read(key)])) as Preferences
}

export function writePreferences(preferences: Preferences, storage: Pick<Storage, 'setItem' | 'getItem' | 'removeItem'>) {
  for (const key of PREFS) {
    const next = preferences[key]
    if (next === storage.getItem(key)) continue
    if (next === null) storage.removeItem(key)
    else storage.setItem(key, next)
  }
}

function parsePreference(preferences: Preferences, key: Preference): unknown {
  try {
    return preferences[key] === null ? null : JSON.parse(preferences[key] as string)
  } catch {
    throw new Error('必要偏好格式损坏')
  }
}

function naturalKey(table: TableName, row: Row): string {
  const keys = {
    wordRecords: ['word', 'dict', 'chapter', 'timeStamp'],
    chapterRecords: ['dict', 'chapter', 'timeStamp'],
    reviewRecords: ['dict', 'createTime'],
    mobileReviews: ['word', 'dict', 'timeStamp'],
    practiceSessions: ['startTime'],
  }
  return canonical(keys[table].map((key) => String(row[key] ?? '')))
}

export function validateSnapshot({ rows, preferences }: Snapshot) {
  for (const table of TABLES) {
    requireValid(
      rows[table].every((row) => Number.isSafeInteger(row.id) && row.id >= 0),
      '记录主键无效',
    )
    requireValid(new Set(rows[table].map(({ id }) => id)).size === rows[table].length, '记录主键重复')
    for (const row of rows[table]) {
      requireValid(
        table === 'practiceSessions'
          ? Array.isArray(row.dicts) && row.dicts.every((dict) => typeof dict === 'string')
          : typeof row.dict === 'string',
        '词典字段无效',
      )
      if (row.dict === OLD_DICT || row.dict === NEW_DICT) {
        if (table === 'wordRecords' || table === 'chapterRecords') {
          const limit = row.dict === OLD_DICT ? 118 : 196
          requireValid(
            row.chapter === null ||
              (typeof row.chapter === 'number' && Number.isInteger(row.chapter) && row.chapter >= -1 && row.chapter < limit),
            '六级章节编号无效',
          )
          if (table === 'chapterRecords' && row.chapter === 117 && row.dict === OLD_DICT) {
            requireValid(typeof row.wordNumber === 'number' && row.wordNumber >= 0 && row.wordNumber <= 5, '原六级末章词数无效')
          }
        }
      }
      canonical(row)
    }
  }
  const words = new Map(rows.wordRecords.map((row) => [row.id, row]))
  for (const row of rows.chapterRecords) {
    requireValid(
      row.wordRecordIds === undefined ||
        (Array.isArray(row.wordRecordIds) &&
          row.wordRecordIds.every((id) => {
            const word = words.get(id)
            return word && word.dict === row.dict && word.chapter === row.chapter
          })),
      '检测到悬空或归属不一致的章节词记录引用',
    )
    requireValid(
      Array.isArray(row.correctWordIndexes) &&
        typeof row.wordNumber === 'number' &&
        row.correctWordIndexes.every((index) => Number.isSafeInteger(index) && index >= 0 && index < Number(row.wordNumber)),
      '章节正确词下标无效',
    )
  }

  const dict = parsePreference(preferences, 'currentDict')
  const chapter = parsePreference(preferences, 'currentChapter')
  requireValid(preferences.currentDict === null || typeof dict === 'string', '当前词典偏好无效')
  requireValid(
    preferences.currentChapter === null ||
      (typeof chapter === 'number' &&
        Number.isInteger(chapter) &&
        chapter >= 0 &&
        (dict !== OLD_DICT || chapter < 118) &&
        (dict !== NEW_DICT || chapter < 196)),
    '当前章节偏好无效',
  )
  const mobile = parsePreference(preferences, 'mobilePrefs:v1') as { dictId?: unknown } | null
  requireValid(preferences['mobilePrefs:v1'] === null || typeof mobile?.dictId === 'string', '手机词典偏好无效')
  const review = parsePreference(preferences, 'reviewModeInfo') as { isReviewMode?: unknown; reviewRecord?: Row } | null
  requireValid(preferences.reviewModeInfo === null || typeof review?.isReviewMode === 'boolean', '复习缓存无效')
  if (review?.reviewRecord || review?.isReviewMode) {
    const record = review.reviewRecord
    requireValid(
      record && rows.reviewRecords.some((row) => row.id === record.id && canonical(row) === canonical(record)),
      '复习缓存与数据库不一致',
    )
  }
}

export function mapSnapshot(snapshot: Snapshot): Snapshot {
  validateSnapshot(snapshot)
  const rows = {} as Rows
  for (const table of TABLES) {
    const targetKeys = new Set(snapshot.rows[table].filter((row) => row.dict === NEW_DICT).map((row) => naturalKey(table, row)))
    rows[table] = snapshot.rows[table].map((row) => {
      if (table === 'practiceSessions') {
        const dicts = row.dicts as string[]
        if (dicts.includes(OLD_DICT))
          return { ...row, dicts: Array.from(new Set(dicts.map((dict) => (dict === OLD_DICT ? NEW_DICT : dict)))).sort() }
      }
      if (row.dict !== OLD_DICT) return row
      const next = { ...row, dict: NEW_DICT }
      requireValid(!targetKeys.has(naturalKey(table, next)), '旧记录与已有融合记录发生自然键碰撞')
      return next
    })
  }
  const preferences = { ...snapshot.preferences }
  if (parsePreference(preferences, 'currentDict') === OLD_DICT) preferences.currentDict = JSON.stringify(NEW_DICT)
  const mobile = parsePreference(preferences, 'mobilePrefs:v1') as { dictId: string } | null
  if (mobile?.dictId === OLD_DICT) preferences['mobilePrefs:v1'] = JSON.stringify({ ...mobile, dictId: NEW_DICT })
  const review = parsePreference(preferences, 'reviewModeInfo') as { reviewRecord?: Row } | null
  if (review?.reviewRecord?.dict === OLD_DICT) {
    preferences.reviewModeInfo = JSON.stringify({ ...review, reviewRecord: { ...review.reviewRecord, dict: NEW_DICT } })
  }
  const after = { rows, preferences }
  validateSnapshot(after)
  return after
}

export function diffRows(local: Rows, remote: Rows) {
  function inventory(rows: Rows, table: TableName) {
    const words = new Map(rows.wordRecords.map(({ id, ...word }) => [id, canonical(word)]))
    const groups = new Map<string, string[]>()
    for (const row of rows[table]) {
      const key = naturalKey(table, row)
      const { id: _id, ...value } = row
      if (Array.isArray(value.wordRecordIds) && table === 'chapterRecords')
        value.wordRecordIds = value.wordRecordIds.map((id) => words.get(id))
      groups.set(key, [...(groups.get(key) ?? []), canonical(value)])
    }
    return groups
  }
  return TABLES.map((table) => {
    const a = inventory(local, table)
    const b = inventory(remote, table)
    let localOnly = 0
    let remoteOnly = 0
    let changed = 0
    let repeated = 0
    for (const key of Array.from(new Set([...Array.from(a.keys()), ...Array.from(b.keys())]))) {
      const left = a.get(key) ?? []
      const right = b.get(key) ?? []
      repeated += Math.max(0, Math.max(left.length, right.length) - 1)
      localOnly += Math.max(0, left.length - right.length)
      remoteOnly += Math.max(0, right.length - left.length)
      const remaining = [...right]
      let matches = 0
      for (const row of left) {
        const index = remaining.indexOf(row)
        if (index >= 0) {
          remaining.splice(index, 1)
          matches++
        }
      }
      changed += Math.min(left.length, right.length) - matches
    }
    return { table, localOnly, remoteOnly, changed, repeated }
  })
}

export function sameLearningRows(a: Rows, b: Rows) {
  return diffRows(a, b).every(({ localOnly, remoteOnly, changed }) => !localOnly && !remoteOnly && !changed)
}

export async function readRows(db: Dexie): Promise<Rows> {
  const values = await Promise.all(TABLES.map(async (table) => [table, await db.table<Row>(table).orderBy(':id').toArray()]))
  return Object.fromEntries(values) as Rows
}

function assertDatabase(db: Dexie) {
  requireValid(
    db.verno === 5 &&
      canonical(db.tables.map(({ name }) => name).sort()) === canonical([...TABLES].sort()) &&
      db.tables.every(({ name, schema }) => {
        const actual = [schema.primKey.src, ...schema.indexes.map(({ src }) => src)].sort()
        return canonical(actual) === canonical(SCHEMA[name as TableName].split(',').sort())
      }),
    '数据库结构与五表 v5 不符',
  )
}

export async function openExistingDatabase() {
  requireValid(
    typeof indexedDB.databases === 'function' &&
      (await indexedDB.databases()).some(({ name, version }) => name === 'RecordDB' && version === 50),
    '当前浏览器容器没有 RecordDB v5',
  )
  const db = new Dexie('RecordDB', { allowEmptyDB: false })
  try {
    await db.open()
    assertDatabase(db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export async function capture(db: Dexie, storage: Pick<Storage, 'getItem'> = localStorage): Promise<Snapshot> {
  assertDatabase(db)
  const preferences = takePreferences((key) => storage.getItem(key))
  const rows = await db.transaction(
    'r',
    TABLES.map((table) => db.table(table)),
    () => readRows(db),
  )
  requireValid(canonical(preferences) === canonical(takePreferences((key) => storage.getItem(key))), '读取时偏好发生变化')
  const snapshot = { rows, preferences }
  validateSnapshot(snapshot)
  return snapshot
}

export async function exportDatabase(db: Dexie): Promise<DexieExportJSON> {
  assertDatabase(db)
  const database = JSON.parse(await (await exportDB(db)).text()) as DexieExportJSON
  return database
}

export function gzipJson(value: unknown) {
  return new Blob([gzip(JSON.stringify(value))], { type: 'application/gzip' })
}

export async function readGzip(file: Blob) {
  return JSON.parse(ungzip(new Uint8Array(await file.arrayBuffer()), { to: 'string' }))
}

export async function testRestore(database: DexieExportJSON, preferences: Preferences): Promise<Snapshot> {
  requireValid(
    database?.formatName === 'dexie' &&
      database.formatVersion === 1 &&
      database.data?.databaseName === 'RecordDB' &&
      database.data.databaseVersion === 5 &&
      Array.isArray(database.data.tables) &&
      Array.isArray(database.data.data) &&
      canonical(database.data.tables.map(({ name }) => name).sort()) === canonical([...TABLES].sort()) &&
      canonical(database.data.data.map(({ tableName }) => tableName).sort()) === canonical([...TABLES].sort()) &&
      database.data.data.every(({ inbound, rows }) => inbound && Array.isArray(rows)),
    '备份缺表或不是受支持的五表 v5 导出',
  )
  const scratchName = 'qwerty-cet6-verify-' + crypto.randomUUID()
  try {
    const blob = new Blob([JSON.stringify({ ...database, data: { ...database.data, databaseName: scratchName } })])
    const db = await importDB(blob)
    try {
      assertDatabase(db)
      const rows = await readRows(db)
      for (const table of TABLES) {
        const source = database.data.data.find(({ tableName }) => tableName === table)
        const meta = database.data.tables.find(({ name }) => name === table)
        requireValid(
          rows[table].length === source?.rows?.length && (meta?.rowCount === undefined || meta.rowCount === rows[table].length),
          '离线恢复丢失记录',
        )
      }
      const snapshot = { rows, preferences }
      validateSnapshot(snapshot)
      return snapshot
    } finally {
      db.close()
    }
  } finally {
    await Dexie.delete(scratchName)
  }
}

export async function applyRows(db: Dexie, before: Rows, after: Rows): Promise<void> {
  await db.transaction(
    'rw',
    TABLES.map((table) => db.table(table)),
    async () => {
      requireValid(canonical(await readRows(db)) === canonical(before), '五表已改变，旧预检失效')
      for (const table of TABLES) {
        const target = db.table<Row>(table)
        for (let i = 0; i < before[table].length; i++) {
          const previous = before[table][i]
          const next = after[table][i]
          if (canonical(previous) === canonical(next)) continue
          const change = table === 'practiceSessions' ? { dicts: next.dicts } : { dict: next.dict }
          requireValid((await target.update(previous.id, change)) === 1, '原地更新失败')
        }
      }
      requireValid(canonical(await readRows(db)) === canonical(after), '原地映射守恒检查失败')
    },
  )
}
