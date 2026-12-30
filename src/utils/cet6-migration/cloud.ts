import { requireValid, takePreferences, testRestore } from './data'
import { loadCloudSyncConfig } from '@/utils/cloud-sync/storage'
import type { CloudBackupPayload } from '@/utils/cloud-sync/types'
import { gzip, ungzip } from 'pako'

export type Target = { owner: string; repo: string; branch: string; path: string }
export type RemoteVersion = { head: string; blob: string }
type Request = (path: string, init?: RequestInit) => Promise<unknown>

export function parseTarget(value: string): Target {
  const [repository, branch, path, extra] = value.trim().split(/\s+/)
  const [owner, repo, additional] = (repository ?? '').split('/')
  requireValid(
    !extra &&
      !additional &&
      /^[\w-]+$/.test(owner ?? '') &&
      /^[\w.-]+$/.test(repo ?? '') &&
      branch &&
      /^[-\w./]+$/.test(branch) &&
      path &&
      path.split('/').every((part) => /^[-\w.]+$/.test(part) && part !== '.' && part !== '..'),
    '需要准确填写 仓库所有者/仓库 分支 备份文件路径',
  )
  return { owner, repo, branch, path }
}

export function validCommit(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
}

export function decodeCloudBytes(bytes: Uint8Array): CloudBackupPayload {
  const payload = JSON.parse(ungzip(bytes, { to: 'string' })) as CloudBackupPayload
  requireValid(
    payload?.format === 'qwerty-learner-cloud-backup' &&
      payload.version === 1 &&
      typeof payload.exportedAt === 'number' &&
      Number.isFinite(payload.exportedAt) &&
      typeof payload.deviceTag === 'string' &&
      payload.database &&
      payload.config &&
      !Array.isArray(payload.config) &&
      typeof payload.config === 'object',
    '私有云快照封套不受支持',
  )
  return payload
}

export function restoreCloud(payload: CloudBackupPayload) {
  const preferences = takePreferences((key) => {
    if (!Object.prototype.hasOwnProperty.call(payload.config, key)) return null
    const value = payload.config[key]
    requireValid(typeof value === 'string', '备份偏好格式无效')
    return value
  })
  return testRestore(payload.database, preferences)
}

export function packCloud(payload: CloudBackupPayload): string {
  const bytes = gzip(JSON.stringify(payload))
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + 8192)))
  return btoa(binary)
}

export function makeRemote(target: Target, request: Request) {
  const repository = '/repos/' + [target.owner, target.repo].map(encodeURIComponent).join('/')
  const contents = repository + '/contents/' + target.path.split('/').map(encodeURIComponent).join('/')

  async function read() {
    const identity = (await request('/user')) as { login?: string }
    requireValid(identity.login?.toLowerCase() === target.owner.toLowerCase(), '当前授权账号与私有备份所有者不匹配')
    const info = (await request(repository)) as { full_name?: string; private?: boolean; default_branch?: string }
    requireValid(
      info.private === true &&
        info.full_name?.toLowerCase() === (target.owner + '/' + target.repo).toLowerCase() &&
        info.default_branch === target.branch,
      '私有仓库或默认分支不匹配',
    )
    const head = ((await request(repository + '/commits/' + encodeURIComponent(target.branch))) as { sha?: string }).sha
    requireValid(validCommit(head), '无法确定远端分支版本')
    const file = (await request(contents + '?ref=' + head)) as {
      sha?: string
      encoding?: string
      content?: string
      path?: string
      type?: string
    }
    requireValid(
      file.type === 'file' &&
        file.path === target.path &&
        file.encoding === 'base64' &&
        typeof file.content === 'string' &&
        validCommit(file.sha),
      '固定版本没有有效快照文件',
    )
    const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, '')), (char) => char.charCodeAt(0))
    return { version: { head, blob: file.sha }, payload: decodeCloudBytes(bytes), bytes }
  }

  async function publish(version: RemoteVersion, content: string, operation: string) {
    requireValid(validCommit(version.head) && validCommit(version.blob), '缺少已核验的远端版本')
    const query = 'mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}'
    const input = {
      branch: { repositoryNameWithOwner: target.owner + '/' + target.repo, branchName: target.branch },
      expectedHeadOid: version.head,
      fileChanges: { additions: [{ path: target.path, contents: content }] },
      message: { headline: 'Migrate CET-6 learning records', body: operation },
    }
    const result = (await request('/graphql', { method: 'POST', body: JSON.stringify({ query, variables: { input } }) })) as {
      errors?: unknown
      data?: { createCommitOnBranch?: { commit?: { oid?: string } } }
    }
    const commit = result.data?.createCommitOnBranch?.commit?.oid
    requireValid(!result.errors && validCommit(commit), '单次条件写未确认，请只读核验')
    return commit
  }

  return { read, publish }
}

export function connectRemote(target: Target) {
  const config = loadCloudSyncConfig()
  requireValid(
    config.owner.toLowerCase() === target.owner.toLowerCase() &&
      config.repo.toLowerCase() === target.repo.toLowerCase() &&
      config.path === target.path &&
      config.token.length > 0,
    '目标与当前容器的已保存同步配置不一致',
  )
  requireValid(!config.enabled || (!config.autoDownload && !config.autoUpload), '当前容器的自动同步仍启用')
  return makeRemote(target, async (path, init) => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 25000)
    try {
      const response = await fetch('https://api.github.com' + path, {
        ...init,
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      })
      if (!response.ok) throw new Error('远端请求未通过（HTTP ' + response.status + '）')
      return await response.json()
    } catch {
      throw new Error(init?.method === 'POST' ? '单次写入结果未确认，请只读核验，不要重新提交' : '远端只读核验失败')
    } finally {
      window.clearTimeout(timer)
    }
  })
}
