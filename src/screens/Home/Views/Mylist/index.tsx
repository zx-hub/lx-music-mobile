import { useEffect, useRef, useState } from 'react'
import settingState from '@/store/setting/state'
import MusicList from './MusicList'
import MyList from './MyList'
import { useTheme } from '@/store/theme/hook'
import DrawerLayoutFixed, { type DrawerLayoutFixedType } from '@/components/common/DrawerLayoutFixed'
import { COMPONENT_IDS } from '@/config/constant'
import { scaleSizeW } from '@/utils/pixelRatio'
import type { InitState as CommonState } from '@/store/common/state'
import commonState from '@/store/common/state'

const MAX_WIDTH = scaleSizeW(400)

export default () => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const theme = useTheme()
  const [isGroups, setIsGroups] = useState(false)
  // const [width, setWidth] = useState(0)

  useEffect(() => {
    // 进入「我的分组」先展示分组卡片墙，选完分组再回到歌曲列表
    const showGroups = (delay = 0) => {
      setTimeout(() => {
        global.app_event.changeLoveListVisible(true)
      }, delay)
    }
    const handleFixDrawer = (id: CommonState['navActiveId']) => {
      const groups = id == 'nav_love'
      setIsGroups(groups)
      if (groups) {
        drawer.current?.fixWidth()
        // 等抽屉宽度按新配置重排后再打开，否则会被上一次布局顶回关闭状态
        showGroups(320)
      }
    }
    const changeVisible = (visible: boolean) => {
      if (visible) {
        requestAnimationFrame(() => {
          drawer.current?.openDrawer()
        })
      } else {
        drawer.current?.closeDrawer()
      }
    }

    // setWidth(getWindowSise().width * 0.82)

    global.state_event.on('navActiveIdUpdated', handleFixDrawer)
    global.app_event.on('changeLoveListVisible', changeVisible)
    // 页面是进入 nav_love 之后才挂载的，挂载时事件早已派发，需要自己补一次
    if (commonState.navActiveId == 'nav_love') {
      setIsGroups(true)
      showGroups(320)
      showGroups(900)
    }

    // 就放旋转屏幕后的宽度没有更新的问题
    // const changeEvent = onDimensionChange(({ window }) => {
    //   setWidth(window.width * 0.82)
    //   drawer.current?.setNativeProps({
    //     width: window.width,
    //   })
    // })

    return () => {
      global.state_event.off('navActiveIdUpdated', handleFixDrawer)
      global.app_event.off('changeLoveListVisible', changeVisible)
    // changeEvent.remove()
    }
  }, [])

  const navigationView = () => <MyList />
  // console.log('render drawer content')

  return (
    <DrawerLayoutFixed
      ref={drawer}
      visibleNavNames={[COMPONENT_IDS.home]}
      // drawerWidth={width}
      widthPercentage={0.82}
      widthPercentageMax={isGroups ? undefined : MAX_WIDTH}
      drawerPosition={settingState.setting['common.drawerLayoutPosition']}
      renderNavigationView={navigationView}
      drawerBackgroundColor={theme['c-content-background']}
      style={{ elevation: 1 }}
    >
      <MusicList />
    </DrawerLayoutFixed>
  )
}
