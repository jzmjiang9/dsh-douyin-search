/**
 * lib/paths.mjs —— 这个插件把东西放哪
 *   FISH_HOME（或 ~/.dsh/fish-search）：本插件自己的家（Cookie、收藏、缓存）
 *   DOUYIN_HOME（或 ~/.dsh/douyin-duty）：「刷抖音」插件攒下来的足迹（只读）
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

const DSH_HOME = () => process.env.DSH_HOME || join(homedir(), '.dsh')

export const homeDir = () => process.env.FISH_HOME || join(DSH_HOME(), 'fish-search')
export const douyinHome = () => process.env.DOUYIN_HOME || join(DSH_HOME(), 'douyin-duty')

export function ensureHome() {
  const d = homeDir()
  mkdirSync(d, { recursive: true })
  return d
}

export const savedFile = () => join(homeDir(), 'saved.jsonl')
export const biliCookieFile = () => join(homeDir(), 'bili-cookie.json')
export const cacheFile = (name) => join(homeDir(), 'cache', `${name}.json`)
