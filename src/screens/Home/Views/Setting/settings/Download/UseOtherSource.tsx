import { memo } from 'react'
import SubTitle from '../../components/SubTitle'
import CheckBoxItem from '../../components/CheckBoxItem'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()
  const value = useSettingValue('download.isUseOtherSource')
  return (
    <SubTitle title={t('setting_download_source_title')}>
      <CheckBoxItem
        check={value}
        label={t('setting_download_use_other_source')}
        helpTitle={t('setting_download_use_other_source')}
        helpDesc={t('setting_download_use_other_source_tip')}
        onChange={check => { updateSetting({ 'download.isUseOtherSource': check }) }}
      />
    </SubTitle>
  )
})
