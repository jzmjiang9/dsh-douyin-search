/**
 * test/host.mjs —— 不开 DSH，用假宿主把插件「装」一遍
 *   node test/host.mjs
 * 验证：apply() 不炸、3 个工具注册上了、HTTP 路由能返回、图片代理能出图。
 */
import { apply } from '../index.js'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

// 用临时家目录，别把「测试收藏」写进使用者真正的鱼塘
const TEST_HOME = join(tmpdir(), 'fish-host-test-' + process.pid)
mkdirSync(TEST_HOME, { recursive: true })
process.env.FISH_HOME = TEST_HOME

const tools = new Map()
let route = null

const fakeWs = {
  register: (r) => { route = r; return () => { route = null } },
}

const ctx = {
  logger: { info: (m) => console.log('[host]', m) },
  tools: { register: (t) => { tools.set(t.name, t); return t } },
  get: (name) => (name === 'webServer' ? fakeWs : undefined),
  effect: (fn) => { const d = fn(); return () => { try { d?.() } catch { /* ignore */ } } },
  webServer: fakeWs,
}

// 真宿主是 ctx.inject(['webServer'], scope => …) 等 service ready；这里直接同步回调
ctx.inject = (deps, cb) => cb(ctx)

apply(ctx, { defaultQuery: '大肥鱼' })

console.log('\n工具：', [...tools.keys()].join(', '))
console.log('路由：', route?.path, route?.kind)

const call = (method, url) => new Promise((resolve) => {
  const res = {
    statusCode: 0,
    headers: {},
    setHeader(k, v) { this.headers[k] = v },
    end(body) { resolve({ status: this.statusCode, headers: this.headers, body: Buffer.isBuffer(body) ? body : String(body) }) },
  }
  route.handler({ method, url, on: () => {} }, res)
})

const status = await call('GET', '/api/douyin-search/status')
const statusJson = JSON.parse(status.body)
console.log('\n/status:', status.status, 'pond=', statusJson.pond.total, 'cookie=', statusJson.douyinCookie, 'bili=', statusJson.bili.ok)

const hot = await call('GET', '/api/douyin-search/hot?limit=5')
const hotJson = JSON.parse(hot.body)
console.log('/hot:', hot.status, 'ok=', hotJson.ok, 'items=', hotJson.items.map((x) => x.word).slice(0, 3), hotJson.error || '')

const search = await call('GET', '/api/douyin-search/search?q=' + encodeURIComponent('大肥鱼'))
const sj = JSON.parse(search.body)
console.log('/search:', search.status, 'videos=', sj.videos?.items?.length, 'web=', sj.web?.items?.length, 'pond=', sj.pond?.total)
console.log('  first video:', sj.videos?.items?.[0]?.title, '|', sj.videos?.items?.[0]?.playLabel, '|', sj.videos?.items?.[0]?.cover?.slice(0, 50))

if (sj.videos?.items?.[0]?.cover) {
  const img = await call('GET', '/api/douyin-search/img?u=' + encodeURIComponent(sj.videos.items[0].cover))
  console.log('/img:', img.status, img.headers['content-type'], img.body.length, 'bytes')
}

const tool = tools.get('douyin_search')
const r = await tool.execute({ query: '大肥鱼' }, {})
console.log('\ntool douyin_search:', r.ok, 'videos=', r.videos?.items?.length, 'web=', r.web?.items?.length, 'pond=', r.pond?.total)

const pondTool = tools.get('douyin_pond')
const p = await pondTool.execute({ query: '猫', limit: 3 }, {})
console.log('tool douyin_pond:', p.ok, 'total=', p.total, 'first=', p.items?.[0]?.title)

const hotTool = tools.get('douyin_hot')
const ht = await hotTool.execute({ limit: 3 }, {})
console.log('tool douyin_hot:', ht.ok, ht.items?.map((x) => x.word).join(' / '), ht.error || '')

const saved = await new Promise((resolve) => {
  const res = {
    statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v },
    end(b) { resolve(JSON.parse(String(b))) },
  }
  const body = JSON.stringify({ item: { title: '测试收藏', url: 'https://www.bilibili.com/video/BVtest', source: 'bilibili', bvid: 'BVtest', author: 'tester' } })
  const req = { method: 'POST', url: '/api/douyin-search/save', on: (ev, cb) => { if (ev === 'data') cb(body); if (ev === 'end') cb() } }
  route.handler(req, res)
})
console.log('/save:', saved.ok, saved.already ? '(already)' : '')
