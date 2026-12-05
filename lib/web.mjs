/**
 * lib/web.mjs —— 网页结果（Bing 的 RSS 出口，不用 key、不用登录）
 * ============================================================================
 * 只用来补「网页」那一个格子：搜「大肥鱼」时，视频在 B 站，百科/贴吧/知乎/
 * 表情包仓库这些在网页里。RSS 是 Bing 公开的出口，比抓 HTML 稳。
 * ============================================================================
 */
import { request } from './http.mjs'
import { decodeEntities, hostOf, stripHtml } from './text.mjs'

function pick(block, tag) {
  const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(block)
  if (!m) return ''
  return decodeEntities(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')).trim()
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

/** Bing 的 pubDate 有时是 RFC822，有时是本地化「周六, 05 12月 2026」——统一成 YYYY-MM-DD，认不出就空着 */
export function normalizeDate(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  const pad = (n) => String(n).padStart(2, '0')
  const year = (/20\d{2}/.exec(s) || [])[0] || String(new Date().getFullYear())

  // 中文日期别交给 Date 解析：它会把「12月」当成时区/月份乱猜
  if (/[月日周星期]/.test(s)) {
    let m = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/.exec(s)
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
    m = /(\d{1,2})\s*月\s*(\d{1,2})(?!\d)\s*日?/.exec(s)
    if (m) return `${year}-${pad(m[1])}-${pad(m[2])}`
    m = /(\d{1,2})\s+(\d{1,2})\s*月\s*(\d{4})/.exec(s)
    if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`
    return ''
  }

  const d = new Date(s)
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10)
  let m = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s)
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(s)
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}`
  return ''
}

/** RSS → 条目（没依赖，正则够用；Bing 这个出口格式很稳定） */
export function parseRss(xml) {
  const src = String(xml || '')
  if (!/<rss[\s>]/i.test(src)) return []
  const out = []
  const re = /<item[\s>][\s\S]*?<\/item>/gi
  let m
  while ((m = re.exec(src))) {
    const block = m[0]
    const title = stripHtml(pick(block, 'title'))
    const link = pick(block, 'link')
    if (!title || !link) continue
    out.push({
      kind: 'web',
      source: 'bing',
      title,
      url: link,
      host: hostOf(link),
      snippet: stripHtml(pick(block, 'description')).slice(0, 220),
      date: normalizeDate(pick(block, 'pubDate')),
    })
  }
  return out
}

let jar = ''
let jarAt = 0

/** Bing 也会看 Cookie：先访问一次首页，之后 RSS 稳得多（30 分钟内复用） */
async function bingCookie() {
  if (jar && Date.now() - jarAt < 30 * 60 * 1000) return jar
  const r = await request('https://www.bing.com/', { headers: { Accept: 'text/html' }, timeout: 12000 })
  const set = typeof r.headers?.getSetCookie === 'function' ? r.headers.getSetCookie() : []
  jar = set.map((c) => String(c).split(';')[0]).join('; ')
  jarAt = Date.now()
  return jar
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function searchWeb(query, { limit = 8 } = {}) {
  const q = String(query || '').trim()
  if (!q) return { ok: false, items: [], error: '空关键词' }
  // ⚠️ Bing 这个 RSS 出口会**间歇性返回空 body**（同一秒里一次 0 字节、下一次又是完整 XML）。
  //    实测：先暖一次首页 Cookie + 隔 350ms 重试，基本就稳了；换 setlang / mkt 也轮着空。
  const cookie = await bingCookie()
  const variants = ['&setlang=zh-CN', '&mkt=zh-CN', '', '&cc=CN']
  let last = ''
  let cookieNow = cookie
  for (let i = 0; i < 6; i++) {
    if (i > 0) await sleep(450)
    if (i === 3) { jar = ''; cookieNow = await bingCookie() }   // 连着空就换一块新饼干
    const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&count=20${variants[i % variants.length]}`
    const r = await request(url, {
      headers: { Accept: 'application/rss+xml,text/xml,*/*', ...(cookieNow ? { Cookie: cookieNow } : {}) },
      timeout: 15000,
    })
    if (!r.ok || !r.text) { last = r.error || `HTTP ${r.status}`; continue }
    const items = parseRss(r.text)
    if (!items.length) { last = 'Bing 返回了空 body（风控抖动）'; continue }
    // 同一个域名最多两条，别整页都是同一个站
    const perHost = new Map()
    const kept = []
    for (const it of items) {
      const n = perHost.get(it.host) || 0
      if (n >= 2) continue
      perHost.set(it.host, n + 1)
      kept.push(it)
      if (kept.length >= Math.max(1, Math.min(limit, 20))) break
    }
    return { ok: true, items: kept, total: items.length }
  }
  return { ok: false, items: [], error: last || 'Bing 没返回结果' }
}
