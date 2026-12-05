/**
 * tools/render-html.mjs —— 把真正跑在面板里的 client.js 渲染成静态 HTML
 * ============================================================================
 * 用途：不开 DSH 也能看见「鱼塘」长什么样（preview.html / 截图），
 * 并且这份 HTML 是从**同一份 client.js** 渲染出来的，不是另写一套。
 *
 * 做法：假模块加载器 + 迷你 React（useState 喂 fixture、effect 不跑），
 * 然后把元素树转成 HTML 字符串。CSS 直接从 client.js 里抠出来。
 * ============================================================================
 */
import { readFileSync } from 'node:fs'

const CLIENT = new URL('../client.js', import.meta.url)
const FRAGMENT = Symbol('Fragment')

export function extractCss() {
  const src = readFileSync(CLIENT, 'utf8')
  const start = src.indexOf('const CSS = `')
  if (start < 0) return ''
  const from = start + 'const CSS = `'.length
  const end = src.indexOf('`', from)
  return src.slice(from, end)
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function styleOf(obj) {
  if (!obj || typeof obj !== 'object') return ''
  return Object.entries(obj)
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}:${v}`)
    .join(';')
}

const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link'])
const ATTR_OK = new Set(['href', 'src', 'alt', 'title', 'placeholder', 'value', 'target', 'rel', 'loading', 'referrerpolicy', 'type'])

function toHtml(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return esc(node)
  if (Array.isArray(node)) return node.map(toHtml).join('')
  if (!node || typeof node !== 'object') return ''

  const { type, props } = node
  if (type === FRAGMENT || type === Symbol.for('Fragment')) return toHtml(props?.children)
  if (typeof type === 'function') {
    const isClass = type.prototype && type.prototype.render
    const inst = isClass ? new type(props) : null
    const rendered = isClass ? inst.render() : type(props)
    return toHtml(rendered)
  }
  if (typeof type !== 'string') return toHtml(props?.children)

  const attrs = []
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'children' || k === 'key' || k === 'ref' || k === 'dangerouslySetInnerHTML') continue
    if (k === 'style') { const s = styleOf(v); if (s) attrs.push(`style="${esc(s)}"`); continue }
    if (k.startsWith('on')) continue
    if (!ATTR_OK.has(k) && !k.startsWith('data-')) continue
    if (v === undefined || v === null || v === false) continue
    if (v === true) { attrs.push(k); continue }
    attrs.push(`${k}="${esc(v)}"`)
  }
  const open = `<${type}${attrs.length ? ' ' + attrs.join(' ') : ''}>`
  if (VOID.has(type)) return open
  return `${open}${toHtml(props?.children)}</${type}>`
}

/** 捕获 client.js 注册的设置页组件 */
function loadPanelFactory() {
  let captured = null
  globalThis.document = {
    createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
    head: { appendChild() {} },
  }
  globalThis.window = {
    __ModuleLoader__: {
      load({ id, factory }) {
        captured = { id, mod: factory((name) => makeReact()) }
      },
    },
  }
  const src = readFileSync(CLIENT, 'utf8')
  new Function('window', src)(globalThis.window)
  if (!captured) throw new Error('client.js 没有注册模块')
  let panelFactory = null
  const ctx = {
    effect: (fn) => fn(),
    get: (name) => (name === 'slots' ? {
      inject: (_s, register) => register(),
      register: (_spec, factory) => { panelFactory = factory; return () => {} },
    } : undefined),
  }
  captured.mod.apply(ctx)
  if (!panelFactory) throw new Error('没拿到设置页组件')
  return panelFactory
}

/* 迷你 React：每个 Panel 渲染前重置 hook 指针，按顺序喂 fixture */
let hookValues = []
let hookAt = 0

function makeReact() {
  class Component {
    constructor(props) { this.props = props; this.state = {} }
    setState() {}
  }
  return {
    Fragment: FRAGMENT,
    Component,
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } }
    },
    useState(initial) {
      const v = hookAt < hookValues.length ? hookValues[hookAt] : initial
      hookAt++
      return [v, () => {}]
    },
    useEffect() {},
    useRef: (v) => ({ current: v }),
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  }
}

/**
 * @param {{status:any, hot:any[], data:any, tab?:string, query?:string}} fixture
 * @returns {string} 面板内部 HTML（不含 <html>）
 */
export function renderPanelHtml({ status, hot, data, tab = 'video', query = '大肥鱼' }) {
  const factory = loadPanelFactory()
  hookValues = [status, hot, '', query, tab, data, false, false, '', {}, '', query]
  hookAt = 0
  return toHtml(factory())
}
