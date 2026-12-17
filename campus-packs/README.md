# NexioSchedule 校园功能包仓库

这里存放 NexioSchedule 的**校园功能包**（JSON 声明式适配器）。应用本身只保留通用引擎：模型解析、表达式求值、HTTP 执行、Cookie 管理、课表归并和通用界面，**不含任何学校专属的接口地址、字段名、签名算法、验证码模型或页面解析代码**。

- 一个功能包对应**一所学校**（或一套教务系统模板），按 `category: "school"` 归类。
- **课表自动更新是每所学校的必选能力**：在功能包里声明 `timetable` 能力，用纯 HTTP 声明式请求与解析完成，不链接脚本库脚本，也不依赖 WebView。
- **成绩查询（`grades`）、考试安排（`exams`）、学分要求（`credits`）三项为可选能力**，按学校支持情况声明；不写不影响课表同步。
- 适配新学校只需新增/修改 JSON 并更新索引，**不需要改应用代码，也不需要发版**。

## 1. 仓库结构

```
campus-packs/
├── index.json              # 目录索引：应用先读它，再下载具体功能包
└── packs/
    └── <id>.json           # 功能包清单，文件名必须与 id 一致
```

应用从 GitHub / Gitee 读取：

```
{base}/campus-packs/index.json
{base}/campus-packs/packs/<id>.json
```

### index.json

```json
{
  "protocol_version": 2,
  "packs": [
    {
      "id": "demo_university",
      "name": "示例大学教务",
      "description": "示例大学教务系统：自动登录并同步学期课表，支持成绩与考试查询。",
      "version": "1.0.0",
      "maintainer": "你的名字",
      "category": "school",
      "capabilities": [
        { "id": "timetable", "title": "学期课表" },
        { "id": "grades", "title": "成绩查询" },
        { "id": "exams", "title": "考试安排" }
      ],
      "path": "packs/demo_university.json"
    }
  ]
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `protocol_version` | 是 | 固定 `2`。大于客户端支持版本时应用会整体忽略该索引/包 |
| `packs[].id` | 是 | 小写字母、数字、`-`、`_`，长度 ≤ 64；须与包内 `id` 一致 |
| `packs[].name` | 是 | 应用列表展示名称（纯字符串或多语言对象） |
| `packs[].description` | 否 | 列表简介 |
| `packs[].version` | 是 | 版本号，更新包内容时递增 |
| `packs[].maintainer` | 否 | 维护者 |
| `packs[].category` | 否 | `school`（默认）或 `tool`，对应登录方式页的分类标签 |
| `packs[].capabilities` | 否 | 能力摘要列表，每项 `{ "id", "title" }` |
| `packs[].path` | 是 | 必须为 `packs/<id>.json` |

## 2. 功能包清单 `packs/<id>.json`

### 2.1 顶层字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `protocol_version` | 是 | 固定 `2` |
| `id` | 是 | 包唯一标识，与文件名、索引一致，如 `demo_university` |
| `name` | 是 | 展示名称（字符串或多语言对象） |
| `description` | 否 | 展示简介 |
| `version` | 是 | 版本号，如 `1.0.0` |
| `maintainer` | 否 | 维护者 |
| `category` | 否 | `school`（默认，学校专属）或 `tool`（通用工具） |
| `fields` | 否 | 账号配置表单，详见 2.2 |
| `prepare` | 否 | 同步/查询前的预请求步骤（登录取 token、取当前学期），详见 2.3 |
| `login` | 否 | 自动登录流程（支持验证码、重试），详见 2.4 |
| `defs` | 否 | 包内可复用函数：`{ "函数名": "表达式" }`，在任意表达式里按名字调用，如 `"defs": { "clean": "fn(s) { trim(stripTags(s)) }" }` |
| `captcha_models` | 否 | 验证码识别模型，详见 2.5 |
| `capabilities` | 是 | 能力列表，至少包含一个 `timetable` 能力，详见第 3、4 节 |

> 展示文案（`name` / `description` / 能力 `title` / `action` / 字段 `label` / `group` / 列 `label` / `error`）既可写纯字符串，也可写多语言对象，如 `{ "zh-CN": "学号", "en": "Student ID" }`；缺省回退到 `zh-CN`，再回退到第一个非空值。

### 2.2 账号配置 `fields`

```json
"fields": [
  { "key": "username", "label": "学号", "kind": "text", "required": true, "group": "账号配置" },
  { "key": "password", "label": "教务密码", "kind": "secret", "required": true, "group": "账号配置" },
  { "key": "baseUrl", "label": "教务地址", "kind": "url", "required": true,
    "default": "https://jw.example.edu.cn", "group": "教务设置" },
  { "key": "weeks", "label": "总周数", "kind": "text", "required": false,
    "default": "20", "group": "教务设置" }
]
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `key` | 是 | 变量名（字母/下划线开头，仅字母数字下划线，≤ 32）。在 `defs`、请求与表达式里直接按此名引用 |
| `label` | 否 | 表单项标题，缺省用 `key` |
| `kind` | 否 | `text`（默认）、`secret`（密码/ Cookie / Ticket，仅存本机，已保存时留空沿用旧值）、`url` |
| `required` | 否 | 默认 `true`。必填项填完才算「已配置」，配置前该包不参与课表/记录查询 |
| `default` | 否 | 默认值 |
| `group` | 否 | 表单分组标题；同组字段在界面合并为一张卡片，不填归入「账号配置」 |

字段值会注入所有表达式的求值环境，同时提供 `cookies` 变量（当前会话 Cookie 串）。

> **Cookie 字段免手动复制**：`key` 或 `label` 含 `cookie`（不区分大小写）的字段，界面会在标签下方显示「前往获取」。点击后用内嵌网页打开 `baseUrl`（或包内第一个 `url` 字段的值），用户在网页里正常登录教务系统，再点右下角「导入」，应用会按该地址域名读取 WebView Cookie 并自动回填。功能包无需额外声明。

### 2.3 预请求步骤 `prepare`

同步课表或查询某类记录前，按顺序执行一次，用于「先取 token / 当前学期，再查数据」。

```json
"prepare": [
  {
    "request": {
      "method": "POST",
      "url": "trim(baseUrl) + '/auth/login'",
      "body": [["username", "trim(username)"], ["password", "trim(password)"]]
    },
    "check": "str(body['token']) != ''",
    "message": "str(body['msg'])",
    "error": "登录失败：请检查学号、密码与教务地址",
    "outputs": [["token", "str(body['token'])"]]
  }
]
```

| 字段 | 说明 |
|---|---|
| `request` | 必填，通用请求规格，见 2.6 |
| `check` | 可选表达式。为假时中止并报错；顶层 `prepare` 步骤还要求 `outputs` 或 `check` 至少有一个 |
| `message` | 可选表达式，从响应中提取服务端错误文案；为空时使用 `error` |
| `error` | 可选，失败时的兜底文案（多语言） |
| `outputs` | `[["变量名", "表达式"], ...]` 或 `{ "变量名": "表达式" }`，求值后写入后续所有请求的环境 |

### 2.4 自动登录 `login`

适用于需要账号密码登录（可带验证码）的教务。每次同步/查询前执行；失败时从干净 Cookie 罐重跑整组步骤。

```json
"login": {
  "attempts": 4,
  "steps": [
    {
      "request": { "method": "GET", "url": "trim(baseUrl) + '/login'", "raw": true },
      "outputs": [["token", "regexFirst(body, 'name=\"token\" value=\"([^\"]+)\"', 1)"]]
    },
    {
      "request": { "method": "GET", "url": "trim(baseUrl) + '/captcha.gif'", "binary": true },
      "outputs": [["code", "captcha(body, 'zf')"]]
    },
    {
      "request": {
        "method": "POST",
        "url": "trim(baseUrl) + '/login'",
        "body": [["username", "trim(username)"], ["password", "trim(password)"], ["code", "code"]]
      }
    }
  ],
  "success": "str(body['code']) == '0' || contains(finalUrl, '/home')",
  "message": "str(body['msg'])",
  "stop": "contains(str(body['msg']), '密码错误')",
  "error": "登录失败：请检查学号、密码或稍后再试"
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `attempts` | 否 | 最大尝试次数，默认 3，范围 1–6 |
| `steps` | 是 | 登录步骤数组，结构同 `prepare` 步骤；每轮尝试都从干净 Cookie 罐开始 |
| `success` | 是 | 在**最后一步**响应上求值，为真则登录成功；为假且还有次数时重试，次数用尽抛 `error` |
| `message` | 否 | 最终失败时从响应提取的提示（如学校返回的 alert 文案） |
| `stop` | 否 | 在失败响应上求值，为真时立即停止重试（如密码错误、账号锁定），避免把账号锁死 |
| `error` | 否 | 最终失败文案 |

- 任一步骤的 `check` 为假时，本轮提前中止并重试下一轮。
- 登录成功后，各步骤 `outputs`（如会话路径 `sBase`）会保留给 `prepare` 与所有能力请求。
- 同一次会话里 `Set-Cookie` 会自动进入 Cookie 罐并附加到后续请求；显式写了 `Cookie` 请求头时以声明为准。

### 2.5 验证码模型 `captcha_models`

应用**不内置**任何验证码模型。需要识别验证码的包自己在顶层声明 `captcha_models`，在表达式里用 `captcha(图片字节, '模型名')` 识别。

```json
"captcha_models": {
  "zf": {
    "type": "linear_char",
    "alphabet": "0123456789abcdefghijklmnpqrstuvwxy",
    "char_count": 4,
    "margin_x": 22,
    "pad": 2,
    "top": 1,
    "bottom": 5,
    "weights_base64": "<float32 小端权重矩阵的 Base64>"
  }
}
```

| 字段 | 说明 |
|---|---|
| `type` | 目前支持 `linear_char`（GIF 解码 + 按字符窗口灰度特征做线性分类） |
| `alphabet` | 类别表，按权重类别顺序排列；不可有重复字符 |
| `char_count` | 验证码字符数（1–8） |
| `margin_x` / `pad` / `top` / `bottom` | 切字几何参数：`piece = (width - margin_x) / (2 * char_count)`，单字符窗口宽 `2*piece + 2*pad`，采样行 `top .. height-bottom-1` |
| `weights_base64` | 权重矩阵：`alphabet.length × feature_count` 个 float32（小端），`feature_count = 1 + (2*piece + 2*pad) * (height - top - bottom)`，各字符位共用同一组类别权重；总大小 ≤ 4 MB |

- 识别算法：每个字符位取窗口内灰度（`(30R + 59G + 11B + 50) / 100 / 255`，越界补 0）加 1 维偏置组成特征，与每类权重做点积取最大值的类别字符。
- 返回空串（图片解码失败、尺寸/权重不匹配）时，用登录 `check` 判长度触发重试；模型名未声明则表达式求值直接报错。
- 模型在解析包时校验，缺字段、非法 Base64 或权重长度与字符表不匹配会导致整包解析失败。
- 最多声明 8 个模型。

### 2.6 通用请求规格 `request`

```json
{
  "method": "POST",
  "url": "trim(baseUrl) + '/course/list'",
  "contentType": "application/x-www-form-urlencoded",
  "vars": [["term", "str(body['term'])"]],
  "headers": { "X-Token": "str(token)" },
  "body": [["term", "term"], ["username", "trim(username)"]],
  "raw": false,
  "charset": "",
  "binary": false
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `method` | 否 | `GET`（默认）/ `POST` / `PUT` / `DELETE` |
| `url` | 是 | 表达式，求值后为完整 URL |
| `vars` | 否 | 本请求内顺序求值的局部变量，`[["名", "表达式"]]` 或对象写法，后续 `url`/`headers`/`body` 可引用 |
| `headers` | 否 | 请求头，值是表达式（固定值要写成带引号的字符串字面量，如 `"'application/json'"`） |
| `body` | 否 | 请求参数，值是表达式。`GET` 会拼到查询串；`POST`/`PUT`/`DELETE` 按 `contentType` 编码为表单或 JSON，值会 URL 编码 |
| `contentType` | 否 | 默认 `application/x-www-form-urlencoded` |
| `raw` | 否 | 默认 `false`。`true` 时响应不解析 JSON，直接作为纯文本 `body` 交给表达式（用于 HTML 页面） |
| `charset` | 否 | 响应字符集（如 `gbk`）。为空时自动从响应前 4 KB 的 `charset=…` 识别；请求为表单时也用该字符集做中文百分号编码 |
| `binary` | 否 | 默认 `false`。`true` 时响应以原始字节 `ByteArray` 返回（验证码图片），可用 `len(body)`、`captcha(body, 'zf')` |

请求环境：账号字段、`prepare`/`login` 输出、当前 `cookies`、请求级 `vars`；步骤求值时还提供 `finalUrl`（跟随重定向后的最终地址）和响应体 `body`。

## 3. 必选能力：课表自动更新（`timetable`）

每所学校的包必须提供课表自动更新能力：在 `capabilities` 里声明 `kind: "timetable"`，用表达式写出课表请求、周次/学期信息和每行课程的字段映射。应用按周或整学期直接请求并归并课程，全程纯 HTTP，不需要 WebView，包本身是自包含的。

功能包**不再支持**链接脚本仓库的课表脚本（`library` 字段已移除）；自动更新课表只能通过 `timetable` 能力实现。

### 3.1 `timetable` 能力字段

```json
{
  "id": "timetable",
  "kind": "timetable",
  "title": "学期课表",
  "action": "同步课表",
  "request": {
    "method": "GET",
    "url": "trim(baseUrl) + '/timetable?week=' + str(week)",
    "headers": { "token": "str(token)" }
  },
  "once": false,
  "probe": true,
  "mergeAdjacent": false,
  "totalWeeks": "int(weeks)",
  "weekNumber": "int(body['week'])",
  "term": "str(body['term'])",
  "maxSections": "14",
  "days": ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  "row": {
    "name": "trim(str(row['name']))",
    "code": "str(row['code'])",
    "group": "''",
    "teacher": "str(row['teacher'])",
    "room": "str(row['room'])",
    "sections": "sections(row['period'], '')",
    "note": "''"
  }
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 固定 `timetable`（全局唯一） |
| `kind` | 是 | `timetable` |
| `title` | 否 | 能力展示标题 |
| `action` | 否 | 按钮文案，缺省同 `title` |
| `request` | 是 | 通用请求规格 |
| `once` | 否 | 默认 `false`。`true` 为整学期一次返回模式：只请求一次，按每行 `row.weeks` 展开；此时忽略 `probe` 与 `weekNumber`，且必须同时声明 `rows` 和 `row.weeks` |
| `probe` | 否 | 默认 `true`。按周模式下先不带 `week` 调一次探测接口拿总周数；接口本身不依赖 `week` 时可设 `false` |
| `mergeAdjacent` | 否 | 默认 `false`。把同一天、同一课程首尾相接的节次合并（如按单节返回的接口，第 1、2 节 → 1-2 节） |
| `totalWeeks` | 否 | 表达式，总周数；按周模式必填，`once` 单次返回模式可省略并按课程 `row.weeks` 自动推断最大周次 |
| `weekNumber` | 否 | 按周模式的响应周次回显校验，可省略（响应不带周次时） |
| `term` | 是 | 表达式，学期标识（用于课程归组） |
| `maxSections` | 是 | 表达式，节次上限（1–30）；运行时过滤超出节次的课程，并以 `maxSections` 变量暴露给行表达式 |
| `startDate` | 否 | 表达式，开学日期（如 `2026-08-31`，可由 `prepare.outputs` 提取）。同步课表后自动写入目标课表的开学日 |
| `timeSlots` | 否 | 表达式，作息时间列表（如 `["08:00-08:45", ...]` 或 `{number, start, end}`）；同步后写入目标课表对应早晚作息 |
| `days` | 二选一 | 7 个天桶在响应里的键名数组（周一到周日，可少于 7 项）；与 `rows` 互斥 |
| `rows` | 二选一 | 表达式：响应体 → 平铺行数组（如 `"body"` 或 `"largestRows(body)"`）；与 `days` 互斥 |
| `row` | 是 | 行字段映射，见 3.2 |

#### 两种数据形态

- **按天分桶（`days`）**：响应里每个周一到周日对应一个数组/对象，行内不带星期。适合多数按周返回的接口。
- **平铺行（`rows`）**：响应是一个行数组，每行用 `row.day` 表示星期几（1=周一 … 7=周日）。
  - 按周模式（`once: false`）：每行只属于当前请求的 `week`。
  - 整学期模式（`once: true`）：每行用 `row.weeks` 返回周次数组（如 `weekRanges(row['weeks'])`），应用按周展开。

### 3.2 `row` 行映射字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 课程名称 |
| `code` | 是 | 课程代码/课序号（可为空串） |
| `group` | 否 | 教学班/分组，默认空串 |
| `teacher` | 否 | 教师，默认空串 |
| `room` | 否 | 教室，默认空串 |
| `sections` | 是 | 返回 `[起始节, 结束节]`，返回 `null` 则跳过该行；可用内置 `sections(parts, range)` 解析 `1,2` / `1-2` / `第1-2节` 等 |
| `note` | 否 | 备注，默认空串 |
| `day` | 平铺必填 | 平铺模式必填：该行星期几（1–7） |
| `weeks` | once 必填 | 整学期模式必填：该行周次数组（通常用 `weekRanges(...)`） |

行表达式环境：账号字段、`prepare`/`login` 输出、请求 `body`、当前 `week`、`maxSections`、当前行 `row`、当前会话 `cookies`。

### 3.3 应用行为

- 同步时并发按周请求（或 `once` 单次请求），校验 `weekNumber`/`totalWeeks`/`term`，按「学期 + 课程 + 时段」归并周次。
- 课程 id 以 `cp_<包id>_` 开头；每次同步**整份替换该包此前同步的课程**，保留手工课与其他包导入的课程。
- 包详情页列出能力按钮，点击直接同步；「课表更新」页和后台自动更新也会自动使用已配置的 `timetable` 包，无需用户打开 WebView。
- 解析/同步失败会展示错误提示，不会把半截数据写入课表。

## 4. 可选能力：成绩 / 考试 / 学分要求（`records`）

三类可选能力都使用通用 `kind: "records"`，通过不同 `id` 获得应用的专属入口：

| 能力 | `id` | 作用 | 用到的列语义键 |
|---|---|---|---|
| 成绩查询 | `grades` | 成绩页；参与学分进度计算 | `score`、`credits`、`term`、`type`/`category` |
| 考试安排 | `exams` | 考试页；可同步为考试日程 | `time`、`location`、`seat`、`examName`、`note` |
| 学分要求 | `credits` | 学分要求进度（需同时有 `grades`） | `required`、`group`、`match` |

### 4.1 `records` 能力字段

```json
{
  "id": "grades",
  "kind": "records",
  "title": "成绩查询",
  "action": "查询成绩",
  "request": {
    "method": "GET",
    "url": "trim(baseUrl) + '/grades'",
    "headers": { "token": "str(token)" }
  },
  "rows": "largestRows(body)",
  "rowTitle": "str(row['course'])",
  "columns": [
    { "label": "学期", "expr": "str(row['term'])", "key": "term" },
    { "label": "课程", "expr": "str(row['course'])" },
    { "label": "成绩", "expr": "str(row['score'])", "key": "score" },
    { "label": "学分", "expr": "str(row['credit'])", "key": "credits" },
    { "label": "性质", "expr": "str(row['type'])", "key": "type" }
  ],
  "prepare": [],
  "check": "body['rows'] != null",
  "message": "str(body['msg'])",
  "error": "查询失败，请稍后重试"
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | `grades` / `exams` / `credits` 或其他自定义记录 id；全局唯一 |
| `kind` | 是 | `records` |
| `title` | 否 | 能力展示标题 |
| `action` | 否 | 按钮文案，缺省同 `title` |
| `request` | 是 | 通用请求规格 |
| `rows` | 是 | 表达式：响应体 → 原始行数组（常用 `largestRows(body)` 或 `body['rows']`） |
| `rowTitle` | 是 | 表达式：一行 → 标题文本 |
| `columns` | 是 | 列数组，每项 `{ "label"?, "expr", "key"? }`；`expr` 从 `row` 取值，空值自动省略；`key` 为语义键，见 4.2 |
| `prepare` | 否 | 该能力专属预请求步骤（如先取 `__VIEWSTATE` 再 POST），结构同 2.3 |
| `check` | 否 | 响应是否为正常页面；为假时用 `message` 抛错，避免把教务提示页当成「暂无数据」 |
| `message` | 否 | 从响应提取服务端错误文案 |
| `error` | 否 | 兜底错误文案 |

行/列表达式环境：账号字段、全局与能力 `prepare` 输出、请求 `body`、当前行 `row`、会话 `cookies`。

### 4.2 列语义键（`columns[].key`）

所有列都会展示在记录详情行里；带语义键的列还会被应用用于计算、日程同步和学分进度。

| 所属能力 | `key` | 含义 |
|---|---|---|
| grades | `score` | 成绩（数字，或 `优/良/中/及格/不及格` 等文本） |
| grades | `credits` | 学分 |
| grades | `term` | 学期（可选；省略时从详情行「学期/学年学期/Term」解析） |
| grades | `type` / `category` | 课程性质 / 课程归属（用于学分要求匹配） |
| exams | `time` | 考试时间，如 `2026-01-10 09:00` |
| exams | `location` | 考试地点 |
| exams | `seat` | 座位号 |
| exams | `examName` | 考试名称/类型，会写进日程备注 |
| exams | `note` | 备注 |
| credits | `required` | 要求学分 |
| credits | `group` | 要求分组（可省略，默认「毕业学分要求」；总览优先展示「毕业学分要求」，其次「公选课学分要求」，其他分组展示第一组） |
| credits | `match` | 与成绩哪一列匹配：`type` / `category` / `title`；省略时分组含「公选」按 `category`，否则按 `type` |

## 5. 表达式语言

请求参数、响应提取、列与行映射都用同一套 JS 子集表达式，无副作用，有步数与嵌套深度上限。

- 字面量：字符串 `"…"` / `'…'`（支持 `\n \t \r \\ \" \' \uXXXX`）、整数、`true`/`false`/`null`、数组 `[a, b]`、对象 `{ key: expr, "key2": expr }`
- 运算：`+ - * / %`、`== != < <= > >=`、`&& || !`、三元 `cond ? a : b`；`+` 任一侧为字符串即拼接
- 变量与索引：`x`、`obj["key"]`、`list[i]`、`s[i]`（越界返回 `null`）
- 函数：`fn(a, b) { 表达式 }`；支持 `let x = expr; let y = expr; 结果` 与块 `{ 语句; 语句; 结果 }`；没有 `if` 语句，条件一律三元
- 字符串转义：JSON 字符串里写 `\\d`、`\\s` 表示正则反斜杠；其余未知转义保留反斜杠
- 内置函数：
  - 基础：`len` `str` `int` `trim` `replace(s, from, to)` `range(n)` / `range(start, end)` `map(list, fn)` `filter(list, fn)` `flatMap(list, fn)` `join(list, sep)` `has(list, value)` `max(a, b)` `min(a, b)` `pick(obj, keys[])`（按顺序取第一个非空字段）
  - 字符串：`charAt(s, i)` `charCodeAt(s, i)` `substring(s, start[, end])` `padStart(s, width, pad)` `takeLast(s, n)` `chunk(s, n)` `split(s, sep)` `contains(s, sub)` `indexOf(s, sub)` `stripTags(html)`
  - 正则：`regexFirst(text, pattern[, group])` `regexAll(text, pattern[, group])` `regexReplace(text, pattern, replacement)`（默认取第 1 个捕获组，无捕获组时取整段匹配）
  - 表格：`htmlGrid(html[, selector])`（展开第一张/指定 HTML 表格的 `rowspan`/`colspan`，返回 `{ row, col, rowSpan, colSpan, text, html }` 单元格数组）`htmlGrids(html)`（展开页面内所有表格）
  - 正方课表：`zfSchedule(html[, selector])`（通用传统正方 `xskbcx.aspx` 课表解析：自动处理 `rowspan`/`colspan`、整格多门课程、`kbcontent1`/`kbcontent` 成对、花括号周次/单双周、教师教室行，并合并连续节次与重复周次；返回 `{ name, teacher, room, day, startSection, endSection, weeks }` 行数组，可直接作为 `timetable.rows`）
  - 教务/编码：`largestRows(body)`（取最大对象数组，并列时优先字段最扁平的一组）`sections(parts, range)` `weekRanges(text)`（解析 `1-8,10周`、`1-16(周)`、`1-15单,2-16双` 等为周次数组）`md5(text)` `base36(intOrNumericString)` `urlEncode(text[, charset])` `toMap(list)` `today()`（本地时区 `YYYY-MM-DD`）
  - 验证码：`captcha(imageBytes, modelName)`，使用本包 `captcha_models` 中声明的模型

## 6. 开发与提交流程

1. **抓包/看页面**：确认学校教务的登录方式（Cookie 直连、账号密码表单、是否验证码）、课表接口（按周还是整学期一次返回）以及成绩/考试/学分页面结构。
2. **新建 `packs/<id>.json`**：
   - 顶层写 `protocol_version: 2`、`id`、`name`、`version`、`maintainer`、`category: "school"`、`description`；
   - `fields` 声明账号配置项（`baseUrl`、`username`、`password`/`cookie` 等）；
   - 需要自动登录时写 `login`（带验证码时加 `captcha_models`），需要取 token/当前学期时写 `prepare`；
   - 写必选的课表能力 `timetable`（`request`、`term`、`maxSections`、`days` 或 `rows`、`row`；按周模式另需 `totalWeeks`，`once` 模式可省略并由课程周次推断），自己写获取与解析；
   - 按需追加 `grades`、`exams`、`credits` 记录能力，给关键列标上语义键（`score`、`credits`、`time` 等）。
3. **更新 `index.json`**：在 `packs` 数组追加摘要条目，`path` 必须是 `packs/<id>.json`。
4. **自测**：
   - 用应用「校园 → 学校登录 → 刷新列表」下载并安装包；
   - 在包详情页「测试登录」，再到课表更新、成绩、考试等页面验证同步结果；
   - 贡献到应用仓库时可设置 `CAMPUS_PACKS_DIR=本目录` 运行真实包验收测试：
     `./gradlew :core:jvmTest --tests "com.haooz.chedule.data.campus.*"`。
5. **提交**：推送 JSON 到功能包仓库即可；应用无需发版，用户刷新列表后拿到新版本。

### 排障提示

- 包解析失败：检查 JSON 是否合法、必填表达式是否缺失、能力 `id` 是否重复、`captcha_models` 权重是否完整；`parsePack` 会拒绝缺字段或非法表达式的包。
- 页面中文乱码：给对应请求加 `"raw": true, "charset": "gbk"`；响应本身是 JSON 但接口返回错误页时，用 `rows`/`check` 判定并给出 `message`。
- 登录反复失败：用 `login.steps[].check` 提前判断验证码/跳转，必要时用 `stop` 对密码错误立即停止重试；确认 Cookie 罐或路径会话（`outputs` 的 `sBase`）是否被后续请求使用。
- 课表为空：检查 `maxSections` 是否过滤掉全部节次、`row.sections` 是否返回 `[起, 止]`、`once` 模式是否同时提供了 `rows` 与 `row.weeks`。
- 记录页显示「暂无数据」但网页有内容：给能力加 `check`，确认 `rows` 取到了正确的行数组（常见 `largestRows(body)` / `body['rows']`）。