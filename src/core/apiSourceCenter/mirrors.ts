// 镜像池：负责把「仓库路径」拼成可下载的 URL，并按历史成功率/延迟排序
// 这里只做纯计算，不发起网络请求（网络在 installer.ts），方便单测
import { type MirrorEntry, type MirrorStat, type MirrorStats } from './types'

/** 默认镜像池。prefix 直接拼在 'raw.githubusercontent.com/...' 前面 */
export const DEFAULT_MIRRORS: MirrorEntry[] = [
  { id: 'direct', name: 'GitHub 直连', prefix: 'https://' },
  { id: 'ghproxy', name: 'gh-proxy', prefix: 'https://gh-proxy.org/' },
  { id: 'llkk', name: 'llkk', prefix: 'https://gh.llkk.cc/' },
  { id: 'moeyy', name: 'moeyy', prefix: 'https://github.moeyy.xyz/' },
  { id: 'ghproxycn', name: 'ghproxy.cn', prefix: 'https://ghproxy.cn/' },
  { id: 'api9', name: 'gh.api.99988866', prefix: 'https://gh.api.99988866.xyz/' },
  { id: 'ghpci', name: 'ghp.ci', prefix: 'https://ghp.ci/' },
  { id: 'ghproxynet', name: 'ghproxy.net', prefix: 'https://ghproxy.net/' },
]

/** 连续失败多少次进入退避 */
export const BACKOFF_THRESHOLD = 3
/** 退避时长 */
export const BACKOFF_DURATION = 30 * 60 * 1000
/** 单次安装最多尝试几个镜像 */
export const MAX_MIRROR_TRY = 3

export const emptyStat = (): MirrorStat => ({
  success: 0,
  fail: 0,
  consecutiveFail: 0,
  latency: 0,
  backoffUntil: 0,
})

export const buildRawUrl = (mirror: MirrorEntry, repo: string, path: string, branch = 'main') => {
  return `${mirror.prefix}raw.githubusercontent.com/${repo}/${branch}/${path.replace(/^\/+/, '')}`
}

export const isInBackoff = (stats: MirrorStats, id: string, now: number) => {
  return (stats[id]?.backoffUntil ?? 0) > now
}

/**
 * 排序：不在退避里的优先；再看连续失败少的、最近延迟低的、从未用过的排在有成功记录的后面
 * 这样第一次安装会先打直连（延迟未知，但最"干净"），失败后自然滑到加速站
 */
export const rankMirrors = (mirrors: MirrorEntry[], stats: MirrorStats, now: number): MirrorEntry[] => {
  const score = (mirror: MirrorEntry) => {
    const stat = stats[mirror.id]
    if (!stat) return { backoff: 0, fail: 0, latency: 0, used: 0 }
    return {
      backoff: stat.backoffUntil > now ? 1 : 0,
      fail: stat.consecutiveFail,
      latency: stat.latency || 0,
      used: stat.success > 0 ? 1 : 0,
    }
  }
  return [...mirrors].sort((a, b) => {
    const sa = score(a)
    const sb = score(b)
    if (sa.backoff != sb.backoff) return sa.backoff - sb.backoff
    if (sa.fail != sb.fail) return sa.fail - sb.fail
    // 有成功记录的按延迟升序（0 视为未测，排在有记录之后）
    if (sa.used != sb.used) return sb.used - sa.used
    if (sa.used == 1 && sa.latency != sb.latency) return sa.latency - sb.latency
    return 0
  })
}

/** 记录一次结果，返回新的 stats（不原地改，便于测试与持久化比对） */
export const markResult = (
  stats: MirrorStats,
  id: string,
  ok: boolean,
  latency: number,
  now: number,
): MirrorStats => {
  const prev = stats[id] ?? emptyStat()
  const next: MirrorStat = ok
    ? {
        success: prev.success + 1,
        fail: prev.fail,
        consecutiveFail: 0,
        latency: latency > 0 ? latency : prev.latency,
        backoffUntil: 0,
      }
    : {
        success: prev.success,
        fail: prev.fail + 1,
        consecutiveFail: prev.consecutiveFail + 1,
        latency: prev.latency,
        backoffUntil: prev.consecutiveFail + 1 >= BACKOFF_THRESHOLD ? now + BACKOFF_DURATION : prev.backoffUntil,
      }
  return { ...stats, [id]: next }
}

/** 解析用户自定义镜像（一行一个前缀），id 用序号，重复前缀去重 */
export const parseCustomMirrors = (text: string): MirrorEntry[] => {
  const list: MirrorEntry[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    let prefix = line.trim()
    if (!prefix) continue
    if (!/^https?:\/\//.test(prefix)) continue
    if (!prefix.endsWith('/')) prefix += '/'
    if (seen.has(prefix)) continue
    seen.add(prefix)
    list.push({ id: `custom_${list.length + 1}`, name: prefix.replace(/^https?:\/\//, '').replace(/\/$/, ''), prefix })
  }
  return list
}

/**
 * 汇总可用镜像：自定义优先，默认池垫后
 * 用户手填的镜像通常是唯一能通的通道（内网/自建加速），单次安装只试 3 个镜像时若排后面就永远轮不到
 */
export const buildMirrorPool = (customText?: string): MirrorEntry[] => {
  if (!customText) return DEFAULT_MIRRORS
  const custom = parseCustomMirrors(customText)
  if (!custom.length) return DEFAULT_MIRRORS
  return [...custom, ...DEFAULT_MIRRORS]
}
