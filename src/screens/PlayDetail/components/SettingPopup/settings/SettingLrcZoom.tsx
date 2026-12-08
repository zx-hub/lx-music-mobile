import { View } from 'react-native'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'

export default () => {
  const t = useI18n()
  const isZoomActiveLrc = useSettingValue('playDetail.isZoomActiveLrc')
  return (
    <View style={styles.container}>
      <Text>{t('play_detail_setting_lrc_zoom')}</Text>
      <View style={styles.content}>
        <CheckBox
          marginBottom={3}
          check={isZoomActiveLrc}
          label={t('play_detail_setting_lrc_zoom')}
          onChange={check => { updateSetting({ 'playDetail.isZoomActiveLrc': check }) }}
          need
        />
      </View>
    </View>
  )
}
