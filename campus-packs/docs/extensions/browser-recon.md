# 浏览器侦察与抓包扩展

仅当需要从真实页面/JS 中定位登录或数据接口时阅读。

## 常规抓包

- Network 先清空并勾 Preserve log；区分 Doc/Fetch/XHR/Other；只关注教务域名，忽略统计/广告/字体。
- 搜接口关键词：`course`/`schedule`/`kb`/`kbcx`/`score`/`grade`/`cj`/`exam`/`ks`/`week`/`zc`/`term`/`xq`（中文站多用拼音缩写）。
- 翻页/切学期/切周次各操作一次确认参数；响应对不上检查 iframe 或页面内嵌 JSON 变量（如 `var kb =`）。
- 请求用最小参数集与必要头；`gbk` 乱码加 `"raw": true, "charset": "gbk"`。
- `Set-Cookie` 自动进 Cookie 罐；多跳 302 用 `manualRedirect` 逐跳带最新 Cookie；URL 路径会话在 `outputs` 提取 `sBase` 拼后续 URL；`__VIEWSTATE`/`execution`/`pwdEncryptSalt` 等隐藏字段先 GET `raw: true` 再 `regexFirst` 提取。

## 抓 POST 请求体（内置浏览器实测经验）

- evaluate 运行在**隔离世界**，直接 hook `window.fetch`/XHR 无效；须向页面注入 `<script>` 标签进**主世界**，捕获结果经 localStorage/DOM 中转再读回。
- hook 在**表单就绪后**安装：「切换账号」/退出会刷新页面清掉 hook。
- CDP 不可用、网络日志只有摘要没有请求体，别指望从网络面板拿 POST body。
- 拦截失败 2 次就改分析登录页 JS 的加密调用点（公开静态资源，不含凭据），不要反复重登。
- 页面里找不到接口时，先搜页面内嵌 JSON（`raw: true` 提取），再考虑 iframe/其他文档；仍不行则停止并说明无法纯 HTTP 适配。
