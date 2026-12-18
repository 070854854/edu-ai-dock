#!/usr/bin/env python3
"""校验校园功能包 JSON（与 NexioSchedule CampusPackParser 的关键约束保持一致）。

表达式校验不再靠静态猜测：本脚本导入 campus_expr.py（客户端 CampusExpr/CampusCrypto
的逐语义镜像，真实可跑），用真实解析器判定语法、用真实求值判定 row.weeks 是否产出列表、
用自由变量分析判定 check 是否引用了本步才算出的 outputs。campus_expr.py 不可修改。

用法：
    python3 validate_pack.py                 # 校验 index.json 与 packs/ 下所有包
    python3 validate_pack.py packs/x.json    # 只校验指定包
    python3 validate_pack.py --index-only    # 只校验 index.json
"""
import base64
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import campus_expr

ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
FIELD_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$")
DEF_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")
METHODS = {"GET", "POST", "PUT", "DELETE"}
CATEGORIES = {"school", "tool"}
ACTIVATIONS = {"linear", "relu", "leaky_relu", "sigmoid", "tanh"}

# 运行时注入的变量（与 CampusPackRuntime stepEnv 一致）：响应体/最终地址/状态码
RUNTIME_VARS = {"body", "finalUrl", "httpStatus"}
# contains(变量, '字面量') 的第二参数字面量（用于 HTML/JS 片段空格敏感提醒）
CONTAINS_LITERAL_RE = re.compile(
    r"""contains\s*\(\s*[^,()]+?\s*,\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")"""
)
_STR_LITERAL_RE = re.compile(r"'([^']*)'|\"([^\"]*)\"")


def html_fragment_literals(expr):
    """挑出 contains 里疑似 HTML/JS 结构片段的字面量（带括号引号或逗号引号相邻），
    这类用字面量匹配易因真实页面空格/换行不同而静默失败，建议改容空格正则。"""
    hits = []
    for m in CONTAINS_LITERAL_RE.finditer(expr):
        lit = m.group(1)[1:-1]
        if re.search(r"\([^)]*[\"']", lit) or re.search(r"[\"']\s*,\s*[\"']", lit):
            hits.append(lit)
    return hits


def is_nonempty_str(v):
    return isinstance(v, str) and v.strip() != ""


class Checker:
    def __init__(self, path: Path, data: dict, errors: list, warnings: list):
        self.path = path
        self.data = data
        self.errors = errors
        self.warnings = warnings
        self.def_names = set()
        self.defs_src = {}
        self.field_keys = set()
        self._html_warned = set()

    def err(self, msg):
        self.errors.append(f"{self.path}: {msg}")

    def warn(self, msg):
        self.warnings.append(f"{self.path}: {msg}")

    def expr(self, value, where):
        if not is_nonempty_str(value):
            return
        # 真实解析器判定语法（与引擎一致：整数字面量、字符串转义、括号配平等）
        try:
            campus_expr.parse(value)
        except campus_expr.ExprError as e:
            self.err(f"{where} 表达式语法错误：{e}")
            return
        for lit in html_fragment_literals(value):
            if lit not in self._html_warned:
                self._html_warned.add(lit)
                self.warn(f"{where} contains 字面量 {lit!r} 疑似 HTML/JS 片段，建议改容空格正则（regexFirst + \\s*），真实页面空格/换行可能不一致")

    def weeks_yields_list(self, expr):
        """用样例 row 真实求值 row.weeks，判断结果是否为列表。
        引擎按 `as? List<*> ?: emptyList` 消费：非列表（如 pick 直接返回字符串）会被静默丢弃。
        weekRanges(pick(...)) 仍产出列表，合法；样例数据不足以求值时不报错。"""
        row = {}
        for a, b in _STR_LITERAL_RE.findall(expr):
            row[a or b] = [1, 2, 3]
        env = {"row": row, "body": "", "finalUrl": "", "httpStatus": 200,
               "week": 1, "page": 1, "pageSize": 100, "maxSections": 12,
               "totalWeeks": 20, "term": "1"}
        env.update({k: "1" for k in self.field_keys})
        try:
            val = campus_expr.eval_expr(expr, env, self.defs_src)
        except Exception:
            return True
        return isinstance(val, list)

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
        self.expr(req.get("url"), f"{where}.request.url")
        method = str(req.get("method", "GET")).strip().upper() or "GET"
        if method not in METHODS:
            self.err(f"{where}.request.method 不支持：{method}")
        for k in ("raw", "binary", "manualRedirect", "acceptHttpError"):
            if k in req and not isinstance(req[k], bool):
                self.err(f"{where}.request.{k} 必须是 true/false")
        if "bodyJson" in req and req["bodyJson"] is not None:
            if not is_nonempty_str(req["bodyJson"]):
                self.err(f"{where}.request.bodyJson 必须是非空字符串表达式")
            else:
                self.expr(req["bodyJson"], f"{where}.request.bodyJson")
                if method == "GET":
                    self.err(f"{where}.request.bodyJson 仅支持非 GET 请求")
                if "json" not in str(req.get("contentType", "")).lower():
                    self.err(f"{where}.request.bodyJson 需要 contentType 含 json")
        for key in ("vars", "body", "headers"):
            val = req.get(key)
            if val is None:
                continue
            if isinstance(val, dict):
                for k, v in val.items():
                    if not isinstance(v, str):
                        self.err(f"{where}.request.{key}.{k} 必须是表达式字符串")
                    else:
                        self.expr(v, f"{where}.request.{key}.{k}")
            elif isinstance(val, list):
                for i, pair in enumerate(val):
                    if not (isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str) and isinstance(pair[1], str)):
                        self.err(f"{where}.request.{key}[{i}] 必须是 [\"名\", \"表达式\"]")
                    else:
                        self.expr(pair[1], f"{where}.request.{key}[{i}][1]")
            else:
                self.err(f"{where}.request.{key} 必须是对象或数组")

    def check_steps(self, steps, where, require_effect):
        if steps is None:
            return
        if not isinstance(steps, list):
            self.err(f"{where} 必须是数组")
            return
        # 逐步累积可用变量：字段 + defs + 运行时变量 + 前序步骤 outputs
        avail = set(self.field_keys) | set(self.def_names) | set(RUNTIME_VARS)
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
                    if ok:
                        for k, v in outputs.items():
                            self.expr(v, f"{w}.outputs.{k}")
                elif isinstance(outputs, list):
                    ok = all(isinstance(p, list) and len(p) == 2 and all(isinstance(x, str) for x in p) for p in outputs)
                    if ok:
                        for i, p in enumerate(outputs):
                            self.expr(p[1], f"{w}.outputs[{i}][1]")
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
                elif k in step:
                    self.expr(step[k], f"{w}.{k}")
            # check 先于本步 outputs 求值：仅当某变量「只」由本步 outputs 产出、
            # 且不是字段/defs/前序 outputs/运行时变量时，才是真错误（自由变量分析，排除 lambda/let 绑定）。
            out_names = set()
            if isinstance(outputs, dict):
                out_names = {k for k in outputs if isinstance(k, str)}
            elif isinstance(outputs, list):
                for p in outputs:
                    if isinstance(p, list) and len(p) == 2 and isinstance(p[0], str):
                        out_names.add(p[0])
            chk = step.get("check")
            if is_nonempty_str(chk) and out_names:
                try:
                    free = campus_expr.free_variables(chk)
                except campus_expr.ExprError:
                    free = set()
                for name in sorted((free & out_names) - avail):
                    self.err(f"{w}.check 引用了本步 outputs 变量 {name}：check 先于 outputs 求值，此时取不到该值")
            avail |= out_names

    def check_timetable(self, cap, where):
        self.check_request(cap.get("request"), where)
        if "startDate" in cap and not is_nonempty_str(cap.get("startDate")):
            self.err(f"{where}.startDate 必须是非空表达式字符串（可选，输出 YYYY-MM-DD）")
        if "timeSlots" in cap and not is_nonempty_str(cap.get("timeSlots")):
            self.err(f"{where}.timeSlots 必须是非空表达式字符串（可选，输出作息时间列表）")
        for k in ("term", "maxSections"):
            self.req_expr(cap, k, where)
        if "totalWeeks" in cap and not is_nonempty_str(cap.get("totalWeeks")):
            self.err(f"{where}.totalWeeks 必须是非空表达式字符串（可选，once 模式省略时按课程周次推断）")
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
        for k in ("totalWeeks", "term", "maxSections", "weekNumber", "startDate", "timeSlots", "rows"):
            self.expr(cap.get(k), f"{where}.{k}")
        for k in ("name", "code", "group", "teacher", "room", "note", "day", "weeks", "sections"):
            if isinstance(row, dict):
                self.expr(row.get(k), f"{where}.row.{k}")
        weeks_expr = row.get("weeks")
        if is_nonempty_str(weeks_expr) and not self.weeks_yields_list(weeks_expr):
            self.err(f"{where}.row.weeks 真实求值结果不是列表（引擎按 List 消费，非列表会静默丢弃课程）；"
                     f"如取周次文本请用 weekRanges(pick(row,[...]))，取列表字段直接 row['weeks']，不要用 pick 直接返回字符串")
        if has_rows and not is_nonempty_str(row.get("day")):
            self.err(f"{where} 平铺模式（rows）需要 row.day")
        if once:
            if not has_rows or not is_nonempty_str(row.get("weeks")):
                self.err(f"{where} once 模式需要 rows 与 row.weeks")
        elif not is_nonempty_str(cap.get("totalWeeks")):
            self.err(f"{where} 非 once 模式需要 totalWeeks")
        if is_nonempty_str(cap.get("weekNumber")):
            pass
        # 表达式之外的约束：属性类型
        for k in ("once", "probe", "mergeAdjacent"):
            if k in cap and not isinstance(cap[k], bool):
                self.err(f"{where}.{k} 必须是 true/false")
        if "fallback" in cap and cap["fallback"] is not None:
            fb = cap["fallback"]
            if not isinstance(fb, dict):
                self.err(f"{where}.fallback 必须是对象")
            else:
                if not once:
                    self.err(f"{where}.fallback 仅支持 once 模式（非 once 模式按周查询，不需要空结果回退）")
                if not is_nonempty_str(fb.get("candidates")):
                    self.err(f"{where}.fallback 缺少 candidates 表达式（返回候选学期变量对象列表）")
                else:
                    self.expr(fb["candidates"], f"{where}.fallback.candidates")
                max_tries = fb.get("maxTries", 4)
                if isinstance(max_tries, bool) or not isinstance(max_tries, int) or not 1 <= max_tries <= 12:
                    self.err(f"{where}.fallback.maxTries 必须是 1-12 的整数")

    def check_records(self, cap, where):
        self.check_request(cap.get("request"), where)
        self.req_expr(cap, "rows", where)
        self.expr(cap.get("rows"), f"{where}.rows")
        row_title = cap.get("rowTitle") or cap.get("title")
        if not is_nonempty_str(row_title):
            self.err(f"{where} 缺少 rowTitle 表达式")
        else:
            self.expr(row_title, f"{where}.rowTitle")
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
                else:
                    self.expr(col["expr"], f"{where}.columns[{i}].expr")
                if "key" in col and not isinstance(col["key"], str):
                    self.err(f"{where}.columns[{i}].key 必须是字符串")
        if "pagination" in cap and cap["pagination"] is not None:
            pg = cap["pagination"]
            if not isinstance(pg, dict):
                self.err(f"{where}.pagination 必须是对象")
            else:
                size = pg.get("size", 100)
                if isinstance(size, bool) or not isinstance(size, int) or not 1 <= size <= 500:
                    self.err(f"{where}.pagination.size 必须是 1-500 的整数")
                max_pages = pg.get("maxPages", 20)
                if isinstance(max_pages, bool) or not isinstance(max_pages, int) or not 1 <= max_pages <= 100:
                    self.err(f"{where}.pagination.maxPages 必须是 1-100 的整数")
                if "total" in pg and pg["total"] is not None:
                    if not is_nonempty_str(pg["total"]):
                        self.err(f"{where}.pagination.total 必须是非空表达式字符串")
                    else:
                        self.expr(pg["total"], f"{where}.pagination.total")
        self.check_steps(cap.get("prepare"), f"{where}.prepare", require_effect=True)
        for k in ("check", "message"):
            if k in cap and cap[k] is not None and not is_nonempty_str(cap[k]):
                self.err(f"{where}.{k} 必须是非空表达式字符串")
            elif k in cap:
                self.expr(cap[k], f"{where}.{k}")

    def check_cnn_captcha_model(self, where, m):
        """校验 `cnn_char` 模型结构，按与客户端 CampusCaptcha.kt 相同的尺寸推导核对权重数量。"""
        alphabet = m.get("alphabet") if isinstance(m.get("alphabet"), str) else ""
        char_count = m.get("char_count") if isinstance(m.get("char_count"), int) else 0
        split_slots = m.get("split_slots", False)
        if not isinstance(split_slots, bool):
            self.err(f"{where}.split_slots 必须是布尔值")
            split_slots = False
        input_w = m.get("input_width")
        input_h = m.get("input_height")
        if not isinstance(input_w, int) or not 8 <= input_w <= 512:
            self.err(f"{where}.input_width 必须是 8-512 的整数")
        if not isinstance(input_h, int) or not 8 <= input_h <= 512:
            self.err(f"{where}.input_height 必须是 8-512 的整数")
        layers = m.get("layers")
        if not isinstance(layers, list) or not layers:
            self.err(f"{where} 缺少 layers")
            return
        if len(layers) > 32:
            self.err(f"{where}.layers 不能超过 32 层")
            return
        if not isinstance(input_w, int) or not isinstance(input_h, int):
            return
        if input_w * input_h > 4_000_000:
            self.err(f"{where} 的输入尺寸过大")
            return
        channels, height, width = 1, input_h, input_w
        flattened, vector_size, output_size = False, 0, 0
        expected_floats = 0
        ok = True
        for i, layer in enumerate(layers):
            lw = f"{where}.layers[{i}]"
            if not isinstance(layer, dict):
                self.err(f"{lw} 必须是对象")
                ok = False
                continue
            op = str(layer.get("op", "")).strip().lower()
            if op == "conv":
                if flattened:
                    self.err(f"{lw} 卷积分层不能出现在 flatten 之后")
                    ok = False
                out_ch = layer.get("out_channels")
                kernel = layer.get("kernel")
                stride = layer.get("stride", 1)
                padding = layer.get("padding", 0)
                activation = str(layer.get("activation", "linear")).strip().lower() or "linear"
                if not isinstance(out_ch, int) or not 1 <= out_ch <= 256:
                    self.err(f"{lw}.out_channels 必须是 1-256 的整数")
                    ok = False
                if not isinstance(kernel, int) or not 1 <= kernel <= 7:
                    self.err(f"{lw}.kernel 必须是 1-7 的整数")
                    ok = False
                if not isinstance(stride, int) or not 1 <= stride <= 4 or not isinstance(padding, int) or not 0 <= padding <= 4:
                    self.err(f"{lw}.stride/padding 不合法")
                    ok = False
                if activation not in ACTIVATIONS:
                    self.err(f"{lw}.activation 不支持：{activation}")
                    ok = False
                if not ok:
                    return
                out_h = (height + 2 * padding - kernel) // stride + 1
                out_w = (width + 2 * padding - kernel) // stride + 1
                if out_h <= 0 or out_w <= 0:
                    self.err(f"{lw} 输出尺寸无效")
                    return
                expected_floats += out_ch * (channels * kernel * kernel + 1)
                channels, height, width = out_ch, out_h, out_w
            elif op in ("maxpool", "avgpool"):
                if flattened:
                    self.err(f"{lw} 池化层不能出现在 flatten 之后")
                    return
                size = layer.get("size")
                stride = layer.get("stride", 0)
                if isinstance(stride, int) and stride == 0:
                    stride = size
                if not isinstance(size, int) or not 1 <= size <= 4 or not isinstance(stride, int) or not 1 <= stride <= 4:
                    self.err(f"{lw}.size/stride 不合法")
                    return
                out_h = (height - size) // stride + 1
                out_w = (width - size) // stride + 1
                if out_h <= 0 or out_w <= 0:
                    self.err(f"{lw} 输出尺寸无效")
                    return
                height, width = out_h, out_w
            elif op == "global_pool":
                if flattened:
                    self.err(f"{lw} global_pool 不能出现在 flatten 之后")
                    return
                mode = str(layer.get("mode", "avg")).strip().lower() or "avg"
                if mode not in ("avg", "max"):
                    self.err(f"{lw}.mode 仅支持 avg / max")
                    return
                height, width = 1, 1
            elif op == "dropout":
                pass
            elif op == "flatten":
                if flattened:
                    self.err(f"{where} 重复 flatten")
                    return
                flattened = True
                vector_size = channels * height * width
            elif op == "dense":
                if not flattened:
                    self.err(f"{lw} dense 层前必须 flatten")
                    return
                out_size = layer.get("out_size")
                activation = str(layer.get("activation", "linear")).strip().lower() or "linear"
                if not isinstance(out_size, int) or not 1 <= out_size <= 1024:
                    self.err(f"{lw}.out_size 必须是 1-1024 的整数")
                    return
                if activation not in ACTIVATIONS:
                    self.err(f"{lw}.activation 不支持：{activation}")
                    return
                in_size = output_size if output_size > 0 else vector_size
                expected_floats += out_size * (in_size + 1)
                output_size = out_size
            else:
                self.err(f"{lw} 不支持的 op：{op or '空'}")
                return
        if not flattened:
            self.err(f"{where} 缺少 flatten 层")
            return
        expected_output = len(alphabet) if split_slots else char_count * len(alphabet)
        if output_size != expected_output:
            mode = "alphabet.length（split_slots 模式）" if split_slots else "char_count × alphabet.length"
            self.err(f"{where} 的输出维度不是 {mode}（期望 {expected_output}，实际 {output_size}）")
        raw = m.get("weights_base64")
        if not is_nonempty_str(raw):
            return
        try:
            data = base64.b64decode(raw, validate=True)
        except Exception:
            self.err(f"{where}.weights_base64 不是合法 base64")
            return
        dtype = str(m.get("weights_dtype", "float32")).strip().lower() or "float32"
        element_size = 2 if dtype == "float16" else 4
        if len(data) % element_size != 0:
            self.err(f"{where}.weights_base64 字节数不是 {element_size} 的倍数")
            return
        if len(data) > 4 * 1024 * 1024:
            self.err(f"{where}.weights_base64 超过 4MB")
            return
        actual = len(data) // element_size
        if actual != expected_floats:
            self.err(f"{where}.weights_base64 权重数量不匹配：期望 {expected_floats}，实际 {actual}")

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
                if isinstance(key, str) and FIELD_KEY_RE.match(key):
                    self.field_keys.add(key)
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
                self.def_names = {k for k in defs if isinstance(k, str) and DEF_NAME_RE.match(k)}
                for k, v in defs.items():
                    if not DEF_NAME_RE.match(k):
                        self.warn(f"defs 名称不合法会被忽略：{k}")
                    if not isinstance(v, str) or not v.strip():
                        self.err(f"defs.{k} 必须是非空表达式字符串")
                    else:
                        self.expr(v, f"defs.{k}")
                        if DEF_NAME_RE.match(k):
                            self.defs_src[k] = v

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
                    preprocess = m.get("preprocess")
                    if preprocess is not None:
                        if not isinstance(preprocess, dict):
                            self.err(f"{w}.preprocess 必须是对象")
                        else:
                            for key in ("invert", "auto_contrast"):
                                if key in preprocess and not isinstance(preprocess[key], bool):
                                    self.err(f"{w}.preprocess.{key} 必须是布尔值")
                            if "threshold" in preprocess:
                                th = preprocess["threshold"]
                                if not (th == "otsu" or (isinstance(th, int) and not isinstance(th, bool) and 0 <= th <= 255)):
                                    self.err(f"{w}.preprocess.threshold 仅支持 0-255 或 otsu")
                    model_type = str(m.get("type", "linear_char")).strip() or "linear_char"
                    if model_type == "linear_char":
                        for k, lo, hi in (("margin_x", 0, 256), ("pad", 0, 32), ("top", 0, 64), ("bottom", 0, 64)):
                            v = m.get(k, 0)
                            if not isinstance(v, int) or not lo <= v <= hi:
                                self.err(f"{w}.{k} 必须是 {lo}-{hi} 的整数")
                    elif model_type == "cnn_char":
                        self.check_cnn_captcha_model(w, m)
                    else:
                        self.err(f"{w}.type 不支持：{model_type}（支持 linear_char / cnn_char）")
                    weights_dtype = str(m.get("weights_dtype", "float32")).strip().lower() or "float32"
                    if weights_dtype not in ("float32", "float16"):
                        self.err(f"{w}.weights_dtype 仅支持 float32 / float16")
                    if not is_nonempty_str(m.get("weights_base64")):
                        self.err(f"{w} 缺少 weights_base64")
                    elif len(m["weights_base64"]) > 6_000_000:
                        self.err(f"{w}.weights_base64 过大（总包需 < 1MB 才适合下发）")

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
                else:
                    self.expr(login["success"], "login.success")
                attempts = login.get("attempts", 3)
                if not isinstance(attempts, int) or not 1 <= attempts <= 6:
                    self.err("login.attempts 必须是 1-6 的整数")
                for k in ("message", "stop", "sessionExpired"):
                    if k in login and login[k] is not None and not is_nonempty_str(login[k]):
                        self.err(f"login.{k} 必须是非空表达式字符串")
                    elif k in login:
                        self.expr(login[k], f"login.{k}")
                if "sessionTtlMinutes" in login:
                    ttl = login["sessionTtlMinutes"]
                    if isinstance(ttl, bool) or not isinstance(ttl, int) or not 1 <= ttl <= 120:
                        self.err("login.sessionTtlMinutes 必须是 1-120 的整数（分钟）")

        self.check_steps(d.get("prepare"), "prepare", require_effect=True)

        if "library" in d:
            self.err("已不支持 library：请删除该字段并改用 timetable 能力纯 HTTP 实现课表同步")
        caps = d.get("capabilities", [])
        if not isinstance(caps, list):
            self.err("capabilities 必须是数组")
            caps = []
        if not caps:
            self.err("功能包未声明能力（capabilities 不能为空）")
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

        if not has_timetable:
            self.err("缺少课表自动更新能力：必须声明 timetable 能力（纯 HTTP 直连）")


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