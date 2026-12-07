const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

function load(file, mocks = {}, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require(name) { assert.ok(name in mocks, `Unexpected import: ${name}`); return mocks[name] },
    console: { log() {}, warn() {}, error() {} },
    AbortController, setTimeout, clearTimeout, ...globals,
  }, { filename: file })
  return exports
}

const file = (name, size = 1024) => ({ name, path: `/storage/emulated/0/Download/lxmusic/${name}`, isFile: true, size })
const task = (id, fileName, name, singer) => ({
  id,
  status: 'completed',
  filePath: `/storage/emulated/0/Download/lxmusic/${fileName}`,
  fileName,
  total: 2048,
  musicInfo: { id, source: 'kw', name, singer },
})

function loadModule({ files = [], tasks = [], onSet = () => {} } = {}) {
  return load('src/core/download/downloadList.ts', {
    '@/store/player/action': { setDownloadList: onSet },
    '@/core/music/downloader': { getDownloadTasks: () => tasks },
    '@/utils/fs': { readMusicDownloadDirectory: async () => files },
  })
}

test('文件名解析：默认模板是「歌名 - 歌手」', () => {
  const { parseDownloadFileName } = loadModule()
  const a = parseDownloadFileName('晴天 - 周杰伦.mp3')
  assert.equal(a.name, '晴天')
  assert.equal(a.singer, '周杰伦')
  assert.equal(a.ext, 'mp3')
  const b = parseDownloadFileName('七里香 - 周杰伦.flac')
  assert.equal(b.name, '七里香')
  assert.equal(b.singer, '周杰伦')
  assert.equal(b.ext, 'flac')
})

test('文件名解析：没有分隔符时整串当歌名，歌手留空', () => {
  const { parseDownloadFileName } = loadModule()
  const r = parseDownloadFileName('instrumental.mp3')
  assert.equal(r.name, 'instrumental')
  assert.equal(r.singer, '')
  assert.equal(r.ext, 'mp3')
})

test('文件名解析：按最后一个分隔符切分，扩展名大写也能识别', () => {
  const { parseDownloadFileName } = loadModule()
  const c = parseDownloadFileName('A - B - C.FLAC')
  assert.equal(c.name, 'A - B')
  assert.equal(c.singer, 'C')
  assert.equal(c.ext, 'flac')
})

test('构建歌曲信息：非音频文件返回 null', () => {
  const { buildDownloadMusicInfo } = loadModule()
  assert.equal(buildDownloadMusicInfo('/x/cover.jpg', 'cover.jpg'), null)
  assert.equal(buildDownloadMusicInfo('/x/playlist.lxmc', 'playlist.lxmc'), null)
})

test('构建歌曲信息：任务里的歌名歌手优先于文件名', () => {
  const { buildDownloadMusicInfo } = loadModule()
  const info = buildDownloadMusicInfo('/x/unknown-1.mp3', 'unknown-1.mp3', '青花瓷', '周杰伦')
  assert.equal(info.name, '青花瓷')
  assert.equal(info.singer, '周杰伦')
  assert.equal(info.source, 'local')
  assert.equal(info.id, '/x/unknown-1.mp3')
  assert.equal(info.meta.filePath, '/x/unknown-1.mp3')
  assert.equal(info.meta.ext, 'mp3')
})

test('下载队列：任务与目录合并，同一路径不重复且任务信息优先', async() => {
  const { buildDownloadEntries } = loadModule({
    files: [file('晴天 - 周杰伦.mp3'), file('七里香 - 周杰伦.flac'), file('cover.jpg')],
    tasks: [task('kw_1', '晴天 - 周杰伦.mp3', '晴天（Live）', '周杰伦')],
  })
  const entries = await buildDownloadEntries()
  assert.equal(entries.length, 2, 'cover.jpg 不应进队列')
  const hit = entries.find(entry => entry.path.endsWith('晴天 - 周杰伦.mp3'))
  assert.equal(hit.taskId, 'kw_1')
  assert.equal(hit.musicInfo.name, '晴天（Live）')
  assert.equal(entries.find(entry => entry.path.endsWith('七里香 - 周杰伦.flac')).taskId, null)
})

test('下载队列：磁盘上没有记录、但任务已完成时也会补进来', async() => {
  const { buildDownloadEntries } = loadModule({
    files: [],
    tasks: [task('kw_2', '夜曲 - 周杰伦.mp3', '夜曲', '周杰伦')],
  })
  const entries = await buildDownloadEntries()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].size, 2048)
})

test('刷新队列：内容未变化时不重复写入 store', async() => {
  let calls = 0
  const { refreshDownloadList } = loadModule({
    files: [file('晴天 - 周杰伦.mp3')],
    onSet: list => {
      calls++
      assert.equal(list.length, 1)
      assert.equal(list[0].source, 'local')
    },
  })
  await refreshDownloadList()
  await refreshDownloadList()
  assert.equal(calls, 1)
})

test('语言包：新增的设置项与提示文案都存在', () => {
  const keys = ['setting_basic_show_bottom_bar', 'setting_basic_show_bottom_bar_horizontal', 'download_not_ready']
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const lang = JSON.parse(fs.readFileSync(path.join(root, `src/lang/${locale}.json`), 'utf8'))
    for (const key of keys) assert.ok(lang[key], `${locale} 缺少 ${key}`)
  }
})