import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import { toast } from '@/utils/tools'
import Title from './Title'
import List from './List'
import { useI18n } from '@/lang'
import { addListMusics, moveListMusics, removeListMusics } from '@/core/list'
import { getListMusics } from '@/utils/listManage'
import { getMusicMemberKey } from '@/utils/listMembership'
import settingState from '@/store/setting/state'

export interface SelectInfo {
  selectedList: LX.Music.MusicInfo[]
  listId: string
  isMove: boolean
  // single: boolean
}
const initSelectInfo = { selectedList: [], listId: '', isMove: false }

export interface MusicMultiAddModalProps {
  onAdded?: () => void
  // 不展示在分组选择里的列表（例如下载页不希望加进「最近播放」）
  hideListIds?: string[]
  // onRename: (listInfo: LX.List.UserListInfo) => void
  // onImport: (listInfo: LX.List.MyListInfo, index: number) => void
  // onExport: (listInfo: LX.List.MyListInfo, index: number) => void
  // onSync: (listInfo: LX.List.UserListInfo) => void
  // onRemove: (listInfo: LX.List.UserListInfo) => void
}
export interface MusicMultiAddModalType {
  show: (info: SelectInfo) => void
}

export default forwardRef<MusicMultiAddModalType, MusicMultiAddModalProps>(({ onAdded, hideListIds }, ref) => {
  const t = useI18n()
  const dialogRef = useRef<DialogType>(null)
  const [selectInfo, setSelectInfo] = useState<SelectInfo>(initSelectInfo)
  // 增删之后让列表重新判断一次「已添加」，否则取消添加后按钮还是灰的
  const [refreshToken, setRefreshToken] = useState(0)

  useImperativeHandle(ref, () => ({
    show(selectInfo) {
      setSelectInfo(selectInfo)

      requestAnimationFrame(() => {
        dialogRef.current?.setVisible(true)
      })
    },
  }))

  const handleHide = () => {
    requestAnimationFrame(() => {
      setSelectInfo({ ...selectInfo, selectedList: [] })
    })
  }

  const handleSelect = (listInfo: LX.List.MyListInfo) => {
    if (selectInfo.isMove) {
      dialogRef.current?.setVisible(false)
      void moveListMusics(selectInfo.listId, listInfo.id,
        [...selectInfo.selectedList],
        settingState.setting['list.addMusicLocationType'],
      ).then(() => {
        onAdded?.()
        toast(t('list_edit_action_tip_move_success'))
      }).catch(() => {
        toast(t('list_edit_action_tip_move_failed'))
      })
      return
    }
    // 已经在分组里：再点一次就是取消添加；不在的才加进去
    void getListMusics(listInfo.id).then(existing => {
      const existingIds = new Set(existing.map(music => music.id))
      const existingKeys = new Set(existing.map(music => getMusicMemberKey(music)))
      const selectedIds = new Set(selectInfo.selectedList.map(music => music.id))
      const selectedKeys = new Set(selectInfo.selectedList.map(music => getMusicMemberKey(music)))
      // 这个分组里与本次选中项对应的已有歌曲（取消添加时就删这些）
      const matched = existing.filter(music => selectedIds.has(music.id) || selectedKeys.has(getMusicMemberKey(music)))
      const freshList = selectInfo.selectedList.filter(music => {
        return !existingIds.has(music.id) && !existingKeys.has(getMusicMemberKey(music))
      })
      if (!freshList.length) {
        // 全部都已添加 → 取消添加（从该分组里移除）
        if (!matched.length) {
          toast(t('list_edit_action_tip_exist'))
          return
        }
        void removeListMusics(listInfo.id, matched.map(music => music.id)).then(() => {
          setRefreshToken(token => token + 1)
          onAdded?.()
          toast(t('list_music_removed', { name: listInfo.name }))
        }).catch(() => {
          toast(t('list_edit_action_tip_add_failed'))
        })
        return
      }
      dialogRef.current?.setVisible(false)
      void addListMusics(listInfo.id,
        freshList,
        settingState.setting['list.addMusicLocationType'],
      ).then(() => {
        onAdded?.()
        toast(freshList.length < selectInfo.selectedList.length
          ? t('list_music_partly_added', { count: selectInfo.selectedList.length - freshList.length })
          : t('list_edit_action_tip_add_success'))
      }).catch(() => {
        toast(t('list_edit_action_tip_add_failed'))
      })
    }).catch(() => {
      toast(t('list_edit_action_tip_add_failed'))
    })
  }

  return (
    <Dialog ref={dialogRef} onHide={handleHide}>
      {
        selectInfo.selectedList.length
          ? (<>
              <Title selectedList={selectInfo.selectedList} isMove={selectInfo.isMove} />
              <List listId={selectInfo.listId} hideListIds={hideListIds} refreshToken={refreshToken} selectedList={selectInfo.selectedList} onPress={handleSelect} />
            </>)
          : null
      }
    </Dialog>
  )
})

