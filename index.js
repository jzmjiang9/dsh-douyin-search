/**
 * dsh-douyin-search —— host 半端
 * ============================================================================
 * 灵感来自一张抖音搜索结果页：一个搜索框 + 一排「大家都在搜」+ 一列卡片。
 *
 * 现实是：抖音 web 的搜索**被风控挡死**（2026-12-05 实测三条路都不通）：
 *   ① 搜索页 → 永远停在「验证码中间页」（无头 / 有头静音窗口都一样）
 *   ② general/search 带 Cookie + a_bogus → 200 但 status_code 2483「请先登录，再继续搜索吧」
 *   ③ 从视频页上下文让页面自己签 → 页面根本不发搜索 XHR
 * 所以这一页把「搜索页」做成了**拼桌**，四格各用能拿到的最好的源：
 *
 *   视频  B 站公开搜索（真视频、真封面、真播放量，匿名可用）
 *   网页  Bing RSS（不用 key）
 *   鱼塘  「刷抖音」插件攒在本机的足迹（seen.md / out/*.md / 收藏）
 *   热榜  抖音实时热榜（不签名的只读接口，复用刷抖音的 Cookie）
 *
 * 所有网络请求都走 lib/http.mjs（永不抛），单格失败只影响那一格。
 * ============================================================================
 */
import { loadHostDeps } from './lib/hostdeps.mjs'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { searchBili, biliCookieState } from './lib/bili.mjs'
import { searchWeb } from './lib/web.mjs'
import { hotList, readDouyinCookie } from './lib/hot.mjs'
import { searchPond, pondStats, invalidatePond } from './lib/pond.mjs'
import { saveItem, listSaved } from './lib/saved.mjs'
import { ensureHome, homeDir, douyinHome } from './lib/paths.mjs'
import { request } from './lib/http.mjs'

const hostDeps = await loadHostDeps()
const z = hostDeps.z
const defineTool = hostDeps.defineTool

export const name = 'douyin-search'
/** tools 是硬依赖（没工具这插件没意义）；webServer 只有桌面/网页版有，缺了只是没面板 */
export const inject = ['tools']
export const optional = ['webServer']

const DEFAULTS = {
  /** 面板打开时先替用户搜一个词 —— 就是那张灵感页上的词 */
  defaultQuery: '大肥鱼',
  videoCount: 20,
  webCount: 6,
  hotCount: 10,
  /** 搜索结果缓存几分钟（B 站/网页会限流，别每敲一次都打） */
  cacheMinutes: 10,
}

const clampInt = (v, min, max, fallback) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(min, Math.min(Math.round(n), max)) : fallback
}

export const Config = !z ? undefined : z.object({
  defaultQuery: z.string().default(DEFAULTS.defaultQuery).extra('volatile', true),
  videoCount: z.natural().default(DEFAULTS.videoCount).extra('volatile', true),
  webCount: z.natural().default(DEFAULTS.webCount).extra('volatile', true),
  hotCount: z.natural().default(DEFAULTS.hotCount).extra('volatile', true),
  cacheMinutes: z.natural().default(DEFAULTS.cacheMinutes).extra('volatile', true),
})

const textOutput = {
  schema: { type: 'object', properties: {}, additionalProperties: true },
  render: (_args, value) => [{
    type: 'text',
    text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  }],
}

const safe = (v) => {
  if (v === undefined || v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v
  try { return JSON.parse(JSON.stringify(v)) } catch { return String(v) }
}

const sendJson = (res, code, obj) => {
  const body = JSON.stringify(obj)
  res.statusCode = code
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(body)
}

const readBody = (req) => new Promise((resolve) => {
  let raw = ''
  req.on('data', (c) => { raw += c; if (raw.length > 1_000_000) raw = raw.slice(0, 1_000_000) })
  req.on('end', () => {
    try { resolve(raw ? JSON.parse(raw) : {}) } catch { resolve({}) }
  })
  req.on('error', () => resolve({}))
})

/** 只允许 B 站图床，别让 /img 变成任意 URL 代理 */
function allowedImage(url) {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return false
    return /(^|\.)hdslb\.com$/.test(u.hostname)
      || /(^|\.)bilibili\.com$/.test(u.hostname)
      || /(^|\.)biliimg\.com$/.test(u.hostname)
  } catch { return false }
}

export function apply(ctx, config) {
  const cfg = {
    ...DEFAULTS,
    ...(config && typeof config === 'object' ? config : {}),
  }
  cfg.videoCount = clampInt(cfg.videoCount, 6, 30, DEFAULTS.videoCount)
  cfg.webCount = clampInt(cfg.webCount, 0, 12, DEFAULTS.webCount)
  cfg.hotCount = clampInt(cfg.hotCount, 5, 30, DEFAULTS.hotCount)
  cfg.cacheMinutes = clampInt(cfg.cacheMinutes, 0, 120, DEFAULTS.cacheMinutes)
  cfg.defaultQuery = String(cfg.defaultQuery || DEFAULTS.defaultQuery).trim().slice(0, 60) || DEFAULTS.defaultQuery

  try { ensureHome() } catch { /* 家建不出来也不致命，收藏时再报 */ }

  // 桌面版的 console 看不见，就把挂载过程写一份到家里 —— 404 时先看这个文件
  const logFile = join(homeDir(), 'plugin.log')
  const log = (msg) => {
    try { ctx.logger?.info?.(`[fish-search] ${msg}`) } catch { /* 没有 logger 就算了 */ }
    try { appendFileSync(logFile, `${new Date().toISOString()}  ${msg}\n`) } catch { /* 写不下就算了 */ }
  }
  const startedAt = new Date().toISOString()
  for (const n of hostDeps.notes) log(n)
  log(`启动 pid=${process.pid} 家=${homeDir()} 足迹=${douyinHome()} 默认词=${cfg.defaultQuery}`)

  /** 同一个词 10 分钟内只打一次外网 */
  const cache = new Map()
  const cacheTtl = cfg.cacheMinutes * 60_000

  async function doSearch(query, page = 1) {
    const q = String(query || '').trim()
    if (!q) return { ok: false, error: '先给个关键词', query: q }
    const key = `${q}|${page}`
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < cacheTtl) return { ...hit.value, cached: true }
    const t0 = Date.now()
    const [videos, web, pond] = await Promise.all([
      searchBili(q, { page, pageSize: cfg.videoCount }),
      cfg.webCount > 0 ? searchWeb(q, { limit: cfg.webCount }) : Promise.resolve({ ok: true, items: [] }),
      Promise.resolve(searchPond(q, 30)),
    ])
    const value = {
      ok: true,
      query: q,
      page,
      elapsed: Date.now() - t0,
      videos: { ok: videos.ok, items: videos.items, total: videos.total, page: videos.page, pages: videos.pages, hasMore: videos.hasMore, error: videos.error || '' },
      web: { ok: web.ok, items: web.items, total: web.total || 0, error: web.error || '' },
      pond: pond,
    }
    cache.set(key, { at: Date.now(), value })
    if (cache.size > 40) cache.delete(cache.keys().next().value)
    return value
  }

  /* ───────────────────────── HTTP 面板 ───────────────────────── */

  const handle = async (req, res, url) => {
    const path = url.pathname.replace(/^\/api\/douyin-search/, '') || '/'
    const q = url.searchParams

    if (req.method === 'GET' && (path === '/' || path === '/status')) {
      return sendJson(res, 200, {
        ok: true,
        version: '0.1.1',
        pid: process.pid,
        startedAt,
        route: true,
        home: homeDir(),
        douyinHome: douyinHome(),
        pond: pondStats(),
        bili: biliCookieState(),
        douyinCookie: Boolean(readDouyinCookie()),
        defaults: { defaultQuery: cfg.defaultQuery, videoCount: cfg.videoCount, webCount: cfg.webCount, hotCount: cfg.hotCount },
        sources: {
          video: 'B 站公开搜索（抖音 web 搜索被风控挡死，见插件说明）',
          web: 'Bing RSS',
          pond: '本机「刷抖音」足迹',
          hot: '抖音实时热榜（只读、不签名）',
        },
      })
    }

    if (req.method === 'GET' && path === '/hot') {
      const limit = clampInt(q.get('limit'), 1, 30, cfg.hotCount)
      const r = await hotList({ force: q.get('force') === '1' })
      return sendJson(res, 200, {
        ok: r.ok,
        items: r.items.slice(0, limit),
        total: r.items.length,
        stale: Boolean(r.stale),
        error: r.error || '',
        cachedAt: r.cachedAt || 0,
      })
    }

    if (req.method === 'GET' && path === '/search') {
      const query = (q.get('q') || cfg.defaultQuery).trim()
      const page = clampInt(q.get('page'), 1, 20, 1)
      const r = await doSearch(query, page)
      return sendJson(res, 200, r)
    }

    if (req.method === 'GET' && path === '/saved') {
      return sendJson(res, 200, { ok: true, items: listSaved(clampInt(q.get('limit'), 1, 200, 50)) })
    }

    if (req.method === 'POST' && path === '/save') {
      const body = await readBody(req)
      const r = saveItem(body?.item, String(body?.note || '').slice(0, 500))
      if (r.ok) invalidatePond()
      return sendJson(res, 200, { ...r, saved: r.ok })
    }

    if (req.method === 'GET' && path === '/img') {
      const target = q.get('u') || ''
      if (!allowedImage(target)) { res.statusCode = 400; res.end('bad image url'); return }
      const r = await request(target, {
        redirect: 'manual',
        binary: true,
        timeout: 15000,
        headers: { Referer: 'https://www.bilibili.com/', Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
      })
      const type = String(r.headers?.get?.('content-type') || '')
      if (!r.ok || !r.buffer?.length || !type.startsWith('image/')) { res.statusCode = 404; res.end('image unavailable'); return }
      if (r.buffer.length > 5 * 1024 * 1024) { res.statusCode = 413; res.end('image too large'); return }
      res.statusCode = 200
      res.setHeader('content-type', type)
      res.setHeader('cache-control', 'public, max-age=86400')
      res.end(r.buffer)
      return
    }

    return sendJson(res, 404, { ok: false, error: `unknown ${req.method} ${path}` })
  }

  const tool = (spec) => ctx.tools.register(defineTool({
    ...spec,
    output: textOutput,
    async execute(args, exec) { return safe(await spec.execute(args, exec)) },
  }))

  /* ───────────────────────── 给 agent 的工具 ───────────────────────── */

  tool({
    name: 'douyin_search',
    description: '⭐ 鱼塘搜索：给一个关键词，同时捞三样东西 —— B 站视频（真封面/播放量）、网页结果、以及本机「刷抖音」攒下的足迹（你看过/记过的抖音视频）。'
      + '抖音官方网页搜索被风控挡死（验证码页 + 2483），所以视频来自 B 站公开搜索；热榜另用 douyin_hot。',
    parameters: {
      query: { type: 'string', description: '关键词，比如「大肥鱼」' },
      page: { type: 'number', description: '视频第几页（默认 1）' },
    },
    async execute(args = {}) {
      const r = await doSearch(args.query || cfg.defaultQuery, clampInt(args.page, 1, 20, 1))
      if (!r.ok) return r
      const pickVideo = (v) => ({ title: v.title, author: v.author, play: v.playLabel, duration: v.duration, url: v.url, cover: v.cover })
      return {
        ok: true,
        query: r.query,
        elapsed_ms: r.elapsed,
        videos: { ok: r.videos.ok, total: r.videos.total, has_more: r.videos.hasMore, error: r.videos.error, items: r.videos.items.slice(0, 6).map(pickVideo) },
        web: { ok: r.web.ok, error: r.web.error, items: r.web.items.slice(0, 5).map((w) => ({ title: w.title, host: w.host, url: w.url, snippet: w.snippet })) },
        pond: { total: r.pond.total, items: r.pond.items.slice(0, 5).map((p) => ({ title: p.title, note: p.note, date: p.date, url: p.url })) },
        note: '视频来自 B 站公开搜索；pond 是本机刷抖音的足迹；抖音官方搜索不可用，不要承诺「搜到抖音站内结果」',
      }
    },
  })

  tool({
    name: 'douyin_hot',
    description: '看抖音实时热榜（只读、不签名，复用「刷抖音」的 Cookie）。给的是现在真正在榜的词 + 热度，点链接就是抖音搜索。',
    parameters: {
      limit: { type: 'number', description: '要几条（默认 10，最多 30）' },
    },
    async execute(args = {}) {
      const limit = clampInt(args.limit, 1, 30, cfg.hotCount)
      const r = await hotList()
      if (!r.ok) return { ok: false, error: r.error, hint: '没 Cookie 的话，先在「刷抖音」设置页登录一次' }
      return {
        ok: true,
        stale: Boolean(r.stale),
        items: r.items.slice(0, limit).map((w) => ({ rank: w.rank, word: w.word, hot: w.hotLabel, url: w.url })),
      }
    },
  })

  tool({
    name: 'douyin_pond',
    description: '只搜自己的鱼塘：在「刷抖音」攒下的判重表 / 日报 / 收藏里找关键词，回答「我是不是刷到过 XX」。不联网。',
    parameters: {
      query: { type: 'string', description: '要找的词，比如「猫」「捕鱼」' },
      limit: { type: 'number', description: '要几条（默认 10，最多 30）' },
    },
    async execute(args = {}) {
      const r = searchPond(String(args.query || '').trim(), clampInt(args.limit, 1, 30, 10))
      return { ok: true, total: r.total, items: r.items.map((p) => ({ id: p.id, title: p.title, note: p.note, date: p.date, url: p.url, source: p.source })) }
    },
  })

  /* ───────────────────────── 挂到宿主 ───────────────────────── */

  /**
   * 🔴 2026-12-05 修：面板一直 404。
   *    根因：`optional: ['webServer']` + `ctx.get('webServer')` 是**抢跑** ——
   *    webServer 是异步 init（要 listen 完才 ready），插件 apply 可能比它早，
   *    取到 null 就静默跳过注册，面板所有 /api/douyin-search/* 都 404。
   *    ✅ 正解（照着 dsh-xdpool / modlens 的写法）：`ctx.inject(['webServer'], scope => …)`
   *    会等 service ready 再执行回调，Desktop 启动顺序再也弄不丢路由。
   */
  let routeMounted = false
  const registerRoute = (scope) => {
    const ws = (() => {
      try { return scope?.webServer || scope.get('webServer') } catch { return null }
    })()
    if (!ws || typeof ws.register !== 'function') {
      log('webServer 作用域里没有 register —— 面板接口挂不上')
      return
    }
    try {
      const effect = typeof scope.effect === 'function' ? scope.effect.bind(scope) : ctx.effect.bind(ctx)
      effect(() => ws.register({
        kind: 'prefix',
        path: '/api/douyin-search',
        handler: async (req, res) => {
          try {
            await handle(req, res, new URL(req.url, 'http://127.0.0.1'))
          } catch (e) {
            sendJson(res, 500, { ok: false, error: e?.message ?? String(e) })
          }
        },
      }), 'fish-search: /api/douyin-search 路由')
      routeMounted = true
      log('HTTP 路由已挂载：/api/douyin-search')
    } catch (e) {
      log(`HTTP 路由没挂上：${e?.message ?? e}`)
    }
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (scope) => registerRoute(scope))
  } else {
    registerRoute(ctx)
  }

  ctx.effect(() => () => { cache.clear() }, 'fish-search: 收摊时清搜索缓存')

  log(`已挂载：3 个工具（douyin_search / douyin_hot / douyin_pond），面板路由=${routeMounted ? '已注册' : '等 webServer'}`)
}

export { DEFAULTS }
