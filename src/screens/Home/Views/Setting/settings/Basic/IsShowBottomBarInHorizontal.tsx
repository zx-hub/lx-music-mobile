import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'


import CheckBoxItem from '../../components/CheckBoxItem'

/**
 * 横屏（车机、平板）默认使用左侧导航栏，
 * 打开此项后横屏也会显示底部导航栏——两者同时出现时属于用户主动选择。
 */
export default memo(() => {
  const t = useI18n()
  const isShowBottomBarInHorizontal = useSettingValue('common.isShowBottomBarInHorizontal')
  const setIsShowBottomBarInHorizontal = (isShowBottomBarInHorizontal: boolean) => {
    updateSetting({ 'common.isShowBottomBarInHorizontal': isShowBottomBarInHorizontal })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={isShowBottomBarInHorizontal} label={t('setting_basic_show_bottom_bar_horizontal')} onChange={setIsShowBottomBarInHorizontal} />
    </View>
  )
})


const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
