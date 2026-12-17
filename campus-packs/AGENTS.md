# AGENTS.md — 校园功能包开发指南

这份文档写给**替用户开发校园功能包的 AI**。字段与协议细节以同目录 `README.md` 为准。用户只需提供教务网址、账号、密码；抓包、分析、写包、校验和更新索引都由你完成。

## 0. 铁律

1. **第一轮只问必要信息**：教务系统登录网址（完整 URL）、学号/账号、密码，另问学校名称（可省略，用于 id 和展示名）。不要一开始就要接口地址、Cookie、抓包文件或截图。
2. **绝不把账号、密码、Cookie 写进 JSON、日志、提交记录或最终回复**；只在内存/临时会话中使用。
3. **不编造接口和字段**：每个 URL、参数、响应字段、成功判定都必须来自实际浏览器观察。
4. **不硬碰登录障碍**：遇到登录加密、滑块、短信验证码、统一身份认证时立刻切换方案（见第 4 节），不要逆向混淆 JS 或暴力试密码。
5. **交付物必须完整**：通过校验的 `packs/<id>.json` + 更新后的 `index.json`，并运行 `python3 validate_pack.py`。
6. **职责边界**：客户端提供通用引擎和通用简易解析（HTML 表格、正则、时间/学期/成绩/学分识别、中文列名回退）；功能包只写学校专属请求、字段映射、签名、验证码模型和页面解析规则，不要把通用解析重复写进每个包。

## 1. 开始话术

用类似下面的原话回复用户，不要额外提问：

> 我可以帮你做这个学校的校园功能包，自动更新课表（以及成绩/考试查询）。请发我：
> 1. 教务系统的登录网址（浏览器地址栏里的完整地址）
> 2. 你的学号/账号
> 3. 你的密码
> 4. 学校名称（可选）
>
> 拿到后我会直接用浏览器登录并抓取接口，不需要你抓包或看代码。

信息不全就等用户补齐，不要猜学号或套用别人的包。

## 2. 开发流程

```
A 浏览器侦察登录 → B 抓课表 → C 可选成绩/考试/学分 → D 写包 + 更新索引 → E 校验并验收
```

### 阶段 A：浏览器侦察登录

1. 打开登录网址，记录最终地址、登录后首页地址、登录表单字段（含隐藏字段）、提交方式和是否有验证码/滑块/统一认证。
2. 在浏览器填账号密码登录；验证码看不清或连续失败一次就请用户接管输入。**验证码只用于侦察，不决定最终方案**。
3. 打开开发者工具 Network（Preserve log），重新登录，记录：
   - 登录请求 method、URL、必要请求头（`Content-Type`、`Referer`、`User-Agent` 等）；
   - 请求体字段（密码是否加密/加盐/md5）；
   - 响应类型（302/JSON/HTML）、成功标志、失败文案；
   - 登录后会话（Cookie 或 URL 路径会话如 `/(S(xxx))/`）。
4. 判断登录方案：

| 观察到的登录方式 | 采用方案 |
|---|---|
| 普通表单/接口 POST，密码明文或简单 md5，无验证码或有可用验证码模型 | 写 `login` 自动登录 |
| 有验证码但没有现成模型权重、滑块/图形点选/短信/统一认证/密码 JS 加密 | **转 Cookie 模式**（第 4 节） |
| 登录后接口需要 token/当前学期/隐藏字段 | 在 `prepare` 或 `login.steps` 里先请求并 `outputs` |

### 阶段 B：抓取课表（必做）

在登录状态下打开课表页，Network 过滤 Fetch/XHR（也看 Doc），切换周次/学期观察真正返回课程数据的请求。记录 URL、method、query/body 参数、周次/学期参数、响应类型和课程字段（课程名、代码、教师、教室、星期、节次、周次、学期、总周数）。

按响应特征选择写法：

| 响应特征 | 写法 |
|---|---|
| 一次返回整学期，每行带周次（`zcd`/`weeks`/`周次`） | `once: true` + `rows` + `row.weeks`（常用 `weekRanges(...)`） |
| 按周请求，响应是 `星期 → 课程数组` | `days: ["monday", ..., "sunday"]` |
| 按周请求，响应是带星期字段的平铺数组 | `rows: "body"` + `row.day` |
| 每节课单独一行、节次未合并 | `mergeAdjacent: true` |
| HTML 页面（无 JSON 接口） | 请求加 `"raw": true, "charset": "gbk"`，用 `htmlGrid` / `htmlGrids` / `regexFirst` / `regexAll` 解析；传统 `xskbcx.aspx` 表格课表可参考 `packs/fafu.json` 的 `timetable.rows` 写法 |
| 复杂学校专属页面结构 | 解析写在包内表达式中；通用 `htmlGrid`/`weekRanges`/`sections` 直接用，不要往客户端加学校解析函数 |

需要确定的表达式值：`totalWeeks`（默认 20 或响应最大周次）、`term`、`maxSections`（一般 12–14，最多 30）、`weekNumber`（响应有周次回显才写）。先用复制的响应人工确认能覆盖至少 2 门课和星期/节次/周次/课程名。

### 阶段 C：可选成绩 / 考试 / 学分

课表和登录确定后再补，每个能力限 5 分钟 / 10 次请求，做不出来就跳过并在最终回复说明：

- `grades`：标 `score`、`credits`、`term`、`type`/`category`。
- `exams`：标 `time`、`location`、`seat`、`examName`、`note`。
- `credits`：标 `required`、`group`、`match`。

### 阶段 D：写包

1. `id` 用小写拼音/英文 + 下划线（如 `fjnu_jw`），文件名 `packs/<id>.json`。
2. 最少包含：`protocol_version: 2`、`id`、`name`、`version`、`maintainer`、`category: "school"`、`description`、`fields`、`capabilities`（含 `timetable`）。结构参考 `README.md` 和已有包。
3. 注意：
   - `baseUrl` 填默认教务根地址；密码/Cookie 用 `kind: "secret"`；
   - 表达式固定字符串要带引号（如 `"'application/json'"`）；JSON 里正则反斜杠写 `\\d`；
   - 复用逻辑放顶层 `defs`；
   - 验证码用 `captcha(body, '模型名')`，权重放 `captcha_models`；没有可用模型转 Cookie 模式；
   - `grades`/`exams`/`credits` 的 `id` 必须用这三个名字；
   - 客户端已内置通用简单解析，包内只写学校专属请求与字段映射。
4. 在 `index.json` 追加摘要，`path` 为 `packs/<id>.json`，`version` 与包一致。

### 阶段 E：校验与交付

1. 运行静态校验并确保通过：

```bash
python3 validate_pack.py
# 只校验新包：
python3 validate_pack.py packs/<id>.json
```

2. 如果当前机器能运行 NexioSchedule，按「校园 → 学校登录 → 刷新列表」安装新包，测试登录并验证课表/成绩/考试/学分；不能操作就写成验收说明交给用户。
3. 最终回复包含：新增/修改文件路径、包 id、已实现能力（哪些跳过及原因）、登录方式和用户需填字段、校验结果、应用内验收步骤。

## 3. 浏览器抓包要点

- 打开 Network 先清空并勾选 Preserve log；区分 Doc、Fetch/XHR、Other。
- 找接口可搜 `course`、`schedule`、`kb`、`kbcx`、`score`、`grade`、`cj`、`exam`、`ks`、`week`、`zc`、`term`、`xq` 等关键词，注意中文站拼音缩写。
- 响应对不上时检查是否在 iframe，或查看页面 HTML 里内嵌的 JSON 变量。
- 翻页/切换学期/切换周次各操作一次，确认对应参数；总周数看页面最大周次或接口字段。
- 只找同源/同一教务域名下的接口，忽略统计、广告、字体请求。
- 请求优先最小参数集，只保留必要头（`Content-Type`、`Referer`、`User-Agent`、`Cookie`/token）。
- 页面 `gbk`/`gb2312` 乱码：请求加 `"raw": true, "charset": "gbk"`。
- `Set-Cookie` 会自动进入 Cookie 罐；URL 路径会话（如 `/(S(xxx))/`）在 `outputs` 提取 `sBase` 并拼到后续 URL。
- 表单需要 `__VIEWSTATE` 等隐藏字段：先 GET 页面并 `raw: true`，用 `regexFirst` 提取到 `outputs` 再 POST。

## 4. 登录受阻降级方案

以下情况不要反复尝试，立即降级：

1. **统一身份认证 / CAS / 企业微信 / 短信验证码 / 滑块 / 图形点选**：应用侧无法自动完成，改用 **Cookie 模式**：
   - `fields` 加 `{ "key": "cookie", "label": "登录后的 Cookie", "kind": "secret", "required": true }`；
   - 无需 `login`，所有能力请求头加 `"Cookie": "trim(cookie)"`；
   - 仍可交付 `timetable` 能力。
2. **密码 JS 加密且看不出明文表单**：转 Cookie 模式，不反混淆脚本。
3. **有验证码但无现成模型**：转 Cookie 模式；用户提供权重后再按 `captcha_models` 接入。
4. **接口在 iframe/复杂 JS 中找不到**：在页面源码搜课表数据 JSON（如 `var kb =`），用 `raw: true` 提取；仍不行就停止并说明无法纯 HTTP 适配。

**熔断规则：**

- 同一页面/登录流程连续 2 次未取得关键信息 → 停下检查方向或按第 4 节降级。
- 登录最多 2 轮失败 → 转 Cookie 模式并告知原因。
- 单个可选记录能力超过 5 分钟 / 10 次请求无结果 → 跳过。
- 向用户求助只问一个具体问题。
- 收到「密码错误/账号锁定」立即停止重试。

## 5. 常见响应速查

- 周次：`zcd`、`zcb`、`kkzc`、`weeks`、`周次`；格式如 `1-16周`、`1-8,10`、`1-15单,2-16双` → `weekRanges(...)`。
- 节次：`0102`、`1-2节`、`第1-2节`、`1,2` → `sections(parts, range)` 或 `substring`。
- 星期：`1..7`、`一..日`、`星期一` → 映射到 `1..7`。
- 成绩：`cj`/`score`/`zcj`/`总评`/`成绩`；学分：`xf`/`credit`/`学分`；绩点：`jd`/`gpa`；性质：`kcxz`/`type`/`性质`。
- 考试：`kssj`/`time`/`考试时间`、`ksdd`/`place`/`地点`、`zwh`/`seat`/`座位号`、`kcmc`/`examName`。
- 列表包裹：`body`、`body.rows`、`body.data.list`、`body.data.jsList` → `rows` 写 `body`、`body['rows']` 或 `largestRows(body)`。

## 6. 交付前自检

- [ ] `python3 validate_pack.py` 通过，0 错误。
- [ ] 包 `id`、文件名、`index.json` 条目一致，`path` 为 `packs/<id>.json`，版本号一致。
- [ ] `fields` 里 `baseUrl` 有默认值，密码/Cookie 为 `secret`，无真实账号密码。
- [ ] 已声明 `timetable`，`term`/`maxSections` 已填；按周模式填 `totalWeeks`，`once` 模式可由课程周次推断。
- [ ] 使用验证码时，模型在 `captcha_models` 中声明且表达式调用 `captcha(body, '模型名')`。
- [ ] 成绩/考试/学分的 `id` 分别为 `grades`/`exams`/`credits`，语义键按 `README.md` 第 4.2 节标注。
- [ ] 最终回复没有密码、Cookie 原文或敏感会话信息。
