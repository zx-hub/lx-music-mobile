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
    AbortController, setTimeout, clearTimeout, Date,
    ...globals,
  }, { filename: file })
  return exports
}

const musicInfo = {
  id: 'kw_123',
  name: '晴天',
  singer: '周杰伦',
  source: 'kw',
  interval: '04:29',
  meta: { songId: '123', albumName: '叶惠美', picUrl: '', qualitys: ['320k'], _qualitys: { '320k': {} } },
}
const toggledMusicInfo = {
  ...musicInfo,
  id: 'tx_456',
  source: 'tx',
}

const createHarness = (setting, options = {}) => {
  const captured = { options: null, findOtherSource: 0, toggleCalls: [] }
  const settingState = { setting }
  const contentTypes = options.contentTypes ?? {}
  const mod = load('src/core/music/downloadInfo.ts', {
    './utils': {
      async handleGetOnlineMusicUrl(args) {
        captured.options = args
        if (options.apiError) throw new Error(options.apiError)
        return {
          url: options.url ?? 'https://example.com/a.mp3',
          quality: options.returnedQuality ?? args.quality,
          musicInfo,
          isFromCache: false,
        }
      },
      async getOtherSource() {
        captured.findOtherSource++
        if (options.otherSourceError) throw options.otherSourceError
        return options.otherSource ?? [toggledMusicInfo]
      },
      async getOnlineOtherSourceMusicUrl(args) {
        captured.toggleCalls.push({ retryedSource: [...args.retryedSource], quality: args.quality })
        if (options.toggleError) throw options.toggleError
        return {
          url: options.toggledUrl ?? 'https://example.com/b.mp3',
          quality: options.toggledQuality ?? args.quality,
          musicInfo: toggledMusicInfo,
          isFromCache: false,
        }
      },
    },
    '@/utils/download': {
      getDownloadContentLength: () => 1024,
      getDownloadExtension: () => 'mp3',
    },
    '@/store/setting/state': settingState,
  }, {
    global: {
      lx: { qualityList: { kw: ['128k', '320k'], tx: ['128k', '320k'] } },
      i18n: { t: key => key },
    },
    fetch: async(url) => ({
      ok: true,
      headers: { get: name => (name === 'content-type' ? (contentTypes[url] ?? 'audio/mpeg') : null) },
    }),
  })
  return { mod, captured, settingState }
}

test('自动换源下载：开关关闭时锁死原始来源', async() => {
  const { mod, captured } = createHarness({ 'download.isUseOtherSource': false })
  const result = await mod.resolveDownloadSelection(musicInfo, '320k')
  assert.equal(captured.options.allowToggleSource, false)
  assert.equal(result.url, 'https://example.com/a.mp3')
  assert.equal(result.quality, '320k')
})

test('自动换源下载：开关打开时允许切换到其他来源', async() => {
  const { mod, captured } = createHarness({ 'download.isUseOtherSource': true })
  await mod.resolveDownloadSelection(musicInfo, '320k')
  assert.equal(captured.options.allowToggleSource, true)
})

test('自动换源下载：设置变更立即生效，不需要重建模块', async() => {
  const { mod, captured, settingState } = createHarness({ 'download.isUseOtherSource': false })
  await mod.resolveDownloadSelection(musicInfo, '320k')
  assert.equal(captured.options.allowToggleSource, false)
  settingState.setting['download.isUseOtherSource'] = true
  await mod.resolveDownloadSelection(musicInfo, '320k')
  assert.equal(captured.options.allowToggleSource, true)
})

test('自动换源下载：换源后音质被篡改仍然报错', async() => {
  const { mod } = createHarness({ 'download.isUseOtherSource': true })
  const broken = load('src/core/music/downloadInfo.ts', {
    './utils': {
      handleGetOnlineMusicUrl: async() => ({ url: 'https://example.com/a.mp3', quality: '128k', musicInfo, isFromCache: false }),
    },
    '@/utils/download': { getDownloadContentLength: () => 1024, getDownloadExtension: () => 'mp3' },
    '@/store/setting/state': { setting: { 'download.isUseOtherSource': true } },
  }, {
    global: { lx: { qualityList: { kw: ['128k', '320k'] } }, i18n: { t: key => key } },
    fetch: async() => ({ ok: true, headers: { get: () => 'audio/mpeg' } }),
  })
  await assert.rejects(() => broken.resolveDownloadSelection(musicInfo, '320k'), /download_quality_mismatch/)
  assert.ok(mod)
})

test('自动换源下载：链接不是音频且开关关闭时直接报错，不换源', async() => {
  const { mod, captured } = createHarness({ 'download.isUseOtherSource': false }, {
    contentTypes: { 'https://example.com/a.mp3': 'text/html; charset=utf-8' },
  })
  await assert.rejects(() => mod.resolveDownloadSelection(musicInfo, '320k'), /download_failed/)
  assert.equal(captured.findOtherSource, 0)
  assert.equal(captured.toggleCalls.length, 0)
})

test('自动换源下载：链接不是音频且开关打开时切到其他来源重试一次', async() => {
  const { mod, captured } = createHarness({ 'download.isUseOtherSource': true }, {
    contentTypes: {
      'https://example.com/a.mp3': 'text/html; charset=utf-8',
      'https://example.com/b.mp3': 'audio/mpeg',
    },
  })
  const result = await mod.resolveDownloadSelection(musicInfo, '320k')
  assert.equal(captured.toggleCalls.length, 1)
  assert.deepEqual(captured.toggleCalls[0].retryedSource, ['kw'])
  assert.equal(result.url, 'https://example.com/b.mp3')
  assert.equal(result.resolvedSource, 'tx')
  assert.equal(result.source, 'kw')
})

test('自动换源下载：换源后仍然不是音频时只重试一次就报错', async() => {
  const { mod, captured } = createHarness({ 'download.isUseOtherSource': true }, {
    contentTypes: {
      'https://example.com/a.mp3': 'application/json',
      'https://example.com/b.mp3': 'text/plain',
    },
  })
  await assert.rejects(() => mod.resolveDownloadSelection(musicInfo, '320k'), /download_failed/)
  assert.equal(captured.findOtherSource, 1)
  assert.equal(captured.toggleCalls.length, 1)
})

test('自动换源下载：没有可换的来源或换源取链失败时，报下载失败', async() => {
  const none = createHarness({ 'download.isUseOtherSource': true }, {
    otherSource: [],
    contentTypes: { 'https://example.com/a.mp3': 'text/html' },
  })
  await assert.rejects(() => none.mod.resolveDownloadSelection(musicInfo, '320k'), /download_failed/)
  assert.equal(none.captured.toggleCalls.length, 0)

  const failed = createHarness({ 'download.isUseOtherSource': true }, {
    toggleError: new Error('toggle_source_failed'),
    contentTypes: { 'https://example.com/a.mp3': 'text/html' },
  })
  await assert.rejects(() => failed.mod.resolveDownloadSelection(musicInfo, '320k'), /download_failed/)
})