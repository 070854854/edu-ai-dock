// 大连理工大学（新版教务 sems-tp-nup，经 webvpn 访问）整学期课表适配器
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

  function toStr(v) {
    return v == null ? '' : String(v);
  }

  function readCookie(name) {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  // 接口前缀：优先页面全局 contextpath / gateway_url
  let base;
  if (typeof contextpath !== 'undefined' && contextpath) base = contextpath;
  else if (typeof gateway_url !== 'undefined' && gateway_url) base = gateway_url + '/sems-tp-nup';
  else base = location.origin + '/sems-tp-nup';
  base = base.replace(/\/$/, '');

  const token = (typeof Util !== 'undefined' && Util.getCookie)
    ? Util.getCookie('accessToken')
    : readCookie('accessToken');

  // 门户接口统一 POST + Bearer token
  async function post(path, body) {
    if (!token) throw new Error('未读取到登录令牌，请重新登录门户');
    const res = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=utf-8',
        'Authorization': 'Bearer ' + token
      },
      body: JSON.stringify(body || {})
    });
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）：' + path);
    const json = await res.json();
    if (!json || json.code !== 200) {
      throw new Error('接口返回：' + (json && json.msg ? json.msg : '登录已失效，请重新登录'));
    }
    return json.data;
  }

  // 学期选项：优先取门户「选择学周」弹窗里的 #SEMESTER 下拉框
  function readSemesterOptions() {
    const sel = document.querySelector('#SEMESTER');
    if (!sel) return [];
    const out = [];
    Array.prototype.slice.call(sel.querySelectorAll('option')).forEach(function (o) {
      const value = (o.value || '').trim();
      const text = (o.textContent || '').trim();
      if (!value || !text) return;
      out.push({ value: value, text: text });
    });
    return out;
  }

  async function fetchAcademicOptions() {
    const r = await Promise.all([
      post('/card/classSchedule/getSchoolYear', {}),
      post('/card/classSchedule/getLearnweekbyDate', {})
    ]);
    const years = [];
    (Array.isArray(r[0]) ? r[0] : []).forEach(function (o) {
      const y = toStr(o && o.SCHOOL_YEAR).trim();
      if (y && years.indexOf(y) < 0) years.push(y);
    });
    const curYear = r[1] ? toStr(r[1].schoolYear).trim() : '';
    const curSem = r[1] ? toStr(r[1].semester).trim() : '';
    if (curYear && years.indexOf(curYear) < 0) years.unshift(curYear);
    if (!years.length) throw new Error('未能读取学年列表，请重新登录门户');

    let sems = readSemesterOptions();
    if (!sems.length) {
      if (!curSem) throw new Error('未能读取当前学期，请重新登录门户');
      sems = [{ value: curSem, text: '当前学期（' + curSem + '）' }];
    }
    return { years: years, curYear: curYear, curSem: curSem, sems: sems };
  }

  async function chooseSemester() {
    const ac = await fetchAcademicOptions();
    const yi = await select('选择学年', ac.years, Math.max(0, ac.years.indexOf(ac.curYear)));
    if (yi === null) return null;
    let def = 0;
    ac.sems.forEach(function (s, i) { if (s.value === ac.curSem) def = i; });
    const si = await select('选择学期', ac.sems.map(function (s) { return s.text; }), def);
    if (si === null) return null;
    const sem = ac.sems[si];
    if (!sem) throw new Error('学期选择无效');
    return { schoolYear: ac.years[yi], semester: sem.value, label: ac.years[yi] + ' · ' + sem.text };
  }

  // 作息：门户没有节次时间接口，采用学校实际作息（12 节）
  const SLOTS = [
    [1, '08:00', '08:45'], [2, '08:50', '09:35'], [3, '10:05', '10:50'], [4, '10:55', '11:40'],
    [5, '13:30', '14:15'], [6, '14:20', '15:05'], [7, '15:35', '16:20'], [8, '16:25', '17:10'],
    [9, '18:00', '18:45'], [10, '18:50', '19:35'], [11, '19:40', '20:25'], [12, '20:30', '21:15']
  ].map(function (x) {
    return { number: x[0], startTime: x[1], endTime: x[2] };
  });

  function weeksFrom(it) {
    const out = [];
    const bits = toStr(it.SKZC);
    if (bits) {
      for (let i = 0; i < bits.length; i++) {
        if (bits.charAt(i) === '1') {
          const w = i + 1;
          if (w >= 1 && w <= 30) out.push(w);
        }
      }
    }
    if (!out.length) {
      const a = parseInt(it.QSZ, 10);
      const b = parseInt(it.ZZZ, 10);
      if (a >= 1 && b >= a) {
        for (let w = a; w <= b && w <= 30; w++) out.push(w);
      }
    }
    out.sort(function (x, y) { return x - y; });
    return out;
  }

  function normalizeCourses(list) {
    const raw = [];
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (it) {
      if (!it) { bad++; return; }
      const name = toStr(it.KCMC).trim();
      const jxdd = toStr(it.JXDD);
      const parts = jxdd.split(',');
      const position = (parts[parts.length - 1] || '').trim();
      const day = parseInt(it.SKXQ, 10);
      const startSection = parseInt(it.SKJC, 10);
      const span = parseInt(it.CXJC, 10);
      const endSection = startSection + (isNaN(span) ? 1 : span) - 1;
      const weeks = weeksFrom(it);
      if (!name || !(day >= 1 && day <= 7) || !(startSection >= 1) ||
          !(endSection >= startSection) || endSection > 20 || !weeks.length) {
        bad++;
        return;
      }
      raw.push({
        name: name, teacher: toStr(it.JSXM).trim(), position: position, day: day,
        startSection: startSection, endSection: endSection, weeks: weeks
      });
    });
    return { courses: mergeCourses(raw), bad: bad };
  }

  // 先合并连续节次，再按同课同节次并周次
  function mergeCourses(raw) {
    const step = [];
    raw.forEach(function (c) {
      let hit = null;
      for (let i = 0; i < step.length; i++) {
        const a = step[i];
        if (a.name === c.name && a.teacher === c.teacher && a.position === c.position &&
            a.day === c.day && a.weeks.join(',') === c.weeks.join(',') &&
            a.endSection + 1 === c.startSection) {
          hit = a;
          break;
        }
      }
      if (hit) hit.endSection = c.endSection;
      else step.push({
        name: c.name, teacher: c.teacher, position: c.position, day: c.day,
        startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice()
      });
    });

    const map = {};
    step.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
      if (!map[key]) map[key] = c;
      else {
        c.weeks.forEach(function (w) {
          if (map[key].weeks.indexOf(w) < 0) map[key].weeks.push(w);
        });
      }
    });
    const list = Object.keys(map).map(function (k) {
      const c = map[k];
      c.weeks.sort(function (a, b) { return a - b; });
      return c;
    });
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
      post('/card/classSchedule/getClassbyUserInfo', {
        schoolYear: sem.schoolYear, semester: sem.semester, learnWeek: '1'
      }),
      post('/card/classSchedule/getDatebyLearnweek', {
        SCHOOL_YEAR: sem.schoolYear, SEMESTER: sem.semester, learnWeek: '1'
      })
    ]);
    const raw = Array.isArray(r[0]) ? r[0] : (r[0] && Array.isArray(r[0].data) ? r[0].data : []);
    if (!raw.length) throw new Error('该学期未查到课程（' + sem.label + '）');

    const result = normalizeCourses(raw);
    const courses = result.courses;
    if (!courses.length) {
      throw new Error('课程解析结果为空（原始 ' + raw.length + ' 条，跳过 ' + result.bad + ' 条）');
    }

    const names = [];
    courses.forEach(function (c) { if (names.indexOf(c.name) < 0) names.push(c.name); });

    let tip = '学期：' + sem.label + '\n课程：' + names.length + ' 门（' + courses.length + ' 条安排）';
    if (result.bad) tip += '\n跳过异常：' + result.bad + ' 条';
    tip += '\n作息：' + SLOTS.length + ' 节';
    const ok = await alertBox('确认导入', tip + '\n\n导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);

    const startDate = r[1] && r[1].date1 ? toStr(r[1].date1).replace(/\./g, '-').slice(0, 10) : '';
    if (startDate) await saveConfig({ semesterStartDate: startDate });
    await saveSlots(SLOTS);

    toast('已导入 ' + names.length + ' 门课程（' + courses.length + ' 条安排）' +
      (result.bad ? '，跳过 ' + result.bad + ' 条异常数据' : ''));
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
