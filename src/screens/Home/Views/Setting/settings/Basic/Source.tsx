import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'
import { setApiSource } from '@/core/apiSource'
import { useI18n } from '@/lang'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { useSettingValue } from '@/store/setting/hook'
import { useStatus, useUserApiList } from '@/store/userApi'
import Button from '../../components/Button'
import UserApiEditModal, { type UserApiEditModalType } from './UserApiEditModal'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { getApiSourceMetaList, isApiSourceInitDone } from '@/utils/data'
import { DEFAULT_MIRRORS } from '@/core/apiSourceCenter/mirrors'
import { type ApiSourceMeta } from '@/core/apiSourceCenter/types'
import { showApiSourceModal } from '@/navigation/utils'
// import { importUserApi, removeUserApi } from '@/core/userApi'

const getMirrorName = (id?: string) => {
  if (!id) return ''
  return DEFAULT_MIRRORS.find(mirror => mirror.id == id)?.name ?? id
}

const apiSourceList = apiSourceInfo.map(api => ({
  id: api.id,
  name: api.name,
  disabled: api.disabled,
}))

const useActive = (id: string) => {
  const activeLangId = useSettingValue('common.apiSource')
  const isActive = useMemo(() => activeLangId == id, [activeLangId, id])
  return isActive
}

const Item = ({ id, name, desc, statusLabel, change }: {
  id: string
  name: string
  desc?: string
  statusLabel?: string
  change: (id: string) => void
}) => {
  const isActive = useActive(id)
  const theme = useTheme()
  // const [toggleCheckBox, setToggleCheckBox] = useState(false)
  return (
    <CheckBox marginBottom={5} check={isActive} onChange={() => { change(id) }} need>
      <Text style={styles.sourceLabel}>
        {name}
        {
          desc ? <Text style={styles.sourceDesc} color={theme['c-500']} size={13}>  {desc}</Text> : null
        }
        {
          statusLabel ? <Text style={styles.sourceStatus} size={13}>  {statusLabel}</Text> : null
        }
      </Text>
    </CheckBox>
  )
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const list = useMemo(() => apiSourceList.map(s => ({
    // @ts-expect-error
    name: t(`setting_basic_source_${s.id}`) || s.name,
    id: s.id,
  })), [t])
  const setApiSourceId = useCallback((id: string) => {
    setApiSource(id)
  }, [])
  const userApiListRaw = useUserApiList()
  const apiStatus = useStatus()
  const apiSourceSetting = useSettingValue('common.apiSource')
  const [metaMap, setMetaMap] = useState<Record<string, ApiSourceMeta>>({})
  const [showGuide, setShowGuide] = useState(false)

  // 已装音源的扩展信息（来源镜像等）+ 未配置音源时的引导条
  useEffect(() => {
    void getApiSourceMetaList().then(list => {
      const map: Record<string, ApiSourceMeta> = {}
      for (const meta of list) map[meta.id] = meta
      setMetaMap(map)
    })
  }, [userApiListRaw.length])
  useEffect(() => {
    if (userApiListRaw.length) {
      setShowGuide(false)
      return
    }
    void isApiSourceInitDone().then(done => { setShowGuide(done) })
  }, [userApiListRaw.length])

  const userApiList = useMemo(() => {
    const getApiStatus = () => {
      let status
      if (apiStatus.status) status = t('setting_basic_source_status_success')
      else if (apiStatus.message == 'initing') status = t('setting_basic_source_status_initing')
      else status = t('setting_basic_source_status_failed')

      return status
    }
    return userApiListRaw.map(api => {
      const statusLabel = api.id == apiSourceSetting ? `[${getApiStatus()}]` : ''
      const mirrorName = getMirrorName(metaMap[api.id]?.mirrorUsed)
      return {
        id: api.id,
        name: api.name,
        label: `${api.name}${statusLabel}`,
        desc: [
          /^\d/.test(api.version) ? `v${api.version}` : api.version,
          mirrorName ? `${t('api_source_modal_mirror_label')}${mirrorName}` : '',
        ].filter(Boolean).join(' · '),
        statusLabel,
        // status: apiStatus.status,
        // message: apiStatus.message,
        // disabled: false,
      }
    })
  }, [userApiListRaw, apiStatus, apiSourceSetting, metaMap, t])

  const modalRef = useRef<UserApiEditModalType>(null)
  const handleShow = () => {
    modalRef.current?.show()
  }

  return (
    <SubTitle title={t('setting_basic_source')}>
      {
        showGuide
          ? <View style={styles.guide}>
              <Text size={13} color={theme['c-primary']}>{t('api_source_guide_unset')}</Text>
              <Button onPress={showApiSourceModal}>{t('api_source_guide_go')}</Button>
            </View>
          : null
      }
      <View style={styles.list}>
        {
          list.map(({ id, name }) => <Item name={name} id={id} key={id} change={setApiSourceId} />)
        }
        {
          userApiList.map(({ id, name, desc, statusLabel }) => <Item name={name} desc={desc} statusLabel={statusLabel} id={id} key={id} change={setApiSourceId} />)
        }
      </View>
      <View style={styles.btn}>
        <Button onPress={handleShow}>{t('setting_basic_source_user_api_btn')}</Button>
        <Button onPress={showApiSourceModal}>{t('api_source_modal_title')}</Button>
      </View>
      <UserApiEditModal ref={modalRef} />
    </SubTitle>
  )
})

const styles = createStyle({
  guide: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    gap: 4,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
    // flexDirection: 'row',
    // flexWrap: 'wrap',
  },
  btn: {
    marginTop: 10,
    flexDirection: 'row',
  },
  sourceLabel: {

  },
  sourceDesc: {

  },
  sourceStatus: {

  },
})
