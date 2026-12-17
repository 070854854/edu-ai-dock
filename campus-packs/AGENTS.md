# AGENTS.md — 校园功能包开发指南

这份文档写给**替用户开发校园功能包的 AI**。字段与协议细节以同目录 `README.md` 为准。用户只需提供教务网址、账号、密码；抓包、分析、写包、校验和更新索引都由你完成。

## 0. 铁律

1. **第一轮只问必要信息**：教务系统登录网址（完整 URL）、学号/账号、密码，另问学校名称（可省略，用于 id 和展示名）。不要一开始就要接口地址、Cookie、抓包文件或截图。若用户提到已有参考脚本（如 `ShiGuangSchedule/shiguang_warehouse` 的 `resources/<ID>/`），可参考其已验证的解析语义。
2. **绝不把账号、密码、Cookie 写进 JSON、日志、测试、提交记录或最终回复**；只在内存/临时会话中使用，任务结束清理临时抓包与截图。
3. **不编造接口和字段**：每个 URL、参数、响应字段、成功判定都必须来自**真实浏览器/真实账号**观察。旧脚本只能作为参考起点，不能替代实测：旧脚本可能只适用于直连教务、入口 / 参数 / 接口路径都可能与 WebVPN 环境不同。
4. **先判断能否自动登录，再决定降级**：明文、md5、AES-CBC（含动态 key / salt）以及多跳 SSO/CAS/WebVPN 现在都能用声明式能力实现；只有验证码无模型、滑块/图形点选、短信、RSA 或无法还原的混淆 JS 才降级 Cookie 模式（见第 4 节），不要一看到「统一身份认证」或「密码加密」就放弃自动登录。
5. **真实登录要克制**：同一账号短时间内反复登录失败会触发学校风控（账号冻结/强制图形验证码）。侦察时复用同一个浏览器会话，测通后再用引擎做最少次数的真实联调；出现「密码错误/账号锁定」立即停手。
6. **交付物必须完整**：通过校验的 `packs/<id>.json` + 更新后的 `index.json` + 对应验收测试，并运行 `python3 validate_pack.py`。
7. **职责边界**：客户端提供通用引擎（表达式、加解密、多步登录、重定向、通用简易解析）；功能包只写学校专属请求、字段映射、加密参数组合和页面解析规则，不要把通用解析重复写进每个包，也不要把某所学校的逻辑写进客户端。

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
A 真实浏览器侦察登录 → B 抓课表（含学期/周次/合并语义）→ C 成绩/考试/学分 → D 写包 + 引擎能力 + 索引 → E 校验 + 验收测试 + 真实联调
```

### 阶段 A：真实浏览器侦察登录

1. **必须用真实浏览器工具**（内置浏览器 / 桌面浏览器，按环境先加载对应 skill）打开登录网址，用用户提供的账号实际登录；不要只读旧脚本或静态推演。记录最终地址、登录后首页地址、每跳 302/Set-Cookie、登录表单字段（含隐藏字段）、提交方式和验证码/滑块/统一认证情况。
2. 打开开发者工具 Network（Preserve log），重新登录，逐跳记录多段登录链：
   - 每段的 method、URL、必要请求头（`Content-Type`、`Referer`、`User-Agent`、`Authorization` 等）和请求体字段；
   - 密码是明文、md5 还是加密：加密算法的 key/iv/salt 来源（页面隐藏字段、独立接口如 `generateKey`、JS 里的常量字符表）与输出编码；
   - 响应类型（302/401/JSON/HTML）、`Location`、成功标志、失败文案、是否返回 gzip；
   - 登录后会话（Cookie、URL 路径会话 `/(S(xxx))/`、token）。
3. 典型登录形态与写法：

| 观察到的登录方式 | 采用方案 |
|---|---|
| 普通表单/接口 POST，密码明文或简单 md5，无验证码 | `login` 自动登录 |
| 密码用 AES-CBC 加密（key/iv 来自接口动态返回或页面隐藏字段，或「随机前缀 + 密码」再 AES-CBC，如正方 CAS `pwdEncryptSalt`、WebVPN enclient） | 用 `aesCbcEncrypt(text, key, iv)` + `base64Encode`/`hexEncode`/`randomString` 写 `login` 自动登录 |
| 多跳：门户/WebVPN → SSO → CAS → 教务，每跳 302 且中间 Set-Cookie 必须携带 | 请求加 `"manualRedirect": true` 每跳重新计算 Cookie；跨段用 `login.steps` 或 `login` + `prepare`，`acceptHttpError: true` 读取 401 错误页，成功判定用登录后页面特征 |
| 登录后接口需要 token/当前学期/隐藏字段 | 在 `prepare` 或 `login.steps` 里先请求并 `outputs` |
| 密码用标准 RSA 加密（公钥可从登录页/接口取得，如正方 esc-sso RSA-1024） | 用 `rsaEncrypt(text, publicKey)` 写 `login` 自动登录；引擎尚无该原语时按阶段 D 先扩展（通用实现 + 单测 + README/validator 登记），**不算受阻** |
| 图形验证码无可用权重模型、滑块/点选、短信、无法通用实现的加密（SM2/SM4、多轮混淆）、混淆到无法还原的 JS | **转 Cookie 模式**（第 4 节） |

4. **WebVPN / 网关类教务的坑**：
   - `baseUrl` 必须是浏览器地址栏里真正可用的入口（含 `/https/webvpn<哈希>/jwglxt` 前缀）；去掉前缀后未登录常是 302 → 404；
   - 网关/SSO 入口、CAS 登录页、教务接口可能不在同一主机，注意 `sso/jziotlogin` 之类跳转拼法；
   - 若响应协商了 gzip 但未带 `Content-Encoding`，需确认引擎/平台能自动解压，否则会把二进制误判成登录失败；
   - 学生端与管理端接口经常不同（如成绩 `cjcx_cxXsgrcj.html` vs `cjcx_cxDgXscj.html`），以登录学生账号后实际触发的请求为准。

### 阶段 B：抓取课表（必做）

**第一步：先找已验证的解析脚本，有就照抄复用，没有才现场写。**

1. 先查本仓库 `resources/<ID>/`（约 130+ 所学校的已验证解析脚本，配 `resources/<ID>/adapters.yaml` 与 `index/root_index.yaml` 可查学校与 id 对应关系）；本仓库没有再查拾光脚本仓库 `ShiGuangSchedule/shiguang_warehouse` 的 `resources/<ID>/`（可克隆到临时目录）。按学校中文名、拼音、域名关键词搜索。
2. 找到对应学校脚本时，**解析方式照抄复用**（它是经过真实教务验证的）：`parseWeeks` 周次规则（单/双周、坏分段处理）、节次解析与相邻节次合并、课程合并键与去重、缺字段行过滤、开学日/总周数取法，逐条翻译成包内表达式或引擎已有开关（`weekRanges`/`sections`/`mergeAdjacent`/`filter` 等），不要凭自己的理解改写语义。
3. 复用解析 ≠ 照抄请求：旧脚本的 URL/入口/参数可能是直连教务或旧版环境，请求链仍必须按阶段 A/B 用真实浏览器实测（如 WebVPN 前缀、接口路径、参数收敛）。
4. 两处都没有对应学校脚本时，才现场分析响应写解析，并按本节末尾用真实响应人工核对。

在登录状态下打开课表页，Network 过滤 Fetch/XHR（也看 Doc），切换周次/学期观察真正返回课程数据的请求。记录 URL、method、query/body 参数、周次/学期参数、响应类型和课程字段（课程名、代码、教师、教室、星期、节次、周次、学期、总周数）。

按响应特征选择写法：

| 响应特征 | 写法 |
|---|---|
| 一次返回整学期，每行带周次（`zcd`/`weeks`/`周次`） | `once: true` + `rows` + `row.weeks`（常用 `weekRanges(...)`） |
| 按周请求，响应是 `星期 → 课程数组` | `days: ["monday", ..., "sunday"]` |
| 按周请求，响应是带星期字段的平铺数组 | `rows: "body"` + `row.day` |
| 每节课单独一行、相邻节次需要合并成一段 | `mergeAdjacent: true`，并确认 `code`/`group` 的取值不破坏合并键 |
| HTML 页面（无 JSON 接口） | 请求加 `"raw": true, "charset": "gbk"`，用 `htmlGrid` / `htmlGrids` / `regexFirst` / `regexAll` 解析；传统 `xskbcx.aspx` 表格课表可参考 `packs/fafu.json` 的 `timetable.rows` 写法 |
| 复杂学校专属页面结构 | 解析写在包内表达式中；通用 `htmlGrid`/`weekRanges`/`sections` 直接用，不要往客户端加学校解析函数 |

**学期选择校验（必做）**：

- 打开课表页先看 `select#xnm` / `select#xqm` 当前 selected 的是哪个学年学期，再用它实际请求一次确认返回**非空课表**。正方系页面默认选中值未必是当前有课学期（实测遇到过默认选 `xqm=12` 返回空、真正有课的是 `xqm=3`）。
- 包字段 `xnm` / `xqm` 建议可选：手动填了就强制使用；留空时优先按日期推断当前学年学期（如 `8 月后 = 当年/3，否则 = 上一年/12`，具体代码以学校为准），或取到空课时回退探测 `select` 中的其它候选学期。不要无条件相信页面默认 selected。
- 确认该学期的校历/开学日接口（取第 1 周的起止日期）和有课学期的课表返回是否一致。

**解析语义校验（对照已验证旧脚本）**：

- 按本节开头找到的参考脚本（本仓库 `resources/<ID>/` 或拾光 `shiguang_warehouse/resources/<ID>/<id>.js`），逐项对照它的 `parseWeeks`、节次解析、`mergeAndDistinctCourses` 等后处理：相邻节次是否要合并、同节次不同周次（单/双周）是否要并成一周次并集、合并键是否忽略课程代码/教学班、周次里个别坏分段是否跳过保留其余、缺关键字段的行是否丢弃。行为不一致时按已验证脚本对齐，并在验收测试里放能体现合并/坏分段/单双周的真实形状样例。
- 先用复制响应人工确认能覆盖至少 2 门课和星期/节次/周次/课程名；对真实返回的 `zcd`、`jcs`、`xqj` 等逐种格式核对。

需要确定的表达式值：`totalWeeks`（默认 20 或响应最大周次）、`term`、`startDate`、`maxSections`（一般 12–14，最多 30）、`weekNumber`（响应有周次回显才写）。

### 阶段 C：成绩 / 考试 / 学分

课表和登录确定后再补，每个能力限 5 分钟 / 10 次请求，做不出来就跳过并在最终回复说明：

- `grades`：标 `score`、`credits`、`term`、`type`/`category`。
  - 注意请求是否被 `xnm`/`xqm` 限定为单个学期。学分页按成绩里的 `xf` 累计，**只查当前学期会漏掉历史学分**；应拉全部学期（实测清空学年学期参数或遍历 `select` 里的学年学期选项）并处理分页（`queryModel.showCount` / `currentPage`，不要只取第一页导致 >100 条被截断）。
  - 列字段以学生端真实接口/列表渲染模型为准，并有非空成绩样本时核对实际值格式；账号没有成绩/考试（如新生）时，必须明确告知「接口可达但解析未用真实非空数据验证」。
- `exams`：标 `time`、`location`、`seat`、`examName`、`note`；`time` 字段需带完整日期与起止时间（如 `2026-01-10 09:00-11:00`）才能写入考试日程。
- `credits`：标 `required`、`group`、`match`；没有毕业学分要求数据则不声明该能力，由成绩自动汇总已修学分。

### 阶段 D：写包与必要时扩展引擎

1. `id` 用小写拼音/英文 + 下划线（如 `fjnu_jw`），文件名 `packs/<id>.json`。
2. 最少包含：`protocol_version: 2`、`id`、`name`、`version`、`maintainer`、`category: "school"`、`description`、`fields`、`capabilities`（含 `timetable`）。结构参考 `README.md` 和已有包。
3. 注意：
   - `baseUrl` 填默认教务根地址（含 WebVPN 前缀等真实入口）；密码/Cookie 用 `kind: "secret"`；
   - 表达式固定字符串要带引号（如 `"'application/json'"`）；JSON 里正则反斜杠写 `\\d`；
   - 复用逻辑放顶层 `defs`；
   - 验证码用 `captcha(body, '模型名')`，权重放 `captcha_models`；没有可用模型才转 Cookie 模式；
   - `grades`/`exams`/`credits` 的 `id` 必须用这三个名字；
   - 客户端已内置通用简单解析，包内只写学校专属请求与字段映射；
   - 多步登录优先用已有 `login.steps` / `prepare` / `manualRedirect` / `acceptHttpError` / 加密内置函数；确实缺通用能力时再扩展客户端引擎（纯 Kotlin、跨平台、不改学校专属逻辑），同步在 `README.md` 写协议说明、在 `validate_pack.py` 登记新内置函数/字段类型、在客户端补单测和验收测试。
4. 在 `index.json` 追加摘要，`path` 为 `packs/<id>.json`，`version` 与包一致。

### 阶段 E：校验、验收测试与真实联调

1. 运行静态校验并确保通过：

```bash
python3 validate_pack.py
# 只校验新包：
python3 validate_pack.py packs/<id>.json
```

2. 在 NexioSchedule `core/src/jvmTest/.../campus/CampusPacksAcceptanceTest.kt` 补验收测试（用假 HTTP 响应构造真实形状样例，覆盖登录链、Cookie 传递、课表合并/周次/单双周、成绩分页/多学期等边界），并运行 campus 相关 jvmTest。
3. 用真实账号做真实网络端到端联调（优先用通用引擎跑包，而非只靠浏览器）：登录 → 课表 → 成绩 → 考试；确实拿不到非空数据的项目在汇报里标明，不要写成“已验证”。测试产生的临时脚本、验证码图片、日志要清理，确认两个仓库没有凭据残留。
4. 如果当前机器能运行 NexioSchedule，按「校园 → 学校登录 → 刷新列表」安装新包，测试登录并验证课表/成绩/考试/学分；不能操作就写成验收说明交给用户。
5. 最终回复包含：新增/修改文件路径、包 id、已实现能力（哪些跳过、哪些只有空数据未验证解析及原因）、登录方式和用户需填字段、校验与测试结果、应用内验收步骤、仍存在的限制（如风控/验证码、多平台差异）。

## 3. 浏览器抓包要点

- 打开 Network 先清空并勾选 Preserve log；区分 Doc、Fetch/XHR、Other。
- 找接口可搜 `course`、`schedule`、`kb`、`kbcx`、`score`、`grade`、`cj`、`exam`、`ks`、`week`、`zc`、`term`、`xq` 等关键词，注意中文站拼音缩写。
- 响应对不上时检查是否在 iframe，或查看页面 HTML 里内嵌的 JSON 变量。
- 翻页/切换学期/切换周次各操作一次，确认对应参数；总周数看页面最大周次或接口字段。
- 只找同源/同一教务域名下的接口，忽略统计、广告、字体请求。
- 请求优先最小参数集，只保留必要头（`Content-Type`、`Referer`、`User-Agent`、`Cookie`/token）。
- 页面 `gbk`/`gb2312` 乱码：请求加 `"raw": true, "charset": "gbk"`。
- `Set-Cookie` 会自动进入 Cookie 罐；多跳 302 链要让每跳都带上最新 Cookie（`manualRedirect`）；URL 路径会话（如 `/(S(xxx))/`）在 `outputs` 提取 `sBase` 并拼到后续 URL。
- 表单需要 `__VIEWSTATE`、`execution`、`pwdEncryptSalt` 等隐藏字段：先 GET 页面并 `raw: true`，用 `regexFirst` 提取到 `outputs` 再 POST。

## 4. 登录受阻降级方案

先确认是否真的“受阻”：如果只是密码被前端加密，先尝试用引擎现有内置函数（`aesCbcEncrypt` / `hexEncode` / `base64Encode` / `randomString` 等）还原请求；多跳 SSO/CAS 用 `manualRedirect` 逐跳跟。以下情况才不要反复尝试，降级 Cookie 模式：

1. **图形验证码但没有现成模型权重**、**滑块/图形点选**、**短信验证码**：应用侧无法自动完成，改用 **Cookie 模式**：
   - `fields` 加 `{ "key": "cookie", "label": "登录后的 Cookie", "kind": "secret", "required": true }`；
   - 无需 `login`，所有能力请求头加 `"Cookie": "trim(cookie)"`；
   - 仍可交付 `timetable` 能力。
2. **公钥可得的标准 RSA 不算受阻**：按阶段 D 扩展通用 `rsaEncrypt` 原语（纯 Kotlin、跨平台、带单测、登记 README/validator）后写自动登录，已有则直接复用。只有**无法通用实现的加密（SM2/SM4、多轮混淆）或混淆到无法还原的 JS**才转 Cookie 模式，不反混淆脚本。
3. **统一身份认证/CAS 出现强制图形验证码或风控**：功能包无法自动过验证码，此时可保留账号密码自动登录并在失败时提示，或将 Cookie 作为兜底字段；在文档/回复里说明限制。
4. **接口在 iframe/复杂 JS 中找不到**：在页面源码搜课表数据 JSON（如 `var kb =`），用 `raw: true` 提取；仍不行就停止并说明无法纯 HTTP 适配。

**熔断规则：**

- 同一页面/登录流程连续 2 次未取得关键信息 → 停下检查方向或按第 4 节降级。
- 登录最多 2 轮失败 → 停止重试（避免触发账号冻结/验证码），按第 4 节处理并告知原因。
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
- 正方 V9 学生端常见路径：课表首页 `kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151`（`select#xnm/#xqm`）、课表数据 `kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151`（POST `xnm/xqm/kzlx=ck/xsdm`）、校历 `kbcx/xskbcxZccx_cxZcByXnxq.html?gnmkdm=N2154`、成绩 `cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005`、考试 `kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105`。
- 响应里有多余大数组时用 `largestRows(body)` 取最大的行数组；返回不是数组/被 `raw: true` 当字符串时先检查表达式操作对象。

## 6. 交付前自检

- [ ] `python3 validate_pack.py` 通过，0 错误。
- [ ] 包 `id`、文件名、`index.json` 条目一致，`path` 为 `packs/<id>.json`，版本号一致。
- [ ] `fields` 里 `baseUrl` 有默认值（真实入口），密码/Cookie 为 `secret`，无真实账号密码。
- [ ] 已用真实浏览器/真实账号核对登录链与每个接口，没有只照旧脚本静态推演。
- [ ] 已声明 `timetable`，`term`/`maxSections` 已填；按周模式填 `totalWeeks`，`once` 模式可由课程周次推断。
- [ ] 已先查本仓库 `resources/` 与拾光 `shiguang_warehouse` 是否有对应学校脚本：有则照抄复用其解析语义；无则说明是现场编写。
- [ ] 课表解析已对照参考脚本的合并/周次/缺字段语义，并用真实返回（或真实形状样例）核对星期、节次、周次、课程名。
- [ ] 自动学期模式能拿到有课表的学期；手动 `xnm`/`xqm` 可覆盖；跨学期复用时不会默认落到空学期。
- [ ] 成绩跨学期获取且处理分页；非空数据未验证过的解析已在交付说明中注明。
- [ ] 使用验证码时，模型在 `captcha_models` 中声明且表达式调用 `captcha(body, '模型名')`。
- [ ] 成绩/考试/学分的 `id` 分别为 `grades`/`exams`/`credits`，语义键按 `README.md` 第 4.2 节标注。
- [ ] 新增引擎内置函数/协议字段已登记到 `validate_pack.py` 与 `README.md`，并有对应测试。
- [ ] `CampusPacksAcceptanceTest` 已补验收用例且通过。
- [ ] 最终回复没有密码、Cookie 原文或敏感会话信息；临时文件与凭据残留已清理。