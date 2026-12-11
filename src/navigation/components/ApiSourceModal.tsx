// 首启音源选择向导：一辈子只弹一次（选过或点过「先不装」都算）
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'

import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import Button from '@/components/common/Button'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { setApiSourceInitDone } from '@/utils/data'
import {
  BUILTIN_MANIFEST,
  getApiSourceManifest,
  getDefaultKey,
  installManifestSource,
  splitVisible,
  type ApiSourceManifestItem,
} from '@/core/apiSourceCenter'
import { dismissOverlay } from '@/navigation/utils'
import ModalContent from './ModalContent'

const styles = createStyle({
  main: {
    flexShrink: 1,
    paddingTop: 15,
    paddingLeft: 15,
    paddingRight: 15,
  },
  title: {
    textAlign: 'center',
    marginBottom: 4,
  },
  desc: {
    textAlign: 'center',
    marginBottom: 10,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  item: {
    paddingTop: 4,
    paddingBottom: 4,
  },
  itemTags: {
    marginLeft: 4,
  },
  sectionLabel: {
    marginTop: 8,
    marginBottom: 2,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 15,
    paddingRight: 15,
    paddingLeft: 15,
    gap: 12,
  },
  status: {
    marginRight: 'auto',
  },
  btn: {
    paddingTop: 11,
    paddingBottom: 11,
    paddingLeft: 16,
    paddingRight: 16,
    minWidth: 110,
    alignItems: 'center',
    borderRadius: 4,
  },
})

export default ({ componentId }: { componentId: string }) => {
  const t = useI18n()
  const theme = useTheme()
  const [manifest, setManifest] = useState<ApiSourceManifestItem[]>([])
  const [selected, setSelected] = useState('')
  const [installing, setInstalling] = useState(false)
  const [mirrorName, setMirrorName] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    // 先用内置清单渲染：离线也有内容、立刻能点，远端清单随后异步覆盖
    setManifest(BUILTIN_MANIFEST)
    const preset = settingState.setting['common.apiSourceDefaultKey']
    setSelected(BUILTIN_MANIFEST.some(item => item.key == preset) ? preset : getDefaultKey(BUILTIN_MANIFEST))
    void getApiSourceManifest().then(list => {
      if (!alive || !list.length) return
      setManifest(list)
      setSelected(prev => list.some(item => item.key == prev) ? prev : getDefaultKey(list))
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  const { visible, hidden } = useMemo(() => splitVisible(manifest), [manifest])

  const handleInstall = async() => {
    if (!selected || installing) return
    setInstalling(true)
    setError('')
    setMirrorName('')
    let lastError = ''
    try {
      const meta = await installManifestSource(selected, {
        onMirrorTry: (mirror, index) => {
          setMirrorName(`${mirror.name} (${index}/3)`)
        },
        onError: (err) => {
          lastError = err.message
        },
      })
      if (!meta) {
        // 只报「初始化失败」用户没法分辨是源下架了还是网络问题，把最后一次真实原因带上
        setError(lastError ? `${t('api_source_init_failed')} (${lastError})` : t('api_source_init_failed'))
        return
      }
      updateSetting({ 'common.apiSourceDefaultKey': selected })
      const name = manifest.find(item => item.key == selected)?.name ?? selected
      toast(t('api_source_init_success', { name }))
      await setApiSourceInitDone()
      void dismissOverlay(componentId)
    } finally {
      setInstalling(false)
    }
  }

  const handleSkip = async() => {
    if (installing) return
    await setApiSourceInitDone()
    void dismissOverlay(componentId)
  }

  const renderItem = (item: ApiSourceManifestItem) => {
    const active = item.key == selected
    // 名称里已包含的标签不再重复展示（如「长青SVIP音源」+「SVIP」）
    const tags = item.tags?.filter(tag => !item.name.includes(tag)) ?? []
    return (
      <View style={styles.item} key={item.key}>
        <CheckBox check={active} onChange={() => { if (!installing) setSelected(item.key) }} need>
          <Text size={14}>
            {item.name}
            {tags.length
              ? <Text style={styles.itemTags} size={12} color={theme['c-600']}>{tags.join(' · ')}</Text>
              : null}
          </Text>
        </CheckBox>
      </View>
    )
  }

  return (
    <ModalContent>
      <View style={styles.main}>
        <Text style={styles.title} size={16}>{t('api_source_modal_title')}</Text>
        <Text style={styles.desc} size={12} color={theme['c-600']}>{t('api_source_modal_desc')}</Text>
        <ScrollView style={styles.list} keyboardShouldPersistTaps={'always'}>
          <View onStartShouldSetResponder={() => true}>
            {visible.map(renderItem)}
            {
              hidden.length
                ? <Text style={styles.sectionLabel} size={12} color={theme['c-600']}>{t('api_source_modal_more')}</Text>
                : null
            }
            {hidden.map(renderItem)}
          </View>
        </ScrollView>
      </View>
      <View style={styles.footer}>
        {
          installing
            ? <Text style={styles.status} size={12} color={theme['c-600']}>
                {mirrorName ? t('api_source_modal_installing_mirror', { name: mirrorName }) : t('api_source_modal_installing')}
              </Text>
            : error
              ? <Text style={styles.status} size={12} color={theme['c-primary']}>{error}</Text>
              : null
        }
        <TouchableOpacity
          style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }}
          disabled={installing}
          onPress={() => { void handleSkip() }}
        >
          <Text size={13} color={theme['c-button-font']}>{t('api_source_modal_skip')}</Text>
        </TouchableOpacity>
        <Button
          style={{ ...styles.btn, backgroundColor: theme['c-button-background-selected'] }}
          disabled={installing || !selected}
          onPress={() => { void handleInstall() }}
        >
          <Text size={13} color={theme['c-button-font-selected']}>
            {error ? t('api_source_modal_retry') : t('api_source_modal_install')}
          </Text>
        </Button>
      </View>
    </ModalContent>
  )
}
