/**
 * lib/http.mjs —— 一个永不抛的 fetch 小壳（所有网络请求都走这里）
 */

export const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

/**
 * @returns {Promise<{ok:boolean,status:number,text?:string,buffer?:Buffer,headers?:Headers,error?:string}>}
 */
export async function request(url, { method = 'GET', headers = {}, body, timeout = 15000, binary = false, redirect = 'follow' } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(url, {
      method,
      headers: { 'User-Agent': DEFAULT_UA, ...headers },
      body,
      redirect,
      signal: ctrl.signal,
    })
    if (binary) {
      const buffer = Buffer.from(await res.arrayBuffer())
      return { ok: res.ok, status: res.status, buffer, headers: res.headers }
    }
    const text = await res.text()
    return { ok: res.ok, status: res.status, text, headers: res.headers }
  } catch (e) {
    const msg = e?.name === 'AbortError' ? `超时（${timeout}ms）` : String(e?.message || e)
    return { ok: false, status: 0, error: msg }
  } finally {
    clearTimeout(timer)
  }
}

export async function requestJson(url, opts = {}) {
  const r = await request(url, opts)
  if (!r.ok || !r.text) return { ...r, json: null }
  try { return { ...r, json: JSON.parse(r.text) } } catch { return { ...r, json: null } }
}
