/**
 * lib/bili.mjs —— B 站公开搜索（视频）
 * ============================================================================
 * 为什么是 B 站：抖音 web 的搜索被风控挡死（搜索页永远停在「验证码中间页」；
 * general/search 带 Cookie + a_bogus 也是 2483「请先登录」）。实测三条路都不通，
 * 所以「真视频 + 封面 + 播放量」这一格用 B 站公开搜索顶上 —— 它不用登录，
 * 只要先访问一次首页拿 buvid3/b_nut 这两块饼干。
 *
 * 协议：GET /x/web-interface/search/type?search_type=video
 *   - 不带 Cookie → 412 Precondition Failed
 *   - 带首页暖出来的 buvid3 + b_nut → code 0
 * ============================================================================
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { request, requestJson } from './http.mjs'
import { biliCookieFile, ensureHome } from './paths.mjs'
import { cleanTitle, durationLabel, formatCount } from './text.mjs'

const HOME = 'https://www.bilibili.com'
const API = 'https://api.bilibili.com/x/web-interface/search/type'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const KEEP = ['buvid3', 'buvid4', 'b_nut', 'b_lsid', '_uuid', 'buvid_fp', 'CURRENT_FNVAL']

let memory = null

function readCookieFile() {
  try {
    const j = JSON.parse(readFileSync(biliCookieFile(), 'utf8'))
    if (j && j.cookie && Date.now() - Number(j.at || 0) < 12 * 3600 * 1000) return j.cookie
  } catch { /* 没有就现暖 */ }
  return ''
}

function saveCookieFile(cookie) {
  try {
    ensureHome()
    mkdirSync(dirname(biliCookieFile()), { recursive: true })
    writeFileSync(biliCookieFile(), JSON.stringify({ cookie, at: Date.now() }))
  } catch { /* 存不下就只放内存 */ }
}

export async function warmCookie() {
  const r = await request(HOME, { headers: { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-CN,zh;q=0.9' }, timeout: 15000 })
  if (!r.ok) return { ok: false, error: `暖 Cookie 失败：HTTP ${r.status || r.error}` }
  const jar = {}
  const setCookies = typeof r.headers?.getSetCookie === 'function' ? r.headers.getSetCookie() : []
  for (const line of setCookies) {
    const pair = String(line).split(';')[0]
    const i = pair.indexOf('=')
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim()
  }
  const cookie = KEEP.filter((k) => jar[k]).map((k) => `${k}=${jar[k]}`).join('; ')
  if (!cookie) return { ok: false, error: '暖 Cookie 没拿到 buvid3（B 站可能改了首页）' }
  memory = cookie
  saveCookieFile(cookie)
  return { ok: true, cookie }
}

async function getCookie({ force = false } = {}) {
  if (!force && memory) return memory
  const cached = readCookieFile()
  if (cached) { memory = cached; return cached }
  const w = await warmCookie()
  return w.ok ? w.cookie : ''
}

/** 面板「状态」用：现在有没有一块暖好的饼干（不触发网络） */
export function biliCookieState() {
  const cookie = memory || readCookieFile()
  return { ok: Boolean(cookie), chars: cookie.length }
}

function picOf(p) {  const s = String(p || '')
  if (!s) return ''
  if (s.startsWith('//')) return 'https:' + s
  if (s.startsWith('http')) return s
  return 'https:' + s
}

/** 一条 B 站搜索结果 → 面板/工具用的形状 */
export function mapItem(it) {
  const bvid = String(it.bvid || '')
  const url = bvid ? `https://www.bilibili.com/video/${bvid}` : String(it.arcurl || '')
  const play = Number(it.play) || 0
  const danmaku = Number(it.danmaku ?? it.video_review) || 0
  return {
    kind: 'video',
    source: 'bilibili',
    id: bvid,
    bvid,
    url,
    title: cleanTitle(it.title) || bvid,
    author: String(it.author || it.uname || ''),
    cover: picOf(it.pic),
    play,
    playLabel: formatCount(play),
    danmaku,
    danmakuLabel: formatCount(danmaku),
    duration: durationLabel(it.duration),
    pubdate: it.pubdate ? new Date(Number(it.pubdate) * 1000).toISOString() : '',
    description: cleanTitle(it.description || '').slice(0, 160),
    tags: cleanTitle(it.tag || ''),
    ad: Boolean(it.is_union_video),
  }
}

/**
 * @returns {Promise<{ok:boolean,items:Array,total:number,page:number,pages:number,hasMore:boolean,error?:string}>}
 */
export async function searchBili(query, { page = 1, pageSize = 20 } = {}) {
  const q = String(query || '').trim()
  if (!q) return { ok: false, items: [], total: 0, page, pages: 0, hasMore: false, error: '空关键词' }
  const p = Math.max(1, Math.min(Number(page) || 1, 50))
  const ps = Math.max(1, Math.min(Number(pageSize) || 20, 30))
  let lastErr = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    const cookie = await getCookie({ force: attempt > 0 })
    if (!cookie) { lastErr = '拿不到 B 站匿名 Cookie'; continue }
    const url = `${API}?search_type=video&keyword=${encodeURIComponent(q)}&page=${p}&page_size=${ps}`
    const r = await requestJson(url, {
      headers: {
        Referer: `https://search.bilibili.com/all?keyword=${encodeURIComponent(q)}`,
        Origin: HOME,
        Cookie: cookie,
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
      timeout: 15000,
    })
    if (r.json && r.json.code === 0) {
      const list = Array.isArray(r.json.data?.result) ? r.json.data.result : []
      const items = list.filter((x) => x && (x.type === 'video' || x.bvid)).map(mapItem)
      const total = Number(r.json.data?.numResults) || items.length
      const pages = Math.max(1, Math.ceil(total / ps))
      return { ok: true, items, total, page: p, pages, hasMore: p < pages && items.length > 0 }
    }
    const code = r.json?.code
    lastErr = r.json ? `B 站返回 ${code} ${r.json.message || ''}` : (r.error || `HTTP ${r.status}`)
    if (code !== -412 && code !== -352) break
  }
  return { ok: false, items: [], total: 0, page: p, pages: 0, hasMore: false, error: lastErr || 'B 站搜索失败' }
}
