// 安徽文达信息工程学院（青果 KINGOSOFT）整学期课表适配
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

  const BASE = location.origin;

  // 青果页面是 GBK，必须按响应头 charset 解码
  async function decodeResponse(res) {
    const buf = await res.arrayBuffer();
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const m = ct.match(/charset\s*=\s*([\w-]+)/);
    let enc = m ? m[1].replace(/["']/g, '') : 'utf-8';
    if (/gbk|gb2312|gb18030/i.test(enc)) enc = 'gbk';
    try { return new TextDecoder(enc).decode(buf); }
    catch (e) { return new TextDecoder('utf-8').decode(buf); }
  }

  // 学年学期下拉由 droplist 接口动态填充，学期取页面当前学年学期
  async function fetchAcademicOptions() {
    const pageRes = await fetch(BASE + '/student/xkjg.wdkb.jsp', { credentials: 'same-origin' });
    if (!pageRes.ok) throw new Error('个人课表页请求失败（HTTP ' + pageRes.status + '），请重新登录教务系统');
    const doc = new DOMParser().parseFromString(await decodeResponse(pageRes), 'text/html');
    const xhEl = doc.querySelector('#xh');
    let xh = xhEl ? (xhEl.value || '').trim() : '';

    const listRes = await fetch(BASE + '/frame/droplist/getDropLists.action', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'comboBoxName=StMsXnxqDxDesc&paramValue=&isYXB=0&isCDDW=0&isXQ=0&isDJKSLB=0&isZY=0'
    });
    let options = [];
    try { options = JSON.parse(await decodeResponse(listRes)) || []; } catch (e) {}
    if (!options.length) {
      const sel = doc.querySelector('#xnxq');
      if (sel) options = Array.prototype.slice.call(sel.options).map(function (o) { return { code: o.value, name: o.text }; });
    }
    options = options.filter(function (o) { return o && o.code && o.name && /^\d+-\d+$/.test(o.code); });

    let current = '';
    try {
      const tRes = await fetch(BASE + '/jw/common/showYearTerm.action', {
        method: 'POST', credentials: 'same-origin', body: ''
      });
      const t = JSON.parse(await decodeResponse(tRes));
      current = String(t.xn) + '-' + String(t.xqM);
      if (!xh && t.userCode) xh = String(t.userCode);
    } catch (e) {}

    let defaultIndex = 0;
    for (let i = 0; i < options.length; i++) {
      if (options[i].code === current) { defaultIndex = i; break; }
    }
    return { options: options, defaultIndex: defaultIndex, xh: xh };
  }

  // 展开 "1-16,18" 并过滤单双周
  function expandWeeks(str, parity) {
    const out = [];
    String(str).split(/[,，]/).forEach(function (part) {
      const seg = part.trim();
      if (!seg) return;
      let a;
      let b;
      if (seg.indexOf('-') >= 0) {
        const p = seg.split('-');
        a = parseInt(p[0], 10);
        b = parseInt(p[1], 10);
      } else {
        a = b = parseInt(seg, 10);
      }
      if (!Number.isInteger(a) || !Number.isInteger(b)) return;
      if (a > b) { const t = a; a = b; b = t; }
      for (let w = a; w <= b; w++) {
        if (w < 1 || w > 30) continue;
        if (parity === '单' && w % 2 === 0) continue;
        if (parity === '双' && w % 2 === 1) continue;
        out.push(w);
      }
    });
    return Array.from(new Set(out)).sort(function (x, y) { return x - y; });
  }

  // 列表视图：一行一课，上课时间列里写着「周次 星期[节次] 地点」
  async function fetchCourses(xn, xq, xh) {
    const params = 'xn=' + encodeURIComponent(xn) + '&xq=' + encodeURIComponent(xq) + '&xh=' + encodeURIComponent(xh);
    const url = BASE + '/wsxk/xkjg.ckdgxsxdkchj_data10319.jsp?params=' + encodeURIComponent(btoa(params));
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('课表数据请求失败（HTTP ' + res.status + '）');
    const doc = new DOMParser().parseFromString(await decodeResponse(res), 'text/html');
    const codeCells = Array.prototype.slice.call(doc.querySelectorAll('td[name="kcdm"]'));
    if (!codeCells.length) throw new Error('课表数据为空，可能登录已失效或该学期无课');

    const list = [];
    let noTime = 0;
    const dayMap = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
    const segRe = /(\d+(?:-\d+)?(?:[,，]\d+(?:-\d+)?)*)\s*(单|双)?\s*周\s*([一二三四五六日天])\s*[\[【]\s*(\d+)\s*[-—~至]\s*(\d+)\s*[\]】]\s*([^；;]*)/g;

    codeCells.forEach(function (cell) {
      const tr = cell.closest('tr');
      if (!tr) return;
      const tds = Array.prototype.slice.call(tr.querySelectorAll('td'));
      const table = tr.closest('table');
      let header = [];
      if (table) {
        header = Array.prototype.slice.call(table.querySelectorAll('thead td')).map(function (td) {
          return td.textContent.replace(/\s+/g, '');
        });
      }
      const idxOf = function (kw, fb) {
        const k = header.findIndex(function (t) { return t.indexOf(kw) >= 0; });
        return k >= 0 ? k : fb;
      };
      const iName = idxOf('课程', 2);
      const iTeacher = idxOf('教师', 6);
      const iTime = idxOf('上课时间', 10);
      if (tds.length <= Math.max(iName, iTeacher, iTime)) return;

      const name = tds[iName].textContent.replace(/^\[[^\]]*\]\s*/, '').replace(/\s+/g, ' ').trim();
      const teacher = tds[iTeacher].textContent.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
      const rawTime = tds[iTime].textContent.replace(/\u2002/g, ' ').trim();
      if (!name) return;

      let hit = 0;
      let m;
      segRe.lastIndex = 0;
      while ((m = segRe.exec(rawTime)) !== null) {
        const weeks = expandWeeks(m[1], m[2]);
        const day = dayMap[m[3]];
        const s = parseInt(m[4], 10);
        const e = parseInt(m[5], 10);
        const pos = (m[6] || '').replace(/[（(]\s*\d+\s*[)）]\s*$/, '').replace(/\*+\s*$/, '').replace(/\s+/g, ' ').trim();
        if (!weeks.length || !day || !Number.isInteger(s) || !Number.isInteger(e)) continue;
        if (s < 1 || s > 20 || e < s || e > 20) continue;
        list.push({ name: name, teacher: teacher, position: pos, day: day, startSection: s, endSection: e, weeks: weeks });
        hit++;
      }
      if (!hit) noTime++;
    });
    return { list: list, noTime: noTime };
  }

  function normalizeCourses(list) {
    const valid = [];
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (c) {
      const weeks = Array.isArray(c.weeks)
        ? Array.from(new Set(c.weeks.filter(function (w) { return Number.isInteger(w) && w >= 1 && w <= 30; }))).sort(function (a, b) { return a - b; })
        : [];
      if (!c.name || !Number.isInteger(c.day) || c.day < 1 || c.day > 7 ||
          !Number.isInteger(c.startSection) || !Number.isInteger(c.endSection) ||
          c.startSection < 1 || c.endSection > 20 || c.endSection < c.startSection || !weeks.length) {
        bad++; return;
      }
      valid.push({
        name: c.name, position: c.position || '', teacher: c.teacher || '',
        day: c.day, startSection: c.startSection, endSection: c.endSection, weeks: weeks
      });
    });
    const sameKey = function (a, b) {
      return a.name === b.name && a.teacher === b.teacher && a.position === b.position && a.day === b.day;
    };
    const sameWeeks = function (a, b) { return a.weeks.join(',') === b.weeks.join(','); };
    valid.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    // 阶段一：同课同周次且节次相邻 -> 合并
    const phase1 = [];
    valid.forEach(function (c) {
      for (let i = 0; i < phase1.length; i++) {
        const o = phase1[i];
        if (sameKey(o, c) && sameWeeks(o, c) && c.startSection === o.endSection + 1) {
          o.endSection = c.endSection;
          return;
        }
      }
      phase1.push(Object.assign({}, c, { weeks: c.weeks.slice() }));
    });
    // 阶段二：同课同节次 -> 周次并集
    const out = [];
    phase1.forEach(function (c) {
      for (let i = 0; i < out.length; i++) {
        const o = out[i];
        if (sameKey(o, c) && o.startSection === c.startSection && o.endSection === c.endSection) {
          o.weeks = Array.from(new Set(o.weeks.concat(c.weeks))).sort(function (a, b) { return a - b; });
          return;
        }
      }
      out.push(c);
    });
    return { courses: out, bad: bad };
  }

  async function runImportFlow() {
    const ac = await fetchAcademicOptions();
    if (!ac.options.length) throw new Error('未找到学年学期选项，请重新登录教务系统');
    const opt = ac.options[ac.defaultIndex];
    if (!opt) throw new Error('学年学期选择无效');
    const parts = String(opt.code).split('-');
    const xn = parts[0];
    const xq = parts[1];
    if (!xn || xq === undefined) throw new Error('学年学期代码格式异常');
    if (!ac.xh) throw new Error('未取到学号，无法查询课表');

    toast('正在读取课表…');
    const raw = await fetchCourses(xn, xq, ac.xh);
    const result = normalizeCourses(raw.list);
    // 先报错再确认，失败路径不能被确认框卡住
    if (!result.courses.length) {
      throw new Error('该学期未解析到课程（课程 ' + raw.list.length + ' 条，无上课时间 ' + raw.noTime + ' 条）');
    }

    const skipped = result.bad + raw.noTime;
    let tip = '学期：' + opt.name + '\n课程：' + result.courses.length + ' 条';
    if (skipped) tip += '\n跳过：' + skipped + ' 条信息不全';
    const ok = await alert('确认导入', tip + '\n\n作息未包含，使用默认时间。导入会覆盖当前课表。', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(result.courses);

    toast('已导入 ' + result.courses.length + ' 条课程' + (skipped ? '，跳过 ' + skipped + ' 条异常' : ''));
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
