// 音源中心入口：首启向导触发 + 清单获取 + 安装动作
import { InteractionManager } from 'react-native'

import {
  getApiSourceMirrorStats,
  getUserApiList,
  isApiSourceInitDone,
  saveApiSourceMeta,
  saveApiSourceMirrorStats,
  addUserApi,
} from '@/utils/data'
import { httpFetch } from '@/utils/request'
import { log } from '@/utils/log'
import { setUserApiList } from '@/core/userApi'
import { setApiSource } from '@/core/apiSource'
import settingState from '@/store/setting/state'
import { showApiSourceModal } from '@/navigation/utils'

import { BUILTIN_MANIFEST, mergeManifest, findManifestItem, type RemoteManifest } from './manifest'
import { buildMirrorPool } from './mirrors'
import { fetchRemoteManifest, installFromManifest, type InstallerDeps } from './installer'
import { type ApiSourceManifestItem, type ApiSourceMeta, type MirrorEntry, type MirrorStats } from './types'

export * from './types'
export { BUILTIN_MANIFEST, getDefaultKey, splitVisible } from './manifest'

/** 远端清单内存缓存，避免每次开弹窗都去拉一次 */
let cachedManifest: ApiSourceManifestItem[] | null = null

const fetchText = async(url: string): Promise<string> => {
  // 音源脚本最大的有 600KB+，车机 4G 下 8s 根本拉不完，超时后只会被判成「镜像不可用」
  const resp = await httpFetch(url, { method: 'get', timeout: 20000 }).promise
  if (resp.statusCode < 200 || resp.statusCode >= 300) throw new Error(`HTTP ${resp.statusCode}`)
  // fetchData 会把 JSON 响应体自动 parse 成对象（拉远端清单时会命中），这里统一转回字符串
  return typeof resp.body == 'string' ? resp.body : JSON.stringify(resp.body)
}

let statsCache: MirrorStats = {}
const createDeps = (onMirrorTry?: InstallerDeps['onMirrorTry'], onError?: InstallerDeps['onError']): InstallerDeps => ({
  fetchText,
  getStats: () => statsCache,
  saveStats: (stats) => {
    statsCache = stats
    void saveApiSourceMirrorStats(stats)
  },
  importScript: async(script) => {
    const info = await addUserApi(script)
    setUserApiList(await getUserApiList())
    return { id: info.id }
  },
  saveMeta: async(meta: ApiSourceMeta) => {
    await saveApiSourceMeta(meta)
  },
  onMirrorTry,
  onError,
})

/** 当前镜像池：默认池 + 设置里的自定义前缀 */
export const getMirrorPool = (): MirrorEntry[] => {
  return buildMirrorPool(settingState.setting['common.apiSourceMirrorCustom'])
}

/** 清单：内置打底，远端能拉就覆盖（拉不到不报错，静默用内置） */
export const getApiSourceManifest = async(forceRemote = false): Promise<ApiSourceManifestItem[]> => {
  if (cachedManifest && !forceRemote) return cachedManifest
  statsCache = await getApiSourceMirrorStats()
  let remote: RemoteManifest = { sources: [], removed: [] }
  try {
    remote = await fetchRemoteManifest(getMirrorPool(), createDeps())
  } catch (err: any) {
    log.warn('api source manifest fetch failed: ' + (err?.message ?? err))
  }
  const merged = mergeManifest(BUILTIN_MANIFEST, remote.sources, remote.removed)
  // eslint-disable-next-line require-atomic-updates -- 并发调用只会得到同样的内置打底结果，后者覆盖无害
  cachedManifest = merged
  return merged
}

export interface InstallActionOptions {
  onMirrorTry?: (mirror: MirrorEntry, index: number) => void
  /** 每次镜像失败都会回调，UI 可用它显示真实原因（404 / 超时 / 脚本不合法） */
  onError?: (err: Error) => void
}

/** 安装清单里的某个音源并切换过去；失败返回 null（不抛） */
export const installManifestSource = async(
  key: string,
  options: InstallActionOptions = {},
): Promise<ApiSourceMeta | null> => {
  const list = await getApiSourceManifest()
  const item = findManifestItem(list, key)
  if (!item) return null
  statsCache = await getApiSourceMirrorStats()
  const errorHandler = options.onError
    ? (err: Error) => { options.onError!(err) }
    : undefined
  const result = await installFromManifest(item, getMirrorPool(), createDeps(options.onMirrorTry, errorHandler))
  if (!result) return null
  setApiSource(result.info.id)
  return result.meta
}

/**
 * 首启向导：只在「开了开关 + 一个自定义源都没装 + 没弹过」时弹一次。
 * 故意不 await，也不占 init 主链路——车机冷启动不能被一次网络请求拖住。
 * 由首页 push 时调用（协议弹窗在前，保证不会被压在下面）
 */
export const maybeShowApiSourceWizard = async() => {
  if (!settingState.setting['common.apiSourceAutoInit']) return
  try {
    const [installed, done] = await Promise.all([getUserApiList(), isApiSourceInitDone()])
    if (installed.length || done) return
    // 等首帧渲染完再弹，避免和启动动画抢帧
    void InteractionManager.runAfterInteractions(() => {
      showApiSourceModal()
    })
  } catch (err: any) {
    log.error('api source wizard failed: ' + (err?.message ?? err))
  }
}
