#!/usr/bin/env node
/**
 * tools/doctor.mjs —— 装没装好、四格数据源通不通，一条命令看明白
 *   node tools/doctor.mjs          # 本地检查（不联网）
 *   node tools/doctor.mjs --net    # 顺便试一次 B 站搜索 / 热榜 / 网页
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pondStats } from '../lib/pond.mjs'
import { readDouyinCookie, hotList } from '../lib/hot.mjs'
import { searchBili } from '../lib/bili.mjs'
import { searchWeb } from '../lib/web.mjs'

const NET = process.argv.includes('--net')
const DSH = process.env.DSH_HOME || join(homedir(), '.dsh')
const PROFILE = process.env.DSH_PROFILE || 'desktop'
const PROFILE_DIR = join(DSH, 'profiles', PROFILE)
const SELF = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

const items = []
const add = (item, state, detail, fix = '') => items.push({ item, state, detail, fix })

add('插件文件', existsSync(join(SELF, 'index.js')) ? 'ok' : 'bad', SELF)
const link = join(PROFILE_DIR, 'node_modules', 'dsh-douyin-search')
add('profile 里的链接', existsSync(link) ? 'ok' : 'bad', link, '重新执行安装（package.json 里加 link: + junction）')
let listed = false
let dep = ''
try {
  const pkg = JSON.parse(readFileSync(join(PROFILE_DIR, 'package.json'), 'utf8'))
  listed = (pkg.dsh?.profile?.bundles || []).includes('dsh-douyin-search')
  dep = pkg.dependencies?.['dsh-douyin-search'] || ''
} catch { /* ignore */ }
add('bundle 已登记', listed ? 'ok' : 'bad', listed ? 'dsh.profile.bundles 里有它' : '没登记 → 重启也不会加载', '把 dsh-douyin-search 加进 dsh.profile.bundles')
add('依赖声明', dep ? 'ok' : 'bad', dep || 'package.json 里没有 link: 依赖')

const pond = pondStats()
add('鱼塘（本机足迹）', pond.total ? 'ok' : 'warn', `${pond.total} 条 · ${pond.home}${pond.reachable ? '' : '（目录不存在）'}`,
  pond.total ? '' : '先装「刷抖音」并让它跑一轮')

add('抖音 Cookie（热榜用）', readDouyinCookie() ? 'ok' : 'warn', readDouyinCookie() ? '已就绪（复用刷抖音）' : '没有 → 热榜会空',
  '去「刷抖音」设置页登录一次')

const settingsDir = join(DSH, 'fish-search')
add('插件家目录', existsSync(settingsDir) ? 'ok' : 'warn', settingsDir, '面板第一次打开时会自动建；现在没有也不影响')

if (NET) {
  const b = await searchBili('大肥鱼', { pageSize: 3 })
  add('B 站搜索', b.ok ? 'ok' : 'bad', b.ok ? `${b.items.length} 条（总 ${b.total}）` : b.error)
  const h = await hotList({ force: true })
  add('抖音热榜', h.ok ? 'ok' : 'warn', h.ok ? `${h.items.length} 个词` : h.error)
  const w = await searchWeb('大肥鱼', { limit: 3 })
  add('Bing RSS', w.ok ? 'ok' : 'warn', w.ok ? `${w.items.length} 条` : w.error)
}

const bad = items.filter((x) => x.state === 'bad')
console.log('鱼塘体检')
for (const x of items) console.log(`  ${x.state === 'ok' ? '✓' : x.state === 'warn' ? '!' : '✗'} ${x.item}：${x.detail}${x.fix && x.state !== 'ok' ? `\n      怎么办：${x.fix}` : ''}`)
console.log(bad.length ? `\n${bad.length} 项硬伤 —— 先修掉再重启 dsh。` : '\n没有硬伤。如果设置里还没有「鱼塘」，重启一次 dsh（bundle 层要重启才组装）。')
process.exitCode = bad.length ? 1 : 0
