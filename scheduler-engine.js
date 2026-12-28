/*!
 * 서울대학교병원 응급구조사 근무표 — 🤖 근무표 자동 편성 엔진 (순수 JS 이식 · A안)
 * ---------------------------------------------------------------------------
 * 원본: apps/shift-scheduler/app.py (v1.3.0, sha256 5d001ae1…) 의 편성·검증·파싱 로직을
 *       브라우저(Web Worker)와 페이지 양쪽에서 돌 수 있게 순수 JS 로 옮긴 것.
 *       서버(Flask)·Firebase·DOM 에 의존하지 않는다.
 * 사용: SchedulerEngine.parseWantedBytes / parseRosterBytes / buildCtx / runSchedule /
 *       runScheduleZone / runFinalize / validateGrid …
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SchedulerEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var APP_VERSION = '1.7.0-js';
  var WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
  var ZONES_MAIN = ['A구역', 'B구역', 'C구역'];
  var ZONE_ORDER = ['총괄', 'A구역', 'B구역', 'C구역', '술기'];
  var WORK_CODES = { D: 1, E: 1, N: 1, '9': 1, '11': 1, '10': 1, '12': 1 };
  var ZERO_HOUR_CODES = { OFF: 1, '생휴': 1, '무급돌봄': 1, '무급훈련': 1, '무급': 1, '결근': 1, '병가OFF': 1, '기타': 1, '': 1 };
  var ETC_CODE = '기타';
  var RULE_CODES = { D: 1, E: 1, N: 1, '9': 1, '11': 1 };

  var KR_HOLIDAYS = {
    '2026-01-01': '신정',
    '2026-02-16': '설날', '2026-02-17': '설날', '2026-02-18': '설날',
    '2026-03-01': '삼일절', '2026-03-02': '대체공휴일',
    '2026-05-01': '노동절', '2026-05-05': '어린이날', '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일',
    '2026-06-03': '지방선거', '2026-06-06': '현충일',
    '2026-07-17': '제헌절',
    '2026-08-15': '광복절', '2026-08-17': '대체공휴일',
    '2026-09-24': '추석', '2026-09-25': '추석', '2026-09-26': '추석',
    '2026-10-03': '개천절', '2026-10-05': '대체공휴일',
    '2026-10-09': '한글날', '2026-10-15': '개원기념일',
    '2026-12-25': '성탄절',
    '2027-01-01': '신정',
    '2027-02-06': '설날', '2027-02-07': '설날', '2027-02-08': '설날', '2027-02-09': '대체공휴일',
    '2027-03-01': '삼일절',
    '2027-05-01': '노동절', '2027-05-03': '대체공휴일', '2027-05-05': '어린이날', '2027-05-13': '부처님오신날',
    '2027-06-06': '현충일',
    '2027-07-17': '제헌절', '2027-07-19': '대체공휴일',
    '2027-08-15': '광복절', '2027-08-16': '대체공휴일',
    '2027-09-14': '추석', '2027-09-15': '추석', '2027-09-16': '추석',
    '2027-10-03': '개천절', '2027-10-04': '대체공휴일',
    '2027-10-09': '한글날', '2027-10-11': '대체공휴일', '2027-10-15': '개원기념일',
    '2027-12-25': '성탄절', '2027-12-27': '대체공휴일',
    '2028-01-01': '신정',
    '2028-01-26': '설날', '2028-01-27': '설날', '2028-01-28': '설날',
    '2028-03-01': '삼일절', '2028-04-12': '국회의원선거일',
    '2028-05-01': '노동절', '2028-05-02': '부처님오신날', '2028-05-05': '어린이날',
    '2028-06-06': '현충일', '2028-07-17': '제헌절', '2028-08-15': '광복절',
    '2028-10-02': '추석', '2028-10-03': '개천절', '2028-10-04': '추석', '2028-10-05': '추석',
    '2028-10-09': '한글날', '2028-12-25': '성탄절'
  };
  var HOSPITAL_HOLIDAYS = { '10-15': '개원기념일' };

  var DEFAULT_RULES = {
    minD: 1, minE: 1, minN: 1,
    maxStreak: 5,
    nMin: 2, nMax: 3, nMaxMonth: 8,
    weekDays: 5, weekHours: 40, weekMaxHours: 52,
    dayPriority: ['월', '화', '수', '목', '금'],
    holidays: [],
    shiftTimes: {
      D: ['07:00', '15:00'], E: ['15:00', '22:30'], N: ['22:30', '07:00'],
      '9': ['09:00', '18:00'], '11': ['11:00', '19:30']
    }
  };

  /* ---------------- 기본 유틸 ---------------- */
  function nowSec() {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') return performance.now() / 1000;
    return Date.now() / 1000;
  }
  function roundN(x, n) { var f = Math.pow(10, n || 0); return Math.round(x * f) / f; }
  function toInt(v, d) { var n = parseInt(v, 10); return isNaN(n) ? d : n; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function normName(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }
  function normZone(raw) {
    var z = String(raw == null ? '' : raw).trim().split('\n')[0].trim();
    if (z === '슬기' || z === '술기') return '술기';
    if (z.indexOf('A') === 0) return 'A구역';
    if (z.indexOf('B') === 0) return 'B구역';
    if (z.indexOf('C') === 0) return 'C구역';
    if (z.indexOf('총괄') >= 0) return '총괄';
    return z || '기타';
  }
  function canonCode(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || s === '/' || s.toLowerCase() === 'off') return 'OFF';
    if (/^[dDeEnN]$/.test(s)) return s.toUpperCase();
    var m = /^(\d+)\s*([aApP]?)$/.exec(s);
    if (m) {
      var n = parseInt(m[1], 10);
      var suf = m[2].toUpperCase();
      if (n === 12 && (suf === '' || suf === 'P')) return '12';
      if (suf === 'P') return n + 'P';
      return String(n);
    }
    var m2 = /^(\d+)[AP]$/.exec(s.toUpperCase());
    if (m2) return String(parseInt(m2[1], 10));
    return s;
  }
  /* v1.7.16 — N→OFF/무급→E만 허용 (사용자 확정: 유급휴가만 차단).
     v1.7.17 — 리오프('리오')도 N 뒤 1일 휴식일로 인정 (사용자 확정: '리오는 가능하다고 했잖아').
     N 블록 뒤 1일 휴식일로 세는 코드 = 실제 OFF(O) + 리오 + 무급(0시간) 비근무 코드(ZERO_HOUR_CODES:
     생휴·무급돌봄·무급훈련·무급·결근·병가OFF·기타·''). 유급휴가(연차·돌봄·교연·공가·병가·반차·헌혈·산전후·특별휴가 등)는
     휴식일이 아니다. '리오'는 시간 계산상 8h 인정(hours: 8)·목표 근무일수 1일 차감이라 ZERO_HOUR_CODES 에는 넣지 않고
     여기서만 명시 허용한다. 'NONWORK' 는 경계(lastCode)에서 무급 비근무를 뜻하는 토큰 */
  function isUnpaidRestCell(ch) {
    var cc = String(ch == null ? '' : ch).trim();
    if (cc === 'O' || cc === 'NONWORK' || cc === '리오') return true;
    return !!ZERO_HOUR_CODES[canonCode(cc)];
  }
  /* v1.7.16 — 경계 post_n 초기값. 전달 말일이 OFF/리오/무급('OFF'/'NONWORK')일 때만 그 앞의 비근무(rest)를 휴식일로 센다(v1.7.17 리오 포함).
     전달 말일이 유급휴가('WORK')면 그 휴가는 휴식일에서 1일 빼고 계산한다(0일 E 복귀 금지) */
  function initPostN(prev, rest) {
    if (prev === 'N') return 2;
    if (!(rest > 0)) return 0;
    return Math.max(0, 2 - rest + (isUnpaidRestCell(prev) ? 0 : 1));
  }
  function isWork(code) { return !!WORK_CODES[code]; }
  function codeHours(code) {
    var c = code ? canonCode(code) : '';
    if (WORK_CODES[c]) return 8;
    if (ZERO_HOUR_CODES[c]) return 0;
    return 8;
  }
  var UNPAID_LEAVE_CODES = { '생휴': 1, '무급돌봄': 1, '무급훈련': 1, '무급': 1, '결근': 1, '병가OFF': 1 };
  function leaveConsumesWork(code) {
    var cc = code ? canonCode(code) : '';
    return !!cc && cc !== 'OFF';
  }
  function targetWorkdays(c, mid) {
    var lv = c.leave[mid];
    var cnt = 0;
    for (var d = 0; d < c.N; d++) if (lv[d] && leaveConsumesWork(lv[d])) cnt++;
    return Math.max(0, c.stdDays - cnt);
  }
  function unpaidLeaveDaysSeq(seq) {
    var n = 0;
    for (var i = 0; i < seq.length; i++) if (UNPAID_LEAVE_CODES[canonCode(seq[i])]) n++;
    return n;
  }
  var STREAK_EXCLUDED_CODES = { OFF: 1, '리오': 1, '생휴': 1, '무급돌봄': 1, '무급훈련': 1, '무급': 1, '결근': 1, '병가OFF': 1, '기타': 1, '': 1 };
  function isPaidWorkForStreak(code) {
    var cc = code ? canonCode(code) : '';
    if (!cc) return false;
    if (STREAK_EXCLUDED_CODES[cc]) return false;
    if (isWork(cc)) return true;
    return codeHours(cc) > 0;
  }
  function streakCounts(ch) {
    if (ch === 'O') return false;
    if (ch === 'X') return true;
    return isPaidWorkForStreak(ch);
  }
  function parseHm(s) {
    var m = /^\s*(\d{1,2})\s*[:시]\s*(\d{0,2})/.exec(String(s == null ? '' : s));
    if (!m) return null;
    var h = parseInt(m[1], 10), mi = parseInt(m[2] || '0', 10);
    if (!(h >= 0 && h <= 24 && mi >= 0 && mi < 60)) return null;
    return h * 60 + mi;
  }
  function parseTimeRange(s) {
    var t = String(s == null ? '' : s).trim().replace(/[–—]/g, '~');
    var m = /(\d{1,2})\s*[:시]\s*(\d{2})?\s*[~\-]\s*(\d{1,2})\s*[:시]\s*(\d{2})?/.exec(t);
    if (!m) return null;
    var sh = parseInt(m[1], 10), sm = parseInt(m[2] || '0', 10), eh = parseInt(m[3], 10), em = parseInt(m[4] || '0', 10);
    if (!(sh >= 0 && sh < 24 && eh >= 0 && eh < 24 && sm >= 0 && sm < 60 && em >= 0 && em < 60)) return null;
    var a = sh * 60 + sm, b = eh * 60 + em;
    if (b <= a) b += 1440;
    return [a, b];
  }
  function targetYm(target) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(target == null ? '' : target).trim());
    if (!m) return null;
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10);
    if (!(mo >= 1 && mo <= 12)) return null;
    return [y, mo];
  }
  function prevYm(y, m) { return m === 1 ? [y - 1, 12] : [y, m - 1]; }
  function monthLen(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function lastSunday(y, m) {
    var len = monthLen(y, m);
    var dow = new Date(Date.UTC(y, m - 1, len)).getUTCDay(); // 0=Sun
    return len - dow;
  }
  function isoOf(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }
  function addYearStr(ds) {
    var p = ds.split('-');
    var y = parseInt(p[0], 10) + 1, m = parseInt(p[1], 10), d = parseInt(p[2], 10);
    if (m === 2 && d === 29) d = 28;
    return isoOf(y, m, d);
  }
  function addYearsStr(ds, n) {
    var p = ds.split('-');
    var y = parseInt(p[0], 10) + n, m = parseInt(p[1], 10), d = parseInt(p[2], 10);
    if (m === 2 && d === 29) d = 28;
    return isoOf(y, m, d);
  }
  function parseDateStr(s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return null;
    var m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(s);
    if (m) {
      var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
      if (mo < 1 || mo > 12 || d < 1 || d > monthLen(y, mo)) return null;
      return isoOf(y, mo, d);
    }
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
    if (m) {
      var y2 = parseInt(m[1], 10), mo2 = parseInt(m[2], 10), d2 = parseInt(m[3], 10);
      if (mo2 < 1 || mo2 > 12 || d2 < 1 || d2 > monthLen(y2, mo2)) return null;
      return isoOf(y2, mo2, d2);
    }
    return null;
  }
  function md(dateStr) { return parseInt(String(dateStr).slice(5, 7), 10) + '/' + parseInt(String(dateStr).slice(8, 10), 10); }
  function dowOf(dateStr) {
    // Python weekday: Mon=0 .. Sun=6
    var y = parseInt(dateStr.slice(0, 4), 10), mo = parseInt(dateStr.slice(5, 7), 10), d = parseInt(dateStr.slice(8, 10), 10);
    var g = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); // Sun=0
    return (g + 6) % 7;
  }
  function daysInMonthRange(y, m) { return monthLen(y, m); }

  /* ---------------- 시드 RNG (Python random.Random 대체) ---------------- */
  function makeRng(seed) {
    var a = (Number(seed) >>> 0) || 0x9e3779b9;
    var rng = {
      random: function () {
        a = (a + 0x6D2B79F5) >>> 0;
        var t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      randrange: function (n) { return Math.floor(rng.random() * n); },
      choice: function (arr) { return arr[Math.floor(rng.random() * arr.length)]; },
      shuffle: function (arr) {
        for (var i = arr.length - 1; i > 0; i--) {
          var j = Math.floor(rng.random() * (i + 1));
          var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
        }
        return arr;
      }
    };
    return rng;
  }

  /* ---------------- 엑셀(.xlsx) 읽기 — zip + XML (브라우저 DecompressionStream) ---------------- */
  function inflateRawBytes(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('no_inflate'));
    var ds = new DecompressionStream('deflate-raw');
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  function bytesToUtf8(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }
  function readZipEntries(buffer) {
    var dv = new DataView(buffer);
    var len = buffer.byteLength;
    var eocd = -1;
    var stop = Math.max(0, len - (0x10000 + 21));
    for (var i = len - 22; i >= stop; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('zip_eocd');
    var count = dv.getUint16(eocd + 10, true);
    var cdOffset = dv.getUint32(eocd + 16, true);
    var entries = {};
    var p = cdOffset;
    for (var k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var commentLen = dv.getUint16(p + 32, true);
      var localOffset = dv.getUint32(p + 42, true);
      var name = bytesToUtf8(new Uint8Array(buffer, p + 46, nameLen));
      entries[name] = { method: method, csize: csize, localOffset: localOffset };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }
  function readZipFile(buffer, entry) {
    var dv = new DataView(buffer);
    var off = entry.localOffset;
    if (dv.getUint32(off, true) !== 0x04034b50) throw new Error('zip_local');
    var nameLen = dv.getUint16(off + 26, true);
    var extraLen = dv.getUint16(off + 28, true);
    var start = off + 30 + nameLen + extraLen;
    var bytes = new Uint8Array(buffer, start, entry.csize);
    if (entry.method === 0) return Promise.resolve(bytes);
    return inflateRawBytes(bytes);
  }
  function xmlUnescape(s) {
    return String(s == null ? '' : s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); }).replace(/&amp;/g, '&');
  }
  function colIdxFromRef(ref) {
    var m = /^([A-Z]+)/.exec(ref || '');
    if (!m) return -1;
    var idx = 0;
    for (var i = 0; i < m[1].length; i++) idx = idx * 26 + (m[1].charCodeAt(i) - 64);
    return idx - 1;
  }
  function parseSharedStrings(xml) {
    var out = [];
    if (!xml) return out;
    var re = /<si\b[^>]*>([\s\S]*?)<\/si>/g, m;
    while ((m = re.exec(xml))) {
      var inner = m[1];
      var txt = '';
      var tre = /<t\b[^>]*>([\s\S]*?)<\/t>/g, tm;
      while ((tm = tre.exec(inner))) txt += xmlUnescape(tm[1]);
      out.push(txt);
    }
    return out;
  }
  function parseSheetXml(shared, xml) {
    var rows = [];
    var rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g, rm;
    while ((rm = rowRe.exec(xml))) {
      var rowBody = rm[2];
      var cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm;
      var map = {};
      var maxCol = -1;
      while ((cm = cellRe.exec(rowBody))) {
        var attrs = cm[1] || '';
        var body = cm[2] || '';
        var refM = /\br="([A-Z]+\d+)"/.exec(attrs);
        var ci = refM ? colIdxFromRef(refM[1]) : maxCol + 1;
        if (ci < 0) ci = maxCol + 1;
        if (ci > maxCol) maxCol = ci;
        var tM = /\bt="([^"]+)"/.exec(attrs);
        var type = tM ? tM[1] : '';
        var val = '';
        if (type === 'inlineStr') {
          var tre = /<t\b[^>]*>([\s\S]*?)<\/t>/g, tm;
          while ((tm = tre.exec(body))) val += xmlUnescape(tm[1]);
        } else {
          var vM = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
          if (vM) {
            var raw = vM[1];
            if (type === 's') {
              var si = parseInt(raw, 10);
              val = (si >= 0 && si < shared.length) ? shared[si] : raw;
            } else {
              val = raw;
            }
          }
        }
        map[ci] = String(val == null ? '' : val).trim();
      }
      if (maxCol >= 0) {
        var row = [];
        for (var x = 0; x <= maxCol; x++) row.push(map[x] !== undefined ? map[x] : '');
        rows.push(row);
      }
    }
    return rows;
  }
  function toArrayBuffer(x) {
    if (!x) return x;
    if (typeof ArrayBuffer !== 'undefined' && x instanceof ArrayBuffer) return x;
    if (x && x.buffer instanceof ArrayBuffer) return x.buffer.slice(x.byteOffset || 0, (x.byteOffset || 0) + x.byteLength);
    return x;
  }
  /* 여러 시트를 이름과 함께 읽는다: {시트이름: rows[[]]} (openpyxl data_only 와 같은 문자열 표) */
  function readXlsxSheets(bufIn) {
    var buffer = toArrayBuffer(bufIn);
    return Promise.resolve().then(function () {
      var entries;
      try { entries = readZipEntries(buffer); } catch (e) { return {}; }
      function text(name) {
        if (!entries[name]) return Promise.resolve('');
        return readZipFile(buffer, entries[name]).then(bytesToUtf8);
      }
      return Promise.all([text('xl/sharedStrings.xml'), text('xl/workbook.xml'), text('xl/_rels/workbook.xml.rels')]).then(function (res) {
        var shared = parseSharedStrings(res[0]);
        var wbXml = res[1], relsXml = res[2];
        var rels = {};
        var relRe = /<Relationship\b([^>]*)\/?>/g, m;
        while ((m = relRe.exec(relsXml))) {
          var idM = /\bId="([^"]+)"/.exec(m[1]);
          var tgM = /\bTarget="([^"]+)"/.exec(m[1]);
          if (idM && tgM) {
            var tg = tgM[1].replace(/^\/+/, '');
            if (tg.indexOf('xl/') !== 0) tg = 'xl/' + tg;
            rels[idM[1]] = tg;
          }
        }
        var sheets = [];
        var shRe = /<sheet\b([^>]*)\/?>/g;
        while ((m = shRe.exec(wbXml))) {
          var nmM = /\bname="([^"]+)"/.exec(m[1]);
          var ridM = /\br:id="([^"]+)"/.exec(m[1]);
          if (nmM) sheets.push({ name: xmlUnescape(nmM[1]), path: ridM ? rels[ridM[1]] : '' });
        }
        if (!sheets.length) {
          var sn = Object.keys(entries).filter(function (n) { return /^xl\/worksheets\/sheet.*\.xml$/.test(n); }).sort();
          for (var i = 0; i < sn.length; i++) sheets.push({ name: 'Sheet' + (i + 1), path: sn[i] });
        }
        var out = {};
        var chain = Promise.resolve();
        sheets.forEach(function (sh) {
          chain = chain.then(function () {
            if (!sh.path || !entries[sh.path]) { out[sh.name] = []; return null; }
            return readZipFile(buffer, entries[sh.path]).then(bytesToUtf8).then(function (xml) {
              out[sh.name] = parseSheetXml(shared, xml);
            });
          });
        });
        return chain.then(function () { return out; });
      });
    });
  }
  function readCsvRows(u8) {
    if (u8 && u8.buffer) u8 = new Uint8Array(u8.buffer, u8.byteOffset || 0, u8.byteLength);
    var txt = bytesToUtf8(u8);
    if (txt.charCodeAt(0) === 0xFEFF) txt = txt.slice(1);
    var rows = []; var row = []; var cur = ''; var q = false;
    for (var i = 0; i < txt.length; i++) {
      var ch = txt[i];
      if (q) {
        if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && txt[i + 1] === '\n') i++;
        row.push(cur.trim()); cur = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur.trim()); if (row.length > 1 || row[0] !== '') rows.push(row); }
    return rows;
  }

  /* ---------------- 원티드 / 전달 근무표 파서 ---------------- */
  function dayFromHeader(cell) {
    var s = String(cell == null ? '' : cell).trim();
    if (!s) return null;
    var m = /^(\d{1,2})\s*\/\s*(\d{1,2})/.exec(s);
    if (m) {
      var mo = parseInt(m[1], 10), d = parseInt(m[2], 10);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return [mo, d];
      return null;
    }
    m = /^(\d{1,2})(?:일|\s*\(|$)/.exec(s);
    if (m) {
      var d2 = parseInt(m[1], 10);
      if (d2 >= 1 && d2 <= 31) return [null, d2];
    }
    return null;
  }
  function looksLikeTimeRange(s) {
    return /\d{1,2}\s*[:시]\s*\d{0,2}\s*[~\-–—]\s*\d{1,2}\s*[:시]/.test(String(s == null ? '' : s));
  }
  function contiguousDayRun(cols) {
    var best = [], cur = [], prev = null;
    for (var i = 0; i < cols.length; i++) {
      var x = cols[i], ci = x[0], p = x[1];
      var ok = false;
      if (prev !== null) {
        var pci = prev[0], pp = prev[1];
        if (ci === pci + 1) {
          if (p[0] === null || pp[0] === null) ok = (p[1] === pp[1] + 1) || (p[1] === 1 && pp[1] >= 28);
          else ok = (p[0] === pp[0] && p[1] === pp[1] + 1) || (p[0] === (pp[0] % 12) + 1 && p[1] === 1 && pp[1] >= 28);
        }
      }
      if (ok) cur.push(x); else cur = [x];
      if (cur.length > best.length) best = cur.slice();
      prev = x;
    }
    return best;
  }
  function matrixTargetCols(cols, mo, mdays, target) {
    var out = [], warnings = [];
    var hasMonth = false;
    for (var i = 0; i < cols.length; i++) if (cols[i][1][0] !== null) { hasMonth = true; break; }
    if (hasMonth) {
      for (var j = 0; j < cols.length; j++) {
        var ci = cols[j][0], p = cols[j][1];
        if (p[0] !== mo) continue;
        if (p[1] < 1 || p[1] > mdays) { warnings.push('대상 월(' + target + ')에 없는 날짜 ' + p[0] + '/' + p[1] + ' 칸은 건너뛰었어요'); continue; }
        out.push([ci, p[1]]);
      }
      return { cols: out, warnings: warnings };
    }
    var start = 0;
    for (var k = 1; k < cols.length; k++) {
      if (cols[k][1][1] === 1 && cols[k - 1][1][1] > 1) { start = k; break; }
    }
    for (var q = start; q < cols.length; q++) {
      var p2 = cols[q][1];
      if (p2[1] < 1 || p2[1] > mdays) { warnings.push('대상 월(' + target + ')에 없는 날짜 ' + p2[1] + '일 칸은 건너뛰었어요'); continue; }
      out.push([cols[q][0], p2[1]]);
    }
    return { cols: out, warnings: warnings };
  }
  function parseMatrixWanted(rows, target) {
    var ym = targetYm(target); var y = ym[0], mo = ym[1];
    var mdays = monthLen(y, mo);
    var entries = [], warnings = [];
    var hi = -1, best = [], bestHasName = false;
    for (var r = 0; r < Math.min(20, rows.length); r++) {
      var cols = [];
      var row = rows[r] || [];
      for (var ci = 0; ci < row.length; ci++) {
        var p = dayFromHeader(row[ci]);
        if (p) cols.push([ci, p]);
      }
      cols = contiguousDayRun(cols);
      if (cols.length < 5) continue;
      var hasName = false;
      for (var c2 = 0; c2 < row.length; c2++) {
        var s = String(row[c2] == null ? '' : row[c2]);
        if (s.indexOf('이름') >= 0 || s.indexOf('성명') >= 0) { hasName = true; break; }
      }
      if (hi < 0 || (hasName && !bestHasName) || (hasName === bestHasName && cols.length > best.length)) {
        best = cols; hi = r; bestHasName = hasName;
      }
    }
    if (hi < 0) return { entries: null, warnings: ['원티드 행렬에서 날짜 열(1일~31일)을 찾지 못했어요'] };
    var header = rows[hi] || [];
    var nameCol = -1, zoneCol = -1, noteCol = -1;
    for (var h = 0; h < header.length; h++) {
      var hs = String(header[h] == null ? '' : header[h]);
      if (nameCol < 0 && (hs.indexOf('이름') >= 0 || hs.indexOf('성명') >= 0)) nameCol = h;
      if (zoneCol < 0 && (hs.indexOf('구역') >= 0 || hs.indexOf('파트') >= 0)) zoneCol = h;
      if (noteCol < 0 && (hs.indexOf('사유') >= 0 || hs.indexOf('비고') >= 0 || hs.indexOf('메모') >= 0)) noteCol = h;
    }
    var tc = matrixTargetCols(best, mo, mdays, target);
    var daycols = tc.cols;
    warnings = warnings.concat(tc.warnings);
    if (!daycols.length) return { entries: null, warnings: warnings.concat(['원티드 행렬에서 대상 월 날짜 열을 찾지 못했어요']) };
    var firstDayCol = best.length ? best[0][0] : daycols[0][0];
    if (nameCol < 0 || nameCol >= firstDayCol) nameCol = firstDayCol - 1;
    if (nameCol < 0) return { entries: null, warnings: ['원티드 행렬에서 이름 열을 찾지 못했어요'] };
    if (zoneCol < 0 || zoneCol >= firstDayCol || zoneCol === nameCol) zoneCol = nameCol >= 1 ? nameCol - 1 : -1;
    var lastZone = '';
    for (var r2 = hi + 1; r2 < rows.length; r2++) {
      var rw = rows[r2];
      if (!rw || !rw.length) continue;
      var zcell = (zoneCol >= 0 && zoneCol < rw.length) ? String(rw[zoneCol] == null ? '' : rw[zoneCol]).trim() : '';
      if (zcell.indexOf('*') === 0 || zcell.indexOf('공지') >= 0) break;
      if (zcell) {
        if (zcell.indexOf('휴직') >= 0) continue;
        lastZone = zcell;
      }
      var name = String((nameCol < rw.length ? rw[nameCol] : '') == null ? '' : (nameCol < rw.length ? rw[nameCol] : '')).trim();
      if (!name || name.indexOf('\n') >= 0 || name === '이름' || name === '성명' || name === '합계' || name === '계') continue;
      if (name.indexOf('합계') >= 0 || (name.indexOf('원티드') >= 0 && name.indexOf('총원') >= 0) || (name.indexOf('신청') >= 0 && name.indexOf('합계') >= 0)) continue;
      var zone = lastZone;
      var notesTxt = (noteCol >= 0 && noteCol < rw.length) ? String(rw[noteCol] == null ? '' : rw[noteCol]).trim() : '';
      var notes = {};
      if (notesTxt) {
        var parts = notesTxt.split(/\s*\/\s*/);
        for (var pi = 0; pi < parts.length; pi++) {
          var pm = /^(\d{1,2})일\s*(.+)$/.exec(parts[pi].trim());
          if (pm) notes[parseInt(pm[1], 10)] = pm[2].trim();
        }
      }
      for (var di = 0; di < daycols.length; di++) {
        var ci3 = daycols[di][0], day = daycols[di][1];
        var raw = (ci3 < rw.length ? String(rw[ci3] == null ? '' : rw[ci3]) : '').trim();
        if (!raw || raw === '/') continue;
        var code = raw.toUpperCase() === 'OFF' ? 'OFF' : raw;
        var dateStr = isoOf(y, mo, day);
        var note = notes[day] || '';
        var reason = '', timeTxt = '';
        if (code === ETC_CODE) {
          var rest = note;
          if (rest.indexOf('기타') === 0) rest = rest.slice(2).trim();
          var tp, rp;
          if (rest.indexOf('·') >= 0) { var ix = rest.indexOf('·'); tp = rest.slice(0, ix); rp = rest.slice(ix + 1); }
          else { tp = rest; rp = ''; }
          tp = tp.trim();
          timeTxt = looksLikeTimeRange(tp) ? tp : '';
          reason = rest.indexOf('·') >= 0 ? rp.trim() : (looksLikeTimeRange(rest) ? '' : rest);
        } else reason = note;
        entries.push({ date: dateStr, zone: zone ? normZone(zone) : '', name: name, code: code, reason: reason, time: timeTxt });
      }
    }
    return { entries: entries, warnings: warnings };
  }
  function parseDetailWanted(rows, target) {
    var ym = targetYm(target); var y = ym[0], mo = ym[1];
    var hi = -1, cols = {};
    for (var r = 0; r < Math.min(20, rows.length); r++) {
      var hdr = (rows[r] || []).map(function (c) { return String(c == null ? '' : c).trim(); });
      var hasDate = hdr.some(function (h) { return h.indexOf('날짜') >= 0; });
      var hasCodeOrName = hdr.some(function (h) { return h.indexOf('코드') >= 0 || h.indexOf('이름') >= 0; });
      if (hasDate && hasCodeOrName) {
        hi = r;
        for (var ci = 0; ci < hdr.length; ci++) {
          var h = hdr[ci];
          if (h.indexOf('날짜') >= 0) { if (cols.date === undefined) cols.date = ci; }
          else if (h.indexOf('구역') >= 0 || h.indexOf('파트') >= 0) { if (cols.zone === undefined) cols.zone = ci; }
          else if (h.indexOf('이름') >= 0 || h.indexOf('성명') >= 0) { if (cols.name === undefined) cols.name = ci; }
          else if (h.indexOf('코드') >= 0) { if (cols.code === undefined) cols.code = ci; }
          else if (h.indexOf('사유') >= 0 || h.indexOf('내용') >= 0 || h.indexOf('메모') >= 0) { if (cols.reason === undefined) cols.reason = ci; }
          else if (h.indexOf('시간') >= 0) { if (cols.time === undefined) cols.time = ci; }
        }
        break;
      }
    }
    if (hi < 0 || cols.date === undefined || cols.name === undefined || cols.code === undefined) return { entries: null, warnings: [] };
    var entries = [], warnings = [];
    for (var r2 = hi + 1; r2 < rows.length; r2++) {
      var row = rows[r2] || [];
      var g = function (key) {
        var ci = cols[key] === undefined ? -1 : cols[key];
        if (ci < 0 || ci >= row.length) return '';
        return String(row[ci] == null ? '' : row[ci]).trim();
      };
      var rawDate = g('date');
      var d = parseDateStr(rawDate);
      var codeRaw = g('code'), name = g('name');
      if (!name && !codeRaw) continue;
      if (!d) continue;
      if (d.slice(0, 7) !== y + '-' + pad2(mo)) continue;
      var code = codeRaw.toUpperCase() === 'OFF' ? 'OFF' : codeRaw;
      entries.push({ date: d, zone: g('zone') ? normZone(g('zone')) : '', name: name, code: code, reason: g('reason'), time: g('time') });
    }
    return { entries: entries, warnings: warnings };
  }
  function parseWantedBytes(filename, u8, target) {
    var name = String(filename || '').toLowerCase();
    var warnings = [];
    if (/\.csv$/.test(name)) {
      var rows = readCsvRows(u8);
      var r = parseMatrixWanted(rows, target);
      return Promise.resolve({ entries: r.entries || [], warnings: warnings.concat(r.warnings || []), source: 'CSV(행렬)' });
    }
    return readXlsxSheets(u8).then(function (sheets) {
      var names = Object.keys(sheets);
      var detailName = null;
      for (var i = 0; i < names.length; i++) if (names[i].indexOf('상세') >= 0) { detailName = names[i]; break; }
      if (detailName) {
        var r1 = parseDetailWanted(sheets[detailName], target);
        if (r1.entries !== null) return { entries: r1.entries, warnings: warnings.concat(r1.warnings || []), source: '엑셀 · ' + detailName };
      }
      var matrixName = null;
      for (var j = 0; j < names.length; j++) if (names[j].indexOf('원티드') >= 0 && names[j].indexOf('상세') < 0) { matrixName = names[j]; break; }
      if (matrixName) {
        var r2 = parseMatrixWanted(sheets[matrixName], target);
        return { entries: r2.entries || [], warnings: warnings.concat(r2.warnings || []), source: '엑셀 · ' + matrixName + ' (행렬)' };
      }
      if (names.length) {
        var r3 = parseMatrixWanted(sheets[names[0]], target);
        return { entries: r3.entries || [], warnings: warnings.concat(r3.warnings || []), source: '엑셀 · ' + names[0] + ' (행렬)' };
      }
      return { entries: [], warnings: ['시트를 읽지 못했어요'], source: '?' };
    });
  }
  function rosterBlockYm(rows, headerIdx, mainCols, wdRow, y, mo, py, pmo) {
    for (var r = 0; r < Math.min(headerIdx, 6); r++) {
      var row = rows[r] || [];
      for (var c = 0; c < row.length; c++) {
        var m = /(\d{4})\s*년\D{0,4}(\d{1,2})\s*월/.exec(String(row[c] == null ? '' : row[c]));
        if (m) {
          var yy = parseInt(m[1], 10), mm = parseInt(m[2], 10);
          if (mm >= 1 && mm <= 12) return [yy, mm];
        }
      }
    }
    var wdmap = { '일': 6, '월': 0, '화': 1, '수': 2, '목': 3, '금': 4, '토': 5 };
    if (wdRow && wdRow.length) {
      var best = null;
      for (var k = -1; k < 3; k++) {
        var yy2 = py, mm2 = pmo + k;
        if (mm2 < 1) { yy2 = yy2 - 1; mm2 = mm2 + 12; }
        else if (mm2 > 12) { yy2 = yy2 + 1; mm2 = mm2 - 12; }
        var ok = 0, tot = 0;
        for (var i = 0; i < mainCols.length; i++) {
          var ci = mainCols[i][0], d = mainCols[i][1];
          var s = String(ci < wdRow.length ? (wdRow[ci] == null ? '' : wdRow[ci]) : '').trim();
          if (wdmap[s] !== undefined) {
            if (d < 1 || d > monthLen(yy2, mm2)) continue;
            tot++;
            var g = new Date(Date.UTC(yy2, mm2 - 1, d)).getUTCDay();
            var wkd = (g + 6) % 7;
            if (wkd === wdmap[s]) ok++;
          }
        }
        if (tot >= Math.max(3, Math.floor(mainCols.length / 2))) {
          var sc = ok / tot;
          if (best === null || sc > best[0]) best = [sc, yy2, mm2];
        }
      }
      if (best && best[0] >= 0.8) return [best[1], best[2]];
    }
    return [py, pmo];
  }
  function parseRosterBytes(filename, u8, target) {
    var ym = targetYm(target); var y = ym[0], mo = ym[1];
    var pym = prevYm(y, mo); var py = pym[0], pmo = pym[1];
    var pRows;
    if (/\.csv$/.test(String(filename || '').toLowerCase())) pRows = Promise.resolve(readCsvRows(u8));
    else pRows = readXlsxSheets(u8).then(function (sheets) { var names = Object.keys(sheets); return names.length ? sheets[names[0]] : []; });
    return pRows.then(function (rows) {
      var warnings = [];
      var headerIdx = -1, bestCols = [], bestHasName = false;
      for (var r = 0; r < Math.min(20, rows.length); r++) {
        var row = rows[r] || [];
        var cols = [];
        for (var ci = 0; ci < row.length; ci++) {
          var p = dayFromHeader(row[ci]);
          if (p) cols.push([ci, p]);
        }
        cols = contiguousDayRun(cols);
        if (cols.length < 5) continue;
        var hasName = false;
        for (var c2 = 0; c2 < row.length; c2++) {
          var s = String(row[c2] == null ? '' : row[c2]);
          if (s.indexOf('이름') >= 0 || s.indexOf('성명') >= 0) { hasName = true; break; }
        }
        if (headerIdx < 0 || (hasName && !bestHasName) || (hasName === bestHasName && cols.length > bestCols.length)) {
          bestCols = cols; headerIdx = r; bestHasName = hasName;
        }
      }
      if (headerIdx < 0) return { ok: false, error: 'no_header', message: '날짜 열(1일~31일)을 찾지 못했어요', members: [], boundary: {}, prevTail: [] };
      var header = rows[headerIdx] || [];
      var firstDayCol = bestCols[0][0];
      var nameCol = -1, zoneCol = -1, empCol = -1;
      for (var h = 0; h < header.length; h++) {
        var hs = String(header[h] == null ? '' : header[h]);
        if (nameCol < 0 && (hs.indexOf('이름') >= 0 || hs.indexOf('성명') >= 0)) nameCol = h;
        if (zoneCol < 0 && (hs.indexOf('구역') >= 0 || hs.indexOf('파트') >= 0)) zoneCol = h;
        if (empCol < 0 && (hs.indexOf('사번') >= 0 || hs.indexOf('직번') >= 0 || hs.indexOf('개인번호') >= 0 || hs.indexOf('사원번호') >= 0)) empCol = h;
      }
      if (nameCol < 0 || nameCol >= firstDayCol) nameCol = Math.max(0, firstDayCol - 1);
      if (zoneCol === nameCol || zoneCol >= firstDayCol) zoneCol = -1;
      if (zoneCol < 0 && firstDayCol >= 2 && nameCol >= 1) zoneCol = nameCol - 1;
      if (empCol >= firstDayCol) empCol = -1;
      var hasPrevTail = false;
      var firstOneIdx = -1;
      for (var i = 0; i < bestCols.length; i++) {
        if (bestCols[i][1][1] >= 26) hasPrevTail = true;
        if (firstOneIdx < 0 && bestCols[i][1][1] === 1) firstOneIdx = i;
      }
      hasPrevTail = hasPrevTail && firstOneIdx > 0;
      var dayColDates = [], seenOne = false, blockYm = null;
      var oneIdx = 0;
      for (var j = 0; j < bestCols.length; j++) if (bestCols[j][1][0] === null && bestCols[j][1][1] === 1) { oneIdx = j; break; }
      var hasNullMonth = bestCols.some(function (x) { return x[1][0] === null; });
      if (hasNullMonth) {
        var mainCols = [];
        for (var k = oneIdx; k < bestCols.length; k++) mainCols.push([bestCols[k][0], bestCols[k][1][1]]);
        var wdRow = headerIdx + 1 < rows.length ? rows[headerIdx + 1] : null;
        blockYm = rosterBlockYm(rows, headerIdx, mainCols, wdRow, y, mo, py, pmo);
      }
      for (var b = 0; b < bestCols.length; b++) {
        var ci3 = bestCols[b][0], pm = bestCols[b][1][0], d = bestCols[b][1][1];
        var yy, m2;
        if (pm !== null) {
          m2 = pm; yy = y;
          if (m2 - mo > 6) yy = y - 1;
          else if (mo - m2 > 6) yy = y + 1;
        } else {
          var by = blockYm ? blockYm[0] : py, bm = blockYm ? blockYm[1] : pmo;
          if (hasPrevTail && !seenOne && d >= 26) { var pmv = prevYm(by, bm); yy = pmv[0]; m2 = pmv[1]; }
          else { if (d === 1) seenOne = true; yy = by; m2 = bm; }
        }
        if (d < 1 || d > monthLen(yy, m2)) continue;
        dayColDates.push([ci3, isoOf(yy, m2, d)]);
      }
      var dataRows = [], lastZone = '';
      for (var r2 = headerIdx + 1; r2 < rows.length; r2++) {
        var rw = rows[r2];
        if (!rw || !rw.length) continue;
        var zcell = (zoneCol >= 0 && zoneCol < rw.length) ? String(rw[zoneCol] == null ? '' : rw[zoneCol]).trim() : '';
        if (zcell.indexOf('*') === 0 || zcell.indexOf('공지') >= 0) break;
        if (zcell) {
          if (zcell.indexOf('휴직') >= 0) continue;
          lastZone = zcell;
        }
        var rawName = String(nameCol < rw.length ? (rw[nameCol] == null ? '' : rw[nameCol]) : '').trim();
        rawName = rawName.replace(/\s+/g, ' ').trim();
        if (!rawName || rawName === '합계' || rawName === '계' || rawName === '이름' || rawName === '성명') continue;
        if (String(nameCol < rw.length ? (rw[nameCol] == null ? '' : rw[nameCol]) : '').indexOf('\n') >= 0 || rawName.indexOf('/') >= 0) continue;
        var rawEmp = (empCol >= 0 && empCol < rw.length) ? String(rw[empCol] == null ? '' : rw[empCol]).trim() : '';
        var codes = {};
        for (var q = 0; q < dayColDates.length; q++) {
          var dci = dayColDates[q][0], dds = dayColDates[q][1];
          codes[dds] = dci < rw.length ? String(rw[dci] == null ? '' : rw[dci]).trim() : '';
        }
        dataRows.push({ name: rawName, zone: normZone(lastZone), empNo: rawEmp, codes: codes });
      }
      if (!dataRows.length) return { ok: false, error: 'no_rows', message: '팀원 행을 찾지 못했어요', members: [], boundary: {}, prevTail: [] };
      var members = [];
      for (var m = 0; m < dataRows.length; m++) members.push({ id: 'm' + (m + 1), zone: dataRows[m].zone, name: dataRows[m].name, empNo: dataRows[m].empNo });
      var prevLast = isoOf(py, pmo, monthLen(py, pmo));
      var boundary = {};
      for (var i2 = 0; i2 < dataRows.length; i2++) {
        var codes2 = dataRows[i2].codes;
        var mid = members[i2].id;
        var lastCode = (prevLast in codes2) ? canonCode(codes2[prevLast]) : 'OFF';
        var nrun = 0, streak = 0;
        var avail = Object.keys(codes2).filter(function (ds) { return ds <= prevLast; }).sort();
        for (var idx = 0; idx < avail.length; idx++) {
          var dsRev = avail[avail.length - 1 - idx];
          var ccode = canonCode(codes2[dsRev] || '');
          if (idx === 0) {
            if (ccode === 'N') nrun = 1;
            if (isPaidWorkForStreak(ccode)) streak = 1;
          } else {
            if (ccode === 'N' && nrun === idx) nrun++;
            if (isPaidWorkForStreak(ccode) && streak === idx) streak++;
          }
        }
        var restAfter = 0;
        if (lastCode !== 'N') {
          var rr = 0;
          for (var x = avail.length - 1; x >= 0; x--) {
            if (isWork(canonCode(codes2[avail[x]] || ''))) break;
            rr++;
          }
          if (rr > 0 && rr < avail.length && canonCode(codes2[avail[avail.length - rr - 1]] || '') === 'N') restAfter = rr;
        }
        var monthStart = isoOf(py, pmo, 1);
        var prevN = 0;
        for (var z2 = 0; z2 < avail.length; z2++) {
          var dds2 = avail[z2];
          if (dds2 >= monthStart && dds2 <= prevLast && canonCode(codes2[dds2] || '') === 'N') prevN++;
        }
        boundary[mid] = { lastCode: lastCode, nRun: nrun, streak: streak, lastDate: prevLast, restAfterN: restAfter, prevN: prevN };
      }
      var ls = lastSunday(py, pmo);
      var tailDates = [];
      for (var dd = ls; dd <= monthLen(py, pmo); dd++) tailDates.push(isoOf(py, pmo, dd));
      var prevTail = [];
      for (var t = 0; t < tailDates.length; t++) {
        var rowCodes = [];
        for (var m2i = 0; m2i < dataRows.length; m2i++) rowCodes.push(canonCode(dataRows[m2i].codes[tailDates[t]] || ''));
        prevTail.push({ date: tailDates[t], codes: rowCodes });
      }
      return {
        ok: true, members: members, boundary: boundary, prevTail: prevTail,
        prevMonth: py + '-' + pad2(pmo), warnings: warnings,
        info: { rows: dataRows.length, dates: dayColDates.length, prevLast: prevLast }
      };
    });
  }

  /*__NEXT__*/
  /* ---------------- Ctx · 원티드 · 고정 편성 ---------------- */
  function payloadPhase(payload) {
    var ph = String(payload.phase || '').trim().toLowerCase();
    var ad = payload.allowDrop;
    var allowDrop = (ad !== undefined && ad !== null) ? !!ad : (ph !== 'draft');
    var isDraft = (ph === 'draft') || (ad === false);
    var isFinal = (ph === 'final');
    var tag = isFinal ? 'final' : (isDraft ? 'draft' : 'legacy');
    return { tag: tag, allowDrop: allowDrop, isDraft: isDraft, isFinal: isFinal };
  }
  function roleOf(m) {
    /* v1.7.14 — 이름 하드코딩 제거: 구역(총괄) + 대표 관리자(owner) 메타 기준.
       · 총괄 + 대표 관리자(owner) → chief (평일 9 · 주말/공휴일 OFF 기본 · 대타 D/E · ☑ N 가능 시 N 지원만 예외)
       · 총괄(대표 아님) → dayevening (D·E·11) · 술기 → fixed9 · 그 외(3교대 등) → zone
       (대표 관리자가 3교대로 옮겨지면 zone 규칙을 그대로 따른다) */
    var z = m.zone;
    if (z === '술기') return 'fixed9';
    if (z === '총괄') return (m.owner === true || m.isOwner === true) ? 'chief' : 'dayevening';
    return 'zone';
  }
  function seniorKey(m) {
    var hd = parseDateStr(m.hireDate);
    return [hd || '9999-12-31', String(m.empNo || '')];
  }
  function cmpKey(a, b) {
    for (var i = 0; i < a.length; i++) {
      var x = a[i], y = b[i];
      if (x === y) continue;
      if (typeof x === 'number' && typeof y === 'number') return x - y;
      var xs = String(x), ys = String(y);
      return xs < ys ? -1 : 1;
    }
    return 0;
  }
  function cmpSen(a, b) { return cmpKey(seniorKey(a), seniorKey(b)); }

  function dayeveningOk(c, m, seq) {
    var ms = c.rules.maxStreak;
    var b = c.boundary[m.id];
    var prev = b.lastCode;
    var run = (prev === 'D' || prev === 'E' || prev === 'N' || prev === 'WORK' || prev === '11' || prev === 'X') ? b.streak : 0;
    for (var d = 0; d < c.N; d++) {
      var ch = seq[d];
      var pc = d === 0 ? prev : seq[d - 1];
      if (pc === 'E' && (ch === 'D' || ch === '11' || ch === 'X')) return false; // E→D · E→11 금지
      if ((pc === '11' || pc === 'X') && ch === 'D') return false; // 11→D 금지
      if (isPaidWorkForStreak(ch)) { run++; if (run > ms) return false; }
      else run = 0;
    }
    var wmax = c.rules.weekMaxHours !== undefined ? c.rules.weekMaxHours : 52;
    for (var w = 0; w < c.nweeks; w++) {
      var wd = 0;
      for (var d2 = 0; d2 < c.N; d2++) if (c.week_of[d2] === w && WORK_CODES[seq[d2]]) wd++;
      if (wd * 8 > wmax) return false;
    }
    return true;
  }

  function fixedSchedule(c, m) {
    var n = c.N, role = m.role, lv = c.leave[m.id];
    var out = []; for (var i0 = 0; i0 < n; i0++) out.push('OFF');
    if (role === 'chief' || role === 'fixed9') {
      for (var d = 0; d < n; d++) {
        if (lv[d]) { out[d] = lv[d]; continue; }
        if (c.is_hol[d]) { out[d] = 'OFF'; continue; }
        if (c.blocked[m.id][d] & c.bit['9']) { out[d] = 'OFF'; continue; }
        out[d] = '9';
      }
      return out;
    }
    var workday = [];
    for (var d2 = 0; d2 < n; d2++) {
      if (lv[d2]) workday[d2] = 'L';
      else if (c.is_hol[d2]) workday[d2] = 'H';
      else workday[d2] = 'W';
    }
    var dBlock = []; for (var i1 = 0; i1 < n; i1++) dBlock.push(null);
    var i = 0;
    while (i < n) {
      if (workday[i] !== 'W') { i++; continue; }
      var j = i;
      while (j < n && workday[j] === 'W') j++;
      var L = j - i;
      /* v1.7.13 — 총괄(dayevening) 은 D·E·11 위주: 블록 안 D… → 11(1일) → E… 순서
         (D→11 · 11→E · 11→OFF 만 가능 — 11→D · E→11 · E→D 금지 규칙 유지. 2일 이하는 기존 D→E) */
      if (L >= 3) {
        var nD11 = Math.floor((L - 1) / 2);
        for (var k0 = i; k0 < j; k0++) {
          var pos11 = k0 - i;
          dBlock[k0] = pos11 < nD11 ? 'D' : (pos11 === nD11 ? '11' : 'E');
        }
      } else {
        var kd = Math.floor((L + 1) / 2);
        for (var k = i; k < j; k++) dBlock[k] = (k - i) < kd ? 'D' : 'E';
      }
      i = j;
    }
    for (var d3 = 0; d3 < n; d3++) {
      if (workday[d3] === 'L') { out[d3] = lv[d3]; continue; }
      if (workday[d3] === 'H') { out[d3] = 'OFF'; continue; }
      var prev = d3 > 0 ? out[d3 - 1] : 'OFF';
      var canD = !(c.blocked[m.id][d3] & c.bit.D);
      var canE = !(c.blocked[m.id][d3] & c.bit.E);
      var canX = !(c.blocked[m.id][d3] & c.bit['11']);
      var want = dBlock[d3] || 'D';
      if (prev === 'E') out[d3] = canE ? 'E' : 'OFF';
      else if (want === 'D' && canD) out[d3] = 'D';
      else if (want === '11' && canX) out[d3] = '11';
      else if (canE) out[d3] = 'E';
      else if (canD) out[d3] = 'D';
      else out[d3] = 'OFF';
    }
    var req = targetWorkdays(c, m.id);
    var cur = 0;
    for (var d4 = 0; d4 < n; d4++) if (out[d4] === 'D' || out[d4] === 'E' || out[d4] === '11') cur++;
    while (cur < req) {
      var best = null;
      for (var d5 = 0; d5 < n; d5++) {
        if (!c.is_hol[d5] || out[d5] !== 'OFF' || c.leave[m.id][d5]) continue;
        var shs = ['D', 'E'];
        for (var si = 0; si < shs.length; si++) {
          var sh = shs[si];
          if (c.blocked[m.id][d5] & c.bit[sh]) continue;
          var trial = out.slice(); trial[d5] = sh;
          if (!dayeveningOk(c, m, trial)) continue;
          var adj = 0;
          if ((d5 > 0 && trial[d5 - 1] === sh) || (d5 + 1 < n && trial[d5 + 1] === sh)) adj = 1;
          var wd = 0;
          for (var qi = 0; qi < n; qi++) if (c.week_of[qi] === c.week_of[d5] && WORK_CODES[trial[qi]]) wd++;
          var key = [-adj, wd, d5, sh === 'D' ? 0 : 1];
          if (best === null || cmpKey(key, best.key) < 0) best = { key: key, d: d5, sh: sh };
        }
      }
      if (best === null) break;
      out[best.d] = best.sh;
      cur++;
    }
    while (cur > req) {
      var pick = null;
      for (var d6 = n - 1; d6 >= 0; d6--) {
        if ((out[d6] !== 'D' && out[d6] !== 'E' && out[d6] !== '11') || c.leave[m.id][d6]) continue;
        var trial2 = out.slice(); trial2[d6] = 'OFF';
        if (dayeveningOk(c, m, trial2)) { pick = d6; break; }
      }
      if (pick === null) break;
      out[pick] = 'OFF';
      cur--;
    }
    return out;
  }

  function normChoiCommits(c, raw, leave) {
    if (!raw) return [];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) raw = [raw];
    if (!Array.isArray(raw)) throw new Error('choiCommitDates 형식이 올바르지 않아요');
    var idxOfDate = {};
    for (var i = 0; i < c.dates.length; i++) idxOfDate[c.dates[i].date] = i;
    var seen = {};
    for (var r = 0; r < raw.length; r++) {
      var it = raw[r], date, zoneRaw, code;
      if (typeof it === 'string') { date = it.trim(); zoneRaw = null; code = 'E'; }
      else if (it && typeof it === 'object') {
        date = String(it.date || '').trim();
        zoneRaw = it.zone;
        code = String(it.code || it.need || 'E').trim().toUpperCase();
      } else throw new Error('choiCommitDates 항목 형식이 올바르지 않아요');
      var di = idxOfDate[date];
      if (di === undefined) throw new Error('최명재 투입일이 대상 월이 아니에요: ' + date);
      if (code !== 'D' && code !== 'E') throw new Error('최명재는 D·E 대타만 가능해요 — N은 절대 금지 (' + date + ' ' + code + ')');
      var zone = zoneRaw ? normZone(zoneRaw) : null;
      if (zone === 'C구역') throw new Error('최명재는 C구역(소아) 대타 절대 제외예요 (' + date + ')');
      if (zone !== null && zone !== 'A구역' && zone !== 'B구역') throw new Error('최명재 대타는 A·B구역만 가능해요 (' + date + ' ' + zone + ')');
      if (seen[di] !== undefined) throw new Error('같은 날짜에 최명재 투입이 두 번 체크됐어요: ' + date);
      seen[di] = { date: date, di: di, zone: zone, code: code };
    }
    var es = [];
    Object.keys(seen).forEach(function (k) { var x = seen[k]; if (x.code === 'E') es.push(x.di); });
    es.sort(function (a, b) { return a - b; });
    for (var e = 0; e < es.length; e++) {
      for (var kk = 1; kk <= 2; kk++) {
        var nd = es[e] + kk;
        if (seen[nd] !== undefined) {
          var lab = c.is_hol[nd] ? (c.dates[nd].dow === 0 || c.dates[nd].dow === 6 ? '주말 OFF' : '공휴일 OFF') : (kk === 1 ? '10A 고정' : '9A 고정');
          throw new Error('최명재 E 대타(' + md(c.dates[es[e]].date) + ') 연계일 ' + md(c.dates[nd].date) + '(' + lab + ')과 최명재 투입일이 겹쳐요 — 연쇄 충돌');
        }
      }
    }
    var out = Object.keys(seen).map(function (k) { return seen[k]; });
    out.sort(function (a, b) { return a.di - b.di; });
    return out;
  }

  function chiefSchedule(c, m) {
    var base = fixedSchedule(c, m);
    var commits = c.choi_commits || [];
    if (m.role !== 'chief' || !commits.length) return base;
    var mid = m.id;
    for (var i = 0; i < commits.length; i++) {
      var cm = commits[i], d = cm.di, code = cm.code;
      base[d] = code;
      if (code === 'E') {
        if (d + 1 < c.N && !c.leave[mid][d + 1]) base[d + 1] = c.is_hol[d + 1] ? 'OFF' : '10';
        if (d + 2 < c.N && !c.leave[mid][d + 2]) base[d + 2] = c.is_hol[d + 2] ? 'OFF' : '9';
      }
    }
    return base;
  }
  function memberFixed(c, m) {
    if (m.role === 'chief') return chiefSchedule(c, m);
    return fixedSchedule(c, m);
  }
  function choiOverrideMap(c, commits) {
    var out = {};
    var chief = c.chief;
    if (!chief || !commits || !commits.length) return out;
    var mid = chief.id;
    for (var i = 0; i < commits.length; i++) {
      var cm = commits[i], d = cm.di;
      out[mid + '|' + c.dates[d].date] = cm.code;
      if (cm.code === 'E') {
        if (d + 1 < c.N) out[mid + '|' + c.dates[d + 1].date] = c.is_hol[d + 1] ? 'OFF' : '10';
        if (d + 2 < c.N) out[mid + '|' + c.dates[d + 2].date] = c.is_hol[d + 2] ? 'OFF' : '9';
      }
    }
    return out;
  }
  /* v1.7.14 — N 먼저 배정(나이트는 무조건 배정): helper N 사전 배정 계획을 buildCtx 에서 만든다 */
  function buildHelperNightPlan(c) {
    var zoneDays = {};   /* z -> { di: helperId } */
    var byHelper = {};   /* helperId -> { di: zone } */
    var list = [];       /* { helperId, di, zone, fromCode } */
    ZONES_MAIN.forEach(function (z) { zoneDays[z] = {}; });
    var empty = { zoneDays: zoneDays, byHelper: byHelper, list: list };
    if (!c.n_helpers || !c.n_helpers.length) return empty;
    var nMaxRun = (c.rules && c.rules.nMax) ? (parseInt(c.rules.nMax, 10) || 3) : 3;
    var capN = (c.rules && c.rules.nMaxMonth !== undefined) ? parseInt(c.rules.nMaxMonth, 10) : 8;
    if (!(capN > 0)) return empty;
    var targets = {}, needTotal = 0;
    ['A구역', 'B구역'].forEach(function (z) {
      var mems = c.zones[z] || [];
      if (!mems.length) return;
      var elig = 0;
      for (var i = 0; i < mems.length; i++) if (mems[i].canNight !== false) elig++;
      var need = Math.max(0, c.N - elig * capN);
      if (need > 0) { targets[z] = need; needTotal += need; }
    });
    if (!needTotal) return empty;
    var hgrid = {}, hCount = {}, hBase = {};
    c.n_helpers.forEach(function (h) {
      var fixed = memberFixed(c, h);
      hBase[h.id] = fixed.slice();
      hgrid[h.id] = fixed.slice();
      hCount[h.id] = 0;
      byHelper[h.id] = {};
    });
    var filled = {};
    Object.keys(targets).forEach(function (z) { filled[z] = 0; });
    function blockOk(h, st, len, z) {
      if (hCount[h.id] + len > capN) return false;
      for (var k = st; k < st + len; k++) {
        var ds = c.dates[k].date;
        if (c.leave[h.id][k]) return false;
        if (hgrid[h.id][k] === 'N') return false;
        if (c.etc[h.id][k] && (c.blocked[h.id][k] & 4)) return false;
        /* M4 — 대표 대타(choiCommitDates) 지정일·연계일은 절대 덮어쓰지 않는다 */
        if (c.choi_ov && c.choi_ov[h.id + '|' + ds] !== undefined) return false;
        if (zoneDays[z][k] !== undefined) return false;
      }
      var trial = hgrid[h.id].slice();
      for (var k2 = st; k2 < st + len; k2++) trial[k2] = 'N';
      if (quickMemberHard(c, h, trial).length) return false;
      var prevC = st === 0 ? c.boundary[h.id].lastCode : hgrid[h.id][st - 1];
      if (prevC && isWork(prevC) && prevC !== 'N') { var rm = restMinutes(c, prevC, 'N'); if (rm !== null && rm < 660) return false; }
      var nextC = st + len < c.N ? hgrid[h.id][st + len] : null;
      if (nextC && nextC !== 'N' && isWork(nextC)) { var rm2 = restMinutes(c, 'N', nextC); if (rm2 !== null && rm2 < 660) return false; }
      return true;
    }
    function addBlock(h, st, len, z) {
      for (var k = st; k < st + len; k++) {
        list.push({ helperId: h.id, di: k, zone: z, fromCode: hBase[h.id][k] });
        hgrid[h.id][k] = 'N';
        zoneDays[z][k] = h.id;
        byHelper[h.id][k] = z;
      }
      hCount[h.id] += len; filled[z] += len;
    }
    function tryAddOne(z) {
      if (filled[z] >= targets[z]) return false;
      for (var hi = 0; hi < c.n_helpers.length; hi++) {
        var h = c.n_helpers[hi];
        if (hCount[h.id] >= capN) continue;
        var maxLen = Math.min(nMaxRun, capN - hCount[h.id], targets[z] - filled[z]);
        for (var len = maxLen; len >= 1; len--) {
          for (var st = 0; st + len <= c.N; st++) {
            if (!blockOk(h, st, len, z)) continue;
            addBlock(h, st, len, z);
            return true;
          }
        }
      }
      return false;
    }
    var guard = 0;
    while (guard < 64) {
      guard++;
      var added = false;
      for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
        var z = ZONES_MAIN[zi];
        if (targets[z] === undefined || filled[z] >= targets[z]) continue;
        if (tryAddOne(z)) added = true;
      }
      if (!added) break;
    }
    return { zoneDays: zoneDays, byHelper: byHelper, list: list };
  }
  /* v1.7.14 — helper N 사전 계획을 고정 행(비구역) 격자에 반영 · support 항목 생성 */
  function applyHelperPlanToGrid(c, grid) {
    var hp = c.helper_plan;
    if (!hp || !hp.list || !hp.list.length) return;
    for (var i = 0; i < hp.list.length; i++) {
      var it = hp.list[i];
      if (grid[it.helperId] && !c.leave[it.helperId][it.di]) grid[it.helperId][it.di] = 'N';
    }
  }
  function helperPlanSupport(c, grid, support) {
    var hp = c.helper_plan;
    if (!hp || !hp.list || !hp.list.length) return support;
    if (!support || typeof support !== 'object') support = {};
    var mmap = {};
    c.members.forEach(function (m) { mmap[m.id] = m; });
    for (var i = 0; i < hp.list.length; i++) {
      var it = hp.list[i];
      var h = mmap[it.helperId];
      if (!h) continue;
      var ddate = c.dates[it.di].date, key = h.id + '|' + ddate;
      if (support[key]) continue;
      if (!grid[h.id] || grid[h.id][it.di] !== 'N') continue;
      var basis = '☑ N 가능 체크(' + h.zone + ')';
      support[key] = { key: key, memberId: h.id, name: h.name, fromZone: h.zone, fromCode: it.fromCode || '', toZone: it.zone, toShift: 'N',
        zone: it.zone, date: ddate, wd: c.dates[it.di].wd, hireDate: h.hireDate || '', basis: basis, source: 'nightsupport',
        message: 'N 지원: ' + h.zone + (it.fromCode ? ' ' + it.fromCode : '') + ' → ' + it.zone + ' N 결원 커버 · ' + h.name + ' (' + basis + ')',
        tip: 'N 지원: ' + h.zone + (it.fromCode ? ' ' + it.fromCode : '') + ' → ' + it.zone + ' ' + c.dates[it.di].wd + ' N 결원 커버 · ' + h.name + ' (' + basis + ')' };
    }
    return support;
  }
  function choiStreakViolation(c, chief, commits, extra) {
    var mid = chief.id;
    var base = fixedSchedule(c, chief);
    var lst = (commits || []).slice();
    if (extra !== undefined && extra !== null) lst = lst.concat([extra]);
    for (var i = 0; i < lst.length; i++) {
      var cm = lst[i], d = cm.di, code = cm.code;
      base[d] = code;
      if (code === 'E') {
        if (d + 1 < c.N && !c.leave[mid][d + 1]) base[d + 1] = c.is_hol[d + 1] ? 'OFF' : '10';
        if (d + 2 < c.N && !c.leave[mid][d + 2]) base[d + 2] = c.is_hol[d + 2] ? 'OFF' : '9';
      }
    }
    var b = c.boundary[mid] || {};
    var run = (b.lastCode === 'D' || b.lastCode === 'E' || b.lastCode === 'N' || b.lastCode === 'WORK' || b.lastCode === '11' || b.lastCode === 'X') ? (b.streak || 0) : 0;
    var maxStreak = parseInt(c.rules.maxStreak !== undefined ? c.rules.maxStreak : 5, 10);
    var start = 0 - run;
    for (var d2 = 0; d2 < c.N; d2++) {
      if (isPaidWorkForStreak(base[d2])) {
        if (run === 0) start = d2;
        run++;
        if (run > maxStreak) return [d2 + 1, run, start];
      } else run = 0;
    }
    return null;
  }
  function chiefBlankReasons(c, date, zone, need) {
    var chief = c.chief, cid = chief ? chief.id : null;
    var dsToDi = {};
    for (var i = 0; i < c.dates.length; i++) dsToDi[c.dates[i].date] = i;
    var commits = {};
    var cc = c.choi_commits || [];
    for (var j = 0; j < cc.length; j++) commits[cc[j].di] = cc[j];
    var eDi = Object.keys(commits).map(function (k) { return parseInt(k, 10); }).filter(function (di) { return commits[di].code === 'E'; }).sort(function (a, b) { return a - b; });
    var linked = {};
    for (var k = 0; k < eDi.length; k++) {
      var e = eDi[k];
      if (e + 1 < c.N && linked[e + 1] === undefined) linked[e + 1] = [e, 1];
      if (e + 2 < c.N && linked[e + 2] === undefined) linked[e + 2] = [e, 2];
    }
    var di = dsToDi[date];
    var reasons = [];
    if (!chief || cid === null) reasons.push('최명재 명단 없음');
    else if (zone === 'C구역') reasons.push('C구역(소아) — 최명재 대타 절대 제외');
    else if (zone !== 'A구역' && zone !== 'B구역') reasons.push('최명재 대타 대상 구역 아님 (A·B구역만)');
    else if (need !== 'D' && need !== 'E') reasons.push('N — 최명재 N 대타 불가');
    if (chief && cid && di !== undefined && !reasons.length) {
      if (c.leave[cid][di]) reasons.push('최명재 원티드(' + c.leave[cid][di] + ') 있는 날');
      if (linked[di] !== undefined) {
        var eSrc = linked[di][0], kk = linked[di][1];
        if (c.is_hol[di]) reasons.push('최명재 E 대타(' + md(c.dates[eSrc].date) + ') 연계일 — ' + (c.dates[di].dow === 0 || c.dates[di].dow === 6 ? '주말' : '공휴일') + ' OFF');
        else reasons.push('최명재 E 대타(' + md(c.dates[eSrc].date) + ') 연계일 — ' + (kk === 1 ? '10A' : '9A') + ' 고정');
      }
      if (need === 'E') {
        if (commits[di + 1] !== undefined) reasons.push('다음 날(' + md(c.dates[di + 1].date) + ') 최명재 투입과 충돌 — E→11시간 휴식·연계');
        if (commits[di + 2] !== undefined) reasons.push('2일 뒤(' + md(c.dates[di + 2].date) + ') 최명재 투입과 연계 충돌 — 9A 고정');
        if (di + 1 < c.N && !c.is_hol[di + 1] && c.leave[cid][di + 1]) reasons.push('다음 날 최명재 원티드(' + c.leave[cid][di + 1] + ') — 10A 연계 불가');
      }
      if (commits[di] !== undefined) reasons.push('이미 최명재 투입 확정');
      if (!reasons.length) {
        var sv = choiStreakViolation(c, chief, Object.keys(commits).map(function (k2) { return commits[k2]; }), { di: di, code: need });
        if (sv !== null) reasons.push('최명재 연속 ' + sv[1] + '일 근무 초과 (최대 ' + (c.rules.maxStreak !== undefined ? c.rules.maxStreak : 5) + '일 · ' + md(c.dates[sv[0] - 1].date) + '까지)');
      }
    }
    return reasons;
  }
  function collectBlanks(c, hard, pending, cover) {
    var out = [], seen = {};
    function add(date, zone, need, kind, extra) {
      var key = date + '|' + zone + '|' + need;
      if (seen[key]) return;
      seen[key] = 1;
      var reasons = chiefBlankReasons(c, date, zone, need);
      var status = 'shortage';
      if (kind === 'chief_candidate') status = 'chief_candidate';
      else if (kind === 'e_cover') status = ((extra && extra.coverStatus) === 'covered') ? 'e_split_covered' : 'e_needs';
      var item = { date: date, zone: zone, need: need, kind: kind, status: status, chiefEligible: !reasons.length, chiefReason: reasons.join(' · ') };
      if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) item[k] = extra[k];
      out.push(item);
    }
    for (var i = 0; i < (hard || []).length; i++) {
      var h = hard[i];
      if (h.type === '인원미달') add(h.date, h.zone, h.need, 'shortage');
    }
    for (var j = 0; j < (pending || []).length; j++) {
      var p = pending[j];
      if (p.type === 'chief_candidate') add(p.date, p.zone, p.need, 'chief_candidate');
    }
    for (var k2 = 0; k2 < (cover || []).length; k2++) {
      var cv = cover[k2];
      if (cv.type === 'e_split' || cv.type === 'e_needs') add(cv.date, cv.zone, 'E', 'e_cover', { coverStatus: cv.status, dName: cv.dName || '', nName: cv.nName || '' });
    }
    var zorder = {}; for (var zi = 0; zi < ZONES_MAIN.length; zi++) zorder[ZONES_MAIN[zi]] = zi;
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      var za = zorder[a.zone] !== undefined ? zorder[a.zone] : 9, zb = zorder[b.zone] !== undefined ? zorder[b.zone] : 9;
      if (za !== zb) return za - zb;
      var na = 'DEN'.indexOf(a.need) >= 0 ? 'DEN'.indexOf(a.need) : 9;
      var nb = 'DEN'.indexOf(b.need) >= 0 ? 'DEN'.indexOf(b.need) : 9;
      return na - nb;
    });
    return out;
  }

  var WANTED_P1 = { '기타': 1, '교육': 1, '응보': 1, '방보': 1, '연수': 1, '훈련': 1, '무급훈련': 1, '방훈': 1, '민방위': 1, '학회': 1 };
  var WANTED_P2 = { '연차': 1, '출장': 1, '예비군': 1 };
  var WANTED_PX = { '돌봄': 1, '무급돌봄': 1, '병가': 1, '병가OFF': 1, '청가': 1, '결근': 1 };
  function wantedClass(code) {
    var cc = String(code == null ? '' : code).trim();
    if (WANTED_PX[cc]) return { label: '담당자 조정 필요', dropRank: 99 };
    if (cc === 'OFF') return { label: '3순위 일반 OFF 원티드', dropRank: -1 };
    if (WANTED_P1[cc]) return { label: '1순위 회의·교육·훈련', dropRank: 2 };
    if (WANTED_P2[cc]) return { label: '2순위 근태 1순위', dropRank: 1 };
    return { label: '2순위 근태 2순위', dropRank: 0 };
  }
  function wantedEntryAt(c, m, d) {
    var mid = m.id;
    if (c.leave[mid][d]) return { code: c.leave[mid][d], reason: '', time: '', kind: 'leave' };
    var e = c.etc[mid][d];
    if (e) {
      var bm = c.blocked[mid][d];
      if ((bm & 1) && (bm & 2) && (bm & 4)) return { code: ETC_CODE, reason: e.text || '', time: e.timeText || '', kind: 'etc' };
    }
    return null;
  }
  function collectManagerAdjust(c) {
    var out = [], seen = {};
    for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
      var z = ZONES_MAIN[zi];
      var mems = c.zones[z] || [];
      for (var mi = 0; mi < mems.length; mi++) {
        var m = mems[mi];
        for (var d = 0; d < c.N; d++) {
          var info = wantedEntryAt(c, m, d);
          if (!info) continue;
          if (wantedClass(info.code).dropRank >= 99) {
            var k = m.id + '|' + d;
            if (seen[k]) continue;
            seen[k] = 1;
            out.push({ date: c.dates[d].date, memberId: m.id, name: m.name, zone: z, code: info.code, reason: info.reason || '',
              message: '담당자 조정 필요: ' + m.name + ' · ' + md(c.dates[d].date) + ' ' + c.dates[d].wd + ' ' + info.code });
          }
        }
      }
    }
    return out;
  }
  function wantedDropCandidates(c, zone) {
    var zones = zone ? [zone] : ZONES_MAIN;
    var out = [];
    for (var zi = 0; zi < zones.length; zi++) {
      var z = zones[zi];
      var mems = c.zones[z] || [];
      for (var mi = 0; mi < mems.length; mi++) {
        var m = mems[mi];
        for (var d = 0; d < c.N; d++) {
          var info = wantedEntryAt(c, m, d);
          if (!info) continue;
          var cls = wantedClass(info.code);
          if (cls.dropRank >= 2) continue; // 1순위(연수·회의·교육·훈련)와 담당자 조정(99)은 자동 배제하지 않는다
          var sc = parseInt(m.attendanceCount || 0, 10) + parseInt(m.swapReqCount || 0, 10);
          out.push({ dropRank: cls.dropRank, negsc: -sc, date: c.dates[d].date, nm: normName(m.name), zone: z, m: m, d: d, info: info, cls: cls, sc: sc });
        }
      }
    }
    out.sort(function (a, b) {
      if (a.dropRank !== b.dropRank) return a.dropRank - b.dropRank;
      if (a.negsc !== b.negsc) return a.negsc - b.negsc;
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return a.nm < b.nm ? -1 : (a.nm > b.nm ? 1 : 0);
    });
    return out;
  }
  function dropWantedEntry(c, m, d, info, cls, why, cause) {
    var mid = m.id;
    if (info.kind === 'leave') { c.leave[mid][d] = null; c.etc[mid][d] = null; }
    else { c.etc[mid][d] = null; }
    var ac = parseInt(m.attendanceCount || 0, 10);
    var sc = parseInt(m.swapReqCount || 0, 10);
    var rec = {
      date: c.dates[d].date, memberId: mid, name: m.name, zone: m.zone,
      code: info.code, reason: info.reason || '', time: info.time || '',
      priority: cls.label, attendanceCount: ac, swapReqCount: sc, score: ac + sc, why: why,
      causeDate: String((cause || {}).date || ''), causeNeed: String((cause || {}).need || ''),
      message: '미반영: ' + m.name + ' · ' + md(c.dates[d].date) + ' ' + c.dates[d].wd + ' ' + info.code
        + (info.reason ? ' (' + info.reason + ')' : '')
        + ' — ' + cls.label + ' · ' + why + ' · 근태 ' + ac + '+교환 ' + sc + '=' + (ac + sc)
    };
    c.dropped.push(rec);
    return rec;
  }
  function wantedMet(c, grid, mid, d, w) {
    var seq = grid[mid] || [];
    var cell = d < seq.length ? seq[d] : 'OFF';
    if (w.kind === 'etc') {
      var e = w.etc || {};
      return !(isWork(cell) && c.conflict(cell, e));
    }
    return canonCode(cell) === canonCode(w.code);
  }
  function wantedSameAsCell(grid, mid, d, w) {
    if (!w) return false;
    if (w.kind === 'etc' || String(w.code || '').trim() === ETC_CODE) return false;
    var seq = grid[mid] || [];
    var cell = d < seq.length ? seq[d] : 'OFF';
    return canonCode(cell) === canonCode(w.code);
  }
  function collectDropped(c, grid, overrides) {
    if (overrides === undefined || overrides === null) overrides = c.overrides || {};
    var explicit = {};
    var dropped0 = c.dropped || [];
    for (var i = 0; i < dropped0.length; i++) {
      var x = dropped0[i];
      var k = x.memberId + '|' + x.date;
      if (explicit[k] === undefined) explicit[k] = x;
    }
    var wantedAll = c.wanted_all || {};
    var out = [];
    for (var mi = 0; mi < c.members.length; mi++) {
      var m = c.members[mi], mid = m.id;
      var wa = wantedAll[mid] || [];
      for (var d = 0; d < c.N; d++) {
        var w = d < wa.length ? wa[d] : null;
        if (!w) continue;
        var date = c.dates[d].date;
        if (wantedSameAsCell(grid, mid, d, w)) continue;
        var met = wantedMet(c, grid, mid, d, w);
        var rec = explicit[mid + '|' + date];
        var ov = overrides[mid + '|' + date];
        if (rec !== undefined) {
          if (ov !== undefined && met) continue;
          out.push(rec);
          continue;
        }
        if (met) continue;
        var cls = wantedClass(w.code);
        var ac = parseInt(m.attendanceCount || 0, 10);
        var sc = parseInt(m.swapReqCount || 0, 10);
        var seq = grid[mid] || [];
        var cell = d < seq.length ? seq[d] : 'OFF';
        var why;
        if (w.kind === 'etc') why = w.time ? ('기타 ' + w.time + ' 시간대에 ' + cell + ' 근무 충돌 (수동 편집)') : ('수동 편집으로 기타 반영 불가 (' + cell + ')');
        else why = '수동 편집으로 ' + w.code + ' 미반영 (실제 ' + cell + ')';
        out.push({
          date: date, memberId: mid, name: m.name, zone: m.zone,
          code: w.code, reason: w.reason || '', time: w.time || '',
          priority: cls.label, attendanceCount: ac, swapReqCount: sc, score: ac + sc,
          why: why, manual: true,
          message: '미반영: ' + m.name + ' · ' + md(date) + ' ' + c.dates[d].wd + ' ' + w.code
            + (w.reason ? ' (' + w.reason + ')' : '')
            + ' — ' + cls.label + ' · ' + why + ' · 근태 ' + ac + '+교환 ' + sc + '=' + (ac + sc)
        });
      }
    }
    return out;
  }
  function applyDroppedWhy(c, dropped, blanks) {
    var zblank = {};
    for (var i = 0; i < (blanks || []).length; i++) {
      var b = blanks[i];
      if (ZONES_MAIN.indexOf(b.zone) >= 0 && b.date) { if (!zblank[b.zone]) zblank[b.zone] = []; zblank[b.zone].push(b); }
    }
    var didx = {};
    for (var j = 0; j < c.dates.length; j++) didx[c.dates[j].date] = j;
    for (var r = 0; r < (dropped || []).length; r++) {
      var rec = dropped[r];
      var zone = rec.zone;
      var pool = zblank[zone] || [];
      if (pool.length) {
        var un = pool.filter(function (b2) { return b2.status === 'shortage' || b2.status === 'e_needs'; });
        pool = un.length ? un : pool;
        var ref = didx[rec.causeDate];
        if (ref === undefined) ref = didx[rec.date] !== undefined ? didx[rec.date] : 0;
        var g = pool[0];
        for (var pi = 1; pi < pool.length; pi++) {
          var bd = pool[pi];
          var d1 = Math.abs((didx[bd.date] !== undefined ? didx[bd.date] : 0) - ref);
          var d0 = Math.abs((didx[g.date] !== undefined ? didx[g.date] : 0) - ref);
          if (d1 < d0 || (d1 === d0 && bd.date < g.date)) g = bd;
        }
        rec.causeDate = g.date;
        rec.causeNeed = g.need || 'E';
      }
      var cd = rec.causeDate || '';
      if (!cd) continue;
      rec.why = zone + ' ' + md(cd) + ' ' + (rec.causeNeed || 'E') + ' 미달 · 대체/분할 커버 불가';
      var msg = rec.message || '';
      var sep = msg.indexOf(' — ');
      if (sep >= 0) {
        var head = msg.slice(0, sep);
        rec.message = head + ' — ' + (rec.priority || '') + ' · ' + rec.why + ' · 근태 ' + (rec.attendanceCount || 0) + '+교환 ' + (rec.swapReqCount || 0) + '=' + (rec.score || 0);
      }
    }
  }
  function collectWantedApplied(c, grid, dropped) {
    var dropKeys = {};
    for (var i = 0; i < (dropped || []).length; i++) dropKeys[dropped[i].memberId + '|' + dropped[i].date] = 1;
    var wantedAll = c.wanted_all || {};
    var out = [];
    for (var mi = 0; mi < c.members.length; mi++) {
      var m = c.members[mi], mid = m.id;
      var wa = wantedAll[mid] || [];
      for (var d = 0; d < c.N; d++) {
        var w = d < wa.length ? wa[d] : null;
        if (!w) continue;
        var date = c.dates[d].date;
        if (dropKeys[mid + '|' + date]) continue;
        if (!wantedMet(c, grid, mid, d, w)) continue;
        var seq = grid[mid] || [];
        out.push({ date: date, memberId: mid, name: m.name, zone: m.zone, code: w.code, kind: w.kind,
          reason: w.reason || '', time: w.time || '', cell: d < seq.length ? seq[d] : 'OFF' });
      }
    }
    return out;
  }

  function buildCtx(payload) {
    var target = String(payload.target || '').trim();
    var ym = targetYm(target);
    if (!ym) throw new Error('대상 월 형식(YYYY-MM)이 올바르지 않아요');
    var y = ym[0], mo = ym[1];
    var rules = JSON.parse(JSON.stringify(DEFAULT_RULES));
    var rx = payload.rules || {};
    ['minD', 'minE', 'minN', 'maxStreak', 'nMin', 'nMax', 'nMaxMonth', 'weekDays', 'weekHours', 'weekMaxHours'].forEach(function (k) {
      if (rx[k] !== undefined && rx[k] !== null) { var v = parseInt(rx[k], 10); if (!isNaN(v)) rules[k] = v; }
    });
    if (Array.isArray(rx.dayPriority) && rx.dayPriority.length) rules.dayPriority = rx.dayPriority.map(String);
    if (Array.isArray(rx.holidays)) rules.holidays = rx.holidays.map(String);
    if (rx.shiftTimes && typeof rx.shiftTimes === 'object') {
      var st = JSON.parse(JSON.stringify(DEFAULT_RULES.shiftTimes));
      Object.keys(rx.shiftTimes).forEach(function (k) {
        var v = rx.shiftTimes[k];
        if (Array.isArray(v) && v.length === 2) st[String(k)] = [String(v[0]), String(v[1])];
      });
      rules.shiftTimes = st;
    }
    var holSet = {};
    rules.holidays.forEach(function (h) { if (/^\d{4}-\d{2}-\d{2}$/.test(h)) holSet[h] = 1; });

    var c = {};
    c.target = target; c.y = y; c.mo = mo; c.rules = rules;
    c.first = isoOf(y, mo, 1);
    var n = monthLen(y, mo);
    var dates = [];
    for (var i = 0; i < n; i++) {
      var d = i + 1;
      var ds = isoOf(y, mo, d);
      var g = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); // 0=Sun..6=Sat
      var wk = (g + 6) % 7; // Mon=0
      var holiday = !!holSet[ds];
      dates.push({ date: ds, day: d, dow: g, wd: WEEKDAYS_KO[g], holiday: holiday, holName: holiday ? (KR_HOLIDAYS[ds] || '') : '' });
    }
    c.dates = dates; c.N = n;
    c.is_hol = dates.map(function (dt) { return dt.dow === 0 || dt.dow === 6 || dt.holiday; });
    c.hol_days = c.is_hol.filter(Boolean).length;
    c.stdDays = 0;
    for (var si = 0; si < n; si++) if (!c.is_hol[si]) c.stdDays++;
    c.stdHours = c.stdDays * 8;
    c.targetOff = c.hol_days;
    var firstDowMon = (dates[0].dow - 1 + 7) % 7; // Sun(0)->6, Mon(1)->0
    c.week_of = [];
    for (var wi = 0; wi < n; wi++) c.week_of.push(Math.floor((firstDowMon + wi) / 7));
    c.nweeks = n ? Math.max.apply(null, c.week_of) + 1 : 0;

    var members = [];
    var pin = payload.members || [];
    for (var mi = 0; mi < pin.length; mi++) {
      var mm = pin[mi];
      var mem = {
        id: String(mm.id || ('m' + (mi + 1))),
        zone: normZone(mm.zone || ''),
        name: String(mm.name || '').trim(),
        empNo: String(mm.empNo || '').trim(),
        hireDate: String(mm.hireDate || '').trim(),
        rank: String(mm.rank || '').trim(),
        owner: (mm.owner === true || mm.isOwner === true),   /* v1.7.14 — 대표 관리자(owner) 메타 (이름 대신 roleOf 판정) */
        sonaOk: !!mm.sonaOk,
        aOk: !!mm.aOk,   /* v1.7.7 — A구역 가능 체크값 */
        memo: String(mm.memo || '').trim(),
        attendanceCount: parseInt(mm.attendanceCount || 0, 10) || 0,
        swapReqCount: parseInt(mm.swapReqCount || 0, 10) || 0
      };
      mem.role = roleOf(mem);
      /* v1.7.13 — ☑ N 가능(canNight): 명시값(true/false)이 최우선.
         값이 없으면(기존 데이터 · undefined/null) 역할 기본값 — 3교대(zone) true · 총괄·술기·chief false (기존 N=0 유지) */
      if (mm.canNight === true) mem.canNight = true;
      else if (mm.canNight === false) mem.canNight = false;
      else mem.canNight = (mem.role === 'zone');
      mem.nLift = (mem.role !== 'zone' && mem.canNight === true);   /* v1.7.13 — 총괄·술기·chief 도 ☑ N 가능 체크 시 N 배정 대상 */
      members.push(mem);
    }
    c.members = members;
    c.n_helpers = members.filter(function (mh) { return mh.role !== 'zone' && mh.canNight === true; });   /* v1.7.13 — N 지원 후보(총괄·술기·chief · 명시 체크) */
    c.mid = {}; c.norm_map = {};
    members.forEach(function (m) { c.mid[m.id] = m; c.norm_map[normName(m.name)] = m; });
    c.chief = null;
    for (var ci = 0; ci < members.length; ci++) if (members[ci].role === 'chief') { c.chief = members[ci]; break; }
    c.zones = {};
    ZONES_MAIN.forEach(function (z) { c.zones[z] = members.filter(function (m) { return m.zone === z; }); });
    var leave = {}, etc = {}, wantedAll = {};
    members.forEach(function (m) {
      leave[m.id] = new Array(n).fill(null);
      etc[m.id] = new Array(n).fill(null);
      wantedAll[m.id] = new Array(n).fill(null);
    });
    var idxOfDate = {};
    dates.forEach(function (dt, ix) { idxOfDate[dt.date] = ix; });
    var unmatched = [];
    var wantedIn = payload.wanted || [];
    for (var w = 0; w < wantedIn.length; w++) {
      var ww = wantedIn[w];
      var m2 = c.norm_map[normName(ww.name)];
      if (!m2) { unmatched.push(ww); continue; }
      var di = idxOfDate[String(ww.date || '').trim()];
      if (di === undefined) continue;
      var code = String(ww.code || '').trim();
      if (code.toUpperCase() === 'OFF') code = 'OFF';
      var reasonTxt = String(ww.reason || '').trim();
      var timeTxt = String(ww.time || '').trim();
      if (code === ETC_CODE) {
        var tr = parseTimeRange(timeTxt);
        var einfo = { hasTime: tr !== null, start: tr ? tr[0] : null, end: tr ? tr[1] : null, text: reasonTxt, timeText: timeTxt };
        leave[m2.id][di] = null;
        etc[m2.id][di] = einfo;
        wantedAll[m2.id][di] = { code: ETC_CODE, kind: 'etc', reason: reasonTxt, time: timeTxt, etc: einfo };
      } else {
        leave[m2.id][di] = code;
        etc[m2.id][di] = null;
        wantedAll[m2.id][di] = { code: code, kind: 'leave', reason: reasonTxt, time: timeTxt };
      }
    }
    c.leave = leave; c.etc = etc; c.wanted_all = wantedAll;
    c.unmatched_wanted = unmatched;

    var braw = payload.boundary || {};
    var boundary = {};
    members.forEach(function (m3) {
      var b = braw[m3.id] || {};
      var lc = canonCode(b.lastCode || 'OFF');
      if (lc === 'X') lc = '11';
      boundary[m3.id] = {
        /* v1.7.17 — 리오프('리오')는 N 뒤 1일 휴식 인정 → 무급 비근무와 같이 'NONWORK' · 유급휴가만 'WORK'
           (리오는 STREAK_EXCLUDED_CODES 에 있어 isPaidWorkForStreak('리오')=false) */
        lastCode: (lc === 'D' || lc === 'E' || lc === 'N' || lc === '11' || lc === 'OFF') ? lc : (isPaidWorkForStreak(lc) ? 'WORK' : 'NONWORK'),
        nRun: parseInt(b.nRun || 0, 10) || 0,
        streak: parseInt(b.streak || 0, 10) || 0,
        restAfterN: parseInt(b.restAfterN || 0, 10) || 0,
        lastDate: String(b.lastDate || ''),
        prevN: (b.prevN !== undefined && b.prevN !== null) ? parseInt(b.prevN, 10) : null
      };
    });
    c.boundary = boundary;
    c.prevN = {};
    members.forEach(function (m4) { c.prevN[m4.id] = boundary[m4.id].prevN; });

    var bit = { D: 1, E: 2, N: 4, '11': 8, '9': 16 };
    var sival = {};
    ['D', 'E', 'N', '9', '11'].forEach(function (cd) {
      var st = (rules.shiftTimes && rules.shiftTimes[cd]) || DEFAULT_RULES.shiftTimes[cd];
      var a = parseHm(st[0]), b = parseHm(st[1]);
      if (a === null || b === null) { a = parseHm(DEFAULT_RULES.shiftTimes[cd][0]); b = parseHm(DEFAULT_RULES.shiftTimes[cd][1]); }
      if (b <= a) b += 1440;
      sival[cd] = [a, b];
    });
    c.sival = sival;
    c.conflict = function (code2, e) {
      if (!e) return false;
      if (!e.hasTime) return true;
      var a = e.start, b = e.end, sa = sival[code2][0], sb = sival[code2][1];
      return a < sb && sa < b;
    };
    c.bit = bit;
    var blocked = {};
    members.forEach(function (m5) {
      blocked[m5.id] = new Array(n).fill(0);
      for (var d2 = 0; d2 < n; d2++) {
        var e2 = etc[m5.id][d2];
        if (!e2) continue;
        var mask = 0;
        Object.keys(bit).forEach(function (cd2) { if (c.conflict(cd2, e2)) mask |= bit[cd2]; });
        blocked[m5.id][d2] = mask;
      }
    });
    c.blocked = blocked;
    /* v1.7.7 — 날짜 자동 판정(경력 1년·2년) 대신 승인·명단 [상세] 체크값만 기준으로 판단한다.
       C구역(소아) 지원 = sonaOk === true · A구역 지원 = aOk === true */
    c.c_ok = function (m6, dt) { return m6.sonaOk === true; };
    c.a_ok = function (m7, dt) { return m7.aOk === true; };
    c.is_peds_ok = function (m8, dt) { return c.c_ok(m8, dt) === true; };
    c.is_a_ok = function (m9, dt) { return c.a_ok(m9, dt) === true; };
    c.dropped = [];
    c.manager_adjust = collectManagerAdjust(c);
    var ph = payloadPhase(payload);
    c.phase = ph.tag; c.allow_drop = ph.allowDrop; c.is_draft = ph.isDraft; c.is_final = ph.isFinal;
    c.choi_commits = normChoiCommits(c, payload.choiCommitDates, leave);
    c.choi_commit_by_di = {};
    c.choi_commits.forEach(function (x) { c.choi_commit_by_di[x.di] = x; });
    c.choi_ov = choiOverrideMap(c, c.choi_commits);
    /* v1.7.14 — 나이트는 무조건 배정(N 먼저): 정규 N 가능 인원이 월 상한 안에서 못 채우는 구역(A·B만)의 부족분을
       체크된 helper(총괄·술기·chief ☑ N 가능)가 미리 N 블록으로 가져가는 계획 (C구역 소아 절대 제외) */
    c.helper_plan = buildHelperNightPlan(c);
    c.helper_zone_days = c.helper_plan.zoneDays;
    return c;
  }

  /*__NEXT__*/
  /* ---------------- 구역 시뮬레이티드 어닐링 솔버 ---------------- */
  var PATTERN = 'DDEEONNOOO';  // 10일 주기: D2 E2 N2 O4
  var H = 2500.0;
  var W_N_SOLO = 2500.0;
  var W_N_SOLO_END = 0.0;
  var W_N_DEV = 500.0;
  var W_N_FORCED_DEV = 4000.0;   /* v1.7.14 — 강제 초과 구역: 초과 N 균등 분산 벌점 */
  var W_N_MANDATORY = 12.0 * H;  /* v1.7.14 — 나이트는 무조건 배정: 빈 N 하루 벌점 강화(6H→12H) */
  var W_RULE = 8.0 * H;         /* v1.7.14 — N 연속·최대연속·N다음날·N뒤휴식 규칙 위반 벌점 — N 채우려고 규칙을 깨지 않게 */
  var W_DEN_BAL = 60.0;
  var W_DE_DEV = 6.0;
  var W_X_DEV = 8.0;
  var W_HOL_DEV = 5.0;
  var W_WEEK_OVER = 140.0;
  var W_WEEK_DEV = 3.0;
  var H_E_MISSING = 5000.0;
  var W_X_RANK = 20.0;
  var W_X_DUP = 70.0;
  var W_TARGET = 3.0 * H;
  var W_DN_MISSING = 6.0 * H;
  var PREVN_N_WEIGHT = 0.5;
  var W_TARGET_RELAX = 0.15;
  var W_TARGET_RELAX_FRAC = 0.25;
  var W_E_CHIEF = 120.0;
  var W_E_SPLIT = 400.0;
  var W_N_FLOOR = 2000.0;
  /* v1.7.16 — N→OFF/무급 1일→E 소프트 기피: 하드 0(허용) 유지 · W_RULE(20,000) 보다 훨씬 작게 — 기존 소프트 가중치 상단(W_E_CHIEF 120 · W_E_SPLIT 400 · W_N_DEV 500) 중
     W_E_SPLIT 과 같은 400 · H(2,500)·H_E_MISSING(5,000) 보다 작아 커버리지·하드를 절대 흔들지 않으면서 N→OFF→OFF→E 를 우선하게 한다.
     v1.7.17 — N→리오→E 도 같은 소프트 기피 W_N_REST_E(400) 적용 (isUnpaidRestCell('리오')=true) */
  var W_N_REST_E = 400.0;

  function ZoneSolver(c, zone, mems) {
    var self = this;
    self.wt_now = W_TARGET;
    self.c = c; self.zone = zone; self.mems = mems;
    self.n = mems.length; self.D = c.N; self.rules = c.rules;
    self.maxStreak = c.rules.maxStreak; self.nMin = c.rules.nMin; self.nMax = c.rules.nMax; self.weekDays = c.rules.weekDays;
    self.is_hol = c.is_hol; self.week_of = c.week_of; self.nweeks = c.nweeks;
    var cOk = c.c_ok;
    self.targets = []; self.locked = []; self.jmask = []; self.blocked_m = [];
    self.prev_code = []; self.prev_nrun = []; self.prev_streak = []; self.prev_rest_after = [];
    self.notes = [];
    var inelFlags = [];
    for (var i = 0; i < mems.length; i++) {
      var m = mems[i], mid = m.id;
      var lv = c.leave[mid], bm = c.blocked[mid];
      var inel = (zone === 'C구역' && cOk(m) === false);
      inelFlags.push(inel);
      if (inel) { self.targets.push(0); self.notes.push(m.name + ': 소아 가능 미체크 — 자동 편성 제외'); }
      else self.targets.push(targetWorkdays(c, mid));
      var lock = new Array(self.D).fill(false);
      for (var d = 0; d < self.D; d++) if (lv[d]) lock[d] = true;
      if (inel) lock = new Array(self.D).fill(true);
      self.locked.push(lock);
      var bmCopy = bm.slice();
      for (var d2 = 0; d2 < self.D; d2++) if (self.is_hol[d2]) bmCopy[d2] |= 8;
      /* v1.7.13 — ☑ N 가능 해제(canNight === false) 팀원은 모든 날짜 N 하드 금지(blocked bit 4) → D·E·11 중심 */
      if (m.canNight === false) for (var dN = 0; dN < self.D; dN++) bmCopy[dN] |= 4;
      self.blocked_m.push(bmCopy);
      var b = c.boundary[mid];
      self.prev_code.push(b.lastCode === '11' ? 'X' : b.lastCode);
      self.prev_nrun.push(b.lastCode === 'N' ? b.nRun : 0);
      self.prev_streak.push((b.lastCode === 'D' || b.lastCode === 'E' || b.lastCode === 'N' || b.lastCode === 'WORK' || b.lastCode === '11' || b.lastCode === 'X') ? b.streak : 0);
      self.prev_rest_after.push(b.restAfterN || 0);
    }
    for (var mi = 0; mi < mems.length; mi++) {
      if (inelFlags[mi]) continue;
      var pc = self.prev_code[mi];
      if (pc === 'N') {
        /* v1.7.15 — N→OFF→E 허용: 전달 말일 N 다음 날(0일)만 비근무 잠금 · 1일은 E 복귀 허용(D·11·N 직접은 비용·하드로 금지) */
        self.locked[mi][0] = true;
      } else {
        /* v1.7.16 — N→OFF/무급→E만 허용: 전달 말일이 실제 OFF·무급 비근무('OFF'/'NONWORK', restAfterN 1 · 그 전날 N)일 때만 0일 E 복귀 허용(잠금 해제).
           전달 말일이 연차·돌봄·교연 등 유급('WORK')이면 0일 잠금 유지(v1.7.14 경계 동작 · 리오는 v1.7.17 부터 'NONWORK' 로 허용) */
        if (self.prev_rest_after[mi] === 1 && self.D > 0 && !isUnpaidRestCell(pc)) self.locked[mi][0] = true;
        if (pc === 'E') { self.blocked_m[mi][0] |= 1; self.blocked_m[mi][0] |= 8; }
        if (pc === '11' || pc === 'X') self.blocked_m[mi][0] |= 1;
      }
    }
    self.T = self.targets.reduce(function (a, b2) { return a + b2; }, 0);
    /* v1.7.14 — N 먼저 배정: helper 사전 계획이 N 을 가져간 날 */
    self.helper_days = {};
    self.helperCount = 0;
    var hzd = (c.helper_plan && c.helper_plan.zoneDays && c.helper_plan.zoneDays[zone]) || {};
    for (var hd = 0; hd < self.D; hd++) if (hzd[hd] !== undefined) { self.helper_days[hd] = 1; self.helperCount++; }
    self.demand = 3 * self.D - self.helperCount;
    self.shortage = Math.max(0, self.demand - self.T);
    self.k11 = Math.max(0, self.T - self.demand);
    var pri = (c.rules.dayPriority && c.rules.dayPriority.length) ? c.rules.dayPriority.slice() : ['월', '화', '수', '목', '금'];
    var wdNum = {}; WEEKDAYS_KO.forEach(function (w, ix) { wdNum[w] = ix; });
    var slotsOrder = [];
    for (var pi = 0; pi < pri.length; pi++) {
      var wName = pri[pi];
      if (wdNum[wName] === undefined) continue;
      var wi = wdNum[wName];
      for (var d3 = 0; d3 < self.D; d3++) {
        var dt = c.dates[d3];
        if (dt.dow === wi && !dt.holiday) slotsOrder.push(d3);
      }
    }
    var slotcnt = new Array(self.D).fill(0);
    if (self.k11 > 0 && slotsOrder.length) {
      for (var k = 0; k < self.k11; k++) slotcnt[slotsOrder[k % slotsOrder.length]]++;
    }
    self.slotcnt = slotcnt;
    self.slots_order = slotsOrder;
    var wdRank = {};
    for (var ri = 0; ri < pri.length; ri++) if (wdNum[pri[ri]] !== undefined) wdRank[wdNum[pri[ri]]] = ri;
    self.x_rank_cost = [];
    for (var d4 = 0; d4 < self.D; d4++) {
      var rk = wdRank[c.dates[d4].dow];
      self.x_rank_cost.push(160.0 * (rk !== undefined ? rk : 9));
    }
    self.chief_covers = {};
    var ccs = c.choi_commits || [];
    for (var ci = 0; ci < ccs.length; ci++) if (ccs[ci].zone === zone) self.chief_covers[ccs[ci].di + '|' + ccs[ci].code] = 1;
    var dayOk = true;
    for (var d5 = 0; d5 < self.D; d5++) {
      var needDay = self.helper_days[d5] ? 2 : 3;
      var needD = needDay - (self.chief_covers[d5 + '|D'] ? 1 : 0) - (self.chief_covers[d5 + '|E'] ? 1 : 0);
      var avail = 0;
      for (var mj = 0; mj < self.n; mj++) if (!self.locked[mj][d5]) avail++;
      /* v1.7.14 — 하루에 2명만 가용해도 D·N 배정 + E 공석 분할 커버가 가능하므로 그 경우는 feasible 로 본다 (경계 N·휴가 겹침으로 3/1 등에서 약검색에 갇히지 않게) */
      if (avail < needD && !(avail >= 2 && avail >= needD - 1)) { dayOk = false; break; }
    }
    self.feasible_guess = (self.T >= self.demand) && dayOk;
    /* v1.7.13 — N 가능 해제(canNight === false) 팀원은 N 목표 0 · N 하한 0 — 남은 N 가능 인원이 D 를 나눠 가진다
       v1.7.14 — 나이트는 무조건 배정(N 먼저): 정규 N 가능 인원이 월 상한(nMaxMonth) 안에서 한 달 N 일수를 다 못 채우면
         (nElig × nMaxMonth < 필요 일수) nForced — 월 상한을 넘겨서라도 매일 N 을 채우고 '가장 균등하게' 분산한다(hard = 균등 이탈만). */
    self.nOff = mems.map(function (m0, i0) { return m0.canNight === false || inelFlags[i0] === true; });
    var nElig = self.nOff.filter(function (x) { return !x; }).length;
    var reqN = Math.max(0, self.D - self.helperCount);
    var capN = parseFloat(c.rules.nMaxMonth !== undefined ? c.rules.nMaxMonth : 8);
    self.nForced = nElig > 0 && (nElig * capN < reqN);
    self.meanN = nElig ? reqN / nElig : 0;
    self.n_targets = mems.map(function (m0, i0) { return self.nOff[i0] ? 0 : self.meanN; });
    var pv = mems.map(function (m2) { return (c.prevN && c.prevN[m2.id] !== undefined) ? c.prevN[m2.id] : null; });
    if (pv.some(function (v) { return v !== null; }) && nElig > 0) {
      var eligPv = [];
      for (var pi0 = 0; pi0 < pv.length; pi0++) if (!self.nOff[pi0] && pv[pi0] !== null) eligPv.push(pv[pi0]);
      var zmean = eligPv.length ? eligPv.reduce(function (a, b3) { return a + b3; }, 0) / eligPv.length : 0.0;
      var raw = pv.map(function (v, i1) { return self.nOff[i1] ? 0 : (self.meanN - PREVN_N_WEIGHT * ((v !== null ? v : zmean) - zmean)); });
      var rsum = 0, rcnt = 0;
      for (var ri0 = 0; ri0 < raw.length; ri0++) if (!self.nOff[ri0]) { rsum += raw[ri0]; rcnt++; }
      var shift = self.meanN - (rcnt ? rsum / rcnt : 0.0);
      var capHiN = self.nForced ? (self.meanN + 0.75) : capN;
      var loN = self.nForced ? Math.max(0, Math.floor(self.meanN) - 0.5) : 1.0;
      self.n_targets = raw.map(function (x, i2) { if (self.nOff[i2]) return 0; return Math.max(loN, Math.min(capHiN, x + shift)); });
    }
    self.meanDE = self.meanN;
    var nFloorBase = self.nForced ? Math.floor(self.meanN) : (self.meanN >= 1 ? Math.max(0, Math.round(self.meanN) - 1) : 0);
    self.n_floor = nFloorBase;
    self.n_floors = self.nOff.map(function (off) { return off ? 0 : nFloorBase; });
    self.n_ceil = self.nForced ? Math.ceil(self.meanN) : Math.max(1, Math.round(self.meanN) + 1);
    self.chief_ok_days = {};
    if ((zone === 'A구역' || zone === 'B구역') && c.chief) {
      for (var d6 = 0; d6 < self.D; d6++) {
        if (self.chief_covers[d6 + '|D'] || self.chief_covers[d6 + '|E']) continue;
        if (!chiefBlankReasons(c, c.dates[d6].date, zone, 'E').length) self.chief_ok_days[d6] = 1;
      }
    }
    self.meanX = self.n ? self.k11 / self.n : 0;
    self.meanHol = self.n ? (3.0 * c.hol_days) / self.n : 0;
    self.wk_target = [];
    for (var w = 0; w < self.nweeks; w++) self.wk_target.push(self.nweeks ? self.D / self.nweeks : 0);
    self.pat_work = [];
    for (var pc2 = 0; pc2 < PATTERN.length; pc2++) if (PATTERN[pc2] !== 'O') self.pat_work.push(pc2);
    self.anchor = null;
    self.anchor_w = 600.0;
    self.anchor_w_x = 1500.0;
    self.relax_target = false;
    self.e_hard = false;
  }
  ZoneSolver.prototype.setAnchor = function (rows) {
    this.anchor = [];
    for (var mi = 0; mi < this.mems.length; mi++) {
      var m = this.mems[mi], mid = m.id;
      var row = rows[mi].slice();
      for (var d = 0; d < this.D; d++) {
        var ch = row[d];
        if (this.c.leave[mid][d]) row[d] = this.c.leave[mid][d];
        else if (ch !== 'O' && ch !== 'D' && ch !== 'E' && ch !== 'N' && ch !== 'X') row[d] = 'O';
        if (ch === 'X') this.locked[mi][d] = true;
      }
      this.anchor.push(row);
    }
  };
  ZoneSolver.prototype.mcost = function (mi) {
    var g = this.grid[mi], Dn = this.D, maxStreak = this.maxStreak, nMin = this.nMin, nMax = this.nMax;
    var is_hol = this.is_hol, week_of = this.week_of, blocked = this.blocked_m[mi];
    var cost = 0.0;
    var prev = this.prev_code[mi];
    var streak = this.prev_streak[mi];
    var run = this.prev_nrun[mi];
    var carry_run = run > 0;
    var post_n = initPostN(prev, this.prev_rest_after[mi]);
    var cntD = 0, cntE = 0, cntN = 0, cntX = 0, workcnt = 0, holwork = 0, singleN = 0;
    var wk = this._wk || (this._wk = []);
    for (var w0 = 0; w0 < this.nweeks; w0++) wk[w0] = 0;
    var tgt = this.targets[mi];
    var wt = this.wt_now;
    for (var d = 0; d < Dn; d++) {
      var ch = g[d];
      if (ch === 'N') {
        run++;
        if (d === 0 && prev === 'N') cost += W_RULE;
        post_n = 2;
        cntN++; workcnt++; streak++;
        if (streak > maxStreak) cost += W_RULE;
        if (is_hol[d]) holwork++;
        wk[week_of[d]]++;
        if (blocked[d] & 4) cost += W_RULE;
      } else if (ch === 'D' || ch === 'E' || ch === 'X') {
        if (run) {
          if (run > nMax) cost += W_RULE * (run - nMax);
          else if (run < nMin && !carry_run) singleN++;
          run = 0; carry_run = false;
        }
        if (prev === 'N') cost += W_RULE;
        /* v1.7.17 — N→OFF/리오/무급→E만 허용: 직전 날이 실제 OFF·리오 또는 무급(0h) 비근무일 때만 post_n === 1 의 E 복귀 허용
           — 허용은 하되 W_RULE 보다 훨씬 작은 소프트 기피 벌점 W_N_REST_E(가능하면 N→OFF→OFF→E 우선) · 나머지는 W_RULE(하드 +12 병행) */
        if (post_n > 0) {
          if (post_n === 1 && ch === 'E' && isUnpaidRestCell(prev)) cost += W_N_REST_E;   /* v1.7.16 — N→OFF/무급 1일→E · v1.7.17 N→리오→E 소프트 기피 */
          else cost += W_RULE;
          post_n = 0;
        }
        if (ch === 'D') {
          cntD++;
          if (prev === 'E' || prev === 'X') cost += H;
          if (blocked[d] & 1) cost += H;
        } else if (ch === 'E') {
          cntE++;
          if (blocked[d] & 2) cost += H;
        } else {
          cntX++;
          if (prev === 'E') cost += H;
          if (blocked[d] & 8) cost += H;
        }
        workcnt++; streak++;
        if (streak > maxStreak) cost += W_RULE;
        if (is_hol[d]) holwork++;
        wk[week_of[d]]++;
      } else {
        if (run) {
          if (run > nMax) cost += W_RULE * (run - nMax);
          else if (run < nMin && !carry_run) singleN++;
          run = 0; carry_run = false;
        }
        if (streakCounts(ch)) { streak++; if (streak > maxStreak) cost += W_RULE; }
        else streak = 0;
        /* v1.7.16 — 실제 OFF·무급(0h) 비근무만 휴식일로 차감 (연차·돌봄·교연·병가 등 유급은 차감하지 않음) · v1.7.17 리오 허용 */
        if (post_n > 0 && isUnpaidRestCell(ch)) post_n--;
      }
      prev = ch;
    }
    if (run) {
      if (run > nMax) cost += W_RULE * (run - nMax);
      else if (run < nMin && !carry_run) cost += W_N_SOLO_END;
    }
    cost += W_N_SOLO * singleN;
    cost += wt * Math.abs(workcnt - tgt);
    var maxN = this.rules.nMaxMonth !== undefined ? this.rules.nMaxMonth : 8;
    if (this.nForced) {
      /* v1.7.14 — 강제 초과 구역: 월 상한 대신 '가장 균등한 분산'(meanN 목표 이탈)에 큰 벌점 */
      cost += W_N_FORCED_DEV * Math.abs(cntN - this.n_targets[mi]);
    } else if (cntN > maxN) cost += H * (cntN - maxN);
    var mde = (this.nOff && this.nOff[mi]) ? (tgt / 2) : this.meanDE;
    cost += W_N_DEV * Math.abs(cntN - this.n_targets[mi]) + W_DE_DEV * (Math.abs(cntD - mde) + Math.abs(cntE - mde));
    var nfl = this.n_floors ? this.n_floors[mi] : this.n_floor;
    if (cntN < nfl) cost += W_N_FLOOR * (nfl - cntN);
    if (this.nOff && this.nOff[mi]) {
      /* v1.7.13 — N 제외 팀원은 D/E 균형만 본다 (N=0 이 불균형 벌점이 되지 않게) */
      cost += W_DEN_BAL * Math.abs(cntD - cntE);
    } else {
      var mx = Math.max(cntD, cntE, cntN), mn = Math.min(cntD, cntE, cntN);
      cost += W_DEN_BAL * (mx - mn);
    }
    cost += W_X_DEV * Math.abs(cntX - this.meanX) + W_HOL_DEV * Math.abs(holwork - this.meanHol);
    for (var w = 0; w < this.nweeks; w++) {
      var x = wk[w];
      if (x > this.weekDays) cost += W_WEEK_OVER * (x - this.weekDays);
      cost += W_WEEK_DEV * Math.abs(x - this.wk_target[w]);
    }
    if (this.anchor !== null) {
      var arow = this.anchor[mi];
      for (var d2 = 0; d2 < Dn; d2++) {
        var ach = arow[d2];
        if (ach !== g[d2]) cost += (ach === 'X' || ach === '9' || ach === '10' || ach === '11' || ach === '12') ? this.anchor_w_x : this.anchor_w;
      }
    }
    return cost;
  };
  ZoneSolver.prototype.dcost = function (d) {
    var g = this.grid, n = this.n;
    var cd = 0, ce = 0, cn = 0, cx = 0;
    for (var mi = 0; mi < n; mi++) {
      var ch = g[mi][d];
      if (ch === 'D') cd++;
      else if (ch === 'E') ce++;
      else if (ch === 'N') cn++;
      else if (ch === 'X') cx++;
    }
    var cost = 0.0;
    if (this.chief_covers[d + '|D']) { if (cd > 0) cost += H * cd; }
    else if (cd !== 1) cost += (cd < 1 ? W_DN_MISSING : H) * Math.abs(cd - 1);
    if (this.chief_covers[d + '|E']) { if (ce > 0) cost += H * ce; }
    else if (ce !== 1) {
      if (ce === 0) {
        if (this.e_hard) cost += 6.0 * H;
        else if (this.shortage > 0 && this.chief_ok_days[d]) cost += W_E_CHIEF;
        else if (this.shortage > 0 && this.splitDayOk(d, cd, cn)) cost += W_E_SPLIT;
        else cost += H_E_MISSING;
      } else cost += H * (ce - 1);
    }
    if (this.helper_days && this.helper_days[d]) {   /* v1.7.14 — helper 가 N 을 가져간 날: 구역원 N 은 중복 금지 */
      if (cn > 0) cost += W_N_MANDATORY * cn;
    } else if (cn !== 1) cost += W_N_MANDATORY * Math.abs(cn - 1);
    if (cx > 1) cost += W_X_DUP * (cx - 1);
    if (cx) cost += this.x_rank_cost[d] * cx;
    return cost;
  };
  ZoneSolver.prototype.totalCost = function () {
    var t = 0.0;
    for (var mi = 0; mi < this.n; mi++) t += this.mcost(mi);
    for (var d = 0; d < this.D; d++) t += this.dcost(d);
    return t;
  };
  ZoneSolver.prototype.splitDayOk = function (d, cd, cn) {
    if (cd < 1 || cn < 1) return false;
    var g = this.grid;
    for (var mi = 0; mi < this.n; mi++) {
      if (g[mi][d] !== 'N') continue;
      var prevN = d > 0 ? (g[mi][d - 1] === 'N') : (this.prev_code[mi] === 'N');
      if (!prevN) return true;
    }
    return false;
  };
  ZoneSolver.prototype.initGrid = function (rnd) {
    var self = this;
    var n = this.n, D = this.D;
    var parity = rnd.choice([0, 1]);
    var offs = [];
    for (var k = 0; k < n; k++) offs.push(parity + 2 * k);
    rnd.shuffle(offs);
    var grid = [];
    for (var mi = 0; mi < n; mi++) {
      var row = [];
      for (var d = 0; d < D; d++) row.push(PATTERN[(d + offs[mi]) % 10]);
      grid.push(row);
    }
    for (var mi2 = 0; mi2 < n; mi2++) {
      var lv = this.c.leave[this.mems[mi2].id];
      var lk = this.locked[mi2], bm = this.blocked_m[mi2];
      for (var d2 = 0; d2 < D; d2++) {
        if (lv[d2]) grid[mi2][d2] = lv[d2];
        else if (lk[d2]) grid[mi2][d2] = 'O';
        else {
          var ch = grid[mi2][d2];
          if (ch === 'D' && (bm[d2] & 1)) grid[mi2][d2] = 'O';
          else if (ch === 'E' && (bm[d2] & 2)) grid[mi2][d2] = 'O';
          else if (ch === 'N' && (bm[d2] & 4)) grid[mi2][d2] = 'O';
          else if (ch === 'N' && self.helper_days && self.helper_days[d2]) grid[mi2][d2] = 'O';   /* v1.7.14 — helper N 날은 구역원 N 금지 */
        }
      }
      var pc = this.prev_code[mi2];
      if (!lk[0]) {
        if (pc === 'N') grid[mi2][0] = 'O';
        else if (pc === 'E' && (grid[mi2][0] === 'D' || grid[mi2][0] === 'X')) grid[mi2][0] = 'O';
        else if (pc === 'X' && grid[mi2][0] === 'D') grid[mi2][0] = 'O';
        /* v1.7.16 — 경계 post_n 1(전달 말일 OFF/무급·그 전날 N) 뒤 0일은 E 만 허용 → 초기 D·X 를 O 로 (OFF/리오/무급 경계) */
        else if (isUnpaidRestCell(pc) && this.prev_rest_after[mi2] === 1 && (grid[mi2][0] === 'D' || grid[mi2][0] === 'X')) grid[mi2][0] = 'O';
      }
      /* v1.7.15 — 전달 말일 N 뒤 1일(0일 OFF 후 post_n 1)도 E 만 허용 → 초기 D·X 를 O 로 */
      if (pc === 'N' && D > 1 && (grid[mi2][1] === 'D' || grid[mi2][1] === 'X')) grid[mi2][1] = 'O';
      var ps = this.prev_streak[mi2];
      if (ps > 0) {
        var kk = 0;
        while (kk < D && streakCounts(grid[mi2][kk]) && (ps + kk + 1) <= this.maxStreak) kk++;
        if (kk < D && streakCounts(grid[mi2][kk]) && !lk[kk]) grid[mi2][kk] = 'O';
      }
    }
    for (var d3 = 0; d3 < D; d3++) {
      var cnt = this.slotcnt[d3];
      for (var q = 0; q < cnt; q++) {
        var cands = [];
        for (var mi3 = 0; mi3 < n; mi3++) {
          if (grid[mi3][d3] === 'O' && !this.locked[mi3][d3] && !(this.blocked_m[mi3][d3] & 8)) {
            if (d3 === 0 && this.prev_code[mi3] === 'N') continue;
            cands.push(mi3);
          }
        }
        if (!cands.length) continue;
        rnd.shuffle(cands);
        grid[cands[0]][d3] = 'X';
      }
    }
    for (var round = 0; round < 4; round++) {
      for (var mi4 = 0; mi4 < n; mi4++) {
        var wc = 0;
        for (var d4 = 0; d4 < D; d4++) { var c4 = grid[mi4][d4]; if (c4 === 'D' || c4 === 'E' || c4 === 'N' || c4 === 'X') wc++; }
        while (wc > this.targets[mi4]) {
          var cells = [];
          for (var d5 = 0; d5 < D; d5++) {
            var c5 = grid[mi4][d5];
            if ((c5 === 'D' || c5 === 'E' || c5 === 'N' || c5 === 'X') && !this.locked[mi4][d5]) cells.push(d5);
          }
          if (!cells.length) break;
          var dupPen = function (dd) {
            var cntDup = 0; var ch5 = grid[mi4][dd];
            for (var mj = 0; mj < n; mj++) if (grid[mj][dd] === ch5) cntDup++;
            return -cntDup;
          };
          cells.sort(function (a, b) { return dupPen(a) - dupPen(b); });
          var pen0 = dupPen(cells[0]);
          var top = cells.filter(function (dd) { return dupPen(dd) === pen0; });
          var dPick = top[rnd.randrange(top.length)];
          grid[mi4][dPick] = 'O';
          wc--;
        }
      }
      for (var d6 = 0; d6 < D; d6++) {
        var needs = [['D', 1], ['N', 4], ['E', 2]];
        for (var ni = 0; ni < needs.length; ni++) {
          var need = needs[ni][0], bbit = needs[ni][1];
          if (this.chief_covers[d6 + '|' + need]) continue;
          if (need === 'N' && this.helper_days && this.helper_days[d6]) continue;   /* v1.7.14 — helper 가 N 커버 */
          var have = 0;
          for (var mj2 = 0; mj2 < n; mj2++) if (grid[mj2][d6] === need) have++;
          if (have >= 1) continue;
          var cands2 = [];
          for (var mi5 = 0; mi5 < n; mi5++) {
            if (grid[mi5][d6] === 'O' && !this.locked[mi5][d6] && !(this.blocked_m[mi5][d6] & bbit)) cands2.push(mi5);
          }
          if (!cands2.length) continue;
          cands2.sort(function (a, b) {
            var wa = 0, wb2 = 0;
            for (var dd2 = 0; dd2 < D; dd2++) { var ca = grid[a][dd2]; if (ca === 'D' || ca === 'E' || ca === 'N' || ca === 'X') wa++; var cb = grid[b][dd2]; if (cb === 'D' || cb === 'E' || cb === 'N' || cb === 'X') wb2++; }
            return (wa - self.targets[a]) - (wb2 - self.targets[b]);
          });
          grid[cands2[0]][d6] = need;
        }
      }
    }
    return grid;
  };
  ZoneSolver.prototype.anneal = function (rnd, iters, T0, T1, deadline) {
    if (T0 === undefined) T0 = 120.0;
    if (T1 === undefined) T1 = 0.3;
    var n = this.n, D = this.D, grid = this.grid;
    var sw = Math.floor(iters * W_TARGET_RELAX_FRAC);
    var relaxed = sw > 0 && (this.anchor === null || this.relax_target);
    this.wt_now = relaxed ? W_TARGET * W_TARGET_RELAX : W_TARGET;
    var mc = [], dc = [];
    for (var mi = 0; mi < n; mi++) mc.push(this.mcost(mi));
    for (var d = 0; d < D; d++) dc.push(this.dcost(d));
    var total = 0;
    for (var i = 0; i < n; i++) total += mc[i];
    for (var j = 0; j < D; j++) total += dc[j];
    var best_total = Infinity;
    var best_grid = grid.map(function (r) { return r.slice(); });
    if (this.anchor !== null) { best_total = total; best_grid = grid.map(function (r) { return r.slice(); }); }
    var locked = this.locked, blocked = this.blocked_m;
    var BASE = ['D', 'E', 'N', 'X', 'O'];
    var ratio = Math.pow(T1 / T0, 1.0 / Math.max(1, iters));
    var T = T0;
    for (var it = 0; it < iters; it++) {
      if (deadline !== null && deadline !== undefined && (it & 255) === 0 && it > 0 && nowSec() > deadline) {
        this.cut_by_deadline = true;
        break;
      }
      T *= ratio;
      if (relaxed && it >= sw) {
        relaxed = false;
        this.wt_now = W_TARGET;
        for (var m1 = 0; m1 < n; m1++) mc[m1] = this.mcost(m1);
        for (var d1 = 0; d1 < D; d1++) dc[d1] = this.dcost(d1);
        total = 0;
        for (var x1 = 0; x1 < n; x1++) total += mc[x1];
        for (var y1 = 0; y1 < D; y1++) total += dc[y1];
        if (total < best_total) { best_total = total; best_grid = grid.map(function (r) { return r.slice(); }); }
      }
      var r = rnd.random();
      if (r < 0.5) {
        var mi2 = rnd.randrange(n), d2 = rnd.randrange(D);
        if (locked[mi2][d2]) continue;
        var old = grid[mi2][d2];
        var bm = blocked[mi2][d2];
        var cands = [];
        for (var ci = 0; ci < BASE.length; ci++) {
          var ch = BASE[ci];
          if (ch === old) continue;
          if (ch === 'D' && (bm & 1)) continue;
          if (ch === 'E' && (bm & 2)) continue;
          if (ch === 'N' && (bm & 4)) continue;
          if (ch === 'X' && (bm & 8)) continue;
          cands.push(ch);
        }
        if (!cands.length) continue;
        var nw = cands[rnd.randrange(cands.length)];
        var om = mc[mi2], od = dc[d2];
        grid[mi2][d2] = nw;
        var nm = this.mcost(mi2), nd = this.dcost(d2);
        var delta = (nm + nd) - (om + od);
        if (delta <= 0 || rnd.random() < Math.exp(-delta / T)) {
          mc[mi2] = nm; dc[d2] = nd; total += delta;
          if (!relaxed && total < best_total) { best_total = total; best_grid = grid.map(function (r2) { return r2.slice(); }); }
        } else grid[mi2][d2] = old;
      } else if (r < 0.85) {
        if (n < 2) continue;   /* v1.7.14 — 구역 인원 0~1명이면 다른 행과의 스왑 비활성(undefined 참조 TypeError 방지 · H2) */
        var d3 = rnd.randrange(D);
        var m1i = rnd.randrange(n);
        var m2i = rnd.randrange(n - 1);
        if (m2i >= m1i) m2i++;
        if (m1i === m2i || locked[m1i][d3] || locked[m2i][d3]) continue;
        var c1 = grid[m1i][d3], c2 = grid[m2i][d3];
        if (c1 === c2) continue;
        var b1 = blocked[m1i][d3], b2 = blocked[m2i][d3];
        if ((c2 === 'D' && (b1 & 1)) || (c2 === 'E' && (b1 & 2)) || (c2 === 'N' && (b1 & 4)) || (c2 === 'X' && (b1 & 8))) continue;
        if ((c1 === 'D' && (b2 & 1)) || (c1 === 'E' && (b2 & 2)) || (c1 === 'N' && (b2 & 4)) || (c1 === 'X' && (b2 & 8))) continue;
        var om2 = mc[m1i] + mc[m2i] + dc[d3];
        grid[m1i][d3] = c2; grid[m2i][d3] = c1;
        var nm1 = this.mcost(m1i), nm2 = this.mcost(m2i), nd2 = this.dcost(d3);
        var delta2 = (nm1 + nm2 + nd2) - om2;
        if (delta2 <= 0 || rnd.random() < Math.exp(-delta2 / T)) {
          mc[m1i] = nm1; mc[m2i] = nm2; dc[d3] = nd2; total += delta2;
          if (!relaxed && total < best_total) { best_total = total; best_grid = grid.map(function (r3) { return r3.slice(); }); }
        } else { grid[m1i][d3] = c1; grid[m2i][d3] = c2; }
      } else {
        var mi3 = rnd.randrange(n);
        var d4 = rnd.randrange(D), d5 = rnd.randrange(D);
        if (d4 === d5 || locked[mi3][d4] || locked[mi3][d5]) continue;
        var c3 = grid[mi3][d4], c4 = grid[mi3][d5];
        if (c3 === c4) continue;
        var b3 = blocked[mi3];
        if ((c4 === 'D' && (b3[d4] & 1)) || (c4 === 'E' && (b3[d4] & 2)) || (c4 === 'N' && (b3[d4] & 4)) || (c4 === 'X' && (b3[d4] & 8))) continue;
        if ((c3 === 'D' && (b3[d5] & 1)) || (c3 === 'E' && (b3[d5] & 2)) || (c3 === 'N' && (b3[d5] & 4)) || (c3 === 'X' && (b3[d5] & 8))) continue;
        var om3 = mc[mi3] + dc[d4] + dc[d5];
        grid[mi3][d4] = c4; grid[mi3][d5] = c3;
        var nm3 = this.mcost(mi3), nd4 = this.dcost(d4), nd5 = this.dcost(d5);
        var delta3 = (nm3 + nd4 + nd5) - om3;
        if (delta3 <= 0 || rnd.random() < Math.exp(-delta3 / T)) {
          mc[mi3] = nm3; dc[d4] = nd4; dc[d5] = nd5; total += delta3;
          if (!relaxed && total < best_total) { best_total = total; best_grid = grid.map(function (r4) { return r4.slice(); }); }
        } else { grid[mi3][d4] = c3; grid[mi3][d5] = c4; }
      }
    }
    this.wt_now = W_TARGET;
    this.grid = best_total < Infinity ? best_grid : grid.map(function (r5) { return r5.slice(); });
    return best_total < Infinity ? best_total : total;
  };
  ZoneSolver.prototype.hardViolations = function (grid) {
    var g = grid || this.grid;
    var cnt = 0;
    for (var mi = 0; mi < this.n; mi++) {
      var seq = g[mi];
      var prev = this.prev_code[mi];
      var streak = this.prev_streak[mi];
      var run = this.prev_nrun[mi];
      var post_n = initPostN(prev, this.prev_rest_after[mi]);
      var work = 0;
      for (var d = 0; d < this.D; d++) {
        var ch = seq[d];
        if (ch === 'N') {
          run++;
          if (prev === 'N' && d === 0) cnt += 12;
          post_n = 2;
          streak++;
          if (streak > this.maxStreak) cnt += 12;
          work++;
          if (this.blocked_m[mi][d] & 4) cnt += 12;
        } else if (ch === 'D' || ch === 'E' || ch === 'X') {
          if (run > this.nMax) cnt += (run - this.nMax) * 12;
          run = 0;
          if (prev === 'N') cnt += 12;
          /* v1.7.17 — N→OFF/리오/무급→E만 허용: 직전 날이 실제 OFF·리오 또는 무급(0h) 비근무일 때만 post_n === 1 의 E 복귀가 하드 0 (N→유급→E·D·X(11) 는 12) */
          else if (post_n > 0 && !(post_n === 1 && ch === 'E' && isUnpaidRestCell(prev))) cnt += 12;
          post_n = 0;
          if (ch === 'D' && (prev === 'E' || prev === 'X')) cnt++;
          if (ch === 'X' && prev === 'E') cnt++;
          if (ch === 'D' && (this.blocked_m[mi][d] & 1)) cnt++;
          if (ch === 'E' && (this.blocked_m[mi][d] & 2)) cnt++;
          if (ch === 'X' && (this.blocked_m[mi][d] & 8)) cnt++;
          streak++;
          if (streak > this.maxStreak) cnt += 12;
          work++;
        } else {
          if (run > this.nMax) cnt += (run - this.nMax) * 12;
          run = 0;
          if (streakCounts(ch)) { streak++; if (streak > this.maxStreak) cnt += 12; }
          else streak = 0;
          /* v1.7.16 — 실제 OFF·무급(0h) 비근무만 휴식일로 차감 · v1.7.17 리오 허용 */
          if (post_n > 0 && isUnpaidRestCell(ch)) post_n--;
        }
        prev = ch;
      }
      if (run > this.nMax) cnt += (run - this.nMax) * 12;
      cnt += Math.abs(work - this.targets[mi]);
      var ncnt = 0;
      for (var q = 0; q < seq.length; q++) if (seq[q] === 'N') ncnt++;
      var maxN = this.rules.nMaxMonth !== undefined ? this.rules.nMaxMonth : 8;
      if (this.nForced && !this.nOff[mi]) {
        /* v1.7.14 — 강제 초과 구역: floor(meanN)~ceil(meanN) 밖으로 벗어난 만큼 위반(초과 N 균등 분산 강제) */
        var loN = Math.floor(this.meanN), hiN = Math.ceil(this.meanN);
        if (ncnt > hiN) cnt += ncnt - hiN;
        if (ncnt < loN) cnt += loN - ncnt;
      } else if (ncnt > maxN) cnt += ncnt - maxN;
    }
    for (var d2 = 0; d2 < this.D; d2++) {
      var cd = 0, ce = 0, cn = 0;
      for (var mi2 = 0; mi2 < this.n; mi2++) {
        var ch2 = g[mi2][d2];
        if (ch2 === 'D') cd++; else if (ch2 === 'E') ce++; else if (ch2 === 'N') cn++;
      }
      if (cd < 1 && !this.chief_covers[d2 + '|D']) cnt++;
      if (this.helper_days && this.helper_days[d2]) { if (cn > 0) cnt += cn; }
      else if (cn < 1) cnt++;
    }
    return cnt;
  };
  ZoneSolver.prototype._allowed = function (mi, d, code) {
    if (this.locked[mi][d]) return false;
    var bm = this.blocked_m[mi][d];
    if (code === 'D' && (bm & 1)) return false;
    if (code === 'E' && (bm & 2)) return false;
    if (code === 'N' && (bm & 4)) return false;
    if (code === 'X' && (bm & 8)) return false;
    return true;
  };
  ZoneSolver.prototype._memberIssueDays = function (mi) {
    var seq = this.grid[mi];
    var out = [];
    var prev = this.prev_code[mi];
    var run = this.prev_nrun[mi];
    var streak = this.prev_streak[mi];
    var ra = this.prev_rest_after[mi];
    var post = initPostN(prev, ra);
    var nrunDays = [];
    for (var d = 0; d < this.D; d++) {
      var ch = seq[d];
      if (ch === 'N') {
        if (d === 0 && prev === 'N') out.push(d);
        run++;
        nrunDays.push(d);
        post = 2;
        streak++;
        if (streak > this.maxStreak) out.push(d);
      } else if (ch === 'D' || ch === 'E' || ch === 'X') {
        if (run > this.nMax) for (var k = 0; k < nrunDays.length; k++) out.push(nrunDays[k]);
        run = 0; nrunDays = [];
        if (prev === 'N') out.push(d);
        /* v1.7.17 — N→OFF/리오/무급→E만 허용: 직전 날이 실제 OFF·리오 또는 무급(0h) 비근무일 때만 post === 1 의 E 복귀가 이슈 아님 */
        else if (post > 0 && !(post === 1 && ch === 'E' && isUnpaidRestCell(prev))) { out.push(d); if (d > 0) out.push(d - 1); }
        post = 0;
        if ((ch === 'D' && (prev === 'E' || prev === 'X')) || (ch === 'X' && prev === 'E')) { out.push(d); if (d > 0) out.push(d - 1); }
        streak++;
        if (streak > this.maxStreak) out.push(d);
      } else {
        if (run > this.nMax) for (var k2 = 0; k2 < nrunDays.length; k2++) out.push(nrunDays[k2]);
        run = 0; nrunDays = [];
        if (streakCounts(ch)) { streak++; if (streak > this.maxStreak) out.push(d); }
        else streak = 0;
        /* v1.7.16 — 실제 OFF·무급(0h) 비근무만 휴식일로 차감 */
        if (post > 0 && isUnpaidRestCell(ch)) post--;
      }
      prev = ch;
    }
    if (run > this.nMax) for (var k3 = 0; k3 < nrunDays.length; k3++) out.push(nrunDays[k3]);
    var uniq = {};
    out.forEach(function (x) { uniq[x] = 1; });
    return Object.keys(uniq).map(Number).sort(function (a, b) { return a - b; });
  };
  ZoneSolver.prototype.repairPass = function () {
    var grid = this.grid, n = this.n;
    var anyApplied = false;
    var mc = [], dc = [];
    for (var mi = 0; mi < n; mi++) mc.push(this.mcost(mi));
    for (var d = 0; d < this.D; d++) dc.push(this.dcost(d));
    var kinds = ['D', 'E', 'N'];
    for (var d1 = 0; d1 < this.D; d1++) {
      for (var ki = 0; ki < kinds.length; ki++) {
        var k = kinds[ki];
        if (this.chief_covers[d1 + '|' + k]) continue;
        if (k === 'N' && this.helper_days && this.helper_days[d1]) continue;   /* v1.7.14 — helper N 커버 */
        var cnt = 0;
        for (var mi2 = 0; mi2 < n; mi2++) if (grid[mi2][d1] === k) cnt++;
        if (cnt >= 1) continue;
        var best = null;
        for (var mi3 = 0; mi3 < n; mi3++) {
          if (!this._allowed(mi3, d1, k)) continue;
          var cur = grid[mi3][d1];
          if (cur === k) continue;
          for (var d2 = 0; d2 < this.D; d2++) {
            if (d2 === d1 || this.locked[mi3][d2] || grid[mi3][d2] !== k) continue;
            if (cur !== 'O' && !this._allowed(mi3, d2, cur)) continue;
            var old = mc[mi3] + dc[d1] + dc[d2];
            grid[mi3][d2] = cur; grid[mi3][d1] = k;
            var nw = this.mcost(mi3) + this.dcost(d1) + this.dcost(d2);
            grid[mi3][d1] = cur; grid[mi3][d2] = k;
            var delta = nw - old;
            if (delta < -1e-9 && (best === null || delta < best[0])) best = [delta, mi3, d2, cur];
          }
        }
        if (best !== null) {
          grid[best[1]][best[2]] = best[3];
          grid[best[1]][d1] = k;
          mc[best[1]] = this.mcost(best[1]);
          dc[d1] = this.dcost(d1);
          dc[best[2]] = this.dcost(best[2]);
          anyApplied = true;
        }
      }
    }
    for (var mi4 = 0; mi4 < n; mi4++) {
      for (var d3 = 0; d3 < this.D; d3++) {
        if (grid[mi4][d3] !== 'X') continue;
        for (var d4 = 0; d4 < this.D; d4++) {
          if (d4 === d3 || this.locked[mi4][d4] || grid[mi4][d4] !== 'O') continue;
          if (!this._allowed(mi4, d4, 'X')) continue;
          if (this.x_rank_cost[d4] >= this.x_rank_cost[d3]) continue;
          var old2 = mc[mi4] + dc[d3] + dc[d4];
          grid[mi4][d3] = 'O'; grid[mi4][d4] = 'X';
          var nw2 = this.mcost(mi4) + this.dcost(d3) + this.dcost(d4);
          grid[mi4][d3] = 'X'; grid[mi4][d4] = 'O';
          if (nw2 - old2 < -1e-9) {
            grid[mi4][d3] = 'O'; grid[mi4][d4] = 'X';
            mc[mi4] = this.mcost(mi4);
            dc[d3] = this.dcost(d3);
            dc[d4] = this.dcost(d4);
            anyApplied = true;
            break;
          }
        }
      }
    }
    for (var mi5 = 0; mi5 < n; mi5++) {
      for (var iter = 0; iter < 6; iter++) {
        var badDays = this._memberIssueDays(mi5);
        if (!badDays.length) break;
        var best2 = null;
        for (var bi = 0; bi < badDays.length; bi++) {
          var d5 = badDays[bi];
          if (this.locked[mi5][d5]) continue;
          var c5 = grid[mi5][d5];
          if (c5 === 'O') continue;
          for (var d6 = 0; d6 < this.D; d6++) {
            if (d6 === d5 || this.locked[mi5][d6] || grid[mi5][d6] !== 'O') continue;
            if (!this._allowed(mi5, d6, c5)) continue;
            var old3 = mc[mi5] + dc[d5] + dc[d6];
            grid[mi5][d5] = 'O'; grid[mi5][d6] = c5;
            var nw3 = this.mcost(mi5) + this.dcost(d5) + this.dcost(d6);
            grid[mi5][d5] = c5; grid[mi5][d6] = 'O';
            var delta2 = nw3 - old3;
            if (delta2 < -1e-9 && (best2 === null || delta2 < best2[0])) best2 = [delta2, d5, d6];
          }
        }
        if (best2 === null) break;
        var cc = grid[mi5][best2[1]];
        grid[mi5][best2[1]] = 'O';
        grid[mi5][best2[2]] = cc;
        mc[mi5] = this.mcost(mi5);
        dc[best2[1]] = this.dcost(best2[1]);
        dc[best2[2]] = this.dcost(best2[2]);
        anyApplied = true;
      }
    }
    return anyApplied;
  };
  ZoneSolver.prototype.polish = function (rnd, rounds, deadline) {
    if (rounds === undefined) rounds = 6;
    for (var rr = 0; rr < rounds; rr++) {
      if (deadline !== null && deadline !== undefined && nowSec() > deadline) break;
      var changed = false;
      for (var k = 0; k < 4; k++) {
        if (deadline !== null && deadline !== undefined && nowSec() > deadline) break;
        if (this.repairPass()) changed = true;
        else break;
      }
      var before = this.totalCost();
      this.anneal(rnd, 3000, 180.0, 0.2, deadline);
      var after = this.totalCost();
      if (!changed && after >= before - 1e-9) break;
    }
  };
  ZoneSolver.prototype.kick = function (rnd, k) {
    if (k === undefined) k = 3;
    var BASE = ['D', 'E', 'N', 'X', 'O'];
    for (var i = 0; i < k; i++) {
      var mi = rnd.randrange(this.n), d = rnd.randrange(this.D);
      if (this.locked[mi][d]) continue;
      var bm = this.blocked_m[mi][d];
      var cands = [];
      for (var ci = 0; ci < BASE.length; ci++) {
        var ch = BASE[ci];
        if (ch === 'D' && (bm & 1)) continue;
        if (ch === 'E' && (bm & 2)) continue;
        if (ch === 'N' && (bm & 4)) continue;
        if (ch === 'X' && (bm & 8)) continue;
        cands.push(ch);
      }
      if (cands.length) this.grid[mi][d] = cands[rnd.randrange(cands.length)];
    }
  };
  ZoneSolver.prototype.solve = function (seed, iters, tries, T0, T1, softStop, deadline, kickLimit) {
    if (iters === undefined) iters = 14 * 1000;
    if (tries === undefined) tries = 4;
    if (T0 === undefined) T0 = 1000.0;
    if (T1 === undefined) T1 = 0.3;
    if (softStop === undefined) softStop = 600.0;
    var rnd = makeRng(seed);
    this.cut_by_deadline = false;
    if (!this.feasible_guess) {
      tries = Math.min(tries, 2);
      if (kickLimit !== undefined && kickLimit !== null) kickLimit = Math.min(kickLimit, 2);
    }
    var best = null, bestTotal = null;
    if (this.anchor !== null) tries = 1;
    for (var t = 0; t < Math.max(1, tries); t++) {
      if (t > 0 && deadline !== null && deadline !== undefined && nowSec() > deadline) { this.cut_by_deadline = true; break; }
      if (t === 0 && this.anchor !== null) this.grid = this.anchor.map(function (r) { return r.slice(); });
      else this.grid = this.initGrid(rnd);
      var tot = this.anneal(rnd, iters, T0, T1, deadline);
      if (deadline === null || deadline === undefined || nowSec() <= deadline) this.polish(rnd, 6, deadline);
      tot = this.totalCost();
      var hv = this.hardViolations();
      var score = [hv, tot];
      if (bestTotal === null || cmpKey(score, bestTotal) < 0) {
        bestTotal = score;
        best = this.grid.map(function (r2) { return r2.slice(); });
      }
      if (hv === 0 && tot < softStop) break;
      if (deadline !== null && deadline !== undefined && nowSec() > deadline) { this.cut_by_deadline = true; break; }
    }
    var kicks = 0;
    if (kickLimit === undefined || kickLimit === null) kickLimit = this.feasible_guess ? 20 : 2;
    while (bestTotal[0] > 0 && kicks < kickLimit) {
      if (deadline !== null && deadline !== undefined && nowSec() > deadline) { this.cut_by_deadline = true; break; }
      kicks++;
      this.grid = best.map(function (r3) { return r3.slice(); });
      this.kick(rnd, 3 + kicks % 3);
      this.anneal(rnd, Math.max(6000, Math.floor(iters / 2)), 1500.0, 0.25, deadline);
      if (deadline === null || deadline === undefined || nowSec() <= deadline) this.polish(rnd, 6, deadline);
      tot = this.totalCost();
      hv = this.hardViolations();
      if (cmpKey([hv, tot], bestTotal) < 0) {
        bestTotal = [hv, tot];
        best = this.grid.map(function (r4) { return r4.slice(); });
      }
    }
    this.grid = best;
    return bestTotal;
  };

  function outCode(ch) { if (ch === 'O') return 'OFF'; if (ch === 'X') return '11'; return ch; }
  function inCodeOut(code) { if (code === 'OFF') return 'O'; if (code === '11') return 'X'; return code; }

  /* ---------------- 구역 조각 풀이 · 전체 흐름 ---------------- */
  function applyZone11Support(c, full, zone) {
    var support = {};
    var zOk = c.zones[zone] || [];
    if (!zOk.length) return support;
    for (var d = 0; d < c.N; d++) {
      var date = c.dates[d].date;
      var have = {};
      for (var i = 0; i < zOk.length; i++) { var cc = full[zOk[i].id][d]; if (cc === 'D' || cc === 'E' || cc === 'N') have[cc] = 1; }
      var kinds = ['D', 'E', 'N'];
      for (var ki = 0; ki < kinds.length; ki++) {
        var kind = kinds[ki];
        if (have[kind]) continue;
        var cands = zOk.filter(function (m) { return full[m.id][d] === '11' && cellMoveOk(c, full, m, d, kind, zone); });
        cands.sort(cmpSen);
        if (!cands.length) continue;
        var w = cands[0];
        full[w.id][d] = kind;
        var key = w.id + '|' + date;
        var tip = '구역 내 11 지원: ' + zone + ' 11 → ' + kind + ' 결원 커버 · ' + w.name;
        support[key] = { key: key, memberId: w.id, name: w.name, fromZone: zone, fromCode: '11', toZone: zone, toShift: kind,
          zone: zone, date: date, wd: c.dates[d].wd, hireDate: w.hireDate || '', basis: '구역 내 11 지원', source: 'same11', message: tip, tip: tip };
      }
    }
    var sup2 = applyCross11Support(c, full);
    Object.keys(sup2 || {}).forEach(function (k) {
      var sp = sup2[k];
      if (sp.toZone === zone && !support[k]) support[k] = sp;
    });
    return support;
  }
  function zoneView(c, zone, gridPart, prevGrid) {
    var idx = ZONES_MAIN.indexOf(zone);
    var full = {};
    c.members.forEach(function (m) { if (m.role !== 'zone') full[m.id] = memberFixed(c, m); });
    applyHelperPlanToGrid(c, full);   /* v1.7.14 — helper N 사전 계획 */
    var pg = (prevGrid && typeof prevGrid === 'object') ? prevGrid : {};
    for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
      var z = ZONES_MAIN[zi];
      var mems = c.zones[z] || [];
      if (!mems.length) continue;
      if (z === zone) {
        mems.forEach(function (m) {
          var g = gridPart[m.id];
          full[m.id] = (Array.isArray(g) && g.length === c.N) ? g.slice() : new Array(c.N).fill('OFF');
        });
      } else if (zi < idx) {
        var have = mems.every(function (m) { return Array.isArray(pg[m.id]) && pg[m.id].length === c.N; });
        if (have) mems.forEach(function (m) { full[m.id] = pg[m.id].slice(); });
        else fabricateZoneGrid(c, z, full);
      } else fabricateZoneGrid(c, z, full);
    }
    var v = {};
    for (var k in c) if (Object.prototype.hasOwnProperty.call(c, k)) v[k] = c[k];
    v.members = c.members.filter(function (m) { return m.role !== 'zone' || m.zone === zone; });
    return { v: v, full: full };
  }
  function fabricateZoneGrid(c, zone, out) {
    if (!out) out = {};
    var mems = c.zones[zone] || [];
    for (var i = 0; i < mems.length; i++) {
      var id = mems[i].id;
      if (i === 0) out[id] = new Array(c.N).fill('D');
      else if (i === 1) out[id] = new Array(c.N).fill('E');
      else if (i === 2) out[id] = new Array(c.N).fill('N');
      else out[id] = new Array(c.N).fill('OFF');
    }
    return out;
  }
  function zoneValidateState(c, zone, gridPart, prevGrid, overrides) {
    var zv = zoneView(c, zone, gridPart, prevGrid);
    var v = zv.v, full = zv.full;
    var sup = applyZone11Support(c, full, zone);
    helperPlanSupport(c, full, sup);   /* v1.7.14 — helper 사전 계획 support 기록 */
    applyNightSupport(v, full, sup);   /* v1.7.14 — 남은 빈 N 날만 helper 블록(중복 금지 · 모든 날 기록) */
    var res = validateGrid(v, full, overrides, (sup && Object.keys(sup).length) ? sup : null);
    (c.zones[zone] || []).forEach(function (m) {
      if (full[m.id] && Array.isArray(gridPart[m.id])) gridPart[m.id] = full[m.id].slice();
    });
    var val = res.validation;
    var items = [];
    (val.hard || []).forEach(function (h) { if (h.type === '인원미달' && h.zone === zone) items.push({ zone: zone, date: h.date, need: h.need }); });
    (val.cover || []).forEach(function (cv) {
      if (cv.zone !== zone || cv.status === 'covered') return;
      var date = cv.date;
      if (!chiefBlankReasons(c, date, zone, 'E').length) return;
      items.push({ zone: zone, date: date, need: 'E' });
    });
    var zoneMids = {}; (c.zones[zone] || []).forEach(function (m) { zoneMids[m.id] = 1; });
    var memberHard = (val.hard || []).filter(function (h) { return zoneMids[h.memberId]; });
    return { val: val, items: items, memberHard: memberHard };
  }
  function solveZonePart(c, zone, seed, iters, deadline, prevGrid, sliceNo, selectBest) {
    var mems = c.zones[zone];
    var grid = {};
    c.members.forEach(function (m) { if (m.role !== 'zone') grid[m.id] = memberFixed(c, m); });
    applyHelperPlanToGrid(c, grid);   /* v1.7.14 — helper N 사전 계획 */
    var need = 3 * c.N;
    if (!mems || !mems.length) return { grid: grid, info: null };
    var zs = new ZoneSolver(c, zone, mems);
    if (zs.n === 0) return { grid: grid, info: null };
    if (zs.T === 0) {
      mems.forEach(function (m) { grid[m.id] = new Array(c.N).fill('OFF'); });
      return { grid: grid, info: { k11: 0, slots11: [], shortage: need, targets: zs.targets, notes: zs.notes } };
    }
    var bestRows = null, bestScore = null;
    var zoneChar = zone.charCodeAt(0);
    for (var attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0 && deadline !== null && deadline !== undefined && nowSec() > deadline) break;
      var kl = (selectBest && attempt === 0) ? 6 : undefined;
      zs.solve(seed + zoneChar * 131 + attempt * 7919 + (parseInt(sliceNo || 0, 10) * 104729), iters, 4, undefined, undefined, undefined, deadline, kl);
      var hv = zs.hardViolations();
      if (selectBest) {
        var gpart = {};
        mems.forEach(function (m, mi) { gpart[m.id] = zs.grid[mi].map(outCode); });
        var vs = zoneValidateState(c, zone, gpart, prevGrid);
        var score = [vs.items.length + vs.memberHard.length, zs.totalCost()];
        if (bestScore === null || cmpKey(score, bestScore) < 0) { bestScore = score; bestRows = zs.grid.map(function (r) { return r.slice(); }); }
        if (hv === 0 || !zs.feasible_guess) break;
      } else if (hv === 0 || !zs.feasible_guess) { bestRows = zs.grid.map(function (r) { return r.slice(); }); break; }
      else bestRows = zs.grid.map(function (r) { return r.slice(); });
    }
    if (bestRows !== null) zs.grid = bestRows;
    mems.forEach(function (m, mi) { grid[m.id] = zs.grid[mi].map(outCode); });
    var info = { k11: zs.k11, shortage: zs.shortage, targets: zs.targets,
      slots11: c.dates.filter(function (dt, d) { return zs.grid.some(function (row) { return row[d] === 'X'; }); }).map(function (dt) { return dt.date; }),
      notes: zs.notes };
    return { grid: grid, info: info };
  }
  function solveAll(c, seed, iters, deadline) {
    var grid = {}, solverInfo = {};
    c.members.forEach(function (m) { if (m.role !== 'zone') grid[m.id] = memberFixed(c, m); });
    applyHelperPlanToGrid(c, grid);   /* v1.7.14 — helper N 사전 계획 */
    for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
      var z = ZONES_MAIN[zi];
      var mems = c.zones[z] || [];
      if (!mems.length) continue;
      var r = solveZonePart(c, z, seed, iters, deadline);
      mems.forEach(function (m) { if (r.grid[m.id]) grid[m.id] = r.grid[m.id]; });
      if (r.info) solverInfo[z] = r.info;
    }
    return { grid: grid, solverInfo: solverInfo };
  }
  function unresolvedShortages(validation) {
    var items = [];
    (validation.hard || []).forEach(function (h) { if (h.type === '인원미달') items.push({ zone: h.zone, date: h.date, need: h.need }); });
    (validation.cover || []).forEach(function (cv) { if (cv.status !== 'covered') items.push({ zone: cv.zone, date: cv.date, need: 'E' }); });
    return items;
  }
  function dropCandsProxOrder(c, cands, items) {
    var tset = {};
    (items || []).forEach(function (it) { tset[String(it.date || '')] = 1; });
    var tDays = [];
    c.dates.forEach(function (dt, i) { if (tset[dt.date]) tDays.push(i); });
    if (!tDays.length || !cands.length) return cands;
    var prox = function (x) {
      var md2 = Infinity;
      for (var i = 0; i < tDays.length; i++) { var dd = Math.abs(x.d - tDays[i]); if (dd < md2) md2 = dd; }
      return md2 === 0 ? 0 : (md2 === 1 ? 1 : 2);
    };
    return cands.slice().sort(function (a, b) {
      var pa = prox(a), pb = prox(b);
      if (pa !== pb) return pa - pb;
      if (a.dropRank !== b.dropRank) return a.dropRank - b.dropRank;
      if (a.negsc !== b.negsc) return a.negsc - b.negsc;
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return a.nm < b.nm ? -1 : (a.nm > b.nm ? 1 : 0);
    });
  }
  function dropForZoneItems(c, zone, items, helpfulOnly) {
    var cands = wantedDropCandidates(c, zone);
    if (!cands.length) return 0;
    if (helpfulOnly) {
      var itemDates = {};
      (items || []).forEach(function (it) { itemDates[String(it.date || '')] = 1; });
      cands = cands.filter(function (cand) {
        var info = cand.info;
        if (info.kind !== 'leave') return false;
        if (leaveConsumesWork(info.code)) return true;
        return !!itemDates[c.dates[cand.d].date];
      });
      if (!cands.length) return 0;
    }
    cands = dropCandsProxOrder(c, cands, items);
    var ex = items[0];
    var why = zone + ' ' + md(String(ex.date || '')) + ' ' + ex.need + ' 미달 · 대체/분할 커버 불가';
    var didx = {};
    c.dates.forEach(function (dt, i) { didx[dt.date] = i; });
    var cnt = 0, applied = 0;
    for (var i = 0; i < cands.length; i++) {
      if (cnt >= items.length) break;
      var cand = cands[i];
      if (wantedEntryAt(c, cand.m, cand.d) === null) continue;
      var cause = items[0], bd = Infinity;
      for (var j = 0; j < items.length; j++) {
        var dd = Math.abs((didx[String(items[j].date || '')] || 0) - cand.d);
        if (dd < bd) { bd = dd; cause = items[j]; }
      }
      dropWantedEntry(c, cand.m, cand.d, cand.info, cand.cls, why, cause);
      cnt++; applied++;
    }
    return applied;
  }
  function runSchedule(payload, maxSeconds) {
    var tStart = nowSec();
    var c = buildCtx(payload);
    var seed = parseInt(payload.seed, 10);
    if (isNaN(seed)) seed = 1 + Math.floor(Math.random() * 999999);
    var iters = parseInt(payload.iters, 10);
    iters = isNaN(iters) ? (14 * 1000) : Math.max(2000, Math.min(60 * 1000, iters));
    var budget = parseFloat(maxSeconds !== undefined && maxSeconds !== null ? maxSeconds : (payload.max_seconds || 6.5));
    if (isNaN(budget)) budget = 6.5;
    budget = Math.max(1.0, Math.min(budget, 30.0));
    var deadline = tStart + budget - 0.3;
    var grid = null, solverInfo = {}, res = null, rounds = 0, timedOut = false;
    while (rounds < 12) {
      if (rounds > 0 && nowSec() > deadline) { timedOut = true; break; }
      rounds++;
      var sa = solveAll(c, seed, iters, deadline);
      grid = sa.grid; solverInfo = sa.solverInfo;
      var support = applyCross11Support(c, grid);
      helperPlanSupport(c, grid, support);   /* v1.7.14 — helper 사전 계획 support 기록 */
      applyNightSupport(c, grid, support);   /* v1.7.14 — 남은 빈 N 날만 helper 블록(중복 금지 · 모든 날 기록) */
      res = validateGrid(c, grid, c.choi_ov || null, support);
      var unres = unresolvedShortages(res.validation);
      if (!unres.length) break;
      if (!c.allow_drop) break;
      var zoned = {};
      unres.forEach(function (u) { if (!zoned[u.zone]) zoned[u.zone] = []; zoned[u.zone].push(u); });
      var applied = 0;
      Object.keys(zoned).forEach(function (z) {
        var items = zoned[z];
        var cands = wantedDropCandidates(c, z);
        if (!cands.length) return;
        cands = dropCandsProxOrder(c, cands, items);
        var ex = items[0];
        var why = z + ' ' + md(String(ex.date || '')) + ' ' + ex.need + ' 미달 · 대체/분할 커버 불가';
        var cnt = 0;
        for (var i = 0; i < cands.length; i++) {
          if (cnt >= items.length) break;
          var cand = cands[i];
          if (wantedEntryAt(c, cand.m, cand.d) === null) continue;
          dropWantedEntry(c, cand.m, cand.d, cand.info, cand.cls, why);
          cnt++; applied++;
        }
      });
      if (applied === 0) break;
    }
    var out = {
      ok: true, target: c.target, seed: seed, dates: c.dates, grid: grid,
      info: { stdDays: c.stdDays, stdHours: c.stdHours, solver: solverInfo, unmatchedWanted: c.unmatched_wanted,
        rounds: rounds, timedOut: timedOut, phase: c.phase, allowDrop: c.allow_drop, elapsed: roundN(nowSec() - tStart, 3) },
      support: support
    };
    for (var k in res) if (Object.prototype.hasOwnProperty.call(res, k)) out[k] = res[k];
    return out;
  }
  function solveZoneRound(c, zone, seed, iters, deadline, startAttempt, resumedRows, variant, anchorRows, freeRearrange, relaxTarget, eHard) {
    var mems = c.zones[zone];
    var zs = new ZoneSolver(c, zone, mems);
    zs.relax_target = !!relaxTarget;
    zs.e_hard = !!eHard;
    if (anchorRows && zs.n > 0 && zs.T > 0 && !freeRearrange) zs.setAnchor(anchorRows);
    if (zs.n === 0 || zs.T === 0) {
      var rows0 = mems.map(function () { return new Array(c.N).fill('O'); });
      var grid0 = {};
      c.members.forEach(function (m) { if (m.role !== 'zone') grid0[m.id] = memberFixed(c, m); });
      applyHelperPlanToGrid(c, grid0);   /* v1.7.14 — helper N 사전 계획 */
      mems.forEach(function (m) { grid0[m.id] = new Array(c.N).fill('OFF'); });
      var info0 = { k11: 0, slots11: [], shortage: 3 * c.N, targets: zs.targets, notes: zs.notes };
      return { resolved: true, grid: grid0, info: info0, attempts_done: 3, last_rows: rows0, cut: false };
    }
    var attemptsDone = parseInt(startAttempt || 0, 10);
    var lastRows = resumedRows ? resumedRows.map(function (r) { return r.slice(); }) : null;
    var resolved = false, cut = false, maxAtt = 3;
    var inAnchorMode = !!anchorRows && !freeRearrange;
    if (attemptsDone >= maxAtt && lastRows !== null) resolved = true;
    var zoneChar = zone.charCodeAt(0);
    for (var attempt = attemptsDone; attempt < maxAtt; attempt++) {
      if (deadline !== null && deadline !== undefined && nowSec() > deadline) { cut = true; break; }
      var kl = attempt === 0 ? 6 : undefined;
      if (inAnchorMode) kl = 4;
      zs.solve(seed + zoneChar * 131 + attempt * 7919 + parseInt(variant || 0, 10) * 104729, iters, inAnchorMode ? 1 : 4, undefined, undefined, undefined, deadline, kl);
      if (zs.cut_by_deadline) { cut = true; break; }
      lastRows = zs.grid.map(function (r) { return r.slice(); });
      attemptsDone = attempt + 1;
      var hv = zs.hardViolations();
      if (hv === 0 || !zs.feasible_guess) { resolved = true; break; }
    }
    if (!cut && !resolved && attemptsDone >= maxAtt && lastRows !== null) resolved = true;
    if (!resolved) return { resolved: false, grid: null, info: null, attempts_done: attemptsDone, last_rows: lastRows, cut: cut };
    zs.grid = lastRows;
    var grid = {};
    c.members.forEach(function (m) { if (m.role !== 'zone') grid[m.id] = memberFixed(c, m); });
    applyHelperPlanToGrid(c, grid);   /* v1.7.14 — helper N 사전 계획 */
    mems.forEach(function (m, mi) { grid[m.id] = lastRows[mi].map(outCode); });
    var info = { k11: zs.k11, shortage: zs.shortage, targets: zs.targets,
      slots11: c.dates.filter(function (dt, d) { return lastRows.some(function (row) { return row[d] === 'X'; }); }).map(function (dt) { return dt.date; }),
      notes: zs.notes };
    return { resolved: true, grid: grid, info: info, attempts_done: attemptsDone, last_rows: lastRows, cut: cut };
  }
  function gridFromZoneRows(c, zone, rows) {
    var mems = c.zones[zone];
    var grid = {};
    c.members.forEach(function (m) { if (m.role !== 'zone') grid[m.id] = memberFixed(c, m); });
    applyHelperPlanToGrid(c, grid);   /* v1.7.14 — helper N 사전 계획 */
    mems.forEach(function (m, mi) { grid[m.id] = rows[mi].map(outCode); });
    return grid;
  }
  function zoneFinalAnchorFlow(c, zone, seed, iters, deadline, anchorRows, prevGrid, payload, tStart, roundsDone, resumeAttempts, resumedRows) {
    var mems = c.zones[zone];
    var idxOfDate = {};
    c.dates.forEach(function (dt, i) { idxOfDate[dt.date] = i; });
    var astate = (payload.anchorState && typeof payload.anchorState === 'object') ? payload.anchorState : {};
    var step = astate.step || 'check';
    var dropRounds = parseInt(astate.dropRounds || 0, 10) || 0;
    var freeTried = !!astate.freeTried;
    var triedRestore = Array.isArray(astate.triedRestore) ? astate.triedRestore.slice() : [];
    var grid = null, solverInfo = null, rounds = 0, timedOut = false, lastItems = null, lastMemberHard = null;
    var resumeRowsOut = {}, retryVariant = false;
    var pvariant = parseInt(payload.variant || 0, 10) || 0;
    while (rounds + roundsDone < 40) {
      if (deadline !== null && deadline !== undefined && nowSec() > deadline) { timedOut = true; break; }
      if (step === 'check') {
        step = 'solveA';
        rounds++;
        grid = gridFromZoneRows(c, zone, anchorRows);
        solverInfo = { anchor: true, mode: 'check' };
        var vs0 = zoneValidateState(c, zone, grid, prevGrid, c.choi_ov || null);
        lastItems = vs0.items; lastMemberHard = vs0.memberHard;
        if (!vs0.items.length) { step = c.dropped.length ? 'restore' : 'done'; if (step === 'done') break; }
        continue;
      }
      if (step === 'solveA' || step === 'solveB') {
        var free = step === 'solveB';
        var rr = solveZoneRound(c, zone, seed, iters, deadline, resumeAttempts, resumedRows, pvariant, anchorRows, free);
        if (!rr.resolved) {
          timedOut = true;
          resumeAttempts = rr.attempts_done;
          if (rr.last_rows !== null) mems.forEach(function (m, mi) { resumeRowsOut[m.id] = rr.last_rows[mi].map(outCode); });
          break;
        }
        resumeAttempts = 0; resumedRows = null; resumeRowsOut = {};
        rounds++;
        grid = rr.grid; solverInfo = rr.info;
        var vs1 = zoneValidateState(c, zone, grid, prevGrid, c.choi_ov || null);
        lastItems = vs1.items; lastMemberHard = vs1.memberHard;
        if (!vs1.items.length && !vs1.memberHard.length) {
          step = c.dropped.length ? 'restore' : 'done';
          if (step === 'done') break;
          continue;
        }
        if (!c.allow_drop) { step = 'done'; break; }
        if (step === 'solveA' && (vs1.items.length || vs1.memberHard.length)) {
          if (!vs1.items.length) { step = 'solveB'; continue; }
          if (!freeTried) { freeTried = true; step = 'solveB'; continue; }
          var applied1 = dropForZoneItems(c, zone, vs1.items, false);
          if (applied1 === 0) {
            if (vs1.memberHard.length) { step = 'solveB'; retryVariant = true; }
            else step = 'done';
            break;
          }
          dropRounds++;
          step = 'solveA';
          continue;
        }
        if (vs1.memberHard.length && !vs1.items.length) { step = 'solveB'; retryVariant = true; break; }
        if (!vs1.items.length) { step = 'done'; break; }
        var applied2 = dropForZoneItems(c, zone, vs1.items, false);
        if (applied2 === 0) {
          if (vs1.memberHard.length) { step = 'solveB'; retryVariant = true; }
          else step = 'done';
          break;
        }
        dropRounds++;
        step = 'solveA';
        continue;
      }
      if (step === 'restore') {
        var zrecs = c.dropped.filter(function (x) { return x.zone === zone; });
        zrecs.sort(function (a, b) {
          var ra = -wantedClass(a.code).dropRank, rb = -wantedClass(b.code).dropRank;
          if (ra !== rb) return ra - rb;
          var da = String(a.date || ''), db = String(b.date || '');
          if (da !== db) return da < db ? -1 : 1;
          var na = String(a.name || ''), nb = String(b.name || '');
          return na < nb ? -1 : (na > nb ? 1 : 0);
        });
        var failedRankByDate = {};
        for (var ri = 0; ri < zrecs.length; ri++) {
          var rec = zrecs[ri];
          var key = rec.memberId + '|' + rec.date;
          if (triedRestore.indexOf(key) >= 0) continue;
          if (deadline !== null && deadline !== undefined && nowSec() > deadline - 0.7) break;
          var ds0 = String(rec.date || '');
          var rrank = wantedClass(rec.code).dropRank;
          if (failedRankByDate[ds0] !== undefined && failedRankByDate[ds0] > rrank) continue;
          triedRestore.push(key);
          var mid = String(rec.memberId || '');
          var di = idxOfDate[ds0];
          var w = (c.wanted_all[mid] && di !== undefined) ? c.wanted_all[mid][di] : null;
          if (!w) continue;
          if (w.kind === 'etc') { c.etc[mid][di] = w.etc; c.leave[mid][di] = null; }
          else { c.leave[mid][di] = w.code; c.etc[mid][di] = null; }
          c.dropped = c.dropped.filter(function (x) { return !(x.memberId === mid && x.date === ds0); });
          var ok = false;
          var freeTries = [false, true];
          for (var ft = 0; ft < freeTries.length; ft++) {
            var rr2 = solveZoneRound(c, zone, seed, iters, deadline, undefined, undefined, 0, anchorRows, freeTries[ft], freeTries[ft]);
            if (!rr2.resolved) break;
            var vs2 = zoneValidateState(c, zone, rr2.grid, prevGrid, c.choi_ov || null);
            if (!vs2.items.length && !vs2.memberHard.length) {
              grid = rr2.grid; solverInfo = rr2.info; lastItems = vs2.items; lastMemberHard = vs2.memberHard; ok = true; break;
            }
          }
          if (!ok) {
            var gv = 0;
            while (deadline !== null && deadline !== undefined && nowSec() < deadline - 0.55 && gv < 4) {
              var rr3 = solveZoneRound(c, zone, seed, iters, deadline, undefined, undefined, gv, null);
              gv++;
              if (!rr3.resolved) continue;
              var vs3 = zoneValidateState(c, zone, rr3.grid, prevGrid, c.choi_ov || null);
              if (!vs3.items.length && !vs3.memberHard.length) {
                grid = rr3.grid; solverInfo = rr3.info; lastItems = vs3.items; lastMemberHard = vs3.memberHard; ok = true; break;
              }
            }
          }
          if (ok) rounds++;
          else {
            c.leave[mid][di] = null; c.etc[mid][di] = null;
            c.dropped.push(rec);
            failedRankByDate[ds0] = Math.max(failedRankByDate[ds0] !== undefined ? failedRankByDate[ds0] : -99, rrank);
          }
        }
        step = 'done'; timedOut = false; resumeAttempts = 0; resumeRowsOut = {};
        break;
      }
      break;
    }
    if ((step === 'solveA' || step === 'solveB') && !timedOut && deadline !== null && deadline !== undefined && nowSec() > deadline) timedOut = true;
    var needMore = (!!timedOut || retryVariant) && rounds + roundsDone < 40;
    if (!needMore) { resumeAttempts = 0; resumeRowsOut = {}; }
    if (step === 'restore') step = 'done';
    return {
      ok: true, zone: zone, target: c.target, seed: seed, dates: c.dates, grid: grid, dropped: c.dropped,
      rounds: rounds + roundsDone, roundsThisCall: rounds, solver: solverInfo, timedOut: !!timedOut, needMore: !!needMore,
      resume: { attemptsDone: resumeAttempts, lastGrid: resumeRowsOut }, variant: 0,
      unresolved: (lastItems || []).length, memberHard: (lastMemberHard || []).length,
      phase: c.phase, allowDrop: c.allow_drop, anchored: true,
      anchorState: { step: step, dropRounds: dropRounds, triedRestore: triedRestore, freeTried: freeTried },
      elapsed: roundN(nowSec() - tStart, 3)
    };
  }
  function runScheduleZone(payload, maxSeconds) {
    var tStart = nowSec();
    if (maxSeconds === undefined || maxSeconds === null) maxSeconds = 5.5;
    var zone = String(payload.zone || '').trim();
    if (ZONES_MAIN.indexOf(zone) < 0) throw new Error('zone은 A구역/B구역/C구역 중 하나여야 해요');
    var budget = parseFloat(payload.max_seconds || maxSeconds);
    if (isNaN(budget)) budget = maxSeconds;
    budget = Math.max(1.0, Math.min(budget, 30.0));
    var deadline = tStart + budget - 0.35;
    var c = buildCtx(payload);
    var seed = parseInt(payload.seed, 10);
    if (isNaN(seed)) seed = 1 + Math.floor(Math.random() * 999999);
    var iters = parseInt(payload.iters, 10);
    iters = isNaN(iters) ? (14 * 1000) : Math.max(2000, Math.min(60 * 1000, iters));
    var prevGrid = (payload.prevGrid && typeof payload.prevGrid === 'object') ? payload.prevGrid : null;
    var prior = payload.priorDropped;
    if (Array.isArray(prior)) {
      c.dropped = prior.filter(function (x) { return x && typeof x === 'object' && x.memberId && x.date; }).map(function (x) { return JSON.parse(JSON.stringify(x)); });
      var idxOfDate = {};
      c.dates.forEach(function (dt, i) { idxOfDate[dt.date] = i; });
      c.dropped.forEach(function (x) {
        var mid = String(x.memberId || '');
        var di = idxOfDate[String(x.date || '')];
        if (c.leave[mid] && di !== undefined) { c.leave[mid][di] = null; c.etc[mid][di] = null; }
      });
    }
    var roundsDone = parseInt(payload.roundsDone || 0, 10) || 0;
    var resumeAttempts = parseInt(payload.resumeAttempts || 0, 10) || 0;
    var variant = parseInt(payload.variant || 0, 10) || 0;
    var resumedRows = null;
    var lastResume = payload.resumeLastGrid;
    if (resumeAttempts > 0 && lastResume && typeof lastResume === 'object') {
      var mems0 = c.zones[zone];
      var okResume = mems0.every(function (m) { return Array.isArray(lastResume[m.id]) && lastResume[m.id].length === c.N; });
      if (okResume) resumedRows = mems0.map(function (m) { return lastResume[m.id].map(inCodeOut); });
      else resumeAttempts = 0;
    }
    var anchorRows = null;
    var anchorIn = payload.anchorGrid;
    if (anchorIn && typeof anchorIn === 'object') {
      var memsZ = c.zones[zone];
      if (memsZ.length && memsZ.every(function (m) { return Array.isArray(anchorIn[m.id]) && anchorIn[m.id].length === c.N; })) {
        anchorRows = memsZ.map(function (m) { return anchorIn[m.id].map(function (x) { return inCodeOut(canonCode(x)); }); });
      }
    }
    if (c.is_final && anchorRows !== null) {
      return zoneFinalAnchorFlow(c, zone, seed, iters, deadline, anchorRows, prevGrid, payload, tStart, roundsDone, resumeAttempts, resumedRows);
    }
    var grid = null, solverInfo = null, rounds = 0, timedOut = false, lastItems = null, lastMemberHard = null;
    var resumeRowsOut = {}, blockedNoCands = false;
    var anchorRoundPending = (anchorRows !== null && roundsDone === 0 && variant === 0);
    while (rounds + roundsDone < 12) {
      if ((rounds > 0 || resumeAttempts > 0) && deadline !== null && deadline !== undefined && nowSec() > deadline) { timedOut = true; break; }
      if (anchorRoundPending && rounds === 0 && resumeAttempts === 0) {
        anchorRoundPending = false;
        rounds++;
        grid = gridFromZoneRows(c, zone, anchorRows);
        solverInfo = { anchor: true };
        var vsA = zoneValidateState(c, zone, grid, prevGrid, c.choi_ov || null);
        lastItems = vsA.items; lastMemberHard = vsA.memberHard;
        if (!vsA.items.length) break;
        if (!c.allow_drop) break;
        var appliedA = dropForZoneItems(c, zone, vsA.items, false);
        if (appliedA === 0) { blockedNoCands = true; break; }
        continue;
      }
      var rr = solveZoneRound(c, zone, seed, iters, deadline, resumeAttempts, resumedRows, variant, anchorRows);
      if (!rr.resolved) {
        timedOut = true;
        resumeAttempts = rr.attempts_done;
        if (rr.last_rows !== null) {
          var mems = c.zones[zone];
          mems.forEach(function (m, mi) { resumeRowsOut[m.id] = rr.last_rows[mi].map(outCode); });
        }
        break;
      }
      rounds++;
      grid = rr.grid; solverInfo = rr.info;
      resumeAttempts = 0; resumedRows = null; resumeRowsOut = {};
      var vs = zoneValidateState(c, zone, grid, prevGrid, c.choi_ov || null);
      lastItems = vs.items; lastMemberHard = vs.memberHard;
      if (!vs.items.length) break;
      if (!c.allow_drop) break;
      var applied = dropForZoneItems(c, zone, vs.items, false);
      if (applied === 0) { blockedNoCands = true; break; }
    }
    var needMore = (timedOut || !!(lastMemberHard && lastMemberHard.length) || (c.allow_drop && !!(lastItems && lastItems.length) && !blockedNoCands)) && rounds + roundsDone < 12;
    if (!needMore) { resumeAttempts = 0; resumeRowsOut = {}; }
    return {
      ok: true, zone: zone, target: c.target, seed: seed, dates: c.dates, grid: grid, dropped: c.dropped,
      rounds: rounds + roundsDone, roundsThisCall: rounds, solver: solverInfo, timedOut: !!timedOut, needMore: !!needMore,
      resume: { attemptsDone: resumeAttempts, lastGrid: resumeRowsOut }, variant: variant,
      unresolved: (lastItems || []).length, memberHard: (lastMemberHard || []).length,
      phase: c.phase, allowDrop: c.allow_drop, anchored: anchorRows !== null,
      elapsed: roundN(nowSec() - tStart, 3)
    };
  }
  function runFinalize(payload) {
    var c = buildCtx(payload);
    var rawGrid = payload.grid || {};
    var grid = {};
    c.members.forEach(function (m) {
      var g = rawGrid[m.id];
      if (!Array.isArray(g) || g.length !== c.N) g = new Array(c.N).fill('OFF');
      grid[m.id] = g.map(function (x) { return canonCode(x); });
    });
    c.members.forEach(function (m) {
      for (var d = 0; d < c.N; d++) {
        if (c.leave[m.id][d]) grid[m.id][d] = grid[m.id][d] === c.leave[m.id][d] ? grid[m.id][d] : grid[m.id][d];
      }
    });
    var prior = payload.priorDropped;
    if (Array.isArray(prior)) {
      c.dropped = prior.filter(function (x) { return x && typeof x === 'object' && x.memberId && x.date; }).map(function (x) { return JSON.parse(JSON.stringify(x)); });
      var idxOfDate = {};
      c.dates.forEach(function (dt, i) { idxOfDate[dt.date] = i; });
      c.dropped.forEach(function (x) {
        var mid = String(x.memberId || '');
        var di = idxOfDate[String(x.date || '')];
        if (c.leave[mid] && di !== undefined) { c.leave[mid][di] = null; c.etc[mid][di] = null; }
      });
    }
    if (c.choi_commits.length && c.chief) grid[c.chief.id] = chiefSchedule(c, c.chief);
    applyHelperPlanToGrid(c, grid);   /* v1.7.14 — helper N 사전 계획(대타 지정일 제외) */
    var support = applyCross11Support(c, grid);
    helperPlanSupport(c, grid, support);   /* v1.7.14 — helper 사전 계획 support 기록 */
    applyNightSupport(c, grid, support);   /* v1.7.14 — 남은 빈 N 날만 helper 블록(중복 금지 · 모든 날 기록) */
    var ovMerged = {};
    Object.keys(c.choi_ov || {}).forEach(function (k) { ovMerged[k] = c.choi_ov[k]; });
    if (payload.overrides && typeof payload.overrides === 'object') Object.keys(payload.overrides).forEach(function (k) { ovMerged[k] = payload.overrides[k]; });
    var res = validateGrid(c, grid, Object.keys(ovMerged).length ? ovMerged : null, support);
    var solvers = (payload.solver && typeof payload.solver === 'object') ? payload.solver : {};
    var rounds = Math.max(1, parseInt(payload.rounds || 1, 10) || 1);
    var info = { stdDays: c.stdDays, stdHours: c.stdHours, solver: solvers, unmatchedWanted: c.unmatched_wanted, rounds: rounds, phase: c.phase, allowDrop: c.allow_drop };
    var out = { ok: true, target: c.target, seed: payload.seed, dates: c.dates, grid: grid, info: info, support: support,
      phase: c.phase, allowDrop: c.allow_drop, choiCommits: c.choi_commits };
    for (var k in res) if (Object.prototype.hasOwnProperty.call(res, k)) out[k] = res[k];
    return out;
  }

  /*__NEXT__*/
  /* ---------------- 검증 · 통계 ---------------- */
  function dateOfIdx(c, d) { return c.dates[d].date; }
  /* v1.7.13 — ☑ N 가능을 명시적으로 체크(true)한 총괄·술기·chief 인원의 N 지원.
     · 구역(zone) 팀원만 보는 ZoneSolver 밖에 있는 역할이라, 구역 N 이 비는 날(인력 부족)에만 투입한다.
     · canNight === false(기본)면 c.n_helpers 에 없다 → 기존과 똑같이 N=0.
     · 총괄·chief 는 C구역(소아) 절대 제외 — A·B구역 N 결원만 지원한다.
     · 지원 칸도 그 사람의 연속근무(5일)·휴식(660분)·N 연속/월상한·N 다음날 규칙을 quickMemberHard + restMinutes 로 확인한다.
       (1~nMax 일 연속 N 블록으로 바꿔 — 총괄·술기·chief 는 블록 끝 1~2일을 N 으로 바꾸는 형태가 자연스럽다) */
  function applyNightSupport(c, grid, support) {
    if (!support || typeof support !== 'object') support = {};
    if (!c.n_helpers || !c.n_helpers.length) return support;
    function helperCoversZone(hid, di, z) {
      var date = c.dates[di].date, key = hid + '|' + date;
      var sp = support[key];
      return !!(sp && sp.source === 'nightsupport' && sp.toShift === 'N' && sp.toZone === z && grid[hid] && grid[hid][di] === 'N');
    }
    function zoneHasN(z, di) {
      /* v1.7.14 — 구역 자체 N + 구역원 support + '어느 helper 가 이 구역 N 으로 지원한 날' 까지 모두 '이미 채워짐' 으로 본다 */
      var date = c.dates[di].date;
      var zm = c.zones[z] || [];
      for (var i = 0; i < zm.length; i++) {
        var zmid = zm[i].id;
        if (grid[zmid] && grid[zmid][di] === 'N' && !c.leave[zmid][di]) return true;
        var zsp = support[zmid + '|' + date];
        if (zsp && zsp.toShift === 'N' && grid[zmid] && grid[zmid][di] === 'N') return true;
      }
      for (var hi = 0; hi < c.n_helpers.length; hi++) if (helperCoversZone(c.n_helpers[hi].id, di, z)) return true;
      return false;
    }
    function addSup(h, z, di, oldCode) {
      var ddate = c.dates[di].date, key = h.id + '|' + ddate;
      if (support[key]) return;
      var basis = '☑ N 가능 체크(' + h.zone + ')';
      support[key] = { key: key, memberId: h.id, name: h.name, fromZone: h.zone, fromCode: oldCode || '', toZone: z, toShift: 'N',
        zone: z, date: ddate, wd: c.dates[di].wd, hireDate: h.hireDate || '', basis: basis, source: 'nightsupport',
        message: 'N 지원: ' + h.zone + (oldCode ? ' ' + oldCode : '') + ' → ' + z + ' N 결원 커버 · ' + h.name + ' (' + basis + ')',
        tip: 'N 지원: ' + h.zone + (oldCode ? ' ' + oldCode : '') + ' → ' + z + ' ' + c.dates[di].wd + ' N 결원 커버 · ' + h.name + ' (' + basis + ')' };
    }
    var nMaxRun = (c.rules && c.rules.nMax) ? (parseInt(c.rules.nMax, 10) || 3) : 3;
    for (var d = 0; d < c.N; d++) {
      for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
        var z = ZONES_MAIN[zi];
        if (z === 'C구역') continue;   /* 총괄·술기·chief 는 C구역(소아) 절대 제외 */
        if (!(c.zones[z] || []).length) continue;
        if (zoneHasN(z, d)) continue;
        var done = false;
        /* 1) 이미 N 이 된 helper 칸(다른 구역 지원 없는 칸)이 있으면 그 칸을 이 구역 N 으로 기록 */
        for (var h0 = 0; h0 < c.n_helpers.length; h0++) {
          var hh = c.n_helpers[h0];
          if (!grid[hh.id] || grid[hh.id][d] !== 'N') continue;
          if (support[hh.id + '|' + c.dates[d].date]) continue;
          if (c.leave[hh.id][d]) continue;
          addSup(hh, z, d, '');
          done = true; break;
        }
        if (done) continue;
        /* 2) 새 helper N 블록(1~nMax 연속 · d 포함) — M1: 블록의 '모든 날 k' 에서 이 구역 N(다른 helper 포함) 여부를 검사해
              이미 N 인 날이 하나라도 있으면 블록 기각 · 배정한 모든 날에 support 기록(구역 N 중복 0 · 기록 누락 0).
              M4: 대표 대타(choiCommitDates) 지정일·연계일(choi_ov)은 절대 덮어쓰지 않는다. */
        for (var hi = 0; hi < c.n_helpers.length && !done; hi++) {
          var h = c.n_helpers[hi];
          for (var len = nMaxRun; len >= 1 && !done; len--) {
            for (var st = d - len + 1; st <= d && !done; st++) {
              if (st < 0 || st + len > c.N) continue;
              var okAll = true;
              for (var k = st; k < st + len; k++) {
                var ds = c.dates[k].date;
                if (zoneHasN(z, k)) { okAll = false; break; }
                var ck = grid[h.id][k];
                if (ck === 'N' || c.leave[h.id][k] || support[h.id + '|' + ds]) { okAll = false; break; }
                if (ck !== 'OFF' && !isWork(ck)) { okAll = false; break; }
                if (c.etc[h.id][k] && (c.blocked[h.id][k] & 4)) { okAll = false; break; }
                if (c.choi_ov && c.choi_ov[h.id + '|' + ds] !== undefined) { okAll = false; break; }
              }
              if (!okAll) continue;
              var trial = grid[h.id].slice();
              for (var k2 = st; k2 < st + len; k2++) trial[k2] = 'N';
              if (quickMemberHard(c, h, trial).length) continue;
              var prevC = st === 0 ? c.boundary[h.id].lastCode : grid[h.id][st - 1];
              if (prevC && isWork(prevC) && prevC !== 'N') { var rm = restMinutes(c, prevC, 'N'); if (rm !== null && rm < 660) continue; }
              var nextC = st + len < c.N ? grid[h.id][st + len] : null;
              if (nextC && nextC !== 'N' && isWork(nextC)) { var rm2 = restMinutes(c, 'N', nextC); if (rm2 !== null && rm2 < 660) continue; }
              for (var k3 = st; k3 < st + len; k3++) {
                var oldCode = grid[h.id][k3];
                grid[h.id][k3] = 'N';
                addSup(h, z, k3, oldCode);
              }
              done = true;
            }
          }
        }
      }
    }
    return support;
  }
  function restMinutes(c, prevCode, nextCode) {
    var st = c.rules.shiftTimes || {};
    function span(code) {
      var t = st[code] || DEFAULT_RULES.shiftTimes[code];
      if (!t) return null;
      var a = parseHm(t[0]), b = parseHm(t[1]);
      if (a === null || b === null) {
        var dd = DEFAULT_RULES.shiftTimes[code];
        if (!dd) return null;
        a = parseHm(dd[0]); b = parseHm(dd[1]);
      }
      if (a === null || b === null) return null;
      if (b <= a) b += 1440;
      return [a, b];
    }
    var s1 = span(prevCode), s2 = span(nextCode);
    if (!s1 || !s2) return null;
    return 1440 + s2[0] - s1[1];
  }
  function quickMemberHard(c, m, seq) {
    var N = c.N, mid = m.id, b = c.boundary[mid], issues = [];
    for (var d = 0; d < N; d++) {
      var ch = seq[d], lv = c.leave[mid][d];
      if (lv && ch !== lv) issues.push(['원티드미반영', d]);
      var e = c.etc[mid][d];
      if (e && isWork(ch) && (c.conflict(ch, e) || (c.blocked[mid][d] & (c.bit[ch] || 0)))) issues.push(['기타충돌', d]);
    }
    /* v1.7.14 — 대표 대타(choiCommitDates) 지정일·연계일과 격자가 다르면 하드 (M4 — N 지원 등이 대타를 덮어쓸 수 없게) */
    if (c.choi_ov) {
      for (var dCo = 0; dCo < N; dCo++) {
        var coQ = c.choi_ov[mid + '|' + c.dates[dCo].date];
        if (coQ !== undefined && canonCode(seq[dCo]) !== canonCode(coQ)) { issues.push(['대타불일치', dCo]); break; }
      }
    }
    var prev = b.lastCode;
    var postN = initPostN(prev, b.restAfterN || 0);
    for (var d1 = 0; d1 < N; d1++) {
      var ch1 = seq[d1];
      if (ch1 === 'N') postN = 2;
      else if (isWork(ch1)) {
        /* v1.7.17 — N→OFF/리오/무급→E만 허용: 직전 날이 실제 OFF·리오 또는 무급(0h) 비근무일 때만 postN === 1 의 E 복귀 통과
           (N→유급→E · D·11·9 등은 N뒤휴식부족) */
        var prevCh = d1 > 0 ? seq[d1 - 1] : prev;
        if (postN > 0 && !(d1 > 0 && seq[d1 - 1] === 'N') && !(d1 === 0 && prev === 'N') && !(postN === 1 && ch1 === 'E' && isUnpaidRestCell(prevCh))) issues.push(['N뒤휴식부족', d1]);
        postN = 0;
      } else { if (postN > 0 && isUnpaidRestCell(ch1)) postN--; }
    }
    for (var d2 = 0; d2 < N; d2++) {
      var ch2 = seq[d2], p = d2 === 0 ? prev : seq[d2 - 1];
      if (p === 'N' && isWork(ch2) && ch2 !== 'N') issues.push(['N다음날근무', d2]);
      if (p === 'E' && (ch2 === 'D' || ch2 === '11' || ch2 === 'X')) issues.push([ch2 === 'D' ? 'E→D' : 'E→11', d2]);
      if ((p === '11' || p === 'X') && ch2 === 'D') issues.push(['11→D', d2]);
    }
    var cur = (prev === 'D' || prev === 'E' || prev === 'N' || prev === 'WORK' || prev === '11' || prev === 'X') ? b.streak : 0;
    var runLen = cur;
    for (var d3 = 0; d3 < N; d3++) {
      if (isPaidWorkForStreak(seq[d3])) { runLen++; if (runLen > c.rules.maxStreak) { issues.push(['연속근무초과', d3]); break; } }
      else runLen = 0;
    }
    var run = prev === 'N' ? b.nRun : 0;
    var runStart = prev === 'N' ? -b.nRun : null;
    for (var d4 = 0; d4 <= N; d4++) {
      var ch4 = d4 < N ? seq[d4] : 'END';
      if (ch4 === 'N') { if (run === 0) runStart = d4; run++; }
      else { if (run > 0 && runStart !== null && run > c.rules.nMax) issues.push(['N연속초과', runStart >= 0 ? runStart : 0]); run = 0; runStart = null; }
    }
    var nsum = 0; for (var q = 0; q < N; q++) if (seq[q] === 'N') nsum++;
    if (nsum > (c.rules.nMaxMonth !== undefined ? c.rules.nMaxMonth : 8)) issues.push(['N월상한초과', null]);
    if (m.zone === 'C구역' && c.c_ok(m) === false) {
      for (var d5 = 0; d5 < N; d5++) if (isWork(seq[d5]) && !c.leave[mid][d5]) { issues.push(['C구역자격', null]); break; }
    }
    /* v1.7.13 — ☑ N 가능 해제(canNight === false) 팀원은 N 배정 금지 */
    if (m.canNight === false) {
      for (var dN1 = 0; dN1 < N; dN1++) if (seq[dN1] === 'N' && !c.leave[mid][dN1]) { issues.push(['나이트제외', dN1]); break; }
    }
    return issues;
  }
  function cellMoveOk(c, grid, w, d, kind, targetZone) {
    var wid = w.id;
    if (targetZone === 'C구역' && !c.is_peds_ok(w, dateOfIdx(c, d))) return false;
    if (targetZone === 'A구역' && !c.is_a_ok(w, dateOfIdx(c, d))) return false;
    var seq = grid[wid].slice();
    seq[d] = kind;
    if (quickMemberHard(c, w, seq).length) return false;
    var prevC = d === 0 ? c.boundary[wid].lastCode : grid[wid][d - 1];
    var nextC = d + 1 < c.N ? grid[wid][d + 1] : null;
    if (isWork(prevC)) { var rm = restMinutes(c, prevC, kind); if (rm !== null && rm < 660) return false; }
    if (nextC && isWork(nextC)) { var rm2 = restMinutes(c, kind, nextC); if (rm2 !== null && rm2 < 660) return false; }
    return true;
  }
  function cross11Candidates(c, grid, z, kind, d) {
    var out = [];
    for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
      var zp = ZONES_MAIN[zi];
      if (zp === z) continue;
      var mems = c.zones[zp] || [];
      for (var i = 0; i < mems.length; i++) {
        var w = mems[i];
        if (grid[w.id][d] !== '11') continue;
        if (cellMoveOk(c, grid, w, d, kind, z)) out.push(w);
      }
    }
    out.sort(cmpSen);
    return out;
  }
  function applyCross11Support(c, grid) {
    var support = {};
    for (var d = 0; d < c.N; d++) {
      var date = c.dates[d].date;
      for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
        var z = ZONES_MAIN[zi];
        var mems = c.zones[z] || [];
        if (!mems.length) continue;
        var kinds = ['D', 'E', 'N'];
        for (var ki = 0; ki < kinds.length; ki++) {
          var kind = kinds[ki];
          var already = false;
          for (var mi = 0; mi < mems.length; mi++) {
            if (grid[mems[mi].id][d] === kind && !support[mems[mi].id + '|' + date]) { already = true; break; }
          }
          if (already) continue;
          var cands = cross11Candidates(c, grid, z, kind, d);
          if (!cands.length) continue;
          var w = cands[0], wid = w.id, zp2 = w.zone, hire = w.hireDate || '';
          grid[wid][d] = kind;
          var basis;
          if (z === 'A구역') basis = 'A구역 가능 체크 · 최고 선임(임용일 ' + hire + ' 기준)';
          else if (z === 'C구역') basis = '소아 가능 체크';
          else basis = '최고 선임(임용일 ' + hire + ' 기준)';
          var tip = '타 구역 지원: 원래 ' + zp2 + ' 11 → ' + z + ' ' + kind + ' 결원 커버 · ' + w.name + ' · ' + basis;
          var key = wid + '|' + date;
          support[key] = { key: key, memberId: wid, name: w.name, fromZone: zp2, fromCode: '11', toZone: z, toShift: kind,
            zone: z, date: date, wd: c.dates[d].wd, hireDate: hire, basis: basis, source: 'cross11',
            message: '타 구역 지원: 원래 ' + zp2 + ' 11 → ' + z + ' ' + kind + ' 결원 커버 · ' + w.name + ' (' + basis + ')', tip: tip };
        }
      }
    }
    return support;
  }
  function subCandidates(c, grid, z, d, kind) {
    var out = [], seen = {};
    function add(w) {
      if (seen[w.id]) return;
      seen[w.id] = 1;
      if (cellMoveOk(c, grid, w, d, kind, z)) out.push(w);
    }
    (c.zones[z] || []).forEach(function (w) {
      var cell = grid[w.id][d];
      if (cell === '11' || (!isWork(cell) && !c.leave[w.id][d])) {
        if (w.zone === 'C구역' && c.c_ok(w) === false) return;
        add(w);
      }
    });
    for (var zi = 0; zi < ZONES_MAIN.length; zi++) {
      var zp = ZONES_MAIN[zi];
      if (zp === z) continue;
      (c.zones[zp] || []).forEach(function (w) { if (grid[w.id][d] === '11') add(w); });
    }
    out.sort(cmpSen);
    return out;
  }

  function validateGrid(c, grid, overrides, support) {
    var hard = [], pending = [], cover = [], warnings = [], notes = [], badges = {};
    function addBadge(mid, date, badge, kind, tip) { badges[mid + '|' + date] = { badge: badge, kind: kind, tip: tip }; }
    var members = c.members, N = c.N, dates = c.dates, rules = c.rules;
    var maxStreak = rules.maxStreak, nMin = rules.nMin, nMax = rules.nMax, weekDays = rules.weekDays;

    var supportEff = {}, supportByDz = {};
    if (support && typeof support === 'object') {
      var dateIdx0 = {};
      dates.forEach(function (dt, i) { dateIdx0[dt.date] = i; });
      Object.keys(support).forEach(function (kk) {
        var sp = support[kk];
        if (!sp || typeof sp !== 'object') return;
        var parts = String(kk).split('|');
        var mid0 = String(sp.memberId || parts[0]);
        var date0 = String(sp.date || (parts.length > 1 ? parts[1] : ''));
        var di0 = dateIdx0[date0];
        if (di0 === undefined || !grid[mid0]) return;
        var toShift0 = String(sp.toShift || '');
        if (!toShift0 || grid[mid0][di0] !== toShift0) return;
        var sp2 = {}; Object.keys(sp).forEach(function (k2) { sp2[k2] = sp[k2]; });
        sp2.key = mid0 + '|' + date0; sp2.memberId = mid0; sp2.date = date0;
        supportEff[mid0 + '|' + date0] = sp2;
        var tz = String(sp2.toZone || '');
        if (tz) {
          var dzk = date0 + '|' + tz;
          if (!supportByDz[dzk]) supportByDz[dzk] = {};
          supportByDz[dzk][toShift0] = (supportByDz[dzk][toShift0] || 0) + 1;
        }
      });
    }
    /* v1.7.13 — support 없이 검증할 때도(빠른 확정 등) ☑ N 가능 체크된 총괄·술기·chief 의 N 칸이
       A·B구역 N 결원을 메우면 N 지원으로 자동 인정한다 (C구역(소아) 은 지원 대상에서 제외 — 절대 제외 규칙 유지).
       명시 support(nightsupport) 와 겹치지 않게 이미 N 지원이 있는 구역·날은 건너뛴다. */
    (function autoNightSupport() {
      if (!c.n_helpers || !c.n_helpers.length) return;
      for (var az = 0; az < dates.length; az++) {
        var adate = dates[az].date;
        for (var azi = 0; azi < ZONES_MAIN.length; azi++) {
          var azone = ZONES_MAIN[azi];
          if (azone === 'C구역') continue;
          var azmem = c.zones[azone] || [];
          if (!azmem.length) continue;
          var adzk = adate + '|' + azone;
          if (supportByDz[adzk] && supportByDz[adzk].N) continue;
          var ahas = false;
          for (var ami = 0; ami < azmem.length; ami++) if (grid[azmem[ami].id] && grid[azmem[ami].id][az] === 'N') { ahas = true; break; }
          if (ahas) continue;
          for (var ahi = 0; ahi < c.n_helpers.length; ahi++) {
            var ah = c.n_helpers[ahi];
            var akey = ah.id + '|' + adate;
            if (supportEff[akey]) continue;
            if (!grid[ah.id] || grid[ah.id][az] !== 'N') continue;
            var asup = { key: akey, memberId: ah.id, name: ah.name, fromZone: ah.zone, fromCode: '', toZone: azone, toShift: 'N',
              zone: azone, date: adate, wd: dates[az].wd, hireDate: ah.hireDate || '', basis: '☑ N 가능 체크(' + ah.zone + ')', source: 'nightsupport',
              message: 'N 지원: ' + ah.zone + ' → ' + azone + ' N 결원 커버 · ' + ah.name + ' (☑ N 가능 체크)',
              tip: 'N 지원: ' + ah.zone + ' → ' + azone + ' ' + dates[az].wd + ' N 결원 커버 · ' + ah.name + ' (☑ N 가능 체크)' };
            supportEff[akey] = asup;
            if (!supportByDz[adzk]) supportByDz[adzk] = {};
            supportByDz[adzk].N = (supportByDz[adzk].N || 0) + 1;
            break;
          }
        }
      }
    })();
    /* v1.7.14 — 나이트는 무조건 배정: 구역별 N 수용력(정규 N 가능 × nMaxMonth + helper 지원 N)이 한 달 N 일수보다
       작으면 '강제 초과 구역' — 월 상한 초과는 경고로 표시하고(숨기지 않음), 정규 인원 초과분이 균등한도(ceil)를 넘는 편중만 하드로 본다. */
    var maxNMonthAll = rules.nMaxMonth !== undefined ? rules.nMaxMonth : 8;
    var nForcedZone = {}, nEligByZone = {}, nHelperByZone = {};
    ZONES_MAIN.forEach(function (zf) {
      var zmf = (c.zones[zf] || []).filter(function (m0z) { return m0z.role === 'zone' && m0z.canNight !== false && !(zf === 'C구역' && c.c_ok(m0z) === false); });
      nEligByZone[zf] = zmf.length;
      var hn = 0;
      Object.keys(supportEff).forEach(function (kf) {
        var spf = supportEff[kf];
        if (spf && spf.source === 'nightsupport' && spf.toShift === 'N' && spf.toZone === zf) hn++;
      });
      nHelperByZone[zf] = hn;
      nForcedZone[zf] = (zmf.length > 0) && (zmf.length * maxNMonthAll + hn < N);
    });
    function dstr(i) { return dates[i].date; }
    function ws(i) { return md(dates[i].date) + ' ' + dates[i].wd; }

    for (var mi = 0; mi < members.length; mi++) {
      var m = members[mi], mid = m.id;
      var seq = (grid[mid] || new Array(N).fill('OFF')).map(function (x) { return String(x || 'OFF'); });
      if (seq.length < N) seq = seq.concat(new Array(N - seq.length).fill('OFF'));
      grid[mid] = seq;
      var name = m.name, b = c.boundary[mid], prev = b.lastCode;
      var postN = initPostN(prev, b.restAfterN || 0);
      var lastND = null;
      for (var d = 0; d < N; d++) {
        var chn = seq[d];
        if (chn === 'N') { postN = 2; lastND = d; }
        else if (isWork(chn)) {
          /* v1.7.17 — N→OFF/리오/무급→E만 허용: 직전 날이 실제 OFF·리오 또는 무급(0h) 비근무일 때만 postN === 1 의 E 복귀 하드 0
             (N→유급→E · D·11·9 등 다른 근무는 N뒤휴식부족) */
          var prevCh = d > 0 ? seq[d - 1] : prev;
          if (postN > 0 && !(d > 0 && seq[d - 1] === 'N') && !(d === 0 && prev === 'N') && !(postN === 1 && chn === 'E' && isUnpaidRestCell(prevCh))) {
            var given = 2 - postN;
            var ln = lastND !== null ? ws(lastND) : '전달 N 블록';
            hard.push({ type: 'N뒤휴식부족', memberId: mid, name: name, date: dstr(d),
              message: name + ' · ' + ln + ' N 블록 뒤 휴식 ' + given + '일만에 ' + ws(d) + ' ' + chn + ' 복귀 — N→유급→E · N→OFF→D/11 금지 (N→OFF/리오/무급→E만 허용)' });
          }
          postN = 0;
        } else { if (postN > 0 && isUnpaidRestCell(chn)) postN--; }
      }
      for (var d1 = 0; d1 < N; d1++) {
        var ch = seq[d1];
        if (d1 === 0) {
          if (prev === 'N' && isWork(ch)) hard.push({ type: 'N다음날근무', memberId: mid, name: name, date: dstr(d1), message: name + ' · 전달 말일 N 다음날인 ' + ws(d1) + '에 ' + ch + ' 배정 (OFF/리오만 가능)' });
        } else {
          if (seq[d1 - 1] === 'N' && isWork(ch) && ch !== 'N') hard.push({ type: 'N다음날근무', memberId: mid, name: name, date: dstr(d1), message: name + ' · ' + ws(d1 - 1) + ' N 다음날 ' + ws(d1) + '에 ' + ch + ' 배정 (OFF/리오만 가능)' });
        }
        if (d1 === 0) {
          if (prev === 'E' && ch === 'D') hard.push({ type: 'E→D', memberId: mid, name: name, date: dstr(d1), message: name + ' · 전달 말일 E 다음날인 ' + ws(d1) + '에 D 배정 (E→D 금지)' });
          if (prev === 'E' && ch === '11') hard.push({ type: 'E→11', memberId: mid, name: name, date: dstr(d1), message: name + ' · 전달 말일 E 다음날인 ' + ws(d1) + '에 11 배정 (E→11 금지)' });
          if ((prev === '11' || prev === 'X') && ch === 'D') hard.push({ type: '11→D', memberId: mid, name: name, date: dstr(d1), message: name + ' · 전달 말일 11 다음날인 ' + ws(d1) + '에 D 배정 (11→D 금지)' });
        } else {
          if (seq[d1 - 1] === 'E' && ch === 'D') hard.push({ type: 'E→D', memberId: mid, name: name, date: dstr(d1), message: name + ' · ' + ws(d1 - 1) + ' E 다음날 ' + ws(d1) + '에 D 배정 (E→D 금지)' });
          if (seq[d1 - 1] === 'E' && ch === '11') hard.push({ type: 'E→11', memberId: mid, name: name, date: dstr(d1), message: name + ' · ' + ws(d1 - 1) + ' E 다음날 ' + ws(d1) + '에 11 배정 (E→11 금지)' });
          if ((seq[d1 - 1] === '11' || seq[d1 - 1] === 'X') && ch === 'D') hard.push({ type: '11→D', memberId: mid, name: name, date: dstr(d1), message: name + ' · ' + ws(d1 - 1) + ' 11 다음날 ' + ws(d1) + '에 D 배정 (11→D 금지)' });
        }
      }
      var cur = (prev === 'D' || prev === 'E' || prev === 'N' || prev === 'WORK' || prev === '11' || prev === 'X') ? b.streak : 0;
      var carry = cur > 0;
      var startD = carry ? 0 : null;
      var runLen = cur;
      for (var d2 = 0; d2 < N; d2++) {
        if (isPaidWorkForStreak(seq[d2])) {
          if (runLen === 0) startD = d2;
          runLen++;
          if (runLen === maxStreak + 1) {
            var sTxt = (startD === 0 && carry) ? ('전달부터 이어짐 · ' + ws(startD) + '~' + ws(d2)) : (ws(startD) + '~' + ws(d2));
            hard.push({ type: '연속근무초과', memberId: mid, name: name, date: dstr(d2), message: name + ' · ' + sTxt + ' 연속 ' + runLen + '일 근무 (최대 ' + maxStreak + '일)' });
          }
        } else { runLen = 0; carry = false; startD = null; }
      }
      var run = 0, runStart = null;
      if (prev === 'N') { run = b.nRun; runStart = -b.nRun; }
      for (var d3 = 0; d3 <= N; d3++) {
        var ch3 = d3 < N ? seq[d3] : 'END';
        if (ch3 === 'N') { if (run === 0) runStart = d3; run++; }
        else {
          if (run > 0) {
            if (run > nMax) {
              if (runStart !== null && runStart < 0) hard.push({ type: 'N연속초과', memberId: mid, name: name, date: dstr(0), message: name + ' · 전달 말일부터 이어진 N ' + run + '연속 (최대 ' + nMax + '일)' });
              else hard.push({ type: 'N연속초과', memberId: mid, name: name, date: dstr(runStart), message: name + ' · ' + ws(runStart) + '부터 N ' + run + '연속 (최대 ' + nMax + '일)' });
            }
            run = 0; runStart = null;
          }
        }
      }
      var ncnt = 0; for (var q = 0; q < N; q++) if (seq[q] === 'N') ncnt++;
      var maxNMonth = rules.nMaxMonth !== undefined ? rules.nMaxMonth : 8;
      if (ncnt > maxNMonth) {
        var zfM = (m.role === 'zone') ? m.zone : null;
        var forcedM = !!(zfM && nForcedZone[zfM]);
        if (forcedM) {
          /* 월 상한 초과가 불가피(나이트 무조건 배정) — 경고로 숨기지 않고 표시. 초과 분산이 균등 한도(ceil)를 넘으면 하드 */
          var eligM = nEligByZone[zfM] || 0, helpM = nHelperByZone[zfM] || 0;
          var shareHi = eligM > 0 ? Math.ceil((N - helpM) / eligM) : maxNMonth;
          if (ncnt > shareHi) {
            hard.push({ type: 'N월상한초과', memberId: mid, name: name, message: name + ' · 이번 달 N ' + ncnt + '개 (월 최대 ' + maxNMonth + '개 초과 · 균등 상한 ' + shareHi + '개 초과)' });
          } else {
            warnings.push({ type: 'N월상한초과', memberId: mid, name: name, date: dstr(0),
              message: name + ' · 이번 달 N ' + ncnt + '개 (월 최대 ' + maxNMonth + '개 초과) — 나이트 필수 배정으로 월 상한(' + maxNMonth + '개) 초과 발생 — 추가 N 가능/지원 체크 권장' });
          }
        } else {
          hard.push({ type: 'N월상한초과', memberId: mid, name: name, message: name + ' · 이번 달 N ' + ncnt + '개 (월 최대 ' + maxNMonth + '개 초과)' });
        }
      }
      for (var d4 = 0; d4 < N; d4++) {
        var lv = c.leave[mid][d4];
        if (lv && seq[d4] !== lv) {
          var ovk = mid + '|' + dstr(d4);
          if (m.role === 'chief' && overrides && overrides[ovk] !== undefined && (String(overrides[ovk]) === 'D' || String(overrides[ovk]) === 'E' || String(overrides[ovk]) === '10')) {
            warnings.push({ type: '강제대타원티드', memberId: mid, name: name, date: dstr(d4), message: name + ' · ' + ws(d4) + ' 원티드 ' + lv + ' → 실제 ' + seq[d4] + ' (강제 대타 — 원티드 미반영)' });
          } else {
            hard.push({ type: '원티드미반영', memberId: mid, name: name, date: dstr(d4), message: name + ' · ' + ws(d4) + ' 원티드 ' + lv + ' → 실제 ' + seq[d4] });
          }
        }
        var e = c.etc[mid][d4];
        if (e && isWork(seq[d4]) && c.conflict(seq[d4], e)) {
          var tinfo = e.timeText ? (' (' + e.timeText + ')') : ' (시간 미기재·종일 제외)';
          hard.push({ type: '기타충돌', memberId: mid, name: name, date: dstr(d4), message: name + ' · ' + ws(d4) + ' 기타' + tinfo + '와 ' + seq[d4] + ' 근무 시간 충돌' });
        }
        /* v1.7.14 — 대표 대타(choiCommitDates) 지정일·연계일과 격자 불일치 → 하드 (M4) */
        if (c.choi_ov && c.choi_ov[mid + '|' + dstr(d4)] !== undefined) {
          var choiExp = canonCode(c.choi_ov[mid + '|' + dstr(d4)]);
          if (seq[d4] !== choiExp) {
            hard.push({ type: '대타불일치', memberId: mid, name: name, date: dstr(d4),
              message: name + ' · ' + ws(d4) + ' 대표 대타 지정(' + choiExp + ')인데 격자에 ' + seq[d4] + ' 배정' });
          }
        }
      }
      var role = m.role;
      if (role === 'chief') {
        for (var d5 = 0; d5 < N; d5++) {
          var ch5 = seq[d5];
          if (c.leave[mid][d5]) {
            if (overrides && (overrides[mid + '|' + dstr(d5)] === 'D' || overrides[mid + '|' + dstr(d5)] === 'E' || overrides[mid + '|' + dstr(d5)] === '10')
              && (ch5 === 'D' || ch5 === 'E' || ch5 === '10') && ch5 !== c.leave[mid][d5]) {
              addBadge(mid, dstr(d5), '대타', 'sub', name + ' 강제 대타 근무(' + ch5 + ') — ' + ws(d5));
            }
            continue;
          }
          if (ch5 === 'N') {   /* v1.7.13 — ☑ N 가능 체크(true)면 chief 도 N 허용 (평일 9·주말 OFF 규칙은 그대로) */
            if (m.canNight !== true) hard.push({ type: '나이트금지', memberId: mid, name: name, date: dstr(d5), message: name + ' · ' + ws(d5) + ' N 배정 (나이트 절대 금지 · N=0)' });
          }
          else if (c.is_hol[d5]) {
            if (ch5 === 'D' || ch5 === 'E') addBadge(mid, dstr(d5), '대타', 'sub', name + ' 대타 근무(' + ch5 + ') — ' + ws(d5));
            else if (ch5 !== 'OFF') hard.push({ type: '고정규칙위반', memberId: mid, name: name, date: dstr(d5), message: name + ' · 토·일·공휴일 ' + ws(d5) + '에 ' + ch5 + ' (기본 OFF 고정)' });
          } else {
            if (ch5 === '9') { /* ok */ }
            else if (ch5 === 'D' || ch5 === 'E') addBadge(mid, dstr(d5), '대타', 'sub', name + ' 대타 근무(' + ch5 + ') — 평일 9 대신');
            else if (ch5 === '10') addBadge(mid, dstr(d5), '대타', 'sub', name + ' E 대타 후 10시 출근 — ' + ws(d5));
            else if (ch5 === 'OFF' && c.etc[mid][d5]) { /* v1.7.2 — 시간 지정 기타 원티드(회의·점검 등)로 그날 평일 9를 비운 것은 고정규칙 예외 */ }
            else if (ch5 === 'OFF') hard.push({ type: '고정규칙위반', memberId: mid, name: name, date: dstr(d5), message: name + ' · 평일 ' + ws(d5) + ' OFF (평일 9 고정 · 원티드 휴가가 아니면 위반)' });
            else hard.push({ type: '고정규칙위반', memberId: mid, name: name, date: dstr(d5), message: name + ' · 평일 ' + ws(d5) + '에 ' + ch5 + ' (평일 9 고정, 대타는 D/E·E대타 다음 날 10만)' });
          }
        }
      } else if (role === 'fixed9') {
        for (var d6 = 0; d6 < N; d6++) {
          var ch6 = seq[d6];
          if (c.leave[mid][d6] || c.etc[mid][d6]) continue;   /* v1.7.2 — 시간 지정 기타 원티드도 고정 예외 */
          if (ch6 === 'N' && m.canNight === true) continue;   /* v1.7.13 — ☑ N 가능 체크(true)면 술기(fixed9) 도 N 허용 */
          if (c.is_hol[d6]) { if (ch6 !== 'OFF') hard.push({ type: '고정규칙위반', memberId: mid, name: name, date: dstr(d6), message: name + ' · 토·일·공휴일 ' + ws(d6) + '에 ' + ch6 + ' (OFF 고정)' }); }
          else if (ch6 !== '9') hard.push({ type: '고정규칙위반', memberId: mid, name: name, date: dstr(d6), message: name + ' · 평일 ' + ws(d6) + '에 ' + ch6 + ' (평일 9 고정)' });
        }
      } else if (role === 'dayevening') {
        for (var d7 = 0; d7 < N; d7++) {
          var ch7 = seq[d7];
          if (c.leave[mid][d7]) continue;
          if (ch7 === 'N') {   /* v1.7.13 — ☑ N 가능 체크(true)면 총괄(dayevening) 도 N 허용 */
            if (m.canNight !== true) hard.push({ type: '나이트금지', memberId: mid, name: name, date: dstr(d7), message: name + ' · ' + ws(d7) + ' N 배정 (D/E 중심 · N=0)' });
          }
          else if (ch7 === '9' || ch7 === '10' || ch7 === '12') warnings.push({ type: '역할참고', memberId: mid, name: name, date: dstr(d7), message: name + ' · ' + ws(d7) + ' ' + ch7 + ' 근무 (D/E·11 중심 역할)' });
          /* v1.7.13 — 11 은 총괄(dayevening) 정상 근무 코드(D·E·11 위주) — 참고 경고 대상에서 제외 */
        }
      } else if (role === 'zone') {
        if (m.canNight === false) {   /* v1.7.13 — ☑ N 가능 해제 — N 하드 금지 */
          for (var dN2 = 0; dN2 < N; dN2++) if (seq[dN2] === 'N' && !c.leave[mid][dN2]) {
            hard.push({ type: '나이트제외', memberId: mid, name: name, date: dstr(dN2), message: name + ' · ' + ws(dN2) + ' N 배정 (☑ N 가능 해제 — N 제외)' });
          }
        }
        if (m.zone === 'C구역' && c.c_ok(m) === false) {
          for (var d8 = 0; d8 < N; d8++) if (isWork(seq[d8]) && !c.leave[mid][d8]) {
            hard.push({ type: 'C구역자격', memberId: mid, name: name, date: dstr(d8), message: name + ' · 소아 가능 미체크인데 ' + ws(d8) + ' ' + seq[d8] + ' 배정' });
            break;
          }
        }
        if (m.zone === 'A구역' && c.a_ok(m) === false) {
          for (var d9 = 0; d9 < N; d9++) if (isWork(seq[d9]) && !c.leave[mid][d9]) {
            hard.push({ type: 'A구역자격', memberId: mid, name: name, date: dstr(d9), message: name + ' · A구역 가능 미체크인데 ' + ws(d9) + ' ' + seq[d9] + ' 배정' });
            break;
          }
        }
      }
    }
    /* v1.7.14 — 강제 초과 구역 요약 경고(숨기지 않음) */
    ZONES_MAIN.forEach(function (zf) {
      if (!nForcedZone[zf]) return;
      var helperN = (zf !== 'C구역') ? (c.n_helpers || []).length : 0;
      warnings.push({ type: 'N월상한초과', zone: zf,
        message: zf + ' · 나이트 필수 배정으로 월 상한(' + maxNMonthAll + '개) 초과 발생 — 추가 N 가능/지원 체크 권장 (N 가능 ' + nEligByZone[zf] + '명 · 한 달 N ' + N + '일' + (helperN ? ' · ☑ N 가능 helper ' + helperN + '명' : '') + ')' });
    });
    if (Object.keys(supportEff).length) {
      var mmap = {}; members.forEach(function (m2) { mmap[m2.id] = m2; });
      Object.keys(supportEff).forEach(function (k3) {
        var sp3 = supportEff[k3];
        var mm = mmap[String(sp3.memberId || '')];
        if (!mm) return;
        if (sp3.source === 'nightsupport') return;   /* v1.7.13 — ☑ N 가능 체크된 총괄·술기·chief 의 N 지원은 A/C구역 자격(A구역 가능·소아 가능) 대상이 아니다 (C구역은 지원 자체가 제외) */
        var tz3 = String(sp3.toZone || '');
        var dt3 = parseDateStr(sp3.date);
        if (tz3 === 'A구역' && c.a_ok(mm, dt3) === false) hard.push({ type: 'A구역자격', memberId: mm.id, name: mm.name, date: sp3.date, message: mm.name + ' · 타 구역 지원(' + tz3 + ' ' + sp3.toShift + ') — [A구역 가능] 체크 필요' });
        if (tz3 === 'C구역' && c.c_ok(mm, dt3) === false) hard.push({ type: 'C구역자격', memberId: mm.id, name: mm.name, date: sp3.date, message: mm.name + ' · 타 구역 지원(' + tz3 + ' ' + sp3.toShift + ') — [소아 가능] 체크 필요' });
      });
    }
    var chief = c.chief;
    var chiefGrid = chief ? grid[chief.id] : null;
    function zoneOffMembers(z, d) {
      var out = [];
      (c.zones[z] || []).forEach(function (m3) {
        if (c.leave[m3.id][d]) return;
        if (isWork(grid[m3.id][d])) return;
        if (m3.zone === 'C구역' && c.c_ok(m3) === false) return;
        out.push(m3);
      });
      return out;
    }
    function seniorWorker(d, exclude) {
      var best = null;
      members.forEach(function (m4) {
        if (exclude && m4.id === exclude.id) return;
        if (!isWork(grid[m4.id][d])) return;
        if (!parseDateStr(m4.hireDate)) return;
        if (best === null || cmpSen(m4, best) < 0) best = m4;
      });
      return best;
    }
    function qualifiedC(m5, d) { return c.c_ok(m5, dates[d].date); }
    var splitMarks = [];
    function fmtMin(mm) { mm = parseInt(mm, 10) % 1440; return pad2(Math.floor(mm / 60)) + ':' + pad2(mm % 60); }
    var eSt = parseHm(((rules.shiftTimes || {}).E || DEFAULT_RULES.shiftTimes.E)[0]);
    if (eSt === null) eSt = 15 * 60;
    var SPLIT_HOURS = 4;
    var SPLIT_WIN_D = fmtMin(eSt) + '~' + fmtMin(eSt + SPLIT_HOURS * 60);
    var SPLIT_WIN_N = fmtMin(eSt + SPLIT_HOURS * 60) + '~' + fmtMin(eSt + SPLIT_HOURS * 120);
    var SPLIT_META_D = { otLabel: 'E앞', otRole: 'D연장', otHours: SPLIT_HOURS, otWindow: SPLIT_WIN_D };
    var SPLIT_META_N = { otLabel: 'E뒤', otRole: 'N조기', otHours: SPLIT_HOURS, otWindow: SPLIT_WIN_N };
    var SPLIT_NOTE_NEXTD = '연장 D 다음 날 D (불가피 적용)';
    var splitOtCount = {}, splitBaseRec = {};
    members.forEach(function (m6) {
      splitBaseRec[m6.id] = (grid[m6.id] || []).reduce(function (a, x) { return a + (x !== ETC_CODE ? codeHours(x) : 0); }, 0);
      splitOtCount[m6.id] = 0;
    });
    function mk(obj) { var o = {}; Object.keys(obj).forEach(function (k) { o[k] = obj[k]; }); return o; }

    for (var dd = 0; dd < N; dd++) {
      var lacks = [];
      for (var zi2 = 0; zi2 < ZONES_MAIN.length; zi2++) {
        var z2 = ZONES_MAIN[zi2];
        var memsz = c.zones[z2] || [];
        if (!memsz.length) continue;
        var cnt = {};
        memsz.forEach(function (m7) { if (!supportEff[m7.id + '|' + dstr(dd)]) { var cc = grid[m7.id][dd]; cnt[cc] = (cnt[cc] || 0) + 1; } });
        var sc = supportByDz[dstr(dd) + '|' + z2];
        if (sc) Object.keys(sc).forEach(function (k4) { cnt[k4] = (cnt[k4] || 0) + sc[k4]; });
        ['D', 'E', 'N'].forEach(function (kind) { if ((cnt[kind] || 0) < 1) lacks.push([z2, kind]); });
      }
      var usedChief = false;
      var chiefCode = chiefGrid ? chiefGrid[dd] : null;
      if (chief && (chiefCode === 'D' || chiefCode === 'E')) {
        var cby = c.choi_commit_by_di || {};
        var cmToday = cby[dd];
        var match = null;
        if (cmToday && cmToday.zone) {
          for (var li = 0; li < lacks.length; li++) if (lacks[li][1] === chiefCode && lacks[li][0] === cmToday.zone) { match = li; break; }
        }
        if (match === null) {
          for (var li2 = 0; li2 < lacks.length; li2++) if (lacks[li2][1] === chiefCode && lacks[li2][0] !== 'C구역') { match = li2; break; }
        }
        if (match !== null) { lacks.splice(match, 1); usedChief = true; }
      }
      var chiefFree = !!chief && (chiefCode === 'OFF' || chiefCode === '9') && !c.leave[chief.id][dd] && !usedChief;
      for (var lk = 0; lk < lacks.length; lk++) {
        var z3 = lacks[lk][0], kind3 = lacks[lk][1];
        var date = dstr(dd);
        var offs = zoneOffMembers(z3, dd);
        var offNames = offs.map(function (m8) { return m8.name; });
        var itemMsg = z3 + ' · ' + ws(dd) + ' ' + kind3 + ' 인원 미달';
        var cand = { sameZone: offNames };
        if (z3 === 'A구역') {
          var subs = subCandidates(c, grid, 'A구역', dd, kind3);
          if (subs.length) {
            var sw = subs[0];
            cand.senior = { name: sw.name, hireDate: sw.hireDate || '', empNo: sw.empNo || '', zone: sw.zone, basis: '해당 근무시간 투입 가능 후보 중 임용일 기준 최고 선임' };
          } else cand.senior = null;
        }
        if (z3 === 'C구역') {
          var qOk = [], qUnknown = [], qNo = [];
          memsz = c.zones[z3] || [];
          memsz.forEach(function (m9) {
            if (isWork(grid[m9.id][dd])) return;
            if (c.leave[m9.id][dd]) return;
            var r = qualifiedC(m9, dd);
            if (r === true) qOk.push(m9.name);
            else if (r === null) qUnknown.push(m9.name);
            else qNo.push(m9.name);
          });
          cand.cQualified = qOk; cand.cUnknown = qUnknown; cand.cExcluded = qNo;
        }
        if (kind3 === 'N') {
          /* v1.7.13 — ☑ N 가능 해제(canNight === false) 로 N 후보에서 빠진 인원 · 남은 N 가능 인원을 함께 안내 */
          var nOkL = [], nNoL = [];
          (c.zones[z3] || []).forEach(function (m9n) {
            if (isWork(grid[m9n.id][dd])) return;
            if (c.leave[m9n.id][dd]) return;
            if (m9n.canNight === false) nNoL.push(m9n.name); else nOkL.push(m9n.name);
          });
          cand.nOk = nOkL; cand.nExcluded = nNoL;
          if (!nOkL.length) {
            var helperNote = (z3 === 'C구역') ? ' · C구역(소아)은 지원 제외' :
              ((c.n_helpers && c.n_helpers.length) ? ' · ☑ N 가능 체크된 총괄·술기 인원도 투입 불가(휴식·연속근무 규칙)' : ' · 승인·명단 [상세]에서 ☑ N 가능을 체크해 주세요');
            warnings.push({ type: 'N가능인원부족', date: date, zone: z3,
              message: z3 + ' · ' + ws(dd) + ' N 가능 인원 부족 — 이 날 N 가능한 ' + z3 + ' 팀원이 없어요' +
                (nNoL.length ? ' (☑ N 가능 해제: ' + nNoL.join(', ') + ')' : '') + helperNote });
          }
        }
        if ((kind3 === 'D' || kind3 === 'E') && z3 !== 'C구역') {
          if (chiefFree && c.phase !== 'final') {
            var msg = '최명재 대타 검토 후보 (' + ws(dd) + ' · ' + z3 + ' ' + kind3 + ') — 일정 확인 필요';
            pending.push({ type: 'chief_candidate', date: date, zone: z3, need: kind3, message: msg, candidates: cand, chiefEligible: true });
            if (kind3 === 'E') {
              var sp0 = splitSupporters(c, grid, z3, dd, splitOtCount, splitBaseRec);
              if (sp0.dw) {
                var tip0 = '최명재 대타 미이행 시: D(' + sp0.dw.name + ')' + (sp0.nw ? ('+N첫날(' + sp0.nw.name + ')') : ' 연장 (N 첫날 없음)');
                if (sp0.dwAlt) tip0 += ' · ' + SPLIT_NOTE_NEXTD;
                pending[pending.length - 1].fallback = tip0;
              }
            }
            chiefFree = false;
            continue;
          }
          if (kind3 === 'E') {
            var sp = splitSupporters(c, grid, z3, dd, splitOtCount, splitBaseRec);
            var dw = sp.dw, nw = sp.nw, dwAlt = sp.dwAlt;
            if (dw && nw) {
              var noteD = dwAlt ? SPLIT_NOTE_NEXTD : '';
              cover.push({
                type: 'e_split', date: date, zone: z3, chiefEligible: z3 !== 'C구역',
                message: 'E 공석 분할 커버: D(' + dw.name + ')+N첫날(' + nw.name + ')' + (noteD ? ' · ' + noteD : ''),
                dName: dw.name, nName: nw.name, status: 'covered', dId: dw.id, nId: nw.id, otHours: SPLIT_HOURS,
                dLabel: SPLIT_META_D.otLabel, dRole: SPLIT_META_D.otRole, dWindow: SPLIT_WIN_D,
                nLabel: SPLIT_META_N.otLabel, nRole: SPLIT_META_N.otRole, nWindow: SPLIT_WIN_N,
                dNextD: !!dwAlt, note: noteD, candidates: cand
              });
              splitMarks.push({ mid: dw.id, date: date, tip: 'E 공석 분할(연장) · ' + z3 + ' ' + ws(dd) + ' · +' + SPLIT_HOURS + 'h(E앞 ' + SPLIT_WIN_D + ')' + (noteD ? ' · ' + noteD : ''),
                meta: Object.assign(mk(SPLIT_META_D), { splitZone: z3, nextD: !!dwAlt, note: noteD, otSend: true }) });
              splitMarks.push({ mid: nw.id, date: date, tip: 'E 공석 분할(조기 출근) · ' + z3 + ' ' + ws(dd) + ' · +' + SPLIT_HOURS + 'h(E뒤 ' + SPLIT_WIN_N + ')',
                meta: Object.assign(mk(SPLIT_META_N), { splitZone: z3, otSend: true }) });
              splitOtCount[dw.id] = (splitOtCount[dw.id] || 0) + 1;
              splitOtCount[nw.id] = (splitOtCount[nw.id] || 0) + 1;
              if (dwAlt) warnings.push({ type: '분할연장다음날D', date: date, zone: z3, memberId: dw.id, name: dw.name,
                message: z3 + ' ' + ws(dd) + ' E 공석 분할 — ' + noteD + ' · D(' + dw.name + ') +' + SPLIT_HOURS + 'h 연장(19:00 종료) 후 다음 날 D(07:00 출근, 12시간 휴식)' });
            } else if (dw) {
              var noteD2 = dwAlt ? SPLIT_NOTE_NEXTD : '';
              cover.push({
                type: 'e_needs', date: date, zone: z3, chiefEligible: z3 !== 'C구역',
                message: 'E 공석 — N 첫날 아님 · 수동 조정 필요 (D ' + dw.name + ' 연장만 가능)' + (noteD2 ? ' · ' + noteD2 : ''),
                dName: dw.name, nName: '', status: 'needs_action', dId: dw.id, nId: '', otHours: SPLIT_HOURS,
                dLabel: SPLIT_META_D.otLabel, dRole: SPLIT_META_D.otRole, dWindow: SPLIT_WIN_D,
                dNextD: !!dwAlt, note: noteD2, candidates: cand
              });
              splitMarks.push({ mid: dw.id, date: date, tip: 'E 공석(연장) · ' + z3 + ' ' + ws(dd) + ' · +' + SPLIT_HOURS + 'h(E앞 ' + SPLIT_WIN_D + ')' + (noteD2 ? ' · ' + noteD2 : ''),
                meta: Object.assign(mk(SPLIT_META_D), { splitZone: z3, nextD: !!dwAlt, note: noteD2, otSend: false, otNeeds: true }) });
              splitOtCount[dw.id] = (splitOtCount[dw.id] || 0) + 1;
              if (dwAlt) warnings.push({ type: '분할연장다음날D', date: date, zone: z3, memberId: dw.id, name: dw.name,
                message: z3 + ' ' + ws(dd) + ' E 공석 연장 — ' + noteD2 + ' · D(' + dw.name + ') +' + SPLIT_HOURS + 'h 연장(19:00 종료) 후 다음 날 D(07:00 출근, 12시간 휴식)' });
            } else {
              cover.push({ type: 'e_needs', date: date, zone: z3, chiefEligible: z3 !== 'C구역',
                message: 'E 공석 — 분할 커버 불가 · 수동 조정 필요 (' + z3 + ' ' + ws(dd) + ')',
                dName: '', nName: '', status: 'needs_action', candidates: cand });
            }
            continue;
          }
          hard.push({ type: '인원미달', date: date, zone: z3, need: kind3, message: itemMsg + candSuffix(z3, cand), candidates: cand });
        } else if (kind3 === 'E') {
          var sp2 = splitSupporters(c, grid, z3, dd, splitOtCount, splitBaseRec);
          var dw2 = sp2.dw, nw2 = sp2.nw, dwAlt2 = sp2.dwAlt;
          if (dw2 && nw2) {
            var noteD3 = dwAlt2 ? SPLIT_NOTE_NEXTD : '';
            cover.push({
              type: 'e_split', date: date, zone: z3, chiefEligible: false,
              message: 'E 공석 분할 커버: D(' + dw2.name + ')+N첫날(' + nw2.name + ')' + (noteD3 ? ' · ' + noteD3 : ''),
              dName: dw2.name, nName: nw2.name, status: 'covered', dId: dw2.id, nId: nw2.id, otHours: SPLIT_HOURS,
              dLabel: SPLIT_META_D.otLabel, dRole: SPLIT_META_D.otRole, dWindow: SPLIT_WIN_D,
              nLabel: SPLIT_META_N.otLabel, nRole: SPLIT_META_N.otRole, nWindow: SPLIT_WIN_N,
              dNextD: !!dwAlt2, note: noteD3, candidates: cand
            });
            splitMarks.push({ mid: dw2.id, date: date, tip: 'E 공석 분할(연장) · ' + z3 + ' ' + ws(dd) + ' · +' + SPLIT_HOURS + 'h(E앞 ' + SPLIT_WIN_D + ')' + (noteD3 ? ' · ' + noteD3 : ''),
              meta: Object.assign(mk(SPLIT_META_D), { splitZone: z3, nextD: !!dwAlt2, note: noteD3, otSend: true }) });
            splitMarks.push({ mid: nw2.id, date: date, tip: 'E 공석 분할(조기 출근) · ' + z3 + ' ' + ws(dd) + ' · +' + SPLIT_HOURS + 'h(E뒤 ' + SPLIT_WIN_N + ')',
              meta: Object.assign(mk(SPLIT_META_N), { splitZone: z3, otSend: true }) });
            splitOtCount[dw2.id] = (splitOtCount[dw2.id] || 0) + 1;
            splitOtCount[nw2.id] = (splitOtCount[nw2.id] || 0) + 1;
            if (dwAlt2) warnings.push({ type: '분할연장다음날D', date: date, zone: z3, memberId: dw2.id, name: dw2.name,
              message: z3 + ' ' + ws(dd) + ' E 공석 분할 — ' + noteD3 + ' · D(' + dw2.name + ') +' + SPLIT_HOURS + 'h 연장(19:00 종료) 후 다음 날 D(07:00 출근, 12시간 휴식)' });
          } else if (dw2) {
            var noteD4 = dwAlt2 ? SPLIT_NOTE_NEXTD : '';
            cover.push({
              type: 'e_needs', date: date, zone: z3, chiefEligible: false,
              message: 'E 공석 — N 첫날 아님 · 수동 조정 필요 (D ' + dw2.name + ' 연장만 가능)' + (noteD4 ? ' · ' + noteD4 : ''),
              dName: dw2.name, nName: '', status: 'needs_action', dId: dw2.id, nId: '', otHours: SPLIT_HOURS,
              dLabel: SPLIT_META_D.otLabel, dRole: SPLIT_META_D.otRole, dWindow: SPLIT_WIN_D,
              dNextD: !!dwAlt2, note: noteD4, candidates: cand
            });
            splitMarks.push({ mid: dw2.id, date: date, tip: 'E 공석(연장) · ' + z3 + ' ' + ws(dd) + ' · +' + SPLIT_HOURS + 'h(E앞 ' + SPLIT_WIN_D + ')' + (noteD4 ? ' · ' + noteD4 : ''),
              meta: Object.assign(mk(SPLIT_META_D), { splitZone: z3, nextD: !!dwAlt2, note: noteD4, otSend: false, otNeeds: true }) });
            splitOtCount[dw2.id] = (splitOtCount[dw2.id] || 0) + 1;
            if (dwAlt2) warnings.push({ type: '분할연장다음날D', date: date, zone: z3, memberId: dw2.id, name: dw2.name,
              message: z3 + ' ' + ws(dd) + ' E 공석 연장 — ' + noteD4 + ' · D(' + dw2.name + ') +' + SPLIT_HOURS + 'h 연장(19:00 종료) 후 다음 날 D(07:00 출근, 12시간 휴식)' });
          } else {
            cover.push({ type: 'e_needs', date: date, zone: z3, chiefEligible: false,
              message: 'E 공석 — 분할 커버 불가 · 수동 조정 필요 (' + z3 + ' ' + ws(dd) + ')',
              dName: '', nName: '', status: 'needs_action', candidates: cand });
          }
        } else {
          hard.push({ type: '인원미달', date: date, zone: z3, need: kind3, message: itemMsg + candSuffix(z3, cand), candidates: cand });
        }
      }
    }
    for (var smi = 0; smi < splitMarks.length; smi++) {
      var sm = splitMarks[smi];
      var bkey = sm.mid + '|' + sm.date;
      var bb = badges[bkey];
      if (bb) {
        bb.badge = bb.badge + '½';
        bb.kind = bb.kind !== 'sub' ? 'half' : 'sub_half';
        bb.tip = bb.tip + ' · ' + sm.tip;
        Object.keys(sm.meta).forEach(function (k5) { bb[k5] = sm.meta[k5]; });
      } else {
        var nb = { badge: '½', kind: 'half', tip: sm.tip };
        Object.keys(sm.meta).forEach(function (k6) { nb[k6] = sm.meta[k6]; });
        badges[bkey] = nb;
      }
    }
    var otByMd = {};
    splitMarks.forEach(function (s2) { var k7 = s2.mid + '|' + s2.date; otByMd[k7] = (otByMd[k7] || 0) + 4; });
    Object.keys(supportEff).forEach(function (bk) {
      var sp4 = supportEff[bk];
      var tip4 = sp4.tip || sp4.message || '';
      var b0 = badges[bk];
      if (b0) b0.tip = b0.tip ? (b0.tip + ' · ' + tip4) : tip4;
      else badges[bk] = { badge: '지원', kind: 'support', tip: tip4 };
    });
    var weekHours = rules.weekHours !== undefined ? rules.weekHours : 40;
    var weekMaxHours = rules.weekMaxHours !== undefined ? rules.weekMaxHours : 52;
    for (var mj = 0; mj < members.length; mj++) {
      var mm2 = members[mj], mid2 = mm2.id, seq2 = grid[mid2];
      for (var w = 0; w < c.nweeks; w++) {
        var days = [];
        for (var d10 = 0; d10 < N; d10++) if (c.week_of[d10] === w) days.push(d10);
        if (!days.length) continue;
        var wd = 0; days.forEach(function (dx) { if (isWork(seq2[dx])) wd++; });
        var wh = wd * 8;
        days.forEach(function (dx) { wh += otByMd[mid2 + '|' + dstr(dx)] || 0; });
        var wrange = md(dstr(days[0])) + '~' + md(dstr(days[days.length - 1]));
        if (wh > weekMaxHours) hard.push({ type: '주최대시간초과', memberId: mid2, name: mm2.name, date: dstr(days[0]), message: mm2.name + ' · ' + wrange + ' 주 ' + wh + 'h (최대 ' + weekMaxHours + 'h 초과)' });
        else if (wh > weekHours) warnings.push({ type: '주40시간초과', memberId: mid2, name: mm2.name, date: dstr(days[0]), message: mm2.name + ' · ' + wrange + ' 주 ' + wd + '일 ' + wh + 'h 근무 (기본 ' + weekHours + 'h 초과 · 최대 ' + weekMaxHours + 'h 이내 · 연장 포함)' });
      }
      for (var d11 = 0; d11 < N; d11++) {
        if (seq2[d11] === '11' && c.is_hol[d11]) warnings.push({ type: '11주말', memberId: mid2, name: mm2.name, date: dstr(d11), message: mm2.name + ' · ' + ws(d11) + ' 11 근무 (11은 평일 우선 배치)' });
      }
      if (mm2.role === 'zone') {
        var work2 = 0, paid = 0, unpaidDays = 0;
        for (var d12 = 0; d12 < N; d12++) {
          if (isWork(seq2[d12]) && !c.leave[mid2][d12] && !(c.etc[mid2][d12] && seq2[d12] === 'OFF')) work2++;
          if (c.leave[mid2][d12] && leaveConsumesWork(c.leave[mid2][d12]) && codeHours(c.leave[mid2][d12]) > 0) paid++;
          if (c.leave[mid2][d12] && leaveConsumesWork(c.leave[mid2][d12]) && codeHours(c.leave[mid2][d12]) === 0) unpaidDays++;
        }
        var target = targetWorkdays(c, mid2);
        if (work2 !== target) warnings.push({ type: '근무일수차이', memberId: mid2, name: mm2.name, message: mm2.name + ' · 근무 ' + work2 + '일 (목표 ' + target + '일 · 차이 ' + (work2 >= target ? '+' : '') + (work2 - target) + '일)' });
        var rec = work2 * 8 + paid * 8;
        var expectedRec = c.stdHours - unpaidDays * 8;
        if (rec !== expectedRec) warnings.push({ type: '인정시간차이', memberId: mid2, name: mm2.name, message: mm2.name + ' · 월 인정 ' + rec + 'h (기준 ' + c.stdHours + 'h · ' + (rec >= c.stdHours ? '+' : '') + (rec - c.stdHours) + 'h, 무급 휴가 ' + unpaidDays + '일 반영 기대 ' + expectedRec + 'h)' });
      }
      var offCnt = 0; seq2.forEach(function (x) { if (x === 'OFF') offCnt++; });
      if (offCnt !== c.targetOff) {
        var recAll = seq2.reduce(function (a, x) { return a + (x !== ETC_CODE ? codeHours(x) : 0); }, 0);
        var unpaidDays2 = unpaidLeaveDaysSeq(seq2);
        var diffExclUnpaid = recAll - c.stdHours + unpaidDays2 * 8;
        warnings.push({ type: 'OFF일수편차', memberId: mid2, name: mm2.name, message: mm2.name + ': OFF ' + offCnt + '일 (기본 ' + c.targetOff + '일, 무급 근태 제외 ' + (diffExclUnpaid >= 0 ? '+' : '') + diffExclUnpaid + 'h)' });
      }
    }
    for (var mk2 = 0; mk2 < members.length; mk2++) {
      var m11 = members[mk2];
      if (m11.zone === 'C구역' && c.c_ok(m11) === false) {
        warnings.push({ type: 'C구역자격', memberId: m11.id, name: m11.name, message: m11.name + ' · C구역(소아) — [소아 가능] 미체크 (자동 편성·대체 후보 제외)' });
      }
    }
    var nExclW = members.filter(function (mNx) { return mNx.role === 'zone' && mNx.canNight === false; }).map(function (mNx) { return mNx.name; });
    if (nExclW.length) warnings.push({ type: 'N제외', message: '☑ N 가능 해제 ' + nExclW.length + '명: ' + nExclW.join(', ') + ' — 자동 편성에서 N 배정 0건 (D·E 중심)' });
    var missingHire = members.filter(function (m12) { return !parseDateStr(m12.hireDate); }).map(function (m13) { return m13.name; });
    if (missingHire.length) warnings.push({ type: '입사일미입력', message: '입사일 미입력 ' + missingHire.length + '명(' + missingHire.join(', ') + ') — 최고 선임(임용일) 표시 제한' });
    if (c.unmatched_wanted.length) {
      var nmSet = {};
      c.unmatched_wanted.forEach(function (w2) { nmSet[String(w2.name || '')] = 1; });
      var names = Object.keys(nmSet).sort();
      warnings.push({ type: '원티드명단불일치', message: '팀원 명단에 없는 원티드 이름 ' + c.unmatched_wanted.length + '건: ' + names.join(', ') });
    }
    var lastD = N - 1;
    var nNext = members.filter(function (m14) { return grid[m14.id][lastD] === 'N'; }).map(function (m15) { return m15.name; });
    var eNext = members.filter(function (m16) { return grid[m16.id][lastD] === 'E'; }).map(function (m17) { return m17.name; });
    if (nNext.length) notes.push('다음 달 1일: ' + nNext.join(', ') + ' → OFF/리오 필요 (N 다음날)');
    var xNext = members.filter(function (m18) { var c18 = grid[m18.id][lastD]; return c18 === '11' || c18 === 'X'; }).map(function (m19) { return m19.name; });
    if (eNext.length) notes.push('다음 달 1일: ' + eNext.join(', ') + ' → D·11 금지 (E 다음날)');
    if (xNext.length) notes.push('다음 달 1일: ' + xNext.join(', ') + ' → D 금지 (11 다음날)');

    var droppedFinal = collectDropped(c, grid, overrides);
    if (overrides !== undefined && overrides !== null) c.overrides = overrides;
    var st = computeStats(c, grid, hard, pending, cover, warnings, badges);
    var summary = st.summary;
    summary.droppedCount = droppedFinal.length;
    summary.supportCount = Object.keys(supportEff).length;
    var blanks = collectBlanks(c, hard, pending, cover);
    applyDroppedWhy(c, droppedFinal, blanks);
    summary.blankCount = blanks.length;
    var validation = { hard: hard, pending: pending, cover: cover, warnings: warnings, notes: notes, badges: badges,
      dropped: droppedFinal, managerAdjust: c.manager_adjust, support: Object.keys(supportEff).map(function (k8) { return supportEff[k8]; }),
      blanks: blanks, phase: c.phase || 'legacy', wantedApplied: collectWantedApplied(c, grid, droppedFinal) };
    return { validation: validation, stats: st.stats, summary: summary };
  }

  function splitSupporters(c, grid, zone, d, otCount, baseRec) {
    var dw = null, nw = null, dwAlt = false;
    var oc = (otCount && typeof otCount === 'object') ? otCount : {};
    var br = (baseRec && typeof baseRec === 'object') ? baseRec : {};
    function fairKey(m) { return [oc[m.id] || 0, br[m.id] || 0, seniorKey(m)]; }
    function nextIsD(m) { return (d + 1 < c.N) && grid[m.id][d + 1] === 'D'; }
    var dCands = (c.zones[zone] || []).filter(function (m) { return grid[m.id][d] === 'D'; });
    if (dCands.length) {
      dCands = dCands.slice().sort(function (a, b) {
        var ka = fairKey(a), kb = fairKey(b);
        return cmpKey([ka[0], ka[1], nextIsD(a) ? 1 : 0, ka[2]], [kb[0], kb[1], nextIsD(b) ? 1 : 0, kb[2]]);
      });
      dw = dCands[0];
      dwAlt = nextIsD(dw);
    }
    var nCands = [];
    (c.zones[zone] || []).forEach(function (m) {
      if (grid[m.id][d] === 'N') {
        var prevN = d > 0 ? (grid[m.id][d - 1] === 'N') : (c.boundary[m.id].lastCode === 'N');
        if (!prevN) nCands.push(m);
      }
    });
    if (nCands.length) {
      nCands = nCands.slice().sort(function (a, b) { return cmpKey(fairKey(a), fairKey(b)); });
      nw = nCands[0];
    }
    return { dw: dw, nw: nw, dwAlt: dwAlt };
  }
  function candSuffix(z, cand) {
    var parts = [];
    var sz = cand.sameZone || [];
    if (sz.length) parts.push('같은 구역 1순위: ' + sz.join(', '));
    else parts.push('같은 구역 가용자 없음');
    if (z === 'A구역') {
      var sn = cand.senior;
      if (sn) {
        var zz = sn.zone || '';
        parts.push('A구역 최고 선임 후보: ' + sn.name + '(' + (sn.hireDate || '') + (zz && zz !== 'A구역' ? ', ' + zz : '') + ') — 해당 근무시간 투입 가능 후보 중 임용일 기준');
      } else parts.push('투입 가능한 최고 선임 후보 없음(자격·휴식·규칙 통과자 없음)');
    }
    if (z === 'C구역') {
      var cq = cand.cQualified || [], cu = cand.cUnknown || [], ce = cand.cExcluded || [];
      if (cq.length) parts.push('소아 가능 후보: ' + cq.join(', '));
      if (cu.length) parts.push('확인 필요: ' + cu.join(', '));
      if (ce.length) parts.push('소아 가능 미체크 제외: ' + ce.join(', '));
    }
    if (cand.nExcluded && cand.nExcluded.length) {
      /* v1.7.13 — N 결원 안내: N 가능 해제 인원 · N 가능 인원 부족 여부 */
      if (!(cand.nOk && cand.nOk.length)) parts.push('N 가능 인원 부족 — ☑ N 가능 해제: ' + cand.nExcluded.join(', '));
      else parts.push('☑ N 가능 해제: ' + cand.nExcluded.join(', ') + ' · N 가능 가용: ' + cand.nOk.join(', '));
    }
    return ' — ' + parts.join(' · ');
  }
  function computeStats(c, grid, hard, pending, cover, warnings, badges) {
    var N = c.N, dates = c.dates;
    var stats = [];
    var otMap = {};
    Object.keys(badges).forEach(function (k) {
      var b = badges[k];
      if (b && (b.kind === 'half' || b.kind === 'sub_half')) {
        var i = k.indexOf('|');
        var mid = k.slice(0, i), date = k.slice(i + 1);
        if (!otMap[mid]) otMap[mid] = [];
        otMap[mid].push({ date: date, hours: 4, note: b.tip || '' });
      }
    });
    c.members.forEach(function (m) {
      var mid = m.id, seq = grid[mid];
      var cnt = {};
      seq.forEach(function (x) { if (WORK_CODES[x] || x === 'OFF') cnt[x] = (cnt[x] || 0) + 1; });
      var leaveCnt = {};
      for (var d = 0; d < N; d++) if (c.leave[mid][d]) leaveCnt[c.leave[mid][d]] = (leaveCnt[c.leave[mid][d]] || 0) + 1;
      var workDays = 0;
      seq.forEach(function (x) { if (isWork(x)) workDays++; });
      var recHours = seq.reduce(function (a, x) { return a + (x !== ETC_CODE ? codeHours(x) : 0); }, 0);
      var otHours = (otMap[mid] || []).reduce(function (a, o) { return a + o.hours; }, 0);
      var maxstreak = 0, cur = 0;
      for (var d1 = 0; d1 < N; d1++) {
        if (isPaidWorkForStreak(seq[d1])) { cur++; if (cur > maxstreak) maxstreak = cur; }
        else cur = 0;
      }
      var b = c.boundary[mid];
      if ((b.lastCode === 'D' || b.lastCode === 'E' || b.lastCode === 'N' || b.lastCode === 'WORK' || b.lastCode === '11' || b.lastCode === 'X') && seq.length && isPaidWorkForStreak(seq[0])) {
        var lead = 0;
        for (var d2 = 0; d2 < N; d2++) { if (isPaidWorkForStreak(seq[d2])) lead++; else break; }
        if (b.streak + lead > maxstreak) maxstreak = b.streak + lead;
      }
      var nruns = [], run = 0;
      for (var d3 = 0; d3 < N; d3++) { if (seq[d3] === 'N') run++; else if (run) { nruns.push(run); run = 0; } }
      if (run) nruns.push(run);
      var soloN = 0, endSingleN = 0, rs = null;
      for (var d4 = 0; d4 <= N; d4++) {
        var ch = d4 < N ? seq[d4] : null;
        if (ch === 'N') { if (rs === null) rs = d4; }
        else if (rs !== null) {
          if (d4 - rs === 1) {
            if (d4 === N) endSingleN++;
            else if (!(rs === 0 && b.lastCode === 'N')) soloN++;
          }
          rs = null;
        }
      }
      var holWork = 0, holOff = 0;
      for (var d5 = 0; d5 < N; d5++) { if (c.is_hol[d5] && isWork(seq[d5])) holWork++; if (c.is_hol[d5] && seq[d5] === 'OFF') holOff++; }
      var weekly = [];
      for (var w = 0; w < c.nweeks; w++) { var wd = 0; for (var d6 = 0; d6 < N; d6++) if (c.week_of[d6] === w && isWork(seq[d6])) wd++; weekly.push(wd); }
      var target = null;
      if (m.role === 'zone') { var inel = (m.zone === 'C구역' && c.c_ok(m) === false); target = inel ? 0 : targetWorkdays(c, mid); }
      var prevNv = (c.prevN && c.prevN[mid] !== undefined) ? c.prevN[mid] : null;
      var cumN = (prevNv !== null) ? (prevNv + (cnt.N || 0)) : null;
      var offCnt = 0; seq.forEach(function (x) { if (x === 'OFF') offCnt++; });
      var leaveCount = 0; Object.keys(leaveCnt).forEach(function (k2) { leaveCount += leaveCnt[k2]; });
      stats.push({
        id: mid, name: m.name, zone: m.zone, role: m.role, empNo: m.empNo || '', hireDate: m.hireDate || '', canNight: m.canNight === true,
        D: cnt.D || 0, E: cnt.E || 0, N: cnt.N || 0, prevN: prevNv, cumN: cumN,
        c9: cnt['9'] || 0, c11: cnt['11'] || 0, OFF: offCnt, leaveCount: leaveCount, leave: leaveCnt,
        workDays: workDays, target: target, stdHours: c.stdHours, recHours: recHours, diffHours: recHours - c.stdHours,
        otHours: otHours, ot: otMap[mid] || [], nRuns: nruns, nMaxRun: nruns.length ? Math.max.apply(null, nruns) : 0,
        nSolo: soloN, nEndSingle: endSingleN, maxStreak: maxstreak, holWork: holWork, holOff: holOff,
        weekendWork: holWork, weekendOff: holOff, weekly: weekly,
        weekMaxDays: weekly.length ? Math.max.apply(null, weekly) : 0, weekMaxHours: weekly.length ? Math.max.apply(null, weekly) * 8 : 0
      });
    });
    var lst11 = [];
    for (var d7 = 0; d7 < N; d7++) c.members.forEach(function (m2) {
      if (grid[m2.id][d7] === '11') lst11.push({ date: dates[d7].date, wd: dates[d7].wd, dow: dates[d7].dow, zone: m2.zone, name: m2.name, memberId: m2.id });
    });
    lst11.sort(function (a, b2) { return a.date < b2.date ? -1 : (a.date > b2.date ? 1 : 0); });
    var wdCnt = {};
    lst11.forEach(function (x) { wdCnt[x.wd] = (wdCnt[x.wd] || 0) + 1; });
    var note11 = ['월', '화', '수', '목', '금'].map(function (w2) { return w2 + ' ' + (wdCnt[w2] || 0); }).join(' · ');
    var nsVals = stats.filter(function (s) { return s.role === 'zone'; }).map(function (s) { return s.N; });
    var denSpr = stats.filter(function (s) { return s.role === 'zone'; }).map(function (s) { return Math.max(s.D, s.E, s.N) - Math.min(s.D, s.E, s.N); });
    var summary = {
      stdDays: c.stdDays, stdHours: c.stdHours, holDays: c.hol_days, targetOff: c.targetOff,
      nSpread: nsVals.length ? (Math.max.apply(null, nsVals) - Math.min.apply(null, nsVals)) : 0,
      nSolo: stats.reduce(function (a, s) { return a + (s.nSolo || 0); }, 0),
      nEndSingle: stats.reduce(function (a, s) { return a + (s.nEndSingle || 0); }, 0),
      denImbSum: denSpr.reduce(function (a, b3) { return a + b3; }, 0),
      denImbMax: denSpr.length ? Math.max.apply(null, denSpr) : 0,
      denImbAvg: denSpr.length ? roundN(denSpr.reduce(function (a, b4) { return a + b4; }, 0) / denSpr.length, 2) : 0,
      hardCount: hard.length, pendingCount: pending.length,
      coverCount: cover.filter(function (x) { return x.status === 'covered'; }).length,
      needsCount: cover.filter(function (x) { return x.status !== 'covered'; }).length,
      warnCount: warnings.length, droppedCount: c.dropped.length, managerCount: c.manager_adjust.length,
      total11: lst11.length, list11: lst11, note11: note11,
      /* v1.7.13 — ☑ N 가능 해제된 3교대(zone) 인원 — 0명이면 빈 배열 (UI 요약은 1명 이상일 때만 표시) */
      nExcludedNames: stats.filter(function (sNx) { return sNx.role === 'zone' && sNx.canNight === false; }).map(function (sNx) { return sNx.name; }),
      nExcludedCount: stats.filter(function (sNx) { return sNx.role === 'zone' && sNx.canNight === false; }).length,
      nLiftNames: stats.filter(function (sNx) { return sNx.role !== 'zone' && sNx.canNight === true; }).map(function (sNx) { return sNx.name; }),
      avgRecHours: stats.length ? roundN(stats.reduce(function (a, s) { return a + s.recHours; }, 0) / stats.length, 1) : 0
    };
    return { stats: stats, summary: summary };
  }

  /*__NEXT__*/
  /* ---------------- 흐름 오케스트레이션 (프런트 runOnePlan / runSchedule / runStage2 와 같은 순서) ---------------- */
  function unpaidLeaveCount(leave) {
    var n = 0;
    Object.keys(leave || {}).forEach(function (k) { if (UNPAID_LEAVE_CODES[k]) n += leave[k]; });
    return n;
  }
  function candidateScore(res) {
    var v = res.validation || {};
    var hard = (v.hard || []).length;
    var soloN = (res.summary && res.summary.nSolo != null) ? res.summary.nSolo : 0;
    var diffDev = 0;
    (res.stats || []).forEach(function (s) { diffDev += Math.abs((s.diffHours || 0) + 8 * unpaidLeaveCount(s.leave)); });
    var eSplit = (v.cover || []).filter(function (c) { return c.type === 'e_split' && c.status === 'covered'; }).length;
    var dropped = (v.dropped || []).length;
    var nextD = (v.warnings || []).filter(function (w) { return w.type === '분할연장다음날D'; }).length;
    var otc = {};
    var badges = v.badges || {};
    Object.keys(badges).forEach(function (k) {
      var b = badges[k];
      if (b && (b.kind === 'half' || b.kind === 'sub_half')) { var mid = k.split('|')[0]; otc[mid] = (otc[mid] || 0) + 1; }
    });
    var otVals = Object.keys(otc).map(function (k) { return otc[k]; });
    var maxOt = otVals.length ? Math.max.apply(null, otVals) : 0;
    var nSpread = (res.summary && res.summary.nSpread != null) ? res.summary.nSpread : 0;
    var denImb = (res.summary && res.summary.denImbSum != null) ? res.summary.denImbSum : 0;
    return { hard: hard, soloN: soloN, diffDev: diffDev, eSplit: eSplit, dropped: dropped, nextD: nextD, maxOt: maxOt, denImb: denImb, nSpread: nSpread };
  }
  function scoreIsBetter(a, b) {
    var ka = [a.hard, a.diffDev, a.eSplit, a.dropped, a.soloN || 0, a.nextD, a.maxOt, a.denImb || 0, a.nSpread];
    var kb = [b.hard, b.diffDev, b.eSplit, b.dropped, b.soloN || 0, b.nextD, b.maxOt, b.denImb || 0, b.nSpread];
    for (var i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i];
    return false;
  }
  function runOnePlan(payload, seed, onProgress) {
    var p = {}; Object.keys(payload).forEach(function (k) { p[k] = payload[k]; });
    p.seed = seed; p.iters = 14 * 1000;
    function report(t) { if (onProgress) onProgress(t); }
    var zones = ZONES_MAIN;
    var merged = {}, allDropped = [], solverInfo = {}, maxRounds = 1;
    for (var zi = 0; zi < zones.length; zi++) {
      var z = zones[zi];
      var droppedZ = [], roundsDone = 0, resumeAttempts = 0, resumeLastGrid = null, variant = 0, anchorState = null;
      for (var slice = 0; slice < 12; slice++) {
        report(slice === 0 ? (z + ' 편성 중 (' + (zi + 1) + '/4)…') : (z + ' 편성 중 (' + (zi + 1) + '/4 · 이어서)…'));
        var zp = {}; Object.keys(p).forEach(function (k) { zp[k] = p[k]; });
        zp.zone = z; zp.prevGrid = merged; zp.priorDropped = droppedZ; zp.roundsDone = roundsDone;
        zp.resumeAttempts = resumeAttempts; zp.resumeLastGrid = resumeLastGrid; zp.variant = variant; zp.anchorState = anchorState;
        var zres = runScheduleZone(zp);
        droppedZ = zres.dropped || [];
        roundsDone = zres.rounds || roundsDone;
        if (zres.grid) Object.keys(zres.grid).forEach(function (mid) { merged[mid] = zres.grid[mid]; });
        if (zres.solver) solverInfo[z] = zres.solver;
        maxRounds = Math.max(maxRounds, roundsDone || 1);
        if (zres.anchorState) anchorState = zres.anchorState;
        if (!zres.needMore) break;
        if (zres.timedOut) {
          resumeAttempts = (zres.resume && zres.resume.attemptsDone) || 0;
          resumeLastGrid = (zres.resume && zres.resume.lastGrid) || null;
        } else { resumeAttempts = 0; resumeLastGrid = null; variant++; }
      }
      allDropped = allDropped.concat(droppedZ);
    }
    report('검증·요약 중 (4/4)…');
    var finPayload = {}; Object.keys(p).forEach(function (k) { finPayload[k] = p[k]; });
    finPayload.grid = merged; finPayload.priorDropped = allDropped; finPayload.solver = solverInfo; finPayload.rounds = maxRounds;
    var res = runFinalize(finPayload);
    if (res && !res.grid) res.grid = merged;
    if (res && res.seed == null) res.seed = seed;
    return res;
  }
  function validatePayloadEngine(payload) {
    var c = buildCtx(payload);
    var grid = {};
    var rawGrid = payload.grid || {};
    c.members.forEach(function (m) {
      var g = rawGrid[m.id];
      if (!Array.isArray(g) || g.length !== c.N) g = new Array(c.N).fill('OFF');
      grid[m.id] = g.map(function (x) { return canonCode(x); });
    });
    c.members.forEach(function (m) {
      for (var d = 0; d < c.N; d++) if (c.leave[m.id][d]) grid[m.id][d] = grid[m.id][d] === c.leave[m.id][d] ? grid[m.id][d] : grid[m.id][d];
    });
    var overrides = (payload.overrides && typeof payload.overrides === 'object') ? payload.overrides : {};
    if (c.choi_ov && Object.keys(c.choi_ov).length) {
      var merged = {}; Object.keys(c.choi_ov).forEach(function (k) { merged[k] = c.choi_ov[k]; });
      Object.keys(overrides).forEach(function (k) { merged[k] = overrides[k]; });
      overrides = merged;
    }
    var prior = payload.priorDropped;
    if (Array.isArray(prior)) {
      c.dropped = prior.filter(function (x) { return x && typeof x === 'object' && x.memberId && x.date; }).map(function (x) { return JSON.parse(JSON.stringify(x)); });
      var idx = {};
      c.dates.forEach(function (dt, i) { idx[dt.date] = i; });
      c.dropped.forEach(function (x) {
        var mid = String(x.memberId || '');
        var di = idx[String(x.date || '')];
        if (c.leave[mid] && di !== undefined) { c.leave[mid][di] = null; c.etc[mid][di] = null; }
      });
    }
    var support = (payload.support && typeof payload.support === 'object') ? payload.support : null;
    var res = validateGrid(c, grid, Object.keys(overrides).length ? overrides : null, support);
    var out = { ok: true, target: c.target, dates: c.dates, grid: grid,
      info: { stdDays: c.stdDays, stdHours: c.stdHours, unmatchedWanted: c.unmatched_wanted } };
    Object.keys(res).forEach(function (k) { out[k] = res[k]; });
    return out;
  }
  /* 공휴일 목록: 내장 KR_HOLIDAYS + 병원 개원기념일 + (선택) 외부 공개 API */
  function builtinHolidays(year) {
    var pre = String(year) + '-';
    var out = {};
    Object.keys(KR_HOLIDAYS).forEach(function (ds) { if (ds.indexOf(pre) === 0) out[ds] = KR_HOLIDAYS[ds]; });
    Object.keys(HOSPITAL_HOLIDAYS).forEach(function (sfx) { var k = pre + sfx; if (!out[k]) out[k] = HOSPITAL_HOLIDAYS[sfx]; });
    return out;
  }

  /*__NEXT__*/
  /* ---------------- 내보내기 ---------------- */
  return {
    APP_VERSION: APP_VERSION,
    WEEKDAYS_KO: WEEKDAYS_KO, ZONES_MAIN: ZONES_MAIN, ZONE_ORDER: ZONE_ORDER,
    WORK_CODES: WORK_CODES, ETC_CODE: ETC_CODE, KR_HOLIDAYS: KR_HOLIDAYS, HOSPITAL_HOLIDAYS: HOSPITAL_HOLIDAYS, DEFAULT_RULES: DEFAULT_RULES,
    parseWantedBytes: parseWantedBytes,
    parseRosterBytes: parseRosterBytes,
    readXlsxSheets: readXlsxSheets,
    buildCtx: buildCtx,
    fixedSchedule: fixedSchedule,
    runSchedule: runSchedule,
    runScheduleZone: runScheduleZone,
    runFinalize: runFinalize,
    validateGrid: validateGrid,
    computeStats: computeStats,
    wantedClass: wantedClass,
    chiefBlankReasons: chiefBlankReasons,
    zoneValidateState: zoneValidateState,
    payloadPhase: payloadPhase,
    md: md,
    runOnePlan: runOnePlan,
    validatePayloadEngine: validatePayloadEngine,
    candidateScore: candidateScore,
    scoreIsBetter: scoreIsBetter,
    builtinHolidays: builtinHolidays,
    internals: {
      normName: normName, normZone: normZone, canonCode: canonCode, isWork: isWork, codeHours: codeHours,
      isPaidWorkForStreak: isPaidWorkForStreak, parseTimeRange: parseTimeRange, parseHm: parseHm,
      targetYm: targetYm, prevYm: prevYm, monthLen: monthLen, lastSunday: lastSunday, parseDateStr: parseDateStr, isoOf: isoOf, addYearStr: addYearStr, addYearsStr: addYearsStr,
      dowOf: dowOf, roundN: roundN, nowSec: nowSec, makeRng: makeRng, cmpKey: cmpKey, ZONES_MAIN: ZONES_MAIN,
      applyCross11Support: applyCross11Support, applyZone11Support: applyZone11Support,
      applyNightSupport: applyNightSupport,
      buildHelperNightPlan: buildHelperNightPlan, applyHelperPlanToGrid: applyHelperPlanToGrid, helperPlanSupport: helperPlanSupport,
      solveZoneRound: solveZoneRound, dropForZoneItems: dropForZoneItems, wantedDropCandidates: wantedDropCandidates,
      unresolvedShortages: unresolvedShortages, rulesDefaults: DEFAULT_RULES,
      readZipEntries: readZipEntries, readZipFile: readZipFile, parseSheetXml: parseSheetXml, parseSharedStrings: parseSharedStrings, xmlUnescape: xmlUnescape
    }
  };
});
