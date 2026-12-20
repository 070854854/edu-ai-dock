(async function main() {
  const BP = typeof shiguangBridgePromise !== 'undefined' ? await shiguangBridgePromise : null;
  const BD = typeof shiguangBridge !== 'undefined' ? shiguangBridge : null;

  function toast(msg) {
    if (BD && typeof BD.showToast === 'function') {
      try { BD.showToast(msg); return; } catch (e) { return; }
    }
    try {
      const r = BP && typeof BP.showToast === 'function' ? BP.showToast(msg) : null;
      if (r && typeof r.catch === 'function') r.catch(function () {});
    } catch (e) {}
  }

  async function alert(title, content, confirmText) {
    if (!BP || typeof BP.showAlert !== 'function') return true;
    return (await BP.showAlert(title, content, confirmText || '确定')) !== false;
  }

  // 只有一个选项时直接使用，不再弹选择框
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

  async function saveCourses(courses) {
    if (!BP || typeof BP.saveImportedCourses !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP.saveImportedCourses(JSON.stringify(courses));
    if (ok === false || ok === 'false' || ok === null) throw new Error('课程保存失败');
  }

  async function saveTimeSlots(slots) {
    if (!BP || typeof BP.savePresetTimeSlots !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP.savePresetTimeSlots(JSON.stringify(slots));
    if (ok === false || ok === 'false' || ok === null) throw new Error('作息保存失败');
  }

  function finish() {
    if (BD && typeof BD.notifyTaskCompletion === 'function') {
      try { BD.notifyTaskCompletion(); } catch (e) {}
    }
  }

  const BASE = location.origin + '/jwglxt';
  const GN = 'N2151';
  const INDEX_URL = BASE + '/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=' + GN + '&layout=default';
  const KB_URL = BASE + '/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=' + GN;
  const JC_URL = BASE + '/kbcx/xskbcx_cxRjc.html?gnmkdm=' + GN;

  function postForm(url, params) {
    return fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams(params).toString()
    });
  }

  // 课表页含自闭合 script，DOMParser 会吞掉后面的节点，这里直接按文本解析 select
  function parseSelectHtml(html, id) {
    const re = new RegExp('<select[^>]*id=["\']' + id + '["\'][\\s\\S]*?</select>', 'i');
    const m = String(html || '').match(re);
    if (!m) return null;
    const ore = /<option([^>]*)>([\s\S]*?)<\/option>/gi;
    const out = [];
    let om;
    while ((om = ore.exec(m[0])) !== null) {
      const attrs = om[1] || '';
      const vm = attrs.match(/value\s*=\s*["']([^"']*)["']/i);
      const value = vm ? vm[1].trim() : '';
      const text = String(om[2] || '').replace(/<[^>]*>/g, '').trim();
      if (!value || !text || /^-{2,}/.test(text)) continue;
      out.push({ value: value, text: text, sel: /\bselected\b/i.test(attrs) });
    }
    return out;
  }

  // 兜底：直接读当前页面里的下拉框
  function readSelectFromPage(id) {
    if (typeof document === 'undefined') return null;
    const sel = document.querySelector('#' + id);
    if (!sel) return null;
    const out = [];
    Array.prototype.slice.call(sel.querySelectorAll('option')).forEach(function (o) {
      const value = (o.value || '').trim();
      const text = (o.textContent || '').trim();
      if (!value || !text || /^-{2,}/.test(text)) return;
      out.push({ value: value, text: text, sel: !!o.selected });
    });
    return out.length ? out : null;
  }

  function pickDefault(opts) {
    for (let i = 0; i < opts.length; i++) if (opts[i].sel) return i;
    return 0;
  }

  async function fetchAcademicOptions() {
    const res = await fetch(INDEX_URL, { credentials: 'include' });
    if (!res.ok) throw new Error('课表查询页读取失败（HTTP ' + res.status + '），请重新登录教务系统');
    const html = await res.text();
    if (!html || html.length < 200) throw new Error('课表查询页读取失败，请重新登录教务系统');
    const yOpts = parseSelectHtml(html, 'xnm');
    const tOpts = parseSelectHtml(html, 'xqm');
    const years = yOpts && yOpts.length ? yOpts : readSelectFromPage('xnm');
    const terms = tOpts && tOpts.length ? tOpts : readSelectFromPage('xqm');
    if (!years || !years.length || !terms || !terms.length) throw new Error('未找到学年/学期下拉框（xnm/xqm）');
    return { years: years, terms: terms, yearDef: pickDefault(years), termDef: pickDefault(terms) };
  }

  async function fetchTimetable(sem) {
    const res = await postForm(KB_URL, {
      xnm: sem.xnm, xqm: sem.xqm, kzlx: 'ck', xsdm: '', kclbdm: '', kclxdm: ''
    });
    if (!res.ok) throw new Error('课表请求失败（HTTP ' + res.status + '）');
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { throw new Error('课表接口返回非 JSON（可能登录已失效）'); }
    if (!data || !Array.isArray(data.kbList)) throw new Error('课表接口未返回 kbList');
    return data;
  }

  async function fetchTimeSlots(sem, xqhId) {
    if (!xqhId) return [];
    const res = await postForm(JC_URL, { xnm: sem.xnm, xqm: sem.xqm, xqh_id: xqhId });
    if (!res.ok) return [];
    let list = null;
    try { list = JSON.parse(await res.text()); } catch (e) { return []; }
    if (!Array.isArray(list)) return [];
    const slots = [];
    list.forEach(function (it) {
      const n = parseInt(it.jcmc, 10);
      const s = String(it.qssj || '').trim();
      const e = String(it.jssj || '').trim();
      if (Number.isInteger(n) && n >= 1 && n <= 20 && /^\d{1,2}:\d{2}$/.test(s) && /^\d{1,2}:\d{2}$/.test(e)) {
        slots.push({ number: n, startTime: s, endTime: e });
      }
    });
    slots.sort(function (a, b) { return a.number - b.number; });
    return slots;
  }

  function parseWeeks(zcd) {
    const out = new Set();
    String(zcd || '').split(/[,，、;；]/).forEach(function (seg) {
      const onlyOdd = seg.indexOf('单') >= 0;
      const onlyEven = seg.indexOf('双') >= 0;
      const re = /(\d{1,2})\s*(?:[-—~至]\s*(\d{1,2}))?/g;
      let m;
      while ((m = re.exec(seg))) {
        let a = parseInt(m[1], 10);
        let b = m[2] ? parseInt(m[2], 10) : a;
        if (isNaN(a) || isNaN(b)) continue;
        if (b < a) { const t = a; a = b; b = t; }
        for (let w = Math.max(1, a); w <= b && w <= 30; w++) {
          if (onlyOdd && w % 2 === 0) continue;
          if (onlyEven && w % 2 === 1) continue;
          out.add(w);
        }
      }
    });
    return Array.from(out).sort(function (x, y) { return x - y; });
  }

  function parseSections(raw) {
    const nums = String(raw || '').match(/\d+/g);
    if (!nums || !nums.length) return null;
    const s = parseInt(nums[0], 10);
    const e = parseInt(nums[nums.length - 1], 10);
    if (isNaN(s) || isNaN(e) || s < 1 || e < s) return null;
    return { startSection: s, endSection: e };
  }

  function collectCourses(kb) {
    const raw = [];
    (Array.isArray(kb.kbList) ? kb.kbList : []).forEach(function (it) {
      if (!it) return;
      const sec = parseSections(it.jcs || it.jc || it.jcor);
      raw.push({
        name: String(it.kcmc || '').trim(),
        position: String(it.cdmc || it.cdbh || '').trim(),
        teacher: String(it.xm || '').trim(),
        day: parseInt(it.xqj, 10),
        startSection: sec ? sec.startSection : NaN,
        endSection: sec ? sec.endSection : NaN,
        weeks: parseWeeks(it.zcd)
      });
    });
    // 实践课接口不含星期/节次，按对话中用户确认的「周一到周五、1-8 节」展开
    (Array.isArray(kb.sjkList) ? kb.sjkList : []).forEach(function (it) {
      if (!it) return;
      const weeks = parseWeeks(it.qsjsz || it.sjkcgs);
      for (let d = 1; d <= 5; d++) {
        raw.push({
          name: String(it.kcmc || '').trim(),
          position: '',
          teacher: String(it.jsxm || '').trim(),
          day: d,
          startSection: 1,
          endSection: 8,
          weeks: weeks.slice()
        });
      }
    });
    return raw;
  }

  function mergeCourses(list) {
    const map = new Map();
    list.forEach(function (c) {
      const key = [c.name, c.teacher, c.position, c.day, c.startSection, c.endSection].join('|');
      if (!map.has(key)) {
        map.set(key, {
          name: c.name, position: c.position, teacher: c.teacher,
          day: c.day, startSection: c.startSection, endSection: c.endSection,
          weeks: c.weeks.slice()
        });
      } else {
        const hit = map.get(key);
        hit.weeks = Array.from(new Set(hit.weeks.concat(c.weeks))).sort(function (a, b) { return a - b; });
      }
    });
    const arr = Array.from(map.values());
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < arr.length && !merged; i++) {
        for (let j = 0; j < arr.length && !merged; j++) {
          if (i === j) continue;
          const a = arr[i];
          const b = arr[j];
          if (a.name === b.name && a.teacher === b.teacher && a.position === b.position &&
              a.day === b.day && a.endSection + 1 === b.startSection &&
              a.weeks.length === b.weeks.length &&
              a.weeks.every(function (w, k) { return w === b.weeks[k]; })) {
            a.endSection = b.endSection;
            arr.splice(j, 1);
            merged = true;
          }
        }
      }
    }
    arr.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.name.localeCompare(b.name);
    });
    return arr;
  }

  // 逐条校验：星期 1~7、节次 1~20、周次 1~30，坏的跳过并计数
  function normalizeCourses(raw) {
    const good = [];
    let bad = 0;
    (raw || []).forEach(function (c) {
      if (!c) { bad++; return; }
      const weeks = (Array.isArray(c.weeks) ? c.weeks : []).filter(function (w) {
        return Number.isInteger(w) && w >= 1 && w <= 30;
      });
      if (!c.name || !(c.day >= 1 && c.day <= 7) || !(c.startSection >= 1) ||
          !(c.endSection >= c.startSection) || c.endSection > 20 || !weeks.length) {
        bad++;
        return;
      }
      good.push({
        name: c.name, position: c.position, teacher: c.teacher,
        day: c.day, startSection: c.startSection, endSection: c.endSection, weeks: weeks
      });
    });
    return { list: mergeCourses(good), bad: bad };
  }

  async function runImportFlow() {
    const opt = await fetchAcademicOptions();
    const yi = await select('选择学年', opt.years.map(function (o) { return o.text; }), opt.yearDef);
    if (yi === null) { toast('已取消，未导入'); return; }
    const ti = await select('选择学期', opt.terms.map(function (o) { return o.text; }), opt.termDef);
    if (ti === null) { toast('已取消，未导入'); return; }

    const y = opt.years[yi];
    const t = opt.terms[ti];
    if (!y || !t) throw new Error('学年/学期选择无效');
    const sem = { xnm: y.value, xqm: t.value, label: y.text + ' ' + t.text };

    toast('正在读取课表…');
    const kb = await fetchTimetable(sem);
    if (kb.xsxx && kb.xsxx.XNM && String(kb.xsxx.XNM) !== String(sem.xnm)) {
      throw new Error('学期切换未生效：返回 ' + (kb.xsxx.XNMC || kb.xsxx.XNM) + '，目标 ' + y.text);
    }
    const xqhId = (kb.xsxx && kb.xsxx.xqh_id) || (kb.kbList[0] && kb.kbList[0].xqh_id) || '';
    const slots = await fetchTimeSlots(sem, xqhId).catch(function () { return []; });

    const result = normalizeCourses(collectCourses(kb));
    const courses = result.list;
    if (!courses.length) throw new Error('未解析到任何课程（' + sem.label + '）');

    let tip = '学期：' + sem.label + '，课程 ' + courses.length + ' 条';
    if (result.bad) tip += '，跳过 ' + result.bad + ' 条信息不全';
    if (slots.length) tip += '，作息 ' + slots.length + ' 节';
    const ok = await alert('确认导入', tip + '。是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);
    if (slots.length) await saveTimeSlots(slots);

    toast('已导入 ' + courses.length + ' 条课程' +
      (result.bad ? '，跳过 ' + result.bad + ' 条异常' : '') +
      (slots.length ? '，并写入作息' : ''));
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
