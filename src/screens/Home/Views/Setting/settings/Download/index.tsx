import { memo } from 'react'

import SavePath from './SavePath'
import DownloadQuality from './DownloadQuality'
import UseOtherSource from './UseOtherSource'
import DownloadBehaviour from './DownloadBehaviour'
import FileNameFormat from './FileNameFormat'
import AdditionalOptions from './AdditionalOptions'

export default memo(() => {
  return (
    <>
      <SavePath />
      <DownloadQuality />
      <UseOtherSource />
      <DownloadBehaviour />
      <FileNameFormat />
      <AdditionalOptions />
    </>
  )
})
