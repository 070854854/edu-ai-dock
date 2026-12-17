// 广东培正学院（强智 jsxsd，学期理论课表）整学期课表适配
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

  function finish() {
    if (!BD || typeof BD.notifyTaskCompletion !== 'function') return;
    try { BD.notifyTaskCompletion(); } catch (e) {}
  }

  const KB_PATH = location.origin + '/jsxsd/xskb/xskb_list.do';

  async function fetchAcademicOptions() {
    const res = await fetch(KB_PATH, { credentials: 'include' });
    if (!res.ok) throw new Error('打开课表查询页失败（HTTP ' + res.status + '），请重新登录教务系统');
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const sel = doc.querySelector('#xnxq01id');
    if (!sel) throw new Error('未找到学年学期下拉框，可能登录已失效');
    const opts = Array.prototype.slice.call(sel.querySelectorAll('option'));
    const texts = [];
    const values = [];
    let defaultIndex = 0;
    opts.forEach(function (o, i) {
      texts.push((o.textContent || '').trim());
      values.push(o.value);
      if (o.hasAttribute('selected')) defaultIndex = i;
    });
    if (!texts.length) throw new Error('学年学期列表为空');
    const kbSel = doc.querySelector('#kbjcmsid');
    return {
      texts: texts,
      values: values,
      defaultIndex: defaultIndex,
      kbjcmsid: kbSel ? (kbSel.value || '') : ''
    };
  }

  async function chooseSemester() {
    const info = await fetchAcademicOptions();
    const idx = await select('选择学年学期', info.texts, info.defaultIndex);
    if (idx === null) return null;
    if (!info.values[idx]) throw new Error('学年学期选择无效');
    return { value: info.values[idx], text: info.texts[idx], kbjcmsid: info.kbjcmsid };
  }

  async function fetchCoursesHtml(sem) {
    const body = new URLSearchParams();
    body.set('xnxq01id', sem.value);
    body.set('zc', ''); // 空 = 全部周次
    if (sem.kbjcmsid) body.set('kbjcmsid', sem.kbjcmsid);
    const res = await fetch(KB_PATH, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: body.toString()
    });
    if (!res.ok) throw new Error('请求课表失败（HTTP ' + res.status + '）');
    const html = await res.text();
    if (html.indexOf('xnxq01id') < 0) throw new Error('未获取到课表页面，可能登录已失效');
    return html;
  }

  function fontByTitle(root, t) {
    const fs = root.querySelectorAll('font');
    for (let i = 0; i < fs.length; i++) {
      if (((fs[i].getAttribute('title')) || '').indexOf(t) >= 0) return (fs[i].textContent || '').trim();
    }
    return '';
  }

  // 展开 "1-4,7-17" 为周次数组
  function expandWeeks(str) {
    const out = [];
    const seen = {};
    String(str || '').split(/[,，]/).forEach(function (seg) {
      const s = seg.trim();
      if (!s) return;
      const m = s.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        let a = parseInt(m[1], 10);
        let b = parseInt(m[2], 10);
        if (b < a) { const t = a; a = b; b = t; }
        for (let w = a; w <= b; w++) {
          if (w >= 1 && w <= 30 && !seen[w]) { seen[w] = 1; out.push(w); }
        }
      } else if (/^\d+$/.test(s)) {
        const n = parseInt(s, 10);
        if (n >= 1 && n <= 30 && !seen[n]) { seen[n] = 1; out.push(n); }
      }
    });
    return out.sort(function (a, b) { return a - b; });
  }

  // 详细版单元格里一门课一段，段内是课程名 + 老师/周次(节次)/教室
  function parseCourses(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const divs = doc.querySelectorAll('div.kbcontent');
    const raw = [];
    for (let i = 0; i < divs.length; i++) {
      const div = divs[i];
      if (div.classList.contains('sykb2') || div.classList.contains('sykb1')) continue;
      const parts = (div.id || '').split('-');
      if (parts.length < 3) continue;
      const day = parseInt(parts[parts.length - 2], 10);
      if (!(day >= 1 && day <= 7)) continue;
      div.innerHTML.split(/-{5,}/).forEach(function (chunk) {
        if (!chunk || !/\S/.test(chunk.replace(/&nbsp;/g, ''))) return;
        const name = (chunk.split(/<br\s*\/?>/i)[0] || '')
          .replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
        if (!name) return;
        const tmp = doc.createElement('div');
        tmp.innerHTML = chunk;
        const teacher = fontByTitle(tmp, '老师');
        const wp = fontByTitle(tmp, '周次');
        const position = fontByTitle(tmp, '教室');
        const wm = wp.match(/^([\d,\-\s]+?)\(周\)/);
        if (!wm) return;
        const weeks = expandWeeks(wm[1]);
        if (!weeks.length) return;
        const sm = wp.match(/\[([\d\-]+)节\]/);
        if (!sm) return;
        const sp = sm[1].split('-').map(Number);
        const startSection = sp[0];
        const endSection = sp[sp.length - 1];
        if (!(startSection >= 1 && startSection <= 20 && endSection <= 20 && endSection >= startSection)) return;
        raw.push({
          name: name, teacher: teacher, position: position, day: day,
          startSection: startSection, endSection: endSection, weeks: weeks
        });
      });
    }
    return raw;
  }

  // 同一门课跨多个小节行会重复出现，节次连续且周次相同则合并成一整段
  function mergeAdjacent(arr) {
    let changed = true;
    while (changed) {
      changed = false;
      outer:
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const a = arr[i];
          const b = arr[j];
          if (a.name !== b.name || (a.teacher || '') !== (b.teacher || '') ||
              (a.position || '') !== (b.position || '') || a.day !== b.day) continue;
          if (a.weeks.join(',') !== b.weeks.join(',')) continue;
          if (a.endSection + 1 === b.startSection) {
            a.endSection = b.endSection; arr.splice(j, 1); changed = true; break outer;
          }
          if (b.endSection + 1 === a.startSection) {
            b.endSection = a.endSection; arr.splice(i, 1); changed = true; break outer;
          }
        }
      }
    }
    return arr;
  }

  function normalizeCourses(list) {
    const map = new Map();
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (c) {
      if (!c || !c.name || !(c.day >= 1 && c.day <= 7) ||
          !(c.startSection >= 1 && c.startSection <= 20) ||
          !(c.endSection >= c.startSection && c.endSection <= 20) ||
          !c.weeks || !c.weeks.length) { bad++; return; }
      const key = [c.name, c.teacher || '', c.position || '', c.day, c.startSection, c.endSection].join('\u0001');
      if (!map.has(key)) {
        map.set(key, {
          name: c.name, position: c.position || '', teacher: c.teacher || '', day: c.day,
          startSection: c.startSection, endSection: c.endSection, weeks: []
        });
      }
      const it = map.get(key);
      c.weeks.forEach(function (w) {
        if (it.weeks.indexOf(w) < 0) it.weeks.push(w);
      });
    });
    const arr = Array.from(map.values());
    arr.forEach(function (c) { c.weeks.sort(function (a, b) { return a - b; }); });
    const courses = mergeAdjacent(arr);
    courses.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: courses, bad: bad };
  }

  async function runImportFlow() {
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const raw = parseCourses(await fetchCoursesHtml(sem));
    const result = normalizeCourses(raw);
    if (!result.courses.length) {
      throw new Error('该学期未解析到课程（' + sem.text + '，原始 ' + raw.length + ' 条）');
    }

    let tip = '学期：' + sem.text + '\n课程：' + result.courses.length + ' 条';
    if (result.bad) tip += '\n跳过：' + result.bad + ' 条信息不全';
    const ok = await alert('确认导入', tip + '\n\n作息未包含，使用默认时间。导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(result.courses);

    toast('已导入 ' + result.courses.length + ' 条课程' +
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
