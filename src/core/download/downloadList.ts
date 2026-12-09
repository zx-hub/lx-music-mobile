import playerActions from '@/store/player/action'
import { getDownloadTasks } from '@/core/music/downloader'
import { readMusicDownloadDirectory } from '@/utils/fs'

/**
 * 已下载歌曲的播放队列。
 *
 * 磁盘上的下载文件本身就是本地歌曲，因此这里构建 LX.Music.MusicInfoLocal，
 * 让播放链路直接复用“本地歌曲”分支（core/music/local.ts），不再走在线取链。
 * 该数组会作为 LIST_IDS.DOWNLOAD 的队列被 core/player/playInfo.ts 的 getList 使用。
 */

const AUDIO_EXT_RXP = /\.(mp3|flac|m4a|aac|ogg|wav|ape)$/i
const NAME_SEPARATOR = ' - '
const MAX_LYRIC_NAME_LENGTH = 120

export interface DownloadListEntry {
  /** 磁盘绝对路径，同时作为 musicInfo.id */
  path: string
  fileName: string
  size: number
  /** 关联的下载任务 id，目录扫描补进来的文件为 null */
  taskId: string | null
  musicInfo: LX.Music.MusicInfoLocal
}

/**
 * 从下载文件名反推歌名 / 歌手。
 * 默认命名模板是「歌名 - 歌手」，因此按最后一个 " - " 切分；
 * 解析不出来时整串当歌名，歌手留空，不影响播放。
 */
export const parseDownloadFileName = (fileName: string): { name: string, singer: string, ext: string } => {
  const ext = fileName.match(AUDIO_EXT_RXP)?.[1]?.toLowerCase() ?? ''
  const baseName = (ext ? fileName.slice(0, fileName.length - ext.length - 1) : fileName).trim()
  const index = baseName.lastIndexOf(NAME_SEPARATOR)
  if (index > 0) {
    const name = baseName.slice(0, index).trim()
    const singer = baseName.slice(index + NAME_SEPARATOR.length).trim()
    if (name) return { name: name.slice(0, MAX_LYRIC_NAME_LENGTH), singer, ext }
  }
  return {
    name: (baseName || '未知歌曲').slice(0, MAX_LYRIC_NAME_LENGTH),
    singer: '',
    ext,
  }
}

/**
 * 构建单个下载项的本地歌曲信息，非音频文件返回 null
 */
export const buildDownloadMusicInfo = (path: string, fileName: string, name?: string, singer?: string): LX.Music.MusicInfoLocal | null => {
  const parsed = parseDownloadFileName(fileName)
  if (!parsed.ext) return null

  const musicName = name?.trim() ?? ''
  const musicSinger = singer?.trim() ?? ''

  return {
    id: path,
    name: musicName.length ? musicName : parsed.name,
    singer: musicSinger.length ? musicSinger : parsed.singer,
    source: 'local',
    interval: null,
    meta: {
      albumName: '',
      filePath: path,
      songId: path,
      picUrl: '',
      ext: parsed.ext,
    },
  }
}

/**
 * 合成当前下载队列：优先下载任务记录（能拿到原始歌名与歌手），
 * 再补齐只在目录里存在、没有任务记录的文件。
 */
export const buildDownloadEntries = async(): Promise<DownloadListEntry[]> => {
  const entries = new Map<string, DownloadListEntry>()

  const files = await readMusicDownloadDirectory().catch(() => [])
  for (const file of files) {
    if (!file.isFile) continue
    const musicInfo = buildDownloadMusicInfo(file.path, file.name)
    if (!musicInfo) continue
    entries.set(file.path, {
      path: file.path,
      fileName: file.name,
      size: file.size,
      taskId: null,
      musicInfo,
    })
  }

  for (const task of getDownloadTasks()) {
    if (task.status != 'completed' || !task.filePath) continue
    const fallbackFileName = task.filePath.split(/\/|\\/).at(-1) ?? ''
    const fileName = task.fileName.length ? task.fileName : fallbackFileName
    const musicInfo = buildDownloadMusicInfo(task.filePath, fileName, task.musicInfo.name, task.musicInfo.singer)
    if (!musicInfo) continue
    entries.set(task.filePath, {
      path: task.filePath,
      fileName,
      size: task.total > 0 ? task.total : (entries.get(task.filePath)?.size ?? 0),
      taskId: task.id,
      musicInfo,
    })
  }

  return Array.from(entries.values())
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null
let refreshing: Promise<void> | null = null
let lastSignature = ''

// 已下载索引：歌名 + 歌手 -> 命中集合，供在线列表行内展示「已下载」置灰状态
const downloadedKeys = new Set<string>()
const normalizeDownloadKey = (name: string, singer: string) => `${(name || '').trim()}|${(singer || '').trim()}`.toLowerCase()

/**
 * 判断某首歌是否已经下载过（按「歌名 + 歌手」匹配，忽略大小写与首尾空格）
 */
export const isMusicDownloaded = (musicInfo: { name: string, singer?: string }) => {
  return downloadedKeys.has(normalizeDownloadKey(musicInfo.name, musicInfo.singer ?? ''))
}

const rebuildDownloadedKeys = (entries: DownloadListEntry[]) => {
  downloadedKeys.clear()
  for (const entry of entries) downloadedKeys.add(normalizeDownloadKey(entry.musicInfo.name, entry.musicInfo.singer))
}

const applyDownloadList = async() => {
  const entries = await buildDownloadEntries()
  rebuildDownloadedKeys(entries)
  const signature = entries.map(entry => entry.path).join('\n')
  if (signature == lastSignature) return
  lastSignature = signature
  playerActions.setDownloadList(entries.map(entry => entry.musicInfo))
}

/**
 * 立即重建下载队列
 */
export const refreshDownloadList = async(): Promise<void> => {
  if (refreshing) return refreshing
  refreshing = applyDownloadList()
    .catch((err: unknown) => {
      console.warn('refresh download list failed', err)
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

/**
 * 下载任务每 500ms 会推一次进度事件，这里做防抖，只在安静下来后扫一次目录
 */
export const scheduleRefreshDownloadList = (delay = 800) => {
  if (refreshTimer) clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    refreshTimer = null
    void refreshDownloadList()
  }, delay)
}

export const initDownloadList = () => {
  global.app_event.on('downloadListUpdate', () => {
    scheduleRefreshDownloadList()
  })
  void refreshDownloadList()
}
