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

  async function saveConfig(config) {
    if (!BP || typeof BP.saveCourseConfig !== 'function') throw new Error('桥未就绪，请重试');
    const ok = await BP.saveCourseConfig(JSON.stringify(config));
    if (ok === false || ok === 'false' || ok === null) throw new Error('课程配置保存失败');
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

  const BASE = location.origin + '/jsxsd';
  const LIST_URL = BASE + '/xskb/xskb_list.do?viweType=0';
  const WEEK_URL = BASE + '/xskb/jxzlzc_xnxq_ajax';

  function clean(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function expandWeeks(raw) {
    const out = new Set();
    String(raw || '').split(/[,，、]/).forEach(function (part) {
      const p = clean(part);
      if (!p) return;
      const onlyOdd = p.indexOf('单') >= 0;
      const onlyEven = p.indexOf('双') >= 0;
      const nums = p.replace(/[^\d\-~—]/g, '');
      const m = nums.match(/^(\d+)\s*[-~—]\s*(\d+)$/);
      if (m) {
        let a = parseInt(m[1], 10);
        let b = parseInt(m[2], 10);
        if (a > b) { const t = a; a = b; b = t; }
        for (let w = Math.max(1, a); w <= b && w <= 30; w++) {
          if (onlyOdd && w % 2 === 0) continue;
          if (onlyEven && w % 2 === 1) continue;
          out.add(w);
        }
      } else {
        const n = parseInt(nums, 10);
        if (!isNaN(n) && n >= 1 && n <= 30) {
          if (onlyOdd && n % 2 === 0) return;
          if (onlyEven && n % 2 === 1) return;
          out.add(n);
        }
      }
    });
    return Array.from(out).sort(function (x, y) { return x - y; });
  }

  function hhmm(total) {
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }

  async function fetchAcademicOptions() {
    const res = await fetch(LIST_URL, { credentials: 'include' });
    if (!res.ok) throw new Error('课表查询页请求失败（HTTP ' + res.status + '），请重新登录教务系统');
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const sel = doc.querySelector('#xnxq01id');
    if (!sel) throw new Error('未找到学年学期下拉框（xnxq01id）');
    const options = [];
    Array.prototype.slice.call(sel.querySelectorAll('option')).forEach(function (o) {
      const value = (o.value || '').trim();
      const label = clean(o.textContent);
      if (!value || !label) return;
      options.push({ value: value, label: label, sel: !!o.selected });
    });
    if (!options.length) throw new Error('学年学期选项为空');
    let def = -1;
    options.forEach(function (o, i) { if (def < 0 && o.sel) def = i; });
    if (def < 0) def = 0;
    const kbjc = doc.querySelector('#kbjcmsid');
    return { options: options, def: def, kbjc: kbjc ? kbjc.value : '' };
  }

  // 页面每个大节给的是两小节合并的起止时间，按中点拆成两个小节
  function readTimeSlots(doc) {
    const slots = new Map();
    doc.querySelectorAll('td[name="timeTd"]').forEach(function (td) {
      const t = clean(td.textContent);
      const sec = t.match(/[（(]\s*(\d+)\s*[、,]\s*(\d+)\s*小节\s*[）)]/);
      const tm = t.match(/(\d{1,2}:\d{2})\s*[~～\-—]\s*(\d{1,2}:\d{2})/);
      if (!sec || !tm) return;
      const toMin = function (x) {
        const p = x.split(':');
        return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
      };
      const s = toMin(tm[1]);
      const e = toMin(tm[2]);
      if (!(e > s)) return;
      const mid = s + Math.floor((e - s) / 2);
      [parseInt(sec[1], 10), parseInt(sec[2], 10)].forEach(function (n, i) {
        if (n >= 1 && n <= 20 && !slots.has(n)) {
          slots.set(n, { number: n, startTime: hhmm(i === 0 ? s : mid), endTime: hhmm(i === 0 ? mid : e) });
        }
      });
    });
    return Array.from(slots.values()).sort(function (a, b) { return a.number - b.number; });
  }

  // 按表格列位置取星期，rowspan 用绝对行号占位，避免错列
  function parseCourses(doc) {
    const rows = Array.prototype.slice.call(doc.querySelectorAll('tr')).filter(function (tr) {
      return tr.querySelector('td[name="timeTd"]');
    });
    const blocked = [0, 0, 0, 0, 0, 0, 0];
    const out = [];
    let skipped = 0;
    rows.forEach(function (tr, r) {
      let col = 0;
      Array.prototype.slice.call(tr.children).forEach(function (td) {
        if (td.tagName !== 'TD') return;
        if (td.getAttribute('name') === 'timeTd') return;
        while (col < 7 && blocked[col] > r) col++;
        if (col >= 7) return;
        const rowspan = parseInt(td.getAttribute('rowspan') || '1', 10) || 1;
        const day = col + 1;
        td.querySelectorAll('ul[name="kbdataUl"] > li.courselists-item').forEach(function (li) {
          const nEl = li.querySelector('.qz-hasCourse-title');
          const aEl = li.querySelector('.qz-hasCourse-abbrinfo');
          const name = clean(nEl ? nEl.textContent : '').replace(/\*+$/, '').trim();
          const abbr = clean(aEl ? aEl.textContent : '');
          const tm = abbr.match(/[老教]师\s*[:：]\s*([^;；]*)/);
          const tt = abbr.match(/时间\s*[:：]\s*([^;；]*)/);
          const pl = abbr.match(/地点\s*[:：]\s*([^;；]*)/);
          const timeStr = tt ? tt[1].trim() : '';
          const wm = timeStr.match(/([\d,，、\-~—单双]+)\s*周/);
          const sm = timeStr.match(/\[\s*(\d+)\s*(?:[~～\-—]\s*(\d+))?\s*节\s*\]/);
          const weeks = wm ? expandWeeks(wm[1]) : [];
          const s = sm ? parseInt(sm[1], 10) : 0;
          const e = sm ? parseInt(sm[2] || sm[1], 10) : 0;
          if (!name || !weeks.length || s < 1 || e < s || e > 20 || day < 1 || day > 7) { skipped++; return; }
          out.push({
            name: name,
            position: pl ? pl[1].trim() : '',
            teacher: tm ? tm[1].trim() : '',
            day: day,
            startSection: s,
            endSection: e,
            weeks: weeks
          });
        });
        if (rowspan > 1) blocked[col] = r + rowspan;
        col++;
      });
    });
    return { list: out, skipped: skipped };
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

  // 总周数取不到就跳过配置，不猜
  async function fetchConfig(code) {
    try {
      const res = await fetch(WEEK_URL + '?xnxq01id=' + encodeURIComponent(code), { credentials: 'include' });
      if (!res.ok) return null;
      const data = JSON.parse(await res.text());
      const total = parseInt(data && data.jszc, 10);
      if (!total || total < 1) return null;
      return { semesterTotalWeeks: total };
    } catch (e) {
      return null;
    }
  }

  async function runImportFlow() {
    const opt = await fetchAcademicOptions();
    const idx = await select('选择要导入的学年学期', opt.options.map(function (o) { return o.label; }), opt.def);
    if (idx === null) { toast('已取消，未导入'); return; }
    const chosen = opt.options[idx];
    if (!chosen) throw new Error('学年学期选择无效');

    toast('正在读取课表…');
    const url = LIST_URL + '&xnxq01id=' + encodeURIComponent(chosen.value) +
      '&zc=&kbjcmsid=' + encodeURIComponent(opt.kbjc);
    const results = await Promise.all([
      fetch(url, { credentials: 'include' }).then(function (r) {
        if (!r.ok) throw new Error('课表请求失败（HTTP ' + r.status + '）');
        return r.text();
      }),
      fetchConfig(chosen.value)
    ]);
    const html = results[0];
    const config = results[1];

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const sel = doc.querySelector('#xnxq01id');
    let switched = false;
    if (sel) {
      Array.prototype.slice.call(sel.querySelectorAll('option')).forEach(function (o) {
        if (o.value === chosen.value && o.selected) switched = true;
      });
    }
    if (!switched) throw new Error('学期切换未生效（' + chosen.label + '），请重试');

    const parsed = parseCourses(doc);
    const courses = mergeCourses(parsed.list);
    if (!courses.length) throw new Error('未解析到任何课程（' + chosen.label + '）');
    const slots = readTimeSlots(doc);

    let tip = '学期：' + chosen.label + '，课程 ' + courses.length + ' 条';
    if (parsed.skipped) tip += '，跳过 ' + parsed.skipped + ' 条信息不全';
    if (slots.length) tip += '，作息 ' + slots.length + ' 节';
    const ok = await alert('确认导入', tip + '。是否继续？', '开始导入');
    if (!ok) { toast('已取消，未导入'); return; }

    await saveCourses(courses);
    if (config) await saveConfig(config);
    if (slots.length) await saveTimeSlots(slots);

    toast('已导入 ' + courses.length + ' 条课程' +
      (parsed.skipped ? '，跳过 ' + parsed.skipped + ' 条异常' : '') +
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
