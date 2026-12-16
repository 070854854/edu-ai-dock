# 校园功能包仓库

NexioSchedule 通过 `CampusPackRepository` 读取本目录（GitHub / Gitee 两个源）：

```
{base}/campus-packs/index.json        # 目录索引，声明可下载的功能包及清单路径
{base}/campus-packs/packs/<id>.json   # 功能包清单，应用下载到本地后读取
```

应用本地只保留通用接口与引擎（模型解析、表达式求值、HTTP 执行、课表归并、通用界面），
**不包含任何教务系统专属代码**。某套教务系统的字段、接口地址、签名算法、响应映射
全部写在功能包清单里，云端更新清单即可换接口、改字段、加能力，无需应用发版。

## 目录索引 `index.json`

```json
{
  "protocol_version": 2,
  "packs": [
    {
      "id": "kingosoft", "name": "青果 / 喜鹊儿", "description": "…", "version": "2.0.0",
      "maintainer": "NexioSchedule",
      "capabilities": [{"id": "timetable", "title": "学期课表"}],
      "path": "packs/kingosoft.json"
    }
  ]
}
```

- `protocol_version`：当前为 2；高于客户端支持版本时客户端会整体忽略该索引/包。
- `id`：小写字母/数字/`-`/`_`，`path` 必须为 `packs/<id>.json`。
- 展示文本（`name` / `description` / `title` / `action` / 字段 `label` / 列 `label` / `group`）统一为纯字符串，不支持多语言。

## 功能包清单 `packs/<id>.json`

| 字段 | 说明 |
|---|---|
| `protocol_version` | 固定 2 |
| `id` / `version` / `maintainer` | 基本信息，`id` 与索引一致 |
| `category` | 分类：`school`（学校专属，默认）或 `tool`（通用工具），对应登录方式页的两个分类标签 |
| `name` / `description` | 展示文本（纯字符串） |
| `fields` | 账号配置项：`key`、`label`、`kind`（`text` / `secret` / `url`）、`required`、`default`、`group`（可选，表单分组标题；不填归入「账号配置」）；同组字段在界面合并为一张卡片；`secret` 字段已保存时留空表示沿用旧值 |
| `login` | 自动登录配置（可选）：每次同步前先执行，支持验证码图片识别与失败重试，成功后输出合并进后续请求环境 |
| `prepare` | 预请求步骤数组（可选）：同步课表或查询记录前按顺序执行一次，用于登录取 token / 取当前学期 |
| `defs` | 包内函数定义：`名字 -> 表达式`，供请求与映射复用 |
| `capabilities` | 能力列表，每项一个可执行入口（`id`、`kind`、`title`、`action`） |
| `library` | 学校专属适配可选：引用脚本库里的课表导入适配（`school_id`、`school_name`、`adapter_id`、`adapter_name`、`asset_js_path`、`import_url`、`maintainer`）；应用会自动从脚本库下载对应脚本并选中为课表更新来源，无需跳转页面或手动选择适配器，也无需在功能包里填总周数；同校多个适配器时按 `maintainer` 精确选择贡献者。校园「更新」页会直接在 WebView 里加载教务入口并自动执行该脚本，弹窗自动处理（alert 自动确认、prompt 用默认值、单选按默认项），目标课表自动选当前课表 |

### 预请求 `prepare`

适用「先登录拿 token，再带 token 查数据」的接口（如强智 `app.do`）：

```json
"prepare": [
  {
    "request": { "method": "GET", "url": "trim(baseUrl)", "body": [["method", "'authUser'"], ["xh", "trim(xh)"], ["pwd", "trim(pwd)"]] },
    "check": "str(body['token']) != ''",
    "message": "str(body['msg'])",
    "error": "登录失败：请检查学号、密码与接口地址",
    "outputs": [["token", "str(body['token'])"]]
  }
]
```

- 每步响应体绑定为 `body`；`check` 为假时终止并报错，`message` 可先从响应里取服务端错误文案（为空则用 `error`）。
- `outputs` 求值后写入后续所有请求的表达式环境，按 `key` 直接引用（如 `headers: {"token": "str(token)"}`）。
- 响应头 `Set-Cookie` 会被同一次同步会话的 Cookie 罐自动吸收，后续请求自动带 `Cookie`（显式声明 `Cookie` 请求头时以声明为准）；表达式环境里的 `cookies` 为当前 Cookie 串。
- `raw`（可选，默认 `false`）：设 `true` 时响应不按 JSON 解析，直接作为纯文本 `body` 交给表达式（配合 `regexFirst` / `regexAll` 从 HTML 页面提取信息，如乘方 `week.page` 里选中的学期）。
- `charset`（可选）：响应字符集；为空时自动从响应前 4KB 的 `charset=…`（meta/Content-Type 片段）识别，支持 `gbk`/`gb2312`/`gb18030` 与 UTF-8，默认 UTF-8。旧正方等 GBK 页面可直接解析中文。请求为表单 POST/GET 时，`charset` 也用于把中文按目标字符集做百分号编码（如 GBK 的 `学生`）。
- `binary`（可选，默认 `false`）：设 `true` 时响应按原始 `ByteArray` 返回给表达式（如验证码图片；`len(body)` 可用，供 `zfCaptcha(body)` 识别）。
- 步骤求值时除 `body` 外还提供 `finalUrl`（跟随重定向后的最终地址），可用于提取旧正方等教务的路径会话令牌 `/(token)/`。

### 自动登录 `login`

```json
"login": {
  "attempts": 4,
  "steps": [ /* 与 prepare 步骤同结构：GET 登录页取隐藏字段 -> GET 验证码 binary -> POST 登录 */ ],
  "success": "contains(finalUrl, 'xs_main.aspx')",
  "error": "登录失败：请检查学号密码"
}
```

- 每次尝试从干净 Cookie 罐和原始凭证环境开始；最后一步响应上对 `success` 求值，为假则整组步骤重跑（验证码连续识别失败/密码错误会重试），次数用尽抛 `error`。
- 步骤可带 `check` / `message` / `error`，为假时提前中止本轮并重试。
- 登录成功后的 `steps[].outputs`（如路径会话 `sBase`）会保留到 `prepare` 与各能力请求。
- 内置 `zfCaptcha(bytes)`：旧正方 72×27 GIF 验证码识别（内嵌 iFAFU 同款模型，纯 Kotlin GIF 解码，返回 4 位字符，失败返回空串）；`urlEncode(text, charset)` 按指定字符集编码（如 `urlEncode(xm, 'gbk')`）。

### 能力类型

**`timetable`（学期课表）**

- `request`：通用请求规格（见下）
- `probe`：先不带 `week` 调一次探测接口拿总周数
- `once`（可选，默认 `false`）：整学期一次返回模式。只发一次请求，行内自带周次 `row.weeks`（如 `weekRanges(row['zcd'])`），适用于正方、超星这类一次返回全学期课表的接口；此时忽略 `probe` 与 `weekNumber`
- `mergeAdjacent`（可选，默认 `false`）：按单节返回的接口（如超星 `djc`）把同一天、同一课程首尾相接的节次合并成一段（第 1、2 节 → 1-2 节）
- 表达式：`totalWeeks`、`weekNumber`（可选，响应不带周次回显时省略）、`term`、`maxSections`（→ 响应体 `body`）
- 两种行结构二选一：
  - `days`：7 个天桶在响应里的键名数组（周一到周日；可少于 7 个）
  - `rows`：响应体 → 平铺行数组的表达式（如 `"rows": "body"`），配合 `row.day` 给出每行星期几（1=周一 … 7=周日），适合每行一条课表记录的接口
- `row`：行字段表达式 `day`（仅平铺模式）、`weeks`（仅 `once` 模式，返回周次数组）、`name`、`code`、`group`、`teacher`、`room`、`sections`、`note`
  - `sections` 返回 `[起始节, 结束节]` 或 `null`（跳过该行）；内置 `sections(jcdm, jcxx)` 已封装「逗号节次」与「起-止」两种格式
- 应用会并发按周拉取 1..totalWeeks，校验 `weekNumber`（若声明）/`totalWeeks`/`term` 一致后按「学期+课程+时段」归并周次，
  课程 id 以 `cp_<packId>_` 开头，只替换本包同步的课程，保留手工课与用户备注。

**`records`（行记录，成绩 / 考试 / 等级考试…）**

- `request`：通用请求规格
- `rows`：响应体 `body` → 行数组的表达式（常用内置 `largestRows(body)` 取最大对象数组）
- `title`：展示标题（纯字符串）
- `rowTitle`：行 `row` → 标题表达式（旧包把表达式写在 `title` 里仍兼容，此时展示标题回退到 `action`）
- `columns`：[{ `label?`, `expr`, `key?` }] 每列从 `row` 取值，空值自动省略；`key` 为可选语义键（如考试 `time`/`location`/`seat`/`examName`/`note`，成绩 `score`/`credits`/`gpa`），供应用映射日程、汇总学分

> `kingosoft` 包的 `grades`（`mygrade.action`）/ `exams`（`myexamschedule.action`）动作名与字段名需按学校版本实测微调。
> `qiangzhi` 包走智校园 `app.do`：`prepare` 先 `authUser` 取 `token` 再 `getCurrentTime` 取当前学期/周次，课表按周调 `getKbcxAzc`（`kcsj` 五位编码 = 星期 + 起始节 + 结束节）；接口路径因学校版本不同可能是 `/app.do` 或 `/app/app.ashx`，由用户填写完整地址。
> `zfsoft` 包走正方新版 `jwglxt`：用户在浏览器登录后复制 Cookie 填入配置，`once` 模式单次请求 `kbcx/xskbcx_cxXsgrkb.html` 拿 `kbList`（`xqj` 星期、`jcs` 节次、`zcd` 周次），成绩/考试分别走 `cjcx/cjcx_cxDgXscj.html` 与 `kwgl/kscx_cxXsksxxIndex.html` 的 `items`。
> `chaoxing` 包走超星智慧教务 `/admin`：同样粘贴登录 Cookie；`prepare` 调 `getCurrentXnxq` 取当前学期（可被字段 `xnxq` 覆盖）并预取考试批次 `getKspc`；课表走 `pkgl/xskb/sdpkkbList`（按单节 `djc` 返回，配合 `mergeAdjacent` 合并连堂），成绩走 `xsd/xsdcjcx/xsdQueryXscjList`，考试走 `kwglXsdKscx/ajaxXsksList`。
> `chengfang` 包走乘方教务 `/new/student`：粘贴登录 Cookie；`prepare` 以 `raw` 方式拉 `xsgrkb/week.page` 并用 `regexFirst` 提取选中学期（可被字段 `xnxqdm` 覆盖）；课表走 `xsgrkb/getCalendarWeekDatas`（`zc` 为逗号周次列表，`ps`/`pe` 起止节、`xq` 星期），成绩走 `xskccj/kccjDatas`，考试走 `xsksrw/paginateXsksrw`。
> `jsxsd` 包走旧强智网页 `/jsxsd`：粘贴登录 Cookie；`raw` 拉 `xskb/xskb_list.do` 的课表 HTML，用 `regexAll` 逐行/逐单元格提取 `div.kbcontent` 块，再读 `font[title=老师/周次/节次/教室]`，星期取单元格列下标（周一..周日），节次兼容 `[0102节]` 与 `1-2节`。
> `zf_old` 包走旧版正方 ASP.NET：填写学号并粘贴登录 Cookie；`prepare` 先 `raw` 拉 `xs_main.aspx` 取 `xm`，课表 `raw` 拉 `xskbcx.aspx`，用 `htmlGrid` 展开带 `rowspan`/`colspan` 的 HTML 表格，再按「星期列表头 + 单元格内 `kbcontent` 块」解析课程名、周次、节次、老师与教室（默认当前学期）。
> `fafu` 包是福建农林大学专属适配（旧正方 ASP.NET，`jwgl.fafu.edu.cn`，金山学院填 `jsxyjwgl.fafu.edu.cn`）：填写学号 + 密码，`login` 自动获取 `/default2.aspx` 跳转后的 `/(token)/` 路径会话、拉取 `CheckCode.aspx` 用 `zfCaptcha` 识别并提交登录，最多重试 4 次；该站会话主要靠路径令牌而非 Cookie，因此后续请求统一使用登录输出的 `sBase`。`prepare` 拉 `xs_main.aspx` 取 `xm`；成绩默认走 `xscjcx_dq_fafu.aspx`（`N121605`，可用字段 `scorePage` 切换为 `xscjcx_dq.aspx`），考试走 `xskscx.aspx`（`N121604`），选修学分走 `xskscx.aspx`；成绩/考试用 `htmlGrids` 遍历所有表格并按表头关键词（课程名称/成绩/学分/绩点、考试科目/考试时间/地点/座位号）动态定位列，页面为 GBK 编码。课表更新不写在功能包里，而是通过 `library` 指向脚本库中贡献者为 `Nexio课程表` 的 `FAFU_01`（`resources/FAFU/fafu.js`），应用安装该包时自动下载贡献者为 `Nexio课程表` 的脚本并设为课表更新来源；校园「更新」页自动执行脚本并自动应答弹窗，目标课表默认当前课表。
> `eams` 包走树维 / 金智 EAMS：粘贴登录 Cookie；`prepare` 拉 `courseTableForStd.action` 取当前学期 `value` 与 `ids`，课表以表单 POST `courseTableForStd!courseTable.action`，用 `regexAll`/`split` 解析页面脚本里的 `tableN.marshalTable` 配置与 `new TaskActivity(...)` 的 `bits` 周次位图，展开为整学期课表（总周数默认 25，可在字段 `weeks` 调整）。
> `jinzhi` 包走金智新教务 `neweas`：在教务网页登录后从浏览器请求头复制 `X-Token` 填入配置；`prepare` 调 `/api/exam/selectById` 取学生号、`/api/semester/list` 取当前学期，课表走 `/api/teachTask/list`（按 `lessType` 过滤单双周），成绩走 `/api/grade/select`，考试走 `/api/exam/list`。

### 通用请求规格

```json
{
  "method": "POST",
  "url": "rootUrl + \"/wap/mycourseschedule.action\"",
  "contentType": "application/x-www-form-urlencoded",
  "vars": [["rootUrl", "…"], ["plain", "…"]],
  "body": {"param": "encodeParam(plain, trim(key))", "param2": "encodeParam2(plain)"},
  "headers": {}
}
```

- 表达式语法补充：支持对象字面量 `{ key: expr, "key2": expr }`（与 `{ 语句; 表达式 }` 块按是否出现 `key:` 区分）。
- 表达式环境：账号字段（`baseUrl`、`userId` 等按 `key` 直接引用）、`vars` 顺序定义的变量、包内 `defs` 函数、能力上下文（课表拉取时的 `week` 与 `body`；`probe` 时 `week` 为 `null`）、当前会话 `cookies`。
- 字符串转义：`\n` `\t` `\r` `\\` `\"` `\'` `\uXXXX` 会被转义；其余如正则里的 `\d` `\s` 原样保留反斜杠（JSON 里写 `\\d`）。
- `headers` / `body` 的值都是表达式：固定字符串要写成带引号的字面量（如 `"Accept": "'application/json'"`）。
- `GET` 的 `body` 会拼到查询串；`POST`/`PUT`/`DELETE` 的 `body` 按 `contentType` 编码（JSON 或表单，值会 URL 编码）。

## 表达式语言

JS 子集，无副作用、限步数与嵌套深度：

- 字面量：字符串 `"…"` / `'…'`（支持 `\n \t \uXXXX`）、整数、`true` / `false` / `null`、数组 `[a, b]`
- 运算：`+ - * / %`、`== != < <= > >=`、`&& || !`、三元 `cond ? a : b`；`+` 任一侧为字符串即拼接
- 变量：`x`、`obj["key"]`、`list[i]`、`s[i]`（越界返回 `null`）
- 函数：`fn(a, b) { 表达式 }`，支持 `let x = expr; body`（可连续 `let a = …; let b = …; 结果`）与块 `{ 语句; 语句; 结果 }`；没有 `if` 语句，条件一律用三元 `cond ? a : b`
- 内置函数：
  - 基础：`len` `str` `int` `trim` `replace(s, from, to)` `range(n)` / `range(start, end)` `map(list, fn)` `join(list, sep)`
  - 字符串：`charAt(s, i)` `charCodeAt(s, i)` `substring(s, start[, end])` `padStart(s, width, pad)` `takeLast(s, n)` `chunk(s, n)`
  - 编码：`md5(text)` `base36(intOrNumericString)`
  - 教务：`pick(obj, keys[])`（按顺序取第一个非空字段，仅返回文本，不能取数组）`largestRows(body)`（取最大对象数组；并列时优先字段最扁平的那组，适配 `data[].jsList[]` 这类嵌套）`sections(parts, range)`（`1,2` 或 `1-2` 两种写法都行）`weekRanges(text)`（`1-8,10周`、`1-16(周)`、`1-15单,2-16双` → 周次数组）`has(list, value)` `max(a, b)` `min(a, b)` `filter(list, fn(item) { ... })` `stripTags(html)`（去标签并解码常见实体）`regexFirst(text, pattern[, group])` `regexAll(text, pattern[, group])`（默认取第 1 个捕获组，没有捕获组时退回整段匹配）`contains(text, sub)` `indexOf(text, sub)` `split(text, sep)` `regexReplace(text, pattern, replacement)` `htmlGrid(html)`（展开第一张 HTML 表格的 `rowspan`/`colspan`，返回 `{row, col, text, html}` 单元格数组） `flatMap(list, fn(item, i) { ... })`（`map`/`filter` 的回调也带第 2 个参数下标）
- 时间：`today()`（本地时区 `YYYY-MM-DD`）

## 新增一套教务系统

1. 在 `packs/` 下新建 `<id>.json`：按上面结构声明 `fields`、`defs`、`capabilities`；
2. 在 `index.json` 的 `packs` 追加摘要条目；
3. 推送后用户在「校园页 → 学校登录」刷新列表并下载即可，应用无需更新。
