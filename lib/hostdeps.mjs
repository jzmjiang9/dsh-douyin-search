/**
 * lib/hostdeps.mjs —— 从宿主那棵树里取 `schemastery` / `dsh-tools`
 * ============================================================================
 * 为什么不能裸 import：这两个包在插件里是 optional peer，桌面版 profile
 * （autoInstallPeers: false）不装它们 ⇒ 裸 import 会让**整条插件不激活**。
 * 策略：优先从宿主树解析；拿不到就降级（没有 Config / 用本地等价 defineTool），
 *       绝不让一个 import 把插件弄死。
 * 思路沿用 dsh-douyin-scroll 的 lib/hostdeps.mjs（MIT）。
 * ============================================================================
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SELF_MODULES = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '@deepseek-ai')

export function candidateRoots() {
  const out = []
  const push = (p) => { if (p && !out.includes(p)) out.push(p) }
  push(process.env.DSH_HOST_MODULES)
  const appdata = process.env.APPDATA
  if (appdata) {
    const npm = join(appdata, 'npm', 'node_modules')
    push(join(npm, '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai'))
    push(join(npm, '@deepseek-ai'))
    try {
      for (const n of readdirSync(join(npm, '@deepseek-ai'))) push(join(npm, '@deepseek-ai', n, 'node_modules', '@deepseek-ai'))
    } catch { /* 没有就算了 */ }
  }
  try {
    const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
    for (const p of readdirSync(join(dshHome, 'profiles'))) push(join(dshHome, 'profiles', p, 'node_modules', '@deepseek-ai'))
  } catch { /* 没有就算了 */ }
  push(SELF_MODULES)
  return out
}

function entryUrlFor(root, name) {
  try {
    const dir = join(root, name)
    const pkgFile = join(dir, 'package.json')
    if (!existsSync(pkgFile)) return null
    const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
    const dot = pkg.exports?.['.']
    const rel = typeof dot === 'string' ? dot : (dot?.import || dot?.default || pkg.module || pkg.main)
    if (!rel) return null
    const file = join(dir, String(rel).replace(/^\.\//, ''))
    return existsSync(file) ? pathToFileURL(file).href : null
  } catch { return null }
}

async function fromHostTree(name, notes) {
  for (const root of candidateRoots()) {
    if (root === SELF_MODULES) continue
    const url = entryUrlFor(root, name)
    if (!url) continue
    try {
      const mod = await import(url)
      notes.push(`${name}：从宿主树取到`)
      return mod
    } catch (e) { notes.push(`${name}：${e?.code || 'ERR'} @ ${root}`) }
  }
  return null
}

/** 拿不到宿主 defineTool 时的等价实现：只做「object 必须有 additionalProperties」这一条硬校验 */
function localDefineTool(options) {
  const check = (schema, where) => {
    if (!schema || typeof schema !== 'object') return
    if (schema.type === 'object' && schema.additionalProperties === undefined) {
      throw new Error(`defineTool(${options.name}): ${where} 是 object 却没写 additionalProperties`)
    }
    for (const [k, v] of Object.entries(schema.properties || {})) check(v, `${where}.properties.${k}`)
  }
  check(options.parameters, 'parameters')
  check(options.output?.schema, 'output.schema')
  return options
}

export async function loadHostDeps() {
  const notes = []
  let zMod = await fromHostTree('schemastery', notes)
  let z = zMod?.default ?? zMod ?? null
  if (!z) {
    try {
      zMod = await import('@deepseek-ai/schemastery')
      z = zMod?.default ?? zMod ?? null
      notes.push('schemastery：用插件自己依赖那份')
    } catch {
      notes.push('schemastery 拿不到 —— 本插件没有 Config，面板照常工作')
    }
  }
  let defineTool = null
  const dtMod = await fromHostTree('dsh-tools', notes)
  if (dtMod) {
    defineTool = dtMod.defineTool || dtMod.default?.defineTool || null
    if (dtMod.defineToolName && !defineTool) defineTool = dtMod.defineToolName
  }
  if (!defineTool) {
    try {
      const m = await import('@deepseek-ai/dsh-tools')
      defineTool = m.defineTool || m.default?.defineTool || null
    } catch { /* 下面用本地等价实现 */ }
  }
  if (!defineTool) {
    defineTool = localDefineTool
    notes.push('dsh-tools 拿不到 —— 用本地等价 defineTool')
  }
  return { z, defineTool, notes }
}
