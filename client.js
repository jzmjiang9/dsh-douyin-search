/**
 * dsh-douyin-search —— 浏览器半端（设置 → 鱼塘）
 * ============================================================================
 * 一张抖音搜索页的骨架：搜索框 + 一排热词 + 四个格子（视频 / 网页 / 鱼塘 / 热榜）。
 * 数据全走同源 `/api/douyin-search/*`，没有 http 外链请求（图片也走本地代理）。
 *
 * 面板包在 Boundary 里：任何子组件炸了只显示「这页出错了 + 重试」，不会整块消失。
 * ============================================================================
 */
window.__ModuleLoader__.load({
  id: 'dsh-douyin-search',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    const API = '/api/douyin-search'
    const PANEL_BUILD = 2

    const asJson = async (res) => {
      if (res.ok) return res.json()
      const why = res.status === 401 ? '（未登录 / 没权限）' : res.status === 403 ? '（被宿主拦了）' : ''
      throw new Error('HTTP ' + res.status + why)
    }
    const jget = async (p) => asJson(await fetch(API + p, { credentials: 'same-origin' }))
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    /**
     * 404 可能是**启动竞态**：面板先加载、后端路由晚几百毫秒才挂上。
     * 所以 404 不是立刻判死刑，重试几次；别的错误照常抛。
     */
    const jgetRetry = async (p, tries = 4) => {
      let last = null
      for (let i = 0; i < tries; i++) {
        try { return await jget(p) } catch (e) {
          last = e
          if (!/HTTP 404/.test(String((e && e.message) || e))) throw e
          await sleep(400 + i * 400)
        }
      }
      throw last
    }
    const friendly = (e) => {
      const m = String((e && e.message) || e)
      if (/HTTP 404/.test(m)) {
        return '接口 404：插件后端没挂上（不是搜不到东西）。重启一次 DSH；还不行就看 ~/.dsh/fish-search/plugin.log'
      }
      return m
    }
    const jpost = async (p, body) => asJson(await fetch(API + p, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    }))

    const imgUrl = (u) => (u ? `${API}/img?u=${encodeURIComponent(u)}` : '')

    const fmtHot = (n) => {
      const v = Number(n) || 0
      if (v >= 1e8) return (v / 1e8).toFixed(1) + ' 亿'
      if (v >= 1e4) return (v / 1e4).toFixed(1) + ' 万'
      return v ? String(v) : ''
    }

    const CSS = `
[data-fish-page]{display:flex;flex-direction:column;gap:14px;padding:2px 2px 14px;max-width:720px;font-size:13px;}
[data-fish-head]{display:flex;align-items:center;gap:10px;}
[data-fish-logo]{width:36px;height:36px;border-radius:11px;display:grid;place-items:center;font-size:19px;
  background:linear-gradient(135deg,#2563eb,#22d3ee);box-shadow:0 4px 14px rgba(37,99,235,.28);}
[data-fish-title]{font-size:15px;font-weight:650;letter-spacing:.2px;}
[data-fish-sub]{font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-fish-grow]{flex:1;min-width:0;}
[data-fish-search]{display:flex;gap:8px;}
[data-fish-input]{flex:1;box-sizing:border-box;padding:10px 12px;border-radius:10px;font-size:13px;font-family:inherit;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.10));color:inherit;}
[data-fish-input]:focus{outline:none;border-color:#3b82f6;box-shadow:0 0 0 3px rgba(59,130,246,.16);}
[data-fish-go]{padding:0 18px;border-radius:10px;border:1px solid #3b82f6;background:#3b82f6;color:#fff;
  font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;}
[data-fish-go][disabled]{opacity:.55;cursor:default;}
[data-fish-hotline]{display:flex;gap:8px;align-items:flex-start;}
[data-fish-hotlabel]{flex:none;font-size:11px;padding-top:5px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-fish-chips]{display:flex;gap:6px;flex-wrap:wrap;}
[data-fish-chip]{font-size:11px;line-height:1;padding:6px 9px;border-radius:999px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.08));color:inherit;white-space:nowrap;}
[data-fish-chip]:hover{border-color:#3b82f6;color:#3b82f6;}
[data-fish-chip][data-top]{border-color:rgba(239,68,68,.45);}
[data-fish-tabs]{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.18));}
[data-fish-tab]{padding:8px 11px;font-size:12px;cursor:pointer;border:none;background:transparent;color:inherit;
  border-bottom:2px solid transparent;font-family:inherit;opacity:.72;}
[data-fish-tab][data-on]{border-bottom-color:#3b82f6;color:#3b82f6;opacity:1;font-weight:600;}
[data-fish-tab]:hover{opacity:1;}
[data-fish-list]{display:flex;flex-direction:column;gap:8px;}
[data-fish-card]{display:flex;gap:10px;padding:9px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.10));
  background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.05));}
[data-fish-card]:hover{border-color:rgba(59,130,246,.5);}
[data-fish-cover]{width:132px;height:76px;border-radius:8px;object-fit:cover;flex:none;background:rgba(0,0,0,.35);}
[data-fish-main]{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;}
[data-fish-name]{font-size:13px;font-weight:600;line-height:19px;display:-webkit-box;-webkit-line-clamp:2;
  -webkit-box-orient:vertical;overflow:hidden;}
[data-fish-meta]{font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa0a6);display:flex;gap:8px;flex-wrap:wrap;align-items:center;}
[data-fish-badge]{font-size:10px;padding:2px 6px;border-radius:5px;background:rgba(59,130,246,.14);color:#60a5fa;}
[data-fish-badge][data-dy]{background:rgba(239,68,68,.14);color:#f87171;}
[data-fish-badge][data-web]{background:rgba(34,197,94,.14);color:#4ade80;}
[data-fish-actions]{display:flex;gap:6px;margin-top:2px;flex-wrap:wrap;}
[data-fish-mini]{font-size:11px;padding:4px 8px;border-radius:6px;cursor:pointer;font-family:inherit;
  border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.25));
  background:transparent;color:inherit;text-decoration:none;line-height:16px;}
[data-fish-mini]:hover{border-color:#3b82f6;color:#3b82f6;}
[data-fish-mini][data-saved]{border-color:rgba(34,197,94,.5);color:#4ade80;}
[data-fish-snippet]{font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary,#b6bcc4);
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
[data-fish-hotrow]{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:9px;
  border:1px solid transparent;}
[data-fish-hotrow]:hover{background:var(--dsw-alias-bg-overlay,rgba(128,128,128,.08));}
[data-fish-rank]{width:20px;text-align:center;font-weight:700;font-size:12px;color:var(--dsw-alias-label-tertiary,#9aa0a6);flex:none;}
[data-fish-rank][data-hot]{color:#f97316;}
[data-fish-hw]{font-size:12.5px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
[data-fish-hv]{font-size:11px;color:var(--dsw-alias-label-tertiary,#9aa0a6);flex:none;}
[data-fish-empty]{padding:26px 12px;text-align:center;font-size:12px;line-height:20px;color:var(--dsw-alias-label-tertiary,#9aa0a6);
  border:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.25));border-radius:12px;}
[data-fish-banner]{padding:9px 11px;border-radius:9px;font-size:11.5px;line-height:18px;display:flex;align-items:center;
  background:rgba(245,158,11,.10);border:1px solid rgba(245,158,11,.28);color:#fbbf24;}
[data-fish-foot]{font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-tertiary,#8b9097);
  border-top:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.14));padding-top:9px;}
[data-fish-loading]{padding:18px;text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-fish-row]{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
`

    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { err: null }
      }
      static getDerivedStateFromError(err) {
        return { err: String((err && err.message) || err) }
      }
      render() {
        if (this.state.err) {
          return h('div', { 'data-fish-empty': '' },
            h('div', null, '⚠️ 鱼塘这页出错了'),
            h('div', { 'data-fish-sub': '', style: { marginTop: '6px' } }, this.state.err),
            h('button', {
              'data-fish-mini': '', style: { marginTop: '10px' },
              onClick: () => this.setState({ err: null }),
            }, '重试'))
        }
        return this.props.children
      }
    }

    function VideoCard({ v, saved, onSave, saving }) {
      const [broken, setBroken] = React.useState(false)
      const cover = v.cover && !broken
      return h('div', { 'data-fish-card': '' },
        cover
          ? h('img', {
              'data-fish-cover': '', src: imgUrl(v.cover), alt: '', loading: 'lazy', referrerPolicy: 'no-referrer',
              onError: () => setBroken(true),
            })
          : h('div', { 'data-fish-cover': '', style: { display: 'grid', placeItems: 'center', fontSize: '20px' } }, '🎬'),
        h('div', { 'data-fish-main': '' },
          h('div', { 'data-fish-name': '', title: v.title }, v.title),
          h('div', { 'data-fish-meta': '' },
            h('span', { 'data-fish-badge': '' }, 'B 站'),
            h('span', null, v.author || '未知 UP'),
            v.play ? h('span', null, '▶ ' + v.playLabel) : null,
            v.danmaku ? h('span', null, '弹幕 ' + v.danmakuLabel) : null,
            v.duration ? h('span', null, v.duration) : null),
          h('div', { 'data-fish-actions': '' },
            h('a', { 'data-fish-mini': '', href: v.url, target: '_blank', rel: 'noreferrer noopener' }, '在 B 站打开'),
            h('button', {
              'data-fish-mini': '', 'data-saved': saved ? '' : undefined,
              disabled: Boolean(saving) || saved,
              onClick: () => onSave(v),
            }, saved ? '✓ 已存进鱼塘' : (saving ? '存…' : '存进鱼塘')))),
      )
    }

    function WebCard({ w }) {
      return h('div', { 'data-fish-card': '' },
        h('div', { 'data-fish-main': '' },
          h('div', { 'data-fish-meta': '' },
            h('span', { 'data-fish-badge': '', 'data-web': '' }, w.host || '网页'),
            w.date ? h('span', null, String(w.date).slice(0, 16)) : null),
          h('a', {
            'data-fish-name': '', href: w.url, target: '_blank', rel: 'noreferrer noopener',
            style: { color: 'inherit', textDecoration: 'none' },
          }, w.title),
          h('div', { 'data-fish-snippet': '' }, w.snippet || ''),
          h('div', { 'data-fish-actions': '' },
            h('a', { 'data-fish-mini': '', href: w.url, target: '_blank', rel: 'noreferrer noopener' }, '打开网页'))),
      )
    }

    function PondCard({ p }) {
      return h('div', { 'data-fish-card': '' },
        h('div', { 'data-fish-main': '' },
          h('div', { 'data-fish-meta': '' },
            h('span', { 'data-fish-badge': '', 'data-dy': '' }, p.source === 'saved' ? '收藏' : '你看过'),
            p.date ? h('span', null, p.date) : null,
            p.author ? h('span', null, '@' + p.author) : null,
            p.stats ? h('span', null, p.stats) : null),
          h('div', { 'data-fish-name': '' }, p.title || p.note || p.id),
          p.note ? h('div', { 'data-fish-snippet': '' }, p.note) : null,
          h('div', { 'data-fish-actions': '' },
            p.url ? h('a', { 'data-fish-mini': '', href: p.url, target: '_blank', rel: 'noreferrer noopener' }, '在抖音打开') : null)),
      )
    }

    function HotRow({ w, onClick }) {
      return h('div', { 'data-fish-hotrow': '', onClick: () => onClick(w.word), style: { cursor: 'pointer' } },
        h('div', { 'data-fish-rank': '', 'data-hot': w.rank <= 3 ? '' : undefined }, String(w.rank)),
        h('div', { 'data-fish-hw': '', title: w.word }, w.word),
        h('div', { 'data-fish-hv': '' }, w.hotLabel ? fmtHot(w.hot) : ''),
        h('a', {
          'data-fish-mini': '', href: w.url, target: '_blank', rel: 'noreferrer noopener',
          onClick: (e) => e.stopPropagation(),
        }, '抖音'))
    }

    function Panel() {
      const [status, setStatus] = React.useState(null)
      const [hot, setHot] = React.useState(null)
      const [hotErr, setHotErr] = React.useState('')
      const [query, setQuery] = React.useState('')
      const [tab, setTab] = React.useState('video')
      const [data, setData] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [loadingMore, setLoadingMore] = React.useState(false)
      const [err, setErr] = React.useState('')
      const [saved, setSaved] = React.useState({})
      const [saving, setSaving] = React.useState('')
      const [searched, setSearched] = React.useState('')

      const runSearch = async (q, page = 1, { append = false } = {}) => {
        const word = String(q || '').trim()
        if (!word) return
        if (append) setLoadingMore(true)
        else { setLoading(true); setErr('') }
        try {
          const r = await jgetRetry(`/search?q=${encodeURIComponent(word)}&page=${page}`)
          if (!r.ok) { setErr(r.error || '搜索失败'); return }
          setSearched(word)
          if (append && data) {
            setData({ ...r, videos: { ...r.videos, items: [...data.videos.items, ...r.videos.items] } })
          } else {
            setData(r)
          }
        } catch (e) {
          setErr('搜索失败：' + friendly(e))
        } finally { setLoading(false); setLoadingMore(false) }
      }

      const loadAll = async () => {
        setErr('')
        try {
          const s = await jgetRetry('/status')
          setStatus(s)
          const q = (s.defaults && s.defaults.defaultQuery) || '大肥鱼'
          setQuery(q)
          await runSearch(q)
        } catch (e) {
          setErr('读状态失败：' + friendly(e))
          if (!query) setQuery('大肥鱼')
        }
        try {
          const hr = await jgetRetry('/hot')
          setHot(hr.items || [])
          setHotErr(hr.ok ? '' : (hr.error || ''))
        } catch (e) {
          setHotErr(friendly(e))
        }
      }

      React.useEffect(() => {
        let alive = true
        loadAll().then(() => { if (!alive) return })
        return () => { alive = false }
      }, [])

      const onSave = async (v) => {
        const key = v.bvid || v.id || v.url
        setSaving(key)
        try {
          const r = await jpost('/save', { item: v })
          if (r.ok) setSaved((s) => ({ ...s, [key]: true }))
          else setErr(r.error || '保存失败')
        } catch (e) {
          setErr('保存失败：' + String((e && e.message) || e))
        } finally { setSaving('') }
      }

      const counts = {
        video: data?.videos?.items?.length || 0,
        web: data?.web?.items?.length || 0,
        pond: data?.pond?.total || 0,
        hot: hot?.length || 0,
      }

      const tabs = [
        { id: 'video', label: '视频', n: counts.video },
        { id: 'web', label: '网页', n: counts.web },
        { id: 'pond', label: '鱼塘', n: counts.pond },
        { id: 'hot', label: '热榜', n: counts.hot },
      ]

      const renderVideo = () => {
        if (!data) return h('div', { 'data-fish-empty': '' }, '先按「捞一网」搜一个词。')
        if (!data.videos.ok && !data.videos.items.length) {
          return h('div', { 'data-fish-empty': '' },
            '视频这一格没捞上来：' + (data.videos.error || '未知原因'),
            h('div', { 'data-fish-sub': '', style: { marginTop: '6px' } }, 'B 站偶尔会拦匿名请求，点「再捞一网」重试一次。'))
        }
        if (!data.videos.items.length) {
          return h('div', { 'data-fish-empty': '' }, '「' + searched + '」在 B 站没搜到视频 —— 换个词试试。')
        }
        return h(React.Fragment, null,
          h('div', { 'data-fish-list': '' },
            data.videos.items.map((v) => h(VideoCard, {
              key: v.bvid || v.url, v,
              saved: Boolean(saved[v.bvid || v.id || v.url]),
              saving: saving === (v.bvid || v.id || v.url),
              onSave,
            }))),
          data.videos.hasMore
            ? h('div', { 'data-fish-row': '', style: { justifyContent: 'center', marginTop: '4px' } },
                h('button', {
                  'data-fish-mini': '', disabled: loadingMore,
                  onClick: () => runSearch(searched, (data.videos.page || 1) + 1, { append: true }),
                }, loadingMore ? '捞呢…' : '再捞一网（第 ' + ((data.videos.page || 1) + 1) + ' 页）'))
            : null)
      }

      const renderWeb = () => {
        if (!data) return h('div', { 'data-fish-empty': '' }, '先按「捞一网」搜一个词。')
        if (!data.web.items.length) {
          return h('div', { 'data-fish-empty': '' }, data.web.error || '网页这一格是空的。')
        }
        return h('div', { 'data-fish-list': '' }, data.web.items.map((w, i) => h(WebCard, { key: w.url || i, w })))
      }

      const renderPond = () => {
        if (!data) return h('div', { 'data-fish-empty': '' }, '先按「捞一网」搜一个词。')
        if (!data.pond.items.length) {
          return h('div', { 'data-fish-empty': '' },
            '鱼塘里没有「' + searched + '」。',
            h('div', { 'data-fish-sub': '', style: { marginTop: '6px' } },
              status?.pond?.reachable
                ? '你的鱼塘现有 ' + (status.pond.total || 0) + ' 条记录（刷抖音攒的）。'
                : '还没找到「刷抖音」的数据目录 —— 先让它跑一轮，鱼塘就有货了。'))
        }
        return h(React.Fragment, null,
          h('div', { 'data-fish-sub': '' }, '本机足迹命中 ' + data.pond.total + ' 条，按相关度排：'),
          h('div', { 'data-fish-list': '' }, data.pond.items.map((p, i) => h(PondCard, { key: p.id || p.url || i, p }))))
      }

      const renderHot = () => {
        if (hotErr) return h('div', { 'data-fish-empty': '' }, '热榜没读到：' + hotErr)
        if (!hot || !hot.length) {
          return h('div', { 'data-fish-empty': '' },
            '热榜这一格现在空着。',
            h('div', { 'data-fish-sub': '', style: { marginTop: '6px' } },
              status?.douyinCookie
                ? '抖音接口这次没给数据，过几分钟再点「热榜」试试。'
                : '先在「刷抖音」设置页登录一次（热榜复用它的 Cookie）。'))
        }
        return h(React.Fragment, null,
          h('div', { 'data-fish-sub': '' }, '抖音实时热榜（点一行就用它当关键词再捞一次）'),
          h('div', { 'data-fish-list': '' }, hot.map((w) => h(HotRow, { key: w.rank + w.word, w, onClick: (word) => { setQuery(word); setTab('video'); runSearch(word) } }))))
      }

      return h('div', { 'data-fish-page': '' },
        h('div', { 'data-fish-head': '' },
          h('div', { 'data-fish-logo': '' }, '🐟'),
          h('div', { 'data-fish-grow': '' },
            h('div', { 'data-fish-title': '' }, '鱼塘'),
            h('div', { 'data-fish-sub': '' }, '抖音搜索页的样子：一个框，四格。视频来自 B 站，热榜来自抖音，鱼塘是你刷过的。')),
          h('div', { 'data-fish-sub': '' }, 'v0.1 · b' + PANEL_BUILD)),

        h('div', { 'data-fish-search': '' },
          h('input', {
            'data-fish-input': '',
            value: query,
            placeholder: '搜点什么，比如：大肥鱼',
            onChange: (e) => setQuery(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') runSearch(query) },
          }),
          h('button', { 'data-fish-go': '', disabled: loading || !query.trim(), onClick: () => runSearch(query) },
            loading ? '捞…' : '捞一网')),

        hot && hot.length
          ? h('div', { 'data-fish-hotline': '' },
              h('div', { 'data-fish-hotlabel': '' }, '抖音热榜'),
              h('div', { 'data-fish-chips': '' },
                hot.slice(0, 10).map((w) => h('button', {
                  key: w.rank + w.word,
                  'data-fish-chip': '', 'data-top': w.rank <= 3 ? '' : undefined,
                  title: '热度 ' + fmtHot(w.hot),
                  onClick: () => { setQuery(w.word); setTab('video'); runSearch(w.word) },
                }, w.word))))
          : null,

        h('div', { 'data-fish-tabs': '' },
          tabs.map((t) => h('button', {
            key: t.id, 'data-fish-tab': '', 'data-on': tab === t.id ? '' : undefined,
            onClick: () => setTab(t.id),
          }, t.label + (t.n ? ' ' + t.n : '')))),

        err
          ? h('div', { 'data-fish-banner': '' },
              h('span', { 'data-fish-grow': '' }, err),
              h('button', { 'data-fish-mini': '', style: { marginLeft: '8px' }, onClick: loadAll }, '重试'))
          : null,
        loading ? h('div', { 'data-fish-loading': '' }, '正在捞「' + query + '」…') : null,

        !loading && tab === 'video' ? renderVideo() : null,
        !loading && tab === 'web' ? renderWeb() : null,
        !loading && tab === 'pond' ? renderPond() : null,
        !loading && tab === 'hot' ? renderHot() : null,

        h('div', { 'data-fish-foot': '' },
          '视频：B 站公开搜索（抖音网页搜索被验证码/2483 挡死，实测无解） · ',
          '网页：Bing RSS · 热榜：抖音实时（只读） · 鱼塘：本机「刷抖音」记录（' + (status?.pond?.total ?? '…') + ' 条）',
          status && status.douyinCookie === false ? ' · 抖音 Cookie 未就绪，热榜可能空着' : ''),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style')
        style.setAttribute('data-plugin-css', 'dsh-douyin-search')
        style.textContent = CSS
        document.head.appendChild(style)
        ctx.effect(() => () => style.remove(), 'fish-search: 面板样式')

        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots
        if (!slots) return
        slots.inject('settings.section', () => slots.register(
          { name: 'settings.section', id: 'douyin-search', order: 32, label: '鱼塘' },
          () => h(Boundary, null, h(Panel)),
        ))
      },
    }
  },
})
