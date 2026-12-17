// 佛山职业技术学院（jwgl.fspt.edu.cn 强智 jsxsd）课表适配脚本
(async function main() {
  const BP = typeof shiguangBridgePromise !== 'undefined' ? await shiguangBridgePromise : null;
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  function toast(msg) {
    if (BD && typeof BD.showToast === 'function') {
      try { BD.showToast(msg); } catch (e) {}
    }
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
    if (picked === null || picked === undefined || picked === -1) return null;
    const n = Number(picked);
    if (!isFinite(n) || n < 0 || n >= labels.length) return null;
    return n;
  }

  async function save(kind, payload, label) {
    if (!BP || typeof BP[kind] !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP[kind](JSON.stringify(payload));
    if (ok === false || ok === 'false' || ok === null) throw new Error(label + '保存失败');
  }

  function finish() {
    if (BD && typeof BD.notifyTaskCompletion === 'function') {
      try { BD.notifyTaskCompletion(); } catch (e) {}
    }
  }

  const LIST_URL = location.origin + '/jsxsd/xskb/xskb_list.do';

  // 周次文本如 6-9,12-17周 / 10周 / 6,8-9周
  function expandWeeks(text) {
    const set = new Set();
    if (!text) return [];
    const s = String(text).replace(/周/g, '').replace(/[（(][^)）]*[)）]/g, '');
    s.split(/[,，、]/).forEach(function (seg) {
      const re = /(\d{1,2})(?:\s*[-~—至]\s*(\d{1,2}))?/g;
      let m;
      while ((m = re.exec(seg)) !== null) {
        let a = parseInt(m[1], 10);
        let b = m[2] ? parseInt(m[2], 10) : a;
        if (b < a) { const t = a; a = b; b = t; }
        for (let w = Math.max(1, a); w <= b && w <= 30; w++) set.add(w);
      }
    });
    return Array.from(set).sort(function (a, b) { return a - b; });
  }

  // 单元格详细版：名称 + 教师 + 周次 + 教室[节次]节，多门课用长横线分隔
  function parseCell(div, defS, defE) {
    const html = div.innerHTML || '';
    const out = [];
    html.split(/-{20,}/).forEach(function (part) {
      const tm = part.match(/title=['"]老师['"]>([^<]*)</);
      const wm = part.match(/title=['"]周次\(节次\)['"]>([^<]*)</);
      const rm = part.match(/title=['"]教室['"]>([^<]*)</);
      if (!tm && !wm && !rm) return;
      const clean = part.replace(/^\s*(?:<br\s*\/?>\s*)+/i, '');
      const nm = clean.match(/^\s*([\s\S]*?)\s*<br\s*\/?>/i);
      const name = (nm ? nm[1] : '').replace(/&nbsp;/g, ' ').replace(/<[^>]*>/g, '').trim();
      const weeks = expandWeeks(wm ? wm[1] : '');
      const room = rm ? rm[1].trim() : '';
      const sm = room.match(/\[(\d+)\s*-\s*(\d+)\]/);
      let startSection = defS;
      let endSection = defE;
      let position = room;
      if (sm) {
        startSection = parseInt(sm[1], 10);
        endSection = parseInt(sm[2], 10);
        position = room.replace(/\[\d+\s*-\s*\d+\]\s*节?/, '').trim();
      }
      if (!name || !weeks.length || !(startSection >= 1) || !(endSection >= startSection) || endSection > 20) return;
      out.push({
        name: name,
        position: position,
        teacher: tm ? tm[1].trim() : '',
        startSection: startSection,
        endSection: endSection,
        weeks: weeks
      });
    });
    return out;
  }

  async function fetchAcademicOptions() {
    const res = await fetch(LIST_URL, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('课表页读取失败（HTTP ' + res.status + '），请重新登录教务系统');
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const sel = doc.querySelector('select#xnxq01id');
    if (!sel) throw new Error('未找到学年学期下拉框（xnxq01id），请确认已登录教务系统');
    const opts = [];
    let def = 0;
    Array.prototype.forEach.call(sel.querySelectorAll('option'), function (o) {
      const value = (o.value || '').trim();
      if (!value) return;
      if (o.selected || o.hasAttribute('selected')) def = opts.length;
      opts.push({ value: value, text: (o.textContent || '').trim() || value });
    });
    if (!opts.length) throw new Error('学年学期选项为空');
    return { opts: opts, def: def };
  }

  async function fetchCourses(code) {
    const body = new URLSearchParams();
    body.set('cj0701id', '');
    body.set('zc', '');
    body.set('demo', '');
    body.set('xnxq01id', code);
    body.set('sfFD', '1');
    const res = await fetch(LIST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: body.toString(),
      credentials: 'same-origin'
    });
    if (!res.ok) throw new Error('课表接口请求失败（HTTP ' + res.status + '）');
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');

    // 确认学期切换生效，避免拿旧课表当新学期
    const cur = doc.querySelector('select#xnxq01id option[selected]');
    if (cur && cur.value && cur.value !== code) {
      throw new Error('学期切换未生效，接口返回的仍是 ' + cur.value);
    }

    let table = null;
    Array.prototype.some.call(doc.querySelectorAll('table'), function (t) {
      if ((t.innerHTML || '').indexOf('kbcontent') >= 0) { table = t; return true; }
      return false;
    });
    if (!table) throw new Error('课表页面未返回课程表格，可能登录已失效');

    const sectionMap = { '一': [1, 2], '二': [3, 4], '三': [5, 6], '四': [7, 8], '五': [9, 10], '六': [11, 12] };
    const out = [];
    Array.prototype.forEach.call(table.querySelectorAll('tr'), function (tr) {
      const tds = Array.prototype.filter.call(tr.children, function (el) { return el.tagName === 'TD'; });
      if (tds.length !== 7) return;
      let defS = 0;
      let defE = 0;
      const th = tr.querySelector('th');
      if (th) {
        const m = (th.textContent || '').trim().match(/第([一二三四五六])大节/);
        if (m && sectionMap[m[1]]) { defS = sectionMap[m[1]][0]; defE = sectionMap[m[1]][1]; }
      }
      for (let d = 0; d < 7; d++) {
        const div = tds[d].querySelector('div.kbcontent');
        if (!div) continue;
        parseCell(div, defS, defE).forEach(function (c) {
          out.push({
            name: c.name, position: c.position, teacher: c.teacher,
            day: d + 1, startSection: c.startSection, endSection: c.endSection, weeks: c.weeks
          });
        });
      }
    });
    return out;
  }

  function normalizeCourses(list) {
    const valid = [];
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (c) {
      if (!c) { bad++; return; }
      const name = String(c.name || '').trim();
      const day = parseInt(c.day, 10);
      const start = parseInt(c.startSection, 10);
      const end = parseInt(c.endSection, 10);
      const weeks = Array.from(new Set((Array.isArray(c.weeks) ? c.weeks : []).map(Number).filter(function (w) {
        return Number.isInteger(w) && w >= 1 && w <= 30;
      }))).sort(function (a, b) { return a - b; });
      if (!name || !(day >= 1 && day <= 7) || !(start >= 1) || !(end >= start) || end > 20 || !weeks.length) {
        bad++;
        return;
      }
      valid.push({
        name: name,
        position: String(c.position || '').trim(),
        teacher: String(c.teacher || '').trim(),
        day: day,
        startSection: start,
        endSection: end,
        weeks: weeks
      });
    });

    const baseKey = function (c) { return [c.name, c.teacher, c.position, c.day].join('\u0001'); };

    // 同一门课同周次且节次连续 → 合并节次
    let arr = valid.slice();
    let changed = true;
    while (changed) {
      changed = false;
      outer:
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const a = arr[i];
          const b = arr[j];
          if (baseKey(a) !== baseKey(b)) continue;
          if (a.weeks.join(',') !== b.weeks.join(',')) continue;
          if (a.endSection + 1 === b.startSection || b.endSection + 1 === a.startSection) {
            arr[i] = Object.assign({}, a, {
              startSection: Math.min(a.startSection, b.startSection),
              endSection: Math.max(a.endSection, b.endSection)
            });
            arr.splice(j, 1);
            changed = true;
            break outer;
          }
        }
      }
    }

    // 同一门课同节次 → 周次取并集
    const map = new Map();
    arr.forEach(function (c) {
      const k = baseKey(c) + '\u0001' + c.startSection + '-' + c.endSection;
      if (map.has(k)) {
        const m = map.get(k);
        m.weeks = Array.from(new Set(m.weeks.concat(c.weeks))).sort(function (a, b) { return a - b; });
      } else {
        map.set(k, Object.assign({}, c, { weeks: c.weeks.slice() }));
      }
    });

    const out = Array.from(map.values());
    out.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: out, bad: bad };
  }

  async function runImportFlow() {
    const ac = await fetchAcademicOptions();
    const idx = await select('选择学年学期', ac.opts.map(function (o) { return o.text; }), ac.def);
    if (idx === null) { toast('已取消，未导入'); return; }
    const chosen = ac.opts[idx];
    if (!chosen) throw new Error('学年学期选择无效');

    toast('正在读取课表…');
    const raw = await fetchCourses(chosen.value);
    if (!raw.length) throw new Error('该学期未查到课程（' + chosen.text + '）');

    const result = normalizeCourses(raw);
    const courses = result.courses;
    if (!courses.length) throw new Error('课程解析结果为空，未导入');

    let tip = '学期：' + chosen.text + '，课程 ' + courses.length + ' 门';
    if (result.bad) tip += '，跳过 ' + result.bad + ' 条信息不全';
    tip += '。作息未包含，使用默认时间';
    const ok = await alert('确认导入', tip + '。是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await save('saveImportedCourses', courses, '课程');

    toast('已导入 ' + courses.length + ' 门课程（' + chosen.text + '）' +
      (result.bad ? '，跳过 ' + result.bad + ' 条异常' : ''));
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
