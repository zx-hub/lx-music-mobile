import { handleGetOnlineMusicUrl, getOtherSource, getOnlineOtherSourceMusicUrl } from './utils'
import { getDownloadContentLength, getDownloadExtension } from '@/utils/download'
import settingState from '@/store/setting/state'

export interface DownloadSelection {
  quality: LX.Quality
  url: string
  ext: string
  size: number | null
  resolvedAt: number
  musicId: string
  source: LX.OnlineSource
  /** 实际提供文件链接的音源，换源后可能与 source 不同，用于拼 Referer */
  resolvedSource: LX.OnlineSource
}

const HEAD_TIMEOUT = 5000
const NON_AUDIO_CONTENT_TYPE_RXP = /^(?:text\/|application\/(?:json|xml))/i

export const buildMusicDownloadHeaders = (musicInfo: LX.Music.MusicInfoOnline, source?: LX.OnlineSource): Record<string, string> => {
  const referers: Record<LX.OnlineSource, string> = {
    wy: 'https://music.163.com/',
    kg: 'https://www.kugou.com/',
    kw: 'https://www.kuwo.cn/',
    tx: 'https://y.qq.com/portal/player.html',
    mg: 'https://music.migu.cn/v3',
  }
  return {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36',
    Referer: referers[source ?? musicInfo.source],
  }
}

interface AudioProbe {
  size: number | null
  contentType: string
  /** 服务器回的不是音频（多数情况是登录页 / 拦截页 / JSON 错误） */
  isInvalid: boolean
}

/**
 * 只发 HEAD 探一次，拿文件大小和内容类型。
 * 有些服务端拒绝 HEAD，此时按“未知大小”继续，不能让下载失败。
 */
const probeAudioUrl = async(url: string, musicInfo: LX.Music.MusicInfoOnline, source: LX.OnlineSource, signal?: AbortSignal): Promise<AudioProbe> => {
  const controller = new AbortController()
  const cancel = () => { controller.abort() }
  signal?.addEventListener('abort', cancel)
  const timer = setTimeout(cancel, HEAD_TIMEOUT)
  let size: number | null = null
  let contentType = ''
  try {
    const response = await fetch(url, {
      method: 'HEAD', headers: buildMusicDownloadHeaders(musicInfo, source), signal: controller.signal,
    })
    if (response.ok) {
      size = getDownloadContentLength(response.headers)
      contentType = response.headers.get('content-type') ?? ''
    }
  } catch {
    // Some providers reject HEAD; an unknown size must not block the download.
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
  return { size, contentType, isInvalid: NON_AUDIO_CONTENT_TYPE_RXP.test(contentType) }
}

/**
 * 换到其他音源再取一次链，并对结果做同样的音质校验与音频探测。
 * 拿不到可用的音频时返回 null，由调用方决定是重试还是报错。
 */
export const resolveFromOtherSource = async(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality, signal?: AbortSignal): Promise<DownloadSelection | null> => {
  const otherSource = await getOtherSource(musicInfo, true)
  if (signal?.aborted) throw new Error('cancelled')
  if (!otherSource.length) return null
  const result = await getOnlineOtherSourceMusicUrl({
    musicInfos: [...otherSource],
    quality,
    isRefresh: true,
    retryedSource: [musicInfo.source],
    onToggleSource(targetMusicInfo) {
      if (!targetMusicInfo) return
      console.log('download toggle source:', targetMusicInfo.source, targetMusicInfo.name)
    },
  })
  if (signal?.aborted) throw new Error('cancelled')
  if (result.quality !== quality) throw new Error(global.i18n.t('download_quality_mismatch'))
  if (!/^https?:\/\//i.test(result.url)) return null
  const probe = await probeAudioUrl(result.url, musicInfo, result.musicInfo.source, signal)
  if (signal?.aborted) throw new Error('cancelled')
  if (probe.isInvalid) return null
  return {
    quality,
    url: result.url,
    size: probe.size,
    ext: getDownloadExtension(result.url, quality, probe.contentType),
    resolvedAt: Date.now(),
    musicId: musicInfo.id,
    source: musicInfo.source,
    resolvedSource: result.musicInfo.source,
  }
}

export const resolveDownloadSelection = async(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality, signal?: AbortSignal): Promise<DownloadSelection> => {
  if (signal?.aborted) throw new Error('cancelled')
  if (!global.lx.qualityList[musicInfo.source]?.includes(quality)) throw new Error(global.i18n.t('download_quality_unsupported'))
  // 默认锁死原始来源与音质；开启「自动换源下载」后允许切到其他平台取链（音质仍按下载设置校验）
  const allowToggleSource = settingState.setting['download.isUseOtherSource']
  let result: Awaited<ReturnType<typeof handleGetOnlineMusicUrl>>
  try {
    result = await handleGetOnlineMusicUrl({
      musicInfo,
      quality,
      isRefresh: true,
      allowToggleSource,
      onToggleSource(targetMusicInfo) {
        if (!targetMusicInfo) return
        console.log('download toggle source:', targetMusicInfo.source, targetMusicInfo.name)
      },
    })
  } catch (error) {
    if (signal?.aborted) throw new Error('cancelled')
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(global.i18n.t('download_source_failed', { message }))
  }
  if (signal?.aborted) throw new Error('cancelled')
  if (result.quality !== quality) throw new Error(global.i18n.t('download_quality_mismatch'))
  if (!/^https?:\/\//i.test(result.url)) throw new Error(global.i18n.t('download_failed'))

  const probe = await probeAudioUrl(result.url, musicInfo, result.musicInfo.source, signal)
  if (signal?.aborted) throw new Error('cancelled')
  if (probe.isInvalid && allowToggleSource) {
    // 链接拿到了但内容不是音频，等价于“取链失败”，换一次源
    const retried = await resolveFromOtherSource(musicInfo, quality, signal).catch((error: unknown) => {
      if (signal?.aborted) throw error
      console.warn('download toggle source failed', error)
      return null
    })
    if (signal?.aborted) throw new Error('cancelled')
    if (retried) return retried
  }
  if (signal?.aborted) throw new Error('cancelled')
  if (probe.isInvalid) throw new Error(global.i18n.t('download_failed'))
  return {
    quality,
    url: result.url,
    size: probe.size,
    ext: getDownloadExtension(result.url, quality, probe.contentType),
    resolvedAt: Date.now(),
    musicId: musicInfo.id,
    source: musicInfo.source,
    resolvedSource: result.musicInfo.source,
  }
}
