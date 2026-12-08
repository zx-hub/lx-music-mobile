// 音源清单：内置一份兜底清单（离线可用），远端清单只做覆盖/新增
// 数据来源：https://github.com/pdone/lx-music-source
import { type ApiSourceManifestItem } from './types'

export const DEFAULT_REPO = 'pdone/lx-music-source'

/** 内置清单：README 里维护的 19 个音源，priority 即展示顺序 */
export const BUILTIN_MANIFEST: ApiSourceManifestItem[] = [
  { key: 'changqing', name: '长青SVIP音源', repo: DEFAULT_REPO, path: 'changqing/latest.js', priority: 10, tags: ['SVIP'] },
  { key: 'feichangdao', name: '非常刀', repo: DEFAULT_REPO, path: 'feichangdao/latest.js', priority: 20 },
  { key: 'fish', name: 'fish_music', repo: DEFAULT_REPO, path: 'fish/latest.js', priority: 30 },
  { key: 'flower', name: 'Flower', repo: DEFAULT_REPO, path: 'flower/latest.js', priority: 40 },
  { key: 'grass', name: 'Grass', repo: DEFAULT_REPO, path: 'grass/latest.js', priority: 50 },
  { key: 'helloworld', name: 'HelloWorld', repo: DEFAULT_REPO, path: 'helloworld/latest.js', priority: 60 },
  { key: 'huanyin', name: '幻音', repo: DEFAULT_REPO, path: 'huanyin/latest.js', priority: 70 },
  { key: 'huibq', name: 'Huibq', repo: DEFAULT_REPO, path: 'huibq/latest.js', priority: 80 },
  { key: 'hyw', name: 'HYWmusic', repo: DEFAULT_REPO, path: 'hyw/latest.js', priority: 90, tags: ['公益'] },
  { key: 'ikun', name: 'ikun', repo: DEFAULT_REPO, path: 'ikun/latest.js', priority: 100, hidden: true },
  { key: 'jiexiang', name: 'JieXiang', repo: DEFAULT_REPO, path: 'jiexiang/latest.js', priority: 110 },
  { key: 'juhe', name: 'JuheApi', repo: DEFAULT_REPO, path: 'juhe/latest.js', priority: 120, tags: ['聚合'] },
  { key: 'qdy', name: 'QDY', repo: DEFAULT_REPO, path: 'qdy/latest.js', priority: 130 },
  { key: 'qingliang', name: '轻量音源', repo: DEFAULT_REPO, path: 'qingliang/latest.js', priority: 140, tags: ['聚合', '多平台并行'] },
  { key: 'sixyin', name: 'SixYin', repo: DEFAULT_REPO, path: 'sixyin/latest.js', priority: 150, hidden: true },
  { key: 'suyin', name: '溯音', repo: DEFAULT_REPO, path: 'suyin/latest.js', priority: 160 },
  { key: 'xinghai', name: '星海音乐源', repo: DEFAULT_REPO, path: 'xinghai/latest.js', priority: 170 },
  { key: 'xinglan', name: '星澜聚合音源', repo: DEFAULT_REPO, path: 'xinglan/latest.js', priority: 180, tags: ['聚合'] },
  { key: 'yuningxi', name: '玉宁熙Pro', repo: DEFAULT_REPO, path: 'yuningxi/latest.js', priority: 190, hidden: true },
]

/** 远端清单地址（本仓库，可用镜像前缀替换，见 mirrors.ts） */
export const REMOTE_MANIFEST_REPO = 'zx-hub/lx-music-mobile'
export const REMOTE_MANIFEST_PATH = 'assets/api-source-manifest.json'

export const sortManifest = (list: ApiSourceManifestItem[]): ApiSourceManifestItem[] => {
  return [...list].sort((a, b) => a.priority - b.priority)
}

const isValidItem = (item: unknown): item is ApiSourceManifestItem => {
  if (!item || typeof item !== 'object') return false
  const obj = item as Record<string, unknown>
  return typeof obj.key === 'string' && obj.key.length > 0 &&
    typeof obj.path === 'string' && obj.path.length > 0 &&
    !/[\\?#]/.test(obj.path)
}

/** 校验远端清单：只接受形如 [{key,name,path,priority}] 的数组，脏数据整条丢弃 */
export const sanitizeRemoteManifest = (raw: unknown): ApiSourceManifestItem[] => {
  if (!Array.isArray(raw)) return []
  const list: ApiSourceManifestItem[] = []
  for (const item of raw) {
    if (!isValidItem(item)) continue
    list.push({
      key: item.key,
      name: typeof item.name === 'string' && item.name ? item.name : item.key,
      repo: typeof item.repo === 'string' && item.repo.includes('/') ? item.repo : DEFAULT_REPO,
      path: String(item.path).replace(/^\/+/, ''),
      priority: Number.isFinite(item.priority) ? Number(item.priority) : 999,
      tags: Array.isArray(item.tags) ? item.tags.filter((t: any) => typeof t === 'string') : undefined,
      hidden: item.hidden === true,
    })
  }
  return list
}

/**
 * 合并清单：远端同 key 覆盖内置（允许远端改 url / 下架 hidden），
 * 远端新增的追加在后面，内置独有的一律保留 —— 远端挂了也不能少源
 */
export const mergeManifest = (
  builtin: ApiSourceManifestItem[],
  remote: ApiSourceManifestItem[],
): ApiSourceManifestItem[] => {
  const remoteMap = new Map(remote.map(item => [item.key, item]))
  const merged: ApiSourceManifestItem[] = []
  const used = new Set<string>()
  for (const item of builtin) {
    const override = remoteMap.get(item.key)
    if (override) {
      merged.push({ ...item, ...override })
      used.add(item.key)
    } else {
      merged.push(item)
    }
  }
  for (const item of remote) {
    if (used.has(item.key)) continue
    merged.push(item)
  }
  return sortManifest(merged)
}

export const findManifestItem = (list: ApiSourceManifestItem[], key: string) => {
  return list.find(item => item.key === key)
}

/** 默认预选项：priority 最小且未隐藏 */
export const getDefaultKey = (list: ApiSourceManifestItem[]): string => {
  const visible = sortManifest(list).filter(item => !item.hidden)
  return visible[0]?.key ?? ''
}

/** 音源页可见条目：先可见，再隐藏 */
export const splitVisible = (list: ApiSourceManifestItem[]) => {
  const sorted = sortManifest(list)
  return {
    visible: sorted.filter(item => !item.hidden),
    hidden: sorted.filter(item => item.hidden === true),
  }
}
