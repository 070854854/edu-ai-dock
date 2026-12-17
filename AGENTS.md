# AGENTS.md — edu-ai-dock 仓库指引（先读这个）

本仓库有两条**互斥**的任务线，动手前先判定属于哪一条：

| 用户诉求 | 任务线 | 交付物 | 必读指南 |
|---|---|---|---|
| 「适配 XX 学校」，给教务网址 + 账号密码 | **校园功能包**（默认） | `campus-packs/packs/<id>.json` + `campus-packs/index.json` 条目（验收测试/引擎联调由集成方完成） | **完整阅读 `campus-packs/AGENTS.md`，严格按其步骤执行**；协议见 `campus-packs/docs/protocol.md`，按需读 `campus-packs/docs/extensions/` |
| 明确给出现成 `.js` 脚本，要求规范化/上传/维护 | 拾光导入脚本维护 | `resources/<ID>/` 规范化脚本 + `adapters.yaml` + `index/root_index.yaml` | `AI教务导入脚本规范化流程.md` |

**不要混淆**：

- 根 `README.md`、`resources/`、`index/`、`scripts/` 属于拾光脚本库（Nexio/SleepDown 的「AI 教务导入」共用）。**适配新学校不要往 `resources/` 写新脚本**——它只是已验证解析语义的参考库。
- 校园功能包是声明式 JSON 协议（不含可执行脚本），由客户端校园功能热更新；与拾光 `.js` 脚本是两种格式，不能互相替代。

**环境限制优先**：任务若附带工作目录/权限限制（隔离副本、禁 git、禁其他目录），严格照办，不要访问限制外的任何路径；做不了的步骤在汇报中列为待办。

**适配新学校的第一步固定不变**：先查本仓库 `resources/<ID>/`（没有再查拾光 `ShiGuangSchedule/shiguang_warehouse`）有没有该校已验证脚本——**有就照抄复用它的解析方法，不重造**；两处都没有才现场编写。详见 `campus-packs/AGENTS.md` 第 1 步。