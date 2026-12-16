#!/usr/bin/env python3
"""静态校验校园功能包 JSON（与 NexioSchedule CampusPackParser 的关键约束保持一致）。

用法：
    python3 validate_pack.py                 # 校验 index.json 与 packs/ 下所有包
    python3 validate_pack.py packs/x.json    # 只校验指定包
    python3 validate_pack.py --index-only    # 只校验 index.json
"""
import json
import re
import sys
from pathlib import Path

ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
FIELD_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$")
DEF_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")
METHODS = {"GET", "POST", "PUT", "DELETE"}
CATEGORIES = {"school", "tool"}


def is_nonempty_str(v):
    return isinstance(v, str) and v.strip() != ""


class Checker:
    def __init__(self, path: Path, data: dict, errors: list, warnings: list):
        self.path = path
        self.data = data
        self.errors = errors
        self.warnings = warnings

    def err(self, msg):
        self.errors.append(f"{self.path}: {msg}")

    def warn(self, msg):
        self.warnings.append(f"{self.path}: {msg}")

    def req_expr(self, obj, key, where, required=True):
        v = obj.get(key)
        if v is None:
            if required:
                self.err(f"{where} 缺少表达式字段 {key}")
            return
        if not is_nonempty_str(v):
            self.err(f"{where}.{key} 必须是非空字符串表达式")

    def check_request(self, req, where):
        if not isinstance(req, dict):
            self.err(f"{where} 缺少 request 对象")
            return
        self.req_expr(req, "url", f"{where}.request")
        method = str(req.get("method", "GET")).strip().upper() or "GET"
        if method not in METHODS:
            self.err(f"{where}.request.method 不支持：{method}")
        for key in ("vars", "body", "headers"):
            val = req.get(key)
            if val is None:
                continue
            if isinstance(val, dict):
                for k, v in val.items():
                    if not isinstance(v, str):
                        self.err(f"{where}.request.{key}.{k} 必须是表达式字符串")
            elif isinstance(val, list):
                for i, pair in enumerate(val):
                    if not (isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str) and isinstance(pair[1], str)):
                        self.err(f"{where}.request.{key}[{i}] 必须是 [\"名\", \"表达式\"]")
            else:
                self.err(f"{where}.request.{key} 必须是对象或数组")

    def check_steps(self, steps, where, require_effect):
        if steps is None:
            return
        if not isinstance(steps, list):
            self.err(f"{where} 必须是数组")
            return
        for i, step in enumerate(steps):
            w = f"{where}[{i}]"
            if not isinstance(step, dict):
                self.err(f"{w} 必须是对象")
                continue
            self.check_request(step.get("request"), w)
            outputs = step.get("outputs")
            if outputs is not None:
                if isinstance(outputs, dict):
                    ok = all(isinstance(v, str) for v in outputs.values())
                elif isinstance(outputs, list):
                    ok = all(isinstance(p, list) and len(p) == 2 and all(isinstance(x, str) for x in p) for p in outputs)
                else:
                    ok = False
                if not ok:
                    self.err(f"{w}.outputs 格式不合法")
            has_outputs = bool(outputs)
            has_check = is_nonempty_str(step.get("check"))
            if require_effect and not has_outputs and not has_check:
                self.err(f"{w} 需要至少一个 outputs 或 check")
            for k in ("check", "message"):
                if k in step and step[k] is not None and not is_nonempty_str(step[k]):
                    self.err(f"{w}.{k} 必须是非空表达式字符串")

    def check_timetable(self, cap, where):
        self.check_request(cap.get("request"), where)
        if "startDate" in cap and not is_nonempty_str(cap.get("startDate")):
            self.err(f"{where}.startDate 必须是非空表达式字符串（可选，输出 YYYY-MM-DD）")
        for k in ("totalWeeks", "term", "maxSections"):
            self.req_expr(cap, k, where)
        days = cap.get("days")
        rows = cap.get("rows")
        has_days = isinstance(days, list) and len(days) > 0
        has_rows = is_nonempty_str(rows)
        if has_days == has_rows:
            self.err(f"{where} 必须二选一：days（天桶数组）或 rows（平铺行表达式）")
        if has_days:
            if len(days) > 7 or not all(isinstance(d, str) and d.strip() for d in days):
                self.err(f"{where}.days 必须是最多 7 个非空字符串")
        once = bool(cap.get("once", False))
        row = cap.get("row")
        if not isinstance(row, dict):
            self.err(f"{where} 缺少 row 对象")
            return
        for k in ("name", "code", "sections"):
            self.req_expr(row, k, f"{where}.row")
        for k in ("group", "teacher", "room", "note", "day", "weeks"):
            if k in row:
                self.req_expr(row, k, f"{where}.row", required=False)
        if has_rows and not is_nonempty_str(row.get("day")):
            self.err(f"{where} 平铺模式（rows）需要 row.day")
        if once:
            if not has_rows or not is_nonempty_str(row.get("weeks")):
                self.err(f"{where} once 模式需要 rows 与 row.weeks")
        if is_nonempty_str(cap.get("weekNumber")):
            pass
        # 表达式之外的约束：属性类型
        for k in ("once", "probe", "mergeAdjacent"):
            if k in cap and not isinstance(cap[k], bool):
                self.err(f"{where}.{k} 必须是 true/false")

    def check_records(self, cap, where):
        self.check_request(cap.get("request"), where)
        self.req_expr(cap, "rows", where)
        row_title = cap.get("rowTitle") or cap.get("title")
        if not is_nonempty_str(row_title):
            self.err(f"{where} 缺少 rowTitle 表达式")
        cols = cap.get("columns")
        if not isinstance(cols, list) or len(cols) == 0:
            self.err(f"{where} 缺少 columns 数组")
        else:
            for i, col in enumerate(cols):
                if not isinstance(col, dict):
                    self.err(f"{where}.columns[{i}] 必须是对象")
                    continue
                if not is_nonempty_str(col.get("expr")):
                    self.err(f"{where}.columns[{i}] 缺少 expr")
                if "key" in col and not isinstance(col["key"], str):
                    self.err(f"{where}.columns[{i}].key 必须是字符串")
        self.check_steps(cap.get("prepare"), f"{where}.prepare", require_effect=True)
        for k in ("check", "message"):
            if k in cap and cap[k] is not None and not is_nonempty_str(cap[k]):
                self.err(f"{where}.{k} 必须是非空表达式字符串")

    def check(self):
        d = self.data
        if not isinstance(d, dict):
            self.err("顶层必须是 JSON 对象")
            return
        pv = d.get("protocol_version", 2)
        if not isinstance(pv, int) or pv != 2:
            self.err(f"protocol_version 必须为 2（当前 {pv!r}）")
        pid = d.get("id", "")
        if not isinstance(pid, str) or not ID_RE.match(pid):
            self.err(f"id 不合法：{pid!r}")
        elif self.path.stem != pid and self.path.parent.name == "packs":
            self.err(f"文件名 {self.path.name} 必须与 id 一致：packs/{pid}.json")
        if not is_nonempty_str(d.get("version")):
            self.err("缺少 version")
        category = str(d.get("category", "school")).strip().lower() or "school"
        if category not in CATEGORIES:
            self.err(f"category 只能是 school 或 tool：{category}")
        if not is_nonempty_str(d.get("name")):
            self.warn("建议填写 name（展示名称）")
        if not isinstance(d.get("fields", []), list):
            self.err("fields 必须是数组")
        else:
            seen = set()
            for i, f in enumerate(d["fields"]):
                if not isinstance(f, dict):
                    self.err(f"fields[{i}] 必须是对象")
                    continue
                key = f.get("key", "")
                if not isinstance(key, str) or not FIELD_KEY_RE.match(key):
                    self.err(f"fields[{i}].key 不合法：{key!r}")
                if key in seen:
                    self.err(f"fields key 重复：{key}")
                seen.add(key)
                kind = str(f.get("kind", "text")).strip().lower() or "text"
                if kind not in ("text", "secret", "url"):
                    self.err(f"fields[{i}].kind 不支持：{kind}")
                if "required" in f and not isinstance(f["required"], bool):
                    self.err(f"fields[{i}].required 必须是 true/false")

        defs = d.get("defs")
        if defs is not None:
            if not isinstance(defs, dict):
                self.err("defs 必须是对象")
            else:
                for k, v in defs.items():
                    if not DEF_NAME_RE.match(k):
                        self.warn(f"defs 名称不合法会被忽略：{k}")
                    if not isinstance(v, str) or not v.strip():
                        self.err(f"defs.{k} 必须是非空表达式字符串")

        captcha = d.get("captcha_models")
        if captcha is not None:
            if not isinstance(captcha, dict):
                self.err("captcha_models 必须是对象")
            else:
                if len(captcha) > 8:
                    self.err("captcha_models 最多 8 个模型")
                for name, m in captcha.items():
                    w = f"captcha_models.{name}"
                    if not DEF_NAME_RE.match(name):
                        self.warn(f"模型名不合法会被忽略：{name}")
                    if not isinstance(m, dict):
                        self.err(f"{w} 必须是对象")
                        continue
                    if not is_nonempty_str(m.get("alphabet")):
                        self.err(f"{w} 缺少 alphabet")
                    elif len(set(m["alphabet"])) != len(m["alphabet"]):
                        self.err(f"{w}.alphabet 有重复字符")
                    if not isinstance(m.get("char_count"), int) or not 1 <= m["char_count"] <= 8:
                        self.err(f"{w}.char_count 必须是 1-8 的整数")
                    for k, lo, hi in (("margin_x", 0, 256), ("pad", 0, 32), ("top", 0, 64), ("bottom", 0, 64)):
                        v = m.get(k, 0)
                        if not isinstance(v, int) or not lo <= v <= hi:
                            self.err(f"{w}.{k} 必须是 {lo}-{hi} 的整数")
                    if not is_nonempty_str(m.get("weights_base64")):
                        self.err(f"{w} 缺少 weights_base64")
                    elif len(m["weights_base64"]) > 6_000_000:
                        self.err(f"{w}.weights_base64 过大（总包需 < 1MB 才适合下发）")
                    if str(m.get("type", "linear_char")) != "linear_char":
                        self.err(f"{w}.type 目前只支持 linear_char")

        login = d.get("login")
        if login is not None:
            if not isinstance(login, dict):
                self.err("login 必须是对象")
            else:
                if not isinstance(login.get("steps"), list) or not login["steps"]:
                    self.err("login.steps 必须是非空数组")
                else:
                    self.check_steps(login.get("steps"), "login.steps", require_effect=False)
                if not is_nonempty_str(login.get("success")):
                    self.err("login 缺少 success 表达式")
                attempts = login.get("attempts", 3)
                if not isinstance(attempts, int) or not 1 <= attempts <= 6:
                    self.err("login.attempts 必须是 1-6 的整数")
                for k in ("message", "stop"):
                    if k in login and login[k] is not None and not is_nonempty_str(login[k]):
                        self.err(f"login.{k} 必须是非空表达式字符串")

        self.check_steps(d.get("prepare"), "prepare", require_effect=True)

        caps = d.get("capabilities", [])
        if not isinstance(caps, list):
            self.err("capabilities 必须是数组")
            caps = []
        lib = d.get("library")
        if not caps and lib is None:
            self.err("功能包未声明能力（capabilities 为空且没有 library）")
        seen_ids = set()
        has_timetable = False
        for i, cap in enumerate(caps):
            w = f"capabilities[{i}]"
            if not isinstance(cap, dict):
                self.err(f"{w} 必须是对象")
                continue
            cid = cap.get("id", "")
            if not is_nonempty_str(cid):
                self.err(f"{w} 缺少 id")
            elif cid in seen_ids:
                self.err(f"能力 id 重复：{cid}")
            seen_ids.add(cid)
            kind = cap.get("kind")
            if kind == "timetable":
                has_timetable = True
                self.check_timetable(cap, w)
            elif kind == "records":
                self.check_records(cap, w)
            else:
                self.err(f"{w} 不支持的 kind：{kind!r}（只能是 timetable 或 records）")

        if lib is not None:
            if not isinstance(lib, dict):
                self.err("library 必须是对象")
            else:
                for k in ("school_id", "adapter_id"):
                    if not is_nonempty_str(lib.get(k)):
                        self.err(f"library 缺少 {k}")
        if not has_timetable and lib is None:
            self.err("缺少课表自动更新能力：需要 timetable 能力，或 library 链接已有课表脚本")

        # 校园包必选能力提醒
        if category == "school" and not has_timetable and lib is None:
            self.err("学校包必须提供课表自动更新能力")


def check_index(path: Path, pack_dir: Path, errors, warnings):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as e:
        errors.append(f"{path}: JSON 解析失败：{e}")
        return
    if not isinstance(data, dict):
        errors.append(f"{path}: 顶层必须是对象")
        return
    if data.get("protocol_version", 2) != 2:
        errors.append(f"{path}: protocol_version 必须为 2")
    packs = data.get("packs")
    if not isinstance(packs, list):
        errors.append(f"{path}: 缺少 packs 数组")
        return
    seen = set()
    for i, item in enumerate(packs):
        w = f"{path}: packs[{i}]"
        if not isinstance(item, dict):
            errors.append(f"{w} 必须是对象")
            continue
        pid = item.get("id", "")
        if not isinstance(pid, str) or not ID_RE.match(pid):
            errors.append(f"{w}.id 不合法：{pid!r}")
        if pid in seen:
            errors.append(f"{w}.id 重复：{pid}")
        seen.add(pid)
        expected = f"packs/{pid}.json"
        if item.get("path") != expected:
            errors.append(f"{w}.path 必须为 {expected}，当前 {item.get('path')!r}")
        if not is_nonempty_str(item.get("version")):
            errors.append(f"{w} 缺少 version")
        if not is_nonempty_str(item.get("name")):
            warnings.append(f"{w} 建议填写 name")
        cap_ids = []
        for j, c in enumerate(item.get("capabilities", []) or []):
            cid = c.get("id") if isinstance(c, dict) else None
            if not is_nonempty_str(cid):
                errors.append(f"{w}.capabilities[{j}] 缺少 id")
            elif cid in cap_ids:
                errors.append(f"{w}.capabilities id 重复：{cid}")
            else:
                cap_ids.append(cid)
        pack_file = pack_dir / f"{pid}.json"
        if not pack_file.exists():
            errors.append(f"{w} 指向的文件不存在：{pack_file}")
        else:
            try:
                pd = json.loads(pack_file.read_text(encoding="utf-8"))
                if pd.get("id") != pid:
                    errors.append(f"{w} 的 id 与包内 id（{pd.get('id')!r}）不一致")
                if item.get("version") != pd.get("version"):
                    warnings.append(f"{w}.version={item.get('version')!r} 与包内 version={pd.get('version')!r} 不一致")
            except Exception as e:
                errors.append(f"{w} 对应包 JSON 解析失败：{e}")


def main(argv):
    root = Path(__file__).resolve().parent
    errors, warnings = [], []
    args = [a for a in argv if not a.startswith("--")]
    index_only = "--index-only" in argv

    index_path = root / "index.json"
    pack_dir = root / "packs"
    if args:
        for arg in args:
            p = Path(arg)
            if not p.is_absolute():
                p = Path.cwd() / p
            try:
                data = json.loads(p.read_text(encoding="utf-8"))
            except Exception as e:
                errors.append(f"{p}: JSON 解析失败：{e}")
                continue
            Checker(p, data, errors, warnings).check()
    else:
        if not index_only or index_path.exists():
            if not index_path.exists():
                errors.append(f"缺少 {index_path}")
            else:
                check_index(index_path, pack_dir, errors, warnings)
        if not index_only:
            if not pack_dir.is_dir():
                errors.append(f"缺少 {pack_dir}")
            else:
                for p in sorted(pack_dir.glob("*.json")):
                    try:
                        data = json.loads(p.read_text(encoding="utf-8"))
                    except Exception as e:
                        errors.append(f"{p}: JSON 解析失败：{e}")
                        continue
                    Checker(p, data, errors, warnings).check()
                # 检查 index 是否漏登记 packs/
                if index_path.exists():
                    try:
                        idx = json.loads(index_path.read_text(encoding="utf-8"))
                        ids = {it.get("id") for it in idx.get("packs", []) if isinstance(it, dict)}
                        for p in sorted(pack_dir.glob("*.json")):
                            if p.stem not in ids:
                                warnings.append(f"{p}: 未在 index.json 中登记")
                    except Exception:
                        pass

    for w in warnings:
        print(f"WARN  {w}")
    for e in errors:
        print(f"ERROR {e}")
    if errors:
        print(f"\n校验失败：{len(errors)} 个错误，{len(warnings)} 个提醒")
        return 1
    print(f"校验通过（{len(warnings)} 个提醒）")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))