import { memo } from 'react'
import { View } from 'react-native'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'
import InputItem from '../../components/InputItem'

// 音源中心相关设置：首启提示、更新提示、自定义镜像
export default memo(() => {
  const t = useI18n()
  const autoInit = useSettingValue('common.apiSourceAutoInit')
  const updateNotice = useSettingValue('common.apiSourceUpdateNotice')
  const mirrorCustom = useSettingValue('common.apiSourceMirrorCustom')

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={autoInit}
        label={t('setting_basic_api_source_auto_init')}
        onChange={(check) => { updateSetting({ 'common.apiSourceAutoInit': check }) }}
      />
      <CheckBoxItem
        check={updateNotice}
        label={t('setting_basic_api_source_update_notice')}
        onChange={(check) => { updateSetting({ 'common.apiSourceUpdateNotice': check }) }}
      />
      <InputItem
        value={mirrorCustom}
        label={t('setting_basic_api_source_mirror_custom')}
        placeholder="https://gh-proxy.org/"
        onChanged={(text) => { updateSetting({ 'common.apiSourceMirrorCustom': text.trim() }) }}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
