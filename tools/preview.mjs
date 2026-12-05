#!/usr/bin/env node
/**
 * tools/preview.mjs —— 把「鱼塘」渲染成 preview.html + 截图（不用开 DSH）
 *   node tools/preview.mjs            # 拉一次真数据，出 HTML + PNG
 *   node tools/preview.mjs --no-shot  # 只出 HTML
 *
 * 截图用本机无头 Edge（静音），开一个临时 tab，拍完就关。
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderPanelHtml, extractCss } from './render-html.mjs'
import { searchBili } from '../lib/bili.mjs'
import { searchWeb } from '../lib/web.mjs'
import { hotList } from '../lib/hot.mjs'
import { searchPond, pondStats } from '../lib/pond.mjs'
import { biliCookieState } from '../lib/bili.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'preview')
mkdirSync(OUT, { recursive: true })
const QUERY = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '大肥鱼'

const [videos, web, hot] = await Promise.all([
  searchBili(QUERY, { pageSize: 20 }),
  searchWeb(QUERY, { limit: 6 }),
  hotList(),
])
const pond = searchPond(QUERY, 30)
const stats = pondStats()

const status = {
  ok: true,
  douyinCookie: true,
  pond: { total: stats.total, reachable: stats.reachable },
  defaults: { defaultQuery: QUERY },
}
const data = {
  ok: true,
  query: QUERY,
  page: 1,
  videos: { ok: videos.ok, items: videos.items, total: videos.total, pages: videos.pages, hasMore: videos.hasMore, error: videos.error || '' },
  web: { ok: web.ok, items: web.items, error: web.error || '' },
  pond,
}

const css = extractCss()
const panel = (tab) => renderPanelHtml({ status, hot: hot.items.slice(0, 10), data, tab, query: QUERY })
  .replace(/src="\/api\/douyin-search\/img\?u=([^"]+)"/g, (_m, u) => `src="${decodeURIComponent(u)}"`)

const page = (tab) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>鱼塘 · ${tab}</title>
<style>
html,body{margin:0;padding:0;background:#0b0d10;}
body{min-height:100vh;display:flex;justify-content:center;align-items:flex-start;
  font-family:"Segoe UI","Microsoft YaHei",system-ui,-apple-system,sans-serif;color:#e7e9ee;}
.shell{width:760px;padding:26px 26px 30px;}
.topbar{display:flex;align-items:center;gap:8px;margin-bottom:14px;font-size:11px;color:#7d8590;}
.dot{width:6px;height:6px;border-radius:50%;background:#22c55e;display:inline-block;}
${css}
</style></head><body><div class="shell">
<div class="topbar"><span class="dot"></span> DSH · 设置 → 鱼塘（静态预览，数据来自 ${new Date().toLocaleString('zh-CN')}）</div>
${panel(tab)}
</div></body></html>`

const tabs = ['video', 'web', 'pond', 'hot']
for (const tab of tabs) {
  writeFileSync(join(OUT, `preview-${tab}.html`), page(tab))
}
writeFileSync(join(OUT, 'preview.html'), page('video'))
console.log('HTML 已写出：', OUT)

if (process.argv.includes('--no-shot')) process.exit(0)

/* ── 截图：复用 9334 上的无头浏览器 ── */
const PORT = Number(process.env.PREVIEW_PORT || 9334)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function connect(tab) {
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true })
    ws.addEventListener('error', () => rej(new Error('CDP 连不上')), { once: true })
  })
  let id = 0
  const pend = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    const p = pend.get(m.id)
    if (!p) return
    pend.delete(m.id)
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result)
  })
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id
    pend.set(mid, { res, rej })
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
  return { send, close: () => { try { ws.close() } catch { /* ignore */ } } }
}

async function shoot(tabName) {
  const file = join(OUT, `preview-${tabName}.html`)
  const url = 'file:///' + file.replace(/\\/g, '/')
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  if (!r.ok) throw new Error('开 tab 失败：' + r.status)
  const target = await r.json()
  await sleep(2200)
  const c = await connect(target)
  try {
    await c.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(350)
    const hRes = await c.send('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight', returnByValue: true })
    const height = Math.max(600, Math.min(Number(hRes?.result?.value) || 1200, 4000))
    const shot = await c.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: 820, height, scale: 1 },
    })
    writeFileSync(join(OUT, `preview-${tabName}.png`), Buffer.from(shot.data, 'base64'))
    console.log('截图：', join(OUT, `preview-${tabName}.png`), `(${820}×${height})`)
    if (tabName === 'video') {
      const hero = await c.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 820, height: 980, scale: 1 },
      })
      writeFileSync(join(OUT, 'preview-hero.png'), Buffer.from(hero.data, 'base64'))
      console.log('头图：', join(OUT, 'preview-hero.png'))
    }
  } finally {
    c.close()
    await fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {})
  }
}

for (const tab of tabs) {
  try { await shoot(tab) } catch (e) { console.error(`截图 ${tab} 失败：`, e.message) }
}
