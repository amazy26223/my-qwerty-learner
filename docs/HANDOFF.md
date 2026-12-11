# 交接文档（HANDOFF）

读完再动手，可以不问使用者任何背景问题

## 0. 一句话定位

这是 [RealKai42/qwerty-learner](https://github.com/RealKai42/qwerty-learner) 的**个人定制版**：
在保留原功能的基础上，加装了**云端同步（GitHub 私有仓库）**，并修复了上游若干部署与音频缺陷。
当前已上线，日常在用它背单词。

## 1. 工作区与仓库

| 项                   | 值                                                    |
| -------------------- | ----------------------------------------------------- |
| 本地工作区（本目录） | `<本地仓库路径>`                                      |
| 代码仓库             | `<你的 GitHub 仓库>`（GitHub Pages 需要 public 仓库） |
| 数据备份仓库         | `<你的私有备份仓库>`（存 `data.gz`）                  |
| 线上地址（主用）     | `<你的 GitHub Pages 地址>`                            |
| 线上地址（备用）     | `<你的 Vercel 地址>`                                  |
| 上游基线             | `RealKai42/qwerty-learner` master，提交 `1d77c45`     |

分支：`master`。推送 `master` 会**自动触发 GitHub Pages 构建部署**（约 1~2 分钟）。

## 2. 技术栈与常用命令

- React 18 + TypeScript + Vite 4 + Tailwind + jotai + Dexie(IndexedDB) + howler
- 安装：`npm install`（仓库里有 `yarn.lock`，但环境里常用 npm；node_modules 已就绪）
- 类型检查：`npx tsc --noEmit`（**改完代码必须跑，要求 0 错误**）
- 本地开发：`npm run dev` → http://localhost:5173
- 构建（GitHub Pages 口径）：`REACT_APP_DEPLOY_ENV=pages npx vite build --base=./` → 产物在 `build/`
- 构建（Vercel 口径）：`npm run build`（`vercel.json` 已指定 outputDirectory=build）

## 3. 对上游做过的改动（按文件）

### 3.1 云同步（核心新增）

| 文件                                                  | 作用                                                                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `src/utils/cloud-sync/index.ts`                       | 同步编排：智能方向判断、上传/拉取/合并、GitHub Contents API、跨标签页锁、网络重试、错误文案中文化                   |
| `src/utils/cloud-sync/engine.ts`                      | 快照引擎：Dexie 全库导出 + localStorage 配置 → gzip → base64；Dexie 写钩子做脏标记                                  |
| `src/utils/cloud-sync/merge.ts`                       | 记录级合并：wordRecords/chapterRecords/reviewRecords 按自然键并集；`wordRecordIds` 跨表引用重编址；配置键级三方合并 |
| `src/utils/cloud-sync/storage.ts`                     | 配置/状态持久化（localStorage）、脏标记                                                                             |
| `src/utils/cloud-sync/notice.ts`                      | 顶部红色/绿色提示横幅                                                                                               |
| `src/utils/cloud-sync/types.ts`                       | 类型定义                                                                                                            |
| `src/pages/Typing/components/Setting/DataSetting.tsx` | 「设置 → 数据设置 → 云端同步」UI                                                                                    |
| `docs/cloud-sync.md`                                  | 用户文档（配置步骤、FAQ、排障）                                                                                     |

### 3.2 部署与构建

| 文件                                                              | 改动                                                                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `.github/workflows/deploy-pages.yml`                              | 换成免密钥的 `actions/deploy-pages@v4` 流程                                                            |
| `.github/workflows/e2e.yml`                                       | 改为 `workflow_dispatch`（上游 e2e 在本仓库必失败，避免红色噪音）                                      |
| `vercel.json`                                                     | 指定 `outputDirectory: build`                                                                          |
| `src/utils/deployBase.ts`                                         | **按实际访问路径推导基路径**，取代上游写死的 `/qwerty-learner`（否则换仓库名部署会词典 404、路由失效） |
| `src/utils/wordListFetcher.ts` / `src/resources/soundResource.ts` | 改用 `getDeployBasePath()`                                                                             |
| `vite.config.ts`                                                  | `manualChunks` 拆分第三方依赖（入口包从 1.6MB 降到 331KB，抗网络中断）                                 |
| `index.html`                                                      | 脚本加载失败自动重试一次（防白屏）+ 长尾 SEO 保留                                                      |

### 3.3 音频

| 文件                                                              | 改动                                                                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/hooks/usePronunciation.ts`                                   | 弃用 Howler，改原生 `Audio` + LRU 缓存 + 预取共用缓存 + 失败重试；修复「偶发无声、手动点才有声」 |
| `src/pages/Typing/components/WordPanel/components/Word/index.tsx` | 换词自动播放去重（避免同一词触发两次互相打断）                                                   |

### 3.4 学习记录（会话 + 时长统计，2026-11-28 上线）

| 文件                                                  | 作用                                                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `src/utils/practice/types.ts`                         | `IPracticeSession` 会话类型、`SessionEndedBy` 结束原因、时长文案                                     |
| `src/utils/practice/session.ts`                       | **纯函数**：>5 分钟切分会话、双口径时长（activeSeconds/totalSeconds）、事件汇总                      |
| `src/utils/practice/recorder.ts`                      | 运行时记录器：挂 `wordRecords`/`chapterRecords` 的 Dexie `creating` 钩子 → 内存会话 → 每 20 秒 flush |
| `src/utils/practice/backfill.ts`                      | 历史回填：用旧 `wordRecords`/`chapterRecords` 的 `timeStamp` 重建历史会话（幂等，只读原始表）        |
| `src/utils/practice/stats.ts`                         | 今日/本周/累计、连续天数、近 14 天每日活跃时长、按天分组（纯函数）                                   |
| `src/utils/practice/index.ts`                         | 对外入口：`initPracticeSessions()` / `loadPracticeSessions()` / 聚合 API                             |
| `src/pages/Records/**`                                | 独立页面 `/records`（卡片 + 手机复习概览卡 `MobileReviewCard` + 纯 CSS 柱状图 + 按天分组的会话列表） |
| `src/pages/Typing/components/RecordsButton/index.tsx` | 顶部工具栏入口（挨着「查看数据统计」）                                                               |
| `src/utils/db/index.ts`                               | `RecordDB` 升 **version 4/5**，v4 新增 `practiceSessions`，v5 新增 `mobileReviews`                   |
| `src/utils/cloud-sync/merge.ts`                       | `practiceSessions` 自然键 = `startTime`；`mobileReviews` 自然键 = `word\|dict\|timeStamp`            |

### 3.5 手机端（点按背词完整版，2026-12-04）

| 文件                                                   | 作用                                                                                                                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/pages/M/**`                                       | 手机端点按背词页 `/m`：底部双 Tab（背词 / 统计）→ 练习（音节词块推荐 / 字母块拼词 / 四选一）→ 结算（含一键重练错词）                                                    |
| `src/pages/M/components/ChunkQuestionView.tsx`         | 音节词块拼词题：按音节块点选、点错不占槽位标红抖动并提示陷阱原因、支持「提示下一块」                                                                                    |
| `src/pages/M/components/QuestionMetaBar.tsx`           | 题目来源徽章（错词·错 N 次 / 到期复习 / 新词）+ 连击徽章                                                                                                                |
| `src/pages/M/components/StatsScreen.tsx`               | 手机端「统计」Tab：跨端总览、纯 CSS 近 14 天手机/电脑词量堆叠柱状图、易错字母 Top 6、高频错词榜（支持发音与一键「专练错词」）                                           |
| `src/utils/mobile/round.ts`                            | **纯函数**：音节词块 / 字母拼词 / 四选一生成；结合 `MistakeProfile` 生成个性化「错因陷阱块」（历史错因 → 高频易混 → 英语常见后缀/音近替换）                             |
| `src/utils/mobile/dict.ts`                             | 词库加载（复用 `wordListFetcher`，内存缓存，处理 Pages 子路径）                                                                                                         |
| `src/utils/mobile/progress.ts`                         | 本地进度（localStorage：今日词数/正确率/连续天数/轮数），数值有归一化防 NaN                                                                                             |
| `src/utils/mobile/queue.ts`                            | **纯函数**选词：错词池（错误次数 0.6 + 最近错误 0.4 排名 + 10 分钟冷却）、阶梯 SRS 到期池（错 1 天 / 连对 2/4/7/15 天 / 桌面错 2 天）、新词池                           |
| `src/utils/mobile/stats.ts`                            | **纯函数**跨端统计与错因画像：双端合并连续天数、14 天每日词量、高频错词榜、易错字母 Top N、`buildMistakeProfile`                                                        |
| `src/utils/mobile/session.ts`                          | 组一轮真实数据（`prepareReviewRound`）、专练错词轮（`prepareCustomWordsRound`）、首页池子统计（`previewReviewPools`）、跨端统计加载                                     |
| `src/utils/mobile/store.ts`                            | 读写 `mobileReviews`（答题记录）、`wordRecords` 错词、`practiceSessions` 会话；**不写** `wordRecords`（避免污染桌面 WPM 统计）                                          |
| `src/utils/mobile/sync.ts`                             | 手机同步薄封装：复用桌面 `syncNow('auto')`、同一份 `cloudSyncConfig`、同一个 `data.gz`                                                                                  |
| `src/utils/mobile/syllable.ts`                         | 音节切分纯函数（CET-6 2345 词拼回一致性 100%，已接入音节词块模式）                                                                                                      |
| `src/pages/M/components/SyncPanel.tsx`                 | 首页「☁️ 数据同步」折叠卡片（Owner/仓库/路径/Token/自动同步/立即同步）                                                                                                  |
| `src/utils/mobile/serviceWorker.ts`                    | 生产环境注册 `sw.js`（离线 + 可安装）                                                                                                                                   |
| `src/utils/mobile/chapters.ts`                         | **纯函数**跨端章节视图：按词库顺序每 20 词一章（与桌面 `wordList.slice` 一致），把手机复习过的词归回同一章；输出每章电脑/手机练习词数、错词数、覆盖率、估算正确率与状态 |
| `src/pages/M/components/ChapterScreen.tsx`             | 手机端「章节」Tab：118 章列表（筛选/分页 30 条）、覆盖率进度条、双端统计、当前章高亮、一键「练这章」                                                                    |
| `src/pages/Records/components/ChapterProgressCard.tsx` | 桌面 `/records` 的章节网格卡片（默认 24 章可展开），悬停显示双端详情与覆盖率                                                                                            |
| `src/utils/mobile/speak.ts`                            | 手机端发音偏好（`mobileSpeak:v1`：自动发音开关 + 美音/英音），与电脑端「自动发音」对齐；值与口音都做了合法性收敛                                                        |
| `src/pages/M/hooks/usePronunciation.ts`                | 手机端发音播放器：复用桌面 `generateWordSoundSrc`（美音 type=2 / 英音 type=1，含词形清洗），同 URL 复用 Audio（LRU 6）+ 失败重试                                        |
| `public/sw.js`                                         | `v2` 缓存策略：导航 network-first，静态资源/词典 stale-while-revalidate，有道发音 cache-first（上限 180 条）                                                            |
| `public/manifest.json`                                 | 补了 `id/scope/orientation` + `shortcuts`（长按图标直达「手机背词」）                                                                                                   |
| `index.html`                                           | viewport 加 `viewport-fit=cover`（刘海屏安全区）                                                                                                                        |
| `src/index.tsx`                                        | 路由：`/m` 手机和桌面都可访问；手机端 `/*` 默认跳 `/m`；原宣传页保留在 `/mobile`                                                                                        |

注意：

1. **已接真实数据（2026-12-04）**：题目来自「桌面错词（云同步拉下来）+ 阶梯 SRS 到期复习 + 新词」三段队列；答题写入 `mobileReviews`（DB v5），随云同步按 `word|dict|timeStamp` 自然键并集回电脑。手机上在「数据同步」卡片填一次 Token 即可，与电脑共用同一个 `cloudSyncConfig` 和 `data.gz`。
2. **阶梯 SRS 与已掌握判定**：手机端最近连续 3 次答对且都晚于最后一次错误 → 移出错词池；到期间隔按连对次数阶梯拉长（答错 1 天，连对 1/2/3/4+ 次 → 2/4/7/15 天）；桌面错词超过 2 天也会转进到期池（错词池只保留近 2 天的错词，且 10 分钟内刚练过的降权到池尾）。
3. Service Worker **只在生产构建注册**（开发环境会缓存住 vite 模块）；改 `public/sw.js` 时把 `VERSION` 加一位，`activate` 会清旧缓存。
4. 手机端页面**不要用 `<input>`/`<textarea>`**（同步设置卡片里那几个输入框除外）：会弹键盘，全部点按；按钮 ≥48px、底部留 `safe-area-inset-bottom`。
5. 验证方式：Node 纯函数断言（含 CET-6 全词库音节拼回 + 陷阱块零碰撞 + 127 条章节断言）+ 本机 Chrome Playwright（`channel: 'chrome'`，390x844 触屏）完整流程，临时脚本不进仓库。
6. **自动发音（2026-12-11）**：手机端每换一个词自动朗读（默认开），首页「发音」区块可关闭或切美音/英音，配置存 `mobileSpeak:v1`；音频 URL 与电脑端同一个生成器，切题前会预取下一词，播放被浏览器策略拦掉时 220ms 重试一次。Service Worker 对有道音频做 cache-first，听过的词断网也能播。
7. **章节口径（2026-12-07）**：章节 = 词库顺序每 `CHAPTER_LENGTH=20` 词一章（0 基，与桌面章节切换完全一致），所以手机端随机抽的词也能归到它在本词典里的同一章。章节「已覆盖」用**全部** `wordRecords`（`loadAllWordRecords`），错词队列仍用 `loadWrongWordRecords`；`accuracy` 是 `覆盖词数/(覆盖词数+双端错误次数)`，UI 标注为「估算正确率」。桌面 `/records` 的章节卡片跟随当前词典（`currentDictIdAtom`）。

## 4. 云同步机制要点（修改前必读，这些坑都踩过）

1. **数据流**：本地 Dexie 全库 + localStorage 配置 → gzip → base64 → GitHub Contents API 单文件
2. **冲突策略**：记录级并集合并（不是覆盖），配置文件级三方合并
3. **脏标记**：Dexie 三个写钩子（creating/updating/deleting）标记 `localDirty`
4. **触发点**：应用启动（`initCloudSyncOnStartup`）、切回页面（`initCloudSyncOnFocus`）、章节完成后 30 秒防抖（`scheduleAutoUpload`）
5. **踩过的坑（勿回退）**：
   - GitHub API 响应带 `max-age=60` 缓存 → 命中缓存会拿到**过期 sha** → PUT 409。修复：URL 追加变化参数 `?_=<时间戳>` 做 cache buster
   - **不要**用 `Cache-Control`/`Pragma` 请求头绕缓存：不在 GitHub CORS 白名单，预检失败 → `Failed to fetch`
   - 需要跨标签页互斥锁（localStorage 锁），否则多页面同时写会撞 409
   - 网络类失败要自动重试（`fetchWithRetry`，3 次退避 + 25s 超时），且**静默重试一次仍失败**才提示用户
   - 内容与上次同步哈希一致时不要重复上传（避免刷提交历史）
6. **新增表要处理的两件事（学习记录踩过）**：
   - `merge.ts` 的 `naturalKeyOf` 必须给新表一个自然键，否则会走到 `default` 分支「按整行内容去重」：同一条记录内容一变（例如会话在两次 flush 之间变长）就会变成两条
   - 整库导入是 `clearTablesBeforeImport: true`，所以「数据表被清空后要能自愈」的逻辑（如历史回填的 `count() === 0` 判断）不要加永久标记
7. **翻译类扩展会污染单页应用（2026-11-28 踩过）**：前端路由切换不重建页面，翻译扩展在 `/records` 注入的顶部状态栏（✕ + 设置 + 网址 + 标题）在切回 `/` 后不会销毁；用户点它的 ✕ 会被"还原"到它记住的旧 URL，表现为「顶部一直有条白条，一关就跳回上一页」。
   - 修复：`index.html` 上同时给三个"别翻译"信号 —— `<html translate="no">`、`<body class="notranslate">`、`<meta name="google" content="notranslate">`（改完 `build/index.html` 里能在 `<html>` / `<body>` / `<head>` 各验证到）。
   - 顺带修的路由毛刺：`/records` 返回改成"从工具栏进来就 `navigate(-1)`、直接输地址才回首页"，不再往历史里追加一条 `/`。

## 5. 数据现状（原记录的个人数据已移除）

本节原始内容原本记录了作者本机的真实学习数据（词记录/章节记录规模、练习日期与时段、语速与正确率趋势、易错字母与错词分布等），属于个人使用数据，**已移除**。

需要类似规模参考时，直接从 `RecordDB` 导出统计：`wordRecords` / `chapterRecords` 计数，加 `practiceSessions` 的会话数与时长即可。

## 6. 待开发功能（已确认的范围）

### A. 会话记录 + 时长统计（P0）— **已实现（2026-11-28）**

- 新 Dexie 表 `practiceSessions`（DB 升到 version 4），随云同步自动备份（全库导出已覆盖）
- 字段：`startTime, endTime, activeSeconds, totalSeconds, chapterCount, wordCount, uniqueWordCount, correctCount, wrongCount, dicts[], chapters[], avgWpm, accuracy, endedBy`
- 切分规则：相邻记录间隔 **> 5 分钟**断开
- 双口径：`activeSeconds = Σ min(间隔, 60s)`；`totalSeconds = 末 − 首`
- 历史回填：用现有 `wordRecords`/`chapterRecords` 的 `timeStamp` 一次性重建（不改动原始记录）
- UI：**独立页面 `/records`**，顶部工具栏加图标入口（挨着「查看数据统计」）
- 页面内容：今日/本周/累计卡片 + 连续天数、近 14 天活跃时长柱状图、按天分组的会话列表

实现要点 / 踩坑（改这块之前必读）：

1. **事件源是 Dexie 写入钩子**（`wordRecords.create` / `chapterRecords.create`），所以打字页、错题本、复习模式全部自动覆盖，没动任何业务组件。
2. **钩子会拦截云同步的批量导入** → 记录器只接受「时间戳距现在 ≤ 10 分钟」的事件（`EVENT_RECENCY_SECONDS`），否则一次 pull 就会凭空生成一个几千词、几小时长的假会话。
3. **启动顺序**：`initPracticeSessions()` 先回填、后启动记录器（见 `src/index.tsx`），且云同步放在回填完成之后，避免整库导入和回填抢表。
4. **结束原因** `endedBy`：`live`（每 20 秒 flush 的进行中状态）/ `idle`（5 分钟无事件）/ `hidden`（页面切走）/ `unload`（关页）/ `backfill`（历史重建）。页面隐藏后 5 分钟内回来继续练，仍算同一个会话（保证「>5 分钟才断开」的唯一口径）。
5. **正确/错误口径**：会话里有章节记录就用章节的 `correctCount/wrongCount`（按键级，最准）；只有词记录（练到一半）时用 `timing.length + 1` 估算正确按键数。
6. 统计与切分都是纯函数（`session.ts` / `stats.ts`），可以用 esbuild 打包后在 node 里直接跑断言，不必开浏览器。

### B. 键位错误热图（P1，未做）

- 现有 `Analysis` 页的「按键错误次数排行」统计的是**按错的键的绝对次数**（元音等字母天然高频，容易误导），需重做指标
- 新指标：**错误率** = 该字母出错次数 ÷ 该字母出现总次数（分母由所有词记录字母频次得出）
- 混淆矩阵：`目标字母 → 实际按成什么`（TOP 榜）
- 键盘热图：QWERTY 三行布局，5 档配色，悬停显示详情
- 数据源：`wordRecords.mistakes`（结构 `{ [字母索引]: [按错的键...] }`）

### 暂缓（明确说先不做）

- 每日目标 + 达成率
- 错词掌握度 + 间隔重复复习队列
- 单词档案页、学习日历打卡

## 7. 代码约定与验收标准

- **TypeScript 零错误**：改完 `npx tsc --noEmit` 必须 exit 0
- **不引入新依赖**（除非确有必要）：图表用纯 CSS/div 或已有 echarts
- **新建表/改 schema**：记得 Dexie `this.version(N).stores({...})` 递增，并确认云同步导出/导入能带上
- **改完必须部署验证**：push 后轮询 GitHub Actions 到 `conclusion=success`，再打开线上地址（可在 URL 加 `?v=<commit>` 绕缓存）确认页脚 Build = 新 commit
- **数据安全**：任何同步逻辑改动都要保证「不覆盖、不丢记录」，合并只做并集

## 8. 常用排查手段

| 场景             | 做法                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 同步失败         | 页面顶部横幅有具体原因；控制台 `__qwertyAudio` 是音频统计，同步状态看 `localStorage.cloudSyncState`                                          |
| 确认是否上传成功 | 查备份仓库提交历史，每次成功都有 `chore(cloud-sync): 备份学习数据 <时间>` 提交                                                               |
| 解析备份内容     | `pako.ungzip` 解 gzip → JSON，结构是 dexie-export-import 格式：`payload.database.data.tables`(元数据) / `payload.database.data.data`(行数据) |
| 线上加载不出来   | 先看是不是 `build/` 产物路径或 basename 问题；`deployBase.ts` 负责子路径                                                                     |

## 9. 协作偏好（重要）

- 中文交流；结论先行，给可验证的证据（抓包/文件/实测），不要只说"应该可以"
  报障常用截图
  改完要告诉使用者**具体怎么验收**
