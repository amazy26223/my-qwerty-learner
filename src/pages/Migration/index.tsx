import { connectRemote, decodeCloudBytes, parseTarget, restoreCloud, validCommit } from '@/utils/cet6-migration/cloud'
import type { RemoteVersion, Target } from '@/utils/cet6-migration/cloud'
import {
  canonical,
  capture,
  diffRows,
  exportDatabase,
  gzipJson,
  mapSnapshot,
  openExistingDatabase,
  readGzip,
  requireValid,
  sameLearningRows,
  takePreferences,
  testRestore,
} from '@/utils/cet6-migration/data'
import type { Snapshot } from '@/utils/cet6-migration/data'
import {
  assertCurrentPause,
  assertExclusiveMigrationPage,
  cancelUnstartedPause,
  currentPause,
  releaseMigration,
  withMigrationLock,
} from '@/utils/cet6-migration/gate'
import {
  applyMigration,
  clearVerifiedJournal,
  finishLocal,
  loadJournal,
  publishOnce,
  rollbackLocal,
  verifyPublished,
} from '@/utils/cet6-migration/session'
import { useRef, useState } from 'react'

type Role = 'primary' | 'android-web' | 'android-pwa'
type Plan = { target: Target; version: RemoteVersion; before: Snapshot; after: Snapshot; role: Role }

async function withDatabase<T>(action: (db: Awaited<ReturnType<typeof openExistingDatabase>>) => Promise<T>) {
  const db = await openExistingDatabase()
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function checkContainer(role: Role) {
  const standalone = matchMedia('(display-mode: standalone)').matches
  const android = /Android/i.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent)
  requireValid(
    role === 'primary' ? !android && !standalone : android && standalone === (role === 'android-pwa'),
    '打开方式与所选主副端不符',
  )
}

const button = 'min-h-[48px] rounded border border-slate-400 px-3 py-2 disabled:opacity-50'

export default function MigrationPage() {
  const [role, setRole] = useState<Role>('primary')
  const [destination, setDestination] = useState('')
  const [published, setPublished] = useState('')
  const [paused, setPaused] = useState(false)
  const [aligned, setAligned] = useState(false)
  const [pause] = useState(currentPause)
  const [status, setStatus] = useState('当前容器已停止普通同步，请核对所有设备。')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [summary, setSummary] = useState<ReturnType<typeof diffRows>>([])
  const databaseFile = useRef<HTMLInputElement>(null)
  const preferencesFile = useRef<HTMLInputElement>(null)
  const cloudFile = useRef<HTMLInputElement>(null)

  function run(action: () => Promise<string>, allowOffline = false, cancelOnly = false) {
    if (active.current) return
    active.current = true
    setBusy(true)
    const operation = cancelOnly
      ? action()
      : withMigrationLock(async () => {
          assertCurrentPause(pause)
          return action()
        }, allowOffline)
    void operation
      .then(setStatus, (error: unknown) => {
        setStatus(
          error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message) ? error.message : '操作未通过。保留备份与暂停状态，重新核验。',
        )
      })
      .finally(() => {
        active.current = false
        setBusy(false)
      })
  }

  function requireDevice() {
    requireValid(paused, '请先确认各端均已停止操作并核验原有容器')
    checkContainer(role)
  }

  async function restoreSelectedFiles() {
    const localDb = databaseFile.current?.files?.[0]
    const localPrefs = preferencesFile.current?.files?.[0]
    const independent = cloudFile.current?.files?.[0]
    requireValid(localDb && localPrefs && independent, '请选择已手动保存的数据库、偏好和独立私有云文件')
    const sidecar = JSON.parse(await localPrefs.text())
    requireValid(sidecar?.format === 'qwerty-cet6-preferences-v1' && sidecar.preferences, '本机偏好备份格式无效')
    const prefs = takePreferences((key) => {
      const value = sidecar.preferences[key]
      requireValid(value === null || typeof value === 'string', '本机偏好备份缺少键状态')
      return value
    })
    const local = await testRestore(await readGzip(localDb), prefs)
    const bytes = new Uint8Array(await independent.arrayBuffer())
    const cloud = await restoreCloud(decodeCloudBytes(bytes))
    return { local, cloud, bytes }
  }

  function preflight() {
    setPlan(null)
    setSummary([])
    run(async () => {
      requireDevice()
      const journal = loadJournal()
      requireValid(!journal || journal.phase === 'verified' || (role !== 'primary' && journal.phase === 'restored'), '请先处理现有迁移日志')
      const target = parseTarget(destination)
      const remotely = await connectRemote(target).read()
      const remoteSnapshot = await restoreCloud(remotely.payload)
      const before = await withDatabase(capture)
      const after = mapSnapshot(before)
      const comparison = diffRows(role === 'primary' ? before.rows : after.rows, remoteSnapshot.rows)
      setSummary(comparison)

      if (role === 'primary') {
        requireValid(!journal && canonical(before) !== canonical(after), '主端无待迁移记录，或本容器已完成')
        const backups = await restoreSelectedFiles()
        requireValid(canonical(backups.local) === canonical(before), '本机备份恢复结果与当前存档不同')
        requireValid(
          backups.bytes.length === remotely.bytes.length && backups.bytes.every((byte, index) => byte === remotely.bytes[index]),
          '独立云备份与固定远端文件不同',
        )
        requireValid(sameLearningRows(before.rows, backups.cloud.rows), '主端与固定云备份有未同步差异')
        requireValid(
          canonical(before.preferences) === canonical(backups.cloud.preferences),
          '主端与固定云档的必要偏好有差异，请核对后再切换',
        )
      } else {
        requireValid(
          validCommit(published.trim()) &&
            published.trim() === remotely.version.head &&
            /^cet6-migration:[0-9a-f-]{36}$/.test(remotely.payload.deviceTag),
          '请输入主端已核验的发布提交，且远端分支仍须位于该版本',
        )
        requireValid(sameLearningRows(remoteSnapshot.rows, mapSnapshot(remoteSnapshot).rows), '发布版本仍含旧六级记录')
        requireValid(sameLearningRows(after.rows, remoteSnapshot.rows), '此容器与主端有独有或变化记录，已保全本机，停止下载')
        if (canonical(before) === canonical(after)) return '已对齐。未写入数据库、偏好或远端。'
      }
      setPlan({ target, version: remotely.version, before, after, role })
      return role === 'primary' ? '双备份独立试恢复通过，无未同步差异。' : '固定快照预览通过，可在本容器仅下载。'
    })
  }

  function apply() {
    run(async () => {
      requireDevice()
      requireValid(plan?.role === role && canonical(plan.target) === canonical(parseTarget(destination)), '请输入原目标并重新预检')
      const remote = await connectRemote(plan.target).read()
      requireValid(canonical(plan.version) === canonical(remote.version), '预检版本已改变，停止应用')
      const changed = await withDatabase((db) =>
        applyMigration(db, role === 'primary' ? 'primary' : 'secondary', plan.before, plan.after, {
          base: { target: plan.target, version: plan.version },
          verifyExclusive: assertExclusiveMigrationPage,
        }),
      )
      setPlan(null)
      return changed
        ? role === 'primary'
          ? '主端五表原地迁移完成。核对后可提交一次条件写。'
          : '本容器已对齐，继续保持暂停。'
        : '已对齐，无需写入。'
    })
  }

  const input = 'w-full rounded border border-slate-400 p-2 text-slate-900'
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-8 text-slate-900 dark:text-slate-100">
      <h1 className="text-2xl font-semibold">六级存档迁移</h1>
      <p role="status" aria-live="polite">
        {status}
      </p>
      <fieldset disabled={busy} className="flex flex-col gap-4">
        <label>
          当前设备
          <select
            className={input}
            value={role}
            onChange={(event) => {
              setRole(event.target.value as Role)
              setPlan(null)
            }}
          >
            <option value="primary">电脑 Chrome 主端</option>
            <option value="android-web">Android Chrome 网页</option>
            <option value="android-pwa">Android Chrome 已安装应用</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={paused} onChange={(event) => setPaused(event.target.checked)} />{' '}
          所有设备已结束练习、关闭旧标签、核对正确容器并暂停自动同步，无请求在途或结果未决
        </label>
        <label>
          私有快照目标
          <input
            className={input}
            autoComplete="off"
            value={destination}
            onChange={(event) => {
              setDestination(event.target.value)
              setPlan(null)
            }}
            placeholder="所有者/私有仓库 分支 文件路径"
          />
        </label>
        {role === 'primary' ? (
          <section className="flex flex-col gap-3" aria-label="备份文件">
            <div className="flex flex-wrap gap-2">
              <button
                className={button}
                onClick={() =>
                  run(async () => {
                    requireDevice()
                    requireValid(!loadJournal(), '存在迁移日志，请保留原备份')
                    await withDatabase(async (db) => {
                      await capture(db)
                      saveFile(gzipJson(await exportDatabase(db)), 'Qwerty-Learner-User-Data-before-cet6-migration.gz')
                    })
                    return '将五表数据库归档到本机私有位置。'
                  }, true)
                }
              >
                导出五表数据库
              </button>
              <button
                className={button}
                onClick={() =>
                  run(async () => {
                    requireDevice()
                    requireValid(!loadJournal(), '存在迁移日志，请保留原备份')
                    const { preferences } = await withDatabase(capture)
                    saveFile(
                      new Blob([JSON.stringify({ format: 'qwerty-cet6-preferences-v1', preferences })], { type: 'application/json' }),
                      'Qwerty-Learner-cet6-preferences.json',
                    )
                    return '将偏好文件与五表备份一并归档。'
                  }, true)
                }
              >
                导出必要偏好
              </button>
            </div>
            <label>
              已保存的五表数据库 <input ref={databaseFile} type="file" accept=".gz" onChange={() => setPlan(null)} />
            </label>
            <label>
              已保存的必要偏好 <input ref={preferencesFile} type="file" accept=".json" onChange={() => setPlan(null)} />
            </label>
            <label>
              独立保存的固定私有云快照 <input ref={cloudFile} type="file" accept=".gz" onChange={() => setPlan(null)} />
            </label>
            <button
              className={button}
              onClick={() =>
                run(async () => {
                  requireDevice()
                  const { local, cloud } = await restoreSelectedFiles()
                  setSummary(diffRows(local.rows, cloud.rows))
                  return '两份备份均已在各自的临时数据库还原。预检仍需核对固定远端版本。'
                }, true)
              }
            >
              离线试恢复两份备份
            </button>
          </section>
        ) : (
          <label>
            主端已核验的发布提交{' '}
            <input
              className={input}
              autoComplete="off"
              value={published}
              onChange={(event) => {
                setPublished(event.target.value)
                setPlan(null)
              }}
            />
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={preflight}>
            只读预检
          </button>
          <button className={button} disabled={!plan} onClick={apply}>
            {role === 'primary' ? '原地迁移' : '仅下载'}
          </button>
          <button
            className={button}
            onClick={() =>
              run(async () => {
                requireDevice()
                await withDatabase(finishLocal)
                return '本地恢复检查通过。'
              })
            }
          >
            检查中断的本地操作
          </button>
          <button
            className={button}
            onClick={() =>
              run(async () => {
                requireDevice()
                const journal = loadJournal()
                requireValid(
                  journal &&
                    journal.role === (role === 'primary' ? 'primary' : 'secondary') &&
                    ['local', 'prepared', 'rollback'].includes(journal.phase),
                  '该阶段不能回退',
                )
                if (journal.role === 'primary') {
                  const target = parseTarget(destination)
                  requireValid(journal.base && canonical(target) === canonical(journal.base.target), '需要核对原私有快照目标')
                  const remote = await connectRemote(target).read()
                  requireValid(canonical(remote.version) === canonical(journal.base.version), '远端已改变，保留暂停并核对后续操作')
                }
                await assertExclusiveMigrationPage()
                await withDatabase(rollbackLocal)
                return '已恢复到此次操作前的本地存档。请保持暂停。'
              })
            }
          >
            回退未发布的本地操作
          </button>
        </div>
        {summary.length > 0 && (
          <ul aria-label="五表差异">
            {summary.map(({ table, localOnly, remoteOnly, changed, repeated }) => (
              <li key={table}>
                {table} · 本机独有 {localOnly} · 远端独有 {remoteOnly} · 内容有变 {changed} · 重复自然键 {repeated}
              </li>
            ))}
          </ul>
        )}
        {role === 'primary' && (
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              onClick={() =>
                run(async () => {
                  requireDevice()
                  const target = parseTarget(destination)
                  await withDatabase((db) => publishOnce(db, target, connectRemote(target), localStorage, assertExclusiveMigrationPage))
                  return '单次条件写已返回，请只读核验远端版本。'
                })
              }
            >
              仅上传一次
            </button>
            <button
              className={button}
              onClick={() =>
                run(async () => {
                  requireDevice()
                  const target = parseTarget(destination)
                  const journal = await verifyPublished(target, connectRemote(target))
                  return '发布已验证。供两副端分别核验的提交为 ' + journal.publishedHead
                })
              }
            >
              只读核验上传结果
            </button>
          </div>
        )}
        <label>
          <input type="checkbox" checked={aligned} onChange={(event) => setAligned(event.target.checked)} /> 主端与手机网页、PWA 已分别验收
        </label>
        <button
          className={button}
          disabled={!aligned}
          onClick={() =>
            run(async () => {
              requireValid(aligned, '须确认各端状态后才能退出')
              const journal = loadJournal()
              requireValid(journal, '尚未迁移时，请使用取消暂停入口')
              {
                requireDevice()
                const target = parseTarget(destination)
                requireValid(
                  journal.phase === 'verified' &&
                    journal.base &&
                    journal.publishedHead &&
                    canonical(target) === canonical(journal.base.target),
                  '迁移退出需要已核验的固定目标和版本',
                )
                const remote = await connectRemote(target).read()
                requireValid(remote.version.head === journal.publishedHead, '远端版本已变化，继续保持暂停')
                const local = await withDatabase(capture)
                const snapshot = await restoreCloud(remote.payload)
                requireValid(
                  sameLearningRows(local.rows, snapshot.rows) && canonical(local) === canonical(mapSnapshot(local)),
                  '当前设备仍未对齐',
                )
                await assertExclusiveMigrationPage()
              }
              releaseMigration(pause, clearVerifiedJournal)
              return '已退出迁移模式。'
            })
          }
        >
          退出暂停模式
        </button>
        <button
          className={button}
          onClick={() =>
            run(
              async () => {
                requireValid(paused, '请先确认旧页面已关闭、各端写入均已结束且结果明确')
                await cancelUnstartedPause(pause)
                return '已取消此次暂停。'
              },
              false,
              true,
            )
          }
        >
          取消未开始的暂停
        </button>
      </fieldset>
    </main>
  )
}
