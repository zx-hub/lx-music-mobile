import Content from './Content'
import PlayerBar from '@/components/player/PlayerBar'
import BottomBar from '../components/BottomBar'
import { useSettingValue } from '@/store/setting/hook'

export default () => {
  const isShowBottomBar = useSettingValue('common.isShowBottomBar')

  return (
    <>
      <Content />
      <PlayerBar isHome />
      { isShowBottomBar ? <BottomBar /> : null }
    </>
  )
}
