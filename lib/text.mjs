/**
 * lib/text.mjs —— 纯函数：洗文本、切词、打分、数字好看一点
 */

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '“', rdquo: '”', hellip: '…', middot: '·', mdash: '—',
}

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    return ENTITIES[code.toLowerCase()] ?? m
  })
}

export function stripHtml(s) {
  return decodeEntities(String(s ?? '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
}

/** B 站标题里会带 <em class="keyword">…</em>，统一洗掉 */
export const cleanTitle = stripHtml

/** 中文取整串 + 二元组，英文取单词 */
export function tokensOf(query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return []
  const out = new Set()
  for (const part of q.split(/[\s,，。;；、/|+]+/).filter(Boolean)) {
    out.add(part)
    if (/^[\u4e00-\u9fa5]+$/.test(part) && part.length > 2) {
      for (let i = 0; i < part.length - 1; i++) out.add(part.slice(i, i + 2))
    }
  }
  return [...out]
}

/** 本地足迹打分：整串命中权重最高，其次词命中 */
export function scoreDoc(doc, query, tokens = tokensOf(query)) {
  const q = String(query ?? '').trim().toLowerCase()
  const hay = [doc.title, doc.note, doc.author, doc.id, doc.tags].filter(Boolean).join(' ').toLowerCase()
  if (!hay) return 0
  let score = 0
  if (q && hay.includes(q)) score += 10 + Math.min(q.length, 10)
  for (const t of tokens) {
    if (t && hay.includes(t)) score += t.length >= 2 ? 2 : 1
  }
  return score
}

export function formatCount(n) {
  const v = Number(n)
  if (!Number.isFinite(v) || v < 0) return ''
  if (v >= 1e8) return (v / 1e8).toFixed(v >= 1e9 ? 0 : 1) + ' 亿'
  if (v >= 1e4) return (v / 1e4).toFixed(v >= 1e5 ? 0 : 1) + ' 万'
  return String(Math.round(v))
}

/** "3:7" / "1:02:03" → 秒 */
export function durationSeconds(s) {
  const parts = String(s ?? '').split(':').map((x) => Number(x))
  if (parts.some((x) => !Number.isFinite(x))) return 0
  return parts.reduce((acc, x) => acc * 60 + x, 0)
}

export function durationLabel(s, seconds) {
  const raw = String(s ?? '').trim()
  if (/^\d+(:\d{1,2}){1,2}$/.test(raw)) {
    const [a, b, c] = raw.split(':').map(Number)
    return c === undefined ? `${a}:${String(b).padStart(2, '0')}` : `${a}:${String(b).padStart(2, '0')}:${String(c).padStart(2, '0')}`
  }
  const t = Number(seconds)
  if (!Number.isFinite(t) || t <= 0) return ''
  const m = Math.floor(t / 60), sec = t % 60
  return `${m}:${String(sec).padStart(2, '0')}`
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

/** 从一段文本里抠出抖音视频 id */
export function awemeIdOf(text) {
  const m = /(?:video|note)\/(\d{15,20})/.exec(String(text ?? '')) || /\b(\d{19})\b/.exec(String(text ?? ''))
  return m ? m[1] : ''
}
