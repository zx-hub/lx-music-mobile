import { memo } from 'react'
import SubTitle from '../../components/SubTitle'
import CheckBoxItem from '../../components/CheckBoxItem'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()
  const skipExistFile = useSettingValue('download.skipExistFile')
  const groupByListName = useSettingValue('download.isSavePathGroupByListName')
  return (
    <SubTitle title={t('setting_download')}>
      <CheckBoxItem
        check={skipExistFile}
        label={t('setting_download_skip_exist_file')}
        helpTitle={t('setting_download_skip_exist_file')}
        helpDesc={t('setting_download_skip_exist_file_tip')}
        onChange={check => { updateSetting({ 'download.skipExistFile': check }) }}
      />
      <CheckBoxItem
        check={groupByListName}
        label={t('setting_download_save_group_list_name')}
        helpTitle={t('setting_download_save_group_list_name')}
        helpDesc={t('setting_download_save_group_list_name_tip')}
        onChange={check => { updateSetting({ 'download.isSavePathGroupByListName': check }) }}
      />
    </SubTitle>
  )
})
