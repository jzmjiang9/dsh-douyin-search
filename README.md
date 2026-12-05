# 鱼塘 · dsh-douyin-search

一张**抖音搜索结果页**样子的 DSH 插件：一个搜索框、一排热词、四个格子。

灵感来自抖音的搜索页（搜「大肥鱼」—— DeepSeek 的蓝色鲸鱼娘 OC）。
抖音网页搜索本身被风控挡死（详见下文），所以这张「搜索页」由四个能稳定工作的来源拼成：

| 格子 | 来源 | 需要什么 |
|---|---|---|
| **视频** | B 站公开搜索（真封面 / 播放量 / UP 主 / 时长） | 无，首次自动暖匿名 Cookie |
| **网页** | Bing RSS | 无 |
| **鱼塘** | 本机「刷抖音」插件攒下的足迹：判重表、日报、收藏 | 装过 [`dsh-douyin-scroll`](https://github.com/NEWJO123/dsh-douyin-scroll) 并跑过 |
| **热榜** | 抖音实时热榜（不签名的只读接口） | 复用「刷抖音」已保存的 Cookie |

![面板预览](docs/preview.png)

## 为什么视频不是抖音站内结果

2026-12-05 实测了三条路，都被风控挡死：

1. 无头 / 有头静音窗口打开 `douyin.com/search/...` → 永远停在「验证码中间页」；
2. `general/search` 带 Cookie + `a_bogus` → HTTP 200，但 `status_code: 2483`「请先登录，再继续搜索吧」；
3. 从视频页上下文让页面自己签 → 页面根本不发搜索 XHR。

所以「真视频 + 封面」这格用 B 站公开搜索顶上；抖音只保留**能拿到的**实时热榜，
以及**本机已经攒下来的**足迹。插件不调用任何写接口，不影响登录态。

## 安装

要求：DSH 桌面版 / web 版，Node ≥ 22。**不需要 npm 依赖**。

```bash
# 把这个仓库 clone 到任意目录，然后
dsh plugin --profile desktop add link:<仓库绝对路径>
```

或者手动：把包以 `link:` 加进 profile 的 `package.json`，并把它列进
`dsh.profile.bundles`。**bundle 层要重启一次 DSH 才组装**，重启后：
设置 → **鱼塘**。

## 用法

打开面板会自动搜一次 `大肥鱼`。点热词、按回车、点「再捞一网」都能接着搜。
视频卡片可以「存进鱼塘」，存下的会出现在「鱼塘」格子里。

给 agent 的三个工具：

| 工具 | 干什么 |
|---|---|
| `douyin_search` | 一个词同时捞视频 / 网页 / 足迹（返回精简 JSON） |
| `douyin_hot` | 抖音实时热榜（词 + 热度 + 搜索链接） |
| `douyin_pond` | 只搜本机足迹：「我是不是刷到过 XX」 |

## 命令行（不开 DSH 也能验）

```bash
node tools/doctor.mjs --net      # 体检：安装、Cookie、B 站、热榜、RSS
node tools/cli.mjs status        # 鱼塘多少条、从哪来
node tools/cli.mjs pond 猫       # 搜足迹
node tools/cli.mjs hot           # 抖音热榜
node tools/cli.mjs search 大肥鱼 # 视频 + 网页 + 足迹
node test/run.mjs                # 离线单测
node test/host.mjs               # 假宿主：apply / 路由 / 工具全走一遍
node test/client-render.mjs      # 迷你 React：四个 tab 的初渲染
node tools/preview.mjs           # 出 preview/*.html + 截图
```

## 数据与隐私

- 插件家目录 `~/.dsh/fish-search/`：`bili-cookie.json`（匿名 Cookie）、
  `saved.jsonl`（你点的收藏）、`cache/hot.json`（热榜缓存）、`plugin.log`（挂载日志）。
- 只读「刷抖音」的 `~/.dsh/douyin-duty/`，**不写它**。
- 封面走本机 `/api/douyin-search/img` 代理，只放行 `*.hdslb.com`，不是任意 URL 代理。
- 仓库里没有任何 Cookie / token / 个人数据。

## 排错

**面板显示 `HTTP 404`？** 说明后端路由没挂上（不是搜不到东西）。
插件用 `ctx.inject(['webServer'], …)` 等 webServer 就绪后再注册；如果仍然 404，
看 `~/.dsh/fish-search/plugin.log` 里有没有 `HTTP 路由已挂载`，然后重启一次 DSH。

**热榜空了？** 抖音 Cookie 没就绪。去「刷抖音」设置页登录一次。

**网页那格偶尔空？** Bing 的 RSS 出口会间歇性返回空 body；代码会暖 Cookie 并重试 6 次。

**视频搜不到？** B 站匿名请求偶尔 412，代码会自动重暖 Cookie 再试一次。

## 目录

```
index.js        host 半端：Config、3 个工具、/api/douyin-search/* 路由
client.js       设置页「鱼塘」
lib/bili.mjs    B 站公开搜索 + 匿名 Cookie
lib/web.mjs     Bing RSS（重试 + 日期归一）
lib/hot.mjs     抖音热榜（缓存 5 分钟，失败回落磁盘缓存）
lib/pond.mjs    足迹解析 + 搜索打分
lib/saved.mjs   「存进鱼塘」
lib/text.mjs    洗文本 / 切词 / 打分 / 数字格式
```

## License

MIT
