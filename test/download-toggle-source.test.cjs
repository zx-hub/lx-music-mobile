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

const createHarness = (setting) => {
  const captured = { options: null }
  const settingState = { setting }
  const mod = load('src/core/music/downloadInfo.ts', {
    './utils': {
      handleGetOnlineMusicUrl: async(options) => {
        captured.options = options
        return { url: 'https://example.com/a.mp3', quality: '320k', musicInfo, isFromCache: false }
      },
    },
    '@/utils/download': {
      getDownloadContentLength: () => 1024,
      getDownloadExtension: () => 'mp3',
    },
    '@/store/setting/state': settingState,
  }, {
    global: {
      lx: { qualityList: { kw: ['128k', '320k'] } },
      i18n: { t: key => key },
    },
    fetch: async() => ({ ok: true, headers: { get: () => 'audio/mpeg' } }),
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
