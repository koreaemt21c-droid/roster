/*!
 * 서울대학교병원 응급구조사 근무표 — 🤖 자동 편성 Web Worker (v1.7.0)
 * ---------------------------------------------------------------------------
 * scheduler-engine.js 를 불러와 편성(어닐링)을 메인 화면과 분리된 스레드에서 실행한다.
 *   · UI 를 멈추지 않고 진행률({type:'progress'})을 보낸다.
 *   · 같은 일이 두 번 들어와도 UI(busy) 와 worker(busy) 양쪽에서 막는다.
 * 명령: parseWanted · parseRoster · runDraft · runStage2 · validate
 */
importScripts('scheduler-engine.js');

var E = self.SchedulerEngine;
var busy = false;

function post(msg, transfer) {
  if (transfer) self.postMessage(msg, transfer); else self.postMessage(msg);
}

function errMsg(e) { return (e && e.message) ? e.message : String(e); }

self.onmessage = function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  var cmd = msg.cmd;
  if (cmd === 'ping') { post({ id: id, ok: true, pong: true }); return; }
  if (busy) { post({ id: id, ok: false, error: '이미 편성이 실행 중이에요 — 끝날 때까지 기다려 주세요.' }); return; }
  try {
    if (cmd === 'parseWanted') {
      busy = true;
      E.parseWantedBytes(msg.filename, new Uint8Array(msg.buffer), msg.target).then(function (r) {
        busy = false;
        post({ id: id, ok: true, result: r });
      }, function (e) { busy = false; post({ id: id, ok: false, error: errMsg(e) }); });
      return;
    }
    if (cmd === 'parseRoster') {
      busy = true;
      E.parseRosterBytes(msg.filename, new Uint8Array(msg.buffer), msg.target).then(function (r) {
        busy = false;
        post({ id: id, ok: true, result: r });
      }, function (e) { busy = false; post({ id: id, ok: false, error: errMsg(e) }); });
      return;
    }
    if (cmd === 'runDraft') {
      busy = true;
      var payload = msg.payload || {};
      payload.phase = 'draft'; payload.allowDrop = false; payload.choiCommitDates = [];
      var seeds = Array.isArray(msg.seeds) && msg.seeds.length ? msg.seeds : [msg.seed || 1];
      var best = null;
      for (var i = 0; i < seeds.length; i++) {
        var sd = seeds[i];
        var r = E.runOnePlan(payload, sd, function (t) { post({ id: id, type: 'progress', text: '후보 ' + (i + 1) + '/' + seeds.length + ' 비교 중… · ' + t }); });
        var sc = E.candidateScore(r);
        if (!best || E.scoreIsBetter(sc, best.score)) best = { res: r, seed: sd, score: sc };
      }
      busy = false;
      var info = { count: seeds.length, seeds: seeds, adoptedSeed: best.seed, score: best.score };
      post({ id: id, ok: true, result: { res: best.res, seed: best.seed, candidateInfo: info, score: best.score } });
      return;
    }
    if (cmd === 'runStage2') {
      busy = true;
      var payload2 = msg.payload || {};
      payload2.phase = 'final'; payload2.allowDrop = true; payload2.choiCommitDates = msg.checks || [];
      var res2 = E.runOnePlan(payload2, msg.seed, function (t) { post({ id: id, type: 'progress', text: t }); });
      busy = false;
      post({ id: id, ok: true, result: { res: res2, seed: res2.seed != null ? res2.seed : msg.seed } });
      return;
    }
    if (cmd === 'validate') {
      busy = true;
      var resV = E.validatePayloadEngine(msg.payload || {});
      busy = false;
      post({ id: id, ok: true, result: resV });
      return;
    }
    post({ id: id, ok: false, error: '알 수 없는 명령: ' + cmd });
  } catch (e) {
    busy = false;
    post({ id: id, ok: false, error: errMsg(e) });
  }
};
