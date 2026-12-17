// 广州应用科技学院（强智 jsxsd）整学期课表适配
(async function main() {
  const BP = typeof shiguangBridgePromise === 'undefined' ? null : await shiguangBridgePromise;
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  // 同步桥只用来提示与结束任务，必须判空
  function toast(msg) {
    if (!BD || typeof BD.showToast !== 'function') return;
    try { BD.showToast(msg); } catch (e) {}
  }

  async function alert(title, content, confirmText) {
    if (!BP || typeof BP.showAlert !== 'function') return true;
    return (await BP.showAlert(title, content, confirmText || '确定')) !== false;
  }

  // 只有一个选项时直接采用，不再弹选择框
  async function select(title, labels, def) {
    if (!labels.length) throw new Error('未找到可选项：' + title);
    if (labels.length === 1) return 0;
    if (!BP || typeof BP.showSingleSelection !== 'function') throw new Error('桥未就绪，请重试');
    const picked = await BP.showSingleSelection(title, JSON.stringify(labels), def);
    if (picked === null || picked === undefined) return null;
    const n = Number(picked);
    if (!isFinite(n) || n < 0) return null;
    return n < labels.length ? n : def;
  }

  // 保存失败一律抛错，避免误报导入成功
  function ensure(result, label) {
    if (result === false || result === 'false' || result === null) throw new Error(label + '失败');
  }

  async function saveCourses(courses) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.saveImportedCourses(JSON.stringify(courses)), '课程保存');
  }

  async function saveSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') return;
    ensure(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息保存');
  }

  function finish() {
    if (!BD || typeof BD.notifyTaskCompletion !== 'function') return;
    try { BD.notifyTaskCompletion(); } catch (e) {}
  }

  const KB_PATH = location.origin + '/gzasc_jsxsd/xskb/xskb_list.do';

  // 中文节名转小节序号：一二 -> [1,2]；九十十一 -> [9,10,11]
  function cnToInts(str) {
    const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const out = [];
    let i = 0;
    while (i < str.length) {
      const c = str[i];
      if (c === '十') {
        if (i + 1 < str.length && map[str[i + 1]] !== undefined) { out.push(10 + map[str[i + 1]]); i += 2; }
        else { out.push(10); i += 1; }
        continue;
      }
      if (map[c] !== undefined) { out.push(map[c]); i += 1; continue; }
      i += 1;
    }
    return out;
  }

  function toMin(t) { const p = t.split(':').map(Number); return p[0] * 60 + p[1]; }
  function fmtMin(m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }

  // 展开 "4-16,18" 为周次数组，支持单双周
  function expandWeeks(ws, oddOnly, evenOnly) {
    const out = [];
    String(ws).split(/[,，、]/).forEach(function (part) {
      const seg = part.trim();
      if (!seg) return;
      const m = seg.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        let a = +m[1];
        let b = +m[2];
        if (b < a) { const t = a; a = b; b = t; }
        for (let w = a; w <= b; w++) out.push(w);
      } else if (/^\d+$/.test(seg)) {
        out.push(+seg);
      }
    });
    let arr = Array.from(new Set(out)).filter(function (w) { return w >= 1 && w <= 30; });
    if (oddOnly) arr = arr.filter(function (w) { return w % 2 === 1; });
    if (evenOnly) arr = arr.filter(function (w) { return w % 2 === 0; });
    return arr.sort(function (a, b) { return a - b; });
  }

  // 学期下拉框在课表查询页里
  async function fetchAcademicOptions() {
    const resp = await fetch(KB_PATH, { credentials: 'same-origin' });
    if (!resp.ok) throw new Error('课表查询页请求失败（HTTP ' + resp.status + '），请重新登录教务系统');
    const doc = new DOMParser().parseFromString(await resp.text(), 'text/html');
    const sel = doc.querySelector('#xnxq01id');
    if (!sel) throw new Error('未找到学年学期选择器 #xnxq01id，可能登录已失效');
    const opts = Array.prototype.slice.call(sel.options);
    let def = -1;
    for (let i = 0; i < opts.length; i++) {
      if (opts[i].selected) { def = i; break; }
    }
    if (def < 0) def = 0;
    const kbSel = doc.querySelector('#kbjcmsid');
    return {
      labels: opts.map(function (o) { return (o.textContent || '').trim(); }),
      values: opts.map(function (o) { return o.value; }),
      def: def,
      kbjcmsid: kbSel && kbSel.value ? kbSel.value : ''
    };
  }

  async function chooseSemester() {
    const info = await fetchAcademicOptions();
    if (!info.labels.length) throw new Error('学年学期列表为空');
    const idx = await select('选择学年学期', info.labels, info.def);
    if (idx === null) return null;
    if (!info.values[idx]) throw new Error('学年学期选择无效');
    return { value: info.values[idx], kbjcmsid: info.kbjcmsid, label: info.labels[idx] };
  }

  async function fetchKb(sem) {
    const form = new URLSearchParams();
    form.set('jx0404id', '');
    form.set('cj0701id', '');
    form.set('zc', ''); // 空 = 全部周次
    form.set('demo', '');
    form.set('xnxq01id', sem.value);
    form.set('sfFD', '1');
    form.set('kbjcmsid', sem.kbjcmsid || '');
    const resp = await fetch(KB_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: form.toString()
    });
    if (!resp.ok) throw new Error('课表数据请求失败（HTTP ' + resp.status + '）');
    return await resp.text();
  }

  // 课表与作息在同一份整学期 HTML 里
  function parseKb(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const table = doc.querySelector('#kbtable');
    if (!table) throw new Error('未找到学期理论课表表格 #kbtable');
    const courses = [];
    const slots = [];
    Array.prototype.slice.call(table.querySelectorAll('tr')).forEach(function (row) {
      const th = row.querySelector('th');
      if (!th) return;
      const thText = th.textContent.replace(/\s+/g, ' ').trim();
      const tm = thText.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
      if (!tm) return; // 表头行 / 备注行
      // 页面给的是大节起止时间，按所含小节均分得到每节时间
      const jie = thText.match(/([一二三四五六七八九十]+)节/);
      const secs = jie ? cnToInts(jie[1]) : [];
      if (secs.length) {
        const a = toMin(tm[1]);
        const b = toMin(tm[2]);
        secs.forEach(function (sec, i) {
          if (sec < 1 || sec > 20) return;
          slots.push({
            number: sec,
            startTime: fmtMin(a + Math.round((b - a) * i / secs.length)),
            endTime: fmtMin(a + Math.round((b - a) * (i + 1) / secs.length))
          });
        });
      }
      Array.prototype.slice.call(row.querySelectorAll('td')).forEach(function (td, dayIdx) {
        const day = dayIdx + 1;
        if (day > 7) return;
        Array.prototype.slice.call(td.querySelectorAll('[class="kbcontent"]')).forEach(function (dv) {
          dv.innerHTML.split(/-{5,}/).forEach(function (chunk) {
            if (!chunk || !chunk.replace(/<[^>]*>/g, '').replace(/[\s\u00a0-]/g, '')) return;
            const tmp = doc.createElement('div');
            tmp.innerHTML = chunk;
            // 课程名是第一个文本节点
            let name = '';
            for (const node of tmp.childNodes) {
              if (node.nodeType === 3 && node.textContent.replace(/\u00a0/g, '').trim()) {
                name = node.textContent.replace(/\u00a0/g, '').trim();
                break;
              }
            }
            let teacher = '';
            let weekStr = '';
            let position = '';
            Array.prototype.slice.call(tmp.querySelectorAll('font')).forEach(function (f) {
              const t = (f.getAttribute('title') || '').trim();
              if (t.indexOf('老师') >= 0) teacher = f.textContent.trim();
              else if (t.indexOf('周次') >= 0) weekStr = f.textContent.trim();
              else if (t.indexOf('教室') >= 0) position = f.textContent.trim();
            });
            if (!name) return;
            const secMatch = weekStr.match(/\[([\d\-]+)节\]/);
            if (!secMatch) return;
            const nums = (secMatch[1].match(/\d+/g) || []).map(Number);
            if (!nums.length) return;
            const startSection = Math.min.apply(null, nums);
            const endSection = Math.max.apply(null, nums);
            const oddOnly = /单周|单\(周\)/.test(weekStr);
            const evenOnly = /双周|双\(周\)/.test(weekStr);
            const wsPart = weekStr.replace(/\[[^\]]*\]/g, '').replace(/\(周\)|（周）/g, '');
            const weeks = expandWeeks(wsPart, oddOnly, evenOnly);
            if (!weeks.length) return;
            courses.push({
              name: name,
              position: position,
              teacher: teacher,
              day: day,
              startSection: startSection,
              endSection: endSection,
              weeks: weeks
            });
          });
        });
      });
    });
    return { courses: courses, slots: slots };
  }

  function normalizeCourses(list) {
    const valid = [];
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (c) {
      if (!c || !c.name || !(c.day >= 1 && c.day <= 7) ||
          !(c.startSection >= 1 && c.startSection <= 20) ||
          !(c.endSection >= c.startSection && c.endSection <= 20) ||
          !c.weeks || !c.weeks.length) { bad++; return; }
      valid.push({
        name: c.name,
        position: c.position || '',
        teacher: c.teacher || '',
        day: c.day,
        startSection: c.startSection,
        endSection: c.endSection,
        weeks: c.weeks.slice()
      });
    });
    const idKey = function (c) { return [c.name, c.teacher, c.position, c.day].join('\u0001'); };
    const weekKey = function (c) { return c.weeks.slice().sort(function (a, b) { return a - b; }).join(','); };
    // 阶段一：同课同周次且节次连续 -> 合并
    let arr = valid;
    let changed = true;
    while (changed) {
      changed = false;
      const out = [];
      arr.forEach(function (c) {
        let done = false;
        for (let i = 0; i < out.length; i++) {
          const o = out[i];
          if (idKey(o) === idKey(c) && weekKey(o) === weekKey(c)) {
            if (o.endSection + 1 === c.startSection) { o.endSection = c.endSection; done = true; changed = true; break; }
            if (c.endSection + 1 === o.startSection) { o.startSection = c.startSection; done = true; changed = true; break; }
          }
        }
        if (!done) {
          out.push({
            name: c.name, teacher: c.teacher, position: c.position, day: c.day,
            startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice()
          });
        }
      });
      arr = out;
    }
    // 阶段二：同课同节次 -> 周次并集
    const map = new Map();
    arr.forEach(function (c) {
      const k = idKey(c) + '\u0002' + c.startSection + '-' + c.endSection;
      if (!map.has(k)) {
        map.set(k, {
          name: c.name, teacher: c.teacher, position: c.position, day: c.day,
          startSection: c.startSection, endSection: c.endSection, weeks: []
        });
      }
      const m = map.get(k);
      m.weeks = Array.from(new Set(m.weeks.concat(c.weeks))).sort(function (a, b) { return a - b; });
    });
    const courses = Array.from(map.values()).sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: courses, bad: bad };
  }

  async function runImportFlow() {
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const parsed = parseKb(await fetchKb(sem));
    const result = normalizeCourses(parsed.courses);
    if (!result.courses.length) {
      throw new Error('该学期未解析到课程（原始 ' + parsed.courses.length + ' 条，异常 ' + result.bad + ' 条）');
    }

    let tip = '学期：' + sem.label + '\n课程：' + result.courses.length + ' 条';
    if (result.bad) tip += '\n跳过：' + result.bad + ' 条信息不全';
    if (parsed.slots.length) tip += '\n作息：' + parsed.slots.length + ' 节';
    const ok = await alert('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(result.courses);
    if (parsed.slots.length) await saveSlots(parsed.slots);

    toast('已导入 ' + result.courses.length + ' 条课程' +
      (result.bad ? '，跳过 ' + result.bad + ' 条异常' : '') +
      (parsed.slots.length ? '，作息 ' + parsed.slots.length + ' 节' : ''));
    finish();
  }

  try {
    await runImportFlow();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    await alert('导入失败', msg, '知道了');
    toast('导入失败：' + msg);
  }
})();
