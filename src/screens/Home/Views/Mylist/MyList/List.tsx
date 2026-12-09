import { memo, useEffect, useRef, useState } from 'react'
import { View, TouchableOpacity, FlatList, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type FlatListProps } from 'react-native'

import { Icon } from '@/components/common/Icon'

import { useTheme } from '@/store/theme/hook'
import { useActiveListId, useListFetching, useMyList } from '@/store/list/hook'
import { createStyle } from '@/utils/tools'
import { LIST_IDS, LIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { getListPosition, saveListPosition } from '@/utils/data'
import { setActiveList, getListMusics } from '@/core/list'
import listState from '@/store/list/state'
import Text from '@/components/common/Text'
import { type Position } from './ListMenu'
import Loading from '@/components/common/Loading'
import { useI18n } from '@/lang'

type FlatListType = FlatListProps<LX.List.MyListInfo>

const CARD_HEIGHT = 96
const CARD_GAP = 8

const getListIcon = (id: string) => {
  switch (id) {
    case LIST_IDS.DEFAULT:
      return 'music_time'
    case LIST_IDS.LOVE:
      return 'love'
    default:
      return 'album'
  }
}

const ListItem = memo(({ item, index, activeId, count, onPress, onShowMenu }: {
  onPress: (item: LX.List.MyListInfo) => void
  index: number
  activeId: string
  item: LX.List.MyListInfo
  count: number
  onShowMenu: (item: LX.List.MyListInfo, index: number, position: { x: number, y: number, w: number, h: number }) => void
}) => {
  const theme = useTheme()
  const moreButtonRef = useRef<TouchableOpacity>(null)
  const fetching = useListFetching(item.id)

  const active = activeId == item.id

  const handleShowMenu = () => {
    if (moreButtonRef.current?.measure) {
      moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
        onShowMenu(item, index, { x: Math.ceil(px), y: Math.ceil(py), w: Math.ceil(width), h: Math.ceil(height) })
      })
    }
  }

  return (
    <View style={styles.cardWrap}>
      <TouchableOpacity
        style={{
          ...styles.card,
          backgroundColor: active ? theme['c-primary-light-800-alpha-500'] : theme['c-content-background'],
          borderColor: active ? theme['c-primary'] : theme['c-border-background'],
        }}
        activeOpacity={0.7}
        onPress={() => { onPress(item) }}
      >
        <View style={styles.cardHead}>
          <Icon name={getListIcon(item.id)} size={15} color={active ? theme['c-primary-font-active'] : theme['c-primary-font']} />
          {fetching ? <Loading color={active ? theme['c-primary-font-active'] : theme['c-font']} style={styles.loading} /> : null}
          <View style={styles.cardMore}>
            <TouchableOpacity onPress={handleShowMenu} ref={moreButtonRef} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Icon name="dots-vertical" color={theme['c-350']} size={12} />
            </TouchableOpacity>
          </View>
        </View>
        <Text numberOfLines={1} style={styles.cardName} color={active ? theme['c-primary-font-active'] : theme['c-font']}>{item.name}</Text>
        <Text numberOfLines={1} size={11} color={theme['c-font-label']}>{count} 首</Text>
      </TouchableOpacity>
    </View>
  )
}, (prevProps, nextProps) => {
  return !!(prevProps.item === nextProps.item &&
    prevProps.index === nextProps.index &&
    prevProps.count === nextProps.count &&
    prevProps.item.name == nextProps.item.name &&
    prevProps.activeId != nextProps.item.id &&
    nextProps.activeId != nextProps.item.id
  )
})


export default ({ onShowMenu, onCreate }: {
  onShowMenu: (info: { listInfo: LX.List.MyListInfo, index: number }, position: Position) => void
  onCreate: (position: number) => void
}) => {
  const t = useI18n()
  const theme = useTheme()
  const { width } = useWindowDimensions()
  const flatListRef = useRef<FlatList>(null)
  const allList = useMyList()
  const activeListId = useActiveListId()
  // 车机横屏（≥900）一行放三个分组，竖屏手机放两个
  const columns = width >= 900 ? 3 : 2
  const listIdStr = allList.map(l => l.id).join(',')
  const [counts, setCounts] = useState<Record<string, number>>({})

  // 分组里的歌曲数只有加载过才在内存里，卡片墙统一读一次数据库
  useEffect(() => {
    let cancelled = false
    void Promise.all(allList.map(async list => {
      const cached = listState.allMusicList.get(list.id)
      const count = cached ? cached.length : (await getListMusics(list.id)).length
      return [list.id, count] as const
    })).then(entries => {
      if (cancelled) return
      setCounts(Object.fromEntries(entries))
    })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listIdStr])

  const handleToggleList = (item: LX.List.MyListInfo) => {
    global.app_event.changeLoveListVisible(false)
    requestAnimationFrame(() => {
      setActiveList(item.id)
    })
  }


  const handleScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    void saveListPosition(LIST_SCROLL_POSITION_KEY, nativeEvent.contentOffset.y)
  }

  const showMenu = (listInfo: LX.List.MyListInfo, index: number, position: Position) => {
    onShowMenu({ listInfo, index }, position)
  }

  useEffect(() => {
    void getListPosition(LIST_SCROLL_POSITION_KEY).then((offset) => {
      flatListRef.current?.scrollToOffset({ offset, animated: false })
    })
  }, [])

  const renderItem: FlatListType['renderItem'] = ({ item, index }) => (
    <ListItem
      key={item.id}
      item={item}
      index={index}
      activeId={activeListId}
      count={counts[item.id] ?? listState.allMusicList.get(item.id)?.length ?? 0}
      onPress={handleToggleList}
      onShowMenu={showMenu}
    />
  )
  const getkey: FlatListType['keyExtractor'] = item => item.id

  return (
    <View style={styles.container}>
      <View style={[styles.header, { borderBottomColor: theme['c-border-background'] }]}>
        <Text size={15} style={styles.headerTitle}>{t('nav_love')}</Text>
        <TouchableOpacity style={styles.createBtn} onPress={() => { onCreate(allList.length) }} activeOpacity={0.7}>
          <Icon name="add_folder" size={14} color={theme['c-primary-font']} />
          <Text size={12} color={theme['c-primary-font']} style={styles.createText}>{t('list_create')}</Text>
        </TouchableOpacity>
      </View>
      <FlatList
        ref={flatListRef}
        onScroll={handleScroll}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={allList}
        numColumns={columns}
        key={`group-${columns}`}
        columnWrapperStyle={styles.row}
        maxToRenderPerBatch={9}
        windowSize={9}
        removeClippedSubviews={true}
        initialNumToRender={12}
        renderItem={renderItem}
        keyExtractor={getkey}
      />
    </View>
  )
}


const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontWeight: '700',
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  createText: {
    marginLeft: 4,
  },
  list: {
    flex: 1,
  },
  listContent: {
    padding: 8,
  },
  row: {
    justifyContent: 'flex-start',
  },
  cardWrap: {
    flex: 1,
    padding: CARD_GAP / 2,
  },
  card: {
    height: CARD_HEIGHT,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'space-between',
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardMore: {
    flex: 1,
    alignItems: 'flex-end',
  },
  cardName: {
    fontSize: 13,
  },
  loading: {
    marginLeft: 5,
  },
})
