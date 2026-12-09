import { Linking, Platform } from 'react-native'
import {
  getPicUrl,
  getLyricInfo,
} from './online'
import { buildMusicDownloadHeaders, resolveDownloadSelection, resolveFromOtherSource, type DownloadSelection } from './downloadInfo'
import settingState from '@/store/setting/state'
import {
  downloadFile,
  ensureDownloadSubDirectory,
  ensureMusicDownloadDirectory,
  existsMusicDownloadTarget,
  removeMusicDownloadTarget,
  scanMusicDownloadFile,
  stopDownload,
  temporaryDirectoryPath,
} from '@/utils/fs'
import { createDownloadFileName, createDownloadSubdirName } from '@/utils/download'
import { sizeFormate } from '@/utils'
import { confirmDialog, requestStoragePermission, toast } from '@/utils/tools'
import { writeLyric, writePic, writeMetadata } from '@/utils/localMediaMetadata'
import { buildLyrics } from '@/utils/lrcTools'
import listState from '@/store/list/state'
import { LIST_IDS } from '@/config/constant'

const AUDIO_EXT_RXP = /\.([a-zA-Z0-9]{2,5})(?:\?|#|$)/

type DownloadTaskStatus = 'waiting' | 'run' | 'error' | 'completed'

export interface DownloadTaskItem {
  id: string
  musicInfo: LX.Music.MusicInfoOnline
  filePath: string
  fileName: string
  quality: LX.Quality
  ext: string
  status: DownloadTaskStatus
  statusText: string
  progress: number
  downloaded: number
  total: number
  speed: string
  errorMessage: string
}

interface DownloadTaskState extends DownloadTaskItem {
  jobId: number | null
}

const downloadingTasks = new Map<string, Promise<string>>()
const downloadTaskStates = new Map<string, DownloadTaskState>()
const reservedPaths = new Set<string>()

const getDownloadTaskKey = (musicInfo: LX.Music.MusicInfoOnline) => `${musicInfo.source}:${musicInfo.id}`

/**
 * 「按列表名保存到子目录」用：把列表 id 还原成目录名。
 * 从搜索结果下载时没有列表概念，退回默认列表名。
 */
export const getDownloadListName = (listId?: string | null) => {
  if (listId) {
    if (listId == LIST_IDS.LOVE) return listState.loveList.name
    const userList = listState.userList.find(list => list.id == listId)
    if (userList) return userList.name
  }
  return listState.defaultList.name
}

const resolveDownloadDir = async(settings: LX.AppSetting, listId?: string | null) => {
  const downloadDir = await ensureMusicDownloadDirectory(settings['download.savePath'])
  if (!settings['download.isSavePathGroupByListName']) return downloadDir
  const subDirName = createDownloadSubdirName(getDownloadListName(listId))
  if (!subDirName) return downloadDir
  return ensureDownloadSubDirectory(downloadDir, subDirName)
}

const notifyDownloadListUpdate = () => {
  global.app_event.downloadListUpdate()
}

const createTaskState = (musicInfo: LX.Music.MusicInfoOnline): DownloadTaskState => ({
  id: getDownloadTaskKey(musicInfo),
  musicInfo,
  filePath: '',
  fileName: '',
  quality: '128k',
  ext: 'mp3',
  status: 'waiting',
  statusText: global.i18n.t('download_start', { name: musicInfo.name }),
  progress: 0,
  downloaded: 0,
  total: 0,
  speed: '',
  errorMessage: '',
  jobId: null,
})

const updateTaskState = (taskId: string, state: Partial<DownloadTaskState>) => {
  const prev = downloadTaskStates.get(taskId)
  if (!prev) return
  downloadTaskStates.set(taskId, { ...prev, ...state })
  notifyDownloadListUpdate()
}

export const getDownloadTasks = (): DownloadTaskItem[] => {
  return Array.from(downloadTaskStates.values()).map(({ jobId, ...item }) => ({ ...item }))
}

export const isMusicDownloading = (musicInfo: LX.Music.MusicInfoOnline) => {
  return downloadingTasks.has(getDownloadTaskKey(musicInfo))
}

export const removeDownloadTask = async(taskId: string, removeFile = false) => {
  const task = downloadTaskStates.get(taskId)
  if (!task) return
  downloadTaskStates.delete(taskId)
  if (task.jobId !== null && task.status !== 'completed') {
    stopDownload(task.jobId)
  }
  if (removeFile && task.filePath) {
    await removeMusicDownloadTarget(task.filePath).catch(() => {})
  }
  notifyDownloadListUpdate()
}

const parsePicExtByUrl = (url: string) => {
  const ext = url.match(AUDIO_EXT_RXP)?.[1]?.toLowerCase()
  return ext && ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg'
}

const writeDownloadPic = async(filePath: string, musicInfo: LX.Music.MusicInfoOnline, settings: LX.AppSetting) => {
  if (!settings['download.isEmbedPic']) return

  const picUrl = await getPicUrl({
    musicInfo,
    isRefresh: false,
    allowToggleSource: settings['download.isUseOtherSource'],
  })
  if (!picUrl) return

  const picExt = parsePicExtByUrl(picUrl)
  const picPath = `${temporaryDirectoryPath}/download-pic-${Date.now()}-${Math.random().toString(36).slice(2)}.${picExt}`.replace(/\/+/g, '/')
  try {
    const result = await downloadFile(picUrl, picPath).promise
    if (result.statusCode >= 200 && result.statusCode < 300) {
      await writePic(filePath, picPath)
    } else throw new Error(`artwork download failed: ${result.statusCode}`)
  } finally {
    await removeMusicDownloadTarget(picPath).catch(() => {})
  }
}

const writeDownloadLyric = async(filePath: string, musicInfo: LX.Music.MusicInfoOnline, settings: LX.AppSetting) => {
  if (!settings['download.isEmbedLyric']) return

  const lyricInfo = await getLyricInfo({
    musicInfo,
    isRefresh: false,
    allowToggleSource: settings['download.isUseOtherSource'],
  })
  const rawlrcInfo = lyricInfo.rawlrcInfo ?? lyricInfo
  if (!rawlrcInfo.lyric) return

  const lyric = buildLyrics(
    rawlrcInfo,
    settings['download.isEmbedLyricAwlrc'],
    settings['download.isEmbedLyricTranslation'],
    settings['download.isEmbedLyricRoma'],
  )
  if (lyric) await writeLyric(filePath, lyric)
}

const writeDownloadMetadata = async(filePath: string, musicInfo: LX.Music.MusicInfoOnline, settings: LX.AppSetting) => {
  const warnings: string[] = []
  if (!settings['download.writeMetadata'] && !settings['download.isEmbedPic'] && !settings['download.isEmbedLyric']) return warnings

  updateTaskState(getDownloadTaskKey(musicInfo), {
    statusText: global.i18n.t('download_write_metadata'),
  })

  if (settings['download.writeMetadata']) {
    await writeMetadata(filePath, {
      name: musicInfo.name,
      singer: musicInfo.singer,
      albumName: musicInfo.meta.albumName,
    }).catch((err: unknown) => {
      console.warn('write download tags failed', err)
      warnings.push(global.i18n.t('download_tags_failed'))
    })
  }
  await writeDownloadPic(filePath, musicInfo, settings).catch(err => {
    console.warn('write download pic failed', err)
    warnings.push(global.i18n.t('download_artwork_failed'))
  })
  await writeDownloadLyric(filePath, musicInfo, settings).catch(err => {
    console.warn('write download lyric failed', err)
    warnings.push(global.i18n.t('download_lyrics_failed'))
  })
  return warnings
}

const ensureAndroidStorageForPublicDownload = async() => {
  if (Platform.OS !== 'android') return

  const result = await requestStoragePermission()
  if (result === true) return

  if (result === false) {
    toast(global.i18n.t('download_permission_denied'), 'long')
    throw new Error(global.i18n.t('download_permission_denied'))
  }

  const openSettings = await confirmDialog({
    title: global.i18n.t('download_permission_blocked_title'),
    message: global.i18n.t('download_permission_blocked_message'),
    confirmButtonText: global.i18n.t('download_go_settings'),
    cancelButtonText: global.i18n.t('dialog_cancel'),
  })
  if (openSettings) {
    await Linking.openSettings()
  }
  throw new Error(global.i18n.t('download_permission_blocked_message'))
}

/**
 * @param retryStage 0=首次尝试，1=已同源刷新链接，2=已换平台音源
 */
const runDownloadMusicToLocal = async(musicInfo: LX.Music.MusicInfoOnline, selection: DownloadSelection, settings: LX.AppSetting, listId?: string | null, retryStage = 0) => {
  await ensureAndroidStorageForPublicDownload()

  const taskId = getDownloadTaskKey(musicInfo)
  const assertActive = () => {
    if (!downloadTaskStates.has(taskId)) throw new Error(global.i18n.t('download_cancelled'))
  }
  assertActive()
  if (selection.musicId !== musicInfo.id || selection.source !== musicInfo.source) throw new Error(global.i18n.t('download_failed'))
  if (!global.lx.qualityList[musicInfo.source]?.includes(selection.quality)) throw new Error(global.i18n.t('download_quality_unsupported'))
  const downloadDir = await resolveDownloadDir(settings, listId)
  const resolved = Date.now() - selection.resolvedAt > 60_000
    ? await resolveDownloadSelection(musicInfo, selection.quality)
    : selection
  const { quality, url, ext, resolvedSource } = resolved
  assertActive()
  const baseName = createDownloadFileName(settings['download.fileName'], musicInfo, quality)
  // 只在“同一路径已被并发任务占用”时加序号，避免两个任务写同一个文件；
  // 磁盘上已存在同名文件时按「跳过已存在文件」开关处理，不再默默生成 " (1)" 副本
  let index = 1
  let savePath = `${downloadDir}/${baseName}.${ext}`.replace(/\/+/g, '/')
  while (reservedPaths.has(savePath)) {
    savePath = `${downloadDir}/${baseName} (${index}).${ext}`.replace(/\/+/g, '/')
    index++
  }
  reservedPaths.add(savePath)

  try {
    assertActive()
    const fileName = savePath.split(/\/|\\/).at(-1) ?? ''
    if (await existsMusicDownloadTarget(savePath)) {
      if (settings['download.skipExistFile']) {
        const message = global.i18n.t('download_skip_exist_file', { name: fileName })
        updateTaskState(taskId, {
          filePath: savePath,
          fileName,
          quality,
          ext,
          status: 'completed',
          statusText: message,
          progress: 1,
          jobId: null,
        })
        toast(message)
        return savePath
      }
      await removeMusicDownloadTarget(savePath)
    }

    updateTaskState(taskId, {
      filePath: savePath,
      fileName: savePath.split(/\/|\\/).at(-1) ?? '',
      quality,
      ext,
      status: 'waiting',
      statusText: global.i18n.t('download_start', { name: musicInfo.name }),
    })

    let lastProgressTime = Date.now()
    let lastWritten = 0
    let invalidResponse = false

    const job = downloadFile(url, savePath, {
      background: true,
      headers: buildMusicDownloadHeaders(musicInfo, resolvedSource),
      progressInterval: 500,
      begin: ({ jobId, contentLength, headers }) => {
        const contentType = Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === 'content-type')?.[1] ?? ''
        if (/^(?:text\/|application\/(?:json|xml))/i.test(String(contentType))) {
          stopDownload(jobId)
          invalidResponse = true
        }
        updateTaskState(taskId, {
          jobId,
          status: 'run',
          total: contentLength,
          statusText: global.i18n.t('download_start', { name: musicInfo.name }),
        })
      },
      progress: ({ bytesWritten, contentLength }) => {
        const now = Date.now()
        const timeDiff = Math.max(now - lastProgressTime, 1)
        const byteDiff = Math.max(bytesWritten - lastWritten, 0)
        lastProgressTime = now
        lastWritten = bytesWritten
        const speed = byteDiff > 0 ? `${sizeFormate(byteDiff * 1000 / timeDiff)}/s` : ''
        updateTaskState(taskId, {
          status: 'run',
          downloaded: bytesWritten,
          total: contentLength,
          progress: contentLength > 0 ? bytesWritten / contentLength : 0,
          speed,
          statusText: speed ? `下载中 ${speed}` : '下载中',
        })
      },
    })
    updateTaskState(taskId, { jobId: job.jobId })
    let result: Awaited<typeof job.promise> | null = null
    try {
      result = await job.promise
    } catch (err) {
      // 服务端给的不是音频时会主动 stopDownload，这里可能以“取消”形式抛错，按坏响应处理
      if (!invalidResponse) throw err
    }
    assertActive()
    // 失败分三类，处理方式完全不同：
    // 1) HTTP 错误码（403/410/404…）＝ 音源给的链接失效，刷新链接或换源都可能救回来
    // 2) 200 但一个字节都没写 ＝ 落盘失败（目录权限/空间），换源没用
    // 3) 200 写了内容但不是音频 ＝ 拦截页/错误 JSON，也算取链失败
    const isHttpError = result != null && (result.statusCode < 200 || result.statusCode >= 300)
    const isWriteFailed = !isHttpError && result != null && result.bytesWritten === 0
    const isBadContent = invalidResponse || result == null
    if (isHttpError || isWriteFailed || isBadContent) {
      console.log('download result:', {
        name: musicInfo.name,
        source: resolvedSource,
        quality,
        url,
        savePath,
        statusCode: result?.statusCode,
        bytesWritten: result?.bytesWritten,
        invalidResponse,
        retryStage,
      })
      // 落盘失败（权限/空间）换源没有意义，直接报错，避免无意义的重复请求
      if (isWriteFailed) throw new Error(global.i18n.t('download_write_failed', { path: savePath }))

      const cleanupBadTarget = async() => {
        await removeMusicDownloadTarget(savePath).catch(() => {})
        // 先释放占位，否则重下会误判为并发占用而多出 " (1)" 后缀
        reservedPaths.delete(savePath)
      }

      // 第 1 级重试：同一个音源重新取一次链。
      // 403/410 多数是签名过期或 CDN 拒绝，而重取会拿到一条新地址，比直接换平台命中率高
      if (retryStage === 0) {
        updateTaskState(taskId, { statusText: global.i18n.t('download_refresh_link_retry') })
        const refreshed = await resolveDownloadSelection(musicInfo, quality).catch((err: unknown) => {
          console.warn('download refresh link failed', err)
          return null
        })
        assertActive()
        if (refreshed?.url && refreshed.url !== url) {
          console.log('download refresh link ok:', musicInfo.name)
          await cleanupBadTarget()
          return await runDownloadMusicToLocal(musicInfo, refreshed, settings, listId, 1)
        }
      }

      // 第 2 级重试：换到其它平台音源
      if (retryStage <= 1 && settings['download.isUseOtherSource']) {
        const switched = await resolveFromOtherSource(musicInfo, quality).catch((err: unknown) => {
          console.warn('download toggle source failed', err)
          return null
        })
        assertActive()
        if (switched) {
          updateTaskState(taskId, { statusText: global.i18n.t('download_toggle_source_retry', { source: switched.resolvedSource }) })
          console.log('download toggle source:', switched.resolvedSource, musicInfo.name)
          await cleanupBadTarget()
          return await runDownloadMusicToLocal(musicInfo, switched, settings, listId, 2)
        }
      }

      if (isHttpError) {
        throw new Error(global.i18n.t(
          retryStage > 0 ? 'download_http_failed_after_retry' : 'download_http_failed',
          { code: String(result!.statusCode) },
        ))
      }
      throw new Error(global.i18n.t('download_bad_response'))
    }

    const warnings = await writeDownloadMetadata(savePath, musicInfo, settings)
    assertActive()

    if (Platform.OS === 'android') {
      await scanMusicDownloadFile(savePath)
    }
    assertActive()

    const bytesWritten = result?.bytesWritten
    const message = [global.i18n.t('download_success', { path: savePath }), ...warnings].join('\n')
    updateTaskState(taskId, {
      status: 'completed',
      statusText: message,
      progress: 1,
      downloaded: bytesWritten ?? downloadTaskStates.get(taskId)?.downloaded ?? 0,
      total: bytesWritten ?? downloadTaskStates.get(taskId)?.total ?? 0,
      speed: '',
      errorMessage: warnings.join('\n'),
      jobId: null,
    })

    toast(message, warnings.length ? 'long' : 'short')
    return savePath
  } catch (err) {
    await removeMusicDownloadTarget(savePath).catch(() => {})
    throw err
  } finally {
    reservedPaths.delete(savePath)
  }
}

export const downloadMusicToLocal = async(musicInfo: LX.Music.MusicInfoOnline, selection: DownloadSelection, listId?: string | null) => {
  const taskKey = getDownloadTaskKey(musicInfo)
  const downloadingTask = downloadingTasks.get(taskKey)
  if (downloadingTask) return downloadingTask

  downloadTaskStates.set(taskKey, { ...createTaskState(musicInfo), quality: selection.quality })
  notifyDownloadListUpdate()
  toast(global.i18n.t('download_start', { name: musicInfo.name }))

  const task = runDownloadMusicToLocal(musicInfo, selection, { ...settingState.setting }, listId)
    .catch((err: any) => {
      updateTaskState(taskKey, {
        status: 'error',
        statusText: err?.message || global.i18n.t('download_failed'),
        errorMessage: err?.message || global.i18n.t('download_failed'),
        speed: '',
        jobId: null,
      })
      throw err
    })
    .finally(() => {
      downloadingTasks.delete(taskKey)
    })
  downloadingTasks.set(taskKey, task)
  return task
}
