/**
 * lib/pond.mjs —— 把「刷抖音」攒下来的足迹读成可搜索的鱼塘
 * ============================================================================
 * 三个来源（都只读 / 本地）：
 *   1. <douyin-home>/seen.md       判重表：`- <视频id> · <一句话结论> · <链接>`
 *   2. <douyin-home>/out/*.md      日报：`### <id>` 段落 + `- <id> · <note>` 行
 *   3. <fish-home>/saved.jsonl     在面板里点「存进鱼塘」存下的
 * 找不到目录就返回空塘，**不报错**（新机器第一次用很正常）。
 * ============================================================================
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { douyinHome, savedFile } from './paths.mjs'
import { scoreDoc, stripHtml, tokensOf } from './text.mjs'

const isId = (s) => /^\d{15,20}$/.test(String(s || '').trim())

function docOf({ id, url, title, note, source, date, author, stats }) {
  return {
    id: id || '',
    url: url || (id ? `https://www.douyin.com/video/${id}` : ''),
    title: stripHtml(title || ''),
    note: stripHtml(note || ''),
    source,
    date: date || '',
    author: author || '',
    stats: stats || '',
  }
}

/** `- 7692… · 推荐：猫片，转/赞 0.56 顶格 · https://…` */
function parseSeenLine(line, date) {
  const m = /^\s*[-*]\s+(\d{15,20})\s*·\s*(.+)$/.exec(line)
  if (!m) return null
  const rest = m[2].trim()
  const urlM = /(https?:\/\/\S+)/.exec(rest)
  const url = urlM ? urlM[1] : ''
  const body = urlM ? rest.slice(0, urlM.index).trim() : rest
  const note = body.replace(/[·\s]+$/, '')
  return docOf({ id: m[1], url, title: note, note: '', source: 'seen', date })
}

export function parseSeen(text) {
  const docs = []
  let date = ''
  for (const line of String(text || '').split(/\r?\n/)) {
    const d = /^##\s+(\d{4}-\d{2}-\d{2})/.exec(line)
    if (d) { date = d[1]; continue }
    const doc = parseSeenLine(line, date)
    if (doc) docs.push(doc)
  }
  return docs
}

/** 日报：`### <id>` 段落优先，其次 `- <id> · …` 行 */
export function parseDigest(text, fileDate = '') {
  const src = String(text || '')
  const docs = []
  const seen = new Set()
  const heading = /^###\s+(\d{15,20})\s*$/gm
  const marks = []
  let m
  while ((m = heading.exec(src))) marks.push({ id: m[1], start: m.index, bodyStart: heading.lastIndex })
  for (let i = 0; i < marks.length; i++) {
    const end = i + 1 < marks.length ? marks[i + 1].start : src.length
    const block = src.slice(marks[i].bodyStart, end)
    const lines = block.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
    let title = ''
    let author = ''
    let stats = ''
    const reasons = []
    for (const line of lines) {
      if (/^🔗/.test(line)) continue
      if (/^📊/.test(line)) { stats = line.replace(/^📊\s*/, ''); continue }
      const why = /^\*\*(为什么值得|一句话)\*\*[：:]\s*(.+)$/.exec(line)
      if (why) { reasons.push(why[2].replace(/\*\*/g, '').trim()); continue }
      if (!title) {
        const clean = line.replace(/\*\*/g, '').replace(/^[-*]\s+/, '')
        const parts = clean.split(/\s*·\s*/)
        title = parts[0].trim()
        const at = parts.find((p) => p.trim().startsWith('@'))
        if (at) author = at.trim().slice(1)
        continue
      }
      if (reasons.length < 3 && !/^#/.test(line)) reasons.push(line.replace(/\*\*/g, '').replace(/^[-*]\s+/, '').trim())
    }
    if (!title && !reasons.length) continue
    docs.push(docOf({
      id: marks[i].id,
      title: title || marks[i].id,
      note: reasons.join(' '),
      source: 'digest',
      date: fileDate,
      author,
      stats,
    }))
    seen.add(marks[i].id)
  }
  for (const line of src.split(/\r?\n/)) {
    const doc = parseSeenLine(line, fileDate)
    if (doc && !seen.has(doc.id)) { docs.push(doc); seen.add(doc.id) }
  }
  return docs
}

export function readSaved() {
  const f = savedFile()
  if (!existsSync(f)) return []
  const out = []
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const j = JSON.parse(line)
      if (!j || !(j.url || j.id)) continue
      out.push(docOf({
        id: j.id,
        url: j.url,
        title: j.title || j.url,
        note: j.note || '',
        source: 'saved',
        date: String(j.at || '').slice(0, 10),
        author: j.author || '',
        stats: j.stats || '',
      }))
    } catch { /* 坏行跳过 */ }
  }
  return out
}

let cached = null
let cachedAt = 0

/** 刚存了一条收藏：让下一次读塘立刻重读，别等 60 秒缓存 */
export function invalidatePond() { cachedAt = 0 }

/** 读整口塘（60 秒内复用） */
export function loadPond({ force = false } = {}) {
  if (!force && cached && Date.now() - cachedAt < 60_000) return cached
  const docs = []
  const sources = []
  try {
    const home = douyinHome()
    const seenFile = join(home, 'seen.md')
    if (existsSync(seenFile)) {
      docs.push(...parseSeen(readFileSync(seenFile, 'utf8')))
      sources.push({ name: 'seen.md', count: docs.length })
    }
    const outDir = join(home, 'out')
    if (existsSync(outDir)) {
      let n = 0
      for (const name of readdirSync(outDir)) {
        if (!/^\d{4}-\d{2}-\d{2}\.md$/.test(name)) continue
        try {
          const text = readFileSync(join(outDir, name), 'utf8')
          const got = parseDigest(text, name.slice(0, 10))
          n += got.length
          docs.push(...got)
        } catch { /* 单个文件坏了不影响别的 */ }
      }
      sources.push({ name: 'out/*.md', count: n })
    }
  } catch { /* 没有抖音家目录 = 空塘 */ }
  const saved = readSaved()
  if (saved.length) sources.push({ name: 'saved.jsonl', count: saved.length })
  docs.push(...saved)

  // 同一个 id 只留信息最全的那条（digest / saved 优先于 seen）
  const rank = { saved: 3, digest: 2, seen: 1 }
  const byKey = new Map()
  for (const d of docs) {
    const key = d.id || d.url
    if (!key) continue
    const old = byKey.get(key)
    if (!old) { byKey.set(key, d); continue }
    const better = rank[d.source] > rank[old.source]
    if (better) byKey.set(key, { ...old, ...d, note: d.note || old.note, title: d.title || old.title })
    else byKey.set(key, { ...d, ...old, note: old.note || d.note, title: old.title || d.title })
  }
  const list = [...byKey.values()]
  list.sort((a, b) => String(b.date).localeCompare(String(a.date)))
  cached = { docs: list, sources, builtAt: new Date().toISOString() }
  cachedAt = Date.now()
  return cached
}

export function searchPond(query, limit = 30) {
  const q = String(query || '').trim()
  const { docs } = loadPond()
  if (!q) return { total: 0, items: docs.slice(0, limit) }
  const tokens = tokensOf(q)
  const scored = []
  for (const d of docs) {
    const s = scoreDoc(d, q, tokens)
    if (s > 0) scored.push({ ...d, score: s })
  }
  scored.sort((a, b) => b.score - a.score || String(b.date).localeCompare(String(a.date)))
  return { total: scored.length, items: scored.slice(0, limit) }
}

export function pondStats() {
  const { docs, sources, builtAt } = loadPond()
  const bySource = {}
  for (const d of docs) bySource[d.source] = (bySource[d.source] || 0) + 1
  return { ok: true, total: docs.length, bySource, sources, builtAt, home: douyinHome(), reachable: existsSync(douyinHome()) }
}
