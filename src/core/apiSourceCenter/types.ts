// 音源中心（apiSourceCenter）公共类型
// 只描述"清单 / 元信息 / 镜像 / 健康"四类数据，不引用 RN 运行时，方便单测

/** manifest 里的一条音源定义 */
export interface ApiSourceManifestItem {
  /** 稳定标识，与仓库目录名一致，如 'changqing' */
  key: string
  /** 展示名 */
  name: string
  /** GitHub 仓库，如 'pdone/lx-music-source' */
  repo: string
  /** 仓库内的脚本路径，如 'changqing/latest.js' */
  path: string
  /** 越小越优先，用于预选与 fallback 排序 */
  priority: number
  /** 标签，如 ['聚合'] */
  tags?: string[]
  /** 只在音源页底部折叠区显示 */
  hidden?: boolean
}

/** 已安装音源的扩展元信息，单独存储，不污染 LX.UserApi.UserApiInfo */
export interface ApiSourceMeta {
  /** 对应 UserApiInfo.id */
  id: string
  /** 来自 manifest 时才有 */
  sourceKey?: string
  repo?: string
  path?: string
  /** 安装时命中的镜像 id */
  mirrorUsed?: string
  installedAt: number
  /** 安装时从脚本头解析出的版本，用于更新比对 */
  scriptVersion?: string
}

/** 镜像（加速站）定义 */
export interface MirrorEntry {
  id: string
  name: string
  /** 前缀，直连是 'https://'，加速站形如 'https://gh-proxy.org/' */
  prefix: string
}

/** 单个镜像的历史统计 */
export interface MirrorStat {
  success: number
  fail: number
  /** 连续失败次数，达阈值进入退避 */
  consecutiveFail: number
  /** 最近一次成功耗时（ms），0 表示未知 */
  latency: number
  /** 退避截止时间戳，0 表示未退避 */
  backoffUntil: number
}

export type MirrorStats = Record<string, MirrorStat>

/** 一次成功取到脚本的结果 */
export interface FetchedScript {
  text: string
  mirrorId: string
}

export type ApiSourceHealthState = 'ok' | 'degraded' | 'dead' | 'unknown'
export type ApiSourceHealthLayer = 'manifest' | 'load' | 'chain'

export interface ApiSourceHealth {
  id: string
  state: ApiSourceHealthState
  layer: ApiSourceHealthLayer
  latency?: number
  checkedAt: number
  detail?: string
}
