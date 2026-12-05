/**
 * lib/saved.mjs —— 「存进鱼塘」：收藏落盘（JSONL，追加写，坏了也不影响别的行）
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { ensureHome, savedFile } from './paths.mjs'
import { readSaved } from './pond.mjs'
import { hostOf } from './text.mjs'

/** 去重键：B 站用 bvid，网页用 URL，抖音用视频 id */
function keyOf(it) {
  if (!it) return ''
  if (it.source === 'bilibili' && it.bvid) return 'bili:' + it.bvid
  if (it.id) return 'id:' + it.id
  return 'url:' + String(it.url || '')
}

export function isSaved(it) {
  const k = keyOf(it)
  if (!k) return false
  for (const line of (() => { try { return readFileSync(savedFile(), 'utf8').split(/\r?\n/) } catch { return [] } })()) {
    if (!line.trim()) continue
    try { if (keyOf(JSON.parse(line)) === k) return true } catch { /* 跳过坏行 */ }
  }
  return false
}

export function saveItem(it, note = '') {
  if (!it || (!it.url && !it.id)) return { ok: false, error: '没有可存的东西' }
  const k = keyOf(it)
  if (isSaved(it)) return { ok: true, already: true, key: k }
  ensureHome()
  const rec = {
    at: new Date().toISOString(),
    id: it.id || '',
    url: it.url || '',
    title: it.title || it.url,
    author: it.author || '',
    note: note || it.description || it.snippet || '',
    source: it.source || 'web',
    host: hostOf(it.url || ''),
    stats: [it.playLabel && `播放 ${it.playLabel}`, it.duration].filter(Boolean).join(' · '),
  }
  try {
    appendFileSync(savedFile(), JSON.stringify(rec) + '\n')
    return { ok: true, item: rec, key: k }
  } catch (e) {
    return { ok: false, error: String(e?.message || e) }
  }
}

export function listSaved(limit = 50) {
  return readSaved().slice(0, Math.max(1, Math.min(Number(limit) || 50, 200)))
}

export { keyOf }
