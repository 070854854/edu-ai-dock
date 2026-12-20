// 湖北城市建设职业技术学院（jwxt admin 接口）整学期课表适配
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

  async function saveConfig(cfg) {
    if (!BP || typeof BP.saveCourseConfig !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.saveCourseConfig(JSON.stringify(cfg)), '课表配置保存');
  }

  async function saveSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') throw new Error('桥未就绪，请重试');
    ensure(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息保存');
  }

  function finish() {
    if (!BD || typeof BD.notifyTaskCompletion !== 'function') return;
    try { BD.notifyTaskCompletion(); } catch (e) {}
  }

  const BASE = location.origin;

  // 课表接口要的 userId 在课表页链接里
  function getUserId() {
    const id = new URLSearchParams(location.search).get('userId');
    if (id) return id;
    const a = document.querySelector('a[href*="userId="]');
    if (a) {
      const m = (a.getAttribute('href') || '').match(/userId=([^&]+)/);
      if (m) return decodeURIComponent(m[1]);
    }
    return '';
  }

  function getUrlXnxq() {
    const x = new URLSearchParams(location.search).get('xnxq');
    if (x) return x;
    const a = document.querySelector('a[href*="xnxq="]');
    if (a) {
      const m = (a.getAttribute('href') || '').match(/xnxq=([^&]+)/);
      if (m) return decodeURIComponent(m[1]);
    }
    return '';
  }

  async function fetchRole() {
    try {
      const res = await fetch(BASE + '/admin/api/getCurrentRole', { method: 'POST', credentials: 'same-origin' });
      if (!res.ok) return null;
      const j = await res.json();
      return j && j.data ? j.data : null;
    } catch (e) { return null; }
  }

  function fmtTime(t) {
    const m = String(t || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
  }

  function parseWeeks(s) {
    const set = new Set();
    String(s || '').split(/[,，;；]/).forEach(function (part) {
      const p = part.trim();
      const r = p.match(/^(\d+)\s*[-~至]\s*(\d+)$/);
      let a;
      let b;
      if (r) { a = parseInt(r[1], 10); b = parseInt(r[2], 10); }
      else if (/^\d+$/.test(p)) { a = b = parseInt(p, 10); }
      else return;
      if (isNaN(a) || isNaN(b)) return;
      if (b < a) { const t = a; a = b; b = t; }
      for (let w = Math.max(1, a); w <= b && w <= 30; w++) set.add(w);
    });
    return Array.from(set).sort(function (x, y) { return x - y; });
  }

  function normalizeCourses(list) {
    const valid = [];
    const seen = new Set();
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (it) {
      const name = String(it.kcmc || '').trim();
      const teacher = String(it.tmc || '').trim();
      const position = String(it.croommc || '').trim();
      const day = parseInt(it.xingqi, 10);
      const sec = parseInt(it.djc, 10);
      const weeks = parseWeeks(it.zcstr || it.zc);
      if (!name || !(day >= 1 && day <= 7) || !(sec >= 1 && sec <= 20) || !weeks.length) {
        bad++;
        return;
      }
      // 同一安排会在它覆盖的每一周重复返回，先按整条去重再合并连堂
      const key = [name, teacher, position, day, sec, weeks.join(',')].join('\u0001');
      if (seen.has(key)) return;
      seen.add(key);
      valid.push({
        name: name, teacher: teacher, position: position, day: day,
        startSection: sec, endSection: sec, weeks: weeks
      });
    });

    // 同课同周次且节次连续 -> 合并连堂
    const byWeeks = new Map();
    valid.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.weeks.join(',')].join('\u0001');
      if (!byWeeks.has(key)) byWeeks.set(key, []);
      byWeeks.get(key).push(c);
    });
    const stage1 = [];
    byWeeks.forEach(function (arr) {
      arr.sort(function (a, b) { return a.startSection - b.startSection; });
      let cur = null;
      arr.forEach(function (c) {
        if (cur && c.startSection === cur.endSection + 1) {
          cur.endSection = c.endSection;
        } else {
          cur = {
            name: c.name, teacher: c.teacher, position: c.position, day: c.day,
            startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice()
          };
          stage1.push(cur);
        }
      });
    });

    // 同课同节次 -> 周次取并集
    const bySlot = new Map();
    stage1.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('\u0001');
      if (!bySlot.has(key)) bySlot.set(key, { c: c, weeks: new Set(c.weeks) });
      else c.weeks.forEach(function (w) { bySlot.get(key).weeks.add(w); });
    });
    const courses = [];
    bySlot.forEach(function (v) {
      courses.push({
        name: v.c.name, position: v.c.position, teacher: v.c.teacher, day: v.c.day,
        startSection: v.c.startSection, endSection: v.c.endSection,
        weeks: Array.from(v.weeks).sort(function (a, b) { return a - b; })
      });
    });
    courses.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: courses, bad: bad };
  }

  async function fetchAcademicOptions(userId, current) {
    const qs = new URLSearchParams({ xqid: '001', userId: userId, xnxq: current, role: 'xs' });
    const res = await fetch(BASE + '/admin/api/getKbxx?' + qs.toString(), { credentials: 'same-origin' });
    if (!res.ok) throw new Error('课表页读取失败（HTTP ' + res.status + '），请重新登录教务系统');
    const html = await res.text();
    if (!html || html.length < 200) throw new Error('课表页读取失败，请重新登录教务系统');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const options = [];
    Array.prototype.forEach.call(doc.querySelectorAll('select option'), function (o) {
      const value = (o.value || '').trim();
      if (!/^\d{4}-\d{4}-\d$/.test(value)) return;
      if (options.some(function (x) { return x.value === value; })) return;
      options.push({ value: value, text: (o.textContent || '').trim() || value });
    });
    if (!options.length) {
      const re = /(\d{4}-\d{4}-\d)/g;
      let m;
      while ((m = re.exec(html))) {
        if (!options.some(function (x) { return x.value === m[1]; })) options.push({ value: m[1], text: m[1] });
      }
    }
    if (!options.length && current) options.push({ value: current, text: current });
    let def = 0;
    for (let i = 0; i < options.length; i++) {
      if (options[i].value === current) { def = i; break; }
    }
    return { options: options, def: def };
  }

  async function chooseSemester(ac) {
    const idx = await select('选择学年学期', ac.options.map(function (o) { return o.text; }), ac.def);
    if (idx === null) return null;
    return ac.options[idx] || null;
  }

  // 校历里同时有周次、开学日期和作息
  async function fetchCalendar(xnxq, userId) {
    const body = new URLSearchParams({ xnxq: xnxq, role: 'xs', userId: userId, xqid: '' });
    const res = await fetch(BASE + '/admin/api/getZclistByXnxq', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: body.toString()
    });
    if (!res.ok) throw new Error('校历接口请求失败（HTTP ' + res.status + '）');
    const j = await res.json();
    if (!j || !j.data) throw new Error('校历接口返回异常，请重新登录后重试');
    return j.data;
  }

  // 每周只返回当周实际有课的条目，要遍历整学期才能拿全
  async function fetchAllCourses(xnxq, userId, totalWeeks) {
    const tasks = [];
    for (let w = 1; w <= totalWeeks; w++) {
      const qs = new URLSearchParams({
        xnxq: xnxq, userId: userId, xqid: '', week: String(w), role: 'xs'
      });
      tasks.push(
        fetch(BASE + '/admin/api/getXskb?' + qs.toString(), { credentials: 'same-origin' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { return (j && j.data && j.data.kckbData) || []; })
          .catch(function () { return []; })
      );
    }
    const results = await Promise.all(tasks);
    let all = [];
    results.forEach(function (arr) { all = all.concat(arr); });
    return all;
  }

  function buildSlots(calendar) {
    const list = Array.isArray(calendar.jcsjszList) ? calendar.jcsjszList : [];
    const map = new Map();
    list.forEach(function (it) {
      const n = parseInt(it.jc, 10);
      const s = fmtTime(it.kssj);
      const e = fmtTime(it.jssj);
      if (!(n >= 1 && n <= 20) || !s || !e || map.has(n)) return;
      map.set(n, { number: n, startTime: s, endTime: e });
    });
    return Array.from(map.values()).sort(function (a, b) { return a.number - b.number; });
  }

  function buildConfig(calendar) {
    const zclist = Array.isArray(calendar.zclist) ? calendar.zclist : [];
    if (!zclist.length) return null;
    const cfg = {};
    const first = zclist.filter(function (z) { return String(z.zc) === '1'; })[0] || zclist[0];
    const m = String(first.minrq || '').match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) cfg.semesterStartDate = m[1];
    if (zclist.length <= 30) cfg.semesterTotalWeeks = zclist.length;
    return Object.keys(cfg).length ? cfg : null;
  }

  async function runImportFlow() {
    const role = await fetchRole();
    let userId = getUserId();
    if (!userId && role) userId = String(role.currentUserId || '');
    if (!userId) throw new Error('未获取到用户标识，请从课表页重新进入');
    const current = (role && role.dataXnxq) || getUrlXnxq();

    toast('正在读取学期…');
    const ac = await fetchAcademicOptions(userId, current);
    if (!ac.options.length) throw new Error('没有可用的学年学期');
    const sem = await chooseSemester(ac);
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const calendar = await fetchCalendar(sem.value, userId);
    const totalWeeks = Array.isArray(calendar.zclist) ? calendar.zclist.length : 0;
    if (!totalWeeks) throw new Error('未取得学期周次，请重新登录后重试');

    const raw = await fetchAllCourses(sem.value, userId, totalWeeks);
    const normalized = normalizeCourses(raw);
    if (!normalized.courses.length) {
      throw new Error('课程解析结果为空（原始 ' + raw.length + ' 条，异常 ' + normalized.bad + ' 条）');
    }

    const slots = buildSlots(calendar);
    const cfg = buildConfig(calendar);

    const tip = '学期：' + sem.text + '\n课程：' + normalized.courses.length + ' 条' +
      '\n跳过：' + normalized.bad + ' 条信息不全' +
      '\n作息：' + slots.length + ' 节';
    const ok = await alert('确认导入', tip + '\n是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(normalized.courses);
    if (cfg) await saveConfig(cfg);
    if (slots.length) await saveSlots(slots);

    toast('已导入 ' + normalized.courses.length + ' 条课程' +
      (normalized.bad ? '，跳过 ' + normalized.bad + ' 条异常' : ''));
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
