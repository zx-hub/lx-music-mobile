// 安装器：拉脚本 → 校验 → 导入 → 写元信息，全程带镜像轮换与结果记账
// 网络与存储都通过 deps 注入，模块本身不做 IO，便于单测
import { buildRawUrl, MAX_MIRROR_TRY, markResult, rankMirrors, isInBackoff } from './mirrors'
import { REMOTE_MANIFEST_PATH, REMOTE_MANIFEST_REPO, sanitizeRemoteManifest, type RemoteManifest } from './manifest'
import { type ApiSourceManifestItem, type ApiSourceMeta, type FetchedScript, type MirrorEntry, type MirrorStats } from './types'

export const SCRIPT_HEAD_RXP = /^\/\*[\S\s]+?\*\//
/**
 * 混淆脚本取 lx 的方式不止一种：`globalThis.lx`、`globalThis['lx']`，以及把字符转义掉的
 * `globalThis['\x6c\x78']`（野花、野草这两个源就是这么写的）。
 * 只认点号会把它们判成非法，进而误判所有镜像都失败。
 */
export const LX_REF_RXP = /(?:globalThis|window|self|global)\s*(?:\.\s*lx\b|\[\s*['"]lx['"]\s*\])/
/** 把 '\x6c\x78' / '\u006c\u0078' 这类转义还原成 lx，再交给上面那条正则 */
export const unescapeLxRef = (text: string) => text
  .replace(/\\x6[cC]\\x78/g, 'lx')
  .replace(/\\u006[cC]\\u0078/g, 'lx')
/** 与在线导入上限保持一致（ScriptImportOnline 里是 9_000_000） */
export const MAX_SCRIPT_SIZE = 9_000_000
const HTML_RXP = /<html|<!doctype/i

/**
 * 校验拿到的确实是 LX 自定义源脚本。
 * 必须做，否则镜像返回的 404 HTML 会被当脚本存进库，用户只会看到"初始化失败"而不知道原因
 */
export const validateScript = (text?: string | null): boolean => {
  if (typeof text != 'string' || text.length == 0) return false
  if (text.length > MAX_SCRIPT_SIZE) return false
  if (!SCRIPT_HEAD_RXP.test(text)) return false
  // GitHub 对不存在的文件也返回 200 页面（纯文本 "404: Not Found"），HTML 错误页同理
  if (HTML_RXP.test(text)) return false
  return LX_REF_RXP.test(text) || LX_REF_RXP.test(unescapeLxRef(text))
}

const pickHeadField = (text: string, field: string) => {
  const rxp = new RegExp(`^\\s*\\*\\s*@${field}\\s+(.+)$`, 'm')
  return rxp.exec(text)?.[1]?.trim() ?? ''
}

export const parseScriptName = (text: string) => pickHeadField(text, 'name')
export const parseScriptVersion = (text: string) => pickHeadField(text, 'version')

export interface InstallerDeps {
  /** 拉取文本，超时由调用方控制 */
  fetchText: (url: string) => Promise<string>
  getStats: () => MirrorStats
  saveStats: (stats: MirrorStats) => void | Promise<void>
  /** 导入脚本，返回新条目 id（生产环境是 addUserApi） */
  importScript: (script: string) => Promise<{ id: string }>
  saveMeta: (meta: ApiSourceMeta) => void | Promise<void>
  now?: () => number
  /** 每次尝试一个镜像前回调，用于 UI 显示「下载中（镜像 1/3）」 */
  onMirrorTry?: (mirror: MirrorEntry, index: number) => void
  /** 每次失败回调，用于把「404 / 超时 / 脚本不合法」透给 UI，而不是只报一句初始化失败 */
  onError?: (err: Error, mirror: MirrorEntry) => void
}

/**
 * 按镜像优先级依次尝试，最多 MAX_MIRROR_TRY 个。
 * 所有镜像都在退避里时也不直接放弃——仍然按排序试，避免"全网刚恢复但记着仇"
 */
export const fetchScript = async(
  item: Pick<ApiSourceManifestItem, 'repo' | 'path'>,
  mirrors: MirrorEntry[],
  deps: InstallerDeps,
): Promise<FetchedScript | null> => {
  const now = deps.now ?? Date.now
  let stats = deps.getStats()
  const ranked = rankMirrors(mirrors, stats, now())
  // 未退避的优先，但保证池子里至少有一个候选
  const available = ranked.filter(mirror => !isInBackoff(stats, mirror.id, now()))
  const pool = available.length ? available : ranked

  let result: FetchedScript | null = null
  let tried = 0
  for (const mirror of pool) {
    if (tried >= MAX_MIRROR_TRY) break
    tried += 1
    deps.onMirrorTry?.(mirror, tried)
    const startedAt = now()
    try {
      const text = await deps.fetchText(buildRawUrl(mirror, item.repo, item.path))
      if (!validateScript(text)) throw new Error(/^\s*404/.test(text) ? 'source removed' : 'invalid script')
      stats = markResult(stats, mirror.id, true, now() - startedAt, now())
      result = { text, mirrorId: mirror.id }
      break
    } catch (err: any) {
      deps.onError?.(err instanceof Error ? err : new Error(String(err)), mirror)
      stats = markResult(stats, mirror.id, false, 0, now())
    }
  }
  await deps.saveStats(stats)
  return result
}

/** 拉远端清单，失败返回空（调用方退回内置清单） */
export const fetchRemoteManifest = async(
  mirrors: MirrorEntry[],
  deps: InstallerDeps,
): Promise<RemoteManifest> => {
  const now = deps.now ?? Date.now
  let stats = deps.getStats()
  const ranked = rankMirrors(mirrors, stats, now())
  const available = ranked.filter(mirror => !isInBackoff(stats, mirror.id, now()))
  const pool = available.length ? available : ranked

  let tried = 0
  for (const mirror of pool) {
    if (tried >= MAX_MIRROR_TRY) break
    tried += 1
    const startedAt = now()
    try {
      const text = await deps.fetchText(buildRawUrl(mirror, REMOTE_MANIFEST_REPO, REMOTE_MANIFEST_PATH, 'master'))
      const parsed = JSON.parse(text) as unknown
      stats = markResult(stats, mirror.id, true, now() - startedAt, now())
      await deps.saveStats(stats)
      return sanitizeRemoteManifest(parsed)
    } catch {
      stats = markResult(stats, mirror.id, false, 0, now())
    }
  }
  await deps.saveStats(stats)
  return { sources: [], removed: [] }
}

export interface InstallResult {
  info: { id: string }
  meta: ApiSourceMeta
}

/** 从清单装一个音源；失败返回 null，不抛异常（首启不允许被音源搞崩） */
export const installFromManifest = async(
  item: ApiSourceManifestItem,
  mirrors: MirrorEntry[],
  deps: InstallerDeps,
): Promise<InstallResult | null> => {
  const fetched = await fetchScript(item, mirrors, deps)
  if (!fetched) return null
  try {
    const info = await deps.importScript(fetched.text)
    const meta: ApiSourceMeta = {
      id: info.id,
      sourceKey: item.key,
      repo: item.repo,
      path: item.path,
      mirrorUsed: fetched.mirrorId,
      installedAt: (deps.now ?? Date.now)(),
      scriptVersion: parseScriptVersion(fetched.text),
    }
    await deps.saveMeta(meta)
    return { info, meta }
  } catch {
    return null
  }
}
