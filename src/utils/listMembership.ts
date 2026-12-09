import { getListMusics } from '@/utils/listManage'

const normalize = (value?: string) => String(value ?? '').toLowerCase().replace(/\s/g, '')

// 本地歌和在线歌的 id 不一定一致，按「歌名 + 歌手」判断是不是同一首；
// 早期加进分组的本地歌把歌名存成了「歌名 - 歌手」，这里统一把后缀去掉再比
export const getMusicMemberKey = (musicInfo?: { name?: string, singer?: string }) => {
  const singer = String(musicInfo?.singer ?? '')
  let name = String(musicInfo?.name ?? '')
  if (singer && name.endsWith(` - ${singer}`)) name = name.slice(0, -singer.length - 3)
  return `${normalize(name)}|${normalize(singer)}`
}

// key -> 包含这首歌的分组名列表
export type ListMembership = Map<string, string[]>

export const buildListMembership = async(lists: LX.List.MyListInfo[]): Promise<ListMembership> => {
  const membership: ListMembership = new Map()
  for (const list of lists) {
    let musics: LX.Music.MusicInfo[] = []
    try {
      musics = await getListMusics(list.id)
    } catch {
      continue
    }
    for (const music of musics) {
      const key = getMusicMemberKey(music)
      const names = membership.get(key)
      if (names) {
        if (!names.includes(list.name)) names.push(list.name)
      } else {
        membership.set(key, [list.name])
      }
    }
  }
  return membership
}

// 弹出「加入分组」时判断哪些分组已经包含所选歌曲
export const getListIdsContainMusic = async(lists: LX.List.MyListInfo[], musicKeys: Set<string>) => {
  const hitIds: Record<string, boolean> = {}
  await Promise.all(lists.map(async list => {
    let musics: LX.Music.MusicInfo[] = []
    try {
      musics = await getListMusics(list.id)
    } catch {
      return
    }
    hitIds[list.id] = musics.length > 0 && musics.some(music => musicKeys.has(getMusicMemberKey(music)))
  }))
  return hitIds
}
