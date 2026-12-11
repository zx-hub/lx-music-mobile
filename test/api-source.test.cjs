const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

function transpile(file) {
  return ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
}

// 支持相对路径递归加载：音源中心这几个模块之间互相 import，不能像别的 test 一样全 mock
function loadModule(entry, mocks = {}) {
  const cache = new Map()

  function requireFrom(from) {
    return function require(name) {
      if (name.startsWith('.')) {
        let resolved = path.posix.normalize(path.posix.join(path.posix.dirname(from), name))
        if (!resolved.endsWith('.ts')) resolved += '.ts'
        return load(resolved)
      }
      assert.ok(name in mocks, `Unexpected import: ${name} (from ${from})`)
      return mocks[name]
    }
  }

  function load(file) {
    if (cache.has(file)) return cache.get(file).exports
    const moduleExports = {}
    cache.set(file, { exports: moduleExports })
    vm.runInNewContext(transpile(file), {
      exports: moduleExports,
      module: { exports: moduleExports },
      require: requireFrom(file),
      console: { log() {}, warn() {}, error() {} },
      setTimeout,
      clearTimeout,
    }, { filename: file })
    return moduleExports
  }

  return load(entry)
}

const mirrors = () => loadModule('src/core/apiSourceCenter/mirrors.ts')
const manifest = () => loadModule('src/core/apiSourceCenter/manifest.ts')
const installer = () => loadModule('src/core/apiSourceCenter/installer.ts')

const SCRIPT = `/**
 * @name 长青SVIP音源
 * @description 音源更新
 * @version 1.3.0
 * @author SVIP
 */
const{EVENT_NAMES:_pVHY}=globalThis.lx
`

const makeDeps = (overrides = {}) => {
  let stats = overrides.stats ?? {}
  const calls = { urls: [], imported: [], meta: [] }
  const deps = {
    fetchText: overrides.fetchText ?? (async() => SCRIPT),
    getStats: () => stats,
    saveStats: (next) => { stats = next },
    importScript: async(script) => {
      calls.imported.push(script)
      return { id: 'user_api_1' }
    },
    saveMeta: async(meta) => { calls.meta.push(meta) },
    now: () => 1000,
    ...overrides.extra,
  }
  return { deps, calls, getStats: () => stats }
}

test('镜像 URL：直连与加速站都能拼出 raw 地址', () => {
  const { buildRawUrl, DEFAULT_MIRRORS } = mirrors()
  const direct = DEFAULT_MIRRORS.find(m => m.id == 'direct')
  const ghproxy = DEFAULT_MIRRORS.find(m => m.id == 'ghproxy')
  assert.equal(
    buildRawUrl(direct, 'pdone/lx-music-source', 'changqing/latest.js'),
    'https://raw.githubusercontent.com/pdone/lx-music-source/main/changqing/latest.js',
  )
  assert.equal(
    buildRawUrl(ghproxy, 'pdone/lx-music-source', 'changqing/latest.js'),
    'https://gh-proxy.org/raw.githubusercontent.com/pdone/lx-music-source/main/changqing/latest.js',
  )
  // 带前导斜杠的 path 也要能拼
  assert.ok(buildRawUrl(direct, 'a/b', '/x.js').endsWith('/a/b/main/x.js'))
})

test('镜像排序：退避中的排到最后，连续失败多的靠后', () => {
  const { rankMirrors, DEFAULT_MIRRORS } = mirrors()
  const stats = {
    direct: { success: 0, fail: 5, consecutiveFail: 5, latency: 0, backoffUntil: 5000 },
    ghproxy: { success: 2, fail: 0, consecutiveFail: 0, latency: 900, backoffUntil: 0 },
    ghfast: { success: 1, fail: 0, consecutiveFail: 0, latency: 200, backoffUntil: 0 },
  }
  const ranked = rankMirrors(DEFAULT_MIRRORS, stats, 1000)
  assert.equal(ranked[0].id, 'ghfast', '延迟低的优先')
  assert.equal(ranked[1].id, 'ghproxy')
  assert.equal(ranked[ranked.length - 1].id, 'direct', '退避中的必须排最后')
})

test('镜像记账：成功会清零连续失败并记录延迟', () => {
  const { markResult, emptyStat } = mirrors()
  const prev = { direct: { ...emptyStat(), fail: 2, consecutiveFail: 2 } }
  const next = markResult(prev, 'direct', true, 320, 1000)
  assert.equal(next.direct.consecutiveFail, 0)
  assert.equal(next.direct.success, 1)
  assert.equal(next.direct.latency, 320)
  assert.equal(next.direct.backoffUntil, 0)
})

test('镜像记账：连续失败三次进入 30 分钟退避', () => {
  const { markResult, emptyStat, BACKOFF_DURATION } = mirrors()
  let stats = { direct: emptyStat() }
  stats = markResult(stats, 'direct', false, 0, 1000)
  stats = markResult(stats, 'direct', false, 0, 2000)
  assert.equal(stats.direct.backoffUntil, 0, '两次还不退避')
  stats = markResult(stats, 'direct', false, 0, 3000)
  assert.equal(stats.direct.consecutiveFail, 3)
  assert.equal(stats.direct.backoffUntil, 3000 + BACKOFF_DURATION)
})

test('自定义镜像：补斜杠、去重、丢弃非 http 前缀', () => {
  const { parseCustomMirrors } = mirrors()
  const list = parseCustomMirrors('https://a.com\nftp://b.com\n\nhttps://a.com/\n  https://c.com/  ')
  assert.equal(list.map(m => m.prefix).join('|'), 'https://a.com/|https://c.com/')
  assert.equal(list[0].id, 'custom_1')
})

test('镜像池：没有自定义时就是默认池，有自定义时排在最前', () => {
  const { buildMirrorPool, DEFAULT_MIRRORS } = mirrors()
  assert.equal(buildMirrorPool('').length, DEFAULT_MIRRORS.length)
  const pool = buildMirrorPool('https://a.com/')
  assert.equal(pool.length, DEFAULT_MIRRORS.length + 1)
  // 自定义镜像必须优先命中，否则单次只试 3 个镜像时用户填的通道永远轮不到
  assert.equal(pool[0].id, 'custom_1')
  assert.equal(pool[1].id, DEFAULT_MIRRORS[0].id)
})

test('镜像池：已经下线的加速站不应再占尝试额度', () => {
  const { DEFAULT_MIRRORS, MAX_MIRROR_TRY } = mirrors()
  const ids = DEFAULT_MIRRORS.map(m => m.id)
  for (const dead of ['llkk', 'moeyy', 'ghproxycn', 'api9', 'ghpci']) {
    assert.ok(!ids.includes(dead), `${dead} 已失效，不该留在池子里`)
  }
  // 单次安装只试 MAX_MIRROR_TRY 个，池子里可用站必须够
  assert.ok(DEFAULT_MIRRORS.length >= MAX_MIRROR_TRY)
})

test('远端清单清洗：丢掉缺 key/path 的脏条目，补默认值', () => {
  const { sanitizeRemoteManifest } = manifest()
  const { sources: list, removed } = sanitizeRemoteManifest([
    { key: 'ok', path: 'ok/latest.js' },
    { key: '', path: 'x.js' },
    { key: 'bad', path: '' },
    { key: 'q', path: 'q/latest.js', priority: 'abc' },
    'not-an-object',
  ])
  assert.equal(list.length, 2)
  assert.equal(list[0].name, 'ok', '缺 name 时退回 key')
  assert.equal(list[0].repo, 'pdone/lx-music-source')
  assert.equal(list[1].priority, 999, '非法 priority 兜底')
  assert.equal(removed.length, 0, '老格式纯数组不带 removed')
})

test('远端清单清洗：{sources, removed} 形态能解析，removed 只收非空字符串', () => {
  const { sanitizeRemoteManifest } = manifest()
  const { sources, removed } = sanitizeRemoteManifest({
    sources: [{ key: 'a', path: 'a/latest.js' }],
    removed: ['ikun', '', 3, 'sixyin'],
  })
  assert.equal(sources.length, 1)
  assert.equal(removed.join('|'), 'ikun|sixyin')
  // 脏数据整体丢弃，不能抛异常
  assert.deepEqual(JSON.parse(JSON.stringify(sanitizeRemoteManifest(null))), { sources: [], removed: [] })
  assert.equal(sanitizeRemoteManifest({ removed: 'x' }).removed.length, 0)
})

test('清单合并：removed 里的 key 会被剔除（内置写死的源也能被远端下架）', () => {
  const { mergeManifest } = manifest()
  const builtin = [
    { key: 'a', name: 'A', repo: 'r/r', path: 'a/latest.js', priority: 10 },
    { key: 'ikun', name: 'ikun', repo: 'r/r', path: 'ikun/latest.js', priority: 20 },
  ]
  const remote = [
    { key: 'b', name: 'B', repo: 'r/r', path: 'b/latest.js', priority: 30 },
    { key: 'sixyin', name: 'SixYin', repo: 'r/r', path: 'sixyin/latest.js', priority: 40 },
  ]
  const merged = mergeManifest(builtin, remote, ['ikun', 'sixyin', 'nonexistent'])
  assert.equal(merged.map(i => i.key).join('|'), 'a|b')
})

test('清单合并：远端覆盖同 key、内置独有保留、远端新增追加、按 priority 排序', () => {
  const { mergeManifest } = manifest()
  const builtin = [
    { key: 'a', name: 'A', repo: 'r/r', path: 'a/latest.js', priority: 10 },
    { key: 'b', name: 'B', repo: 'r/r', path: 'b/latest.js', priority: 20 },
  ]
  const remote = [
    { key: 'a', name: 'A2', repo: 'r/r', path: 'a2/latest.js', priority: 5 },
    { key: 'c', name: 'C', repo: 'r/r', path: 'c/latest.js', priority: 30 },
  ]
  const merged = mergeManifest(builtin, remote)
  assert.equal(merged.map(i => i.key).join('|'), 'a|b|c')
  assert.equal(merged[0].name, 'A2')
  assert.equal(merged[0].path, 'a2/latest.js')
})

test('仓库里的远端清单：sources 17 条且不含下架源，removed 里点名了 ikun/sixyin', () => {
  const { sanitizeRemoteManifest } = manifest()
  const raw = JSON.parse(fs.readFileSync(path.join(root, 'assets/api-source-manifest.json'), 'utf8'))
  const { sources, removed } = sanitizeRemoteManifest(raw)
  assert.equal(sources.length, 17)
  assert.ok(!sources.some(i => ['ikun', 'sixyin'].includes(i.key)))
  assert.ok(removed.includes('ikun') && removed.includes('sixyin'))
})

test('默认预选：跳过 hidden，取 priority 最小', () => {
  const { getDefaultKey, splitVisible } = manifest()
  const list = [
    { key: 'x', name: 'X', repo: 'r', path: 'x.js', priority: 1, hidden: true },
    { key: 'y', name: 'Y', repo: 'r', path: 'y.js', priority: 9 },
  ]
  assert.equal(getDefaultKey(list), 'y')
  const { visible, hidden } = splitVisible(list)
  assert.equal(visible.map(i => i.key).join('|'), 'y')
  assert.equal(hidden.map(i => i.key).join('|'), 'x')
})

test('内置清单：17 个音源，key 唯一，path 与 key 对应', () => {
  const { BUILTIN_MANIFEST } = manifest()
  assert.equal(BUILTIN_MANIFEST.length, 17)
  assert.equal(new Set(BUILTIN_MANIFEST.map(i => i.key)).size, 17)
  // ikun / sixyin 在 pdone 仓库已经删了，留着只会 404
  assert.ok(!BUILTIN_MANIFEST.some(i => ['ikun', 'sixyin'].includes(i.key)))
  for (const item of BUILTIN_MANIFEST) {
    assert.equal(item.path, `${item.key}/latest.js`)
    assert.equal(item.repo, 'pdone/lx-music-source')
  }
})

test('脚本校验：合法脚本通过，HTML / 空 / 无 lx 全拒', () => {
  const { validateScript } = installer()
  assert.equal(validateScript(SCRIPT), true)
  assert.equal(validateScript('<html>404</html>'), false)
  assert.equal(validateScript(''), false)
  assert.equal(validateScript(null), false)
  assert.equal(validateScript('/*\n * @name x\n */\nconsole.log(1)'), false)
  // GitHub 对不存在的文件返回 14 字节的纯文本 404 页面，不能当脚本存进库
  assert.equal(validateScript('404: Not Found'), false)
})

test('脚本校验：方括号取 lx 的混淆脚本也要通过', () => {
  const { validateScript } = installer()
  assert.equal(validateScript('/*\n * @name fish\n */\nvar a = globalThis["lx"]'), true)
  assert.equal(validateScript("/*\n * @name fish\n */\nvar a = globalThis['lx'].EVENT_NAMES"), true)
  assert.equal(validateScript('/*\n * @name fish\n */\nvar a = lx.EVENT_NAMES'), false)
})

test('脚本校验：把 lx 写成 \\x6c\\x78 的混淆脚本（野花/野草）也要通过', () => {
  const { validateScript, unescapeLxRef } = installer()
  const flower = '/**\n * @name 野花\n * @version 1\n */\n(function(p,O){let {EVENT_NAMES:O,request:w}=globalThis[\'\\x6c\\x78\'],z=1;})(1,2)'
  assert.equal(validateScript(flower), true)
  const grass = '/**\n * @name 野草\n */\nvar a=globalThis["\\u006c\\u0078"]'
  assert.equal(validateScript(grass), true)
  assert.ok(unescapeLxRef(flower).includes("globalThis['lx']"))
})

test('脚本头解析：版本号与名称', () => {
  const { parseScriptVersion, parseScriptName } = installer()
  assert.equal(parseScriptVersion(SCRIPT), '1.3.0')
  assert.equal(parseScriptName(SCRIPT), '长青SVIP音源')
  assert.equal(parseScriptVersion('<html></html>'), '')
})

test('拉脚本：第一个镜像返回 HTML 时自动换下一个，并记下失败的镜像', async() => {
  const { fetchScript } = installer()
  const { DEFAULT_MIRRORS } = mirrors()
  let call = 0
  const { deps, getStats } = makeDeps({
    fetchText: async() => {
      call += 1
      if (call == 1) return '<html>blocked</html>'
      return SCRIPT
    },
  })
  const result = await fetchScript({ repo: 'pdone/lx-music-source', path: 'changqing/latest.js' }, DEFAULT_MIRRORS, deps)
  assert.ok(result)
  assert.equal(result.text, SCRIPT)
  assert.equal(result.mirrorId, DEFAULT_MIRRORS[1].id, '第二顺位镜像成功')
  const stats = getStats()
  assert.equal(stats[DEFAULT_MIRRORS[0].id].fail, 1)
  assert.equal(stats[DEFAULT_MIRRORS[1].id].success, 1)
})

test('拉脚本：最多试 3 个镜像，全失败返回 null', async() => {
  const { fetchScript } = installer()
  const { DEFAULT_MIRRORS } = mirrors()
  let count = 0
  const { deps, getStats } = makeDeps({
    fetchText: async() => {
      count += 1
      throw new Error('timeout')
    },
  })
  const result = await fetchScript({ repo: 'a/b', path: 'x/latest.js' }, DEFAULT_MIRRORS, deps)
  assert.equal(result, null)
  assert.equal(count, 3, '不应把整个池子都打一遍')
  const stats = getStats()
  const failed = Object.values(stats).reduce((sum, s) => sum + s.fail, 0)
  assert.equal(failed, 3)
})

test('拉脚本：全部镜像在退避中时仍然会尝试', async() => {
  const { fetchScript } = installer()
  const { DEFAULT_MIRRORS } = mirrors()
  const stats = {}
  for (const mirror of DEFAULT_MIRRORS) {
    stats[mirror.id] = { success: 0, fail: 9, consecutiveFail: 9, latency: 0, backoffUntil: 999999 }
  }
  let count = 0
  const { deps } = makeDeps({ stats, fetchText: async() => { count += 1; return SCRIPT } })
  const result = await fetchScript({ repo: 'a/b', path: 'x/latest.js' }, DEFAULT_MIRRORS, deps)
  assert.ok(result)
  assert.equal(count, 1)
})

test('安装：成功后写入 meta（sourceKey / 镜像 / 版本）', async() => {
  const { installFromManifest } = installer()
  const { DEFAULT_MIRRORS } = mirrors()
  const { deps, calls } = makeDeps()
  const item = { key: 'changqing', name: '长青', repo: 'pdone/lx-music-source', path: 'changqing/latest.js', priority: 10 }
  const result = await installFromManifest(item, DEFAULT_MIRRORS, deps)
  assert.ok(result)
  assert.equal(result.info.id, 'user_api_1')
  assert.equal(calls.imported.length, 1)
  assert.equal(calls.meta.length, 1)
  assert.equal(calls.meta[0].sourceKey, 'changqing')
  assert.equal(calls.meta[0].scriptVersion, '1.3.0')
  assert.equal(calls.meta[0].mirrorUsed, DEFAULT_MIRRORS[0].id)
  assert.equal(calls.meta[0].installedAt, 1000)
})

test('安装：全部镜像失败时不导入、不写 meta', async() => {
  const { installFromManifest } = installer()
  const { DEFAULT_MIRRORS } = mirrors()
  const { deps, calls } = makeDeps({ fetchText: async() => { throw new Error('timeout') } })
  const item = { key: 'changqing', name: '长青', repo: 'a/b', path: 'changqing/latest.js', priority: 10 }
  const result = await installFromManifest(item, DEFAULT_MIRRORS, deps)
  assert.equal(result, null)
  assert.equal(calls.imported.length, 0)
  assert.equal(calls.meta.length, 0)
})
