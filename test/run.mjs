/**
 * test/run.mjs —— 离线单测（不联网）：解析、切词、打分、RSS
 *   node test/run.mjs
 * 加 --online 顺便验一次 B 站搜索。
 */
import assert from 'node:assert/strict'
import { parseSeen, parseDigest } from '../lib/pond.mjs'
import { parseRss } from '../lib/web.mjs'
import { scoreDoc, tokensOf, formatCount, durationLabel, stripHtml } from '../lib/text.mjs'

let passed = 0
const test = (name, fn) => {
  try { fn(); passed++; console.log('  ✓ ' + name) } catch (e) { console.log('  ✗ ' + name + '\n    ' + (e?.message || e)); process.exitCode = 1 }
}

console.log('文本')
test('stripHtml 洗掉 em 标签', () => {
  assert.equal(stripHtml('<em class="keyword">肥鱼</em>，你好'), '肥鱼，你好')
})
test('formatCount 万/亿', () => {
  assert.equal(formatCount(1251497), '125 万')
  assert.equal(formatCount(15635), '1.6 万')
  assert.equal(formatCount(999), '999')
})
test('durationLabel 补零', () => {
  assert.equal(durationLabel('3:7'), '3:07')
  assert.equal(durationLabel('1:02:03'), '1:02:03')
})
test('中文切词保留整串 + 二元组', () => {
  const t = tokensOf('大肥鱼')
  assert.ok(t.includes('大肥鱼'))
  assert.ok(t.includes('大肥'))
  assert.ok(t.includes('肥鱼'))
})

console.log('鱼塘解析')
test('seen.md 一行一条', () => {
  const docs = parseSeen('## 2026-10-30\n\n- 7692057147447199194 · 推荐：猫片，转/赞 0.56 顶格 · https://www.douyin.com/video/7692057147447199194\n')
  assert.equal(docs.length, 1)
  assert.equal(docs[0].id, '7692057147447199194')
  assert.equal(docs[0].date, '2026-10-30')
  assert.equal(docs[0].source, 'seen')
  assert.match(docs[0].title, /猫片/)
  assert.equal(docs[0].url, 'https://www.douyin.com/video/7692057147447199194')
})
test('日报 ### 段落 + 顺带行', () => {
  const md = [
    '## 值得看',
    '### 7401234567890123401',
    '**加班到凌晨三点回家，猫以为我死了** · @两只猫的铲屎官',
    '🔗 https://www.douyin.com/video/7401234567890123401',
    '📊 赞 12.8万 · 评 8600',
    '**为什么值得**：高赞评论都在笑。',
    '## 顺带一提',
    '- 7401234567890123456 · 某个美食教程 · 收藏比不错',
  ].join('\n')
  const docs = parseDigest(md, '2026-12-01')
  assert.equal(docs.length, 2)
  assert.equal(docs[0].id, '7401234567890123401')
  assert.match(docs[0].title, /猫以为我死了/)
  assert.match(docs[0].note, /高赞评论/)
  assert.equal(docs[0].date, '2026-12-01')
  assert.equal(docs[1].id, '7401234567890123456')
})

console.log('打分')
test('整串命中排在散词前面', () => {
  const a = { title: '大肥鱼的日常', note: '' }
  const b = { title: '今天吃了大鱼和肥肉', note: '' }
  assert.ok(scoreDoc(a, '大肥鱼') > scoreDoc(b, '大肥鱼'))
})

console.log('RSS')
test('Bing RSS 条目解析', () => {
  const xml = `<rss><channel><item><title>大肥鱼_百度百科</title><link>https://baike.baidu.com/x</link><description>&lt;b&gt;蓝色&lt;/b&gt;大鱼</description></item></channel></rss>`
  const items = parseRss(xml)
  assert.equal(items.length, 1)
  assert.equal(items[0].title, '大肥鱼_百度百科')
  assert.equal(items[0].snippet, '蓝色大鱼')
  assert.equal(items[0].host, 'baike.baidu.com')
})

if (process.argv.includes('--online')) {
  console.log('联网')
  const { searchBili } = await import('../lib/bili.mjs')
  const r = await searchBili('大肥鱼', { pageSize: 5 })
  test('B 站搜索返回视频', () => {
    assert.ok(r.ok, r.error)
    assert.ok(r.items.length > 0)
    assert.ok(r.items[0].title && r.items[0].url)
  })
}

console.log(`\n${passed} 项通过${process.exitCode ? '，有失败' : ''}`)
