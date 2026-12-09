import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { confirmDialog, createStyle, toast, checkStoragePermissions, requestStoragePermission } from '@/utils/tools'
import { getMusicDownloadDirectoryPath, readMusicDownloadDirectory, removeMusicDownloadTarget } from '@/utils/fs'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { useNavActiveId } from '@/store/common/hook'
import { BorderWidths } from '@/theme'
import { sizeFormate } from '@/utils'
import { getDownloadTasks, removeDownloadTask } from '@/core/music/downloader'
import { playList } from '@/core/player/player'
import playerState from '@/store/player/state'
import { LIST_IDS } from '@/config/constant'
import { refreshDownloadList, buildDownloadMusicInfo } from '@/core/download/downloadList'
import { addListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import ListMusicMultiAdd from '@/components/MusicMultiAddModal'
import { useMyList } from '@/store/list/hook'
import { buildListMembership, getMusicMemberKey } from '@/utils/listMembership'

const ProgressBar = memo(({ progress }) => {
  const theme = useTheme()
  return (
    <View style={[styles.progressTrack, { backgroundColor: theme['c-primary-light-800-alpha-500'] }]}>
      <View style={[styles.progressBar, { width: `${Math.max(0, Math.min(progress, 1)) * 100}%`, backgroundColor: theme['c-primary'] }]} />
    </View>
  )
})

const IconAction = memo(({ name, onPress, onLongPress, danger = false }) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={[styles.iconBtn, { backgroundColor: danger ? theme['c-primary-background-hover'] : theme['c-button-background'] }]}
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.75}
    >
      <Icon name={name} size={14} color={danger ? theme['c-font'] : theme['c-button-font']} />
    </TouchableOpacity>
  )
})

const BatchButton = memo(({ label, onPress, danger = false, disabled = false }) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={[
        styles.batchBtn,
        {
          backgroundColor: danger ? theme['c-primary-background-hover'] : theme['c-button-background'],
          opacity: disabled ? 0.45 : 1,
        },
      ]}
      disabled={disabled}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <Text size={12} color={danger ? theme['c-font'] : theme['c-button-font']}>{label}</Text>
    </TouchableOpacity>
  )
})

const DownloadRow = memo(({ item, batchMode, selected, groups, onPlay, onAddGroup, onRemoveRecord, onRemoveFile, onToggleSelect }) => {
  const theme = useTheme()
  const sizeText = useMemo(() => {
    if (item.total > 0) return `${sizeFormate(item.downloaded || 0)} / ${sizeFormate(item.total)}`
    if (item.size != null) return sizeFormate(item.size || 0)
    return ''
  }, [item.downloaded, item.size, item.total])
  const isRunning = item.status === 'run' || item.status === 'waiting'
  const isCompleted = item.status === 'completed'
  // 分组名（按列表名分目录时才有）放在最前面，一眼能看出这首歌是从哪个列表下的
  const subtitle = [item.group, item.quality, item.statusText || item.status, sizeText].filter(Boolean).join(' · ')

  // 非批量模式下点整行直接播放（下载没完成时不给播）
  const handlePress = batchMode
    ? () => { onToggleSelect(item) }
    : () => { if (isCompleted) onPlay(item).catch(() => {}) }

  return (
    <TouchableOpacity
      style={[
        styles.row,
        {
          borderColor: selected ? theme['c-primary'] : theme['c-border-background'],
          backgroundColor: selected
            ? theme['c-primary-light-800-alpha-500']
            : (isCompleted ? theme['c-primary-light-800-alpha-500'] : 'rgba(0,0,0,0.03)'),
        },
      ]}
      activeOpacity={0.75}
      onPress={handlePress}
    >
      {batchMode
        ? <Icon
            name={selected ? 'checkbox-marked' : 'checkbox-blank-outline'}
            size={18}
            color={selected ? theme['c-primary-font-active'] : theme['c-font-label']}
          />
        : <Icon name="music" size={16} color={isCompleted ? theme['c-primary-font-active'] : theme['c-primary-font']} />}
      <View style={styles.rowCenter}>
        <Text numberOfLines={1}>{item.name}</Text>
        <Text size={11} color={theme['c-font-label']} numberOfLines={1}>{subtitle}</Text>
        {isRunning ? <ProgressBar progress={item.progress || 0} /> : null}
      </View>
      {
        // 已经加进分组里的歌直接把分组名显示出来，不用再点开弹窗确认
        !batchMode && groups?.length
          ? (
            <View style={styles.groupTags}>
              {groups.slice(0, 2).map(name => (
                <View key={name} style={{ ...styles.groupTag, backgroundColor: theme['c-primary-light-800-alpha-500'] }}>
                  <Text size={11} numberOfLines={1} color={theme['c-primary-font']}>{name}</Text>
                </View>
              ))}
              {groups.length > 2 ? <Text size={11} color={theme['c-font-label']}>+{groups.length - 2}</Text> : null}
            </View>
            )
          : null
      }
      {
        batchMode
          ? null
          : (
            <View style={styles.rowActions}>
              {isCompleted ? <IconAction name="add_folder" onPress={() => { onAddGroup(item).catch(() => {}) }} /> : null}
              {item.path
                ? <IconAction
                    name="remove"
                    danger
                    onPress={() => { onRemoveRecord(item).catch(() => {}) }}
                    onLongPress={() => { onRemoveFile(item).catch(() => {}) }}
                  />
                : null}
            </View>
            )
      }
    </TouchableOpacity>
  )
})

// 进入下载页时补一次存储权限，避免已下载的文件因为没权限而显示为空
let storagePermissionRequested = false
const ensureStoragePermission = async() => {
  if (storagePermissionRequested) return
  storagePermissionRequested = true
  if (await checkStoragePermissions()) return
  await requestStoragePermission()
}

const normalizePath = (path = '') => path.replace(/\\/g, '/')
const EMPTY_GROUPS = []
const HIDE_LIST_IDS = [LIST_IDS.DEFAULT]

export default () => {
  const t = (key, options) => global.i18n.t(key, options)
  const theme = useTheme()
  const navActiveId = useNavActiveId()
  const listMusicMultiAddRef = useRef(null)
  const [isLoading, setLoading] = useState(false)
  const [files, setFiles] = useState([])
  const [tasks, setTasks] = useState([])
  const [batchMode, setBatchMode] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState([])
  const [membership, setMembership] = useState(() => new Map())

  // 「最近播放」是自动收歌的临时列表，不参与分组展示，也不出现在加入分组弹窗里
  const myList = useMyList()
  const groupListIds = useMemo(() => myList.filter(info => info.id != LIST_IDS.DEFAULT).map(info => info.id).join(','), [myList])
  const groupLists = useMemo(() => myList.filter(info => info.id != LIST_IDS.DEFAULT), [myList])

  const rebuildMembership = useCallback(async() => {
    try {
      const map = await buildListMembership(groupLists)
      setMembership(map)
    } catch {
      setMembership(new Map())
    }
  }, [groupLists])

  useEffect(() => {
    if (navActiveId !== 'nav_download') return
    rebuildMembership().catch(() => {})
  }, [navActiveId, groupListIds, rebuildMembership])

  useEffect(() => {
    const handleListMusicUpdate = () => {
      if (navActiveId == 'nav_download') rebuildMembership().catch(() => {})
    }
    global.app_event.on('myListMusicUpdate', handleListMusicUpdate)
    return () => {
      global.app_event.off('myListMusicUpdate', handleListMusicUpdate)
    }
  }, [navActiveId, rebuildMembership])

  const downloadRoot = useMemo(() => normalizePath(getMusicDownloadDirectoryPath()), [])

  // 文件放在列表子目录里时，第一层目录名就是「分组」（即当初下载时所在列表名）
  const getGroupName = useCallback((path) => {
    const normalized = normalizePath(path)
    if (!normalized.startsWith(`${downloadRoot}/`)) return ''
    const rel = normalized.slice(downloadRoot.length + 1)
    const index = rel.indexOf('/')
    return index > 0 ? rel.slice(0, index) : ''
  }, [downloadRoot])

  const refresh = useCallback(async(showLoading = false) => {
    if (showLoading) setLoading(true)
    try {
      const taskList = getDownloadTasks()
      await ensureStoragePermission()
      const fileList = await readMusicDownloadDirectory()
      setTasks(taskList)
      setFiles(fileList.filter(item => item.isFile))
    } catch {
      setTasks(getDownloadTasks())
      setFiles([])
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (navActiveId == 'nav_download') {
      refresh(true).catch(() => {})
    }
  }, [navActiveId, refresh])

  useEffect(() => {
    const handleDownloadListUpdate = () => {
      if (navActiveId == 'nav_download') {
        refresh(false).catch(() => {})
      }
    }
    global.app_event.on('downloadListUpdate', handleDownloadListUpdate)
    return () => {
      global.app_event.off('downloadListUpdate', handleDownloadListUpdate)
    }
  }, [navActiveId, refresh])

  const mergedList = useMemo(() => {
    const taskItems = tasks.map(task => ({
      key: `task:${task.id}`,
      taskId: task.id,
      name: task.musicInfo.name,
      singer: task.musicInfo.singer,
      memberKey: getMusicMemberKey(task.musicInfo),
      path: task.filePath,
      group: getGroupName(task.filePath),
      status: task.status,
      statusText: task.errorMessage || task.statusText,
      progress: task.progress,
      downloaded: task.downloaded,
      total: task.total,
      quality: task.quality,
      size: task.total || null,
    }))
    const taskPaths = new Set(taskItems.map(item => normalizePath(item.path)).filter(Boolean))
    const fileItems = files
      .filter(item => !taskPaths.has(normalizePath(item.path)))
      .map(item => {
        // 目录里可能混有封面、歌词等非音频文件，解析不出音乐信息的直接跳过
        const musicInfo = buildDownloadMusicInfo(item.path, item.name)
        if (!musicInfo) return null
        return {
          key: `file:${item.path}`,
          taskId: null,
          // 展示解析后的「歌名 - 歌手」，而不是带后缀的原始文件名
          name: musicInfo.singer ? `${musicInfo.name} - ${musicInfo.singer}` : musicInfo.name,
          singer: musicInfo.singer,
          memberKey: getMusicMemberKey(musicInfo),
          path: item.path,
          group: getGroupName(item.path),
          status: 'completed',
          statusText: '已下载',
          progress: 1,
          downloaded: item.size,
          total: item.size,
          quality: '',
          size: item.size,
        }
      })
      .filter(Boolean)
    return [...taskItems, ...fileItems]
  }, [files, tasks, getGroupName])

  // 批量选中项在列表刷新后可能已不存在，过滤掉避免误删
  const selectedItems = useMemo(() => {
    const map = new Map(mergedList.map(item => [item.key, item]))
    return selectedKeys.map(key => map.get(key)).filter(Boolean)
  }, [mergedList, selectedKeys])

  // 所有操作都按「本地文件条目」处理：下载下来的就是本地歌曲，可直接加进我喜欢/自建列表
  // 歌名与歌手从文件名解析，避免把列表里展示用的「歌名 - 歌手」当成歌名存进去
  const toLocalMusicInfo = (item) => {
    const fileName = (item.path || '').split(/\/|\\/).at(-1) ?? item.name
    return buildDownloadMusicInfo(item.path, fileName)
  }

  const handleRefreshPress = () => {
    refresh(false)
      .then(() => {
        toast(t('download_refreshed'))
      })
      .catch(() => {})
  }

  const handleToggleBatchMode = () => {
    setBatchMode(prev => {
      if (prev) setSelectedKeys([])
      return !prev
    })
  }

  const handleToggleSelect = (item) => {
    setSelectedKeys(prev => prev.includes(item.key) ? prev.filter(key => key !== item.key) : [...prev, item.key])
  }

  const handleSelectAll = () => {
    setSelectedKeys(prev => prev.length === mergedList.length ? [] : mergedList.map(item => item.key))
  }

  const handlePlay = async(item) => {
    if (!item.path) return
    let index = playerState.downloadList.findIndex(m => m.id == item.path)
    if (index < 0) {
      await refreshDownloadList()
      index = playerState.downloadList.findIndex(m => m.id == item.path)
    }
    if (index < 0) {
      toast(t('download_not_ready'), 'long')
      return
    }
    await playList(LIST_IDS.DOWNLOAD, index)
  }

  // 行上的「添加到分组」：打开分组选择弹窗，可加到「我的收藏」或任意自建分组
  const handleAddGroup = async(item) => {
    const musicInfo = toLocalMusicInfo(item)
    if (!musicInfo) {
      toast(t('download_not_ready'), 'long')
      return
    }
    listMusicMultiAddRef.current?.show({
      selectedList: [musicInfo],
      listId: '',
      isMove: false,
    })
  }

  const handleBatchLike = async() => {
    const musicInfos = selectedItems.map(toLocalMusicInfo).filter(Boolean)
    if (!musicInfos.length) return
    await addListMusics(LIST_IDS.LOVE, musicInfos, settingState.setting['list.addMusicLocationType'])
    toast(`已添加 ${musicInfos.length} 首到「我喜欢」`)
    setSelectedKeys([])
  }

  const handleBatchAddToList = () => {
    const musicInfos = selectedItems.map(toLocalMusicInfo).filter(Boolean)
    if (!musicInfos.length) return
    listMusicMultiAddRef.current?.show({
      selectedList: musicInfos,
      listId: '',
      isMove: false,
    })
  }

  const handleRemoveRecord = async(item) => {
    if (item.taskId) {
      if (!await confirmDialog({
        title: '删除下载记录',
        message: `确定删除 ${item.name} 的下载记录吗？\n长按删除按钮可直接删除文件。`,
      })) return
      await removeDownloadTask(item.taskId, false)
    } else {
      await handleRemoveFile(item)
      return
    }
    await refresh(false)
  }

  const handleRemoveFile = async(item) => {
    if (!item.path) return
    if (!await confirmDialog({
      title: '删除下载文件',
      message: `确定删除 ${item.name} 吗？`,
    })) return
    if (item.taskId) {
      await removeDownloadTask(item.taskId, true)
    } else {
      await removeMusicDownloadTarget(item.path)
      global.app_event.downloadListUpdate()
    }
    await refresh(false)
  }

  const handleBatchRemove = async(removeFiles) => {
    const items = selectedItems.filter(item => removeFiles ? item.path : item.taskId)
    if (!items.length) {
      toast(removeFiles ? '选中的条目没有文件' : '选中的条目没有下载记录', 'long')
      return
    }
    if (!await confirmDialog({
      title: removeFiles ? '批量删除下载文件' : '批量删除下载记录',
      message: removeFiles
        ? `确定删除选中的 ${items.length} 个文件吗？删除后无法恢复。`
        : `确定删除选中的 ${items.length} 条下载记录吗？文件会保留。`,
    })) return
    let removed = 0
    for (const item of items) {
      try {
        if (item.taskId) await removeDownloadTask(item.taskId, removeFiles)
        else if (removeFiles) await removeMusicDownloadTarget(item.path)
        removed++
      } catch (err) {
        console.warn('batch remove failed', err)
      }
    }
    if (!removeFiles) global.app_event.downloadListUpdate()
    setSelectedKeys([])
    await refresh(false)
    toast(`已处理 ${removed} 项`)
  }

  const allSelected = mergedList.length > 0 && selectedKeys.length === mergedList.length

  return (
    <View style={styles.container}>
      <View style={[
        styles.header,
        { borderBottomColor: theme['c-border-background'] },
      ]}>
        <Text style={styles.title} size={17}>{batchMode ? `已选 ${selectedItems.length} 项` : t('nav_download')}</Text>
        <View style={styles.headerActions}>
          {batchMode
            ? (
              <TouchableOpacity style={styles.refreshBtn} onPress={handleSelectAll} activeOpacity={0.75}>
                <Text size={12}>{allSelected ? '取消全选' : '全选'}</Text>
              </TouchableOpacity>
              )
            : null}
          <TouchableOpacity style={styles.refreshBtn} onPress={handleToggleBatchMode} activeOpacity={0.75}>
            <Text size={12}>{batchMode ? '完成' : '批量管理'}</Text>
          </TouchableOpacity>
          {batchMode
            ? null
            : (
              <TouchableOpacity style={styles.refreshBtn} onPress={handleRefreshPress} activeOpacity={0.75}>
                <Text size={12}>{t('download_refresh')}</Text>
              </TouchableOpacity>
              )}
        </View>
      </View>
      {
        isLoading
          ? <Text style={styles.tip} color={theme['c-font-label']}>{t('download_loading')}</Text>
          : mergedList.length
            ? (
              <FlatList
                data={mergedList}
                contentContainerStyle={styles.list}
                keyExtractor={item => item.key}
                renderItem={({ item }) => (
                  <DownloadRow
                    item={item}
                    batchMode={batchMode}
                    selected={selectedKeys.includes(item.key)}
                    groups={membership.get(item.memberKey) || EMPTY_GROUPS}
                    onPlay={handlePlay}
                    onAddGroup={handleAddGroup}
                    onRemoveRecord={handleRemoveRecord}
                    onRemoveFile={handleRemoveFile}
                    onToggleSelect={handleToggleSelect}
                  />
                )}
              />
              )
            : <Text style={styles.tip} color={theme?.['c-font-label']}>{t('download_empty')}</Text>
      }
      {
        batchMode
          ? (
            <View style={[styles.batchBar, { borderTopColor: theme['c-border-background'], backgroundColor: theme['c-content-background'] }]}>
              <BatchButton label="加入我喜欢" onPress={() => { handleBatchLike().catch(() => {}) }} disabled={!selectedItems.length} />
              <BatchButton label="加入列表" onPress={handleBatchAddToList} disabled={!selectedItems.length} />
              <BatchButton label="删除记录" onPress={() => { handleBatchRemove(false).catch(() => {}) }} disabled={!selectedItems.length} />
              <BatchButton label="删除文件" danger onPress={() => { handleBatchRemove(true).catch(() => {}) }} disabled={!selectedItems.length} />
            </View>
            )
          : null
      }
      <ListMusicMultiAdd
        ref={listMusicMultiAddRef}
        hideListIds={HIDE_LIST_IDS}
        onAdded={() => {
          setSelectedKeys([])
          rebuildMembership().catch(() => {})
        }}
      />
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    borderBottomWidth: BorderWidths.normal,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 10,
    paddingHorizontal: 14,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontWeight: '700',
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  list: {
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  row: {
    borderWidth: BorderWidths.normal,
    borderRadius: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowCenter: {
    flex: 1,
    paddingLeft: 8,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  groupTags: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
    maxWidth: 360,
  },
  groupTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    marginLeft: 6,
    maxWidth: 150,
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  batchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: BorderWidths.normal,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  batchBtn: {
    flex: 1,
    marginHorizontal: 4,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 4,
    borderRadius: 4,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressBar: {
    height: '100%',
    borderRadius: 4,
  },
  tip: {
    textAlign: 'center',
    paddingVertical: 24,
  },
})
