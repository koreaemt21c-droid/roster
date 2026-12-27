/*!
 * 서울대학교병원 응급구조사 근무표 — 🤖 근무표 자동 편성 UI (🛡 관리자 전용 탭 · v1.7.0)
 * ---------------------------------------------------------------------------
 * · scheduler-engine.js 를 Web Worker(scheduler-worker.js)에서 돌린다(UI 멈춤 없음).
 * · 로그인된 앱의 Firebase Auth 세션(window.__rosterCloud)으로 RTDB 에 직접 붙는다(별도 로그인 없음).
 * · 4단계 위저드: 1 자료 → 2 초안 → 3 확정 → 4 전송(미리보기 · 단일 PATCH · 되돌리기)
 * · 상단 모드 배너는 열 때마다 항상 🧪 테스트 서버(/roster_staging/) 로 시작한다.
 * · 임시 저장은 기기 localStorage 에만 한다(api/draft 대체 · Firebase 보안규칙 변경 없음).
 * · [v1.7.5] 첫 pull 완료·규칙 창 열 때 shiftTimes 를 서버 roster_v2_rules 기준으로 재동기화하고,
 *           ⚙ 규칙 저장 시 shiftTimes 를 실제로 편집했을 때만 알림·설정 규칙으로 역반영한다(새 기기 기본값 덮어쓰기 방지).
 * · [v1.7.6] 승인·명단의 구역 '구역대기 · 휴직' 을 단일 기준으로 삼는다 — 직원 명단에 '휴직/제외' 배지로 보이고,
 *           buildMembers()(편성 대상)에서 자동 제외된다. 구역을 A/B/C·술기·총괄로 바꾸면 바로 다시 포함(임용일·소아 자격은 보존).
 */
(function () {
  'use strict';
  if (window.__schedUiLoaded) return;
  window.__schedUiLoaded = true;

  var E = window.SchedulerEngine;
  if (!E) return;

  var LS_KEY = 'roster_sched_state_v1';
  var STAFF_KEY = 'roster_sched_staff_v1';
  var FB_MODES = { staging: 'roster_staging', live: 'roster' };
  var FB_SPLIT_NOTES = { 'E앞': 'E앞 분할 커버', 'E뒤': 'E뒤 분할 커버' };
  var BACKUP_KEEP = 15;   /* v1.7.2 — /backups 최근 15개 보관(넘는 오래된 백업은 전송·되돌리기 때 자동 삭제) */
  var SHIFT_TIMES = { '9': ['09:00', '18:00'], '10': ['10:00', '18:30'], '11': ['11:00', '19:30'], '12': ['12:00', '20:30'], D: ['07:00', '15:00'], E: ['15:00', '22:30'], N: ['22:30', '07:00'] };
  var SHIFT_TIMES_STORE = 'roster_sched_shift_times_v1';   /* v1.7.3 — 알림·설정 시간 계산 규칙이 저장하는 자동 편성 기본 시각 */
  var DRAFT_KEEP_KEYS = ['target', 'stage', 'members', 'wanted', 'wantedMeta', 'boundary', 'prevMonth', 'prevTail', 'rules', 'plan', 'pulled'];
  function globalMode() {
    try { return (window.__rosterMode && typeof window.__rosterMode.get === 'function' && window.__rosterMode.get() === 'staging') ? 'staging' : 'live'; } catch (e) { return 'live'; }
  }
  /* v1.7.3 — 알림·설정에서 저장한 근무 시각을 기본값으로 얹는다(없으면 내장 SHIFT_TIMES) */
  function storedShiftTimes() {
    var out = clone(SHIFT_TIMES);
    try {
      var raw = localStorage.getItem(SHIFT_TIMES_STORE);
      if (raw) {
        var d = JSON.parse(raw);
        rulesTimeKeys().forEach(function (k) {
          var t = d && d[k];
          if (Array.isArray(t) && t.length === 2 && /^\d{2}:\d{2}$/.test(String(t[0])) && /^\d{2}:\d{2}$/.test(String(t[1]))) out[k] = [String(t[0]), String(t[1])];
        });
      } else {
        /* 이 기기에 저장값이 없으면 Firebase /roster/rules 로 받은 알림·설정 근무 시각을 기본값으로 읽는다 */
        var list = JSON.parse(localStorage.getItem('roster_v2_rules') || 'null');
        if (Array.isArray(list)) {
          var codeOf = { 'D': 'D', 'E': 'E', 'N': 'N', '9A': '9', '10A': '10', '11A': '11', '12P': '12' };
          list.forEach(function (r0) {
            var k = r0 && codeOf[r0.code];
            if (k && /^\d{2}:\d{2}$/.test(String(r0.start || '')) && /^\d{2}:\d{2}$/.test(String(r0.end || ''))) out[k] = [String(r0.start), String(r0.end)];
          });
        }
      }
    } catch (e) {}
    return out;
  }

  /* ---------------- v1.7.5 — 서버 roster_v2_rules 기준 shiftTimes 재동기화 ---------------- */
  /* SC.rules.shiftTimes 와 _target 을 storedShiftTimes() 기준으로 다시 맞춘다.
     storedShiftTimes() = 알림·설정에서 이 기기에 저장한 값(SHIFT_TIMES_STORE) → 없으면 서버에서 받은
     roster_v2_rules → 내장 기본값. 새 기기(빈 저장소)는 첫 pull 로 받은 서버 roster_v2_rules 시각을 쓴다.
     ⚙ 규칙 편집 중(rulesEditing)에는 초안을 건드리지 않는다. */
  function refreshSchedRulesTimes() {
    try {
      if (!SC || rulesEditing) return false;
      var next = clone(storedShiftTimes());
      if (!SC.rules) SC.rules = rulesForTarget(SC.target);
      var cur = JSON.stringify(SC.rules.shiftTimes || {});
      SC.rules.shiftTimes = next;
      SC.rules._target = SC.target;
      var changed = JSON.stringify(next) !== cur;
      if (changed) { saveState(); if (mounted) renderAll(); }
      return changed;
    } catch (e) { return false; }
  }
  /* offline-shim.js pullAll 이 첫 pull 완료·rules 변경 때 호출 */
  window.__schedSyncRulesFromPull = function () { return refreshSchedRulesTimes(); };

  var SC = null;        /* 상태 */
  var mounted = false;
  var worker = null, reqSeq = 0, waits = {};
  var rulesEditing = false;   /* v1.7.1 — 자동 편성 ⚙ 규칙 잠금/편집 상태(기본 잠김, 새로고침 시 다시 잠김) */
  var rulesDraft = null;      /* 편집 중 초안 — 저장 후 잠그기 때 SC.rules 로 확정 */
  var rulesTimesBase = null;  /* v1.7.5 — ⚙ 규칙 편집 시작 시점의 shiftTimes(JSON) · 실제 편집(dirty) 판정용 */
  var staffAddOpen = false;
  var staffDelPending = null; /* 삭제 확인 시트 대기 */

  /* ---------------- v1.7.2 — 정적 공휴일 파일 · 비공개 memberMeta · JSON 내보내기/불러오기 ---------------- */
  var HOLIDAYS_FILE = 'holidays.json';
  var holidaysJson = null;       /* holidays.json 에서 읽은 { 'YYYY-MM-DD': '이름' } · 실패하면 null(엔진 내장 공휴일로 폴백) */
  var holidaysLoadStarted = false;
  var STAFF_ADD_NOTE = '휴직 복귀자·신규 입사자 — 이 기기의 편성용 명단에 추가되고, [명단 저장] 시 임용일·소아 자격·N 가능이 Firebase /roster/memberMeta 에 공유돼요 (근무표는 바뀌지 않아요).';

  function parseHolidaysJson(j) {
    var out = {};
    try {
      var src = (j && typeof j === 'object') ? (j.holidays || j) : null;
      if (!src || typeof src !== 'object') return out;
      Object.keys(src).forEach(function (k) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof src[k] === 'string' && src[k]) out[k] = src[k];
      });
    } catch (e) {}
    return out;
  }
  function loadHolidaysJson() {
    return new Promise(function (resolve) {
      try {
        if (typeof fetch !== 'function') return resolve(null);
        fetch(HOLIDAYS_FILE, { cache: 'no-store' }).then(function (r) {
          if (!r || !r.ok) return null;
          return r.json();
        }).then(function (j) {
          var h = parseHolidaysJson(j);
          if (Object.keys(h).length) { holidaysJson = h; resolve(h); }
          else { holidaysJson = null; resolve(null); }
        }).catch(function () { holidaysJson = null; resolve(null); });
      } catch (e) { holidaysJson = null; resolve(null); }
    });
  }
  function mergedHolidays(year) {
    var out = {};
    try {
      var bi = E.builtinHolidays(year) || {};
      Object.keys(bi).forEach(function (k) { out[k] = bi[k]; });
    } catch (e) {}
    Object.keys(holidaysJson || {}).forEach(function (k) { if (k.indexOf(String(year) + '-') === 0) out[k] = holidaysJson[k]; });
    return out;
  }
  function ensureHolidaysLoaded() {
    if (holidaysLoadStarted) return;
    holidaysLoadStarted = true;
    loadHolidaysJson().then(function (h) {
      if (!h) return;
      try {
        /* 아직 손대지 않은 기본 공휴일이면 파일 기준으로 다시 맞춘다(파일에만 있는 공휴일도 반영) */
        if (SC && SC.rules && SC.rules._target === SC.target && !rulesEditing) {
          var y = parseInt(String(SC.target).slice(0, 4), 10);
          var bi = E.builtinHolidays(y) || {};
          var baseKeys = Object.keys(bi).filter(function (k) { return k.indexOf(SC.target + '-') === 0; }).sort();
          var curKeys = (SC.rules.holidays || []).slice().sort();
          if (JSON.stringify(baseKeys) === JSON.stringify(curKeys)) {
            var m = mergedHolidays(y);
            SC.rules.holidays = Object.keys(m).filter(function (k) { return k.indexOf(SC.target + '-') === 0; }).sort();
            saveState(); renderAll();
          }
        }
      } catch (e) {}
    });
  }

  /* ---- /roster/memberMeta — 임용일·소아 자격(개인정보) 공유. 공개 PWA 코드에는 시드를 넣지 않는다 ---- */
  function mergeMemberMeta(meta) {
    if (!meta || typeof meta !== 'object') return 0;
    var list = fbList(meta);
    if (!list.length) return 0;
    var staff = loadStaff(); var used = 0;
    list.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var k = normEmp(r.empNo || '') || normName(r.name || '');
      if (!k) return;
      var cur = staff[k] || staff[normName(r.name || '')] || {};
      var next = Object.assign({}, cur);
      ['name', 'empNo', 'hireDate', 'rank', 'memo'].forEach(function (f) { if (r[f] !== undefined) next[f] = r[f]; });
      if (r.sonaOk !== undefined) next.sonaOk = !!r.sonaOk;
      if (r.aOk !== undefined) next.aOk = !!r.aOk;   /* v1.7.7 — A구역 가능 체크 공유 */
      if (r.canNight === true || r.canNight === false) next.canNight = r.canNight;   /* v1.7.13 — ☑ N 가능 체크 공유 */
      else delete next.canNight;   /* v1.7.14 — 서버 레코드에 canNight 필드가 없으면(다른 기기에서 삭제·기본값 복귀) 로컬 stale 값도 지워 역할 기본값과 완전히 일치(M3) */
      ['attendanceCount', 'swapReqCount'].forEach(function (f) { if (r[f] !== undefined) next[f] = parseInt(r[f] || 0, 10) || 0; });
      if (r.aOk === undefined) { next.aOk = undefined; next = migrateStaffRecord(next, ymdKstNow()); }   /* v1.7.7 이전 서버 기록은 기존 기준으로 초기값 재계산 */
      staff[k] = next; used++;
    });
    if (used) saveStaff(staff);
    return used;
  }
  /* v1.7.9 — 🧪 테스트 서버(/roster_staging/) 격리 + 조건부 쓰기(If-Match).
     · 경로는 앱 전역 모드의 루트(window.__rosterMode.root(): 실서버 roster · 테스트 roster_staging)를 쓴다.
     · 먼저 X-Firebase-ETag:true 로 현재 ETag 를 받아 PUT + If-Match(+ X-Firebase-ETag:true) 로 보낸다.
     · 다른 관리자가 먼저 저장해 412 가 오면 덮어쓰지 않고 멈춘다(memberMetaLastConflict = true → 화면에 안내). */
  var memberMetaLastConflict = false;
  function memberMetaRoot() {
    try { if (window.__rosterMode && typeof window.__rosterMode.root === 'function') return window.__rosterMode.root(); } catch (e) {}
    return FB_MODES[globalMode()];
  }
  function pushMemberMeta() {
    memberMetaLastConflict = false;
    if (!isAdmin()) return Promise.resolve(false);
    var staff = loadStaff(); var out = {};
    Object.keys(staff).forEach(function (k) {
      var st = staff[k] || {};
      var key = normEmp(st.empNo || '') || normName(st.name || k) || k;
      if (!key) return;
      var rec = { name: st.name || '', empNo: st.empNo || '', hireDate: st.hireDate || '', aOk: !!st.aOk, sonaOk: !!st.sonaOk };
      if (st.canNight === true || st.canNight === false) rec.canNight = st.canNight;   /* v1.7.13 — ☑ N 가능 체크 공유 */
      if (st.rank) rec.rank = st.rank;
      if (st.memo) rec.memo = st.memo;
      if (st.attendanceCount) rec.attendanceCount = parseInt(st.attendanceCount, 10) || 0;
      if (st.swapReqCount) rec.swapReqCount = parseInt(st.swapReqCount, 10) || 0;
      out[key] = rec;
    });
    var c = cloud();
    if (!c) return Promise.resolve(false);
    var path = memberMetaRoot() + '/memberMeta';
    function putWith(etag) {
      var opts = { etag: true };
      if (etag) opts.headers = { 'If-Match': etag };
      return c.request('PUT', path, out, undefined, opts).then(function () { return true; }, function (e) {
        if (e && Number(e.status) === 412) memberMetaLastConflict = true;
        return false;
      });
    }
    if (typeof c.getEtag !== 'function') return putWith('');
    return c.getEtag(path).then(function (r) {
      return putWith((r && r.etag) || '');
    }, function () { return putWith(''); });
  }

  /* ---- JSON 내보내기 / 불러오기 (자동 편성 ⚙ 규칙 · 👥 직원 명단) ---- */
  function downloadBlob(blob, filename) {
    try {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); } catch (e) {} try { URL.revokeObjectURL(url); } catch (e) {} }, 500);
    } catch (e) { toast('파일을 만들지 못했어요: ' + errText(e), 2800); }
  }
  function exportRulesJson() {
    if (!guardAdmin()) return;
    var data = { type: 'snuh-ems-sched-rules', version: 1, target: SC.target, exported_at_kst: kstLabel(), rules: currentRules() };
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }), '자동편성_규칙_' + SC.target + '.json');
    toast('규칙 JSON을 내보냈어요', 2200);
  }
  function validateRulesJson(obj) {
    var r = (obj && typeof obj === 'object' && obj.rules && typeof obj.rules === 'object') ? obj.rules : obj;
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { error: '규칙 JSON은 객체여야 해요' };
    if (r.maxStreak === undefined && r.nMax === undefined && r.nMin === undefined && r.nMaxMonth === undefined && !r.shiftTimes && !r.holidays) return { error: 'maxStreak·nMax·nMin·nMaxMonth·shiftTimes·holidays 가 하나도 없어요' };
    var out = clone(r);
    var maxStreak = parseInt(out.maxStreak, 10), nMax = parseInt(out.nMax, 10);
    var nMin = parseInt(out.nMin, 10), nMaxMonth = parseInt(out.nMaxMonth, 10);
    if (out.maxStreak !== undefined && (!isFinite(maxStreak) || maxStreak < 1 || maxStreak > 14)) return { error: 'maxStreak 는 1~14 사이여야 해요' };
    if (out.nMax !== undefined && (!isFinite(nMax) || nMax < 1 || nMax > 7)) return { error: 'nMax 는 1~7 사이여야 해요' };
    if (out.nMin !== undefined && (!isFinite(nMin) || nMin < 1 || nMin > 7)) return { error: 'nMin 는 1~7 사이여야 해요' };
    if (out.nMaxMonth !== undefined && (!isFinite(nMaxMonth) || nMaxMonth < 1 || nMaxMonth > 31)) return { error: 'nMaxMonth 는 1~31 사이여야 해요' };
    if (out.shiftTimes !== undefined) {
      if (!out.shiftTimes || typeof out.shiftTimes !== 'object' || Array.isArray(out.shiftTimes)) return { error: 'shiftTimes 형식이 올라요' };
      var keys = rulesTimeKeys();
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], t = out.shiftTimes[k];
        if (t === undefined) continue;
        if (!Array.isArray(t) || t.length !== 2 || !/^\d{2}:\d{2}$/.test(String(t[0])) || !/^\d{2}:\d{2}$/.test(String(t[1]))) return { error: rulesTimeLabel(k) + ' 시각이 HH:MM~HH:MM 형식이 아니에요' };
      }
    }
    if (out.holidays !== undefined) {
      if (!Array.isArray(out.holidays) || out.holidays.some(function (x) { return !/^\d{4}-\d{2}-\d{2}$/.test(String(x)); })) return { error: 'holidays 는 YYYY-MM-DD 날짜 배열이어야 해요' };
    }
    return { rules: out };
  }
  function importRulesJsonFile(file) {
    if (!file || !guardAdmin()) return;
    var fr = new FileReader();
    fr.onload = function () {
      var obj;
      try { obj = JSON.parse(String(fr.result || '')); } catch (e) { toast('규칙 JSON 형식이 올라요 — JSON 을 읽지 못했어요', 3200); return; }
      var v = validateRulesJson(obj);
      if (v.error) { toast('규칙 JSON 형식이 올라요 — ' + v.error, 3600); return; }
      var base = rulesForTarget(SC.target);
      var inc = v.rules;
      rulesDraft = Object.assign({}, base, inc);
      rulesDraft._target = SC.target;
      rulesDraft.shiftTimes = Object.assign({}, base.shiftTimes, inc.shiftTimes || {});
      rulesDraft.holidays = (inc.holidays || base.holidays || []).filter(function (x) { return String(x).indexOf(SC.target + '-') === 0; }).sort();
      rulesTimesBase = JSON.stringify(base.shiftTimes || {});   /* v1.7.5 — 불러오기 전 기준과 비교해 실제 편집 여부 판정 */
      rulesEditing = true;
      renderAll();
      toast('규칙 JSON을 불러왔어요 — 내용을 확인하고 [🔒 저장 후 잠그기]를 눌러 주세요', 3400);
    };
    fr.onerror = function () { toast('JSON 파일을 읽지 못했어요', 2800); };
    fr.readAsText(file, 'utf-8');
  }
  function exportStaffJson() {
    if (!guardAdmin()) return;
    var staff = loadStaff();
    var data = { type: 'snuh-ems-sched-staff', version: 1, target: SC.target, exported_at_kst: kstLabel(), staff: staff };
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }), '자동편성_직원명단_' + SC.target + '.json');
    toast('직원 명단 JSON을 내보냈어요 · ' + Object.keys(staff).length + '명', 2200);
  }
  function validateStaffJson(obj) {
    var st = (obj && typeof obj === 'object' && obj.staff && typeof obj.staff === 'object' && !Array.isArray(obj.staff)) ? obj.staff : obj;
    if (!st || typeof st !== 'object' || Array.isArray(st)) return { error: '명단 JSON은 { "사번": { name, empNo, hireDate, sonaOk } } 객체여야 해요' };
    var keys = Object.keys(st);
    if (!keys.length) return { error: '명단이 비어 있어요' };
    var out = {};
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], r = st[k];
      if (!r || typeof r !== 'object' || Array.isArray(r)) return { error: '직원 기록(' + k + ')이 객체가 아니에요' };
      var name = String(r.name || '').trim(), empNo = String(r.empNo || '').replace(/\s+/g, '').trim();
      if (!name) return { error: '이름이 비어 있는 기록(' + k + ')이 있어요' };
      if (!empNo) return { error: (name || k) + ' 의 사번이 비어 있어요' };
      if (r.hireDate !== undefined && r.hireDate !== null && r.hireDate !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(r.hireDate))) return { error: (name || k) + ' 의 임용일 형식이 올라요 (YYYY-MM-DD)' };
      var key = normEmp(empNo) || normName(name) || normName(k);
      var rec = Object.assign({}, r); rec.name = name; rec.empNo = empNo; rec.sonaOk = !!r.sonaOk;
      if (r.canNight === true || r.canNight === false) rec.canNight = r.canNight; else delete rec.canNight;   /* v1.7.13 — ☑ N 가능 왕복 보존 */
      out[key] = rec;
    }
    return { staff: out };
  }
  function importStaffJsonFile(file) {
    if (!file || !guardAdmin()) return;
    var fr = new FileReader();
    fr.onload = function () {
      var obj;
      try { obj = JSON.parse(String(fr.result || '')); } catch (e) { toast('명단 JSON 형식이 올라요 — JSON 을 읽지 못했어요', 3200); return; }
      var v = validateStaffJson(obj);
      if (v.error) { toast('명단 JSON 형식이 올라요 — ' + v.error, 3600); return; }
      var cur = loadStaff();
      var merged = Object.assign({}, cur, v.staff);
      saveStaff(merged);
      var n = Object.keys(v.staff).length;
      pushMemberMeta();
      renderAll();
      toast('직원 명단 JSON을 불러왔어요 · ' + n + '명 반영 (임용일·소아 자격·N 가능)', 3200);
    };
    fr.onerror = function () { toast('JSON 파일을 읽지 못했어요', 2800); };
    fr.readAsText(file, 'utf-8');
  }

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function normName(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }
  function normEmp(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toUpperCase(); }
  /* v1.7.6 — 승인·명단에서 고른 비근무 구역 2종(구역대기·휴직). 이 구역은 편성 대상(buildMembers)에서 자동 제외된다 */
  function isNonWorkingZone(z) { var v = String(z == null ? '' : z).trim(); return v === '구역대기' || v === '휴직'; }
  /* v1.7.13 — ☑ N 가능(canNight). 명시값(true/false)이 최우선, 값이 없으면 역할 기본값:
     3교대(A/B/C구역 등 zone) true · 총괄·술기 false (기존 N=0 규칙 유지) */
  function canNightDefaultForZone(zone) { var z = String(zone == null ? '' : zone).trim(); return !(z === '총괄' || z === '술기'); }
  function effectiveCanNight(cn, zone) { return (cn === true) ? true : (cn === false ? false : canNightDefaultForZone(zone)); }
  function canonCode(x) { return E.internals.canonCode(x); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function mdLabel(ds) { return parseInt(String(ds).slice(5, 7), 10) + '/' + parseInt(String(ds).slice(8, 10), 10); }
  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }

  function monthStr(y, m) { return y + '-' + pad2(m); }
  function defaultTarget() {
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth() + 2; /* 다음 달 */
    if (m > 12) { y++; m -= 12; }
    return monthStr(y, m);
  }
  function prevYmOf(target) {
    var p = String(target).split('-');
    var y = parseInt(p[0], 10), m = parseInt(p[1], 10) - 1;
    if (m < 1) { y--; m = 12; }
    return monthStr(y, m);
  }
  function kstNow() { return new Date(Date.now() + 9 * 3600 * 1000); }
  function kstStamp(d) { d = d || kstNow(); return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + '-' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + '-' + pad(d.getUTCMilliseconds(), 3); }
  function kstIso(d) { d = d || kstNow(); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) + '+09:00'; }
  function kstLabel(d) { d = d || kstNow(); return kstIso(d).slice(0, 10) + ' ' + kstIso(d).slice(11, 19) + ' KST'; }

  function toast(msg, ms) { try { if (typeof window.showToast === 'function') window.showToast(msg, ms); } catch (e) {} }
  function isAdmin() { try { return !!(window.RosterBridge && window.RosterBridge.isAdmin && window.RosterBridge.isAdmin()); } catch (e) { return false; } }
  function cloud() { return window.__rosterCloud || null; }
  function cloudSession() { try { return cloud() ? cloud().session() : null; } catch (e) { return null; } }
  /* v1.7.14 — 대표 관리자(owner) 사번 메타. 엔진 roleOf 는 이름 대신 '총괄 + owner' 로 최명재(chief)를 판정한다(M5).
     · 로그인 세션이 대표 관리자면 그 사번(cloudSession().is_owner/emp_no)을 바로 안다.
     · 지정 관리자 기기처럼 모를 때는 /users(is_owner) 를 한 번 읽어 찾아 localStorage 에 기억한다. */
  function setOwnerEmp(emp) {
    emp = normEmp(emp || ''); if (!emp) return;
    try { localStorage.setItem('roster_owner_emp_v1', emp); } catch (e) {}
    try { window.__rosterOwnerEmpNo = emp; } catch (e) {}
  }
  function ownerEmpNo() {
    var cs = cloudSession();
    if (cs && cs.is_owner && cs.emp_no) { setOwnerEmp(cs.emp_no); return normEmp(cs.emp_no); }
    var cur = '';
    try { cur = normEmp(window.__rosterOwnerEmpNo || localStorage.getItem('roster_owner_emp_v1') || ''); } catch (e) { cur = ''; }
    return cur;
  }
  var ownerLookupPromise = null;
  function ensureOwnerEmp() {
    if (ownerEmpNo()) return Promise.resolve(ownerEmpNo());
    if (ownerLookupPromise) return ownerLookupPromise;
    ownerLookupPromise = req('GET', 'users').then(function (users) {
      var list = fbList(users);
      for (var i = 0; i < list.length; i++) {
        var u = list[i];
        if (u && u.is_owner === true) { setOwnerEmp(u.emp_id || u.empNo || u.uid || ''); break; }
      }
      ownerLookupPromise = null;
      return ownerEmpNo();
    }, function () { ownerLookupPromise = null; return ''; });
    return ownerLookupPromise;
  }
  function withOwnerReady(ms) {
    return new Promise(function (resolve) {
      var done = false;
      function fin() { if (done) return; done = true; resolve(); }
      var t = setTimeout(fin, ms || 1200);
      ensureOwnerEmp().then(function () { clearTimeout(t); fin(); }, function () { clearTimeout(t); fin(); });
    });
  }

  /* ---------------- 상태 저장/복원 ---------------- */
  function newState() {
    return {
      target: defaultTarget(), stage: 'none', mode: 'staging',
      pulled: null, members: [], wanted: [], wantedMeta: null,
      boundary: {}, prevMonth: '', prevTail: [],
      rules: null, plan: null, preview: null, busy: false, busyMsg: '', err: '',
      cloudDraft: null
    };
  }
  function loadState() {
    var st = newState();
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          ['target', 'stage', 'pulled', 'members', 'wanted', 'wantedMeta', 'boundary', 'prevMonth', 'prevTail', 'rules', 'plan'].forEach(function (k) { if (d[k] !== undefined) st[k] = d[k]; });
        }
      }
    } catch (e) {}
    st.mode = globalMode();      /* v1.7.3 — 앱 전역 모드(기본 🟢 실서버 · 관리자가 전환하면 🧪 테스트 서버) */
    st.preview = null; st.busy = false; st.busyMsg = ''; st.err = '';
    if (!st.target || !/^\d{4}-\d{2}$/.test(st.target)) st.target = defaultTarget();
    return st;
  }
  function saveState() {
    try {
      var d = {
        target: SC.target, stage: SC.stage, pulled: SC.pulled, members: SC.members, wanted: SC.wanted, wantedMeta: SC.wantedMeta,
        boundary: SC.boundary, prevMonth: SC.prevMonth, prevTail: SC.prevTail, rules: SC.rules, plan: SC.plan
      };
      localStorage.setItem(LS_KEY, JSON.stringify(d));
    } catch (e) {}
  }
  /* ---- v1.7.7 — A구역 가능(aOk) · 소아 가능(sonaOk) 체크값 전용 판정.
     v1.7.7 이전 기록(aOk 필드 없음)은 최초 1회만 기존 기준(경력 2년 / 1년 + 소아 가능 예외)으로 초기값을 계산해
     기존 자격이 날아가지 않게 한다. 신규 승인·복직자는 aOk:false, sonaOk:false 로 명시 저장된다. ---- */
  function ymdKstNow() { var d = kstNow(); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function legacyEligible(rec, years, refIso) {
    var s = String((rec && rec.hireDate) || '').trim();
    var m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(s);
    if (!m) return false;
    var y = parseInt(m[1], 10) + years, mo = parseInt(m[2], 10), dd = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || dd < 1 || dd > 31) return false;
    if (mo === 2 && dd === 29) dd = 28;
    var lim = y + '-' + pad2(mo) + '-' + pad2(dd);
    return lim <= refIso;
  }
  function migrateStaffRecord(rec, refIso) {
    if (!rec || typeof rec !== 'object') return rec;
    if (rec.aOk !== undefined) return rec;   /* v1.7.7 이후 기록은 그대로 */
    var out = Object.assign({}, rec);
    out.sonaOk = (rec.sonaOk === true) || legacyEligible(rec, 1, refIso);
    out.aOk = legacyEligible(rec, 2, refIso);
    return out;
  }
  function migrateStaffMap(staff) {
    var refIso = ymdKstNow(), changed = false;
    Object.keys(staff || {}).forEach(function (k) {
      var rec = staff[k];
      if (!rec || typeof rec !== 'object' || rec.aOk !== undefined) return;
      staff[k] = migrateStaffRecord(rec, refIso);
      changed = true;
    });
    return changed;
  }
  function loadStaff() {
    var staff = null;
    try {
      var raw = localStorage.getItem(STAFF_KEY);
      if (raw) { var d = JSON.parse(raw); if (d && typeof d === 'object') staff = d; }
    } catch (e) {}
    if (!staff) {
      staff = {};
      if (Array.isArray(window.__ROSTER_STAFF_SEED)) {
        window.__ROSTER_STAFF_SEED.forEach(function (a) { staff[normEmp(a.empNo) || normName(a.name)] = Object.assign({}, a); });
      }
    }
    if (migrateStaffMap(staff)) { try { localStorage.setItem(STAFF_KEY, JSON.stringify(staff)); } catch (e) {} }
    return staff;
  }
  function saveStaff(m) { try { localStorage.setItem(STAFF_KEY, JSON.stringify(m)); } catch (e) {} }
  function staffKeyOf(m) { return normEmp(m.empNo) || normName(m.name); }
  function staffRecordFor(m, staff) {
    var direct = staff[staffKeyOf(m)] || staff[normName(m.name)];
    if (direct) return direct;
    /* v1.7.2 — 웹 명단에 사번이 없고 기록이 사번 키로 저장된 경우(신규 입사자): 이름/사번으로 한 번 더 찾는다 */
    var nm = normName(m && m.name), em = normEmp(m && m.empNo);
    if (nm || em) {
      var ks = Object.keys(staff || {});
      for (var i = 0; i < ks.length; i++) {
        var st0 = staff[ks[i]] || {};
        if ((em && normEmp(st0.empNo || '') === em) || (nm && normName(st0.name || '') === nm)) return st0;
      }
    }
    return null;
  }
  /* v1.7.1 — 휴직/편성 제외(staff.excluded) 인원은 명단에 남기고 buildMembers() 에서만 뺀다 */
  function isStaffExcluded(m, staff) { var st = staffRecordFor(m, staff || loadStaff()); return !!(st && st.excluded); }
  /* v1.7.1 — 이 기기에서 ➕ 직원 추가한 인원(custom)을 웹 불러오기 명단에 병합 */
  function mergeCustomStaff(members) {
    var staff = loadStaff(); var out = (members || []).slice();
    Object.keys(staff).forEach(function (k) {
      var st = staff[k]; if (!st || !st.custom) return;
      var dup = out.some(function (m) { return (m.empNo && st.empNo && normEmp(m.empNo) === normEmp(st.empNo)) || normName(m.name) === normName(st.name); });
      if (!dup) out.push({ id: st.id || ('m' + k), zone: st.zone || 'A구역', name: st.name || k, empNo: st.empNo || '' });
    });
    return out;
  }

  /* ---------------- 규칙 · 멤버 ---------------- */
  function rulesForTarget(target, withHolidays, builtinTimes) {
    var r = clone(E.DEFAULT_RULES);
    /* v1.7.3 — 알림·설정에서 저장한 근무 시각을 기본값으로. [기본값 복원]은 내장 기본 시각(SHIFT_TIMES)으로 되돌린다 */
    r.shiftTimes = builtinTimes ? clone(SHIFT_TIMES) : storedShiftTimes();
    var y = parseInt(String(target).slice(0, 4), 10);
    var hol = withHolidays || mergedHolidays(y);
    r.holidays = Object.keys(hol).filter(function (ds) { return ds.indexOf(target + '-') === 0; }).sort();
    return r;
  }
  function currentRules() {
    if (!SC.rules || !SC.rules.holidays || SC.rules._target !== SC.target) { SC.rules = rulesForTarget(SC.target); SC.rules._target = SC.target; }
    return SC.rules;
  }
  function buildMembers() {
    var staff = loadStaff();
    var out = [];
    (SC.members || []).forEach(function (m) {
      var st = staffRecordFor(m, staff) || {};
      if (isNonWorkingZone(m.zone)) return;   /* v1.7.6 — 승인·명단 구역대기·휴직은 편성 대상에서 자동 제외 */
      if (st.excluded) return;   /* v1.7.1 — 휴직/편성 제외 */
      out.push({
        id: m.id, zone: m.zone, name: m.name, empNo: m.empNo || st.empNo || '', hireDate: st.hireDate || '', rank: st.rank || '',
        aOk: st.aOk === true, sonaOk: st.sonaOk === true, canNight: effectiveCanNight(st.canNight, m.zone), owner: (!!normEmp(m.empNo || '') && normEmp(m.empNo || '') === ownerEmpNo()), memo: st.memo || '', attendanceCount: parseInt(st.attendanceCount || 0, 10) || 0, swapReqCount: parseInt(st.swapReqCount || 0, 10) || 0
      });
    });
    return out;
  }
  function basePayload() {
    return { target: SC.target, members: buildMembers(), wanted: SC.wanted || [], boundary: SC.boundary || {}, rules: currentRules() };
  }

  /* ---------------- Firebase RTDB (앱 세션 직결) ---------------- */
  function req(method, path, body, query) {
    var c = cloud();
    if (!c) return Promise.reject(new Error('Firebase 연결 정보를 찾지 못했어요 — 앱을 다시 열어 주세요.'));
    return c.request(method, path, body, query).then(function (d) { return d === undefined ? null : d; });
  }
  function fbList(v) {
    if (Array.isArray(v)) return v.filter(function (x) { return x && typeof x === 'object'; });
    if (v && typeof v === 'object') {
      var keys = Object.keys(v).sort(function (a, b) {
        var na = Number(a), nb = Number(b);
        if (!isNaN(na) && !isNaN(nb)) return na - nb;
        return a < b ? -1 : (a > b ? 1 : 0);
      });
      return keys.map(function (k) { return v[k]; }).filter(function (x) { return x && typeof x === 'object'; });
    }
    return [];
  }
  function layoutForMonth(layoutAll, target) {
    if (!layoutAll || typeof layoutAll !== 'object') return ['', null];
    var keys = Object.keys(layoutAll).filter(function (k) { return layoutAll[k] && typeof layoutAll[k] === 'object' && /^\d{4}-\d{2}$/.test(k); }).sort();
    if (layoutAll[target] && typeof layoutAll[target] === 'object') return [target, layoutAll[target]];
    var earlier = keys.filter(function (k) { return k < target; });
    if (earlier.length) return [earlier[earlier.length - 1], layoutAll[earlier[earlier.length - 1]]];
    return ['', null];
  }
  function orderedMembers(webMembers, lyt) {
    var byId = {};
    webMembers.forEach(function (m) { if (m.id) byId[String(m.id)] = m; });
    var zones = (lyt && lyt.zones) || {};
    var order = (lyt && lyt.order) || [];
    var out = [], used = {};
    order.forEach(function (mid) {
      mid = String(mid);
      if (byId[mid] && !used[mid]) {
        var m = clone(byId[mid]);
        var z = zones[mid] || m.zone || '';
        m.zone = z ? E.internals.normZone(z) : (m.zone || '');
        out.push(m); used[mid] = 1;
      }
    });
    webMembers.forEach(function (m) {
      var mid = String(m.id || '');
      if (mid && !used[mid]) {
        var mm = clone(m);
        mm.zone = mm.zone ? E.internals.normZone(mm.zone) : '';
        out.push(mm); used[mid] = 1;
      }
    });
    return out;
  }
  function boundaryFromShifts(members, shifts, target) {
    var ym = E.internals.targetYm(target);
    var pym = E.internals.prevYm(ym[0], ym[1]);
    var py = pym[0], pmo = pym[1], plen = E.internals.monthLen(py, pmo);
    var prevMonth = monthStr(py, pmo), prevLast = E.internals.isoOf(py, pmo, plen);
    var avail = [];
    for (var d = 1; d <= plen; d++) avail.push(E.internals.isoOf(py, pmo, d));
    var boundary = {}, hasAny = false;
    members.forEach(function (m) {
      var mid = String(m.id || '');
      var codes = {};
      avail.forEach(function (ds) {
        var k = mid + '_' + ds;
        if (k in shifts) { hasAny = true; codes[ds] = canonCode(shifts[k] || ''); }
        else codes[ds] = 'OFF';
      });
      var lastCode = codes[prevLast] || 'OFF';
      var nrun = 0, streak = 0;
      for (var idx = 0; idx < avail.length; idx++) {
        var ds = avail[avail.length - 1 - idx];
        var cc = codes[ds];
        if (idx === 0) { if (cc === 'N') nrun = 1; if (E.internals.isPaidWorkForStreak(cc)) streak = 1; }
        else { if (cc === 'N' && nrun === idx) nrun++; if (E.internals.isPaidWorkForStreak(cc) && streak === idx) streak++; }
      }
      var restAfter = 0;
      if (lastCode !== 'N') {
        var rr = 0;
        for (var q = avail.length - 1; q >= 0; q--) { if (E.internals.isWork(codes[avail[q]])) break; rr++; }
        if (rr > 0 && rr < avail.length && codes[avail[avail.length - rr - 1]] === 'N') restAfter = rr;
      }
      var prevN = 0;
      avail.forEach(function (ds2) { if (codes[ds2] === 'N') prevN++; });
      boundary[mid] = { lastCode: lastCode, nRun: nrun, streak: streak, lastDate: prevLast, restAfterN: restAfter, prevN: prevN };
    });
    var ls = E.internals.lastSunday(py, pmo);
    var tailDates = [];
    for (var dd = ls; dd <= plen; dd++) tailDates.push(E.internals.isoOf(py, pmo, dd));
    var prevTail = tailDates.map(function (ds3) {
      return { date: ds3, codes: members.map(function (m) { var k = String(m.id) + '_' + ds3; return (k in shifts) ? canonCode(shifts[k] || '') : 'OFF'; }) };
    });
    return { boundary: boundary, prevTail: prevTail, prevMonth: prevMonth, prevDays: plen, prevMissing: !hasAny };
  }
  function normalizeWanted(store, month, webMembers) {
    var byId = {};
    (webMembers || []).forEach(function (m) { byId[String(m.id || '')] = m; });
    var md = (store && typeof store === 'object' && store[month] && typeof store[month] === 'object') ? store[month] : {};
    var entriesRaw = (md.entries && typeof md.entries === 'object') ? md.entries : {};
    var out = [], unknown = 0;
    Object.keys(entriesRaw).forEach(function (mid) {
      var dates = entriesRaw[mid];
      if (!dates || typeof dates !== 'object') return;
      var wm = byId[String(mid)];
      if (!wm) unknown++;
      Object.keys(dates).forEach(function (date) {
        var e = dates[date];
        if (!e || typeof e !== 'object') return;
        var ds = String(date);
        if (ds.indexOf(month + '-') !== 0) return;
        var code = String(e.code || '').trim();
        if (!code) return;
        var reason = String(e.reason || e.note || '').trim();
        var timeS = String(e.time || '').trim();
        if (!timeS && (e.startTime || e.endTime)) timeS = String(e.startTime || '') + '~' + String(e.endTime || '');
        out.push({ memberId: String(mid), name: String((wm || {}).name || ''), date: ds, code: code, reason: reason,
          time: (code === '기타' || timeS) ? timeS : '', updatedAt: String(e.updatedAt || ''), updatedBy: String(e.updatedBy || '') });
      });
    });
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.name !== b.name) return a.name < b.name ? -1 : 1;
      return a.code < b.code ? -1 : (a.code > b.code ? 1 : 0);
    });
    var canonical = out.map(function (e) { return [e.memberId, e.date, e.code, e.reason, e.time]; });
    var hash = 0; /* 간단한 문자열 해시(내용 비교용 — 보안 목적 아님) */
    (function () {
      var s = JSON.stringify(canonical);
      var h = 2166136261;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      hash = ('00000000' + (h >>> 0).toString(16)).slice(-8) + '-' + s.length;
    })();
    var settingsRaw = (md.settings && typeof md.settings === 'object') ? md.settings : {};
    var settings = {};
    ['targetMonth', 'startDate', 'endDate', 'offLimit', 'zoneConfirmed'].forEach(function (k) { if (k in settingsRaw) settings[k] = settingsRaw[k]; });
    return { month: month, entries: out, count: out.length, hash: hash, settings: settings, unknownMemberIds: unknown };
  }
  function monthSubset(d, target) {
    var out = {};
    if (!d || typeof d !== 'object') return out;
    Object.keys(d).forEach(function (k) { var i = k.indexOf('_'); if (i < 0) return; var ds = k.slice(i + 1); if (ds.indexOf(target + '-') === 0) out[k] = d[k]; });
    return out;
  }
  function bumpRev(rev) {
    var s = String(rev == null ? '' : rev).trim();
    var m = /^(\d+)(.*)$/.exec(s);
    if (m) return String(parseInt(m[1], 10) + 1) + (m[2] || '');
    return '1';
  }
  function backupId(nowDate, existingIds) {
    var base = kstStamp(nowDate), bid = base, n = 1;
    while (existingIds.indexOf(bid) >= 0) { bid = base + '-' + n; n++; }
    return bid;
  }
  function backupMetas(root, shallow) {
    var ids = [];
    if (shallow && typeof shallow === 'object') ids = Object.keys(shallow).filter(function (k) { return shallow[k]; }).sort();
    ids = ids.slice(-BACKUP_KEEP);
    if (!ids.length) return Promise.resolve([]);
    return Promise.all(ids.map(function (bid) { return req('GET', root + '/backups/' + encodeURIComponent(bid) + '/meta').catch(function () { return null; }); }))
      .then(function (metas) {
        var out = [];
        for (var i = ids.length - 1; i >= 0; i--) {
          var d = metas[i];
          if (d && typeof d === 'object') { var m = clone(d); if (!m.id) m.id = ids[i]; out.push(m); }
          else out.push({ id: ids[i] });
        }
        return out;
      });
  }

  function fbPull(mode, target) {
    var root = FB_MODES[mode];
    var specs = {
      meta: root + '/meta', members: root + '/members', shifts: root + '/shifts', ots: root + '/ots',
      layout: root + '/layout', wanted: root + '/wanted', locks: root + '/roster_locks',
      memberMeta: 'roster/memberMeta'   /* v1.7.2 — 임용일·소아 자격 공유(테스트/실서버 모드 공통 · 경로 하나) */
    };
    var keys = Object.keys(specs);
    return Promise.all(keys.map(function (k) { return req('GET', specs[k]).catch(function (e) { throw e; }); }).concat([
      req('GET', root + '/backups', undefined, 'shallow=true').catch(function () { return null; })
    ])).then(function (res) {
      var got = {}; keys.forEach(function (k, i) { got[k] = res[i]; });
      var shallow = res[keys.length];
      var meta = (got.meta && typeof got.meta === 'object') ? got.meta : {};
      var rev = String(meta.rev != null ? meta.rev : '');
      var webMembers = fbList(got.members);
      var shifts = (got.shifts && typeof got.shifts === 'object') ? got.shifts : {};
      var ots = (got.ots && typeof got.ots === 'object') ? got.ots : {};
      var layoutAll = (got.layout && typeof got.layout === 'object') ? got.layout : {};
      var wantedStore = (got.wanted && typeof got.wanted === 'object') ? got.wanted : {};
      var locks = (got.locks && typeof got.locks === 'object') ? got.locks : {};
      var lockEntry = (locks[target] && typeof locks[target] === 'object') ? locks[target] : {};
      var locked = lockEntry.locked === true;
      var lytPair = layoutForMonth(layoutAll, target);
      var members = orderedMembers(webMembers, lytPair[1]);
      var bnd = boundaryFromShifts(members, shifts, target);
      var wantedNorm = normalizeWanted(wantedStore, target, webMembers);
      var existingShifts = monthSubset(shifts, target), existingOts = monthSubset(ots, target);
      return backupMetas(root, shallow).then(function (backups) {
        return {
          ok: true, mode: mode, root: root, target: target, rev: rev, fetched_at_kst: kstLabel(),
          members: members.map(function (m) { return { id: String(m.id || ''), zone: m.zone || '', name: m.name || '', empNo: String(m.empNo || m.empId || ''), carryNight: m.carryNight }; }),
          layout: { month: lytPair[0] || '', order: (lytPair[1] && lytPair[1].order) || [], zones: (lytPair[1] && lytPair[1].zones) || {} },
          wanted: wantedNorm, boundary: bnd.boundary, prevTail: bnd.prevTail, prevMonth: bnd.prevMonth, prevDays: bnd.prevDays, prevMissing: bnd.prevMissing,
          memberMeta: got.memberMeta || null,
          lock: { locked: locked, info: lockEntry }, existing: { shifts: existingShifts, ots: existingOts, shift_count: Object.keys(existingShifts).length, ots_count: Object.keys(existingOts).length },
          backups: backups
        };
      });
    });
  }

  /* ---------------- 전송 전 비교 · 단일 PATCH · 되돌리기 ---------------- */
  function matchMembers(schedMembers, webMembers) {
    var webByEmp = {}, webByName = {};
    webMembers.forEach(function (w) {
      var e = normEmp(w.empNo || w.empId || ''), n = normName(w.name);
      if (e && !webByEmp[e]) webByEmp[e] = w;
      if (n && !webByName[n]) webByName[n] = w;
    });
    var matched = {}, unmatched = [];
    (schedMembers || []).forEach(function (sm) {
      if (!sm || typeof sm !== 'object') return;
      var sid = String(sm.id || '');
      var e = normEmp(sm.empNo || ''), n = normName(sm.name);
      var w = null, why = '';
      if (e && webByEmp[e]) { w = webByEmp[e]; why = 'empNo'; }
      else if (n && webByName[n]) {
        var cand = webByName[n];
        var we = normEmp(cand.empNo || cand.empId || '');
        if (e && we && e !== we) { why = '사번 불일치(앱 ' + e + ' ≠ 웹 ' + we + ')'; w = null; }
        else { w = cand; why = 'name'; }
      }
      if (w) matched[sid] = { web: w, by: why };
      else unmatched.push({ id: sid, name: String(sm.name || ''), empNo: String(sm.empNo || ''), why: why || '웹 명단에 없음' });
    });
    return { matched: matched, unmatched: unmatched };
  }
  function schedToFbCode(code) {
    var c = canonCode(code);
    return ({ '9': '9A', '10': '10A', '11': '11A', '12': '12P' })[c] || (c || 'OFF');
  }
  function buildPushPayload() {
    var plan = SC.plan || {};
    var grid = plan.grid || {};
    var dates = (plan.dates || []).map(function (d) { return d.date; });
    var members = buildMembers();
    var shifts = {};
    members.forEach(function (m) {
      var seq = grid[m.id] || [];
      dates.forEach(function (ds, i) { shifts[m.id + '_' + ds] = canonCode(seq[i] || 'OFF'); });
    });
    var ots = {};
    var v = plan.validation || {};
    var badges = v.badges || {};
    Object.keys(badges).forEach(function (key) {
      var b = badges[key];
      if (!b || !(b.kind === 'half' || b.kind === 'sub_half') || !b.otLabel) return;
      if (b.otSend === false || b.otNeeds) return;   /* e_needs(수동 조정 필요)는 시간외 자동 전송에서 제외 */
      var i = key.indexOf('|'); if (i < 0) return;
      var mid = key.slice(0, i), ds = key.slice(i + 1);
      var note = b.otLabel === 'E앞' ? 'E앞 분할 커버' : (b.otLabel === 'E뒤' ? 'E뒤 분할 커버' : (b.otLabel + ' 분할 커버'));
      ots[mid + '_' + ds] = { hours: Number(b.otHours || 4), note: note, label: b.otLabel };
    });
    var supportCount = ((v.support || []).length) || Object.keys(badges).filter(function (k) { return badges[k] && badges[k].kind === 'support'; }).length;
    var autoGrid = {}, finalGridObj = {};
    var ag = plan.autoGrid || plan.grid || {};
    members.forEach(function (m) {
      autoGrid[m.id] = []; finalGridObj[m.id] = [];
      for (var i = 0; i < dates.length; i++) {
        autoGrid[m.id].push(canonCode((ag[m.id] || [])[i] || 'OFF'));
        finalGridObj[m.id].push(canonCode((grid[m.id] || [])[i] || 'OFF'));
      }
    });
    var pulled = SC.pulled || {};
    return {
      mode: SC.mode, target: SC.target,
      base_rev: pulled.rev != null ? String(pulled.rev) : '',
      base_wanted_hash: (pulled.wanted && pulled.wanted.hash) || '',
      base_wanted: (pulled.wanted && pulled.wanted.entries) || [],
      members: members.map(function (m) { return { id: m.id, name: m.name, empNo: m.empNo || '' }; }),
      shifts: shifts, ots: ots, auto_grid: autoGrid, final_grid: finalGridObj, support_count: supportCount
    };
  }
  function wantedDiff(baseWanted, nowEntries) {
    var wdiff = { added: [], removed: [], changed: [] };
    function kmap(lst) {
      var out = {};
      (lst || []).forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        out[String(e.memberId || '') + '|' + String(e.date || '')] = [String(e.code || ''), String(e.reason || ''), String(e.time || '')];
      });
      return out;
    }
    var bm = kmap(baseWanted), cm = kmap(nowEntries);
    var nowByKey = {};
    (nowEntries || []).forEach(function (e) { nowByKey[String(e.memberId || '') + '|' + String(e.date || '')] = e; });
    var keys = Object.keys(bm).concat(Object.keys(cm).filter(function (k) { return !(k in bm); })).sort();
    keys.forEach(function (k) {
      var p = k.split('|');
      if (!(k in bm)) {
        var e = nowByKey[k] || {};
        wdiff.added.push({ name: e.name || p[0], date: p[1], code: e.code || '', reason: e.reason || '', time: e.time || '' });
      } else if (!(k in cm)) wdiff.removed.push({ memberId: p[0], date: p[1], code: bm[k][0] });
      else if (bm[k][0] !== cm[k][0] || bm[k][1] !== cm[k][1] || bm[k][2] !== cm[k][2]) {
        var e2 = nowByKey[k] || {};
        wdiff.changed.push({ name: e2.name || p[0], date: p[1], before: bm[k][0], after: cm[k][0], reason: e2.reason || '', time: e2.time || '' });
      }
    });
    return wdiff;
  }
  /* 전송 전 비교(미리보기) 계산 — 서버의 api/fb/preview 와 같은 규칙 */
  function computePreviewState(payload, fetched) {
    var root = FB_MODES[payload.mode];
    var target = payload.target;
    var meta = (fetched.meta && typeof fetched.meta === 'object') ? fetched.meta : {};
    var curRev = String(meta.rev != null ? meta.rev : '');
    var lockEntry = (fetched.lock && typeof fetched.lock === 'object') ? fetched.lock : {};
    var locked = lockEntry.locked === true;
    var webMembers = fbList(fetched.members);
    var shifts = (fetched.shifts && typeof fetched.shifts === 'object') ? fetched.shifts : {};
    var ots = (fetched.ots && typeof fetched.ots === 'object') ? fetched.ots : {};
    var wantedStore = (fetched.wanted && typeof fetched.wanted === 'object') ? fetched.wanted : {};
    var revMatch = (String(payload.base_rev) === curRev);
    var mm = matchMembers(payload.members, webMembers);
    var matched = mm.matched, unmatched = mm.unmatched;
    var ym = E.internals.targetYm(target);
    var mdays = E.internals.monthLen(ym[0], ym[1]);
    var dates = [];
    for (var di = 1; di <= mdays; di++) dates.push(target + '-' + pad2(di));
    var rawShifts = payload.shifts || {}, rawOts = payload.ots || {};
    var nameByWid = {};
    webMembers.forEach(function (m) { nameByWid[String(m.id || '')] = String(m.name || ''); });
    var shiftUpdates = {}, changedCells = [];
    (payload.members || []).forEach(function (sm) {
      if (!sm || typeof sm !== 'object') return;
      var sid = String(sm.id || '');
      if (!matched[sid]) return;
      var wid = String(matched[sid].web.id || '');
      var sname = String(sm.name || matched[sid].web.name || '');
      dates.forEach(function (ds) {
        var k = sid + '_' + ds;
        if (!(k in rawShifts)) return;
        var wcode = schedToFbCode(rawShifts[k]);
        var wk = wid + '_' + ds;
        var cur = shifts[wk];
        var curNorm = (cur != null && cur !== '') ? canonCode(cur) : 'OFF';
        var newNorm = canonCode(wcode);
        if (curNorm === newNorm) return;
        if ((cur == null || cur === '') && newNorm === 'OFF') return;
        shiftUpdates[wk] = wcode;
        changedCells.push({ mid: wid, name: sname, date: ds, before: (cur != null && cur !== '') ? String(cur) : 'OFF', after: wcode });
      });
    });
    var desiredOts = {};
    (payload.members || []).forEach(function (sm) {
      if (!sm || typeof sm !== 'object') return;
      var sid = String(sm.id || '');
      if (!matched[sid]) return;
      var wid = String(matched[sid].web.id || '');
      dates.forEach(function (ds) {
        var k = sid + '_' + ds;
        if (!(k in rawOts)) return;
        var o = rawOts[k];
        if (!o || typeof o !== 'object') return;
        var h = parseFloat(o.hours || 0);
        if (isNaN(h) || h <= 0) return;
        if (h === Math.floor(h)) h = Math.floor(h);
        var note = String(o.note || '').trim();
        var lbl = String(o.label || '').trim();
        if (!note && FB_SPLIT_NOTES[lbl]) note = FB_SPLIT_NOTES[lbl];
        if (!note) note = '분할 커버';
        desiredOts[wid + '_' + ds] = { hours: h, note: note };
      });
    });
    var otsUpdates = {}, otsList = [], otsRemoved = [];
    var managedWids = {};
    Object.keys(matched).forEach(function (sid) { managedWids[String(matched[sid].web.id || '')] = 1; });
    Object.keys(desiredOts).forEach(function (wk) {
      var want = desiredOts[wk];
      var cur2 = ots[wk];
      var curH = 0, curNote = '';
      if (cur2 && typeof cur2 === 'object') { curH = parseFloat(cur2.hours || 0) || 0; curNote = String(cur2.note || '').trim(); }
      if (cur2 && typeof cur2 === 'object' && curH === Number(want.hours) && curNote === want.note) return;
      otsUpdates[wk] = want;
      var i2 = wk.indexOf('_');
      var mid2 = wk.slice(0, i2), ds2 = wk.slice(i2 + 1);
      otsList.push({ mid: mid2, name: nameByWid[mid2] || '', date: ds2, hours: want.hours, note: want.note, before_hours: (cur2 && typeof cur2 === 'object') ? curH : null, before_note: curNote });
    });
    Object.keys(monthSubset(ots, target)).forEach(function (wk) {
      if (wk in desiredOts) return;
      var cur3 = ots[wk];
      if (!cur3 || typeof cur3 !== 'object') return;
      var i3 = wk.indexOf('_');
      var mid3 = wk.slice(0, i3), ds3 = wk.slice(i3 + 1);
      if (!managedWids[mid3]) return;
      var note3 = String(cur3.note || '');
      if (note3.indexOf('분할 커버') < 0) return;
      otsRemoved.push({ mid: mid3, name: nameByWid[mid3] || '', date: ds3, hours: parseFloat(cur3.hours || 0) || 0, note: note3 });
      otsUpdates[wk] = null;
    });
    var manualEdits = [];
    var ag = payload.auto_grid, fg = payload.final_grid;
    if (ag && fg) {
      (payload.members || []).forEach(function (sm) {
        if (!sm || typeof sm !== 'object') return;
        var sid = String(sm.id || '');
        var a = ag[sid], f = fg[sid];
        if (!Array.isArray(a) || !Array.isArray(f)) return;
        for (var i4 = 0; i4 < dates.length; i4++) {
          if (i4 >= a.length || i4 >= f.length) break;
          var ac = a[i4] ? canonCode(a[i4]) : 'OFF', fc = f[i4] ? canonCode(f[i4]) : 'OFF';
          if (ac !== fc) manualEdits.push({ mid: sid, name: String(sm.name || ''), date: dates[i4], auto: ac, final: fc });
        }
      });
    }
    var wantedNow = normalizeWanted(wantedStore, target, webMembers);
    var baseHash = String(payload.base_wanted_hash || '');
    var wantedChanged = !!baseHash && (baseHash !== wantedNow.hash);
    var wdiff = wantedChanged ? wantedDiff(payload.base_wanted, wantedNow.entries) : { added: [], removed: [], changed: [] };
    var wantedChangedCount = wdiff.added.length + wdiff.removed.length + wdiff.changed.length;
    var hasChanges = !!Object.keys(shiftUpdates).length || !!Object.keys(otsUpdates).length;
    return {
      ok: true, mode: payload.mode, root: root, target: target,
      rev: { base: String(payload.base_rev), current: curRev, match: revMatch },
      lock: { locked: locked, info: lockEntry },
      summary: {
        changed_cells: changedCells.length, ots_count: otsList.length, ots_removed: otsRemoved.length,
        unmatched_count: unmatched.length, manual_edits: manualEdits.length,
        wanted_changed: wantedChanged, wanted_changed_count: wantedChangedCount,
        support_excluded: parseInt(payload.support_count || 0, 10) || 0,
        locked: locked, rev_match: revMatch, has_changes: hasChanges
      },
      changed_cells: changedCells, ots: otsList, ots_removed: otsRemoved, unmatched: unmatched, manual_edits: manualEdits,
      wanted: { changed: wantedChanged, diff: wdiff, hash_now: wantedNow.hash },
      support_excluded: parseInt(payload.support_count || 0, 10) || 0,
      backup_plan: { keep: BACKUP_KEEP, would_create: true },
      generated_at_kst: kstLabel(),
      _internal: { shiftUpdates: shiftUpdates, otsUpdates: otsUpdates, curRev: curRev, wantedNow: wantedNow, webMembers: webMembers }
    };
  }
  function fetchForWrite(mode, target) {
    var root = FB_MODES[mode];
    return Promise.all([
      req('GET', root + '/roster_locks/' + encodeURIComponent(target)),
      req('GET', root + '/meta'),
      req('GET', root + '/members'),
      req('GET', root + '/wanted'),
      req('GET', root + '/shifts'),
      req('GET', root + '/ots'),
      req('GET', root + '/backups', undefined, 'shallow=true')
    ]).then(function (r) {
      return { lock: r[0] || {}, meta: r[1] || {}, members: r[2], wanted: r[3] || {}, shifts: r[4] || {}, ots: r[5] || {}, backups: r[6] };
    });
  }
  function doPreview() {
    if (SC.busy) return;
    if (!guardAdmin()) return;
    if (!SC.plan || SC.stage !== 'confirmed') { toast('3단계에서 [최종 확정]을 먼저 눌러 주세요'); return; }
    SC.busy = true; setErr4(''); renderStep4();
    var payload = buildPushPayload();
    fetchForWrite(SC.mode, SC.target).then(function (fetched) {
      var p = computePreviewState(payload, fetched);
      SC.preview = p;
      SC.busy = false;
      renderStep4();
      openPreviewModal();
    }).catch(function (e) { SC.busy = false; showErr4(errText(e)); renderStep4(); });
  }
  function previewBlockReason(p) {
    var s = (p && p.summary) || {};
    if (s.locked || (p && p.lock && p.lock.locked)) return '🔒 잠긴 달은 전송할 수 없어요 — 잠금을 해제한 뒤 다시 불러와 주세요';
    if (p && p.rev && p.rev.match === false) return 'rev가 달라요 — 웹이 그사이 바뀌었어요. 다시 불러온 뒤 비교해 주세요';
    if (s.unmatched_count > 0) return '미매칭 인원을 먼저 정리해 주세요';
    if (!s.has_changes) return '바뀌는 칸이 없어요 (전송할 내용 없음)';
    return '';
  }
  function doPush() {
    if (SC.busy) return Promise.resolve();
    if (!SC.preview) return Promise.resolve();
    var why = previewBlockReason(SC.preview); if (why) { showErr4(why); return Promise.resolve(); }
    SC.busy = true; setErr4(''); renderStep4(); updatePreviewButtons();
    var payload = buildPushPayload();
    payload.base_rev = SC.preview.rev ? String(SC.preview.rev.current) : payload.base_rev;
    var mode = SC.mode, root = FB_MODES[mode], target = SC.target;
    var sess = cloudSession() || {};
    var actor = sess.name || (sess.is_owner ? '대표 관리자' : (sess.emp_no || '관리자'));
    return fetchForWrite(mode, target).then(function (fetched) {
      var p = computePreviewState(payload, fetched);
      if (p.lock.locked) throw new Error('🔒 ' + target + ' 근무표는 잠겨 있어 전송할 수 없어요. 잠금을 해제한 뒤 다시 시도해 주세요.');
      if (!p.rev.match) throw new Error('웹 근무표가 그사이 바뀌었어요 (rev ' + (payload.base_rev || '-') + ' → ' + (p.rev.current || '-') + '). 다시 불러온 뒤 전송해 주세요.');
      if (p.unmatched.length) throw new Error('웹 명단에서 매칭되지 않는 인원이 있어요: ' + p.unmatched.map(function (u) { return u.name || u.id; }).join(', '));
      var meta = (fetched.meta && typeof fetched.meta === 'object') ? fetched.meta : {};
      var curRev = String(meta.rev != null ? meta.rev : '');
      var newRev = bumpRev(curRev);
      var now = kstNow();
      var existingIds = (fetched.backups && typeof fetched.backups === 'object' && !Array.isArray(fetched.backups)) ? Object.keys(fetched.backups).filter(function (k) { return fetched.backups[k]; }).sort() : [];
      var bid = backupId(now, existingIds);
      var allIds = existingIds.concat([bid]).sort();
      var keepIds = allIds.slice(-BACKUP_KEEP);
      var pruneIds = allIds.filter(function (i) { return keepIds.indexOf(i) < 0; });
      var backupData = { shifts: monthSubset(fetched.shifts, target), ots: monthSubset(fetched.ots, target) };
      var backupMeta = { id: bid, kind: 'push', mode: mode, target: target, created_at: kstIso(now), created_at_kst: kstLabel(now),
        by: actor, by_fb: sess.email || '', rev_before: curRev, rev_after: newRev,
        changed_cells: p.changed_cells.length, ots_count: p.ots.length, ots_removed: p.ots_removed.length,
        shifts_count: Object.keys(backupData.shifts).length, ots_snapshot_count: Object.keys(backupData.ots).length };
      var patch = {};
      var su = p._internal.shiftUpdates, ou = p._internal.otsUpdates;
      Object.keys(su).forEach(function (k) { patch['shifts/' + k] = su[k]; });
      Object.keys(ou).forEach(function (k) { patch['ots/' + k] = ou[k]; });
      patch['backups/' + bid + '/meta'] = backupMeta;
      patch['backups/' + bid + '/data'] = backupData;
      pruneIds.forEach(function (old) { patch['backups/' + old] = null; });
      patch['meta/rev'] = newRev;
      patch['meta/updated_at'] = kstIso(now);
      patch['meta/updated_by'] = actor;
      patch['meta/app'] = 'shift-scheduler';
      return req('PATCH', root, patch).then(function () {
        return { ok: true, mode: mode, root: root, target: target, rev_before: curRev, rev_after: newRev, rev: newRev, backup: backupMeta,
          backup_pruned: pruneIds, changed_cells: p.changed_cells, ots: p.ots, ots_removed: p.ots_removed, unmatched: p.unmatched,
          manual_edits: p.manual_edits, wanted_changed: p.wanted.changed, wanted_hash: p._internal.wantedNow.hash,
          wanted_now: p._internal.wantedNow.entries, summary: p.summary, patched_keys: Object.keys(patch).length, committed_at_kst: kstLabel(now) };
      }, function (e) {
        /* 응답이 실패여도 실제로는 저장됐을 수 있다 — meta rev 로 확인 */
        return req('GET', root + '/meta').then(function (m2) {
          if (m2 && String(m2.rev) === newRev) {
            return { ok: true, mode: mode, root: root, target: target, rev_before: curRev, rev_after: newRev, rev: newRev, backup: backupMeta,
              backup_pruned: pruneIds, changed_cells: p.changed_cells, ots: p.ots, ots_removed: p.ots_removed, unmatched: p.unmatched,
              manual_edits: p.manual_edits, summary: p.summary, patched_keys: Object.keys(patch).length, verified_after_failure: true };
          }
          throw new Error('웹에 저장하지 못했어요 (' + ((e && e.status) || '연결 끊김') + '). 단일 PATCH라 변경 내용은 저장되지 않았습니다. 다시 시도해 주세요.');
        }, function () {
          throw new Error('웹에 저장하지 못했어요 (' + ((e && e.status) || '연결 끊김') + '). 단일 PATCH라 변경 내용은 저장되지 않았습니다. 다시 시도해 주세요.');
        });
      });
    }).then(function (res) {
      SC.lastPush = res;
      if (SC.pulled) {
        SC.pulled.rev = res.rev_after || SC.pulled.rev;
        if (res.wanted_now) SC.pulled.wanted = { entries: res.wanted_now, hash: res.wanted_hash || '', count: res.wanted_now.length };
      }
      SC.preview = null;
      SC.busy = false;
      closePreviewModal();
      setSendResult('✅ 전송 완료 · rev ' + (res.rev_before || '-') + ' → ' + (res.rev_after || '-') + ' · 바뀐 칸 ' + (res.changed_cells || []).length + ' · +4h ' + (res.ots || []).length + '건 · 백업 ' + ((res.backup && res.backup.created_at_kst) || '') + ' (최근 ' + BACKUP_KEEP + '회 보관)');
      saveState(); renderStep4();
      toast('웹으로 보냈어요 · rev ' + (res.rev_after || '-'), 3000);
      try { clearDraftInCloud(); } catch (e) {}
      try { if (window.__rosterCloud && window.__rosterCloud.refreshEtags) window.__rosterCloud.refreshEtags(root); } catch (e) {}
      return fbPull(SC.mode, SC.target).then(function (pr) { if (SC.mode === pr.mode) { applyPull(pr, true); } }).catch(function () {});
    }).catch(function (e) {
      SC.busy = false;
      showErr4(errText(e)); renderStep4(); updatePreviewButtons();
    });
  }
  function doRestore(backupIdStr) {
    if (SC.busy) return Promise.resolve();
    if (!guardAdmin()) return Promise.resolve();
    var target = SC.target, mode = SC.mode, root = FB_MODES[mode];
    if (!SC.pulled) { toast('먼저 [웹에서 불러오기]를 눌러 주세요'); return Promise.resolve(); }
    if (!backupIdStr) {
      var list = (SC.pulled && SC.pulled.backups) || [];
      for (var i = 0; i < list.length; i++) if (list[i] && (!list[i].target || list[i].target === target)) { backupIdStr = list[i].id; break; }
      if (!backupIdStr) { toast('되돌릴 백업이 없어요'); return Promise.resolve(); }
    }
    SC.busy = true; setErr4(''); renderStep4();
    var sess = cloudSession() || {};
    var actor = sess.name || (sess.is_owner ? '대표 관리자' : (sess.emp_no || '관리자'));
    var baseRev = SC.pulled && SC.pulled.rev != null ? String(SC.pulled.rev) : '';
    return Promise.all([
      req('GET', root + '/roster_locks/' + encodeURIComponent(target)),
      req('GET', root + '/meta'), req('GET', root + '/shifts'), req('GET', root + '/ots'),
      req('GET', root + '/backups/' + encodeURIComponent(backupIdStr) + '/data'),
      req('GET', root + '/backups/' + encodeURIComponent(backupIdStr) + '/meta'),
      req('GET', root + '/backups', undefined, 'shallow=true')
    ]).then(function (r) {
      var lockEntry = (r[0] && typeof r[0] === 'object') ? r[0] : {};
      var meta = (r[1] && typeof r[1] === 'object') ? r[1] : {};
      var shifts = (r[2] && typeof r[2] === 'object') ? r[2] : {};
      var ots = (r[3] && typeof r[3] === 'object') ? r[3] : {};
      var bdataRaw = r[4], bmetaRaw = r[5];
      var bmeta = (bmetaRaw && typeof bmetaRaw === 'object') ? bmetaRaw : {};
      var bdata = bdataRaw;
      if (!bdata || typeof bdata !== 'object') {
        var emptyOk = !!(bmetaRaw && typeof bmetaRaw === 'object' && bmeta.shifts_count === 0 && bmeta.ots_snapshot_count === 0);
        if (!emptyOk) throw new Error('되돌릴 백업을 찾을 수 없어요');
        bdata = { shifts: {}, ots: {} };
      }
      if (bmeta.target && String(bmeta.target) !== target) throw new Error('백업의 대상 월이 지금 대상 월과 달라요');
      var curRev = String(meta.rev != null ? meta.rev : '');
      if (lockEntry.locked === true) throw new Error('🔒 ' + target + ' 근무표는 잠겨 있어 되돌릴 수 없어요.');
      if (String(baseRev) !== curRev) throw new Error('웹 근무표가 그사이 바뀌었어요 (rev ' + (baseRev || '-') + ' → ' + (curRev || '-') + '). 다시 불러온 뒤 시도해 주세요.');
      var curS = monthSubset(shifts, target), curO = monthSubset(ots, target);
      var bS = (bdata.shifts && typeof bdata.shifts === 'object') ? bdata.shifts : {};
      var bO = (bdata.ots && typeof bdata.ots === 'object') ? bdata.ots : {};
      var patch = {}, restoredS = 0, deletedS = 0, restoredO = 0, deletedO = 0;
      function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
      var allKS = Object.keys(curS).concat(Object.keys(bS).filter(function (k) { return !(k in curS); })).sort();
      allKS.forEach(function (k) {
        if (k in bS) { if (!(k in curS) || !same(curS[k], bS[k])) { patch['shifts/' + k] = bS[k]; restoredS++; } }
        else { patch['shifts/' + k] = null; deletedS++; }
      });
      var allKO = Object.keys(curO).concat(Object.keys(bO).filter(function (k) { return !(k in curO); })).sort();
      allKO.forEach(function (k) {
        if (k in bO) { if (!(k in curO) || !same(curO[k], bO[k])) { patch['ots/' + k] = bO[k]; restoredO++; } }
        else { patch['ots/' + k] = null; deletedO++; }
      });
      var now = kstNow(), newRev = bumpRev(curRev);
      var existingIds = (r[6] && typeof r[6] === 'object' && !Array.isArray(r[6])) ? Object.keys(r[6]).filter(function (k) { return r[6][k]; }).sort() : [];
      var bid = backupId(now, existingIds);
      var allIds = existingIds.concat([bid]).sort();
      var keepIds = allIds.slice(-BACKUP_KEEP);
      var pruneIds = allIds.filter(function (x) { return keepIds.indexOf(x) < 0; });
      var newBmeta = { id: bid, kind: 'restore', mode: mode, target: target, created_at: kstIso(now), created_at_kst: kstLabel(now),
        by: actor, by_fb: sess.email || '', rev_before: curRev, rev_after: newRev, restored_backup_id: backupIdStr,
        restored_shifts: restoredS, deleted_shifts: deletedS, restored_ots: restoredO, deleted_ots: deletedO,
        shifts_count: Object.keys(curS).length, ots_snapshot_count: Object.keys(curO).length };
      patch['backups/' + bid + '/meta'] = newBmeta;
      patch['backups/' + bid + '/data'] = { shifts: curS, ots: curO };
      pruneIds.forEach(function (old) { patch['backups/' + old] = null; });
      patch['meta/rev'] = newRev;
      patch['meta/updated_at'] = kstIso(now);
      patch['meta/updated_by'] = actor;
      patch['meta/app'] = 'shift-scheduler';
      return req('PATCH', root, patch).then(function () {
        return { ok: true, restored_backup_id: backupIdStr, rev_before: curRev, rev_after: newRev, restored_shifts: restoredS, deleted_shifts: deletedS,
          restored_ots: restoredO, deleted_ots: deletedO, backup: newBmeta };
      });
    }).then(function (res) {
      SC.busy = false;
      setSendResult('↩️ 되돌리기 완료 · 백업 ' + (res.restored_backup_id || '') + ' 시점으로 복원 · rev ' + (res.rev_before || '-') + ' → ' + (res.rev_after || '-') + ' · 근무 ' + res.restored_shifts + '칸 복원/' + res.deleted_shifts + '칸 삭제 · 시간외 ' + res.restored_ots + '건 복원/' + res.deleted_ots + '건 삭제');
      saveState(); renderStep4();
      toast('백업으로 되돌렸어요 · rev ' + (res.rev_after || '-'), 3000);
      try { if (window.__rosterCloud && window.__rosterCloud.refreshEtags) window.__rosterCloud.refreshEtags(FB_MODES[mode]); } catch (e) {}
      return fbPull(SC.mode, SC.target).then(function (pr) { if (SC.mode === pr.mode) applyPull(pr, true); }).catch(function () {});
    }).catch(function (e) { SC.busy = false; showErr4(errText(e)); renderStep4(); });
  }

  /* ---------------- v1.7.3 — 기기 간 초안 임시 저장 (현재 모드 경로 /drafts/current) ---------------- */
  function draftPath() { return FB_MODES[globalMode()] + '/drafts/current'; }
  function snapshotDraft() {
    var d = { schema: 1, mode: globalMode(), target: SC.target, stage: SC.stage, saved_at_kst: kstLabel(), saved_by: (cloudSession() || {}).name || '' };
    DRAFT_KEEP_KEYS.forEach(function (k) { d[k] = SC[k]; });
    try { d.staff = loadStaff(); } catch (e) {}
    return d;
  }
  function saveDraftToCloud() {
    if (!isAdmin() || SC.busy) return Promise.resolve(false);
    if (!SC.plan || SC.stage === 'none') return Promise.resolve(false);
    try { return req('PUT', draftPath(), snapshotDraft()).then(function () { return true; }, function () { return false; }); } catch (e) { return Promise.resolve(false); }
  }
  function clearDraftInCloud() {
    if (!isAdmin()) return Promise.resolve(false);
    return req('DELETE', draftPath()).then(function () { return true; }, function () { return false; });
  }
  function hideDraftBanner() { var b = $('schedDraftBanner'); if (b) b.classList.add('hidden'); }
  function renderDraftBanner() {
    var b = $('schedDraftBanner'); if (!b) return;
    var d = SC.cloudDraft;
    if (!d || !d.plan || !d.target) { b.classList.add('hidden'); return; }
    var t = $('schedDraftBannerText');
    if (t) t.textContent = '💾 다른 기기에서 이어서 할 초안이 있어요 · ' + d.target + ' · ' + (d.stage === 'final' ? '3단계 확정 전' : (d.stage === 'confirmed' ? '4단계 전송 전' : '2단계 초안')) +
      (d.saved_at_kst ? ' · ' + d.saved_at_kst : '') + (d.saved_by ? ' · ' + d.saved_by : '');
    b.classList.remove('hidden');
  }
  function checkCloudDraft() {
    if (!isAdmin() || SC.busy) return Promise.resolve();
    var mp = draftPath();
    return req('GET', mp).then(function (d) {
      if (draftPath() !== mp) return;
      if (d && typeof d === 'object' && d.plan && d.target && d.schema === 1) {
        SC.cloudDraft = d; renderDraftBanner();
      } else { SC.cloudDraft = null; hideDraftBanner(); }
    }, function () {});
  }
  function resumeCloudDraft() {
    var d = SC.cloudDraft;
    if (!d || !d.plan) { toast('이어서 할 초안이 없어요'); return; }
    if (!guardAdmin()) return;
    if (SC.busy) return;
    DRAFT_KEEP_KEYS.forEach(function (k) { if (d[k] !== undefined) SC[k] = d[k]; });
    if (d.staff && typeof d.staff === 'object') { try { saveStaff(Object.assign({}, loadStaff(), d.staff)); } catch (e) {} }
    if (SC.target && (!SC.rules || SC.rules._target !== SC.target)) { SC.rules = rulesForTarget(SC.target); SC.rules._target = SC.target; }
    if (d.stage === 'confirmed') SC.stage = 'confirmed'; else if (d.stage === 'final') SC.stage = 'final'; else SC.stage = 'draft';
    SC.preview = null; SC.busy = false; SC.err = '';
    SC.cloudDraft = null; hideDraftBanner();
    saveState();
    goStep(activeStepFromState());
    renderAll();
    toast('💾 ' + d.target + ' 초안을 이어서 불러왔어요 · ' + (SC.stage === 'confirmed' ? '4단계 전송 전' : (SC.stage === 'final' ? '3단계 확정 전' : '2단계 초안')) + (d.saved_at_kst ? ' (' + d.saved_at_kst + ')' : ''), 3200);
  }
  function discardCloudDraft() {
    if (!guardAdmin()) return;
    SC.cloudDraft = null; hideDraftBanner();
    clearDraftInCloud();
    toast('임시 저장한 초안을 버렸어요', 2400);
  }

  /* ---------------- Worker 실행 ---------------- */
  function getWorker() {
    if (worker) return worker;
    worker = new Worker('scheduler-worker.js');
    worker.onmessage = function (ev) {
      var m = ev.data || {};
      if (m.type === 'progress') { if (waits[m.id] && waits[m.id].onProgress) waits[m.id].onProgress(m.text); return; }
      var cb = waits[m.id];
      if (!cb) return;
      delete waits[m.id];
      if (m.ok) cb.resolve(m.result); else cb.reject(new Error(m.error || '편성 오류'));
    };
    worker.onerror = function (ev) {
      Object.keys(waits).forEach(function (id) { waits[id].reject(new Error((ev && ev.message) || '편성 엔진 오류')); delete waits[id]; });
    };
    return worker;
  }
  function wcall(cmd, extra, onProgress) {
    return new Promise(function (resolve, reject) {
      var id = ++reqSeq;
      waits[id] = { resolve: resolve, reject: reject, onProgress: onProgress };
      var msg = Object.assign({ id: id, cmd: cmd }, extra || {});
      try { getWorker().postMessage(msg, msg.buffer ? [msg.buffer] : undefined); }
      catch (e) { delete waits[id]; reject(e); }
    });
  }
  function randomSeed() { return Math.floor(Math.random() * 900000) + 1000; }
  function errText(e) { return (e && e.message) ? e.message : String(e); }
  /* v1.7.14 — 최상위 오류 안내를 이해 가능한 한국어로 래핑 (영문 JS 런타임 원문을 그대로 노출하지 않는다 · H2) */
  function schedErr(e) {
    var m = errText(e);
    if (/Cannot read propert|is not a function|is not defined|undefined is not an object|null is not an object|Invalid regular expression|Assignment to constant/i.test(m)) {
      return '자동 편성 중 예상치 못한 오류가 발생했어요 — 구역 인원·규칙 설정을 확인한 뒤 다시 시도해 주세요. (' + m + ')';
    }
    return m;
  }

  /* ---------------- 위저드 단계 ---------------- */
  function goStep(n) {
    ['1', '2', '3', '4'].forEach(function (s) {
      var el = $('schedStep' + s); if (el) el.classList.toggle('hidden', s !== String(n));
    });
    document.querySelectorAll('#schedStepper .sched-step').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-goto') === String(n)); });
    renderAll();
  }
  function activeStepFromState() {
    if (SC.stage === 'confirmed') return 4;
    if (SC.stage === 'final') return 3;
    if (SC.stage === 'draft') return 2;
    return 1;
  }

  function guardAdmin() {
    if (isAdmin()) return true;
    try { toast('관리자 권한이 필요해요'); } catch (e) {}
    return false;
  }

  function errTextFor(id, msg) {
    var el = $(id);
    if (!el) return;
    if (msg) { el.textContent = msg; el.classList.remove('hidden'); } else { el.textContent = ''; el.classList.add('hidden'); }
  }
  function setErr1(m) { errTextFor('schedErr1', m); }
  function setErr2(m) { errTextFor('schedErr2', m); }
  function setErr3(m) { errTextFor('schedErr3', m); }
  function setErr4(m) { errTextFor('schedErr4', m); }
  function showErr4(m) { setErr4(m); toast(m, 3600); }
  function setSendResult(t) { var el = $('schedSendResult'); if (el) { el.textContent = t || ''; el.classList.toggle('hidden', !t); } }
  function setProgress(text) { var el = $('schedProgress'); if (el) { el.textContent = text || ''; el.classList.toggle('hidden', !text); } }
  function setProgress2(text) { var el = $('schedProgress2'); if (el) { el.textContent = text || ''; el.classList.toggle('hidden', !text); } }

  /* ---------------- 렌더 ---------------- */
  function renderAll() {
    if (!mounted) return;
    renderModeBar(); renderStep1(); renderStep2(); renderStep3(); renderStep4();
    renderStepper();
  }
  function renderStepper() {
    var en = SC.stage !== 'none';
    [2, 3, 4].forEach(function (n) { var b = document.querySelector('#schedStepper .sched-step[data-goto="' + n + '"]'); if (b) b.disabled = !(n === 2 ? en : (n === 3 ? (SC.stage === 'final' || SC.stage === 'confirmed') : SC.stage === 'confirmed')); });
  }
  function renderModeBar() {
    var gm = globalMode();
    if (SC.mode !== gm) SC.mode = gm;
    var live = SC.mode === 'live';
    var lb = $('schedModeLabel');
    if (lb) { lb.textContent = live ? '🟢 실서버 (/roster/)' : '🧪 테스트 서버 (/roster_staging/)'; lb.setAttribute('data-mode', SC.mode); }
    var bar = $('schedModeBar'); if (bar) bar.classList.toggle('live', live);
    /* v1.7.7 — 전환 버튼은 상단 헤더(실서버) / 노란 배너(테스트 모드) 중 1곳만. 모드바는 현재 모드 상태 표시만 */
    var meta = $('schedModeMeta');
    if (meta) {
      var s = cloudSession();
      meta.textContent = s ? (('로그인: ' + (s.name || '') + ' (' + (s.emp_no || '') + ') · ' + (live ? '실서버' : '테스트')) ) : '로그인 정보 없음';
    }
  }
  function renderStep1() {
    var ti = $('schedTargetInput'); if (ti && document.activeElement !== ti) ti.value = SC.target;
    var info = $('schedPullInfo');
    if (info) {
      var p = SC.pulled;
      if (p && p.target === SC.target) info.textContent = (p.mode === 'live' ? '🟢 실서버' : '🧪 테스트 서버') + ' · rev ' + (p.rev || '-') + ' · ' + (SC.members || []).length + '명 · 원티드 ' + ((p.wanted && p.wanted.count) || 0) + '건 · 전달 경계 ' + (SC.prevMonth || '-') + (p.lock && p.lock.locked ? ' · 🔒 잠긴 달' : '') + (p.fetched_at_kst ? ' · ' + p.fetched_at_kst : '');
      else if (SC.wantedMeta && SC.wantedMeta.source) info.textContent = '엑셀 자료 · ' + SC.wantedMeta.source + ' · 원티드 ' + (SC.wanted || []).length + '건 · ' + (SC.members || []).length + '명';
      else info.textContent = '아직 불러온 자료가 없어요 — [🌐 웹에서 불러오기] 또는 엑셀 파일로 불러와 주세요.';
    }
    var fw = $('schedFileInfo');
    if (fw) fw.textContent = SC.wantedMeta && SC.wantedMeta.warnings && SC.wantedMeta.warnings.length ? ('⚠ ' + SC.wantedMeta.warnings.join(' / ')) : '';
    var rb = $('schedRulesBox');
    if (rb) {
      var r = currentRules();
      var stt = r.shiftTimes || SHIFT_TIMES;
      var tt = function (k) { var a = stt[k] || SHIFT_TIMES[k] || ['', '']; return a[0] + '~' + a[1]; };
      var nmaxN = parseInt(r.nMax, 10) || 3;
      rb.textContent = '기준: 평일 ' + (SC.plan && SC.plan.info && SC.plan.info.stdDays != null ? SC.plan.info.stdDays : '') + (SC.plan && SC.plan.info && SC.plan.info.stdDays != null ? '일 · ' + SC.plan.info.stdHours + 'h' : '') +
        ' · D ' + tt('D') + ' · E ' + tt('E') + ' · N ' + tt('N') + ' · 9A ' + tt('9') + ' · 10A ' + tt('10') + ' · 11A ' + tt('11') + ' · 12P ' + tt('12') +
        ' · 최대 연속 ' + r.maxStreak + '일 · N 2~' + nmaxN + '연속(' + (nmaxN >= 4 ? 'N ' + (nmaxN + 1) + '연속 금지' : '4연속 금지') + ') · OFF 기본 ' + rulesOffDaysPreview(SC.target, r.holidays) + '일(주말+공휴일)' +
        ' · 공휴일: ' + ((r.holidays || []).join(', ') || '없음');
    }
    renderStaffBox();
    renderRulesEditor(false);
    var nex = $('schedNExcludedNote');
    if (nex) { var ntxt = nExcludedText(); nex.textContent = ntxt ? ('☑ N 가능 해제 — ' + ntxt) : ''; nex.classList.toggle('hidden', !ntxt); }
    var busy = SC.busy;
    ['schedPullBtn', 'schedCopyBtn', 'schedClearDataBtn', 'schedRunDraftBtn'].forEach(function (id) { var b = $(id); if (b) b.disabled = busy; });
  }
  function renderStaffBox() {
    /* v1.7.6 — 읽기 전용 요약 테이블. 직원 구역·휴직·복직·임용일·소아 자격·퇴사는 승인·명단 한 곳에서 관리한다 */
    var box = $('schedStaffBox'); if (!box) return;
    var members = SC.members || [];
    var staff = loadStaff();
    var sum = $('schedStaffSummary');
    if (sum) {
      var exN = members.filter(function (m) { return isStaffExcluded(m, staff) || isNonWorkingZone(m.zone); }).length;
      sum.textContent = members.length ? (members.length + '명 · 편성 ' + (members.length - exN) + '명' + (exN ? ' · 제외 ' + exN + '명' : '')) : '';
    }
    if (!members.length) { box.innerHTML = '<div class="sched-note">웹에서 불러오거나 엑셀로 명단을 먼저 불러와 주세요.</div>'; return; }
    var rows = members.map(function (m) {
      var st = staffRecordFor(m, staff) || {};
      var zoneEx = isNonWorkingZone(m.zone);
      var excluded = !!st.excluded;
      var offUi = excluded || zoneEx;
      var state = zoneEx ? '<span class="sched-staff-badge" title="승인·명단 구역 ' + esc(m.zone) + ' — 편성 대상에서 자동 제외">휴직/제외 · ' + esc(m.zone) + '</span>'
        : (excluded ? '<span class="sched-staff-badge">휴직/제외</span>' : '편성');
      var nOk = effectiveCanNight(st.canNight, m.zone);   /* v1.7.13 — ☑ N 가능 */
      return '<tr class="' + (offUi ? 'sched-staff-off' : '') + '"><td>' + esc(m.zone) + '</td><td>' + esc(m.name) + '</td><td>' + esc(m.empNo || '') + '</td>' +
        '<td>' + (st.hireDate ? esc(st.hireDate) : '<span style="opacity:0.45">-</span>') + '</td>' +
        '<td style="text-align:center">' + (st.aOk === true ? '✓' : '<span style="opacity:0.45">-</span>') + '</td>' +
        '<td style="text-align:center">' + (st.sonaOk === true ? '✓' : '<span style="opacity:0.45">-</span>') + '</td>' +
        '<td style="text-align:center">' + (nOk ? '✓' : '<span style="opacity:0.45">-</span>') + '</td>' +
        '<td>' + state + '</td></tr>';
    }).join('');
    box.innerHTML = '<table class="sched-table sched-staff-table"><thead><tr><th>구역</th><th>이름</th><th>사번</th><th>임용일</th><th>A구역 가능</th><th>소아 가능</th><th>N 가능</th><th>편성 상태</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  /* v1.7.13 — ☑ N 가능 해제된 3교대(zone) 인원 요약 ("N 제외 N명 (이름…)") — 0명이면 빈 문자열 (표시 안 함) */
  function nExcludedMembers() {
    var staff = loadStaff();
    return (SC.members || []).filter(function (m) {
      if (isNonWorkingZone(m.zone)) return false;
      if (String(m.zone || '').trim() === '총괄' || String(m.zone || '').trim() === '술기') return false;   /* 역할 기본 N=0 — N 제외 요약 대상 아님 */
      var st = staffRecordFor(m, staff) || {};
      if (st.excluded) return false;
      return effectiveCanNight(st.canNight, m.zone) === false;
    }).map(function (m) { return m.name; });
  }
  function nExcludedText() {
    var names = nExcludedMembers();
    if (!names.length) return '';
    return 'N 제외 ' + names.length + '명 (' + names.join(', ') + ')';
  }

  /* ---------------- v1.7.1 — ⚙ 규칙 잠금 보호 편집 · 직원 추가/제외/삭제 · 불러온 자료 비우기 ---------------- */
  function rulesTimeKeys() { return ['D', 'E', 'N', '9', '10', '11', '12']; }
  function rulesTimeLabel(k) { return ({ 'D': 'D', 'E': 'E', 'N': 'N', '9': '9A', '10': '10A', '11': '11A', '12': '12P' })[k] || k; }
  function rulesOffDaysPreview(target, holidays) {
    var ym = String(target).split('-'); var y = parseInt(ym[0], 10), m = parseInt(ym[1], 10);
    var n = new Date(y, m, 0).getDate(); var hs = {}; (holidays || []).forEach(function (h) { hs[h] = 1; });
    var c = 0;
    for (var d = 1; d <= n; d++) { var dow = new Date(y, m - 1, d).getDay(); var ds = target + '-' + pad2(d); if (dow === 0 || dow === 6 || hs[ds]) c++; }
    return c;
  }
  function rulesSig(r) { try { return JSON.stringify([SC.target, r.maxStreak, r.nMax, r.nMin, r.nMaxMonth, r.shiftTimes, r.holidays]); } catch (e) { return ''; } }
  function buildRulesEditHtml(r) {
    var st = r.shiftTimes || {};
    var tv = function (k, i) { return (st[k] && st[k][i]) || (SHIFT_TIMES[k] && SHIFT_TIMES[k][i]) || ''; };
    var y = parseInt(String(SC.target).slice(0, 4), 10);
    var builtin = mergedHolidays(y);
    var hols = (r.holidays || []).slice().sort();
    var chips = hols.length ? hols.map(function (ds) {
      return '<span class="sched-hol-chip">' + esc(ds) + (builtin[ds] ? ' ' + esc(builtin[ds]) : '') + '<button type="button" data-sched-hol-del="' + esc(ds) + '" title="공휴일 삭제" aria-label="' + esc(ds) + ' 공휴일 삭제">✕</button></span>';
    }).join('') : '<span class="sched-note">이 달 공휴일이 없습니다</span>';
    var times = rulesTimeKeys().map(function (k) {
      return '<div class="sched-rules-time-row"><span style="width:34px">' + rulesTimeLabel(k) + '</span>' +
        '<input type="time" class="input" data-sched-time="' + k + '" data-idx="0" value="' + esc(tv(k, 0)) + '"> ~ ' +
        '<input type="time" class="input" data-sched-time="' + k + '" data-idx="1" value="' + esc(tv(k, 1)) + '"></div>';
    }).join('');
    return '' +
      '<div class="sched-rules-grid">' +
        '<label class="sched-rules-field">최대 연속 근무일 (일)<input class="input" type="number" id="schedRuleMaxStreak" min="1" max="14" step="1" value="' + (parseInt(r.maxStreak, 10) || 5) + '"></label>' +
        '<label class="sched-rules-field">N 최대 연속 (일) — 기본 3 · 4연속 금지<input class="input" type="number" id="schedRuleNMax" min="1" max="7" step="1" value="' + (parseInt(r.nMax, 10) || 3) + '"></label>' +
        '<label class="sched-rules-field">N 최소 연속 (일) — 기본 2<input class="input" type="number" id="schedRuleNMin" min="1" max="7" step="1" value="' + (parseInt(r.nMin, 10) || 2) + '"></label>' +
        '<label class="sched-rules-field">월 최대 N (일) — 기본 8<input class="input" type="number" id="schedRuleNMaxMonth" min="1" max="31" step="1" value="' + (parseInt(r.nMaxMonth, 10) || 8) + '"></label>' +
        '<div class="sched-rules-field">OFF 기본 일수 — 자동 (주말 + 공휴일)<div class="sched-note" style="font-weight:500;font-size:12px" id="schedRuleOffPreview">' + rulesOffDaysPreview(SC.target, r.holidays) + '일 (공휴일 추가·삭제로 조정)</div></div>' +
      '</div>' +
      '<div class="sched-sub" style="margin-top:8px">근무 시각 (시작 ~ 종료)' +
        '<button type="button" class="btn btn-sm" id="schedTimesSyncBtn" style="margin-left:8px">🔄 알림·설정 시각 불러오기</button></div>' + times +
      '<div class="sched-sub" style="margin-top:8px">공휴일 (' + hols.length + '일)</div>' +
      '<div class="sched-rules-holrow" id="schedHolidayChips">' + chips + '</div>' +
      '<div class="sched-rules-holrow"><input type="date" class="input" id="schedHolidayAddInput" min="' + SC.target + '-01" max="' + SC.target + '-31" style="width:150px">' +
        '<button type="button" class="btn btn-sm" id="schedHolidayAddBtn">➕ 공휴일 추가</button>' +
        '<button type="button" class="btn btn-sm" id="schedHolidayBuiltinBtn">기본 공휴일 불러오기</button></div>';
  }
  function renderRulesWarn(r) {
    var w = $('schedRulesWarn'); if (!w) return;
    if (!rulesEditing || !r) { w.classList.add('hidden'); w.textContent = ''; return; }
    var msgs = [];
    if (parseInt(r.nMax, 10) > 3) msgs.push('⚠ N 최대 연속을 4 이상으로 바꾸면 법령·단협의 "N 4연속 금지" 제약이 약해져요 (기본 3 이하 권장).');
    else if (parseInt(r.maxStreak, 10) !== 5) msgs.push('⚠ 최대 연속 근무일을 기본 5일에서 바꾸면 연속근무 제약이 달라져요 — 저장 즉시 편성·검증에 반영됩니다.');
    if (msgs.length) { w.textContent = msgs[0]; w.classList.remove('hidden'); } else { w.classList.add('hidden'); w.textContent = ''; }
  }
  function renderRulesEditor(force) {
    var badge = $('schedRulesBadge');
    if (badge) { badge.textContent = rulesEditing ? '🔓 편집 중' : '🔒 규칙 잠김'; badge.classList.toggle('unlocked', rulesEditing); }
    var unlockBtn = $('schedRulesUnlockBtn'); if (unlockBtn) unlockBtn.classList.toggle('hidden', rulesEditing);
    var saveBtn = $('schedRulesSaveLockBtn'); if (saveBtn) saveBtn.classList.toggle('hidden', !rulesEditing);
    var resetBtn = $('schedRulesResetBtn'); if (resetBtn) resetBtn.classList.toggle('hidden', !rulesEditing);
    var cancelBtn = $('schedRulesCancelBtn'); if (cancelBtn) cancelBtn.classList.toggle('hidden', !rulesEditing);
    var editBox = $('schedRulesEdit'); if (!editBox) return;
    if (!rulesEditing || !rulesDraft) { editBox.classList.add('hidden'); editBox.innerHTML = ''; editBox.dataset.rendered = ''; renderRulesWarn(null); return; }
    if (force || editBox.dataset.rendered !== '1') {
      editBox.innerHTML = buildRulesEditHtml(rulesDraft); editBox.dataset.rendered = '1'; editBox.dataset.sig = rulesSig(rulesDraft);
    }
    editBox.classList.remove('hidden');
    renderRulesWarn(rulesDraft);
  }
  function validateRulesDraft() {
    var d = rulesDraft; if (!d) return '편집 중인 규칙이 없어요';
    var ms = parseInt(d.maxStreak, 10), nm = parseInt(d.nMax, 10);
    var nmin = parseInt(d.nMin, 10), nmm = parseInt(d.nMaxMonth, 10);
    if (d.nMin === undefined || d.nMin === '') nmin = 2;
    if (d.nMaxMonth === undefined || d.nMaxMonth === '') nmm = 8;
    if (!isFinite(ms) || ms < 1 || ms > 14) return '최대 연속 근무일은 1~14일 사이로 입력해 주세요';
    if (!isFinite(nm) || nm < 1 || nm > 7) return 'N 최대 연속은 1~7일 사이로 입력해 주세요';
    if (!isFinite(nmin) || nmin < 1 || nmin > 7) return 'N 최소 연속은 1~7일 사이로 입력해 주세요';
    if (!isFinite(nmm) || nmm < 1 || nmm > 31) return '월 최대 N 은 1~31일 사이로 입력해 주세요';
    if (nmin > nm) return 'N 최소 연속은 N 최대 연속보다 클 수 없어요';
    if (nmm < nm) return '월 최대 N 은 N 최대 연속보다 작을 수 없어요';
    if (!d.shiftTimes) d.shiftTimes = clone(SHIFT_TIMES);
    var keys = rulesTimeKeys();
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i]; var t = d.shiftTimes[k];
      if (!Array.isArray(t) || !/^\d{2}:\d{2}$/.test(String(t[0] || '')) || !/^\d{2}:\d{2}$/.test(String(t[1] || ''))) return rulesTimeLabel(k) + ' 근무 시각을 HH:MM 형식으로 입력해 주세요';
      if (t[0] === t[1]) return rulesTimeLabel(k) + ' 시작·종료 시각이 같아요';
    }
    d.maxStreak = ms; d.nMax = nm; d.nMin = nmin; d.nMaxMonth = nmm;
    d.holidays = (d.holidays || []).filter(function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(x) && x.indexOf(SC.target + '-') === 0; }).sort();
    return '';
  }
  /* v1.7.3 — 자동 편성 shiftTimes → 알림·설정 시간 계산 규칙(roster_v2_rules) 시작·종료 시각에 역동기화 */
  function syncTimesToCalcRules(st) {
    try {
      if (!st || !isAdmin()) return false;
      var list = JSON.parse(localStorage.getItem('roster_v2_rules') || 'null');
      if (!Array.isArray(list) || !list.length) return false;
      var codeOf = { 'D': 'D', 'E': 'E', 'N': 'N', '9': '9A', '10': '10A', '11': '11A', '12': '12P' };
      var ch = false;
      list.forEach(function (r0) {
        var k = r0 && codeOf[r0.code]; if (!k || !st[k]) return;
        if (r0.start !== st[k][0] || r0.end !== st[k][1]) { r0.start = st[k][0]; r0.end = st[k][1]; ch = true; }
      });
      if (ch) { try { localStorage.setItem('roster_v2_rules', JSON.stringify(list)); } catch (e) {} }
      return ch;
    } catch (e) { return false; }
  }
  function saveAndLockSchedRules() {
    if (!guardAdmin() || !rulesEditing || !rulesDraft) return;
    var err = validateRulesDraft(); if (err) { toast(err, 3200); return; }
    var r = clone(rulesDraft); r._target = SC.target;
    SC.rules = r; rulesEditing = false; rulesDraft = null;
    /* v1.7.5 — shiftTimes 를 실제로 편집(dirty)했을 때만 알림·설정 규칙으로 역반영한다.
       새 기기에서 첫 pull 전 마운트된 내장 기본 시각이 서버 rules 를 덮어쓰던 문제 방지. */
    var timesEdited = true;
    try { timesEdited = !rulesTimesBase || JSON.stringify(r.shiftTimes || {}) !== rulesTimesBase; } catch (e) { timesEdited = true; }
    rulesTimesBase = null;
    var synced = timesEdited ? syncTimesToCalcRules(r.shiftTimes) : false;
    try { if (timesEdited && r.shiftTimes) localStorage.setItem(SHIFT_TIMES_STORE, JSON.stringify(r.shiftTimes)); } catch (e) {}
    saveState(); renderAll();
    toast('자동 편성 규칙을 저장하고 다시 잠갔어요 — 다음 편성부터 반영돼요' + (synced ? ' · 알림·설정 근무 시각에도 반영' : ''), 3200);
  }
  /* 알림·설정에서 시간 계산 규칙을 저장할 때 자동 편성 기본 시각(SC.rules.shiftTimes)에도 반영한다 */
  window.__schedApplyShiftTimeDefaults = function (newTimes) {
    try {
      if (!newTimes || typeof newTimes !== 'object') return;
      var oldDefaults = storedShiftTimes();
      var merged = clone(oldDefaults);
      rulesTimeKeys().forEach(function (k) {
        var t = newTimes[k];
        if (Array.isArray(t) && t.length === 2) merged[k] = [String(t[0]), String(t[1])];
      });
      try { localStorage.setItem(SHIFT_TIMES_STORE, JSON.stringify(merged)); } catch (e) {}
      if (SC && SC.rules && !rulesEditing) {
        /* 알림·설정에서 방금 저장한 근무 시각을 자동 편성 규칙에도 그대로 반영 */
        var r = SC.rules;
        if (!r.shiftTimes) r.shiftTimes = {};
        rulesTimeKeys().forEach(function (k) {
          if (newTimes[k] && Array.isArray(newTimes[k]) && newTimes[k].length === 2) r.shiftTimes[k] = [String(newTimes[k][0]), String(newTimes[k][1])];
        });
        saveState(); if (mounted) renderAll();
      }
    } catch (e) {}
  };
  function handleRulesInput(t) {
    if (!rulesEditing || !rulesDraft || !t) return;
    if (t.id === 'schedRuleMaxStreak') { rulesDraft.maxStreak = parseInt(t.value, 10); renderRulesWarn(rulesDraft); return; }
    if (t.id === 'schedRuleNMax') { rulesDraft.nMax = parseInt(t.value, 10); renderRulesWarn(rulesDraft); return; }
    if (t.id === 'schedRuleNMin') { rulesDraft.nMin = parseInt(t.value, 10); renderRulesWarn(rulesDraft); return; }
    if (t.id === 'schedRuleNMaxMonth') { rulesDraft.nMaxMonth = parseInt(t.value, 10); renderRulesWarn(rulesDraft); return; }
    if (t.hasAttribute && t.hasAttribute('data-sched-time')) {
      var k = t.getAttribute('data-sched-time'), idx = parseInt(t.getAttribute('data-idx'), 10);
      if (!rulesDraft.shiftTimes) rulesDraft.shiftTimes = clone(SHIFT_TIMES);
      if (!rulesDraft.shiftTimes[k]) rulesDraft.shiftTimes[k] = clone(SHIFT_TIMES[k] || ['', '']);
      rulesDraft.shiftTimes[k][idx] = t.value;
    }
  }
  function addSchedHoliday() {
    if (!guardAdmin() || !rulesEditing || !rulesDraft) return;
    var inp = $('schedHolidayAddInput'); var ds = inp ? String(inp.value || '').trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ds) || ds.indexOf(SC.target + '-') !== 0) { toast(SC.target + ' 월 안의 날짜를 골라 주세요', 2400); return; }
    rulesDraft.holidays = (rulesDraft.holidays || []).slice();
    if (rulesDraft.holidays.indexOf(ds) < 0) rulesDraft.holidays.push(ds);
    rulesDraft.holidays.sort();
    renderRulesEditor(true);
    toast(ds + ' 공휴일을 추가했어요 (저장 후 잠그기를 누르면 반영)', 2200);
  }
  function toggleStaffExcluded(id) {
    if (!guardAdmin()) return;
    var m = (SC.members || []).filter(function (x) { return String(x.id) === String(id); })[0];
    if (!m) return;
    var staff = loadStaff(); var k = staffKeyOf(m);
    var st = staffRecordFor(m, staff) || { empNo: m.empNo || '', name: m.name };
    st.excluded = !st.excluded;
    staff[k] = st; saveStaff(staff); saveState(); renderAll();
    toast(st.excluded ? (m.name + '님을 이번 달 편성에서 제외했어요 (명단 기록은 유지)') : (m.name + '님을 편성에 다시 포함했어요'), 2600);
  }
  function addSchedStaff() {
    if (!guardAdmin()) return;
    var nameEl = $('schedAddName'), empEl = $('schedAddEmpNo'), zoneEl = $('schedAddZone'), hireEl = $('schedAddHire'), sonaEl = $('schedAddSona');
    var name = String(nameEl && nameEl.value || '').replace(/\s+/g, ' ').trim();
    var empNo = String(empEl && empEl.value || '').replace(/\s+/g, '').trim();
    var zone = E.internals.normZone(zoneEl && zoneEl.value || 'A구역');
    var hire = hireEl ? String(hireEl.value || '') : '';
    var sona = !!(sonaEl && sonaEl.checked);
    function addErr(msg) {
      toast(msg, 2600);
      var n = $('schedAddNote');
      if (n) { n.textContent = '⚠ ' + msg; n.style.color = '#b91c1c'; n.style.fontWeight = '800'; }
    }
    function addErrClear() {
      var n = $('schedAddNote');
      if (n) { n.textContent = STAFF_ADD_NOTE; n.style.color = ''; n.style.fontWeight = ''; }
    }
    if (!name) { addErr('직원 이름을 입력해 주세요'); return; }
    if (!empNo) { addErr('사번을 입력해 주세요 (사번은 필수예요)'); var ee = $('schedAddEmpNo'); if (ee) { try { ee.focus(); } catch (e2) {} } return; }
    var staffNow = loadStaff();
    var dupEmp = (SC.members || []).some(function (m) { return normEmp(m.empNo) === normEmp(empNo); }) ||
      Object.keys(staffNow).some(function (k) { var st0 = staffNow[k] || {}; return normEmp(k) === normEmp(empNo) || normEmp(st0.empNo || '') === normEmp(empNo); });
    if (dupEmp) { addErr('이미 같은 사번(' + empNo + ')이 명단에 있어요 — 사번은 겹칠 수 없어요'); return; }
    if ((SC.members || []).some(function (m) { return normName(m.name) === normName(name); })) { addErr('이미 같은 이름(' + name + ')이 명단에 있어요'); return; }
    var id = 'm' + Date.now();
    var m = { id: id, zone: zone, name: name, empNo: empNo };
    SC.members = (SC.members || []).concat([m]);
    var staff = loadStaff(); var k = normEmp(empNo) || normName(name);
    var old = staff[k] || staff[normName(name)] || {};
    staff[k] = Object.assign({}, old, { empNo: empNo, name: name, hireDate: hire, aOk: false, sonaOk: sona, custom: true, id: id, zone: zone });
    delete staff[k].excluded;
    saveStaff(staff);
    staffAddOpen = false;
    if (nameEl) nameEl.value = ''; if (empEl) empEl.value = ''; if (hireEl) hireEl.value = ''; if (sonaEl) sonaEl.checked = false;
    var noteEl = $('schedAddNote'); if (noteEl) { noteEl.textContent = STAFF_ADD_NOTE; noteEl.style.color = ''; noteEl.style.fontWeight = ''; }
    saveState(); renderAll();
    if (empNo) pushMemberMeta();
    toast(name + '님을 편성 명단에 추가했어요 (' + zone + (empNo ? ' · ' + empNo : '') + ')', 2800);
  }
  function openStaffDelete(id) {
    if (!guardAdmin()) return;
    var m = (SC.members || []).filter(function (x) { return String(x.id) === String(id); })[0];
    if (!m) return;
    staffDelPending = { id: String(m.id), name: m.name };
    var d = $('schedStaffDelDesc');
    if (d) d.textContent = m.name + (m.empNo ? ' (' + m.empNo + ')' : '') + '님을 편성용 명단에서 삭제할까요? 이 기기의 명단·임용일 기록이 지워지며, Firebase 실서버 /roster/ 와 근무표 데이터는 그대로 유지됩니다.';
    var sh = $('schedStaffDelSheet'); if (sh) sh.classList.add('open');
  }
  function confirmStaffDelete() {
    var sh = $('schedStaffDelSheet'); if (sh) sh.classList.remove('open');
    if (!staffDelPending) return;
    var pend = staffDelPending; staffDelPending = null;
    var m = (SC.members || []).filter(function (x) { return String(x.id) === pend.id; })[0];
    if (!m) return;
    SC.members = (SC.members || []).filter(function (x) { return String(x.id) !== pend.id; });
    var staff = loadStaff();
    Object.keys(staff).forEach(function (k) {
      var st = staff[k] || {};
      if (normName(st.name || '') === normName(m.name) || (m.empNo && normEmp(st.empNo || '') === normEmp(m.empNo)) || k === staffKeyOf(m)) delete staff[k];
    });
    saveStaff(staff); saveState(); renderAll();
    pushMemberMeta();   /* v1.7.2 — /roster/memberMeta 에서도 빠지게 */
    toast(m.name + '님을 편성용 명단에서 삭제했어요 (근무표 데이터는 그대로예요)', 2800);
  }
  function clearPulledData() {
    if (!guardAdmin()) return;
    if (SC.busy) { toast('작업 중에는 비울 수 없어요', 2200); return; }
    SC.pulled = null; SC.members = []; SC.wanted = []; SC.wantedMeta = null;
    SC.boundary = {}; SC.prevMonth = ''; SC.prevTail = [];
    SC.plan = null; SC.preview = null; SC.stage = 'none'; SC.lastPush = null;
    rulesEditing = false; rulesDraft = null; staffAddOpen = false; staffDelPending = null;
    var wf = $('schedWantedFileName'); if (wf) wf.textContent = '선택 안 함';
    var rf = $('schedRosterFileName'); if (rf) rf.textContent = '선택 안 함';
    var sf = $('schedStaffNote'); if (sf) sf.textContent = '';
    var wfi = $('schedWantedFile'); if (wfi) wfi.value = '';
    var rfi = $('schedRosterFile'); if (rfi) rfi.value = '';
    setSendResult(''); setErr1('');
    if (SC.cloudDraft) clearDraftInCloud();
    SC.cloudDraft = null; hideDraftBanner();
    saveState(); goStep(1); renderAll();
    toast('불러온 자료를 이 기기에서 비웠어요 — 서버 데이터는 그대로예요', 2800);
  }
  function renderStep2() {
    var box = $('schedStep2Body'); if (!box) return;
    var plan = SC.plan;
    if (!plan || !plan.validation) { box.innerHTML = '<div class="sched-note">1단계에서 [🤖 1단계: 초안 편성]을 실행해 주세요.</div>'; return; }
    var v = plan.validation, s = plan.summary || {};
    var checks = plan.checks || [];
    var html = '<div class="sched-chips">' +
      chip('hard 위반', (v.hard || []).length, (v.hard || []).length ? 'bad' : 'ok') +
      chip('빈칸', (v.blanks || []).length, (v.blanks || []).length ? 'warn' : 'ok') +
      chip('총괄 투입 가능', (v.blanks || []).filter(function (b) { return b.chiefEligible; }).length, '') +
      chip('E 공석 분할', (v.cover || []).filter(function (c) { return c.status === 'covered'; }).length, '') +
      chip('1단계 배제', (v.dropped || []).length, '') +
      chip('평균 인정', (s.avgRecHours != null ? s.avgRecHours + 'h' : '-'), '') +
      chip('기본 OFF', (s.targetOff != null ? s.targetOff + '일' : '-'), '') +
      '</div>';
    if (plan.candidateInfo) html += '<div class="sched-note">후보 ' + plan.candidateInfo.count + '안 중 최고안 채택 (# ' + plan.candidateInfo.adoptedSeed + ') · 시드 ' + plan.seed + '</div>';
    var ntxt2 = nExcludedText();   /* v1.7.13 — N 가능 해제 인원이 1명 이상일 때만 "N 제외 N명 (이름…)" */
    if (ntxt2) html += '<div class="sched-note" id="schedNExcludedNote2" style="font-weight:700">☑ N 가능 해제 — ' + esc(ntxt2) + '</div>';
    html += '<div class="sched-sub">🙋 총괄 대타 체크 — 빈칸 중 투입할 날을 고르면 2단계 재편성에서 반영돼요.</div>';
    var blanks = v.blanks || [];
    if (!blanks.length) html += '<div class="sched-note">빈칸이 없어요 — 그대로 바로 확정할 수 있어요.</div>';
    else {
      html += '<div class="sched-scroll"><table class="sched-table"><thead><tr><th>날짜</th><th>구역</th><th>필요</th><th>상태</th><th>총괄 투입</th><th>사유</th></tr></thead><tbody>';
      blanks.forEach(function (b) {
        var chk = checks.some(function (c) { return c.date === b.date && c.zone === b.zone && c.code === b.need; });
        var can = b.chiefEligible;
        var cell = can ? ('<label class="sched-chk"><input type="checkbox" class="sched-chief-chk" data-date="' + esc(b.date) + '" data-zone="' + esc(b.zone) + '" data-code="' + esc(b.need) + '" ' + (chk ? 'checked' : '') + ' data-prev="' + (chk ? '1' : '0') + '"> ' + esc(b.need) + ' 대타</label>') : '<span class="sched-note">불가</span>';
        html += '<tr><td>' + esc(mdLabel(b.date)) + ' (' + esc(dayWd(b.date)) + ')</td><td>' + esc(b.zone) + '</td><td>' + esc(b.need) + '</td><td>' + esc(blankStatusLabel(b.status)) + '</td><td>' + cell + '</td><td class="sched-wrap-cell">' + esc(b.chiefReason || '') + '</td></tr>';
      });
      html += '</tbody></table></div>';
    }
    var hardList = v.hard || [];
    if (hardList.length) {
      html += '<div class="sched-sub">하드 위반 ' + hardList.length + '건</div><ul class="sched-list">' + hardList.slice(0, 12).map(function (h) { return '<li>' + esc(h.message || h.type) + '</li>'; }).join('') + '</ul>';
    }
    box.innerHTML = html;
    var fast = $('schedFastConfirmBtn');
    if (fast) fast.classList.toggle('hidden', !canFastConfirm());
  }
  function dayWd(ds) {
    try { var g = new Date(Date.UTC(parseInt(ds.slice(0, 4), 10), parseInt(ds.slice(5, 7), 10) - 1, parseInt(ds.slice(8, 10), 10))).getUTCDay(); return E.WEEKDAYS_KO[g]; } catch (e) { return ''; }
  }
  function blankStatusLabel(st) {
    return ({ shortage: '인원 미달', chief_candidate: '총괄 투입 후보', e_needs: '수동 조정 필요', e_split_covered: 'E 공석 분할 커버' })[st] || st;
  }
  function chip(label, val, cls) {
    return '<div class="sched-chip ' + (cls || '') + '">' + esc(label) + ' <b>' + esc(val) + '</b></div>';
  }
  function renderStep3() {
    var box = $('schedStep3Body'); if (!box) return;
    var plan = SC.plan;
    if (!plan || SC.stage === 'none' || SC.stage === 'draft') { box.innerHTML = '<div class="sched-note">2단계 재편성 후 이 화면에서 확정해요.</div>'; return; }
    var v = plan.validation || {}, s = plan.summary || {};
    var html = '<div class="sched-chips">' +
      chip('hard 위반', (v.hard || []).length, (v.hard || []).length ? 'bad' : 'ok') +
      chip('빈칸', (v.blanks || []).length, '') +
      chip('원티드 배제', (v.dropped || []).length, '') +
      chip('E 공석 분할', (v.cover || []).filter(function (c) { return c.status === 'covered'; }).length, '') +
      chip('수동 조정 필요', (v.cover || []).filter(function (c) { return c.status !== 'covered'; }).length, '') +
      chip('평균 인정', (s.avgRecHours != null ? s.avgRecHours + 'h' : '-'), '') +
      chip('변경(1단계 대비)', plan.changedFromDraft != null ? plan.changedFromDraft + '칸' : '-', '') +
      '</div>';
    html += '<div class="sched-note">총괄 투입 체크 ' + ((plan.checks || []).length) + '곳' + ((plan.checks || []).length ? ' — ' + plan.checks.map(function (c) { return mdLabel(c.date) + ' ' + c.zone + ' ' + c.code; }).join(', ') : '') + (plan.confirmed ? ' · ✅ 확정 완료' : '') + '</div>';
    var drops = v.dropped || [];
    html += '<div class="sched-sub">원티드 배제 ' + drops.length + '건</div>';
    if (drops.length) html += '<div class="sched-scroll"><table class="sched-table"><thead><tr><th>이름</th><th>날짜</th><th>코드</th><th>우선순위</th><th>사유</th></tr></thead><tbody>' +
      drops.map(function (d) { return '<tr><td>' + esc(d.name) + '</td><td>' + esc(mdLabel(d.date)) + '</td><td>' + esc(d.code) + '</td><td>' + esc(d.priority || '') + '</td><td class="sched-wrap-cell">' + esc(d.why || '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    else html += '<div class="sched-note">배제된 원티드가 없어요.</div>';
    var blanks = v.blanks || [];
    if (blanks.length) {
      html += '<div class="sched-sub">남은 빈칸 ' + blanks.length + '곳</div><ul class="sched-list">' + blanks.map(function (b) { return '<li>' + esc(mdLabel(b.date)) + ' ' + esc(b.zone) + ' ' + esc(b.need) + ' — ' + esc(blankStatusLabel(b.status)) + (b.chiefReason ? ' (' + esc(b.chiefReason) + ')' : '') + '</li>'; }).join('') + '</ul>';
    }
    var warns = (v.warnings || []);
    if (warns.length) html += '<details class="sched-fold"><summary>참고 경고 ' + warns.length + '건</summary><ul class="sched-list">' + warns.slice(0, 30).map(function (w) { return '<li>' + esc(w.message || w.type) + '</li>'; }).join('') + '</ul></details>';
    html += gridHtml(plan);
    box.innerHTML = html;
    var cb = $('schedConfirmBtn'); if (cb) { cb.disabled = SC.busy || plan.confirmed || (v.hard || []).length > 0; }
  }
  function gridHtml(plan) {
    var dates = (plan.dates || []);
    var members = buildMembers();
    var grid = plan.grid || {};
    var badges = (plan.validation && plan.validation.badges) || {};
    var head = '<tr><th class="sched-sticky-col">구역 · 이름</th>' + dates.map(function (dt) { return '<th>' + dt.day + '<br><span class="sched-wd">' + esc(dt.wd) + '</span></th>'; }).join('') + '</tr>';
    var rows = members.map(function (m) {
      var seq = grid[m.id] || [];
      var cells = dates.map(function (dt, i) {
        var code = seq[i] || 'OFF';
        var b = badges[m.id + '|' + dt.date];
        var txt = code === 'OFF' ? 'OFF' : code;
        var cls = 'sched-cell' + (code === 'OFF' ? ' off' : (code === 'D' ? ' d' : (code === 'E' ? ' e' : (code === 'N' ? ' n' : (code === '11' ? ' x' : ' nine')))));
        var mark = b ? ('<span class="sched-badge ' + esc(b.kind || '') + '">' + esc(b.badge || '') + '</span>') : '';
        return '<td class="' + cls + '">' + esc(txt) + mark + '</td>';
      }).join('');
      return '<tr><th class="sched-sticky-col">' + esc(m.zone) + ' ' + esc(m.name) + '</th>' + cells + '</tr>';
    }).join('');
    return '<details class="sched-fold" open><summary>근무표 격자 (' + dates.length + '일 × ' + members.length + '명)</summary><div class="sched-scroll sched-grid-scroll"><table class="sched-table sched-grid-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div></details>';
  }
  function renderStep4() {
    var box = $('schedStep4Body'); if (!box) return;
    var plan = SC.plan;
    if (!plan || SC.stage !== 'confirmed') { box.innerHTML = '<div class="sched-note">3단계에서 [✅ 최종 확정]을 누르면 여기서 전송 전 비교(미리보기)와 전송을 할 수 있어요.</div>'; }
    else {
      var p = SC.pulled || {};
      box.innerHTML = '<div class="sched-note">대상 ' + esc(SC.target) + ' · ' + (SC.mode === 'live' ? '🟢 실서버 /roster/' : '🧪 테스트 서버 /roster_staging/') + ' · 기준 rev <b>' + esc(p.rev != null ? p.rev : '-') + '</b>' +
        ((p.backups || []).length ? ' · 최근 백업 ' + esc(((p.backups[0] || {}).created_at_kst || (p.backups[0] || {}).id || '')) : '') + '</div>';
    }
    var pb = $('schedPreviewBtn'); if (pb) { pb.disabled = SC.busy || SC.stage !== 'confirmed' || !SC.pulled; }
    var rb = $('schedRestoreBtn'); if (rb) { rb.disabled = SC.busy || !SC.pulled || !(SC.pulled.backups || []).length; }
    var cb = $('schedCopyBtn2'); if (cb) cb.disabled = SC.busy;
  }
  function canFastConfirm() {
    var plan = SC.plan;
    if (!plan || SC.stage !== 'draft' || !plan.validation) return false;
    var v = plan.validation;
    if ((v.blanks || []).length !== 0) return false;
    if ((v.hard || []).length !== 0) return false;
    if ((plan.checks || []).length !== 0) return false;
    if ((v.dropped || []).length !== 0) return false;
    return true;
  }

  /* ---------------- 모달 (미리보기 · 실서버 확인) ---------------- */
  function pvHtml(p) {
    var s = p.summary || {};
    var chips = [];
    chips.push(chip('바뀐 근무 칸', (s.changed_cells || 0) + '칸', s.changed_cells ? 'warn' : ''));
    chips.push(chip('+4h 시간외', (s.ots_count || 0) + '건' + (s.ots_removed ? ' (제거 ' + s.ots_removed + ')' : ''), (s.ots_count || s.ots_removed) ? 'warn' : ''));
    chips.push(chip('미매칭 인원', (s.unmatched_count || 0) + '명', s.unmatched_count ? 'bad' : 'ok'));
    chips.push(chip('웹 원티드 변경', s.wanted_changed ? ((s.wanted_changed_count || '있음') + '건') : '없음', s.wanted_changed ? 'warn' : 'ok'));
    chips.push(chip('rev', (p.rev && p.rev.match) ? '일치' : '불일치', (p.rev && p.rev.match) ? 'ok' : 'bad'));
    chips.push(chip('달 잠금', (p.lock && p.lock.locked) ? '🔒 잠김' : '없음', (p.lock && p.lock.locked) ? 'bad' : 'ok'));
    var html = '<div class="sched-chips">' + chips.join('') + '</div>';
    var needsN = ((SC.plan && SC.plan.validation && SC.plan.validation.cover) || []).filter(function (cv) { return cv && cv.status !== 'covered'; }).length;
    if (needsN) html += '<div class="sched-needsnote" id="schedNeedsNote">⚠ 수동 조정 필요 ' + needsN + '건은 시간외 자동 전송에서 제외됨</div>';
    var ck = p.changed_cells || [];
    html += '<div class="sched-sub">바뀐 근무 칸 (' + ck.length + '칸 · 웹 현재 → 새 값)</div>';
    if (!ck.length) html += '<div class="sched-note">바뀌는 근무 칸이 없어요.</div>';
    else html += '<div class="sched-scroll"><table class="sched-table"><thead><tr><th>이름</th><th>날짜</th><th>웹 현재</th><th>새 값</th></tr></thead><tbody>' + ck.slice(0, 120).map(function (c) { return '<tr><td>' + esc(c.name) + '</td><td>' + esc(mdLabel(c.date)) + '</td><td>' + esc(c.before || 'OFF') + '</td><td><b>' + esc(c.after) + '</b></td></tr>'; }).join('') + '</tbody></table></div>' + (ck.length > 120 ? '<div class="sched-note">외 ' + (ck.length - 120) + '칸 더 있음</div>' : '');
    var ots = p.ots || [], otr = p.ots_removed || [];
    html += '<div class="sched-sub">+4h(E앞/E뒤) 분할 시간외 (' + ots.length + '건' + (otr.length ? ' · 제거 ' + otr.length + '건' : '') + ')</div>';
    if (!ots.length && !otr.length) html += '<div class="sched-note">+4h 시간외 없음</div>';
    else {
      if (ots.length) html += '<div class="sched-scroll"><table class="sched-table"><thead><tr><th>이름</th><th>날짜</th><th>시간외(h)</th><th>사유/메모</th></tr></thead><tbody>' + ots.map(function (o) { return '<tr><td>' + esc(o.name) + '</td><td>' + esc(mdLabel(o.date)) + '</td><td>+' + esc(o.hours) + 'h</td><td>' + esc(o.note) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      if (otr.length) html += '<div class="sched-note">제거될 자동 분할 시간외: ' + otr.map(function (o) { return esc(o.name + ' ' + mdLabel(o.date) + ' +' + o.hours + 'h(' + o.note + ')'); }).join(', ') + '</div>';
    }
    var um = p.unmatched || [];
    html += '<div class="sched-sub">미매칭 인원 (' + um.length + '명)</div>';
    html += um.length ? '<ul class="sched-list">' + um.map(function (u) { return '<li><b>' + esc(u.name || u.id) + '</b>' + (u.empNo ? ' (' + esc(u.empNo) + ')' : '') + ' — ' + esc(u.why || '') + '</li>'; }).join('') + '</ul>' : '<div class="sched-note">없음 (전원 매칭)</div>';
    if (s.wanted_changed) {
      var wd = (p.wanted && p.wanted.diff) || { added: [], removed: [], changed: [] };
      html += '<div class="sched-sub">웹에서 새로 바뀐 원티드 (' + (wd.added.length + wd.removed.length + wd.changed.length) + '건)</div><ul class="sched-list">';
      wd.added.forEach(function (x) { html += '<li>새 신청: ' + esc(x.name) + ' ' + esc(mdLabel(x.date)) + ' · ' + esc(x.code) + '</li>'; });
      wd.removed.forEach(function (x) { html += '<li>취소됨: ' + esc(mdLabel(x.date)) + ' · ' + esc(x.code) + '</li>'; });
      wd.changed.forEach(function (x) { html += '<li>변경: ' + esc(x.name) + ' ' + esc(mdLabel(x.date)) + ' · ' + esc(x.before) + ' → ' + esc(x.after) + '</li>'; });
      html += '</ul>';
    } else html += '<div class="sched-sub">웹 원티드 변경</div><div class="sched-note">불러온 뒤 웹 원티드가 바뀌지 않았어요.</div>';
    return html;
  }
  function openPreviewModal() {
    var p = SC.preview; if (!p) return;
    $('schedPvSub').textContent = (p.mode === 'live' ? '🟢 실서버 (/roster/)' : '🧪 테스트 서버 (/roster_staging/)') + ' · ' + p.target + ' · 현재 rev ' + ((p.rev && p.rev.current) || '-') + (p.generated_at_kst ? ' · ' + p.generated_at_kst : '');
    $('schedPvBody').innerHTML = pvHtml(p);
    var err = $('schedPvErr'); err.textContent = ''; err.classList.add('hidden');
    updatePreviewButtons();
    $('schedPreviewModal').classList.add('open');
  }
  function closePreviewModal() { var m = $('schedPreviewModal'); if (m) m.classList.remove('open'); }
  function updatePreviewButtons() {
    var p = SC.preview; var btn = $('schedPvPushBtn');
    if (!btn) return;
    if (!p) { btn.disabled = true; return; }
    var why = previewBlockReason(p);
    btn.disabled = !!why || SC.busy;
    btn.textContent = SC.busy ? '전송 중…' : (p.mode === 'live' ? '🟢 실서버로 보내기' : '웹으로 보내기');
    var note = $('schedPvBlockNote');
    if (note) { note.textContent = why || ''; note.classList.toggle('hidden', !why); }
  }
  function askLiveConfirm(kind) {
    var p = SC.preview;
    SC.pendingLive = { kind: kind };
    $('schedLcTitle').textContent = '🟢 실서버에 전송합니다';
    $('schedLcBody').innerHTML = '<b>' + esc(SC.target) + '</b> 근무표를 <b>실서버 /roster/</b>에 전송해 덮어씁니다.<br>바뀐 근무 칸 <b>' + ((p && p.summary && p.summary.changed_cells) || 0) + '칸</b> · +4h 시간외 <b>' + ((p && p.summary && p.summary.ots_count) || 0) + '건</b> · 전송 전 자동 백업 1개가 만들어져요.';
    $('schedLcOk').textContent = '실서버로 전송';
    $('schedLiveConfirm').classList.add('open');
  }
  function closeLiveConfirm() { var m = $('schedLiveConfirm'); if (m) m.classList.remove('open'); SC.pendingLive = null; }

  /* ---------------- 동작 (버튼) ---------------- */
  function setMode(mode) {
    if (SC.busy || mode === SC.mode) return;
    var next = mode === 'live' ? 'live' : 'staging';
    SC.mode = next;
    SC.preview = null; SC.lastPush = null;
    saveState();
    /* v1.7.3 — 전역 모드로 승격: 앱 전체(원티드·근무표·달력·자동 편성)가 같은 루트를 본다 */
    if (window.__rosterMode && typeof window.__rosterMode.set === 'function') {
      toast(next === 'live' ? '🟢 실서버 (/roster/) 로 전환 — 화면을 다시 불러와요' : '🧪 테스트 서버 (/roster_staging/) 로 전환 — 화면을 다시 불러와요', 1800);
      window.__rosterMode.set(next);
      return;
    }
    renderAll();
  }
  function applyPull(res, keepToast) {
    if (!res.members || !res.members.length) { toast('웹 명단이 비어 있어 불러온 내용으로 바꾸지 않았어요', 3200); return false; }
    var keepPlan = !!(SC.plan && SC.plan.target === res.target);
    SC.target = res.target;
    SC.members = mergeCustomStaff(res.members.map(function (m) { return { id: m.id, zone: m.zone, name: m.name, empNo: m.empNo || '' }; }));
    try { if (res.memberMeta) mergeMemberMeta(res.memberMeta); } catch (e) {}   /* v1.7.2 — Firebase /roster/memberMeta 임용일·소아 자격 */
    SC.boundary = res.boundary || {};
    SC.prevMonth = res.prevMonth || prevYmOf(SC.target);
    SC.prevTail = res.prevTail || [];
    SC.wanted = ((res.wanted && res.wanted.entries) || []).map(function (e) { return { date: e.date, name: e.name, code: e.code, reason: e.reason || '', time: e.time || '' }; });
    SC.wantedMeta = { source: 'Firebase /' + res.root + '/', sample: false, warnings: [], fileName: '', count: ((res.wanted && res.wanted.count) || 0), hash: (res.wanted && res.wanted.hash) || '' };
    SC.pulled = { mode: res.mode, root: res.root, target: res.target, rev: res.rev, fetched_at_kst: res.fetched_at_kst, lock: res.lock, backups: res.backups || [],
      existing: { shift_count: (res.existing && res.existing.shift_count) || 0, ots_count: (res.existing && res.existing.ots_count) || 0 }, wanted: res.wanted || null };
    if (!keepPlan) {
      SC.plan = null; SC.stage = 'none'; SC.preview = null; SC.lastPush = null; setSendResult('');
    } else {
      if (!SC.rules || !SC.rules.holidays || SC.rules._target !== SC.target) { SC.rules = rulesForTarget(SC.target); SC.rules._target = SC.target; }
      SC.preview = null;
    }
    saveState(); renderAll();
    if (!keepToast) toast('웹에서 불러왔어요 · rev ' + (res.rev || '-') + ' · ' + (res.members || []).length + '명 · 원티드 ' + ((res.wanted && res.wanted.count) || 0) + '건', 3000);
    if (res.lock && res.lock.locked) setErr1('🔒 ' + res.target + ' 근무표는 잠겨 있어요 — 불러오기는 되지만 전송은 잠금 해제 후에 할 수 있어요.');
    return true;
  }
  function doPull() {
    if (SC.busy) return;
    if (!guardAdmin()) return;
    var target = ($('schedTargetInput') && $('schedTargetInput').value) || SC.target;
    if (!/^\d{4}-\d{2}$/.test(target)) { setErr1('대상 월 형식(YYYY-MM)이 올바르지 않아요'); return; }
    if (target !== SC.target) {
      SC.target = target; SC.rules = rulesForTarget(target); SC.rules._target = target;
      rulesEditing = false; rulesDraft = null; rulesTimesBase = null; staffAddOpen = false;
      if (SC.plan && SC.plan.target !== target) { SC.plan = null; SC.stage = 'none'; SC.preview = null; }
    }
    SC.busy = true; setErr1(''); setProgress('웹에서 불러오는 중…'); renderStep1();
    fbPull(SC.mode, SC.target).then(function (res) {
      SC.busy = false; setProgress('');
      applyPull(res);
      renderAll();
      checkCloudDraft();
    }).catch(function (e) {
      SC.busy = false; setProgress(''); setErr1(errText(e)); renderStep1();
    });
  }
  function doCopyLiveToStaging() {
    if (SC.busy) return;
    if (!guardAdmin()) return;
    var keys = ['members', 'shifts', 'rules', 'ots', 'sharedPrefs', 'layout', 'wanted', 'roster_locks'];
    SC.busy = true; setErr1('');
    var sess = cloudSession() || {};
    var actor = sess.name || (sess.is_owner ? '대표 관리자' : (sess.emp_no || '관리자'));
    Promise.all(keys.map(function (k) { return req('GET', 'roster/' + k); }).concat([req('GET', 'roster/meta'), req('GET', 'roster_staging/meta')])).then(function (r) {
      var patch = {}, counts = {};
      keys.forEach(function (k, i) { patch[k] = r[i]; counts[k] = Array.isArray(r[i]) ? r[i].length : (r[i] && typeof r[i] === 'object' ? Object.keys(r[i]).length : 0); });
      var liveMeta = (r[keys.length] && typeof r[keys.length] === 'object') ? r[keys.length] : {};
      var stMeta = (r[keys.length + 1] && typeof r[keys.length + 1] === 'object') ? r[keys.length + 1] : {};
      var newRev = bumpRev(String(stMeta.rev != null ? stMeta.rev : ''));
      var now = kstNow();
      var metaCopy = clone(liveMeta);
      metaCopy.rev = newRev; metaCopy.updated_at = kstIso(now); metaCopy.updated_by = actor + ' (실서버→테스트 복사)'; metaCopy.app = 'shift-scheduler-copy';
      metaCopy.copied_from_rev = String(liveMeta.rev != null ? liveMeta.rev : ''); metaCopy.copied_at_kst = kstLabel(now);
      patch.meta = metaCopy;
      return req('PATCH', 'roster_staging', patch).then(function () {
        toast('실서버 → 테스트 새로 복사 완료 · 테스트 rev ' + newRev, 3200);
        if (SC.mode === 'staging') return fbPull('staging', SC.target).then(function (pr) { SC.busy = false; applyPull(pr); renderAll(); });
        SC.busy = false; renderAll();
      });
    }).catch(function (e) { SC.busy = false; setErr1(errText(e)); renderStep1(); });
  }
  function onWantedFile(file) {
    if (!file) return;
    if (!guardAdmin()) return;
    var fn = $('schedWantedFileName'); if (fn) fn.textContent = file.name;
    if (SC.busy) return;
    SC.busy = true; setErr1('');
    file.arrayBuffer().then(function (buf) {
      return wcall('parseWanted', { filename: file.name, buffer: buf, target: SC.target });
    }).then(function (r) {
      SC.busy = false;
      if (!r.entries || !r.entries.length) { setErr1('원티드를 읽지 못했어요: ' + ((r.warnings || [])[0] || '항목 없음')); renderStep1(); return; }
      SC.wanted = r.entries; SC.wantedMeta = { source: r.source, sample: false, warnings: r.warnings || [], fileName: file.name, count: r.entries.length };
      SC.pulled = SC.pulled && SC.pulled.target === SC.target ? Object.assign({}, SC.pulled, { rev: null, backups: [] }) : SC.pulled; /* 엑셀 자료 모드 — base_rev 없이 전송 비교 */
      SC.preview = null; saveState(); renderAll();
      toast('원티드 ' + r.entries.length + '건을 엑셀에서 불러왔어요 (' + r.source + ')', 2600);
      renderStep1();
    }).catch(function (e) { SC.busy = false; setErr1(errText(e)); renderStep1(); });
  }
  function onRosterFile(file) {
    if (!file) return;
    if (!guardAdmin()) return;
    var fn = $('schedRosterFileName'); if (fn) fn.textContent = file.name;
    if (SC.busy) return;
    SC.busy = true; setErr1('');
    file.arrayBuffer().then(function (buf) {
      return wcall('parseRoster', { filename: file.name, buffer: buf, target: SC.target });
    }).then(function (r) {
      SC.busy = false;
      if (!r.ok) { setErr1('전달 근무표를 읽지 못했어요: ' + (r.message || r.error || '')); renderStep1(); return; }
      SC.members = mergeCustomStaff(r.members.map(function (m) { return { id: m.id, zone: m.zone, name: m.name, empNo: m.empNo || '' }; }));
      SC.boundary = r.boundary || {}; SC.prevMonth = r.prevMonth; SC.prevTail = r.prevTail || [];
      saveState(); renderAll();
      toast('전달 근무표 ' + r.members.length + '명 · 경계 ' + r.prevMonth + ' 를 엑셀에서 불러왔어요', 2800);
      renderStep1();
    }).catch(function (e) { SC.busy = false; setErr1(errText(e)); renderStep1(); });
  }
  function doRunDraft() {
    if (SC.busy) return;
    if (!guardAdmin()) return;
    if (!(SC.members || []).length) { setErr1('먼저 [🌐 웹에서 불러오기] 또는 전달 근무표 엑셀로 명단을 불러와 주세요.'); return; }
    if (!SC.pulled && !(SC.wanted || []).length && !(SC.wantedMeta && SC.wantedMeta.source)) { setErr1('먼저 원티드 자료를 불러와 주세요 ([🌐 웹에서 불러오기] 또는 원티드 엑셀).'); return; }
    var seeds = [];
    while (seeds.length < 3) { var sd = randomSeed(); if (seeds.indexOf(sd) < 0) seeds.push(sd); }
    SC.busy = true; setErr1(''); setProgress('초안 편성 준비 중…'); renderStep1(); renderStep4();
    withOwnerReady(1200).then(function () {
      return wcall('runDraft', { payload: basePayload(), seeds: seeds }, function (t) { setProgress(t); });
    }).then(function (out) {
      /* hard 위반이 남은 최고안이면 시드 3개를 한 번 더 돌려 더 나은 안으로 교체 */
      if ((out.res.validation.hard || []).length > 0) return (function () {
        var s2 = [];
        while (s2.length < 3) { var x = randomSeed(); if (s2.indexOf(x) < 0) s2.push(x); }
        setProgress('hard 위반이 남아 다른 시드로 한 번 더 편성 중…');
        return wcall('runDraft', { payload: basePayload(), seeds: s2 }, function (t) { setProgress(t); }).then(function (o2) {
          return E.scoreIsBetter(E.candidateScore(o2.res), E.candidateScore(out.res)) ? o2 : out;
        }, function () { return out; });
      })();
      return out;
    }).then(function (out) {
      var res = out.res;
      SC.plan = { target: SC.target, seed: out.seed, grid: res.grid, dates: res.dates, validation: res.validation, stats: res.stats, summary: res.summary,
        info: res.info, candidateInfo: out.candidateInfo, checks: [], stage: 'draft', confirmed: false, changedFromDraft: null, autoGrid: res.grid };
      SC.rules = currentRules(); SC.rules._target = SC.target;
      SC.stage = 'draft'; SC.busy = false; setProgress('');
      saveState(); goStep(2);
      saveDraftToCloud();
      var blanks = (res.validation.blanks || []);
      toast('1단계 초안 편성 완료 · 빈칸 ' + blanks.length + '개 (총괄 투입 가능 ' + blanks.filter(function (b) { return b.chiefEligible; }).length + '곳)', 3200);
    }).catch(function (e) { SC.busy = false; setProgress(''); setErr1(schedErr(e)); renderStep1(); });
  }
  function doToggleChiefCheck(date, zone, code, on) {
    if (!SC.plan || SC.busy) return;
    if (!guardAdmin()) return;
    if (!ownerEmpNo()) { ensureOwnerEmp().then(function () { doToggleChiefCheck(date, zone, code, on); }); return; }
    var checks = (SC.plan.checks || []).slice();
    function same(c) { return c.date === date && c.zone === zone && c.code === code; }
    if (on) {
      var others = checks.filter(function (c) { return !same(c); });
      if (others.some(function (c) { return c.date === date; })) { toast('⚠ 이 날 다른 곳에 총괄 투입을 체크했어요', 3200); renderStep2(); return; }
      /* 엔진의 chiefBlankReasons 로 연계 충돌·연속 초과를 즉시 검사(후보는 아직 투입 전인 '다른 체크'만으로 판단) */
      var ctx = E.buildCtx(Object.assign({}, basePayload(), { choiCommitDates: others }));
      var reasons = E.chiefBlankReasons(ctx, date, zone, code);
      if (reasons.length) { toast('⚠ ' + reasons[0], 3600); renderStep2(); return; }
      if (!checks.some(same)) checks.push({ date: date, zone: zone, code: code });
    } else checks = checks.filter(function (c) { return !same(c); });
    SC.plan.checks = checks; SC.dirty = true;
    saveState(); renderStep2();
    saveDraftToCloud();
  }
  function doRunStage2() {
    if (SC.busy) return;
    if (!guardAdmin()) return;
    if (!SC.plan || SC.stage !== 'draft') { toast('먼저 1단계 초안 편성을 실행해 주세요'); return; }
    var checks = (SC.plan.checks || []).map(function (c) { return { date: c.date, zone: c.zone, code: c.code }; });
    var prevPlan = clone(SC.plan);
    SC.busy = true; setErr2(''); setProgress2('2단계 재편성 중…'); renderStep1(); renderStep2();
    /* hard 가 남으면 다른 시드로 자동 재시도(최대 3회) — 가장 깨끗한 결과를 채택 */
    withOwnerReady(1200).then(function () {
      var payload = Object.assign(basePayload(), { anchorGrid: prevPlan.grid || {} });
      var attemptSeeds = [prevPlan.seed];
      return (function () {
      var tries = 3;
      return wcall('runStage2', { payload: payload, checks: checks, seed: attemptSeeds[0] }, function (t) { setProgress2(t); }).then(function first(out) {
        function betterThan(res, best) {
          var h = (res.validation.hard || []).length, bh = (best.validation.hard || []).length;
          if (h !== bh) return h < bh;
          return 0;
        }
        var best = out, used = attemptSeeds[0];
        function next(remaining) {
          if ((best.res.validation.hard || []).length === 0 || remaining <= 0) return Promise.resolve(best);
          var sd = randomSeed();
          setProgress2('hard 가 남아 다른 시드로 다시 풀어 보는 중… (' + (4 - remaining) + '/3)');
          return wcall('runStage2', { payload: payload, checks: checks, seed: sd }, function (t) { setProgress2(t); }).then(function (o2) {
            if (betterThan(o2.res, best.res)) { best = o2; used = sd; }
            return next(remaining - 1);
          }, function () { return best; });
        }
        return next(tries).then(function (bo) { bo.adoptedSeed = used; bo._orig = bo; return bo; });
      }).then(function (out) {
      var res = out.res;
      /* v1.7.14 — 대표 관리자(owner) 메타 + 총괄 = chief (이름 하드코딩 제거 · M5) */
      var chief = (buildMembers() || []).filter(function (mb) { return mb.owner === true && String(mb.zone || '').trim() === '총괄'; })[0];
      var cmid = chief ? chief.id : null;
      var changed = 0;
      Object.keys(res.grid || {}).forEach(function (mid) {
        if (mid === cmid) return;
        var a = (prevPlan.grid || {})[mid] || [], b = res.grid[mid] || [];
        for (var i = 0; i < b.length; i++) { if ((a[i] || 'OFF') !== (b[i] || 'OFF')) changed++; }
      });
      SC.plan = { target: SC.target, seed: out.adoptedSeed != null ? out.adoptedSeed : (res.seed != null ? res.seed : prevPlan.seed), grid: res.grid || {}, dates: res.dates, validation: res.validation, stats: res.stats,
        summary: res.summary, info: res.info, candidateInfo: prevPlan.candidateInfo, checks: checks, stage: 'final', confirmed: false,
        changedFromDraft: changed, autoGrid: res.grid || {}, autoDropped: res.validation.dropped || [] };
      SC.stage = 'final'; SC.busy = false; setProgress2('');
      saveState(); goStep(3);
      saveDraftToCloud();
      toast('2단계 재편성 완료 · 1단계 대비 다른 직원 변경 ' + changed + '칸 · 원티드 배제 ' + ((res.validation.dropped || []).length) + '건 — 확인 후 확정해 주세요', 3800);
      });
      })();
    }).catch(function (e) { SC.busy = false; setProgress2(''); setErr2(schedErr(e)); renderStep2(); });
  }
  function doFastConfirm() {
    if (SC.busy || !canFastConfirm()) return;
    if (!guardAdmin()) return;
    SC.stage = 'final';
    var supMap = {};   /* v1.7.13 — 편성 검증의 support(지원 · N 지원)를 그대로 넘겨 빠른 확정에서도 결원 커버가 유지되게 */
    ((SC.plan.validation && SC.plan.validation.support) || []).forEach(function (sp) { if (sp && sp.key) supMap[sp.key] = sp; });
    withOwnerReady(1200).then(function () {
      return wcall('validate', { payload: Object.assign(basePayload(), { grid: SC.plan.grid, overrides: {}, priorDropped: SC.plan.autoDropped || [], support: supMap, phase: 'final', allowDrop: true, choiCommitDates: [] }) });
    }).then(function (res) {
      var v = res.validation || {};
      if ((v.blanks || []).length || (v.hard || []).length || (v.dropped || []).length) {
        SC.stage = 'draft'; toast('추가로 확인할 항목이 있어 2단계 재편성을 진행해 주세요', 3200); renderAll(); return;
      }
      SC.plan.validation = v; SC.plan.stats = res.stats; SC.plan.summary = res.summary; SC.plan.info = res.info; SC.plan.dates = res.dates;
      SC.plan.stage = 'final'; SC.plan.confirmed = true; SC.plan.changedFromDraft = 0; SC.plan.autoDropped = v.dropped || [];
      SC.stage = 'confirmed';
      saveState(); goStep(4);
      saveDraftToCloud();
      toast('추가 수정 없이 바로 확정 완료 — 4단계 [전송]에서 [전송 전 비교 (미리보기)]를 할 수 있어요', 3400);
    }).catch(function (e) { SC.stage = 'draft'; toast('바로 확정에 실패했어요: ' + schedErr(e), 3200); renderAll(); });
  }
  function doConfirm() {
    if (SC.busy || !SC.plan || SC.stage !== 'final') return;
    if (!guardAdmin()) return;
    SC.plan.confirmed = true; SC.stage = 'confirmed';
    saveState(); goStep(4);
    saveDraftToCloud();
    toast('배제 확인 및 확정 완료 — 이제 4단계 [전송]에서 [전송 전 비교 (미리보기)]를 할 수 있어요', 3400);
  }

  /* ---------------- 마운트 · CSS ---------------- */
  function injectCss() {
    if ($('sched-style')) return;
    var css = [
      '.sched-modebar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:12px;background:#dcfce7;border:1px solid #16a34a;color:#14532d;font-weight:800;font-size:13.5px;}',
      '.sched-modebar.live{background:#dcfce7;border-color:#16a34a;color:#14532d;}',
      '.sched-modebar:not(.live){background:#fef3c7;border-color:#f59e0b;color:#78350f;}',
      '.sched-draft-banner{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:9px 12px;border-radius:12px;background:#e0f2fe;border:1px solid #0284c7;color:#075985;font-weight:800;font-size:12.5px;line-height:1.4;}',
      '.sched-draft-banner.hidden{display:none;}',
      '.sched-draft-ops{display:flex;gap:6px;}',
      '.sched-modebar.live{background:#dcfce7;border-color:#16a34a;color:#14532d;}',
      '.sched-mode-meta{font-size:11.5px;font-weight:600;color:inherit;opacity:.85;min-width:0;word-break:break-all;}',
      '.sched-stepper{display:flex;gap:6px;overflow-x:auto;}',
      '.sched-step{flex:1 1 0;min-width:70px;padding:8px 6px;border-radius:10px;border:1px solid var(--border);background:var(--surface);font-weight:700;font-size:12.5px;cursor:pointer;white-space:nowrap;}',
      '.sched-step.active{background:#1d4ed8;color:#fff;border-color:#1d4ed8;}',
      '.sched-step:disabled{opacity:.45;cursor:not-allowed;}',
      '.sched-panel{display:flex;flex-direction:column;gap:10px;}',
      '.sched-card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;min-width:0;}',
      '.sched-card-title{font-weight:800;font-size:13.5px;}',
      '.sched-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}',
      '.sched-note{font-size:12.5px;color:var(--text-muted);line-height:1.5;overflow-wrap:anywhere;}',
      '.sched-sub{font-weight:800;font-size:13px;margin-top:4px;}',
      '.sched-chips{display:flex;flex-wrap:wrap;gap:6px;}',
      '.sched-chip{font-size:12px;padding:5px 9px;border-radius:9px;background:var(--surface-alt);border:1px solid var(--border);white-space:nowrap;}',
      '.sched-chip.ok{background:#ecfdf5;border-color:#6ee7b7;color:#065f46;}',
      '.sched-chip.warn{background:#fffbeb;border-color:#fcd34d;color:#92400e;}',
      '.sched-chip.bad{background:#fef2f2;border-color:#fca5a5;color:#991b1b;}',
      '.sched-scroll{overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch;}',
      '.sched-table{border-collapse:collapse;font-size:12px;width:100%;}',
      '.sched-table th,.sched-table td{border:1px solid var(--border);padding:4px 6px;text-align:center;white-space:nowrap;}',
      '.sched-table th{background:var(--surface-alt);font-weight:800;}',
      '.sched-wrap-cell{white-space:normal !important;text-align:left !important;min-width:120px;overflow-wrap:anywhere;font-size:11.5px;color:var(--text-muted);}',
      '.sched-staff-table td,.sched-staff-table th{text-align:left;}',
      '.sched-staff-input{padding:3px 5px !important;font-size:12px !important;min-width:116px;}',
      '.sched-chk{display:inline-flex;align-items:center;gap:5px;font-size:12px;white-space:nowrap;cursor:pointer;}',
      '.sched-list{margin:4px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55;overflow-wrap:anywhere;}',
      '.sched-run-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}',
      '.sched-fold>summary{cursor:pointer;font-weight:800;font-size:13px;}',
      '.sched-grid-scroll{max-height:420px;overflow:auto;}',
      '.sched-grid-table td{padding:3px 4px;font-size:11px;}',
      '.sched-grid-table .sched-sticky-col{position:sticky;left:0;background:var(--surface-alt);z-index:1;text-align:left;min-width:86px;font-size:11px;}',
      '.sched-wd{font-size:10px;color:var(--text-muted);font-weight:600;}',
      '.sched-cell{position:relative;min-width:30px;}',
      '.sched-cell.off{color:#64748b;background:#f8fafc;}',
      '.sched-cell.d{background:#dbeafe;color:#1e40af;font-weight:800;}',
      '.sched-cell.e{background:#ffedd5;color:#9a3412;font-weight:800;}',
      '.sched-cell.n{background:#e0e7ff;color:#3730a3;font-weight:800;}',
      '.sched-cell.x{background:#e0f2fe;color:#075985;font-weight:800;}',
      '.sched-cell.nine{background:#ccfbf1;color:#115e59;font-weight:800;}',
      '.sched-badge{display:block;font-size:9px;line-height:1.1;margin-top:1px;color:#7c3aed;font-weight:800;}',
      '.sched-needsnote{margin:6px 0 2px;padding:6px 8px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:12.5px;font-weight:700;}',
      '.sched-pvsheet{max-height:92vh;overflow-y:auto;max-width:720px;width:100%;}',
      '.sched-pvbody{display:flex;flex-direction:column;gap:6px;min-width:0;}',
      '.sched-pvfoot{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:10px;}',
      '.sched-rules-badge{display:inline-block;padding:4px 9px;border-radius:999px;font-size:12px;font-weight:800;background:var(--surface-alt);border:1px solid var(--border);}',
      '.sched-rules-badge.unlocked{background:#dcfce7;color:#166534;border-color:#86efac;}',
      '.sched-rules-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px;}',
      '.sched-rules-field{display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:700;}',
      '.sched-rules-field .input{padding:4px 6px !important;font-size:12.5px !important;}',
      '.sched-rules-time-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px;font-weight:700;margin:3px 0;}',
      '.sched-rules-time-row input[type=time]{width:104px;padding:4px 5px !important;font-size:12.5px !important;}',
      '.sched-rules-holrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0;}',
      '.sched-hol-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:999px;background:var(--surface-alt);border:1px solid var(--border);font-size:12px;}',
      '.sched-hol-chip button{border:none;background:none;color:#b91c1c;font-weight:900;cursor:pointer;padding:0 2px;font-size:13px;line-height:1;}',
      '.sched-staff-off td{background:#f1f5f9;color:#64748b;}',
      '.sched-staff-ops{white-space:nowrap !important;}',
      '.sched-staff-ops .btn{margin:1px;}',
      '.sched-staff-badge{display:inline-block;margin-left:4px;padding:1px 5px;border-radius:999px;background:#fde68a;color:#92400e;font-size:10px;font-weight:800;}',
      '.sched-addbox{margin:6px 0;padding:8px;border:1px dashed var(--border-strong);border-radius:8px;background:var(--surface);}',
      '@media (max-width:480px){ .sched-step{font-size:11.5px;padding:7px 4px;min-width:60px;} .sched-card{padding:9px 10px;} }'
    ].join('\n');
    var st = document.createElement('style');
    st.id = 'sched-style';
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  }
  function mount() {
    if (mounted) return;
    var root = $('schedRoot');
    if (!root) return;
    injectCss();
    root.innerHTML = [
      '<div class="sched-draft-banner hidden" id="schedDraftBanner" role="status"><span id="schedDraftBannerText"></span><span class="sched-draft-ops"><button type="button" class="btn btn-primary btn-sm" id="schedDraftResumeBtn">이어서 하기</button><button type="button" class="btn btn-sm" id="schedDraftDiscardBtn">버리기</button></span></div>',
      '<div class="sched-modebar" id="schedModeBar"><div class="sched-mode-label" id="schedModeLabel">🟢 실서버 (/roster/)</div>',
      '<div class="sched-mode-meta" id="schedModeMeta"></div></div>',
      '<div class="sched-stepper" id="schedStepper" role="tablist" aria-label="자동 편성 4단계">',
      '<button type="button" class="sched-step active" data-goto="1">1 자료</button>',
      '<button type="button" class="sched-step" data-goto="2" disabled>2 초안</button>',
      '<button type="button" class="sched-step" data-goto="3" disabled>3 확정</button>',
      '<button type="button" class="sched-step" data-goto="4" disabled>4 전송</button></div>',

      '<div class="sched-panel" id="schedStep1">',
      '  <div class="sched-card"><div class="sched-card-title">1) 대상 월 · 웹 근무표(Firebase)</div>',
      '    <div class="sched-row"><label for="schedTargetInput" class="sched-note">대상 월</label><input type="month" class="input" id="schedTargetInput" style="width:140px">',
      '      <button type="button" class="btn btn-primary btn-sm" id="schedPullBtn">🌐 웹에서 불러오기</button>',
      '      <button type="button" class="btn btn-sm" id="schedCopyBtn">📋 실서버 → 테스트 새로 복사</button>',
      '      <button type="button" class="btn btn-danger btn-sm" id="schedClearDataBtn">🗑 불러온 자료 비우기</button></div>',
      '    <div class="sched-note" id="schedPullInfo">아직 불러온 자료가 없어요.</div></div>',
      '  <div class="sched-card"><div class="sched-card-title">📄 엑셀 파일로 불러오기 (웹 대신)</div>',
      '    <div class="sched-row"><label class="btn btn-sm" for="schedWantedFile">원티드 엑셀 선택</label><input type="file" id="schedWantedFile" accept=".xlsx,.csv" class="hidden"><span class="sched-note" id="schedWantedFileName">선택 안 함</span></div>',
      '    <div class="sched-row"><label class="btn btn-sm" for="schedRosterFile">전달 근무표 엑셀</label><input type="file" id="schedRosterFile" accept=".xlsx,.csv" class="hidden"><span class="sched-note" id="schedRosterFileName">선택 안 함</span></div>',
      '    <div class="sched-note" id="schedFileInfo"></div></div>',
      '  <details class="sched-card sched-fold" id="schedStaffFold"><summary>👥 직원 명단 (읽기 전용 요약 · 임용일 · A구역 가능 · 소아 가능 · N 가능) — 체크값 기준</summary>',
      '    <div class="sched-note" id="schedStaffHubNote" style="font-weight:700">직원 구역·휴직·복직·임용일·A구역 가능·소아 가능·N 가능·퇴사 관리는 <b>[승인·명단]</b> 한 곳에서 해요.</div>',
      '    <div class="sched-row"><button type="button" class="btn btn-primary btn-sm" id="schedGoMembersBtn">🛡 승인·명단에서 수정하기</button><span class="sched-note" id="schedStaffSummary"></span></div>',
      '    <div class="sched-row"><button type="button" class="btn btn-sm" id="schedStaffExportBtn">⬇ 명단 JSON</button>',
      '      <button type="button" class="btn btn-sm" id="schedStaffImportBtn">📤 명단 JSON 불러오기</button>',
      '      <input type="file" id="schedStaffJsonFile" accept=".json,application/json" class="hidden"></div>',
      '    <div id="schedStaffBox" class="sched-scroll"></div><div class="sched-row"><button type="button" class="btn btn-sm" id="schedStaffSaveBtn">명단 저장</button><span class="sched-note" id="schedStaffNote"></span></div></details>',
      '  <details class="sched-card sched-fold" id="schedRulesFold"><summary>⚙ 규칙 (잠금 보호 · 편집 가능)</summary>',
      '    <div class="sched-note" id="schedRulesBox"></div>',
      '    <div class="sched-row" style="margin:8px 0">',
      '      <span class="sched-rules-badge" id="schedRulesBadge">🔒 규칙 잠김</span>',
      '      <button type="button" class="btn btn-sm" id="schedRulesUnlockBtn">🔓 수정하기</button>',
      '      <button type="button" class="btn btn-primary btn-sm hidden" id="schedRulesSaveLockBtn">🔒 저장 후 잠그기</button>',
      '      <button type="button" class="btn btn-sm hidden" id="schedRulesResetBtn">기본값 복원</button>',
      '      <button type="button" class="btn btn-sm hidden" id="schedRulesCancelBtn">취소</button>',
      '      <button type="button" class="btn btn-sm" id="schedRulesExportBtn">⬇ 규칙 JSON</button>',
      '      <button type="button" class="btn btn-sm" id="schedRulesImportBtn">📤 규칙 JSON 불러오기</button>',
      '      <input type="file" id="schedRulesJsonFile" accept=".json,application/json" class="hidden">',
      '    </div>',
      '    <div class="sched-note hidden" id="schedRulesWarn" style="color:#b45309;font-weight:700"></div>',
      '    <div id="schedRulesEdit" class="hidden"></div>',
      '  </details>',
      '  <div class="sched-run-row"><button type="button" class="btn btn-primary" id="schedRunDraftBtn">🤖 1단계: 초안 편성</button><span class="sched-note" id="schedProgress" role="status"></span></div>',
      '  <div class="sched-note hidden" id="schedNExcludedNote" style="font-weight:700"></div>',
      '  <div class="notice-box hidden" id="schedErr1" role="alert"></div></div>',

      '<div class="sched-panel hidden" id="schedStep2">',
      '  <div class="sched-card"><div class="sched-card-title">2) 초안 편성 · 총괄 투입 체크</div><div id="schedStep2Body"></div></div>',
      '  <div class="sched-run-row"><button type="button" class="btn btn-primary" id="schedRunStage2Btn">2단계: 재편성</button>',
      '    <button type="button" class="btn btn-emerald hidden" id="schedFastConfirmBtn">변경 없음 — 바로 확정</button><span class="sched-note" id="schedProgress2" role="status"></span></div>',
      '  <div class="notice-box hidden" id="schedErr2" role="alert"></div></div>',

      '<div class="sched-panel hidden" id="schedStep3">',
      '  <div class="sched-card"><div class="sched-card-title">3) 최종 재편성 · 배제 확인</div><div id="schedStep3Body"></div></div>',
      '  <div class="sched-run-row"><button type="button" class="btn btn-primary" id="schedConfirmBtn">✅ 최종 확정</button><span class="sched-note">확정 후 4단계에서 미리보기·전송을 해요.</span></div>',
      '  <div class="notice-box hidden" id="schedErr3" role="alert"></div></div>',

      '<div class="sched-panel hidden" id="schedStep4">',
      '  <div class="sched-card"><div class="sched-card-title">4) 미리보기 · 전송 · 되돌리기</div><div id="schedStep4Body"></div>',
      '    <div class="sched-row"><button type="button" class="btn btn-primary" id="schedPreviewBtn">🔍 전송 전 비교 (미리보기)</button>',
      '      <button type="button" class="btn btn-sm" id="schedRestoreBtn">↩️ 되돌리기 (최근 백업)</button></div>',
      '    <div class="notice-box hidden" id="schedSendResult" role="status"></div></div>',
      '  <div class="notice-box hidden" id="schedErr4" role="alert"></div></div>',

      '<div class="sheet-backdrop" id="schedPreviewModal"><div class="sheet sched-pvsheet" role="dialog" aria-modal="true" aria-label="전송 전 비교">',
      '  <div class="sheet-head"><div class="sheet-title">전송 전 비교 (미리보기)</div><button type="button" class="btn btn-sm" id="schedPvCloseBtn">닫기</button></div>',
      '  <div class="sched-note" id="schedPvSub"></div><div class="sched-pvbody" id="schedPvBody"></div>',
      '  <div class="notice-box hidden" id="schedPvErr" role="alert"></div>',
      '  <div class="sched-pvfoot"><span class="sched-note" id="schedPvBlockNote"></span><button type="button" class="btn btn-sm" id="schedPvCancelBtn">취소</button>',
      '    <button type="button" class="btn btn-primary btn-sm" id="schedPvPushBtn">웹으로 보내기</button></div></div></div>',

      '<div class="sheet-backdrop" id="schedLiveConfirm"><div class="sheet" role="dialog" aria-modal="true" aria-label="실서버 전송 확인">',
      '  <div class="sheet-head"><div class="sheet-title" id="schedLcTitle">🟢 실서버에 전송합니다</div><button type="button" class="btn btn-sm" id="schedLcX">닫기</button></div>',
      '  <p id="schedLcBody" style="margin:8px 0 16px;font-size:13.5px;line-height:1.55;color:var(--text-muted);"></p>',
      '  <div style="display:flex;justify-content:flex-end;gap:8px;"><button type="button" class="btn btn-sm" id="schedLcCancel">취소</button>',
      '    <button type="button" class="btn btn-primary btn-sm" id="schedLcOk">실서버로 전송</button></div></div></div>',

      '<div class="sheet-backdrop" id="schedStaffDelSheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="직원 삭제 확인">',
      '  <div class="sheet-head"><div class="sheet-title">🗑 직원 삭제</div><button type="button" class="btn btn-sm" id="schedStaffDelX">닫기</button></div>',
      '  <p id="schedStaffDelDesc" style="margin:8px 0 16px;font-size:13.5px;line-height:1.55;color:var(--text-muted);"></p>',
      '  <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-sm" id="schedStaffDelCancel">취소</button>',
      '    <button type="button" class="btn btn-danger btn-sm" id="schedStaffDelOk">삭제</button></div></div></div>',

      '<div class="sheet-backdrop" id="schedClearDataSheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="불러온 자료 비우기 확인">',
      '  <div class="sheet-head"><div class="sheet-title">🗑 불러온 자료 비우기</div><button type="button" class="btn btn-sm" id="schedClearDataX">닫기</button></div>',
      '  <p id="schedClearDataDesc" style="margin:8px 0 16px;font-size:13.5px;line-height:1.55;color:var(--text-muted);">불러온 원티드·전달 근무표·초안을 이 기기에서 비울까요? (서버 데이터는 그대로 유지됩니다)</p>',
      '  <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn btn-sm" id="schedClearDataCancel">취소</button>',
      '    <button type="button" class="btn btn-danger btn-sm" id="schedClearDataOk">비우기</button></div></div></div>'
    ].join('');
    mounted = true;
    bindEvents();
    SC = loadState();
    if (SC.stage === 'none' && SC.plan && SC.plan.validation) { SC.stage = SC.plan.stage || 'draft'; if (SC.plan.confirmed) SC.stage = 'confirmed'; }
    goStep(isAdmin() ? activeStepFromState() : 1);
    try { ensureOwnerEmp(); } catch (e) {}
    setTimeout(function () { try { checkCloudDraft(); } catch (e) {} }, 0);
  }

  function bindEvents() {
    var root = $('schedRoot');
    if (!root) return;
    $('schedDraftResumeBtn').addEventListener('click', resumeCloudDraft);
    $('schedDraftDiscardBtn').addEventListener('click', discardCloudDraft);
    $('schedPullBtn').addEventListener('click', doPull);
    $('schedCopyBtn').addEventListener('click', doCopyLiveToStaging);
    $('schedTargetInput').addEventListener('change', function (e) {
      var v = e.target.value;
      if (!/^\d{4}-\d{2}$/.test(v)) return;
      if (v !== SC.target) {
        SC.target = v; SC.rules = rulesForTarget(v); SC.rules._target = v;
        rulesEditing = false; rulesDraft = null; rulesTimesBase = null; staffAddOpen = false;
        if (SC.plan && SC.plan.target !== v) { SC.plan = null; SC.stage = 'none'; SC.preview = null; }
        saveState(); renderAll();
      }
    });
    $('schedWantedFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; onWantedFile(f); e.target.value = ''; });
    $('schedRosterFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; onRosterFile(f); e.target.value = ''; });
    $('schedStaffSaveBtn').addEventListener('click', function () {
      if (!guardAdmin()) return;
      /* v1.7.6 — 직원 명단 표는 읽기 전용. 입력칸을 긁지 않고 지금 저장된 기록(staff)을 그대로 다시 저장·공유한다 */
      var staff = loadStaff();
      saveStaff(staff);
      var note = $('schedStaffNote'); if (note) note.textContent = '저장됨 · ' + Object.keys(staff).length + '명 (이 기기에만 저장)';
      toast('직원 명단(임용일·소아 자격·N 가능)을 저장했어요', 2400);
      /* v1.7.2 — 관리자 저장 시 비공개 Firebase /roster/memberMeta 에도 공유 */
      pushMemberMeta().then(function (ok) {
        if (note) note.textContent = ok ? ('저장됨 · ' + Object.keys(staff).length + '명 · Firebase /roster/memberMeta 공유') : ('저장됨 · ' + Object.keys(staff).length + '명 (이 기기에만 저장 — ' + (memberMetaLastConflict ? '다른 기기에서 먼저 수정됨 · 새로고침 후 다시 저장' : '공유 실패') + ')');
        if (ok) toast('직원 명단을 Firebase /roster/memberMeta 에 공유했어요', 2600);
      });
      if (SC.plan) renderStep2();
    });
    /* v1.7.1 — ⚙ 규칙 잠금/편집 · 직원 추가/삭제 · 불러온 자료 비우기 */
    $('schedRulesUnlockBtn').addEventListener('click', function () {
      if (!guardAdmin()) return;
      refreshSchedRulesTimes();   /* v1.7.5 — 규칙 창을 열 때 서버 roster_v2_rules 기준으로 shiftTimes 재동기화 */
      rulesDraft = clone(currentRules()); rulesEditing = true;
      rulesTimesBase = JSON.stringify(rulesDraft.shiftTimes || {});
      renderAll();
    });
    $('schedRulesSaveLockBtn').addEventListener('click', saveAndLockSchedRules);
    $('schedRulesResetBtn').addEventListener('click', function () {
      if (!guardAdmin() || !rulesEditing) return;
      rulesDraft = rulesForTarget(SC.target, null, true);
      renderRulesEditor(true);
      toast('규칙을 기본값으로 되돌렸어요 — 🔒 저장 후 잠그기를 누르면 저장됩니다', 2800);
    });
    $('schedRulesCancelBtn').addEventListener('click', function () {
      rulesEditing = false; rulesDraft = null; rulesTimesBase = null; renderAll();
      toast('변경을 저장하지 않고 규칙을 다시 잠갔어요', 2200);
    });
    /* v1.7.2 — 규칙·명단 JSON 내보내기/불러오기 */
    $('schedRulesExportBtn').addEventListener('click', exportRulesJson);
    $('schedRulesImportBtn').addEventListener('click', function () { var f = $('schedRulesJsonFile'); if (f) { f.value = ''; f.click(); } });
    $('schedRulesJsonFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; importRulesJsonFile(f); e.target.value = ''; });
    $('schedStaffExportBtn').addEventListener('click', exportStaffJson);
    $('schedStaffImportBtn').addEventListener('click', function () { var f = $('schedStaffJsonFile'); if (f) { f.value = ''; f.click(); } });
    $('schedStaffJsonFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; importStaffJsonFile(f); e.target.value = ''; });
    $('schedRunDraftBtn').addEventListener('click', doRunDraft);
    $('schedRunStage2Btn').addEventListener('click', doRunStage2);
    $('schedFastConfirmBtn').addEventListener('click', doFastConfirm);
    $('schedConfirmBtn').addEventListener('click', doConfirm);
    $('schedPreviewBtn').addEventListener('click', doPreview);
    $('schedRestoreBtn').addEventListener('click', function () {
      if (SC.busy) return;
      if (!guardAdmin()) return;
      if (SC.mode === 'live') {
        SC.pendingLive = { kind: 'restore' };
        $('schedLcTitle').textContent = '🟢 실서버를 직전 백업으로 되돌립니다';
        $('schedLcBody').innerHTML = '실서버 <b>' + esc(SC.target) + '</b> 근무표를 최근 백업 시점으로 되돌립니다.<br>되돌리기 전 상태도 자동 백업 1개로 남겨요.';
        $('schedLcOk').textContent = '실서버로 되돌리기';
        $('schedLiveConfirm').classList.add('open');
        return;
      }
      doRestore(null);
    });
    $('schedPvCloseBtn').addEventListener('click', closePreviewModal);
    $('schedPvCancelBtn').addEventListener('click', closePreviewModal);
    $('schedPvPushBtn').addEventListener('click', function () {
      var p = SC.preview; if (!p || SC.busy) return;
      var why = previewBlockReason(p); if (why) { var e = $('schedPvErr'); e.textContent = why; e.classList.remove('hidden'); return; }
      if (p.mode === 'live') { askLiveConfirm('push'); return; }
      doPush();
    });
    $('schedLcX').addEventListener('click', closeLiveConfirm);
    $('schedLcCancel').addEventListener('click', closeLiveConfirm);
    $('schedLcOk').addEventListener('click', function () {
      var pend = SC.pendingLive; closeLiveConfirm();
      if (!pend) return;
      if (pend.kind === 'push') doPush(); else if (pend.kind === 'restore') doRestore(null);
    });
    document.querySelectorAll('#schedStepper .sched-step').forEach(function (b) {
      b.addEventListener('click', function () { if (!b.disabled) goStep(parseInt(b.getAttribute('data-goto'), 10)); });
    });
    /* 체크박스·동적 요소는 이벤트 위임 */
    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('sched-chief-chk')) {
        doToggleChiefCheck(t.getAttribute('data-date'), t.getAttribute('data-zone'), t.getAttribute('data-code'), !!t.checked);
      }
      handleRulesInput(t);
    });
    root.addEventListener('input', function (e) { handleRulesInput(e.target); });
    root.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      if (t.id === 'schedGoMembersBtn') {   /* v1.7.6 — 승인·명단 단일 허브로 이동 */
        try {
          if (window.RosterBridge && typeof window.RosterBridge.switchTab === 'function') window.RosterBridge.switchTab('admin');
          var mb = document.querySelector('#adminSubTabs .subtab-btn[data-subtab="members"]');
          if (mb) mb.click();
        } catch (e2) {}
        return;
      }
      if (t.id === 'schedClearDataSheet' || t.id === 'schedStaffDelSheet') { t.classList.remove('open'); if (t.id === 'schedStaffDelSheet') staffDelPending = null; return; }
      var hd = t.closest('[data-sched-hol-del]');
      if (hd) {
        if (!rulesEditing || !rulesDraft) return;
        var ds = hd.getAttribute('data-sched-hol-del');
        rulesDraft.holidays = (rulesDraft.holidays || []).filter(function (x) { return x !== ds; });
        renderRulesEditor(true); return;
      }
      if (t.id === 'schedTimesSyncBtn') {
        if (!rulesEditing || !rulesDraft) return;
        var calcSt = null;
        try { if (typeof window.__getCalcShiftTimes === 'function') calcSt = window.__getCalcShiftTimes(); } catch (e) {}
        if (!calcSt || !Object.keys(calcSt).length) calcSt = storedShiftTimes();
        if (!rulesDraft.shiftTimes) rulesDraft.shiftTimes = clone(SHIFT_TIMES);
        rulesTimeKeys().forEach(function (k) { if (calcSt[k]) rulesDraft.shiftTimes[k] = [calcSt[k][0], calcSt[k][1]]; });
        renderRulesEditor(true);
        toast('알림·설정의 근무 시각을 불러왔어요 — [🔒 저장 후 잠그기]를 누르면 반영됩니다', 2600);
        return;
      }
      if (t.id === 'schedHolidayAddBtn') { addSchedHoliday(); return; }
      if (t.id === 'schedHolidayBuiltinBtn') { if (!rulesEditing || !rulesDraft) return; rulesDraft.holidays = rulesForTarget(SC.target).holidays; renderRulesEditor(true); return; }
      var sbtn = t.closest('[data-staff-act]');
      if (sbtn) {
        var act = sbtn.getAttribute('data-staff-act'), sid = sbtn.getAttribute('data-id');
        if (act === 'exclude') toggleStaffExcluded(sid); else if (act === 'delete') openStaffDelete(sid);
        return;
      }
      if (t.id === 'schedStaffAddBtn') { staffAddOpen = !staffAddOpen; renderStep1(); if (staffAddOpen) { var ni = $('schedAddName'); if (ni) ni.focus(); } return; }
      if (t.id === 'schedAddCancelBtn') { staffAddOpen = false; renderStep1(); return; }
      if (t.id === 'schedAddSaveBtn') { addSchedStaff(); return; }
      if (t.id === 'schedStaffDelCancel' || t.id === 'schedStaffDelX') { staffDelPending = null; var sd = $('schedStaffDelSheet'); if (sd) sd.classList.remove('open'); return; }
      if (t.id === 'schedStaffDelOk') { confirmStaffDelete(); return; }
      if (t.id === 'schedClearDataBtn') { var sc = $('schedClearDataSheet'); if (sc) sc.classList.add('open'); return; }
      if (t.id === 'schedClearDataCancel' || t.id === 'schedClearDataX') { var sc2 = $('schedClearDataSheet'); if (sc2) sc2.classList.remove('open'); return; }
      if (t.id === 'schedClearDataOk') { var sc3 = $('schedClearDataSheet'); if (sc3) sc3.classList.remove('open'); clearPulledData(); return; }
    });
  }

  /* 역할 변경(로그인·로그아웃·지정 관리자 지정/해제) 때 다시 그린다 — 같은 역할이면 아무 일도 안 함 */
  var lastRoleKey = '';
  window.__rosterRoleNotify = function (role) {
    try {
      var key = (role && role.isAdmin) ? 'A' : 'M';
      if (key === lastRoleKey) return;
      lastRoleKey = key;
      if (key === 'M') {
        var root = $('schedRoot');
        if (root) root.innerHTML = '';   /* 일반 팀원 화면에 편성 자료가 남지 않게 비운다 */
        mounted = false;
        return;
      }
      if (!mounted) { SC = loadState(); mount(); refreshSchedRulesTimes(); } else { SC = loadState(); refreshSchedRulesTimes(); goStep(activeStepFromState()); }
    } catch (e) {}
  };
  window.__schedTabShown = function () {
    try {
      if (!isAdmin()) return;
      lastRoleKey = 'A';
      try { ensureOwnerEmp(); } catch (e) {}
      if (!mounted) { SC = loadState(); mount(); refreshSchedRulesTimes(); }
      else { refreshSchedRulesTimes(); renderAll(); checkCloudDraft(); }
    } catch (e) {}
  };
  /* v1.7.6 — 승인·명단 [상세] 의 임용일·소아 자격 저장이 자동 편성 직원 명단(memberMeta)과 같은 저장경로를 쓴다 */
  window.__schedStaffApi = {
    recordFor: function (empNo, name) {
      var staff = loadStaff();
      var k = normEmp(empNo) || normName(name);
      var st = staff[k] || staff[normName(name || '')];
      if (st) return st;
      var em = normEmp(empNo), nm = normName(name || '');
      var ks = Object.keys(staff);
      for (var i = 0; i < ks.length; i++) {
        var s0 = staff[ks[i]] || {};
        if ((em && normEmp(s0.empNo || '') === em) || (nm && normName(s0.name || '') === nm)) return s0;
      }
      return null;
    },
    saveMeta: function (empNo, name, hireDate, sonaOk, aOk, canNight) {
      if (!isAdmin()) return Promise.resolve({ ok: false, error: 'admin_only' });
      var staff = loadStaff();
      var key = normEmp(empNo) || normName(name);
      if (!key) return Promise.resolve({ ok: false, error: 'no_key' });
      var cur = staff[key] || staff[normName(name || '')] || {};
      var next = Object.assign({}, cur, { empNo: String(empNo || cur.empNo || ''), name: String(name || cur.name || ''), hireDate: String(hireDate || ''), aOk: (aOk === undefined ? (cur.aOk === true) : !!aOk), sonaOk: !!sonaOk });
      /* v1.7.13 — ☑ N 가능(세 번째 인자): 명시 true/false 를 저장, 인자 없으면 기존값 유지 */
      var cn = (canNight === undefined || canNight === null) ? cur.canNight : !!canNight;
      if (cn === true || cn === false) next.canNight = cn; else delete next.canNight;
      staff[key] = next;
      saveStaff(staff);
      return pushMemberMeta().then(function (ok) { return { ok: true, shared: !!ok, conflict: !!memberMetaLastConflict }; }, function () { return { ok: true, shared: false, conflict: !!memberMetaLastConflict }; });
    },
    resetDefaults: function (empNo, name) {
      /* v1.7.7 — 신규 승인 · 휴직/구역대기에서 처음 등록되는 인원은 A구역 가능·소아 가능 둘 다 꺼짐(false/false)에서 시작
         v1.7.13 — ☑ N 가능은 비운다(역할 기본값: 3교대 true · 총괄·술기 false) */
      var key = normEmp(empNo) || normName(name);
      if (!key) return false;
      var staff = loadStaff();
      var cur = staff[key] || staff[normName(name || '')] || {};
      var next = Object.assign({}, cur, { empNo: String(empNo || cur.empNo || ''), name: String(name || cur.name || ''), aOk: false, sonaOk: false });
      delete next.canNight;
      staff[key] = next;
      saveStaff(staff);
      if (isAdmin()) { try { pushMemberMeta(); } catch (e) {} }
      return true;
    },
    ensureMeta: function () {
      if (window.__schedMetaLoaded) return Promise.resolve(false);
      window.__schedMetaLoaded = true;
      return req('GET', 'roster/memberMeta').then(function (meta) {
        var n = mergeMemberMeta(meta);
        return n > 0;
      }, function () { window.__schedMetaLoaded = false; return false; });
    }
  };

  window.__schedDebug = function () { return { cloudDraft: SC.cloudDraft ? { target: SC.cloudDraft.target, stage: SC.cloudDraft.stage, saved_at_kst: SC.cloudDraft.saved_at_kst } : null, draftBanner: !!(($('schedDraftBanner') || {}).classList && !$('schedDraftBanner').classList.contains('hidden')), stage: SC.stage, target: SC.target, mode: SC.mode, busy: SC.busy, plan: SC.plan, preview: SC.preview, pulled: SC.pulled, members: SC.members, membersAll: (SC.members || []).length, includedNames: buildMembers().map(function (m) { return m.name; }), builtMembers: buildMembers(), wanted: SC.wanted, lastPush: SC.lastPush, rules: SC.rules, rulesEditing: rulesEditing, rulesDraft: rulesDraft, backupKeep: BACKUP_KEEP, holidaysSource: holidaysJson ? 'holidays.json' : 'builtin', holidaysJsonCount: Object.keys(holidaysJson || {}).length, staff: loadStaff(), ownerEmp: ownerEmpNo(), friendlyErr: function (e) { return schedErr(e); } }; };

  /* 탭이 열려 있을 때만(관리자) 마운트 */
  function boot() {
    try {
      ensureHolidaysLoaded();
      if (!isAdmin()) return;
      if (document.querySelector('.tab-btn[data-tab="admin"].active, .tab-btn[data-tab="admin"].active')) { window.__schedTabShown(); }
      if ((location.hash || '').indexOf('admin') >= 0) window.__schedTabShown();
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
