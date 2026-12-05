/**
 * test/client-render.mjs —— 不装浏览器，把 client.js 的面板初渲染跑一遍
 *   node test/client-render.mjs
 *
 * 做法：假装成宿主的模块加载器 + 一个只有 useState/useEffect/createElement 的迷你 React，
 * 预置好各组件的状态（不再触发 effect），把「视频 / 网页 / 鱼塘 / 热榜」四个 tab
 * 各渲染一次，抓运行时错误（未定义变量、拼错字段、空指针）。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

let hooks = []
let hookAt = 0
let captured = null

function makeReact() {
  const Fragment = Symbol('Fragment')
  class Component {
    constructor(props) { this.props = props; this.state = {} }
    setState(patch) { this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) } }
  }
  const React = {
    Fragment,
    Component,
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } }
    },
    useState(initial) {
      const value = hookAt < hooks.length ? hooks[hookAt] : initial
      hookAt++
      return [value, () => {}]
    },
    useEffect() { /* 初渲染不跑 effect：数据由 fixture 直接喂 */ },
    useRef(v) { return { current: v } },
    useMemo(fn) { return fn() },
    useCallback(fn) { return fn },
  }
  return React
}

function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node.type === 'function') {
    if (node.type.prototype && node.type.prototype.render) {
      const inst = new node.type(node.props)
      inst.props = node.props
      return textOf(inst.render())
    }
    return textOf(node.type(node.props))
  }
  if (node.type === makeReact().Fragment) return textOf(node.props.children)
  return textOf(node.props?.children)
}

// —— 假装是浏览器 ——
globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory }) {
      const require = (name) => {
        if (name === 'react') return makeReact()
        throw new Error('意外的 require: ' + name)
      }
      captured = { id, mod: factory(require) }
    },
  },
}
globalThis.document = {
  createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
  head: { appendChild() {} },
}

const code = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
new Function('window', code)(globalThis.window)

if (!captured) { console.error('client.js 没注册模块'); process.exit(1) }

let PanelFactory = null
const ctx = {
  effect: (fn) => fn(),
  get: (name) => (name === 'slots' ? {
    inject: (_slot, register) => register(),
    register: (_spec, factory) => { PanelFactory = factory; return () => {} },
  } : undefined),
}

captured.mod.apply(ctx)
if (!PanelFactory) { console.error('没拿到设置页组件'); process.exit(1) }

const status = {
  ok: true,
  douyinCookie: true,
  pond: { total: 53, reachable: true },
  defaults: { defaultQuery: '大肥鱼' },
}
const hot = [
  { rank: 1, word: '大肥鱼新模型', hot: 11996365, hotLabel: '1199.6万', url: 'https://www.douyin.com/search/x' },
  { rank: 2, word: '养鲲', hot: 3000000, hotLabel: '300万', url: 'https://www.douyin.com/search/y' },
  { rank: 3, word: '蓝色鲸鱼娘', hot: 900, hotLabel: '900', url: 'https://www.douyin.com/search/z' },
]
const data = {
  ok: true,
  query: '大肥鱼',
  page: 1,
  elapsed: 900,
  videos: {
    ok: true,
    total: 1000,
    page: 1,
    pages: 50,
    hasMore: true,
    error: '',
    items: [{
      kind: 'video', source: 'bilibili', bvid: 'BV1qckxzdEdz',
      url: 'https://www.bilibili.com/video/BV1qckxzdEdz',
      title: '肥鱼，你校园跑怎么跑出第一宇宙速度的？',
      author: '双叶吸咖喱', cover: 'https://i1.hdslb.com/x.jpg',
      play: 1251497, playLabel: '125 万', danmaku: 377, danmakuLabel: '377', duration: '3:07',
    }],
  },
  web: {
    ok: true,
    error: '',
    items: [{ title: '大肥鱼_百度百科', host: 'baike.baidu.com', url: 'https://baike.baidu.com/x', snippet: '蓝色大肥鱼', date: '2026-11-20' }],
  },
  pond: {
    total: 1,
    items: [{ id: '7692057147447199194', title: '大犟种遇到小犟种', note: '猫片，转/赞 0.56', date: '2026-10-30', author: '', stats: '赞 12.8万', url: 'https://www.douyin.com/video/7692057147447199194', source: 'digest' }],
  },
}

const base = [status, hot, '', '大肥鱼', 'video', data, false, false, '', {}, '', '大肥鱼']
const render = (tab) => {
  hookAt = 0
  hooks = [...base]
  hooks[4] = tab
  const el = PanelFactory()
  return textOf(el)
}

const out = {}
for (const tab of ['video', 'web', 'pond', 'hot']) {
  try {
    out[tab] = render(tab)
    console.log(`  ✓ ${tab} tab 渲染 ${out[tab].length} 字`)
  } catch (e) {
    console.log(`  ✗ ${tab} tab 渲染失败：${e?.stack || e}`)
    process.exitCode = 1
  }
}

const checks = [
  ['页头有「鱼塘」', out.video.includes('鱼塘')],
  ['视频标题出现', out.video.includes('校园跑')],
  ['播放量出现', out.video.includes('125 万')],
  ['网页标题出现', out.web.includes('百度百科')],
  ['鱼塘记录出现', out.pond.includes('大犟种')],
  ['热榜词出现', out.hot.includes('养鲲')],
  ['分页按钮出现', out.video.includes('再捞一网')],
]
for (const [name, ok] of checks) {
  console.log(`  ${ok ? '✓' : '✗'} ${name}`)
  if (!ok) process.exitCode = 1
}
