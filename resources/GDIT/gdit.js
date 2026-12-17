// 广东科学技术职业学院（jw.gdit.edu.cn 正方 jwglxt）课表适配脚本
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

  const GNMKDM = 'N2151';
  const INDEX_URL = location.origin + '/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=' + GNMKDM + '&layout=default';
  const KB_URL = location.origin + '/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=' + GNMKDM;
  const RJC_URL = location.origin + '/jwglxt/kbcx/xskbcx_cxRjc.html?gnmkdm=' + GNMKDM;

  async function post(url, params) {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: new URLSearchParams(params).toString()
    });
    if (!res.ok) throw new Error('接口请求失败（HTTP ' + res.status + '）');
    const text = await res.text();
    if (!text) throw new Error('接口无响应，可能登录已失效');
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error('接口返回非 JSON，可能登录已失效');
    }
  }

  // 课表页结构不规范，优先正则取 option，失败再走 DOM
  function parseSelect(html, id) {
    const re = new RegExp('<select\\b[^>]*\\bid=["\']?' + id + '["\']?[^>]*>([\\s\\S]*?)<\\/select>', 'i');
    const block = html.match(re);
    if (!block) return null;
    const values = [];
    const labels = [];
    let def = -1;
    const optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let m;
    while ((m = optRe.exec(block[1])) !== null) {
      const attrs = m[1] || '';
      const label = String(m[2] || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
      const vm = attrs.match(/value\s*=\s*["']([^"']*)["']/i) || attrs.match(/value\s*=\s*([^\s>]+)/i);
      const value = vm ? String(vm[1]).trim() : '';
      if (!value) continue;
      if (/\bselected\b/i.test(attrs)) def = values.length;
      values.push(value);
      labels.push(label || value);
    }
    if (!values.length) return null;
    return { values: values, labels: labels, def: def < 0 ? 0 : def };
  }

  function readSelect(sel) {
    if (!sel) return null;
    const values = [];
    const labels = [];
    let def = 0;
    Array.prototype.forEach.call(sel.querySelectorAll('option'), function (o) {
      const value = (o.value || '').trim();
      if (!value) return;
      if (o.selected) def = values.length;
      values.push(value);
      labels.push((o.textContent || '').trim() || value);
    });
    return values.length ? { values: values, labels: labels, def: def } : null;
  }

  async function fetchAcademicOptions() {
    const res = await fetch(INDEX_URL, { credentials: 'include' });
    if (!res.ok) throw new Error('课表查询页读取失败（HTTP ' + res.status + '），请重新登录教务系统');
    const html = await res.text();
    if (!html || html.indexOf('xnm') < 0) throw new Error('课表查询页未正常返回，可能登录已失效');
    let years = parseSelect(html, 'xnm');
    let terms = parseSelect(html, 'xqm');
    if (!years || !terms) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      years = years || readSelect(doc.querySelector('#xnm'));
      terms = terms || readSelect(doc.querySelector('#xqm'));
    }
    if (!years || !years.values.length) throw new Error('未找到学年下拉框（xnm）');
    if (!terms || !terms.values.length) throw new Error('未找到学期下拉框（xqm）');
    return { years: years, terms: terms };
  }

  async function fetchCourses(xnm, xqm) {
    const j = await post(KB_URL, { xnm: xnm, xqm: xqm, kzlx: 'ck', xsdm: '', kclbdm: '', kclxdm: '' });
    return j && Array.isArray(j.kbList) ? j.kbList : [];
  }

  // 作息：节次接口实时读取，不写死；该校区参数固定为 xqh_id=1
  async function fetchTimeSlots(xnm, xqm, xqhId) {
    const rows = await post(RJC_URL, { xnm: xnm, xqm: xqm, xqh_id: xqhId });
    if (!Array.isArray(rows)) return [];
    return rows.map(function (r) {
      return {
        number: parseInt(r && r.jcmc, 10),
        startTime: String((r && r.qssj) || '').slice(0, 5),
        endTime: String((r && r.jssj) || '').slice(0, 5)
      };
    }).filter(function (s) {
      return s.number >= 1 && s.number <= 20 &&
        /^\d{1,2}:\d{2}$/.test(s.startTime) && /^\d{1,2}:\d{2}$/.test(s.endTime);
    });
  }

  // 同一节次存在多套作息时，取覆盖次数最多的那套
  function pickTimeSlots(rows) {
    const byNumber = new Map();
    rows.forEach(function (s) {
      if (!byNumber.has(s.number)) byNumber.set(s.number, new Map());
      const m = byNumber.get(s.number);
      const k = s.startTime + '|' + s.endTime;
      if (!m.has(k)) m.set(k, { count: 0, startTime: s.startTime, endTime: s.endTime });
      m.get(k).count++;
    });
    const out = [];
    byNumber.forEach(function (m, num) {
      let best = null;
      m.forEach(function (v) { if (!best || v.count > best.count) best = v; });
      if (best) out.push({ number: num, startTime: best.startTime, endTime: best.endTime });
    });
    return out.sort(function (a, b) { return a.number - b.number; });
  }

  function parseSections(v) {
    const s = String(v == null ? '' : v);
    let m = s.match(/(\d+)\s*[-~—到]\s*(\d+)/);
    if (m) {
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      if (a < 1 || b < a || b > 20) return null;
      return { startSection: a, endSection: b };
    }
    m = s.match(/\d+/);
    if (m) {
      const a = parseInt(m[0], 10);
      if (a < 1 || a > 20) return null;
      return { startSection: a, endSection: a };
    }
    return null;
  }

  function parseWeeks(zcd) {
    const set = new Set();
    String(zcd == null ? '' : zcd).split(/[,，、;；]/).forEach(function (part) {
      const odd = part.indexOf('单') >= 0;
      const even = part.indexOf('双') >= 0;
      const re = /(\d{1,2})(?:\s*[-~—至到]\s*(\d{1,2}))?/g;
      let m;
      while ((m = re.exec(part)) !== null) {
        let a = parseInt(m[1], 10);
        let b = m[2] ? parseInt(m[2], 10) : a;
        if (b < a) { const t = a; a = b; b = t; }
        for (let w = Math.max(1, a); w <= b && w <= 30; w++) {
          if (odd && w % 2 === 0) continue;
          if (even && w % 2 === 1) continue;
          set.add(w);
        }
      }
    });
    return Array.from(set).sort(function (a, b) { return a - b; });
  }

  function normalizeCourses(list) {
    const bad = { section: 0, day: 0, weeks: 0 };
    const raw = [];
    (Array.isArray(list) ? list : []).forEach(function (it) {
      if (!it) { bad.section++; return; }
      const name = String(it.kcmc || '').trim();
      if (!name) { bad.section++; return; }
      const sec = parseSections(it.jcor || it.jcs || it.jc);
      if (!sec) { bad.section++; return; }
      const day = parseInt(it.xqj, 10);
      if (!(day >= 1 && day <= 7)) { bad.day++; return; }
      const weeks = parseWeeks(it.zcd);
      if (!weeks.length) { bad.weeks++; return; }
      raw.push({
        name: name,
        teacher: String(it.xm || '').trim(),
        position: String(it.cdmc || '').trim(),
        day: day,
        startSection: sec.startSection,
        endSection: sec.endSection,
        weeks: weeks
      });
    });

    const sameWeeks = function (a, b) {
      return a.length === b.length && a.every(function (v, i) { return v === b[i]; });
    };

    // 同一门课同周次且节次连续 → 合并节次
    const stage1 = [];
    raw.forEach(function (c) {
      let done = false;
      for (let i = 0; i < stage1.length; i++) {
        const e = stage1[i];
        if (e.name !== c.name || e.teacher !== c.teacher || e.position !== c.position || e.day !== c.day) continue;
        if (!sameWeeks(e.weeks, c.weeks)) continue;
        if (e.endSection + 1 === c.startSection) { e.endSection = c.endSection; done = true; break; }
        if (c.endSection + 1 === e.startSection) { e.startSection = c.startSection; done = true; break; }
      }
      if (!done) {
        stage1.push({
          name: c.name, teacher: c.teacher, position: c.position,
          day: c.day, startSection: c.startSection, endSection: c.endSection, weeks: c.weeks.slice()
        });
      }
    });

    // 同一门课同节次 → 周次取并集
    const map = new Map();
    stage1.forEach(function (c) {
      const k = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('\u0001');
      if (map.has(k)) {
        const e = map.get(k);
        e.weeks = Array.from(new Set(e.weeks.concat(c.weeks))).sort(function (a, b) { return a - b; });
      } else {
        map.set(k, Object.assign({}, c, { weeks: c.weeks.slice() }));
      }
    });

    const courses = Array.from(map.values());
    courses.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return { courses: courses, bad: bad };
  }

  async function runImportFlow() {
    const ac = await fetchAcademicOptions();
    const yi = await select('选择学年', ac.years.labels, ac.years.def);
    if (yi === null) { toast('已取消，未导入'); return; }
    const ti = await select('选择学期', ac.terms.labels, ac.terms.def);
    if (ti === null) { toast('已取消，未导入'); return; }
    const xnm = ac.years.values[yi];
    const xqm = ac.terms.values[ti];
    if (!xnm || !xqm) throw new Error('学年/学期选择无效');
    const label = ac.years.labels[yi] + ' ' + ac.terms.labels[ti];

    toast('正在读取课表…');
    const res = await Promise.all([
      fetchCourses(xnm, xqm),
      fetchTimeSlots(xnm, xqm, '1').catch(function () { return []; })
    ]);
    const kbList = res[0];
    if (!kbList.length) throw new Error('该学期未查到课程（' + label + '）');

    const slots = pickTimeSlots(res[1]);
    const norm = normalizeCourses(kbList);
    const courses = norm.courses;
    if (!courses.length) throw new Error('课程解析结果为空，未导入');

    const badTotal = norm.bad.section + norm.bad.day + norm.bad.weeks;
    let tip = '学期：' + label + '，课程 ' + courses.length + ' 门';
    if (badTotal) tip += '，跳过 ' + badTotal + ' 条信息不全';
    if (slots.length) tip += '，作息 ' + slots.length + ' 节';
    const ok = await alert('确认导入', tip + '。是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await save('saveImportedCourses', courses, '课程');
    if (slots.length) await save('savePresetTimeSlots', slots, '作息');

    toast('已导入 ' + courses.length + ' 门课程（' + label + '）' +
      (badTotal ? '，跳过 ' + badTotal + ' 条异常' : ''));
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
