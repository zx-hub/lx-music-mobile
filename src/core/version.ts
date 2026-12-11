import { compareVer } from '@/utils'
import { downloadNewVersion, getVersionInfo, updateApp } from '@/utils/version'
import versionActions from '@/store/version/action'
import versionState, { type InitState } from '@/store/version/state'
import { getIgnoreVersion, saveIgnoreVersion } from '@/utils/data'
import { showVersionModal } from '@/navigation'
import { Navigation } from 'react-native-navigation'

export const showModal = () => {
  if (versionState.showModal) return
  versionActions.setVisibleModal(true)
  showVersionModal()
}

export const hideModal = (componentId: string) => {
  if (!versionState.showModal) return
  versionActions.setVisibleModal(false)
  void Navigation.dismissOverlay(componentId)
}

export const checkUpdate = async() => {
  versionActions.setVersionInfo({ status: 'checking', errorMessage: '' })
  // 以安装包实际版本（versionName）为准，避免开发包 / 旧构建里 package.json 与原生版本不一致
  const currentVersion = process.versions.app || versionState.versionInfo.version
  const versionInfo: InitState['versionInfo'] = { ...versionState.versionInfo, version: currentVersion }
  try {
    const { version, desc, history } = await getVersionInfo()
    versionInfo.newVersion = {
      version,
      desc,
      history,
    }
    versionInfo.isUnknown = false
    versionInfo.isLatest = compareVer(currentVersion, String(version)) != -1
    versionInfo.status = 'idle'
  } catch (err) {
    // 拿不到版本清单时明确标记为未知，不再伪造 0.0.0 当作「最新版本」显示
    versionInfo.newVersion = null
    versionInfo.isUnknown = true
    versionInfo.isLatest = false
    versionInfo.status = 'idle'
  }

  versionActions.setVersionInfo(versionInfo)

  if (!versionInfo.isLatest && !versionInfo.isUnknown && versionInfo.newVersion) {
    if (versionInfo.newVersion.version != await getIgnoreVersion()) {
      showModal()
    }
  }
}

const getErrorMessage = (error: unknown) => {
  return error instanceof Error ? error.message : String(error)
}

export const installUpdate = async() => {
  versionActions.setVersionInfo({ errorMessage: '' })
  try {
    await updateApp()
  } catch (error) {
    const code = (error as { code?: string } | null)?.code
    const invalidApk = code == 'APK_INVALID' || code == 'APK_MISSING' || code == 'APK_PACKAGE_MISMATCH'
    versionActions.setVersionInfo({
      status: invalidApk ? 'error' : 'downloaded',
      errorMessage: getErrorMessage(error),
    })
  }
}

export const downloadUpdate = () => {
  if (versionState.versionInfo.status == 'downloading') return
  versionActions.setVersionInfo({ status: 'downloading', errorMessage: '' })
  versionActions.setProgress({ total: 0, current: 0 })

  downloadNewVersion(versionState.versionInfo.newVersion!.version, (total: number, current: number) => {
    // console.log(total, current)
    versionActions.setProgress({ total, current })
  }).then(async() => {
    versionActions.setVersionInfo({ status: 'downloaded' })
    await installUpdate()
  }).catch((error: unknown) => {
    versionActions.setVersionInfo({ status: 'error', errorMessage: getErrorMessage(error) })
  })
}


export const setIgnoreVersion = (version: InitState['ignoreVersion']) => {
  versionActions.setIgnoreVersion(version)
  saveIgnoreVersion(version)
}
