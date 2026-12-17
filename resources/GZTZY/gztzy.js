// 广州体育职业技术学院（service.gztzy.edu.cn 智慧门户）整学期课表适配器
(async function main() {
  const BP = typeof shiguangBridgePromise !== 'undefined' ? await shiguangBridgePromise : null;
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  function toast(msg) {
    if (BD && typeof BD.showToast === 'function') BD.showToast(msg);
  }

  async function alertBox(title, content, confirmText) {
    if (!BP || typeof BP.showAlert !== 'function') return true;
    return (await BP.showAlert(title, content, confirmText || '确定')) !== false;
  }

  // 只有一个选项时直接采用，不弹选择框
  async function select(title, labels, def) {
    if (!labels.length) throw new Error('未找到可选项：' + title);
    if (labels.length === 1) return 0;
    if (!BP || typeof BP.showSingleSelection !== 'function') throw new Error('桥未就绪，请重试');
    const picked = await BP.showSingleSelection(title, JSON.stringify(labels), def);
    if (picked === null || picked === undefined) return null;
    const n = Number(picked);
    if (!isFinite(n) || n < 0 || n >= labels.length) return null;
    return n;
  }

  function assertSaved(ok, what) {
    if (ok === false || ok === 'false' || ok === null) throw new Error(what + '保存失败');
  }

  async function saveCourses(list) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    assertSaved(await BP.saveImportedCourses(JSON.stringify(list)), '课程');
  }

  async function saveConfig(cfg) {
    if (!BP || typeof BP.saveCourseConfig !== 'function') return;
    assertSaved(await BP.saveCourseConfig(JSON.stringify(cfg)), '课表配置');
  }

  async function saveSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') return;
    assertSaved(await BP.savePresetTimeSlots(JSON.stringify(slots)), '作息');
  }

  // 门户前缀（如 /zhxy），接口都挂在该前缀下
  const hit = location.pathname.match(/^\/([^/]+)/);
  const base = location.origin + (hit ? '/' + hit[1] : '');

  function getDoc() {
    let d = document;
    if (!d.querySelector("meta[name='_csrf']") && window.top && window.top !== window &&
        window.top.document && window.top.document.querySelector("meta[name='_csrf']")) {
      d = window.top.document;
    }
    return d;
  }

  // CSRF 头来自页面 meta，缺了会 403
  function csrfHeader() {
    const d = getDoc();
    const t = d.querySelector("meta[name='_csrf']");
    const h = d.querySelector("meta[name='_csrf_header']");
    const out = {};
    if (t && h) out[h.getAttribute('content')] = t.getAttribute('content');
    return out;
  }

  async function post(path, body) {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, csrfHeader());
    const res = await fetch(base + path, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body || {}),
      credentials: 'same-origin'
    });
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）：' + path);
    const json = await res.json();
    if (!json || json.code !== 0) throw new Error((json && json.msg) || ('接口异常：' + path));
    return json.data;
  }

  async function fetchAcademicOptions() {
    const data = await post('/school/common/getSchoolBaseInfo', {
      dataTypes: 'semester,campus,grade,profession'
    });
    const list = data && Array.isArray(data.semesterList) ? data.semesterList : [];
    const options = list.filter(function (s) { return s && s.semesterId && s.semesterName; });
    if (!options.length) throw new Error('未能读取学期列表，请重新登录门户');

    // 默认学期：页面上的当前学期文本优先，其次按起止日期命中
    const body = getDoc().body;
    const txt = (body && body.innerText) || '';
    const cm = txt.match(/(\d{4}-\d{4}学年第[一二]学期)/);
    const cur = cm ? cm[1] : '';
    const now = new Date();
    let def = 0;
    let found = false;
    options.forEach(function (s, i) {
      if (found) return;
      if (cur && s.semesterName === cur) { def = i; found = true; return; }
      const a = s.startDate ? new Date(String(s.startDate).slice(0, 10)) : null;
      const b = s.endDate ? new Date(String(s.endDate).slice(0, 10)) : null;
      if (a && b && !isNaN(a.getTime()) && !isNaN(b.getTime()) && a <= now && now <= b) {
        def = i;
        found = true;
      }
    });
    return { options: options, def: def };
  }

  async function chooseSemester() {
    const ac = await fetchAcademicOptions();
    const idx = await select('选择学年学期', ac.options.map(function (s) { return s.semesterName; }), ac.def);
    if (idx === null) return null;
    const s = ac.options[idx];
    if (!s) throw new Error('学年学期选择无效');
    return { id: s.semesterId, label: s.semesterName };
  }

  const SEGS = ['morning', 'am', 'noon', 'pm', 'night', 'evening'];

  // 各时段节数来自作息规则接口
  function hoursFrom(rule) {
    const h = {};
    SEGS.forEach(function (s) {
      const v = parseInt(rule && rule[s + 'Hour'], 10);
      h[s] = isFinite(v) && v > 0 ? v : 0;
    });
    return h;
  }

  function offsetsFrom(h) {
    const off = {};
    let acc = 0;
    SEGS.forEach(function (s) { off[s] = acc; acc += h[s]; });
    return off;
  }

  // 作息接口按校区返回各时段的 classIndexN 起止时间
  function buildTimeSlots(rule, timeData) {
    const h = hoursFrom(rule);
    const off = offsetsFrom(h);
    let src = null;
    Object.keys(timeData || {}).forEach(function (cid) {
      if (src) return;
      const campus = timeData[cid];
      if (campus && campus.am && Object.keys(campus.am).length) src = campus;
    });
    if (!src) {
      Object.keys(timeData || {}).forEach(function (cid) {
        if (!src && timeData[cid]) src = timeData[cid];
      });
    }
    if (!src) return [];
    const slots = [];
    SEGS.forEach(function (seg) {
      const block = src[seg] || {};
      for (let i = 1; i <= h[seg]; i++) {
        const pair = block['classIndex' + i];
        if (Array.isArray(pair) && pair.length >= 2 && pair[0] && pair[1]) {
          slots.push({ number: off[seg] + i, startTime: String(pair[0]), endTime: String(pair[1]) });
        }
      }
    });
    slots.sort(function (a, b) { return a.number - b.number; });
    return slots;
  }

  function parseWeeks(str) {
    const out = [];
    String(str || '').split(',').forEach(function (x) {
      const n = parseInt(String(x).trim(), 10);
      if (n >= 1 && n <= 30 && out.indexOf(n) < 0) out.push(n);
    });
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function normalizeCourses(pages, rule) {
    const off = offsetsFrom(hoursFrom(rule));
    const raw = [];
    let skipped = 0;
    pages.forEach(function (page) {
      const ttl = (page && page.studentTimetableList) || {};
      SEGS.forEach(function (seg) {
        const block = ttl[seg] || {};
        const baseOff = off[seg] || 0;
        Object.keys(block).forEach(function (k) {
          const arr = block[k];
          if (!Array.isArray(arr)) return;
          const km = /^(\d+)_(\d)(\d)$/.exec(k);
          if (!km) return;
          const day = parseInt(km[1], 10);
          let sIn = parseInt(km[2], 10);
          let eIn = parseInt(km[3], 10);
          arr.forEach(function (it) {
            if (!it) return;
            const name = String(it.courseName || '').trim();
            if (!name) return;
            if (it.classIndex != null && parseInt(it.classIndex, 10) > 0) {
              eIn = parseInt(it.classIndex, 10);
              sIn = Math.max(1, eIn - 1);
            }
            const teacher = String(it.mainTeacherName || '').trim();
            let room = String(it.classroomName || '').trim();
            if (it.classroomNo) room = (room ? room + ' ' : '') + String(it.classroomNo).trim();
            const weeks = parseWeeks(it.weekNos || it.startEndWeek);
            const startSection = baseOff + sIn;
            const endSection = baseOff + eIn;
            if (!(day >= 1 && day <= 7) || startSection < 1 || endSection > 20 ||
                endSection < startSection || !weeks.length) {
              skipped++;
              return;
            }
            raw.push({
              name: name, teacher: teacher, position: room, day: day,
              startSection: startSection, endSection: endSection, weeks: weeks
            });
          });
        });
      });
    });
    return { courses: mergeCourses(raw), skipped: skipped };
  }

  // 先合并连续节次，再按同课同节次并周次
  function mergeCourses(raw) {
    const map = {};
    raw.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
      if (!map[key]) {
        map[key] = {
          name: c.name, teacher: c.teacher, position: c.position, day: c.day,
          startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice()
        };
      } else {
        c.weeks.forEach(function (w) {
          if (map[key].weeks.indexOf(w) < 0) map[key].weeks.push(w);
        });
      }
    });
    const list = Object.keys(map).map(function (k) { return map[k]; });
    list.forEach(function (c) { c.weeks.sort(function (a, b) { return a - b; }); });

    let changed = true;
    while (changed) {
      changed = false;
      let merged = false;
      for (let i = 0; i < list.length && !merged; i++) {
        for (let j = 0; j < list.length && !merged; j++) {
          if (i === j) continue;
          const a = list[i];
          const b = list[j];
          if (a.name === b.name && a.teacher === b.teacher && a.position === b.position &&
              a.day === b.day && a.weeks.length === b.weeks.length &&
              a.weeks.every(function (w, idx) { return w === b.weeks[idx]; }) &&
              a.endSection + 1 === b.startSection) {
            a.endSection = b.endSection;
            list.splice(j, 1);
            changed = true;
            merged = true;
          }
        }
      }
    }
    list.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return list;
  }

  async function runImportFlow() {
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const r = await Promise.all([
      post('/school/core/calendar/getWeekList', { semesterId: sem.id }),
      post('/timetable/timetableRule/getTimetableRule', { semesterId: sem.id, isShowWeekEnd: 1 }),
      post('/timetable/timetableRule/getTimetableRuleTime', { semesterId: sem.id })
    ]);
    const weeks = Array.isArray(r[0]) ? r[0] : [];
    const rule = r[1];
    const timeData = r[2] || {};

    const weekNos = weeks
      .map(function (w) { return parseInt(w && w.weekNo, 10); })
      .filter(function (n) { return n >= 1 && n <= 30; })
      .sort(function (a, b) { return a - b; });
    if (!weekNos.length) throw new Error('未能读取校历周次（' + sem.label + '）');

    // 课表接口按周返回，逐周取回后合并
    const pages = [];
    for (let i = 0; i < weekNos.length; i += 5) {
      const batch = weekNos.slice(i, i + 5);
      const got = await Promise.all(batch.map(function (wn) {
        return post('/timetable/timetableView/getStudentTimetable', {
          semesterId: sem.id, weekNo: String(wn)
        });
      }));
      got.forEach(function (g) { if (g) pages.push(g); });
    }
    if (!pages.length) throw new Error('课表接口未返回数据（' + sem.label + '）');

    const result = normalizeCourses(pages, rule);
    const courses = result.courses;
    if (!courses.length) {
      throw new Error('未解析到任何课程（跳过 ' + result.skipped + ' 条信息不全）');
    }

    const slots = buildTimeSlots(rule, timeData);
    const names = [];
    courses.forEach(function (c) { if (names.indexOf(c.name) < 0) names.push(c.name); });

    let tip = '学期：' + sem.label + '\n课程：' + names.length + ' 门（' + courses.length + ' 条安排）';
    if (result.skipped) tip += '\n跳过异常：' + result.skipped + ' 条';
    tip += '\n作息：' + (slots.length ? slots.length + ' 节' : '未读取到');
    const ok = await alertBox('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);

    const cfg = {};
    const sorted = weeks.slice().sort(function (a, b) {
      return parseInt(a && a.weekNo, 10) - parseInt(b && b.weekNo, 10);
    });
    const first = sorted[0];
    if (first && first.startDate) cfg.semesterStartDate = String(first.startDate).slice(0, 10);
    cfg.semesterTotalWeeks = Math.max.apply(null, weekNos);
    await saveConfig(cfg);

    if (slots.length) await saveSlots(slots);

    toast('已导入 ' + names.length + ' 门课程（' + courses.length + ' 条安排）' +
      (result.skipped ? '，跳过 ' + result.skipped + ' 条异常数据' : ''));
    if (BD && typeof BD.notifyTaskCompletion === 'function') BD.notifyTaskCompletion();
  }

  try {
    await runImportFlow();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    await alertBox('导入失败', msg, '知道了');
    toast('导入失败：' + msg);
  }
})();
