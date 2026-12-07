import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'


import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isShowBottomBar = useSettingValue('common.isShowBottomBar')
  const setIsShowBottomBar = (isShowBottomBar: boolean) => {
    updateSetting({ 'common.isShowBottomBar': isShowBottomBar })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={isShowBottomBar} label={t('setting_basic_show_bottom_bar')} onChange={setIsShowBottomBar} />
    </View>
  )
})


const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
