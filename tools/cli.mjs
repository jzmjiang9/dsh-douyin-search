#!/usr/bin/env node
/**
 * tools/cli.mjs —— 不开 DSH 也能先看这口塘里有什么
 *   node tools/cli.mjs search 大肥鱼
 *   node tools/cli.mjs hot
 *   node tools/cli.mjs pond 猫
 *   node tools/cli.mjs status
 * 加 --json 输出给机器看。
 */
import { searchBili } from '../lib/bili.mjs'
import { searchWeb } from '../lib/web.mjs'
import { hotList } from '../lib/hot.mjs'
import { searchPond, pondStats } from '../lib/pond.mjs'

const argv = process.argv.slice(2)
const json = argv.includes('--json')
const args = argv.filter((a) => a !== '--json')
const cmd = args[0] || 'status'
const rest = args.slice(1)

const out = (obj) => console.log(json ? JSON.stringify(obj, null, 2) : obj)

const fmt = (n) => {
  const v = Number(n) || 0
  if (v >= 1e8) return (v / 1e8).toFixed(1) + '亿'
  if (v >= 1e4) return (v / 1e4).toFixed(1) + '万'
  return String(v)
}

if (cmd === 'status') {
  const s = pondStats()
  if (json) out(s)
  else {
    console.log(`鱼塘：${s.total} 条  (seen ${s.bySource.seen || 0} / digest ${s.bySource.digest || 0} / saved ${s.bySource.saved || 0})`)
    console.log(`数据目录：${s.home}${s.reachable ? '' : '  ← 不存在（还没跑过刷抖音）'}`)
  }
} else if (cmd === 'hot') {
  const r = await hotList()
  if (!r.ok) { console.error('热榜失败：' + r.error); process.exit(1) }
  if (json) out(r.items.slice(0, 15))
  else r.items.slice(0, 15).forEach((w) => console.log(String(w.rank).padStart(2), w.word.padEnd(28), fmt(w.hot), w.hotLabel))
} else if (cmd === 'pond') {
  const q = rest.join(' ')
  const r = searchPond(q, 10)
  if (json) out(r)
  else {
    console.log(`「${q}」命中 ${r.total} 条`)
    r.items.forEach((p) => console.log(`- [${p.source}] ${p.title || p.note}  ${p.date || ''}  ${p.url}`))
  }
} else if (cmd === 'search') {
  const q = rest.join(' ') || '大肥鱼'
  const [v, w, p] = await Promise.all([searchBili(q, { pageSize: 10 }), searchWeb(q, { limit: 5 }), Promise.resolve(searchPond(q, 5))])
  if (json) out({ videos: v, web: w, pond: p })
  else {
    console.log(`\n== 视频（B 站，${v.ok ? v.items.length + '/' + v.total : '失败：' + v.error}）==`)
    v.items.forEach((x) => console.log(`- ${x.title}\n  ${x.author} · ${x.playLabel} 播放 · ${x.duration}  ${x.url}`))
    console.log(`\n== 网页（${w.ok ? w.items.length : '失败：' + w.error}）==`)
    w.items.forEach((x) => console.log(`- ${x.title}  (${x.host})\n  ${x.url}`))
    console.log(`\n== 鱼塘（${p.total} 条）==`)
    p.items.forEach((x) => console.log(`- [${x.source}] ${x.title || x.note}  ${x.url}`))
  }
} else {
  console.error('用法：node tools/cli.mjs [status|search <词>|hot|pond <词>] [--json]')
  process.exit(2)
}
