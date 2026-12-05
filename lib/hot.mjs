/**
 * lib/hot.mjs —— 抖音热榜（真实、实时）
 * ============================================================================
 * 用的是**不签名**的只读接口 `/aweme/v1/web/hot/search/list/`（「刷抖音」插件
 * 五周来一直用它，不会碰写接口）。需要一份抖音 Cookie —— 直接复用
 * `刷抖音` 插件已经存好的那份（<douyin-home>/douyin_cookie.txt），不额外要登录。
 * ============================================================================
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { requestJson } from './http.mjs'
import { cacheFile, douyinHome } from './paths.mjs'
import { formatCount } from './text.mjs'

const ENDPOINT = 'https://www.douyin.com/aweme/v1/web/hot/search/list/'
const COMMON = 'device_platform=webapp&aid=6383&channel=channel_pc_web&pc_client_type=1'
  + '&version_code=170400&version_name=17.4.0&cookie_enabled=true&screen_width=1920&screen_height=1080'
  + '&browser_language=zh-CN&browser_platform=Win32&browser_name=Chrome&browser_version=140.0.0.0&platform=PC'
const TTL = 5 * 60 * 1000

let memory = { at: 0, data: null }

export function readDouyinCookie() {
  const f = join(douyinHome(), 'douyin_cookie.txt')
  try { if (existsSync(f)) return readFileSync(f, 'utf8').trim() } catch { /* ignore */ }
  return ''
}

function cacheRead() {
  try { return JSON.parse(readFileSync(cacheFile('hot'), 'utf8')) } catch { return null }
}

function cacheWrite(data) {
  try {
    mkdirSync(dirname(cacheFile('hot')), { recursive: true })
    writeFileSync(cacheFile('hot'), JSON.stringify({ at: Date.now(), data }))
  } catch { /* 写不下不影响 */ }
}

function mapWords(json) {
  const raw = json?.data?.word_list || json?.word_list || []
  return raw.map((w, i) => {
    const word = String(w.word || w.sentence_word || '').trim()
    const hot = Number(w.hot_value) || 0
    return {
      rank: i + 1,
      word,
      hot,
      hotLabel: hot ? formatCount(hot) : '',
      sentenceId: String(w.sentence_id || ''),
      label: String(w.label || w.word_cover?.title || ''),
      url: `https://www.douyin.com/search/${encodeURIComponent(word)}`,
    }
  }).filter((x) => x.word)
}

/**
 * @returns {Promise<{ok:boolean,items:Array,error?:string,stale?:boolean,cachedAt?:number}>}
 */
export async function hotList({ force = false } = {}) {
  if (!force && memory.data && Date.now() - memory.at < TTL) return { ok: true, items: memory.data, cachedAt: memory.at }
  const cookie = readDouyinCookie()
  const url = `${ENDPOINT}?${COMMON}&detail_list=1&source=6&board_type=0&board_sub_type=&verifyFp=&fp=`
  const r = await requestJson(url, {
    headers: {
      Referer: 'https://www.douyin.com/',
      Cookie: cookie,
      'Accept-Language': 'zh-CN,zh;q=0.9',
    },
    timeout: 15000,
  })
  const items = mapWords(r.json)
  if (items.length) {
    memory = { at: Date.now(), data: items }
    cacheWrite(items)
    return { ok: true, items, cachedAt: memory.at }
  }
  const disk = cacheRead()
  if (disk?.data?.length) {
    return { ok: true, items: disk.data, stale: true, cachedAt: disk.at, error: r.json ? `抖音返回 ${r.json.status_code} ${r.json.status_msg || ''}` : (r.error || `HTTP ${r.status}`) }
  }
  const why = !cookie
    ? '没有抖音 Cookie —— 装「刷抖音」插件并登录一次（或把 Cookie 粘到它设置页）'
    : (r.json ? `抖音返回 ${r.json.status_code} ${r.json.status_msg || ''}` : (r.error || `HTTP ${r.status}`))
  return { ok: false, items: [], error: why }
}
