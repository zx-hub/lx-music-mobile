import { useEffect, useMemo, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import { useMyList } from '@/store/list/hook'
import { getMusicMemberKey, getListIdsContainMusic } from '@/utils/listMembership'
import ListItem, { styles as listStyles } from './ListItem'
import CreateUserList from '../MusicAddModal/CreateUserList'
import { useWindowSize } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { scaleSizeW } from '@/utils/pixelRatio'

const styles = createStyle({
  list: {
    paddingLeft: 15,
    paddingRight: 2,
    paddingBottom: 5,
    flexDirection: 'row',
    flexWrap: 'wrap',
    // backgroundColor: 'rgba(0,0,0,0.2)'
  },
})
const MIN_WIDTH = scaleSizeW(140)
const PADDING = styles.list.paddingLeft + styles.list.paddingRight

const EditListItem = ({ itemWidth }: {
  itemWidth: number
}) => {
  const [isEdit, setEdit] = useState(false)
  const theme = useTheme()
  const t = useI18n()

  return (
    <View style={{ ...listStyles.listItem, width: itemWidth }}>
      <TouchableOpacity
        style={{ ...listStyles.button, borderColor: theme['c-primary-light-200-alpha-700'], borderStyle: 'dashed' }}
        onPress={() => { setEdit(true) }}
      >
        <Text style={{ opacity: isEdit ? 0 : 1 }} numberOfLines={1} size={14} color={theme['c-button-font']}>{t('list_create')}</Text>
      </TouchableOpacity>
      {
        isEdit
          ? <CreateUserList isEdit={isEdit} onHide={() => { setEdit(false) }} />
          : null
      }
    </View>
  )
}

export default ({ listId, hideListIds, refreshToken = 0, selectedList = [], onPress }: {
  listId: string
  hideListIds?: string[]
  // 增删后由外部递增，触发一次「已添加」重算
  refreshToken?: number
  selectedList?: LX.Music.MusicInfo[]
  onPress: (listInfo: LX.List.MyListInfo) => void
}) => {
  const windowSize = useWindowSize()
  const allList = useMyList().filter(l => l.id != listId && !hideListIds?.includes(l.id))
  const itemWidth = useMemo(() => {
    let w = Math.floor(windowSize.width * 0.9 - PADDING)
    let n = Math.floor(w / MIN_WIDTH)
    if (n > 10) n = 10
    return Math.floor((w - 1) / n)
  }, [windowSize])

  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({})
  const selectedKeysStr = useMemo(() => selectedList.map(music => getMusicMemberKey(music)).join(','), [selectedList])
  const listIdStr = allList.map(list => list.id).join(',')

  // 分组里已经有这首（这些）歌时按钮置灰并标注「已添加」，减少重复点
  useEffect(() => {
    let cancelled = false
    const keys = new Set(selectedKeysStr ? selectedKeysStr.split(',') : [])
    if (!keys.size) {
      setAddedIds({})
      return
    }
    void getListIdsContainMusic(allList, keys).then(ids => {
      if (!cancelled) setAddedIds(ids)
    })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listIdStr, selectedKeysStr, refreshToken])

  return (
    <ScrollView style={{ flexGrow: 0 }}>
      <View style={{ ...styles.list }} onStartShouldSetResponder={() => true}>
        { allList.map(info => <ListItem key={info.id} listInfo={info} onPress={onPress} width={itemWidth} added={!!addedIds[info.id]} />) }
        <EditListItem itemWidth={itemWidth} />
      </View>
    </ScrollView>
  )
}
