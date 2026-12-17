// 合肥经济学院（正方 xskbcx 课表，校内教务经 webvpn 访问）课表适配脚本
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

  const GNMKDM = 'N253508';
  // 教务常被 webvpn 改写成 /http/webvpn<token>/kbcx/…，按当前目录拼接口，token 不写死
  const HERE = location.pathname;
  const DIR = HERE.indexOf('/kbcx/') >= 0 ? HERE.slice(0, HERE.lastIndexOf('/') + 1) : '/jwglxt/kbcx/';
  const PAGE_URL = location.origin + DIR + 'xskbcx_cxXskbcxIndex.html?gnmkdm=' + GNMKDM + '&layout=default';
  const KB_URL = location.origin + DIR + 'xskbcx_cxXsgrkb.html?gnmkdm=' + GNMKDM + '&enlink-vpn';
  const RJC_URL = location.origin + DIR + 'xskbcx_cxRjc.html?gnmkdm=' + GNMKDM + '&enlink-vpn';

  function readOptions(root, sel) {
    const node = root.querySelector(sel);
    if (!node) return [];
    const out = [];
    Array.prototype.forEach.call(node.querySelectorAll('option'), function (o) {
      const value = (o.value || '').trim();
      const text = (o.textContent || '').trim();
      if (!value || !text) return;
      out.push({ value: value, text: text, selected: !!o.selected || o.hasAttribute('selected') });
    });
    return out;
  }

  // 课表查询页就是当前页面时直接读下拉框，否则再拉一次查询页
  async function fetchAcademicOptions() {
    let years = readOptions(document, '#xnm');
    let terms = readOptions(document, '#xqm');
    if (!years.length || !terms.length) {
      const res = await fetch(PAGE_URL, { credentials: 'include' });
      if (!res.ok) throw new Error('课表查询页读取失败（HTTP ' + res.status + '），请重新登录教务系统');
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      years = readOptions(doc, '#xnm');
      terms = readOptions(doc, '#xqm');
    }
    if (!years.length || !terms.length) throw new Error('未找到学年/学期下拉框（xnm/xqm），请确认已登录教务系统');
    let yi = 0;
    let ti = 0;
    years.forEach(function (o, i) { if (o.selected) yi = i; });
    terms.forEach(function (o, i) { if (o.selected) ti = i; });
    return { years: years, terms: terms, yi: yi, ti: ti };
  }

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

  async function fetchCourses(xnm, xqm) {
    const j = await post(KB_URL, { xnm: xnm, xqm: xqm, kzlx: 'ck', xsdm: '', kclbdm: '', kclxdm: '' });
    const list = j && Array.isArray(j.kbList) ? j.kbList : [];
    const campus = list.filter(function (x) { return x && x.xqh_id; })[0];
    return { list: list, xqhId: (j && j.xsxx && j.xsxx.xqh_id) || (campus ? campus.xqh_id : '') };
  }

  // 作息：节次接口实时读取，不写死
  async function fetchTimeSlots(xnm, xqm, xqhId) {
    if (!xqhId) return [];
    const rows = await post(RJC_URL, { xnm: xnm, xqm: xqm, xqh_id: xqhId });
    if (!Array.isArray(rows)) return [];
    const slots = [];
    rows.forEach(function (r) {
      const n = parseInt(r && r.jcmc, 10);
      const s = String((r && r.qssj) || '').slice(0, 5);
      const e = String((r && r.jssj) || '').slice(0, 5);
      if (n >= 1 && n <= 20 && /^\d{1,2}:\d{2}$/.test(s) && /^\d{1,2}:\d{2}$/.test(e)) {
        slots.push({ number: n, startTime: s, endTime: e });
      }
    });
    slots.sort(function (a, b) { return a.number - b.number; });
    return slots;
  }

  // oldzc 是周次位掩码，缺失时退回 zcd 周次描述
  function parseWeeks(oldzc, zcd) {
    const mask = parseInt(oldzc, 10);
    if (isFinite(mask) && mask > 0) {
      const ws = [];
      for (let b = 0; b < 30; b++) if (mask & (1 << b)) ws.push(b + 1);
      if (ws.length) return ws;
    }
    const set = new Set();
    String(zcd || '').split(/[,，、;；]/).forEach(function (part) {
      const odd = part.indexOf('单') >= 0;
      const even = part.indexOf('双') >= 0;
      const re = /(\d{1,2})(?:\s*[-~—至]\s*(\d{1,2}))?/g;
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
    return Array.from(set).sort(function (x, y) { return x - y; });
  }

  function parseSections(v) {
    const nums = String(v == null ? '' : v).match(/\d+/g);
    if (!nums || !nums.length) return null;
    const start = parseInt(nums[0], 10);
    const end = parseInt(nums[nums.length - 1], 10);
    if (!isFinite(start) || !isFinite(end) || start < 1 || end < start || end > 20) return null;
    return { startSection: start, endSection: end };
  }

  function normalizeCourses(list) {
    const valid = [];
    let bad = 0;
    (Array.isArray(list) ? list : []).forEach(function (it) {
      if (!it) { bad++; return; }
      const name = String(it.kcmc || '').trim();
      const day = parseInt(it.xqj, 10);
      const sec = parseSections(it.jcs || it.jcor || it.jc);
      const weeks = parseWeeks(it.oldzc, it.zcd);
      if (!name || !sec || !(day >= 1 && day <= 7) || !weeks.length) { bad++; return; }
      const position = String(it.cdmc || '').trim();
      valid.push({
        name: name,
        position: /未排|无楼/.test(position) ? '' : position,
        teacher: String(it.xm || '').trim(),
        day: day,
        startSection: sec.startSection,
        endSection: sec.endSection,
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
    const yi = await select('选择学年', ac.years.map(function (o) { return o.text; }), ac.yi);
    if (yi === null) { toast('已取消，未导入'); return; }
    const ti = await select('选择学期', ac.terms.map(function (o) { return o.text; }), ac.ti);
    if (ti === null) { toast('已取消，未导入'); return; }
    const year = ac.years[yi];
    const term = ac.terms[ti];
    if (!year || !term) throw new Error('学年/学期选择无效');
    const label = year.text + ' ' + term.text;

    toast('正在读取课表…');
    const courseData = await fetchCourses(year.value, term.value);
    if (!courseData.list.length) throw new Error('该学期未查到课程（' + label + '）');

    const slots = await fetchTimeSlots(year.value, term.value, courseData.xqhId).catch(function () { return []; });
    const result = normalizeCourses(courseData.list);
    const courses = result.courses;
    if (!courses.length) {
      throw new Error('课程解析结果为空（原始 ' + courseData.list.length + ' 条，异常 ' + result.bad + ' 条）');
    }

    let tip = '学期：' + label + '，课程 ' + courses.length + ' 门';
    if (result.bad) tip += '，跳过 ' + result.bad + ' 条信息不全';
    if (slots.length) tip += '，作息 ' + slots.length + ' 节';
    const ok = await alert('确认导入', tip + '。是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await save('saveImportedCourses', courses, '课程');
    if (slots.length) await save('savePresetTimeSlots', slots, '作息');

    toast('已导入 ' + courses.length + ' 门课程（' + label + '）' +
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
