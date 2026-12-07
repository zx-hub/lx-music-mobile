import { memo } from 'react'

import SavePath from './SavePath'
import DownloadQuality from './DownloadQuality'
import UseOtherSource from './UseOtherSource'
import FileNameFormat from './FileNameFormat'
import AdditionalOptions from './AdditionalOptions'

export default memo(() => {
  return (
    <>
      <SavePath />
      <DownloadQuality />
      <UseOtherSource />
      <FileNameFormat />
      <AdditionalOptions />
    </>
  )
})
