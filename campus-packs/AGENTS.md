# AGENTS.md — 校园功能包开发指南

写给**替用户开发校园功能包的 AI**。交付物是 `packs/<id>.json` 校园功能包（声明式 JSON），**不是 `resources/` 拾光导入脚本**。字段与协议细节以同目录 `README.md` 为准。用户只需提供教务网址、账号、密码；抓包、分析、写包、校验、更新索引都由你完成。**你只接触本仓库（功能包 + 参考脚本），接触不到客户端/应用代码**；引擎联调、验收测试、应用内验收由集成方在客户端仓库完成，不在你的职责内，列为交接事项即可。协议尚未发版可直接演进，**不留旧版本兼容分支**。

## 0. 铁律

1. **第一轮只问必要信息**：教务登录网址（完整 URL）、学号/账号、密码、学校名称（可选）。不要一开始就要接口地址、Cookie、抓包文件或截图。
2. **绝不把账号、密码、Cookie 写进 JSON、日志、测试、提交记录或最终回复**；只在内存/临时会话中使用，结束清理临时抓包与截图。**凭据逐字符原样使用**：末尾的点、标点、空格都可能是密码的一部分，绝不当作句号修剪或「规范化」；转发给子任务时同样原样传递。
3. **不编造接口和字段**：每个 URL、参数、响应字段、成功判定都必须来自真实浏览器/真实账号观察。旧脚本只是参考起点，不能替代实测（入口/参数/路径可能与 WebVPN 环境不同）。**实测才算数**：静态推演不能证明 check/rows 表达式正确，须用真实账号 HTTP 实测把响应与表达式语义逐条核对；引擎联调由集成方负责，汇报要区分「已实测核对」与「待引擎联调」，不得把前者写成后者。
4. **先判断能否自动登录，再决定降级**：明文、md5/sha1/sha256、AES-CBC/ECB、DES/3DES、RSA（公钥可得）与多跳 SSO/CAS/WebVPN 都能声明式自动登录；只有验证码无模型、滑块/点选、短信、SM2/SM4 或无法还原的混淆 JS 才降级 Cookie（第 4 节）。不要一看到「统一身份认证」或「密码加密」就放弃。
5. **真实登录要克制**：侦察期登录总次数（含成功重登）≤4 次，失败最多 2 轮即熔断；复用同一浏览器会话，测通后做最少次数的真实账号复核；收到「密码错误/账号锁定」立即停手。
6. **交付物必须完整**：通过校验的 `packs/<id>.json` + 更新的 `index.json`，并运行 `python3 validate_pack.py`。只提交本任务产出的文件，不碰用户自己的未提交修改；不删除/改动仓库里已有的其它包与文件。
7. **职责边界**：通用能力（表达式、加解密、多步登录、重定向、会话复用、通用解析）由引擎提供，语义见 `README.md`；包只写学校专属请求、字段映射、加密参数组合与解析规则，学校逻辑绝不写进通用层。缺原语时不要自行实现引擎，列为待办（第 5 步）。
8. **工作边界**：只读写本仓库（及临时侦察目录），**不要去找客户端/应用仓库、不要翻其他会话/代理的工作区**；任务输入只有用户消息给出的信息和本仓库内容。引擎扩展、验收测试、引擎联调、应用内验收都不由你执行，在第 7 步汇报中列为交接事项，不要越界去补。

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

## 2. 开发流程（按顺序执行，每步有明确产出，不要跳步）

```
1 找已验证脚本 → 2 浏览器侦察登录 → 3 抓课表 → 4 成绩/考试/学分 → 5 写包+索引 → 6 校验+真实账号实测 → 7 交付汇报
```

### 第 1 步：找已验证解析脚本（最先做，先于打开浏览器）

1. 先查本仓库 `resources/<ID>/`（130+ 所学校，配 `adapters.yaml` 与 `index/root_index.yaml` 查对应关系）；没有再查拾光 `ShiGuangSchedule/shiguang_warehouse` 的 `resources/<ID>/`（可克隆到临时目录）。按中文名、拼音、域名关键词搜。
2. **有脚本就照抄复用它的解析方法，不重造**：把解析语义逐条摘成翻译清单——周次规则（单/双周、坏分段跳过）、节次解析与相邻合并、合并键与去重（是否忽略课程代码/教学班）、缺字段行过滤、开学日/总周数取法。第 3 步把清单逐条翻译成包内表达式或协议开关（`weekRanges`/`sections`/`mergeAdjacent`/`filter`），不要凭自己理解改写。
3. **复用解析 ≠ 照抄请求**：旧脚本的 URL/入口/参数可能是直连或旧环境，请求链仍须第 2/3 步真实实测。
4. 两处都没有，才现场编写。

**本步产出**：参考脚本路径 + 解析语义翻译清单；或「无脚本，现场编写」结论。

### 第 2 步：真实浏览器侦察登录

1. **必须用真实浏览器工具**（按环境先加载对应 skill）实际登录，不要只读旧脚本静态推演。记录最终地址、每跳 302/Set-Cookie、表单字段（含隐藏字段）、提交方式、验证码/统一认证情况。
2. 重新登录一次抓全登录链：每段 method/URL/必要请求头/请求体字段；密码加密算法与 key/iv/salt 来源（隐藏字段、`generateKey`/`auth/policy` 等接口、JS 常量）及输出编码；响应类型、`Location`、成功标志、失败文案、gzip；登录后会话（Cookie、URL 路径会话 `/(S(xxx))/`、token）。
3. 典型登录形态与写法：

| 观察到的登录方式 | 采用方案 |
|---|---|
| 表单/接口 POST，密码明文或 md5/sha1/sha256 | `login` 自动登录（`md5`/`sha1`/`sha256` 输出小写 hex） |
| AES-CBC/ECB、DES/3DES 加密（key/iv 来自动态接口或隐藏字段，或「随机前缀+密码」再加密，如正方 CAS `pwdEncryptSalt`、WebVPN enclient） | `aesCbcEncrypt`/`aesEcbEncrypt`/`desCbcEncrypt`/`tripleDesCbcEncrypt` + `base64Encode`/`hexEncode`/`randomString` 组合 |
| RSA 加密（公钥可从登录页/接口取得，如派拉 esc-sso RSA-1024） | `rsaEncrypt(text, publicKeyBase64)`；**keyId/publicKeyId 必须取自下发公钥的同一次响应**；嵌套 JSON 请求体用 `bodyJson` |
| 多跳：门户/WebVPN → SSO → CAS → 教务，每跳 302 且中间 Set-Cookie 必须携带 | `"manualRedirect": true` 逐跳重算 Cookie；跨段用 `login.steps` 或 `login`+`prepare`；`acceptHttpError: true` 读 401 错误页；成功判定用登录后页面特征 |
| 登录后接口需要 token/当前学期/隐藏字段 | 在 `prepare` 或 `login.steps` 先请求并 `outputs` |
| 验证码无模型、滑块/点选、短信、SM2/SM4、无法还原的混淆 JS | **转 Cookie 模式**（第 4 节） |

4. **WebVPN / 网关类教务的坑**：
   - `baseUrl` 必须是地址栏里真正可用的入口（含 `/https/webvpn<哈希>/jwglxt` 前缀）；去掉前缀未登录常是 302 → 404；
   - 网关/SSO/CAS/教务可能不同主机，注意 `sso/jziotlogin`、`sso/xiyoulogin` 之类跳转拼法；
   - 响应协商 gzip 但未带 `Content-Encoding` 时确认引擎/平台能解压，否则二进制会被误判登录失败；
   - 学生端与管理端接口不同（如 `cjcx_cxXsgrcj.html` vs `cjcx_cxDgXscj.html`），以学生账号实际触发的请求为准。

**本步产出**：完整登录链（每跳 URL/method/头/体、加密参数及来源、成功判定、会话形式）+ 自动登录或 Cookie 模式的判定。

### 第 3 步：抓取课表（必做）

解析按**第 1 步的翻译清单**逐条落地；无参考脚本才现场分析响应写解析。无论哪种，都要用真实返回人工核对至少 2 门课的星期/节次/周次/课程名，逐种 `zcd`/`jcs`/`xqj` 格式核对；把能体现合并/坏分段/单双周的真实形状样例留作交接说明，供集成方写验收测试。

登录状态下打开课表页，Network 过滤 Fetch/XHR（也看 Doc），切换周次/学期找真正返回课程数据的请求，记录 URL/method/参数/响应字段。按响应特征选写法：

| 响应特征 | 写法 |
|---|---|
| 一次返回整学期，每行带周次 | `once: true` + `rows` + `row.weeks`（常用 `weekRanges(...)`） |
| 按周请求，`星期 → 课程数组` | `days: ["monday", ..., "sunday"]` |
| 按周请求，带星期字段的平铺数组 | `rows: "body"` + `row.day` |
| 每节课一行、相邻节次要合并 | `mergeAdjacent: true`，确认 `code`/`group` 取值不破坏合并键 |
| HTML 页面无 JSON 接口 | `"raw": true, "charset": "gbk"` + `htmlGrid`/`htmlGrids`/`regexFirst`/`regexAll`；传统 `xskbcx.aspx` 参考 `packs/fafu.json` |
| 复杂学校专属结构 | 解析写在包内表达式；通用函数直接用，学校解析不进通用层 |

**学期与总周数（必做）**：

- **默认不提供手填 `xnm`/`xqm`/`weeks` 字段**：按日期推断当前学年学期（如 8 月后=当年/3，否则=上一年/12，代码以学校为准），空课表用 `timetable.fallback` 回退探测 `select#xqm` 其它候选学期。不要无条件相信页面默认 selected（实测有默认选中空学期的学校）。
- 先用推断学期实际请求一次确认**非空课表**；总周数优先取校历接口周数（`len`），开学日取第 1 周日期，校历取不到才退回固定值。
- 需要确定的表达式值：`term`、`startDate`、`totalWeeks`、`maxSections`（一般 11–14，最多 30）、`weekNumber`（响应有周次回显才写）。

**本步产出**：课表接口与参数、学期推断/回退规则、开学日/总周数/节次来源、对照真实数据核对过的行映射。

### 第 4 步：成绩 / 考试 / 学分

课表和登录确定后再补，每个能力限 5 分钟 / 10 次请求，做不出来就跳过并在回复说明：

- `grades`：标 `score`、`credits`、`term`、`type`/`category`。**拉全部学期**（清空学年学期参数或遍历选项，只查当前学期会漏历史学分）并处理分页（`queryModel.showCount`/`currentPage`，勿只取第一页）。字段以学生端真实接口为准；账号无数据（如新生）时明确告知「接口可达但解析未用真实非空数据验证」。
- `exams`：标 `time`、`location`、`seat`、`examName`、`note`；`time` 须带完整日期与起止时间才能写入考试日程。**空表 ≠ 无数据**：列表接口可能只返回「已排考」记录（学校未排考时为空）。先读考试页自身 JS（`bg.Go`/`_paramstring`/表单隐藏字段）找真实数据请求与隐藏必传参数（如 EAMS `project.id` 来自 `dataQuery.action dataType=projectId`），再探同模块打印/导出/准考证视图（如 `stdExamTable!print.action` 返回全部考试课程含「时间未安排」占位）；未排考课程也要输出并标注，不要因列表为空就判「获取不到」。
- `credits`：标 `required`、`group`、`match`；没有毕业学分要求数据就不声明，由成绩自动汇总。

**本步产出**：各能力接口与字段映射；跳过项及原因；空数据未验证项标注。

### 第 5 步：写包与索引

1. `id` 用小写拼音/英文+下划线，文件 `packs/<id>.json`；最少包含 `protocol_version: 2`、`id`、`name`、`version`、`maintainer`、`category: "school"`、`description`、`fields`、`capabilities`（含 `timetable`）。结构参考 `README.md` 与已有包（`lyu.json`/`xupt.json` 是最新模板）。
2. 注意：
   - **字段最少化**：只留用户必须提供的（账号/密码/`baseUrl`），能自动推断的参数不暴露成字段；`baseUrl` 默认值填真实入口；密码/Cookie 用 `kind: "secret"`；
   - 表达式固定字符串带引号（`"'application/json'"`）；JSON 里正则写 `\\d`；复用逻辑放顶层 `defs`；
   - **嵌套 JSON 请求体用 `bodyJson`**（`body` 会逐值字符串化，构造不出子对象）；
   - **check 先于同步 outputs 求值**：同一步的 check 不能引用该步 outputs 里才算出的变量；
   - **列表字段不走 `pick`**：`pick` 会把列表字符串化，`row.weeks` 直接写 `row['weeks']`；
   - **HTML 片段匹配容空格**：check/提取用 `regexFirst(body, 'addInput\\(form,\\s*\"ids\"', ...)` 这类容空格正则，别用无空格字面量 `contains`（真实页面常带空格/换行，字面量会静默失败）；
   - 会话复用引擎内置（同凭据跨能力只登录一次），按需配 `sessionTtlMinutes`/`sessionExpired`；
   - 验证码用 `captcha(body, '模型名')`，权重放 `captcha_models`；
   - `grades`/`exams`/`credits` 的 `id` 必须用这三个名字。
3. **只用已有原语**（md5/sha1/sha256、AES-CBC/ECB、DES/3DES、RSA、Base64/Hex、htmlGrids/regexAll 等，清单见 `README.md` 与 `campus_expr.py` 的 `BUILTIN_NAMES`），不重复造。确实缺通用原语时**不要自行扩展引擎**：降级 Cookie 或在汇报中列为待办，说明缺哪个原语、期望语义。
4. `index.json` 追加摘要，`path` 为 `packs/<id>.json`，`version` 与包一致。

**本步产出**：`packs/<id>.json` + `index.json` 条目（缺原语时附待办说明）。

### 第 6 步：校验与真实账号实测

1. `python3 validate_pack.py`（或只校验 `packs/<id>.json`）确保通过。校验已接入引擎表达式镜像 `campus_expr.py`：用真实解析器判语法、真实求值判 `row.weeks` 是否产出列表（非列表会被引擎静默丢弃）、自由变量分析判 `check` 是否引用了本步才算出的 outputs（字段/defs/前序 outputs/`body`/`finalUrl`/`httpStatus` 不算）。**`campus_expr.py` 是客户端引擎的逐语义镜像，禁止修改**；可用它本地真实求值核对表达式，如 `python3 campus_expr.py "weekRanges(pick(row,['zcd']))" --env '{"row":{"zcd":"1-8,10"}}'`。
2. 用真实账号做 HTTP 实测复核（浏览器或临时 HTTP 脚本，凭据只经环境变量/内存注入，跑完即删）：登录链每跳、课表/成绩/考试接口各请求一次，把真实响应与包内 check/rows 语义逐条人工核对——星期/节次/周次/课程名、term/totalWeeks/startDate、成绩条数、考试条数与官方页面一致，周次须为列表且范围正确。拿不到非空数据的项目如实标注。临时脚本/验证码图片/日志清理，确认仓库无凭据残留。
3. 引擎联调（testLogin→课表→成绩→考试）、验收测试、应用内验收由集成方在客户端仓库执行，**不由你操作**；把真实响应样例、期望 term/totalWeeks/startDate/各能力条数、已核对的解析语义整理成交接说明，标注空数据未验证项与缺原语待办。

**本步产出**：validate 0 错误、真实账号 HTTP 实测核对结果、交接说明（空数据项如实标注）。

### 第 7 步：交付汇报

最终回复必须包含：文件路径、包 id、已实现能力（跳过项/空数据未验证项及原因）、登录方式与用户需填字段、校验与真实账号实测结果、交接事项（引擎联调/验收测试/应用内验收由集成方完成）、仍存限制（风控/验证码/平台差异/缺原语）。

## 3. 浏览器抓包要点

- Network 先清空并勾 Preserve log；区分 Doc/Fetch/XHR/Other；只关注教务域名，忽略统计/广告/字体。
- 搜接口关键词：`course`/`schedule`/`kb`/`kbcx`/`score`/`grade`/`cj`/`exam`/`ks`/`week`/`zc`/`term`/`xq`（中文站多用拼音缩写）。
- 翻页/切学期/切周次各操作一次确认参数；响应对不上检查 iframe 或页面内嵌 JSON 变量（如 `var kb =`）。
- 请求用最小参数集与必要头；`gbk` 乱码加 `"raw": true, "charset": "gbk"`。
- `Set-Cookie` 自动进 Cookie 罐；多跳 302 用 `manualRedirect` 逐跳带最新 Cookie；URL 路径会话在 `outputs` 提取 `sBase` 拼后续 URL；`__VIEWSTATE`/`execution`/`pwdEncryptSalt` 等隐藏字段先 GET `raw: true` 再 `regexFirst` 提取。

**抓 POST 请求体（内置浏览器实测经验）**：

- evaluate 运行在**隔离世界**，直接 hook `window.fetch`/XHR 无效；须向页面注入 `<script>` 标签进**主世界**，捕获结果经 localStorage/DOM 中转再读回。
- hook 在**表单就绪后**安装：「切换账号」/退出会刷新页面清掉 hook。
- CDP 不可用、网络日志只有摘要没有请求体，别指望从网络面板拿 POST body。
- 拦截失败 2 次就改分析登录页 JS 的加密调用点（公开静态资源，不含凭据），不要反复重登。

## 4. 登录受阻降级方案

先确认是否真「受阻」：密码被前端加密先用内置原语还原；多跳 SSO/CAS 用 `manualRedirect` 逐跳跟；公钥可得的标准 RSA **不算受阻**（缺原语按第 5 步列为待办或降级）。以下情况才降级 **Cookie 模式**，不反复尝试：

1. 图形验证码无模型权重、滑块/点选、短信验证码：
   - `fields` 加 `{ "key": "cookie", "label": "登录后的 Cookie", "kind": "secret", "required": true }`；
   - 无需 `login`，所有能力请求头加 `"Cookie": "trim(cookie)"`；仍可交付 `timetable`。
2. 无法通用实现的加密（SM2/SM4、多轮混淆）或混淆到无法还原的 JS：转 Cookie，不反混淆脚本。
3. 统一认证出现强制验证码/风控：可保留自动登录并在失败时提示，或 Cookie 兜底；在回复说明限制。
4. 接口在 iframe/复杂 JS 中找不到：先搜页面内嵌 JSON 用 `raw: true` 提取；仍不行就停止并说明无法纯 HTTP 适配。

**熔断规则**：同一流程连续 2 次拿不到关键信息 → 停下检查方向或降级；登录失败最多 2 轮、侦察期登录总数 ≤4 次；单个可选记录能力超 5 分钟/10 次请求 → 跳过；向用户求助只问一个具体问题；「密码错误/账号锁定」立即停止。

## 5. 常见响应速查

- 周次：`zcd`/`zcb`/`kkzc`/`weeks`/`周次`；`1-16周`、`1-8,10`、`1-15单,2-16双` → `weekRanges(...)`。
- 节次：`0102`、`1-2节`、`第1-2节`、`1,2` → `sections(parts, range)` 或 `substring`。
- 星期：`1..7`、`一..日`、`星期一` → 映射 `1..7`。
- 成绩：`cj`/`score`/`zcj`/`总评`；学分：`xf`/`credit`；绩点：`jd`/`gpa`；性质：`kcxz`/`type`。
- 考试：`kssj`/`time`、`ksdd`/`place`、`zwh`/`seat`、`kcmc`/`examName`。
- 列表包裹：`body`/`body.rows`/`body.data.list`/`body.data.jsList` → `rows` 或 `largestRows(body)`。
- 正方 V9 学生端常见路径：课表首页 `kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151`（`select#xnm/#xqm`）、课表数据 `kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151`（POST `xnm/xqm/kzlx=ck/xsdm`）、校历 `kbcx/xskbcxZccx_cxZcByXnxq.html?gnmkdm=N2154`、成绩 `cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005`、考试 `kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105`。
- 树维 EAMS（beangle，如 HAUST）：学期 `dataQuery.action`（POST `dataType=semesterCalendar` 返回 `{id,schoolYear,name}`；`dataType=projectId` 返回当前项目 id）、学生 id 在 `courseTableForStd.action` 页内 `addInput(form, "ids", "<id>")`（带空格）、校历 `base/calendar-info.action?version=1&semesterId=`（`Aug 31, 2026~Jan 17, 2027 (20)` 取开学日/周数）、课表 `courseTableForStd!courseTable.action`（POST `semester.id/setting.kind=std/ids`）、成绩 `teach/grade/course/person!historyCourseGrade.action`（POST `projectType=MAJOR`，`htmlGrids` 动态列）、考试 `stdExamTable!print.action?semester.id=&project.id=`（准考证表含未排考占位；`stdExamTable!examTable.action` 只返回已排考）。课表脚本语义：`tableN.marshalTable(from,start,end)`、`index=D*unitCount+节次`（避开 `index+=2`）、`new TaskActivity(...,"<bits>","<startSec>","<endSec>")`，周次 `charAt(bits, from+w-2)=='1'`；学期编码是 `schoolYear` 字符串+`name`（非正方数字 xnm/xqm），推断规则按学校实际编码写。
- 多余大数组用 `largestRows(body)`；`raw: true` 返回字符串时先检查表达式操作对象。

## 6. 交付前自检

- [ ] `validate_pack.py` 通过 0 错误；包 id/文件名/`index.json` 条目与版本一致。
- [ ] `fields` 最少化：`baseUrl` 有真实默认值，密码/Cookie 为 `secret`，无真实凭据，无可用推断代替的手填字段。
- [ ] 登录链与每个接口已用真实浏览器/真实账号核对，非旧脚本静态推演。
- [ ] 真实账号 HTTP 实测已核对响应形状与解析语义；引擎联调/验收测试已列入交接，未冒充「引擎已验证」。
- [ ] HTML 片段 check/提取用容空格正则，无空格敏感字面量；列表字段未走 `pick`。
- [ ] 已先查本仓库 `resources/` 与拾光仓库脚本：有则照抄解析语义，无则说明现场编写。
- [ ] `timetable` 已声明，`term`/`maxSections` 已填；自动学期推断 + 空课表回退可用；总周数/开学日来自校历。
- [ ] 解析已对照参考脚本的合并/周次/缺字段语义，用真实返回或真实形状样例核对。
- [ ] 成绩跨学期 + 分页；非空数据未验证的解析已注明。
- [ ] 验证码模型在 `captcha_models` 声明；`grades`/`exams`/`credits` id 与语义键按 README 4.2 标注。
- [ ] 只用已有原语；缺原语已列为待办，未自行扩展引擎。
- [ ] 只提交本任务文件，未删除/改动其它包与文件，用户自己的未提交修改未动。
- [ ] 最终回复无密码/Cookie 原文；临时文件与凭据残留已清理。