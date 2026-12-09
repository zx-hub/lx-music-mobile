import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import { toast } from '@/utils/tools'
import Title from './Title'
import List from './List'
import { useI18n } from '@/lang'
import { addListMusics, moveListMusics } from '@/core/list'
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
    // 已经在分组里的歌不再重复添加，并给出提示
    void getListMusics(listInfo.id).then(existing => {
      const existingIds = new Set(existing.map(music => music.id))
      const existingKeys = new Set(existing.map(music => getMusicMemberKey(music)))
      const freshList = selectInfo.selectedList.filter(music => {
        return !existingIds.has(music.id) && !existingKeys.has(getMusicMemberKey(music))
      })
      if (!freshList.length) {
        toast(t('list_edit_action_tip_exist'))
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
              <List listId={selectInfo.listId} hideListIds={hideListIds} selectedList={selectInfo.selectedList} onPress={handleSelect} />
            </>)
          : null
      }
    </Dialog>
  )
})

