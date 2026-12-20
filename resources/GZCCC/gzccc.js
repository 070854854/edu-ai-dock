// 广州城建职业学院（移动端课表接口）整学期课表适配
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
  const params = new URLSearchParams(location.search);

  // 登录态取自当前页面地址，不写死任何 token
  let token = params.get('accessToken') || '';
  let userId = params.get('id') || '';
  let userType = params.get('userType') || '0';

  async function ensureLogin() {
    const uniqueCode = params.get('uniqueCode');
    const yyid = params.get('yyid');
    if (uniqueCode && yyid) {
      const res = await fetch(BASE + '/api/mobile/login/sso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json;charset=UTF-8' },
        body: JSON.stringify({ accessToken: token, uniqueCode: uniqueCode, yyid: yyid })
      });
      const j = await res.json();
      if (!j || j.code !== 200 || !j.data || !j.data.userInfo) throw new Error('第三方登录校验失败');
      token = j.data.accessToken || token;
      userId = String(j.data.userInfo.userId || '');
      userType = String(j.data.userInfo.userType || '0');
    }
    if (!token) token = localStorage.getItem('token') || '';
    if (!userId) {
      try { userId = String(JSON.parse(localStorage.getItem('user_info') || '{}').userId || ''); } catch (e) { userId = ''; }
    }
    if (!token || !userId) throw new Error('登录态缺失，请重新打开课表页');
  }

  function jsonGet(path) {
    return fetch(BASE + path, { headers: { accessToken: token } }).then(function (r) { return r.json(); });
  }

  // 该页没有学期下拉框，学期选项由接口提供
  async function fetchSemesters() {
    const j = await jsonGet('/api/baseInfo/mobile/common/querySemester');
    if (!j || j.code !== 200 || !Array.isArray(j.data) || !j.data.length) throw new Error('学期列表获取失败');
    return j.data.map(function (s) {
      return {
        value: String(s.semesterId),
        text: String(s.semesterName),
        current: String(s.isCurrentSemester) === '1'
      };
    });
  }

  async function chooseSemester() {
    const options = await fetchSemesters();
    let def = 0;
    for (let i = 0; i < options.length; i++) {
      if (options[i].current) { def = i; break; }
    }
    const idx = await select('选择学年学期', options.map(function (o) { return o.text; }), def);
    if (idx === null) return null;
    return options[idx] || null;
  }

  async function fetchWeekCodes() {
    const j = await jsonGet('/api/baseInfo/mobile/common/queryCurrentSemesterWeekList');
    if (!j || j.code !== 200 || !Array.isArray(j.data)) return [];
    const set = new Set();
    j.data.forEach(function (x) {
      const n = Number(x.code);
      if (n >= 1 && n <= 30) set.add(n);
    });
    return Array.from(set).sort(function (a, b) { return a - b; });
  }

  // 开学日期来自校历，取第 1 周第一天
  async function fetchStartDate(semesterId) {
    try {
      const j = await jsonGet('/api/baseInfo/mobile/common/selectDropDownList?academicYearSemester=' + encodeURIComponent(semesterId));
      if (j && j.code === 200 && j.data && Array.isArray(j.data.weekDayOfWeeks)) {
        const blocks = j.data.weekDayOfWeeks;
        const first = blocks.filter(function (b) { return String(b.week) === '1'; })[0] || blocks[0];
        if (first && Array.isArray(first.dayOfWeeks) && first.dayOfWeeks.length) return first.dayOfWeeks[0].newDate || '';
      }
    } catch (e) {}
    try {
      const cal = await jsonGet('/api/baseInfo/mobile/common/selectSchoolCalendar?academicYearSemester=' + encodeURIComponent(semesterId));
      if (cal && cal.code === 200 && Array.isArray(cal.data)) {
        const d1 = cal.data.filter(function (d) { return String(d.week) === '1' && String(d.dayofweek) === '2'; })[0] ||
          cal.data.filter(function (d) { return String(d.week) === '1'; })[0];
        if (d1) return d1.newDate || '';
      }
    } catch (e) {}
    return '';
  }

  function sameSet(a, b) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;
    return true;
  }

  // 逐周拉取，dayOfWeek 里 1 表示周日
  async function fetchWeekCourses(semesterId, week) {
    try {
      const res = await fetch(BASE + '/api/arrange/mobile/courseSchedule/courseSchedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json;charset=UTF-8', accessToken: token },
        body: JSON.stringify({ academicYearSemester: semesterId, userId: userId, userType: userType, weeks: [week] })
      });
      const j = await res.json();
      if (!j || j.code !== 200 || !j.data || !Array.isArray(j.data.course)) return [];
      return j.data.course;
    } catch (e) { return []; }
  }

  function normalizeCourses(weekResults) {
    let bad = 0;
    const byKey = new Map();
    weekResults.forEach(function (result) {
      result.list.forEach(function (c) {
        const name = String(c.courseName || '').trim();
        if (!name) return;
        const dow = Number(c.dayOfWeek);
        const day = dow === 1 ? 7 : dow - 1;
        const sec = Number(c.time);
        if (!(day >= 1 && day <= 7) || !(sec >= 1 && sec <= 20)) { bad++; return; }
        const teacher = String(c.teacherName || '').trim();
        const position = String(c.classroomName || '').trim();
        const key = [name, teacher, position, day].join('\u0001');
        if (!byKey.has(key)) byKey.set(key, new Map());
        const bySec = byKey.get(key);
        if (!bySec.has(sec)) bySec.set(sec, new Set());
        bySec.get(sec).add(result.week);
      });
    });

    // 同课同周次且节次连续 -> 合并连堂
    const merged = [];
    byKey.forEach(function (bySec, key) {
      const parts = key.split('\u0001');
      const secs = Array.from(bySec.keys()).sort(function (a, b) { return a - b; });
      let i = 0;
      while (i < secs.length) {
        let end = secs[i];
        const weeks = new Set(bySec.get(secs[i]));
        let j = i + 1;
        while (j < secs.length && secs[j] === end + 1 && sameSet(weeks, bySec.get(secs[j]))) {
          end = secs[j];
          bySec.get(secs[j]).forEach(function (w) { weeks.add(w); });
          j++;
        }
        merged.push({
          name: parts[0], teacher: parts[1], position: parts[2], day: Number(parts[3]),
          startSection: secs[i], endSection: end, weeks: Array.from(weeks)
        });
        i = j;
      }
    });

    // 同课同节次 -> 周次取并集
    const bySlot = new Map();
    merged.forEach(function (c) {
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
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name, 'zh');
    });
    return { courses: courses, bad: bad };
  }

  // 学校页面只给节次序号，作息由用户确认，第 1~11 节
  function buildSlots() {
    const defs = [
      [1, '08:20', '09:00'], [2, '09:10', '09:50'], [3, '10:20', '11:00'],
      [4, '11:10', '11:50'], [5, '14:20', '15:00'], [6, '15:10', '15:50'],
      [7, '16:10', '16:50'], [8, '17:00', '17:40'], [9, '19:30', '20:10'],
      [10, '20:20', '21:00'], [11, '21:05', '21:30']
    ];
    return defs.map(function (d) {
      return { number: d[0], startTime: d[1], endTime: d[2] };
    });
  }

  async function runImportFlow() {
    await ensureLogin();

    toast('正在读取学期…');
    const sem = await chooseSemester();
    if (!sem) { toast('已取消，未导入'); return; }

    toast('正在读取课表…');
    const weekCodes = await fetchWeekCodes();
    if (!weekCodes.length) throw new Error('周次列表获取失败');

    const results = await Promise.all([
      fetchStartDate(sem.value),
      Promise.all(weekCodes.map(function (w) {
        return fetchWeekCourses(sem.value, w).then(function (list) {
          return { week: w, list: list };
        });
      }))
    ]);
    const startDate = results[0];
    const weekResults = results[1];
    if (!weekResults.some(function (x) { return x.list.length > 0; })) throw new Error('课表接口未返回课程');

    const normalized = normalizeCourses(weekResults);
    if (!normalized.courses.length) throw new Error('整理后没有有效课程');

    const slots = buildSlots();
    const cfg = { semesterTotalWeeks: weekCodes[weekCodes.length - 1] };
    if (startDate) cfg.semesterStartDate = startDate;

    const tip = '学期：' + sem.text + '\n课程：' + normalized.courses.length + ' 条' +
      '\n跳过：' + normalized.bad + ' 条信息不全' +
      '\n作息：' + slots.length + ' 节';
    const ok = await alert('确认导入', tip + '\n是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(normalized.courses);
    await saveConfig(cfg);
    await saveSlots(slots);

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
