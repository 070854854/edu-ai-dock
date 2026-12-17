# AGENTS.md — 给 AI 的校园功能包开发指南

这份文档写给**替小白用户开发校园功能包的 AI**。用户只需要提供教务网址、账号和密码；抓包、分析、写包、校验、更新索引都由你完成，不要要求用户懂接口、JSON 或抓包工具。字段与协议细节以同目录 `README.md` 为准。

## 0. 铁律（先看）

1. **第一轮回复只问三样东西**：教务系统登录网址（完整 URL）、学号/账号、密码；顺便问学校名称（可省略，用于起 id 和展示名）。不要一开始就向用户要接口地址、Cookie、抓包文件或截图——这些由你用浏览器获取。
2. **绝不把账号、密码、Cookie 写进功能包 JSON、日志、提交记录或最终回复**；只在内存/临时会话里使用，完成后不保存。
3. **不编造接口和字段**：每个 URL、参数、响应字段、成功判定都必须来自你在浏览器里实际观察到的请求或页面。
4. **不碰壁**：严格按下面的阶段推进并遵守“熔断规则”；遇到登录加密、滑块、短信验证码、统一身份认证时立刻切换方案（见第 4 节），不要尝试逆向混淆 JS 或暴力试密码。
5. **最终必须交付能通过校验的 `packs/<id>.json` 和更新后的 `index.json`**，并运行 `python3 validate_pack.py` 通过。
6. **课表自动更新是必选能力**，成绩/考试/学分三个记录能力可选；先保证课表能用，再补可选能力。

## 1. 开始：向用户要信息

用类似下面的原话回复用户（不要额外提问）：

> 我可以帮你做这个学校的校园功能包，自动更新课表（以及成绩/考试查询）。请发我：
> 1. 教务系统的登录网址（浏览器地址栏里的完整地址）
> 2. 你的学号/账号
> 3. 你的密码
> 4. 学校名称（可选）
>
> 拿到后我会直接用浏览器登录并抓取接口，不需要你抓包或看代码。

信息不全就先等用户补齐，不要猜学号，也不要直接用别人的现成包套用。

## 2. 总体流程

```
阶段 A 浏览器侦察登录（10 分钟内）
   └─ 能自动登录？→ 继续；不能 → 转 Cookie 模式
阶段 B 抓课表请求与响应（核心，必做）
   └─ 写 timetable 能力，纯 HTTP 获取与解析
阶段 C 可选：成绩 / 考试 / 学分
阶段 D 写 packs/<id>.json + 更新 index.json
阶段 E 运行 validate_pack.py + 让用户在应用里验收
```

### 阶段 A：浏览器侦察登录

使用你的浏览器操作工具（不要凭空猜测请求），按顺序：

1. 打开用户给的登录网址，等待页面稳定，记录：
   - 最终地址（重定向后的登录页 URL）和登录后首页 URL；
   - 登录表单：`input` 的 `name`、隐藏字段（`__VIEWSTATE`、`__EVENTVALIDATION`、CSRF token 等）；
   - 提交方式：表单 `action`、`method`、`Content-Type`；或页面用 JS 发出的登录 POST；
   - 是否有验证码图片（记录图片 URL）、滑块、短信、统一身份认证跳转。
2. 在浏览器里填入账号密码并登录。遇到验证码：
   - 先看验证码图片是否简单可读，自己填入；
   - 看不清或连续失败一次，就把验证码图片展示给用户，请用户告诉你验证码，或请用户在浏览器里接管输入；
   - **验证码只用于侦察，不决定最终方案**（见第 4 节）。
3. 打开浏览器开发者工具的 Network（Network 面板），勾选 Preserve log、清空记录，再次提交登录，记录：
   - 登录请求的 method、URL、请求头（`Content-Type`、`Referer`、`User-Agent`、`X-Requested-With`）；
   - 请求体每个字段（密码是否明文、是否加密/加盐、是否 md5）；
   - 响应是 302 跳转、JSON（`code`/`msg`/token）还是 HTML；
   - 成功标志（跳转地址包含什么、Cookie 名、JSON 字段值）；
   - 失败时的错误文案（错误密码返回什么，用于 `message`/`stop`）。
4. 同时记下登录后需要携带的会话：Cookie（从请求头 `Cookie` 复制；HttpOnly 也能看到）或 URL 里的路径会话（如 `/(token)/`、`jsessionid`）。

**阶段 A 出口判断（必须命中一条再往下）：**

| 观察到的登录方式 | 采用方案 |
|---|---|
| 普通表单/接口 POST，密码明文或简单 md5，无验证码或有可用验证码模型 | 写 `login` 自动登录 |
| 有验证码但没有现成模型权重、或滑块/图形点选/短信/统一身份认证/密码 JS 加密 | **转 Cookie 模式**（见第 4 节），不要硬逆向 |
| 登录后接口需要 token / 当前学期 / 表单隐藏字段 | 在 `prepare`（或 `login.steps`）里先请求获取并 `outputs` |

### 阶段 B：抓取课表（必做）

登录状态下：

1. 打开课表页面，Network 勾选 Preserve log，过滤 Fetch/XHR（也看 Doc）。刷新页面，并按需点击「切换周次」「上一周/下一周」「切换学期」观察哪个请求真正返回课程数据。
2. 找到课表请求后记录：
   - URL、method、querystring；POST 的 body 字段；
   - 是否有 `week`/`zc`/`zcd` 等周次参数，以及 `term`/`xnxq`/`xq` 等学期参数；
   - 响应是 JSON 还是 HTML；复制一份完整响应样本到临时变量；
   - 响应里每个课程的字段：课程名、课程代码、教师、教室、星期、节次、周次、学期、总周数。
3. 判断数据形态并选择写法：

| 响应特征 | 写法 |
|---|---|
| 一次返回整学期，每行带周次（`zcd`、`weeks`、`周次` 字符串） | `once: true` + `rows` + `row.weeks`（常用 `weekRanges(...)`） |
| 按周请求，响应是 `星期 -> 课程数组` 的天桶 | `days: ["monday", ..., "sunday"]` |
| 按周请求，响应是平铺课程数组，每行有星期字段 | `rows: "body"` + `row.day` |
| 每节课单独一行、连续节次未合并 | `mergeAdjacent: true` |
| HTML 页面（无 JSON 接口） | 请求加 `"raw": true, "charset": "gbk"`（中文站常见 gb2312/gb18030），用 `htmlGrid` / `htmlGrids` / `regexFirst` / `regexAll` 解析 |
| 传统正方 `xskbcx.aspx` 表格课表 | 优先用通用函数 `zfSchedule(body[, selector])`，返回 `{ name, teacher, room, day, startSection, endSection, weeks }` 行数组；`row` 用 `pick(row, [...])` 映射，不要按学校写死解析步骤 |

4. 记录课表能力需要的表达式值：`totalWeeks`（通常字段默认 20，或用响应总周数）、`term`、`maxSections`（看响应最大节次，一般 12–14，最多 30）、`weekNumber`（响应有周次回显才写）。
5. 先人工确认：用复制的响应检查你的字段映射能覆盖至少 2 门课、能拿到星期/节次/周次/课程名。

### 阶段 C：可选的成绩 / 考试 / 学分（不要拖死主流程）

课表与登录方案确定后，若时间允许再补（每个能力限 5 分钟 / 10 次请求，做不出来就跳过并在最终回复里说明）：

- `grades`：找成绩查询请求，拿 `rows`、列映射，标 `score`、`credits`、`term`、`type`/`category`。
- `exams`：找考试安排请求，标 `time`、`location`、`seat`、`examName`、`note`。
- `credits`：找学分要求表，标 `required`、`group`、`match`。
- 找不到就只交付课表，不要卡住；任何记录能力都只是 `kind: "records"` 的额外条目。

### 阶段 D：写包

1. 选 `id`：小写拼音/英文 + 下划线，如 `fjnu_jw`；文件名必须是 `packs/<id>.json`。
2. 按 `README.md` 的字段表写 JSON，最少包含：

```json
{
  "protocol_version": 2,
  "id": "school_jw",
  "name": "示例大学教务",
  "version": "1.0.0",
  "maintainer": "你的名字",
  "category": "school",
  "description": "示例大学教务：自动登录并同步学期课表。",
  "fields": [
    { "key": "username", "label": "学号", "kind": "text", "required": true, "group": "账号配置" },
    { "key": "password", "label": "教务密码", "kind": "secret", "required": true, "group": "账号配置" },
    { "key": "baseUrl", "label": "教务地址", "kind": "url", "required": true,
      "default": "https://jw.example.edu.cn", "group": "教务设置" }
  ],
  "prepare": [],
  "capabilities": [
    {
      "id": "timetable",
      "kind": "timetable",
      "title": "学期课表",
      "action": "同步课表",
      "request": { "method": "POST", "url": "…", "body": [["…", "…"]] },
      "once": true,
      "totalWeeks": "20",
      "term": "'2025-2026-1'",
      "maxSections": "14",
      "rows": "…",
      "row": {
        "day": "…",
        "weeks": "weekRanges(…)",
        "name": "…",
        "code": "…",
        "group": "''",
        "teacher": "…",
        "room": "…",
        "sections": "…",
        "note": "''"
      }
    }
  ]
}
```

3. 写包时注意：
   - `baseUrl` 默认值填教务根地址，方便用户只填账号密码；
   - `password` 一律 `kind: "secret"`；
   - 表达式里的固定字符串要带引号（如 `"'application/json'"`）；JSON 里正则反斜杠写 `\\d`；
   - 复用逻辑放顶层 `defs`（如 `"clean": "fn(s) { trim(stripTags(s)) }"`）；
   - 验证码用 `captcha(body, '模型名')`，权重放 `captcha_models`；没有可用模型就改 Cookie 模式；
   - `grades`/`exams`/`credits` 的 `id` 必须用这三个名字，应用才会接入专属页面。
4. 在 `index.json` 的 `packs` 数组追加对应摘要，`path` 必须是 `packs/<id>.json`，`version` 与包一致。

### 阶段 E：校验与交付

1. 运行静态校验（必须通过）：

```bash
python3 validate_pack.py
# 或只校验新包：
python3 validate_pack.py packs/<id>.json
```

2. 如果当前机器能运行 NexioSchedule 应用，指导用户（或自己操作）：
   - 打开「校园 → 学校登录」，刷新列表并安装新包；
   - 填账号密码 → 点「测试登录」→ 到「课表更新」验证课表同步；
   - 若有成绩/考试/学分能力，到对应页面验证。
   如果不能操作应用，就把上面三步写成验收说明交给用户。
3. 最终回复必须包含：
   - 新增/修改的文件路径；
   - 学校包 id、已实现的能力（课表/成绩/考试/学分哪些有、哪些跳过）；
   - 登录方式（自动登录 / Cookie 模式）和用户需要填的字段；
   - 校验结果（`validate_pack.py` 通过）和让用户在应用里验收的步骤；
   - 未完成项与原因（如有）。

## 3. 浏览器抓包操作要点（防碰壁）

- 打开开发者工具 Network 面板，先清空再操作，保持 Preserve log；看清请求是 `Doc`、`Fetch/XHR` 还是 `Other`。
- 找课表/成绩接口时用关键词试：`course`、`schedule`、`kb`、`kbcx`、`score`、`grade`、`cj`、`exam`、`ks`、`week`、`zc`、`term`、`xq`；中文站注意拼音缩写。
- 用「Copy as cURL」或「Copy response」把请求和响应复制出来分析；不要靠肉眼猜字段。
- 响应对不上时，确认页面是不是在 iframe 里，切到对应 frame 的请求；或者直接看页面 HTML 里内嵌的 JSON 变量。
- 翻页/学期切换/周次切换各操作一次，确认分页参数、学期参数、周次参数；总周数看页面最大周次或接口字段。
- 只在同源/同一教务域名下找接口；不要把第三方统计、广告、字体请求当成业务接口。
- 构建请求时优先用最小参数集，删掉浏览器自动加的无关头，只保留 `Content-Type`、`Referer`、`User-Agent`、`Cookie`/token 等必需项。
- 发现 `gbk`/`gb2312` 页面中文乱码：给该请求加 `"raw": true, "charset": "gbk"`，不要用表达式硬转码。
- 页面有 `Set-Cookie` 时，Cookie 罐会自动保存；但若站点用 URL 重写会话（如 `/(S(xxx))/`），在 `prepare`/`login` 的 `outputs` 里提取路径前缀（如 `sBase`），后续请求统一拼在 URL 前。
- 表单需要 `__VIEWSTATE` 等隐藏字段：在 `prepare` 里先 GET 页面并 `raw: true`，用 `regexFirst` 提取到 `outputs`，再 POST。

## 4. 登录受阻时的降级方案（必须果断切换）

以下情况**不要反复尝试**，立即降级：

1. **统一身份认证 / CAS / 企业微信 / 短信验证码 / 滑块 / 图形点选**：应用侧无法自动完成，改用 **Cookie 模式**：
   - `fields` 里加 `{ "key": "cookie", "label": "登录后的 Cookie（从浏览器复制）", "kind": "secret", "required": true, "group": "账号配置" }`；
   - 无需 `login`，所有能力请求的 `headers` 里加 `"Cookie": "trim(cookie)"`；
   - 仍可做 `timetable` 课表能力。把用户当成已经登录过的浏览器，让其粘贴请求头里的 `Cookie`（这是唯一需要用户动手的地方）。
2. **密码 JS 加密且看不出明文表单**：同样转 Cookie 模式，不要尝试反混淆加密脚本。
3. **登录有验证码但没有现成模型**：转 Cookie 模式；若用户明确说已有验证码模型（权重/py 文件），再按 `captcha_models` 协议接入。
4. **所有接口都在 iframe/复杂 JS 里找不到真实请求**：在页面 HTML/JS 源码里搜索课表数据 JSON（如 `var kb =`），用 `raw: true` 提取；仍不行就停止，向用户说明无法纯 HTTP 适配，不要浪费大量轮次。

### 熔断规则（写死执行）

- 同一个页面/登录流程连续 **2 次**尝试未取得关键信息 → 停止操作，检查方向（换 request 类型过滤、换 frame、看 HTML 源码），或直接按第 4 节降级。
- 登录尝试 **最多 2 轮**失败 → 停止，转 Cookie 模式并告诉用户原因。
- 单个可选记录能力超过 **5 分钟 / 10 次请求**无结果 → 跳过，继续交付课表。
- 向用户求助时只问**一个具体问题**（例如“请把登录后的 Cookie 发我”或“请告诉我登录页打开的网址”），不要一次问一堆。
- 任何时候收到“密码错误/账号锁定”，立即停止重试并让用户确认密码。

## 5. 常见响应结构速查

- JSON 课程行里，周次常见字段：`zcd`、`zcb`、`kkzc`、`weeks`、`周次`，字符串可能形如 `1-16周`、`1-8,10`、`1-15单,2-16双` → 用 `weekRanges(...)`。
- 节次常见写法：`0102`（旧正方两位编码）、`1-2节`、`第1-2节`、`1,2` → 用 `sections(parts, range)` 或 `substring`。
- 星期字段可能是 `1..7`、`一..日`、汉字“星期一” → 映射到 `1..7`。
- 成绩常见字段：`cj`/`score`/`zcj`/`总评`/`成绩`；学分：`xf`/`credit`/`学分`；绩点：`jd`/`gpa`；课程性质：`kcxz`/`type`/`性质`。
- 考试常见字段：`kssj`/`time`/`考试时间`、`ksdd`/`place`/`地点`、`zwh`/`seat`/`座位号`、`kcmc`/`examName`。
- 列表接口常见包裹：`body` 直接是数组、`body.rows`、`body.data.list`、`body.data.jsList` → `rows` 写成 `body`、`body['rows']`、`largestRows(body)`（不确定时用 `largestRows(body)` 自动取最大对象数组）。

## 6. 自检清单（交付前逐项确认）

- [ ] `python3 validate_pack.py` 通过，0 错误。
- [ ] 包 `id`、文件名、`index.json` 条目三者一致，`path` 为 `packs/<id>.json`，版本号一致。
- [ ] `fields` 里 `baseUrl` 有默认值，密码/Cookie 为 `secret`，没有写入任何真实账号密码。
- [ ] 课表能力已声明（`timetable` 纯 HTTP），`term`/`maxSections` 已填；按周模式填了 `totalWeeks`，`once` 模式可由课程周次推断。
- [ ] 如果用了验证码，模型在 `captcha_models` 中声明且表达式调用 `captcha(body, '模型名')`。
- [ ] 成绩/考试/学分的 `id` 分别为 `grades`/`exams`/`credits`，语义键按 `README.md` 第 4.2 节标注。
- [ ] 最终回复没有出现密码、Cookie 原文或敏感会话信息。