/*!
 * 서울대학교병원 응급구조사 근무표 — 안드로이드 클라우드 동기화 어댑터 (offline-shim.js) v1.7.0
 * ---------------------------------------------------------------------------
 * [v1.7.0] 🛡 관리자 전용 탭(v1.7.0) — 원티드 설정·승인/명단·🤖 근무표 자동 편성 탭이 Firebase Auth 세션으로 RTDB 직결하도록 window.__rosterCloud 브리지 추가
 * [v1.7.6] 🛌 구역대기·휴직 비근무 구역 2종 · 승인 시 구역대기 자동 편입 · 퇴사·삭제 · 복직 예정(원티드 허용)
 *   · 승인·명단: 승인된 회원 행에 구역 드롭다운(구역대기·휴직·A/B/C·술기·총괄)과 ⏸ 구역대기 / 🛌 휴직자 배지. original 명단(members) + 지금 달 layout 스냅샷에만 반영(과거 달 불변).
 *   · 팀원 승인(지정 관리자 화면 포함)은 window.__rosterZoneUi.openApproveModal 로 구역 선택 모달을 거쳐 승인한다(기본 구역대기).
 *   · 휴직 행에는 [복직 예정(원티드 허용)] 체크 → members.wantedAllowOnLeave 로 저장(모든 기기 동기화).
 *   · 퇴사·삭제는 대표 관리자 전용(index.html loadUsersList) — 지정 관리자 화면에는 노출하지 않는다.
 * [v1.7.5] 🔧 새 기기 규칙 덮어쓰기 방지 · 잠금 캐시 자동 PUT 제거 · 원티드 안내 문구
 *   · pullAll 첫 pull 완료(또는 rules 가 바뀐 pull) 때 window.__schedSyncRulesFromPull() 로 자동 편성 ⚙ 규칙 shiftTimes 를 서버 roster_v2_rules 기준으로 재동기화.
 *   · window.__rosterCloud.cacheSet(key, value) 추가 — 로컬 캐시만 조용히 갱신(저장 훅을 건너뛴다). fetchFreshMonthLock 의 잠금 캐시 갱신이 PUT roster_locks 를 자동으로 보내지 않게.
 *   · 원티드 실서버 안내 문구 교체: 🟢 실서버(/roster/)에 저장돼요 — 연습은 상단 [🧪 테스트 서버로 전환]을 눌러 주세요
 * [v1.7.4] 🚨 긴급 — 조건부 쓰기(If-Match)를 실제 Firebase 가 허용하는 PUT 으로만 전송
 *   · 실제 Firebase RTDB 는 GET·PATCH·POST + If-Match 를 HTTP 400 으로 거부한다 — "The 'if-match' header is not supported with GET, PATCH or POST requests".
 *   · flushPush: ETag 가 있으면 자식 전체를 PUT + If-Match(+X-Firebase-ETag:true)로 올려 일치 200(새 ETag 수신)·불일치 412(충돌 배너+새로고침, 덮어쓰지 않음).
 *   · ETag 가 없으면(첫 저장 등) If-Match 없는 PATCH. PATCH 에는 절대 If-Match 를 붙이지 않는다. 성공 응답에 새 ETag 가 없으면 낡은 ETag 를 지워 412 반복을 막는다.
 *   · pullWantedOnly 도 X-Firebase-ETag 로 wanted ETag 를 최신화 — 팀원 원티드 저장 뒤 관리자 저장이 거짓 412 가 되지 않게.
 *   · HTTP 400·403 등 영구 요청 오류(4xx, 412·408·429 제외)는 그 자식만 실패로 남기고 다음 자식 저장을 계속 진행 — 실패 재시도 큐가 다른 자식 저장을 막지 않는다.
 * [v1.6.20] 🕥 10A·12P 종료 시각 통일 — 10A 10:00~18:30 · 12P 12:00~20:30 · 9A 09:00~18:00 (기본 규칙·SEED.rules)
 *   · DEFAULT_RULES·SEED.rules 의 10A end '19:00' → '18:30', 12P end '21:00' → '20:30'. 9A(09:00~18:00)·11A(11:00~19:30) 그대로.
 *   · 11A(11:00~19:30) · 시작 시각 4종 · 인정 8시간 · 알람 기본 시각은 그대로. .ics DTEND 도 규칙 end 를 그대로 따른다.
 * [v1.6.19] 🕦 11A(11) 종료 시각 19:30 통일 — 11:00 ~ 19:30 (기본 규칙·SEED.rules)
 *   · DEFAULT_RULES·SEED.rules 의 11A end '20:00' → '19:30'. 시작 11:00·인정 8시간·알람 기본 시각은 그대로.
 *   · 화면 규칙(11:00~19:30) · .ics DTEND 19:30 · 근무별 알람 기본 11A 09:00(D만 1시간 전) 유지.
 * [v1.6.18] ⏱️ 시간외 표시 개선 — 소수점(h) 대신 '시간/분' (index.html UI · shim/api 변경 없음)
 *   · 화면의 시간외를 '+15분'·'+1시간 30분'·'+4시간'으로 표시(formatOtKo). 피커 빠른 버튼 라벨도 +15분·+30분·+1시간… (data-ot 숫자·step=0.25·입력값은 숫자 그대로).
 *   · 전체 근무표 셀 배지·행 합계, 개인 달력, 오늘·내일 명단, KPI 카드, 정산표(화면) 시간외 열 · 피커 입력칸 보조 안내(예: 0.25 = 15분) · 입력값 실시간 변환.
 *   · 내부 저장값(roster_v2_ots = { hours: 숫자, note }) · 계산 · CSV/엑셀 '시간외(h)' 숫자 열은 그대로.
 * [v1.6.17] 🩹 팀원 0명 · 명단 미등록 영구 고착 버그 수정 (동기화 rev 캐시)
 *   · pullAll: members·shifts·rules 조회 중 하나라도 실패(undefined)하면 lastRev 를 저장하지 않고 연결 실패로 둔다(다음 확인에 다시 받음).
 *   · syncNow: 로컬 명단·근무표가 비어 있으면 meta.rev === lastRev 여도 전체 재조회 강제, 수동 [지금 동기화](manual)는 항상 전체 재조회.
 * [v1.6.16] 🗂️ 원티드 피커 선택 → 설명 확인 → 저장 (index.html UX · shim/api 변경 없음)
 *   · 코드 버튼 탭은 즉시 저장·닫기 대신 선택 강조 + 항목 설명 표시, 하단 [코드 저장](방보 저장·OFF 저장·기타 저장)으로만 저장.
 *   · 기존 저장된 칸은 미리 선택 + 설명 표시. 저장 스키마·Firebase 규칙·api/wanted/save 검증은 v1.6.15 그대로.
 * [v1.6.15] 🗂️ 원티드 기타(무급·0h, 내용+시간 필수) — api/wanted/save 검증 + 팀원 저장 필드
 *   · `기타` 허용 코드 추가(OFF + 한글 21종 + 기타). 내용(reason) + 시작·종료 시간(startTime·endTime) 필수.
 *   · 무급(0h)이라 근무시간·인정시간·시간외에 합산하지 않고 OFF 월 한도에도 포함하지 않는다.
 *   · 저장 항목: code · note(=내용) · reason · startTime · endTime · time("HH:MM~HH:MM") · unpaid(true) · hours(0).
 *   · /roster/wanted 기존 규칙 그대로 — Firebase 콘솔 규칙 수정 0.
 * [v1.6.14] 🔒 월별 근무표 잠금 — roster_v2_locks → Firebase /roster/roster_locks
 *   · locks[YYYY-MM] = { locked, updatedAt, updatedBy } · 기본 {} → 모든 달 잠금 없음.
 *   · (index.html) 대표·지정 관리자만 전체 근무표 탭에서 이 달을 잠그고/해제(1단계 확인 시트).
 *     잠긴 달은 칸 클릭·근무/시간외 저장·비우기·엑셀 업로드·구역 수정·근무 전체 비우기를 막고,
 *     다른 달·조회·월 이동·개인 달력·정산·CSV/엑셀 다운로드·원티드 신청·시간 계산 규칙 잠금은 그대로다.
 *   · /roster .write(승인된 관리자 전용) 규칙을 그대로 쓰므로 Firebase 콘솔 규칙 수정은 필요 없다.
 * [v1.6.13] 정산표 열 재정의 · 저작권 고지 · 내장 시드 최신 배치 · OFF 한도 검증 · 알람 기본값
 *   · 내장 시드(SEED) members 순서·구역과 shifts 를 최신 미니앱 state 스냅샷(2026-11~2027-01)에 맞췄다(오프라인 첫 화면 배치 일치).
 *   · `api/wanted/save` 의 offLimit 검증을 app.py 와 맞췄다 — 비정수·비숫자('abc' 등)는 400 invalid_off_limit.
 *   · (index.html) 정산표 기준(h)·인정(h)·시간외(h) 열 정의를 화면·CSV·엑셀 공용 statsTableHeaders 로 통일,
 *     로그인·알림·설정·메인 하단 저작권 고지 2줄, 원티드 피커 선택 코드 강조, 시간외 음수·비숫자 거부,
 *     팀원 삭제 확인(한 번 더 누름), OFF 한도 초과 표시, 정산 월 라벨 YYYY-MM 통일.
 * [v1.6.12] 법령·단협 확정 7항목 반영 (index.html 로직 · shim 규칙 보충)
 *   · `결근`(0h)·`연수`(8h)·`민방위`(8h)·`장기재직`(8h)·`임신동행`(8h) 정식 코드 추가(34종) · 미등록 한글 코드는 0h 처리.
 *   · 공휴일 4일 추가(2026-07-17·2027-05-03·2027-07-17·2027-07-19) · 5/1 라벨 `노동절` · DEFAULT_RULES E 통상야근 1h·N 7h.
 *   · 리오 누적 N 20일당 1일(응급의학과 구조 3교대 특례) · 시간외 0.25h(15분) 입력.
 *   · 연간/월간 한도: 생휴 월 1회 · 돌봄 연 3일(3일째 경고) · 돌봄+무급돌봄 연 10일 · 연차 연 25일 (교연 3·헌혈 1 유지).
 *   · ensureRuleCodes 가 결근·연수·민방위·장기재직·임신동행까지 보충(기본 27종 → 34종).
 *   · 원티드 화이트리스트에 민방위·장기재직·임신동행 추가(18→21종, 병가·병가OFF·청가·리오 제외 유지).
 * [v1.6.11] 원티드 관리자 설정 3단계 흐름 안내 · 모바일 상단 배지 줄바꿈 정리 (index.html CSS·마크업·문구만 변경)
 *   · 관리자 카드 안에 `1) 신청 기간 · 대상 월` → `2) OFF 개수 · 구역 배치` → `3) 최종 원티드 개시` 단계 안내를 넣고
 *     맨 아래 주 액션 버튼(`구역 확정 및 원티드 오픈` / `구역 확정됨 · 변경 재확정`)을 강조했다(id·이벤트·동작 그대로).
 *   · 상단 배지 문구를 `인당 OFF 최대 N개` 로 바꾸고 `white-space: nowrap` 으로 숫자와 `개` 사이가 어색하게 줄바꿈되지 않게 정리했다.
 * [v1.6.10] 원티드 OFF 신청 순서 · 구역 확정 버튼 · 구역명 `술기` 통일
 *   · OFF 버튼을 먼저 누르면 빨간 에러 대신 '선택' 상태로 표시하고 사유 입력 뒤 [OFF 저장] 으로 저장,
 *     사유를 먼저 쓰고 OFF 를 누르면 바로 저장(두 순서 모두 지원).
 *   · 구역이 확정된 뒤에도 OFF 개수·구역·기간을 바꿔 [구역 확정됨 · 변경 재확정] 으로 다시 반영(항상 활성).
 *   · 배치 구역명 `슬기` → `술기` (시드·레이아웃 스냅샷 포함).
 * [v1.6.9] 🗓️ 원티드 신청 탭 · 탭별 화면 정리 · `청가`/`병가OFF` 근무조건 29종 · 관리자 전 상태 편집
 *   · 미니앱 `roster_v2_wanted` 를 Firebase `/roster/wanted` 로 동기화한다(읽기는 승인된 전원, 쓰기는 관리자).
 *   · `POST api/wanted/save` 가 app.py 와 같은 검증(권한·본인행·화이트리스트·OFF 사유/한도·날짜 형식)을 한다.
 *   · 일반 팀원 신청은 `/roster/wanted` 로 바로 저장을 시도하고, RTDB 규칙이 막으면 403 안내를 돌려준다.
 *   · roster_v2_wanted 가 비어 있으면 2027-02 기본값(2027-01-01 ~ 2027-01-15 · OFF 2 · zoneConfirmed=false)으로 시작.
 * [v1.6.8] 월 넘김·로그아웃 버튼 분리 — 상단 헤더에서 로그아웃 버튼을 브랜드 줄 오른쪽 끝으로
 *   옮기고, ‹ 월 › 넘김은 별도 줄(.month-row)에 단독 배치해 오터치를 막는다(index.html, CSS·마크업만 변경).
 *   동작·ID·hidden 토글·클릭 이벤트는 그대로다. 로그인 화면 비밀번호 분실 안내(#pwResetHelpDesc)에는
 *   사번 입력 → 요청 문구 복사 → 대표 관리자(최명재)에게 카카오톡 → [가입 신청] 재등록 4단계를 추가했다.
 * [v1.6.7] 비밀번호 분실 안내 · 대표 관리자 비번 초기화 보조 — 팀원 계정은 가상 이메일
 *   (<사번>@snuh-ems.local)이라 재설정 메일을 받을 수 없고, 무료 Spark 구조에서는 남의
 *   Firebase Auth 계정을 앱에서 지울 수 없다. 로그인 화면에 안내·요청 문구 복사(index.html),
 *   회원 관리에 '비번 초기화' 버튼(index.html, 대표 관리자 전용)을 붙여 /users/<사번> 기록만
 *   지우고 Firebase 콘솔에서 Authentication 계정을 지우도록 안내한다.
 *   api/auth/decide 의 delete 는 기존처럼 /users/<사번> 기록만 삭제한다(Firebase Auth 계정 삭제 API 미사용).
 * [v1.6.3] 사번+이름 기준 매칭 — 엑셀 업로드에서 구역·행 순서가 바뀌어도 사람이 섞이지 않는다.
 *   · 엑셀 줄에 사번이 있으면 '정규화 사번 AND 정규화 이름' 둘 다 일치할 때만 기존 member.id 로 병합.
 *   · 사번만 같거나 이름만 같으면 자동 병합하지 않고 충돌 경고 후 기존 팀원 데이터를 보존한다.
 *   · 사번 열이 없으면 정규화 이름이 유일할 때만 매칭(기존 empNo 보존) · 동명이인은 건너뜀.
 *   · 로그인·알람의 내 명단 찾기(empNo 필드 포함)도 사번 중복을 이름으로 가려낸다.
 *   · 정산표 사번·이월N 입력을 행 index 대신 member.id 로 저장한다.
 *   · 월별 구역·행 순서 스냅샷(roster_v2_layout → /roster/layout)을 Firebase 로 동기화하고,
 *     첫 실행에 2026-12 시드 스냅샷을 넣어 두어 1월 업로드가 12월 구역·순서를 덮지 않는다.
 * [v1.6.2] 시간 계산 · 정산 표 월별 연동 — 상단 월을 바꾸면 정산 표도 같은 달로 다시 계산하고,
 *   정산 표 안에도 [‹ 이전달] [현재 월] [다음달 ›] 선택기(상단 월과 양방향 동기화)를 둔다.
 *   법정(h) 월 경계(12/31 N → 다음 해 1/1 신정 7h는 1월로)는 그대로 유지한다.
 *   이월N 자동 이월 — 2026-12(초기 시드 월)의 수동 이월N 은 그대로 두고(입력도 2026-12에서만),
 *   2027-01 부터는 직전 월 말 누적N 을 읽기 전용 이월N 으로 자동 이월한다(수동 이월N 다시 더하지 않음).
 * [v1.6.1] 시간 계산 규칙 잠금 — 화면(index.html) 카드에서 잠금 해제(확인창)·저장 후 잠그기·잠그기(취소)
 * [v1.6] 근무별 자동 알람 — 알림 · 설정 탭에 '⏰ 근무별 자동 알람' 카드를 붙인다.
 *   · 코드별(D·9A·10A·11A·12P·E·N) 알람 시각 · 개별 켬/끔 · 전체 켬/끔(알람 사용), 다음 알람 미리보기, 지금 테스트.
 *   · OFF·연차·생휴·돌봄·리오 같은 비근무 코드는 자동으로 울리지 않는다.
 *   · 설정은 기기 localStorage('roster_shift_alarm')에만 두고, 내 근무표(오늘~30일 뒤)와 함께
 *     RosterAndroid.syncShiftAlarms(JSON) 로 네이티브에 넘겨 AlarmManager 가 앱이 꺼져 있어도 울리게 한다.
 *   · 알림 권한(Android 13+) · 알람 및 리마인더 권한(Android 12+) 안내와 지금 테스트(testShiftAlarm).
 *
 * [v1.5] 홈 화면 1칸(1x1) 위젯과 개인 달력 '한 화면 맞춤'을 넣었다.
 *   · 위젯: 화면이 오늘 내 근무(이름·코드·이번 달/다음 달 근무표)를
 *     RosterAndroid.updateWidgetData(JSON) 로 넘기면 네이티브가 SharedPreferences 에 저장해 두고,
 *     앱을 열지 않아도 그 표에서 오늘 근무를 골라 그린다(코드별 색). 누르면 앱이 열린다.
 *   · 한 화면 맞춤: 개인 달력 탭에서 상단 여백·KPI·이름 배너를 줄이고 달력 칸을 화면 높이에
 *     맞춰 5~6주가 스크롤 없이 들어온다(📱 한 화면 보기 ↔ 🔍 크게 보기, 기기에 저장).
 *   · 클라우드에서 새 근무표를 받으면 window.renderAll() 로 화면을 다시 그린다
 *     (설정 입력칸은 건드리지 않는 renderAll(false)).
 *
 * [v1.4.1] 대표 관리자로 로그인해도 우측 상단 '로그아웃' 버튼이 보이게 고쳤고,
 *   알림 · 설정 맨 위 '☁️ 클라우드 동기화 · 내 계정' 카드 안에도 '로그아웃' 버튼을 두었다.
 *
 * [v1.4] Firebase Authentication(이메일/비밀번호)으로 보안을 연결했다.
 *   · 개인번호(사번)를 내부 이메일('{사번}@snuh-ems.local')로 매핑해 signUp/signIn 한다.
 *     (영문·숫자가 아닌 사번은 같은 규칙의 16진 표기로 바꿔 항상 같은 이메일이 나온다)
 *   · Firebase Auth 최소 6자 규칙에 맞춰 6자 미만 비밀번호에만 'snuh!' 를 앞에 붙인다.
 *   · idToken·refreshToken·expiresAt 을 로그인 세션(localStorage)에 두고,
 *     RTDB 의 모든 GET/PUT/PATCH/DELETE 와 SSE(EventSource) URL 에 ?auth=idToken 을 붙인다.
 *   · 만료 임박·401 이면 securetoken.googleapis.com 으로 자동 갱신 후 한 번 다시 시도한다.
 *   · 로그인 전(idToken 없음)에는 RTDB 에 요청을 보내지 않는다(불필요한 401 방지).
 *   · v1.3 계정은 로그인할 때 예전 /users 해시를 확인해 Firebase Auth 계정을 자동 생성한다(무중단 이관).
 *   · 로그인·가입하면 그 사람 이름/사번으로 명단에서 본인을 찾아 개인 달력을 본인 것으로 맞춘다.
 *   · 정산표의 사원번호는 /users 의 이름↔사번 표를 window.rosterEmpDirectory 로 내려 준다.
 *
 *   1) 계정·권한을 Firebase `/users` 에 둔다. 가입(개인번호·이름·비밀번호) → 승인 → 로그인.
 *      · 최초 가입자(또는 이름이 최명재 인 첫 계정)가 대표 관리자(owner)가 된다.
 *      · 지정 관리자는 대표 관리자가 승격하며, 관리자만 근무표를 고칠 수 있다.
 *      · 로그인 세션은 localStorage 에 남겨 앱을 껐다 켜도 유지된다.
 *   2) 근무표 공유 데이터(members·shifts·rules·ots·sharedPrefs)는 Firebase `/roster` 로 오간다.
 *      · 관리자가 고치면 PATCH 로 올리고, 모두의 폰은 실시간(SSE) + 15초 확인으로 받아 간다.
 *      · 개인 설정(myMemberId·alertLeadMinutes)은 기기 localStorage 에만 둔다.
 *   3) 첫 실행 시 내장 시드(18명·2026-12 근무)를 localStorage 에 채우되,
 *      Firebase `/roster` 가 비어 있을 때 관리자 기기에서만 최초 1회 올린다.
 *      이미 서버에 데이터가 있으면 내 local 을 덮어쓰지 않고 서버 값을 받아 온다.
 *   4) 나머지는 v1.2 와 같다 — 엑셀(.xlsx) 읽기, 첫 화면 이미지, .ics/.xlsx/.csv 내보내기.
 *
 * 원본 미니앱(apps/team-shift-roster/index.html)의 로직은 한 줄도 바꾸지 않는다.
 * 이 파일은 그 앞에 끼워 넣는 어댑터일 뿐이다.
 */
(function () {
  'use strict';

  var APP_VERSION = '1.7.13-pwa-1';
  var registerInFlight = {};   /* 가입 요청이 진행 중인 uid — 중복 클릭으로 두 번째 요청이 끼어들지 못하게 막는다(v1.6.6) */
  var CLOUD_BASE = 'https://snuh-ems-roster-default-rtdb.asia-southeast1.firebasedatabase.app';
  var PROJECT_ID = 'snuh-ems-roster';

  /* ---- Firebase Authentication (이메일/비밀번호) ---- */
  var FIREBASE_API_KEY = 'AIzaSyCEI82joxv59Pxj9cYZ6m939F95sA2Y594';
  var AUTH_BASE = 'https://identitytoolkit.googleapis.com/v1';
  var TOKEN_BASE = 'https://securetoken.googleapis.com/v1';
  var AUTH_EMAIL_DOMAIN = 'snuh-ems.local';     /* 내부 전용 도메인 — 실제 메일을 보내지 않는다 */
  var PW_PREFIX = 'snuh!';                     /* Firebase 최소 6자 — 6자 미만에만 붙인다 */
  var PW_MIN_LENGTH = 6;
  var TOKEN_MARGIN_MS = 60000;                 /* 만료 60초 전에 미리 갱신 */

  var DATA_PREFIX = 'roster_v2_';
  var SPLASH_KEY = 'roster_splash_data';
  var SPLASH_REV_KEY = 'roster_splash_rev';
  var BLANK_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  var SESSION_KEY = 'roster_cloud_session';       /* 로그인 세션(기기 유지) */
  var LAST_REV_KEY = 'roster_cloud_last_rev';     /* 마지막으로 맞춘 서버 리비전 */
  var SERVER_TIME_KEY = 'roster_server_time_offset';   /* v1.7.2 — Firebase Date 헤더 기준 서버 시각 오프셋(ms) */
  var SHARED_PREFS_KEY = 'roster_shared_prefs_cache';
  var EMP_DIR_KEY = 'roster_emp_dir';          /* /users 의 이름→사번 표 캐시(정산표 사원번호) */
  var DEVICE_MEMBER_KEY = 'roster_device_member_id';
  var WELCOME_KEY = 'roster_welcome_name';
  var SEED_VERSION = '20261223';

  /* v1.7.3 — 앱 전역 서버 모드: 기본 🟢 실서버(/roster/) · 관리자만 🧪 테스트 서버(/roster_staging/)로 전환.
     전환하면 원티드 설정·원티드 신청·전체 근무표·개인 달력·알림·설정·자동 편성의 모든 읽기/쓰기가 같은 루트를 본다. */
  var MODE_KEY = 'roster_server_mode';
  var FB_MODES = { live: 'roster', staging: 'roster_staging' };
  var lastResponseEtag = '';
  function modeStored() { try { return lsGet(MODE_KEY) === 'staging' ? 'staging' : 'live'; } catch (e) { return 'live'; } }
  function effectiveMode() { return (hasWriteRight() && modeStored() === 'staging') ? 'staging' : 'live'; }
  function rosterRoot() { return FB_MODES[effectiveMode()]; }
  function revKeyForMode() { return effectiveMode() === 'staging' ? (LAST_REV_KEY + '_staging') : LAST_REV_KEY; }
  /* v1.7.3 — ETag 를 기기에도 저장(같은 rev 일 때만) — 새로고침 뒤에도 If-Match 조건부 쓰기 유지 */
  function etagStoreKey() { return 'roster_cloud_etags_' + effectiveMode(); }
  function saveEtags(rev) {
    try { lsSet(etagStoreKey(), JSON.stringify({ rev: String(rev || ''), tags: state.etags || {} })); } catch (e) {}
  }
  function loadEtags(rev) {
    try {
      var d = JSON.parse(lsGet(etagStoreKey()) || 'null');
      if (d && d.tags && typeof d.tags === 'object' && String(d.rev) === String(rev || '')) { state.etags = d.tags; return true; }
    } catch (e) {}
    state.etags = {};
    return false;
  }
  function setServerMode(mode) {
    if (!hasWriteRight()) { toast('관리자만 테스트 서버로 전환할 수 있어요'); return false; }
    var next = (mode === 'staging') ? 'staging' : 'live';
    lsSet(MODE_KEY, next);
    /* 모드를 바꾸면 그 모드의 마지막 rev 캐시를 지워 다음 pull 이 전체 재조회가 되게 한다 */
    try { lsRemove(next === 'staging' ? (LAST_REV_KEY + '_staging') : LAST_REV_KEY); } catch (e) {}
    try { lsRemove('roster_cloud_etags_' + next); } catch (e) {}
    try { location.reload(); } catch (e) {}
    return true;
  }

  /* 공유 데이터(localStorage key → Firebase /roster child) */
  var SHARED_KEYS = {
    'roster_v2_members': 'members',
    'roster_v2_shifts': 'shifts',
    'roster_v2_rules': 'rules',
    'roster_v2_ots': 'ots',
    'roster_v2_prefs': 'sharedPrefs',
    'roster_v2_layout': 'layout',  /* v1.6.3 — 월별 구역·행 순서 스냅샷 */
    'roster_v2_wanted': 'wanted',  /* v1.6.9 — 🗓️ 원티드 신청 (월별) */
    'roster_v2_locks': 'roster_locks'  /* v1.6.14 — 🔒 월별 근무표 잠금 */
  };
  /* prefs 안에서 팀이 함께 쓰는 값 (나머지는 기기 개인 설정) */
  var SHARED_PREF_FIELDS = ['stdMode', 'standardHours', 'cycleFromPrev26'];

  /* v1.6.12 — 미니앱과 같은 근무조건 34종 통일:
     기존 규칙 목록(27종)에 없는 청가·병가OFF(v1.6.9) 와 결근·연수·민방위·장기재직·임신동행(v1.6.12)을 보충한다
     (다른 규칙·값은 그대로 둔다). */
  var WANTED_EXTRA_RULES = [
    {"code":"청가","label":"청가(청원휴가)","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.25)","darkFg":"#fde047"},
    {"code":"병가OFF","label":"병가(휴무·무급)","hours":0,"nightHours":0,"start":"","end":"","bg":"#f1f5f9","fg":"#64748b","darkBg":"rgba(100,116,139,0.22)","darkFg":"#94a3b8"},
    {"code":"결근","label":"무단결근","hours":0,"nightHours":0,"start":"","end":"","bg":"#f1f5f9","fg":"#64748b","darkBg":"rgba(100,116,139,0.22)","darkFg":"#94a3b8"},
    {"code":"연수","label":"연수","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#e0f2fe","fg":"#0369a1","darkBg":"rgba(14,165,233,0.25)","darkFg":"#7dd3fc"},
    {"code":"민방위","label":"민방위(공가)","hours":8,"nightHours":0,"start":"09:00","end":"17:00","bg":"#d1fae5","fg":"#065f46","darkBg":"rgba(16,185,129,0.25)","darkFg":"#6ee7b7"},
    {"code":"장기재직","label":"장기재직자휴가","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.28)","darkFg":"#fde047"},
    {"code":"임신동행","label":"임신검진 동행휴가","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fce7f3","fg":"#9d174d","darkBg":"rgba(236,72,153,0.25)","darkFg":"#f9a8d4"}
  ];
  function ensureRuleCodes(rules) {
    if (!rules || !rules.length) return rules;
    var out = rules.slice();
    for (var i = 0; i < WANTED_EXTRA_RULES.length; i++) {
      var extra = WANTED_EXTRA_RULES[i];
      var found = false;
      for (var j = 0; j < out.length; j++) if (out[j] && out[j].code === extra.code) { found = true; break; }
      if (!found) out.push(JSON.parse(JSON.stringify(extra)));
    }
    return out;
  }

  /* =====================================================================
   * 0. 내장 시드 데이터 — 미니앱 state(roster_v2_*)의 최종 값 그대로
   * =================================================================== */
  var SEED = {"members":[],"rules":[{"code":"D","label":"주간(D)","hours":8,"nightHours":0,"start":"07:00","end":"15:00","bg":"#dbeafe","fg":"#1e40af","darkBg":"rgba(37,99,235,0.28)","darkFg":"#93c5fd"},{"code":"E","label":"초번(E)","hours":8,"nightHours":1,"start":"15:00","end":"22:30","bg":"#ffedd5","fg":"#9a3412","darkBg":"rgba(234,88,12,0.28)","darkFg":"#fdba74"},{"code":"N","label":"야간(N)","hours":8,"nightHours":7,"start":"22:30","end":"07:00","bg":"#e0e7ff","fg":"#3730a3","darkBg":"rgba(99,102,241,0.32)","darkFg":"#a5b4fc"},{"code":"9A","label":"9A","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#ccfbf1","fg":"#115e59","darkBg":"rgba(20,184,166,0.28)","darkFg":"#5eead4"},{"code":"10A","label":"10A","hours":8,"nightHours":0,"start":"10:00","end":"18:30","bg":"#cffafe","fg":"#155e75","darkBg":"rgba(6,182,212,0.28)","darkFg":"#67e8f9"},{"code":"11A","label":"11A","hours":8,"nightHours":0,"start":"11:00","end":"19:30","bg":"#e0f2fe","fg":"#075985","darkBg":"rgba(14,165,233,0.28)","darkFg":"#7dd3fc"},{"code":"12P","label":"12P","hours":8,"nightHours":0,"start":"12:00","end":"20:30","bg":"#bae6fd","fg":"#0c4a6e","darkBg":"rgba(2,132,199,0.32)","darkFg":"#38bdf8"},{"code":"OFF","label":"휴무(OFF·/)","hours":0,"nightHours":0,"start":"","end":"","bg":"#f1f5f9","fg":"#64748b","darkBg":"rgba(100,116,139,0.22)","darkFg":"#94a3b8"},{"code":"연차","label":"연차","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.28)","darkFg":"#fde047"},{"code":"돌봄","label":"돌봄(유급·연2~3일)","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.28)","darkFg":"#fde047"},{"code":"무급돌봄","label":"가족돌봄(무급)","hours":0,"nightHours":0,"start":"","end":"","bg":"#f1f5f9","fg":"#64748b","darkBg":"rgba(100,116,139,0.22)","darkFg":"#94a3b8"},{"code":"생휴","label":"생리휴가(무급)","hours":0,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.28)","darkFg":"#fde047"},{"code":"리오","label":"리오프","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fde68a","fg":"#92400e","darkBg":"rgba(245,158,11,0.28)","darkFg":"#fcd34d"},{"code":"교육","label":"교육","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#dcfce7","fg":"#166534","darkBg":"rgba(34,197,94,0.25)","darkFg":"#86efac"},{"code":"필교","label":"필수교육","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef9c3","fg":"#713f12","darkBg":"rgba(234,179,8,0.25)","darkFg":"#fef08a"},{"code":"교연","label":"교연","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#f3e8ff","fg":"#6b21a8","darkBg":"rgba(168,85,247,0.25)","darkFg":"#d8b4fe"},{"code":"훈련","label":"훈련(유급)","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#ecfccb","fg":"#3f6212","darkBg":"rgba(132,204,22,0.25)","darkFg":"#bef264"},{"code":"무급훈련","label":"훈련(무급)","hours":0,"nightHours":0,"start":"","end":"","bg":"#f1f5f9","fg":"#64748b","darkBg":"rgba(100,116,139,0.22)","darkFg":"#94a3b8"},{"code":"예비군","label":"예비군","hours":8,"nightHours":0,"start":"09:00","end":"17:00","bg":"#d1fae5","fg":"#065f46","darkBg":"rgba(16,185,129,0.25)","darkFg":"#6ee7b7"},{"code":"출장","label":"출장","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#ffe4e6","fg":"#9f1239","darkBg":"rgba(244,63,94,0.25)","darkFg":"#fda4af"},{"code":"검진","label":"검진","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.25)","darkFg":"#fde047"},{"code":"헌혈","label":"헌혈","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fee2e2","fg":"#991b1b","darkBg":"rgba(239,68,68,0.25)","darkFg":"#fca5a5"},{"code":"응보","label":"응보","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.25)","darkFg":"#fde047"},{"code":"학회","label":"학회","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#e0f2fe","fg":"#0369a1","darkBg":"rgba(14,165,233,0.25)","darkFg":"#7dd3fc"},{"code":"방보","label":"방보","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#ede9fe","fg":"#5b21b6","darkBg":"rgba(139,92,246,0.25)","darkFg":"#c4b5fd"},{"code":"방훈","label":"방훈","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fce7f3","fg":"#9d174d","darkBg":"rgba(236,72,153,0.25)","darkFg":"#f9a8d4"},{"code":"병가","label":"병가","hours":8,"nightHours":0,"start":"09:00","end":"18:00","bg":"#fef08a","fg":"#854d0e","darkBg":"rgba(234,179,8,0.25)","darkFg":"#fde047"}],"prefs":{"stdMode":"auto","standardHours":176,"alertLeadMinutes":90,"cycleFromPrev26":false},"shifts":{},"ots":{}};
  /* =====================================================================
   * 1. 작은 도구들
   * =================================================================== */
  var protoSetItem = Storage.prototype.setItem;

  function lsGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function lsSet(key, value) {
    try { protoSetItem.call(window.localStorage, key, value); } catch (e) {}
  }
  function lsRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) {}
  }
  function ssGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function ssSet(key, value) {
    try { protoSetItem.call(window.sessionStorage, key, value); } catch (e) {}
  }
  function ssRemove(key) {
    try { window.sessionStorage.removeItem(key); } catch (e) {}
  }

  function readJson(key, fallback) {
    var raw = lsGet(key);
    if (!raw) return clone(fallback);
    try {
      var v = JSON.parse(raw);
      return v === null || v === undefined ? clone(fallback) : v;
    } catch (e) {
      return clone(fallback);
    }
  }
  function clone(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function parseJsonText(txt, fallback) {
    try { var v = JSON.parse(txt); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
  }
  function nowIso() { return new Date().toISOString(); }
  function clockText(dt) {
    var d = dt || new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function toast(msg) {
    try { if (typeof window.showToast === 'function') window.showToast(msg); } catch (e) {}
  }
  function rerender() {
    try { if (typeof window.renderAll === 'function') window.renderAll(); } catch (e) {}
  }
  function hexOf(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += ('0' + bytes[i].toString(16)).slice(-2);
    return s;
  }
  function randomHex(byteLen) {
    var n = byteLen || 16;
    var arr = new Uint8Array(n);
    var filled = false;
    try {
      if (window.crypto && window.crypto.getRandomValues) { window.crypto.getRandomValues(arr); filled = true; }
    } catch (e) {}
    if (!filled) {
      for (var i = 0; i < n; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return hexOf(arr);
  }
  function newRev() { return String(Date.now()) + '-' + randomHex(3); }

  /* ---------- SHA-256 (WebCrypto 가 없을 때를 위한 순수 JS 구현) ---------- */
  function rotr(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }
  var SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function sha256Bytes(bytes) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var l = bytes.length;
    var padded = (((l + 9) + 63) >> 6) << 6;
    var m = new Uint8Array(padded);
    m.set(bytes);
    m[l] = 0x80;
    var bitHi = Math.floor((l * 8) / 4294967296) >>> 0;
    var bitLo = (l * 8) >>> 0;
    m[padded - 8] = (bitHi >>> 24) & 255;
    m[padded - 7] = (bitHi >>> 16) & 255;
    m[padded - 6] = (bitHi >>> 8) & 255;
    m[padded - 5] = bitHi & 255;
    m[padded - 4] = (bitLo >>> 24) & 255;
    m[padded - 3] = (bitLo >>> 16) & 255;
    m[padded - 2] = (bitLo >>> 8) & 255;
    m[padded - 1] = bitLo & 255;
    var w = new Array(64);
    for (var off = 0; off < padded; off += 64) {
      for (var i = 0; i < 16; i++) {
        w[i] = ((m[off + i * 4] << 24) | (m[off + i * 4 + 1] << 16) | (m[off + i * 4 + 2] << 8) | m[off + i * 4 + 3]) >>> 0;
      }
      for (i = 16; i < 64; i++) {
        var s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
        var s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    for (i = 0; i < 8; i++) {
      out[i * 4] = (H[i] >>> 24) & 255;
      out[i * 4 + 1] = (H[i] >>> 16) & 255;
      out[i * 4 + 2] = (H[i] >>> 8) & 255;
      out[i * 4 + 3] = H[i] & 255;
    }
    return out;
  }
  function utf8Bytes(str) {
    try { return new TextEncoder().encode(str); } catch (e) {
      var out = [];
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        if (c < 0x80) out.push(c);
        else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
        else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
      }
      return new Uint8Array(out);
    }
  }
  function sha256Hex(str) { return hexOf(sha256Bytes(utf8Bytes(String(str)))); }
  function sha256HexBytes(bytes) { return hexOf(sha256Bytes(bytes)); }

  /* 비밀번호: WebCrypto 가 있으면 PBKDF2-SHA256(12만 회), 없으면 소금 + SHA-256 */
  function canPbkdf2() {
    return !!(window.crypto && window.crypto.subtle && window.crypto.subtle.importKey && window.crypto.subtle.deriveBits);
  }
  function hashPassword(password, salt, kdf) {
    var mode = kdf || (canPbkdf2() ? 'pbkdf2-sha256:120000' : 'sha256-salt');
    var pw = String(password);
    var sa = String(salt || '');
    if (mode.indexOf('pbkdf2-sha256') === 0 && canPbkdf2()) {
      var rounds = parseInt(mode.split(':')[1], 10) || 120000;
      var subtle = window.crypto.subtle;
      return subtle.importKey('raw', utf8Bytes(pw), { name: 'PBKDF2' }, false, ['deriveBits'])
        .then(function (key) {
          return subtle.deriveBits({ name: 'PBKDF2', salt: utf8Bytes(sa), iterations: rounds, hash: 'SHA-256' }, key, 256);
        })
        .then(function (bits) { return { hash: hexOf(new Uint8Array(bits)), kdf: mode }; })
        .catch(function () { return { hash: sha256Hex(sa + ':' + pw), kdf: 'sha256-salt' }; });
    }
    return Promise.resolve({ hash: sha256Hex(sa + ':' + pw), kdf: 'sha256-salt' });
  }
  /* 저장된 방식(kdf)으로 검증하고, 기기 성능이 달라 실패하면 다른 방식도 시도한다. */
  function verifyPassword(password, rec) {
    var stored = String((rec && rec.pw_hash) || '');
    if (!stored) return Promise.resolve(false);
    var salt = String((rec && rec.salt) || '');
    var kdf = String((rec && rec.kdf) || 'sha256-salt');
    var alt = kdf.indexOf('pbkdf2') === 0 ? 'sha256-salt' : 'pbkdf2-sha256:120000';
    return hashPassword(password, salt, kdf).then(function (h) {
      if (h.hash === stored) return true;
      return hashPassword(password, salt, alt).then(function (h2) { return h2.hash === stored; });
    }).catch(function () { return false; });
  }

  /* Firebase RTDB 는 배열을 {"0":..,"1":..} 로 돌려준다 → 배열로 되돌린다. */
  function toArray(value) {
    if (!value) return [];
    if (Array.isArray(value)) {
      return value.filter(function (x) { return x !== null && x !== undefined; });
    }
    if (typeof value === 'object') {
      return Object.keys(value)
        .map(function (k) { return { k: k, v: value[k] }; })
        .filter(function (p) { return p.v !== null && p.v !== undefined; })
        .sort(function (a, b) {
          var na = Number(a.k), nb = Number(b.k);
          if (!isNaN(na) && !isNaN(nb)) return na - nb;
          return a.k < b.k ? -1 : (a.k > b.k ? 1 : 0);
        })
        .map(function (p) { return p.v; });
    }
    return [];
  }

  /* =====================================================================
   * 2. Firebase RTDB REST 클라이언트
   *    - rawCloud: 토큰 없이 보내는 실제 요청(로그인 전에는 부르지 않는다)
   *    - cloudRequest: idToken 을 ?auth= 로 붙이고, 만료·401 이면 갱신 후 1회 재시도
   * =================================================================== */
  var realFetch = window.fetch ? window.fetch.bind(window) : null;

  function rawCloud(method, path, body, query, opts) {
    if (!realFetch) return Promise.reject(new Error('no_fetch'));
    var url = CLOUD_BASE + '/' + path + '.json' + (query ? '?' + query : '');
    var opt = { method: method, headers: {} };
    if (opts && opts.headers) { Object.keys(opts.headers).forEach(function (k) { opt.headers[k] = opts.headers[k]; }); }
    if (opts && opts.etag) opt.headers['X-Firebase-ETag'] = 'true';
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    var ctrl = null;
    if (typeof AbortController !== 'undefined') {
      ctrl = new AbortController();
      opt.signal = ctrl.signal;
    }
    var timer = setTimeout(function () {
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }
    }, 12000);
    return realFetch(url, opt).then(function (res) {
      clearTimeout(timer);
      noteServerTimeFromResponse(res);   /* v1.7.2 — Date 헤더로 서버 시각 오프셋 갱신 */
      try { lastResponseEtag = (res.headers && res.headers.get && res.headers.get('ETag')) || ''; } catch (e2) { lastResponseEtag = ''; }
      if (opts && typeof opts.onEtag === 'function') { try { opts.onEtag(lastResponseEtag); } catch (e3) {} }
      return res.text().then(function (txt) {
        var data = null;
        if (txt) {
          try { data = JSON.parse(txt); } catch (e) { data = null; }
        }
        if (!res.ok) {
          var err = new Error((data && (data.error || data.message)) || ('HTTP ' + res.status));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    }, function (e) {
      clearTimeout(timer);
      throw e;
    });
  }

  /* v1.7.2 — Firebase 응답의 Date 헤더(UTC, 초 단위)로 서버 시각 오프셋을 계산해 저장한다.
     원티드 오픈/마감은 이 오프셋을 더한 KST 시각으로 판정한다. 헤더가 없으면 앱은 기기 시각으로 폴백. */
  function setServerTimeOffset(off, serverMs) {
    if (typeof off !== 'number' || !isFinite(off)) return;
    var prev = window.__rosterServerTimeOffsetMs;
    /* Date 헤더·JWT iat 는 초 단위 → 요청마다 ±1초 흔들린다. 처음 잡은 값에서 크게 안 벗어나면 유지 */
    if (typeof prev === 'number' && Math.abs(prev - off) < 1500) off = prev;
    window.__rosterServerTimeOffsetMs = off;
    var rec = JSON.stringify({ offsetMs: off, serverMs: serverMs || (Date.now() + off), fetchedAt: Date.now(), source: window.__rosterServerTimeSource || '' });
    if (lsGet(SERVER_TIME_KEY) !== rec) lsSet(SERVER_TIME_KEY, rec);
  }
  function noteServerTimeFromResponse(res) {
    try {
      if (!res || !res.headers || typeof res.headers.get !== 'function') return;
      var dh = res.headers.get('Date');
      if (!dh) return;
      var t = Date.parse(dh);
      if (!isFinite(t)) return;
      window.__rosterServerTimeSource = 'date-header';
      setServerTimeOffset(t - Date.now(), t);
    } catch (e) {}
  }
  /* Date 헤더가 CORS 로 가려져 있을 때(브라우저가 노출하지 않을 때) 대비: Firebase Auth 가 발급한 idToken(JWT)의
     iat(발급 시각 = Google 서버 시각)으로 오프셋을 잡는다. 둘 다 없으면 앱은 기기 시각으로 폴백한다. */
  function noteServerTimeFromToken(idToken) {
    try {
      if (!idToken || typeof idToken !== 'string') return;
      var parts = idToken.split('.');
      if (parts.length < 2) return;
      var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var bin = window.atob(b64);
      var txt = '';
      for (var i = 0; i < bin.length; i++) txt += '%' + ('00' + bin.charCodeAt(i).toString(16)).slice(-2);
      var p = JSON.parse(decodeURIComponent(txt));
      var t = p && (p.iat || p.auth_time);
      if (!t) return;
      if (window.__rosterServerTimeSource !== 'date-header') window.__rosterServerTimeSource = 'idtoken-iat';
      setServerTimeOffset(t * 1000 - Date.now(), t * 1000);
    } catch (e) {}
  }

  function withAuthParam(query, token) {
    var pair = 'auth=' + encodeURIComponent(token);
    return query ? query + '&' + pair : pair;
  }

  function cloudRequest(method, path, body, query, opts) {
    return cloudRequestWithToken(method, path, body, query, false, opts);
  }

  function cloudRequestWithToken(method, path, body, query, retried, opts) {
    return ensureToken(false).then(function (token) {
      return rawCloud(method, path, body, withAuthParam(query, token), opts).catch(function (e) {
        var msg = String((e && e.message) || '');
        var expired = !!(e && (e.status === 401 || /expired|invalid credential|CREDENTIALS_MALFORMED|permission_denied/i.test(msg)));
        if (!retried && expired && state.session && state.session.refreshToken) {
          return ensureToken(true).then(function () {
            return cloudRequestWithToken(method, path, body, query, true, opts);
          });
        }
        throw e;
      });
    });
  }

  /* v1.7.3 — ETag 와 함께 읽는다(X-Firebase-ETag). 조건부 쓰기(If-Match)의 기준값. */
  function cloudGetEtag(path) {
    var box = { etag: '' };   /* 요청별 ETag — 동시 GET 이 섞이지 않게 클로저에 담는다 */
    return cloudRequest('GET', path, undefined, undefined, { etag: true, onEtag: function (e) { box.etag = e || ''; } }).then(function (data) {
      return { data: data, etag: box.etag || '' };
    });
  }

  /* v1.3 계정 이관 때만 쓰는 예전 방식(토큰 없이) 읽기 — 보안 규칙이 열려 있을 때만 성공한다 */
  function cloudRequestOpen(method, path) {
    return rawCloud(method, path, undefined, '');
  }

  /* =====================================================================
   * 2-1. Firebase Auth (이메일/비밀번호) — REST
   * =================================================================== */
  function authError(code, status, payload) {
    var text = String(code || 'auth_failed');
    var e = new Error(text);
    e.code = text.split(' ')[0];
    e.status = status || 0;
    if (payload) e.payload = payload;
    return e;
  }

  /* 사번 → 내부 이메일. 영문·숫자면 그대로(소문자), 그 밖(한글 등)은 같은 규칙의 16진 표기 */
  function authSlugOf(empNo) {
    var raw = String(empNo || '').replace(/\s+/g, '');
    if (/^[A-Za-z0-9._%+-]+$/.test(raw)) return raw.toLowerCase();
    return 'u' + hexOf(utf8Bytes(raw));
  }
  function authEmailOf(empNo) { return authSlugOf(empNo) + '@' + AUTH_EMAIL_DOMAIN; }
  /* Firebase Auth 는 최소 6자 — 6자 미만이면 'snuh!' 를 붙여 항상 같은 값이 되게 한다 */
  function authPasswordOf(pw) {
    var s = String(pw === undefined || pw === null ? '' : pw);
    return s.length >= PW_MIN_LENGTH ? s : PW_PREFIX + s;
  }

  function authPost(path, body) {
    if (!realFetch) return Promise.reject(authError('no_fetch'));
    var url = AUTH_BASE + '/' + path + '?key=' + encodeURIComponent(FIREBASE_API_KEY);
    return realFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        if (txt) { try { data = JSON.parse(txt); } catch (e) { data = null; } }
        if (!res.ok) {
          var msg = (data && data.error && data.error.message) || ('HTTP ' + res.status);
          throw authError(msg, res.status, data);
        }
        return data || {};
      });
    });
  }

  function authTokenPost(params) {
    if (!realFetch) return Promise.reject(authError('no_fetch'));
    var body = Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    }).join('&');
    return realFetch(TOKEN_BASE + '/token?key=' + encodeURIComponent(FIREBASE_API_KEY), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        if (txt) { try { data = JSON.parse(txt); } catch (e) { data = null; } }
        if (!res.ok) {
          var msg = data && data.error && (data.error.message || data.error);
          if (typeof msg !== 'string') msg = 'TOKEN_REFRESH_FAILED';
          throw authError(msg, res.status, data);
        }
        return data || {};
      });
    });
  }

  function applyAuthTokens(res) {
    var s = state.session;
    if (!s) return null;
    s.idToken = res.idToken || res.id_token || s.idToken || '';
    s.refreshToken = res.refreshToken || res.refresh_token || s.refreshToken || '';
    var ttl = parseInt(res.expiresIn || res.expires_in, 10);
    if (!ttl || ttl < 0) ttl = 3600;
    s.expiresAt = Date.now() + ttl * 1000;
    s.authUid = res.localId || res.user_id || s.authUid || '';
    s.authEmail = res.email || s.authEmail || '';
    try { noteServerTimeFromToken(s.idToken); } catch (e) {}   /* v1.7.2 — 서버 시각 오프셋(없으면 무시) */
    return s;
  }

  function hasToken() { return !!(state.session && state.session.idToken); }
  function tokenFresh() {
    var s = state.session;
    return !!(s && s.idToken && s.expiresAt && Date.now() < (s.expiresAt - TOKEN_MARGIN_MS));
  }

  function refreshIdToken() {
    var s = state.session;
    if (!s || !s.refreshToken) return Promise.reject(authError('no_refresh_token'));
    return authTokenPost({ grant_type: 'refresh_token', refresh_token: s.refreshToken }).then(function (res) {
      var before = s.idToken;
      applyAuthTokens(res);
      saveSession(s);
      if (before !== s.idToken) restartLiveFeed();
      return s.idToken;
    }, function (e) {
      var code = String((e && e.code) || '');
      if (code === 'TOKEN_EXPIRED' || code === 'INVALID_REFRESH_TOKEN' || code === 'USER_DISABLED' || code === 'USER_NOT_FOUND' || (e && e.status === 400)) {
        clearSession();
        setSyncState('signedout');
      }
      throw e;
    });
  }

  function ensureToken(force) {
    if (!state.session) return Promise.reject(authError('no_token'));
    if (!force && tokenFresh()) return Promise.resolve(state.session.idToken);
    if (!state.session.refreshToken) return Promise.reject(authError('no_token'));
    return refreshIdToken();
  }

  /* =====================================================================
   * 3. 로그인 세션 (localStorage 유지)
   * =================================================================== */
  var state = {
    session: null,
    lastRev: lsGet(LAST_REV_KEY) || '',
    sharedPrefsJson: lsGet(SHARED_PREFS_KEY) || '',
    empDir: null,          /* 이름(공백 제거) → 사번 */
    empDirAt: 0,
    myMemberId: '',        /* 로그인한 사람의 근무표 명단 id */
    migrationNeeded: false,
    syncing: null,
    lastSyncAt: 0,
    pushTimer: null,
    pushInFlight: false,
    pushFailedAt: 0,
    dirty: {},
    pushQueued: false,     /* v1.7.3 — 응답 대기 중 새로 들어온 저장(직렬 순차 flush) */
    etags: {},             /* v1.7.3 — 마지막 pull 에서 받은 자식별 Firebase ETag (If-Match 조건부 쓰기) */
    conflict: null,        /* v1.7.3 — 412 충돌 안내 상태 */
    cloudStarted: false,
    liveStarted: false,
    sse: null,
    sseToken: '',
    pollTimer: null,
    noUsers: false,
    domPatched: false,
    setupInjected: false,
    needRoleReload: false,
    firstPullDone: false,
    readOnlyNoticedAt: 0
  };

  function loadSession() {
    var s = parseJsonText(lsGet(SESSION_KEY) || 'null', null);
    if (s && s.uid) return s;
    return null;
  }
  function saveSession(s) {
    var prevToken = state.session && state.session.idToken;
    state.session = s || null;
    if (s) lsSet(SESSION_KEY, JSON.stringify(s));
    else lsRemove(SESSION_KEY);
    mirrorRoleToSessionStorage();
    updateSyncCard();
    /* 토큰이 새로 생기거나 바뀌면 실시간 연결을 새 토큰으로 다시 연다 */
    if ((s && s.idToken ? s.idToken : '') !== (prevToken || '')) {
      try { restartLiveFeed(); } catch (e) {}
    }
    try { scheduleAlarmSync(); } catch (e) {}
  }
  function clearSession() {
    saveSession(null);
    lsRemove(LAST_REV_KEY);
    lsRemove(LAST_REV_KEY + '_staging');
    state.lastRev = '';
    restartLiveFeed();
    try { scheduleAlarmSync(); } catch (e) {}
  }
  /* 페이지는 sessionStorage 의 값으로 처음 권한을 잡는다(로드 직후 1회). 토큰이 있어야 관리자 */
  function mirrorRoleToSessionStorage() {
    var s = state.session;
    var admin = !!(s && s.is_admin && s.idToken);
    ssSet('roster_is_admin', admin ? '1' : '0');
    ssSet('roster_is_owner', s && s.is_owner && s.idToken ? '1' : '0');
  }
  function hasWriteRight() {
    var s = state.session;
    return !!(s && s.status === 'approved' && s.is_admin && s.idToken);
  }
  /* v1.6.9 — 승인된 로그인 사용자(관리자 포함)는 원티드 신청을 할 수 있다. 실제 RTDB 저장은 규칙이 허용할 때만 된다. */
  function hasWantedWriteRight() {
    var s = state.session;
    return !!(s && s.status === 'approved' && s.idToken);
  }
  function isOwnerNow() {
    var s = state.session;
    return !!(s && s.status === 'approved' && s.is_owner && s.idToken);
  }
  function userPayload(s) {
    return {
      emp_no: s.emp_no,
      name: s.name,
      status: s.status || 'approved',
      role: s.is_admin ? 'admin' : 'member'
    };
  }
  function uidOf(empNo) {
    return String(empNo || '').replace(/[.#$\[\]\/\s]/g, '').slice(0, 40);
  }
  function normName(v) { return String(v || '').replace(/\s+/g, ''); }
  /* 사번 정규화 — 공백 제거 · 엑셀이 숫자로 저장하며 붙인 '.0' 제거 · 영문 대소문자 통일 */
  function normEmp(v) {
    return String(v === undefined || v === null ? '' : v).replace(/\s+/g, '').replace(/\.0+$/, '').toUpperCase();
  }
  function memberEmpNoOf(m) {
    if (!m) return '';
    return String(m.empNo || m.empId || m.emp_id || '').trim();
  }

  /* ---- 로그인한 사람 ↔ 근무표 명단(members) 연결 --------------------------
     · 사번이 명단에서 유일하게 한 명과 맞으면 그 사람(이름이 살짝 달라도 사번으로 추적)
     · 사번이 여러 명과 겹치면(예전 사번 중복) 정규화 이름까지 일치하는 한 명만
     · 사번으로 못 찾으면 정규화 이름이 유일하게 한 명일 때만 — 동명이인은 엉뚱한 사람을 고르지 않는다 */
  function findMemberForUser(name, empId) {
    var members = localShared('members');
    if (!members || !members.length) return null;
    var em = normEmp(empId);
    var nm = normName(name);
    var i, byEmp = [], byName = [];
    if (em) {
      for (i = 0; i < members.length; i++) {
        if (normEmp(memberEmpNoOf(members[i])) === em) byEmp.push(members[i]);
      }
      if (byEmp.length === 1) return byEmp[0];
      if (byEmp.length > 1) {
        if (!nm) return null;
        for (i = 0; i < byEmp.length; i++) if (normName(byEmp[i].name) === nm) byName.push(byEmp[i]);
        return byName.length === 1 ? byName[0] : null;
      }
    }
    if (nm) {
      byName = [];
      for (i = 0; i < members.length; i++) if (normName(members[i].name) === nm) byName.push(members[i]);
      if (byName.length === 1) return byName[0];
    }
    return null;
  }

  /* 로그인·가입하면 이 기기의 개인 달력 기본값을 본인으로 맞춘다(예전 m1 고정 문제 해결) */
  function syncMyMemberFromUser(name, empId) {
    var m = findMemberForUser(name, empId);
    if (!m) return null;
    try {
      var prefs = readJson(DATA_PREFIX + 'prefs', {});
      if (prefs.myMemberId !== m.id) {
        prefs.myMemberId = m.id;
        lsSet(DATA_PREFIX + 'prefs', JSON.stringify(prefs));
      }
      state.myMemberId = m.id;
      /* 예전 버전이 이 기기에 남긴 '다른 사람' 선택도 본인으로 돌려놓는다 */
      var saved = lsGet(DEVICE_MEMBER_KEY) || '';
      if (saved && saved !== m.id) {
        lsSet(DEVICE_MEMBER_KEY, m.id);
        ssSet('roster_device_my_member_id', m.id);
      }
      window.rosterMyMemberId = m.id;
      try { scheduleAlarmSync(); } catch (e2) {}
    } catch (e) {}
    return m;
  }

  /* ---- /users 의 이름→사번 표(정산표 사원번호) --------------------------- */
  function loadEmpDirCache() {
    var d = parseJsonText(lsGet(EMP_DIR_KEY) || 'null', null);
    if (d && d.map && typeof d.map === 'object') {
      state.empDir = d.map;
      state.empDirAt = Number(d.at) || 0;
    } else if (!state.empDir) {
      state.empDir = {};
    }
    try { window.rosterEmpDirectory = state.empDir; } catch (e) {}
  }

  function refreshEmpDirectory() {
    if (!hasToken()) return Promise.resolve(null);
    return cloudRequest('GET', 'users').then(function (users) {
      var map = {};
      var prioOf = {};
      Object.keys(users || {}).forEach(function (k) {
        var r = users[k] || {};
        var nm = normName(r.name);
        var emp = String(r.emp_id || k || '').trim();
        if (!nm || !emp) return;
        var p = r.status === 'approved' ? 2 : (r.status === 'pending' ? 1 : 0);
        if (!Object.prototype.hasOwnProperty.call(map, nm) || p > prioOf[nm]) {
          map[nm] = emp;
          prioOf[nm] = p;
        }
      });
      state.empDir = map;
      state.empDirAt = Date.now();
      lsSet(EMP_DIR_KEY, JSON.stringify({ at: state.empDirAt, map: map }));
      try { window.rosterEmpDirectory = map; } catch (e) {}
      try { if (typeof window.empDirectoryUpdated === 'function') window.empDirectoryUpdated(); } catch (e) {}
      return map;
    }).catch(function () { return null; });
  }

  /* =====================================================================
   * 4. 근무표 공유 데이터 — 읽기/쓰기
   * =================================================================== */
  function localShared(key) { return readJson(DATA_PREFIX + key, key === 'members' || key === 'rules' ? [] : {}); }

  /* v1.6.17 — 팀원 명단·근무표가 기기에 비어 있는지. 비어 있는데 lastRev 캐시가 서버 rev 와 같으면
     동기화가 '최신 상태'라며 영영 건너뛰어 팀원 0명에 갇힌다 → 이때는 캐시를 무시하고 전체를 다시 받는다. */
  function localDataMissing() {
    var members = localShared('members');
    if (!members || !members.length) return true;
    var shifts = localShared('shifts');
    if (!shifts || typeof shifts !== 'object' || Object.prototype.toString.call(shifts) === '[object Array]') return true;
    return Object.keys(shifts).length === 0;
  }

  function pickSharedPrefs(prefs) {
    var out = {};
    SHARED_PREF_FIELDS.forEach(function (f) {
      if (prefs && prefs[f] !== undefined) out[f] = prefs[f];
    });
    return out;
  }

  function buildPushPayload(keys) {
    var patch = {};
    var any = false;
    if (keys.members) { patch.members = localShared('members'); any = true; }
    if (keys.shifts) { patch.shifts = localShared('shifts'); any = true; }
    if (keys.rules) { patch.rules = localShared('rules'); any = true; }
    if (keys.ots) { patch.ots = localShared('ots'); any = true; }
    if (keys.sharedPrefs) { patch.sharedPrefs = pickSharedPrefs(localShared('prefs')); any = true; }
    if (keys.layout) { patch.layout = localShared('layout'); any = true; }
    if (keys.wanted) { patch.wanted = localShared('wanted'); any = true; }
    if (keys.roster_locks) { patch.roster_locks = localShared('locks'); any = true; }
    if (!any) return null;
    patch.meta = {
      rev: newRev(),
      updated_at: nowIso(),
      updated_by: (state.session && state.session.name) || '',
      app: APP_VERSION
    };
    return patch;
  }

  /* v1.7.3 — 직렬 순차 flush + ETag(If-Match) 조건부 쓰기.
     · 응답을 기다리는 중에 다음 저장이 들어오면 버리지 않고 dirty 에 쌓아 두고, 앞 쓰기가 끝나면 바로 이어서 보낸다.
     · 자식(shifts·ots·wanted …)마다 마지막 pull 에서 받은 ETag 로 If-Match 를 걸어, 다른 기기가 먼저 고쳤으면
       (412 Precondition Failed) 덮어쓰지 않고 인페이지 알림을 띄운다.
     v1.7.4 — 긴급 수정: 실제 Firebase RTDB 는 GET·PATCH·POST 에 If-Match 를 허용하지 않는다(HTTP 400
       "The 'if-match' header is not supported with GET, PATCH or POST requests"). 조건부 쓰기는 반드시
       PUT + If-Match 로만 보낸다(일치 200 · 불일치 412). ETag 가 없을 때(첫 저장 등)만 If-Match 없는 PATCH 로 보낸다. */
  function flushPush() {
    state.pushTimer = null;
    if (!hasWriteRight()) { state.dirty = {}; return; }
    if (state.pushInFlight) { state.pushQueued = true; return; }
    var keys = state.dirty;
    state.dirty = {};
    var patch = buildPushPayload(keys);
    if (!patch) return;
    var root = rosterRoot();
    var metaW = patch.meta;
    var children = Object.keys(keys).filter(function (k) { return Object.prototype.hasOwnProperty.call(patch, k) && k !== 'meta'; });
    if (!children.length) return;
    state.pushInFlight = true;
    state.pushQueued = false;
    var idx = 0;
    var conflict = null;
    var permanent = null;   /* v1.7.4 — 영구 요청 오류(4xx)로 실패한 자식 */
    function isPermanentWriteError(e) {
      var st = e && e.status;
      /* 412(충돌)·408(타임아웃)·429(요청 제한)는 일시적/별도 처리 — 그 밖의 4xx 는 다시 보내도 같은 실패 */
      return st >= 400 && st < 500 && st !== 408 && st !== 412 && st !== 429;
    }
    function nextChild() {
      if (idx >= children.length) return Promise.resolve();
      var child = children[idx++];
      var etag = (state.etags && state.etags[child]) || '';
      var box = { etag: '' };
      var opts = { onEtag: function (e) { box.etag = e || ''; } };
      /* v1.7.4 — 조건부 쓰기(If-Match)는 PUT 으로만. 실제 Firebase 는 PATCH+If-Match 를 HTTP 400 으로 거부한다.
         본문(patch[child])은 자식 전체 객체라 PUT(교체)과 기존 PATCH 의 결과가 같다. If-Match 로 덮어쓰기를 막는다.
         · ETag 가 있으면: PUT + If-Match (+ X-Firebase-ETag:true → 성공 응답에 새 ETag 가 실려 온다)
         · ETag 가 없으면(첫 저장·새 노드): If-Match 없는 PATCH(병합, 400 없음) — PATCH 에는 절대 If-Match 를 붙이지 않는다. */
      var method = 'PATCH';
      if (etag) { method = 'PUT'; opts.headers = { 'If-Match': etag }; opts.etag = true; }
      return cloudRequest(method, root + '/' + child, patch[child], undefined, opts).then(function () {
        if (box.etag) { state.etags = state.etags || {}; state.etags[child] = box.etag; }
        else if (etag) { /* 새 ETag 를 못 받았으면 낡은 ETag 를 지운다 — 다음 쓰기가 자기 자신과 412 나지 않게 */
          if (state.etags) delete state.etags[child];
        }
        return nextChild();
      }, function (e) {
        if (e && e.status === 412) { conflict = { child: child, path: root + '/' + child }; return; }
        if (isPermanentWriteError(e)) {
          /* v1.7.4 — 영구 요청 오류(400·403 등)는 같은 요청을 다시 보내도 실패한다. 이 자식만 실패로 남기고
             다음 자식 저장은 계속 진행해, 무한 재시도 타이머가 뒤따른 자식 저장(shifts 등)을 막지 않게 한다. */
          if (!permanent) permanent = { child: child, error: e };
          return nextChild();
        }
        throw e;
      });
    }
    nextChild().then(function () {
      if (conflict) {
        var ce = new Error('다른 기기에서 먼저 수정됨');
        ce.status = 412; ce.conflict = conflict;
        throw ce;
      }
      if (permanent) {
        /* v1.7.4 — 일부 자식이 영구 오류로 실패(나머지 자식은 이미 저장됨): meta rev 는 올리지 않고 실패로 알린다 */
        var pe = new Error('일부 항목을 저장하지 못했어요 (' + ((permanent.error && permanent.error.status) || '') + ')');
        pe.status = permanent.error && permanent.error.status;
        pe.child = permanent.child;
        pe.permanent = true;
        throw pe;
      }
      /* meta rev 갱신은 자식 저장 뒤에 짧게 따로 보낸다(실패해도 데이터는 이미 저장됨) */
      return cloudRequest('PATCH', root, { meta: { rev: metaW.rev, updated_at: metaW.updated_at, updated_by: metaW.updated_by, app: metaW.app } }).catch(function () { return null; });
    }).then(function () {
      state.pushInFlight = false;
      state.lastRev = metaW.rev;
      lsSet(revKeyForMode(), state.lastRev);
      saveEtags(state.lastRev);
      if (patch.sharedPrefs) {
        state.sharedPrefsJson = JSON.stringify(patch.sharedPrefs);
        lsSet(SHARED_PREFS_KEY, state.sharedPrefsJson);
      }
      state.lastSyncAt = Date.now();
      state.conflict = null;
      setSyncState('ok');
      refreshModeUi();
      /* 응답 대기 중 새로 들어온 저장이 있으면 바로 이어서 직렬 flush */
      if (Object.keys(state.dirty).length) schedulePushKey();
    }).catch(function (e) {
      state.pushInFlight = false;
      if (e && e.status === 412) {
        /* 덮어쓰지 않는다 — 대기 중이던 이번 저장은 비우고 인페이지 알림 */
        state.dirty = {};
        state.conflict = { at: Date.now(), child: (e.conflict && e.conflict.child) || '', mode: effectiveMode() };
        try { lsRemove(revKeyForMode()); } catch (e2) {}   /* 다음 동기화·새로고침 때 서버 최신값을 전체 재조회 */
        setSyncState('conflict', e);
        refreshModeUi();
        return;
      }
      if (e && e.permanent) {
        /* v1.7.4 — 영구 요청 오류난 자식은 다시 큐에 넣지 않는다(같은 오류를 반복해 다른 자식 저장을 막지 않게).
           나머지 자식은 저장됐고 ETag 도 갱신됐다. 응답 대기 중 새 수정이 있으면 바로 이어서 flush 한다. */
        setSyncState('fail', e);
        state.lastPermanentFail = { at: Date.now(), child: e.child || '', status: e.status || 0 };
        if (Date.now() - state.pushFailedAt > 20000) {
          state.pushFailedAt = Date.now();
          toast('일부 항목을 클라우드에 저장하지 못했어요 (' + (e.status || '') + ') — 새로고침 후 다시 시도해 주세요');
        }
        refreshModeUi();
        if (Object.keys(state.dirty).length) schedulePushKey();
        return;
      }
      setSyncState('fail', e);
      /* 새로 들어온 수정이 있으면 그대로 두고, 이전 수정은 다시 올린다 */
      Object.keys(keys).forEach(function (k) { if (!state.dirty[k]) state.dirty[k] = true; });
      if (Date.now() - state.pushFailedAt > 20000) {
        state.pushFailedAt = Date.now();
        toast('클라우드에 저장하지 못했어요. 연결되면 다시 시도합니다');
      }
      setTimeout(function () { if (!state.pushTimer) flushPush(); }, 6000);
    });
  }

  function schedulePushKey(reason) {
    if (reason && reason !== 'retry') state.dirty[reason] = true;
    if (state.pushInFlight) { state.pushQueued = true; return; }   /* 대기 중 저장 — flushPush 완료 후 이어서 */
    if (state.pushTimer) return;
    state.pushTimer = setTimeout(flushPush, 700);
  }

  function noticeReadOnly() {
    if (Date.now() - state.readOnlyNoticedAt < 8000) return;
    state.readOnlyNoticedAt = Date.now();
    toast(state.session ? '조회 전용 계정이에요. 근무표 수정은 관리자만 저장됩니다' : '로그인하면 관리자만 근무표를 수정할 수 있어요');
  }

  /* 페이지가 localStorage 에 쓰는 순간을 잡아 서버로 올린다(무한 루프 방지: 내부 쓰기는 원본 함수 사용). */
  (function installStorageHook() {
    try {
      Storage.prototype.setItem = function (key, value) {
        try {
          if (key === 'roster_device_my_member_id') {
            /* 개인 달력에서 고른 내 이름은 기기(localStorage)에도 남긴다 */
            lsSet(DEVICE_MEMBER_KEY, String(value || ''));
            scheduleAlarmSync();
            return protoSetItem.call(this, key, value);
          }
          if (typeof key === 'string' && Object.prototype.hasOwnProperty.call(SHARED_KEYS, key)) {
            var wantedKey = (key === 'roster_v2_wanted');
            var canWriteWanted = wantedKey && hasWantedWriteRight();
            if (!hasWriteRight() && !canWriteWanted) {
              if (key === 'roster_v2_prefs') {
                /* 개인 설정만 저장하고 팀 공유 값은 서버 값으로 되돌린다 */
                value = JSON.stringify(mergePrefsKeepingShared(value));
              } else {
                noticeReadOnly();
                return;
              }
            }
            protoSetItem.call(this, key, value);
            /* v1.6.9 — 팀원(비관리자)의 원티드는 api/wanted/save 가 이미 /roster/wanted 로 저장했다. 여기서 또 올리지 않는다. */
            if (hasWriteRight()) afterLocalWrite(key, value);
            /* 내 근무가 바뀌면 다음 알람을 다시 계산해 네이티브에 넘긴다 */
            if (key === 'roster_v2_shifts' || key === 'roster_v2_prefs' || key === 'roster_v2_members' || key === 'roster_v2_rules') {
              scheduleAlarmSync();
            }
            return;
          }
        } catch (e) {}
        return protoSetItem.call(this, key, value);
      };
    } catch (e) {}
  })();

  /* 개인 설정은 그대로, 팀 공유 값은 마지막으로 받은 서버 값으로 되돌린다 */
  function mergePrefsKeepingShared(rawValue) {
    var incoming = parseJsonText(String(rawValue || '{}'), {});
    var shared = null;
    try { shared = JSON.parse(state.sharedPrefsJson || '{}'); } catch (e) { shared = null; }
    if (!shared) return incoming;
    SHARED_PREF_FIELDS.forEach(function (f) {
      if (shared[f] !== undefined) incoming[f] = shared[f];
    });
    return incoming;
  }

  function afterLocalWrite(key, value) {
    var child = SHARED_KEYS[key];
    if (!child) return;
    if (child === 'sharedPrefs') {
      var subset = JSON.stringify(pickSharedPrefs(parseJsonText(String(value || '{}'), {})));
      if (subset === state.sharedPrefsJson) return;  /* 개인 설정만 바뀐 경우 */
      state.sharedPrefsJson = subset;
      lsSet(SHARED_PREFS_KEY, subset);
    }
    schedulePushKey(child);
  }

  /* v1.7.2 — 구역명 '슬기' → '술기' 자동 정규화(서버 수신값·기존 기기 저장값 공통) */
  function normZoneKo(z) { var v = String(z === undefined || z === null ? '' : z).trim(); return v === '슬기' ? '술기' : v; }
  function normLayoutZones(layout) {
    if (!layout || typeof layout !== 'object') return layout;
    Object.keys(layout).forEach(function (k) {
      var arr = layout[k];
      if (Array.isArray(arr)) arr.forEach(function (e) { if (e && e.zone !== undefined) e.zone = normZoneKo(e.zone); });
      else if (arr && typeof arr === 'object' && arr.zones && typeof arr.zones === 'object') {
        Object.keys(arr.zones).forEach(function (id) { arr.zones[id] = normZoneKo(arr.zones[id]); });
      }
    });
    return layout;
  }
  function normWantedZones(w) {
    if (!w || typeof w !== 'object') return w;
    Object.keys(w).forEach(function (mk) {
      var md = w[mk];
      if (md && typeof md === 'object' && md.layout && md.layout.zones && typeof md.layout.zones === 'object') {
        Object.keys(md.layout.zones).forEach(function (id) { md.layout.zones[id] = normZoneKo(md.layout.zones[id]); });
      }
    });
    return w;
  }
  function normalizeZoneStorage() {
    try {
      var mraw = lsGet(DATA_PREFIX + 'members');
      if (mraw) {
        var ms = JSON.parse(mraw); var ch = false;
        (Array.isArray(ms) ? ms : []).forEach(function (m) { if (m && m.zone === '슬기') { m.zone = '술기'; ch = true; } });
        if (ch) lsSet(DATA_PREFIX + 'members', JSON.stringify(ms));
      }
      var lraw = lsGet(DATA_PREFIX + 'layout');
      if (lraw) { var lay = JSON.parse(lraw); var c2 = JSON.stringify(lay); normLayoutZones(lay); if (JSON.stringify(lay) !== c2) lsSet(DATA_PREFIX + 'layout', JSON.stringify(lay)); }
      var wraw = lsGet(DATA_PREFIX + 'wanted');
      if (wraw) { var w = JSON.parse(wraw); var c3 = JSON.stringify(w); normWantedZones(w); if (JSON.stringify(w) !== c3) lsSet(DATA_PREFIX + 'wanted', JSON.stringify(w)); }
    } catch (e) {}
  }

  /* =====================================================================
   * 5. 서버 → 기기 반영 / 최초 시드
   * =================================================================== */
  function applyRemote(remote) {
    var changed = [];
    if (remote.members !== undefined && remote.members !== null) {
      var members = toArray(remote.members);
      if (members.length) {
        members.forEach(function (m) { if (m && m.zone === '슬기') m.zone = '술기'; });   /* v1.7.2 — '슬기' → '술기' */
        var txt = JSON.stringify(members);
        if (lsGet(DATA_PREFIX + 'members') !== txt) { lsSet(DATA_PREFIX + 'members', txt); changed.push('members'); }
      }
    }
    if (remote.rules !== undefined && remote.rules !== null) {
      var rules = toArray(remote.rules);
      if (rules.length) {
        rules = ensureRuleCodes(rules);   /* v1.6.12 — 청가·병가OFF·결근·연수·민방위·장기재직·임신동행 보충(34종 통일) */
        var rtxt = JSON.stringify(rules);
        if (lsGet(DATA_PREFIX + 'rules') !== rtxt) { lsSet(DATA_PREFIX + 'rules', rtxt); changed.push('rules'); }
      }
    }
    ['shifts', 'ots'].forEach(function (k) {
      var v = remote[k];
      if (v === undefined || v === null || typeof v !== 'object') return;
      var t = JSON.stringify(v);
      if (lsGet(DATA_PREFIX + k) !== t) { lsSet(DATA_PREFIX + k, t); changed.push(k); }
    });
    if (remote.sharedPrefs && typeof remote.sharedPrefs === 'object') {
      var prefs = readJson(DATA_PREFIX + 'prefs', {});
      var touched = false;
      SHARED_PREF_FIELDS.forEach(function (f) {
        if (remote.sharedPrefs[f] !== undefined && prefs[f] !== remote.sharedPrefs[f]) {
          prefs[f] = remote.sharedPrefs[f];
          touched = true;
        }
      });
      var subset = JSON.stringify(pickSharedPrefs(remote.sharedPrefs));
      state.sharedPrefsJson = subset;
      lsSet(SHARED_PREFS_KEY, subset);
      if (touched) {
        lsSet(DATA_PREFIX + 'prefs', JSON.stringify(prefs));
        changed.push('prefs');
      }
    }
    if (remote.layout !== undefined && remote.layout !== null && typeof remote.layout === 'object') {
      normLayoutZones(remote.layout);   /* v1.7.2 — layout.zones '슬기' → '술기' */
      var lytxt = JSON.stringify(remote.layout);
      if (lsGet(DATA_PREFIX + 'layout') !== lytxt) { lsSet(DATA_PREFIX + 'layout', lytxt); changed.push('layout'); }
    }
    if (remote.wanted !== undefined && remote.wanted !== null && typeof remote.wanted === 'object') {
      normWantedZones(remote.wanted);   /* v1.7.2 — wanted.*.layout.zones '슬기' → '술기' */
      var wtx = JSON.stringify(remote.wanted);
      if (lsGet(DATA_PREFIX + 'wanted') !== wtx) { lsSet(DATA_PREFIX + 'wanted', wtx); changed.push('wanted'); }
    }
    if (remote.roster_locks !== undefined && remote.roster_locks !== null && typeof remote.roster_locks === 'object') {
      var lktxt = JSON.stringify(remote.roster_locks);
      if (lsGet(DATA_PREFIX + 'locks') !== lktxt) { lsSet(DATA_PREFIX + 'locks', lktxt); changed.push('locks'); }
    }
    return changed;
  }

  function pullAll(meta) {
    var root = rosterRoot();
    var childNames = ['members', 'shifts', 'rules', 'ots', 'sharedPrefs', 'layout', 'wanted', 'roster_locks'];
    var tags = {};
    return Promise.all(childNames.map(function (nm) {
      return cloudGetEtag(root + '/' + nm).then(function (r) { tags[nm] = r.etag || ''; return r.data; }, function () { return undefined; });
    })).then(function (arr) {
      state.etags = tags;   /* v1.7.3 — 자식별 ETag 저장(다음 쓰기의 If-Match 기준) */
      var remote = { members: arr[0], shifts: arr[1], rules: arr[2], ots: arr[3], sharedPrefs: arr[4], layout: arr[5], wanted: arr[6], roster_locks: arr[7] };
      /* v1.6.17 — members·shifts·rules 중 하나라도 조회 실패(undefined)면 '서버와 맞췄다'고 lastRev 를
         저장하지 않는다. 실패를 최신 상태로 덮어쓰면 다음 동기화가 rev 가 같다며 영영 건너뛰어
         팀원 0명 상태에 갇힌다. 이번에는 반영하지 않고 연결 실패로 두어 다음 확인에서 다시 받는다. */
      var failedCritical = [];
      if (arr[0] === undefined) failedCritical.push('members');
      if (arr[1] === undefined) failedCritical.push('shifts');
      if (arr[2] === undefined) failedCritical.push('rules');
      if (failedCritical.length) {
        var failErr = new Error('필수 데이터를 받지 못했어요 (' + failedCritical.join(', ') + ')');
        state.lastSyncAt = Date.now();
        setSyncState('fail', failErr);
        return { error: failErr, failed: failedCritical };
      }
      var changed = [];   /* members·rules 가 서버에 없으면 local 유지 */
      if (remote.shifts || remote.members || remote.rules || remote.ots || remote.sharedPrefs || remote.layout || remote.wanted || remote.roster_locks) {
        changed = applyRemote(remote);
      }
      state.lastRev = (meta && meta.rev) || '';
      lsSet(revKeyForMode(), state.lastRev);
      saveEtags(state.lastRev);
      state.lastSyncAt = Date.now();
      if (meta && meta.splash_rev && meta.splash_rev !== lsGet(SPLASH_REV_KEY)) fetchSplash();
      setSyncState('ok');
      if (changed.length) {
        rerender();
        if (!state.firstPullDone) {
          toast('팀 근무표를 클라우드에서 받았어요');
        } else {
          toast('팀 근무표가 업데이트되어 새로 반영했어요');
        }
      }
      var wasFirstPull = !state.firstPullDone;   /* v1.7.5 — 첫 pull 완료 여부 기록 */
      state.firstPullDone = true;
      scheduleAlarmSync();   /* 받은 근무표로 다음 알람 다시 계산 */
      /* v1.7.5 — 첫 pull 완료(또는 다른 기기가 rules 를 바꾼 pull) 때 자동 편성 ⚙ 규칙 shiftTimes 를
         서버 roster_v2_rules 기준으로 재동기화한다(부팅 직후 pull 전 마운트된 기본 시각 고정 방지). */
      if ((wasFirstPull || changed.indexOf('rules') >= 0) && typeof window.__schedSyncRulesFromPull === 'function') {
        try { window.__schedSyncRulesFromPull(); } catch (e) {}
      }
      return { changed: changed };
    });
  }

  function seedCloud() {
    var patch = buildPushPayload({ members: 1, shifts: 1, rules: 1, ots: 1, sharedPrefs: 1, layout: 1, wanted: 1, roster_locks: 1 });
    if (!patch) return Promise.resolve({});
    patch.meta.seeded = true;
    patch.meta.seeded_at = nowIso();
    return cloudRequest('PATCH', rosterRoot(), patch).then(function () {
      state.lastRev = patch.meta.rev;
      lsSet(revKeyForMode(), state.lastRev);
      state.sharedPrefsJson = JSON.stringify(patch.sharedPrefs);
      lsSet(SHARED_PREFS_KEY, state.sharedPrefsJson);
      state.lastSyncAt = Date.now();
      state.firstPullDone = true;
      setSyncState('ok');
      toast('팀 근무표를 클라우드에 처음 올렸어요');
      return { seeded: true };
    });
  }

  /* v1.7.2 — 로그인·가입 직후 첫 동기화가 끝난 뒤에만 새로고침한다.
     pull 이 오래 걸리거나 응답이 없을 때를 위한 안전망(9초)만 둔다. */
  function reloadWhenPullSettled(p) {
    var done = false;
    function go() { if (done) return; done = true; try { location.reload(); } catch (e) {} }
    try { Promise.resolve(p).then(go, go); } catch (e) { go(); return; }
    setTimeout(go, 9000);
  }

  function syncNow(reason) {
    if (state.syncing) return state.syncing;
    /* 로그인 전(idToken 없음)에는 RTDB 에 요청하지 않는다 — 401 대신 로그인 안내만 */
    if (!hasToken()) {
      setSyncState('signedout');
      return Promise.resolve({ skipped: 'no_token' });
    }
    /* 방금 고친 내용을 올리는 중이면, 낡은 서버 값으로 덮어쓰지 않게 이번 확인은 건너뛴다 */
    if (state.pushTimer || state.pushInFlight) return Promise.resolve({ skipped: 'pushing' });
    var p = cloudRequest('GET', rosterRoot() + '/meta').then(function (meta) {
      state.lastSyncAt = Date.now();
      if (!meta) {
        /* 서버가 비어 있음 → 관리자 기기에서만 최초 1회 올린다 */
        if (hasWriteRight()) return seedCloud();
        setSyncState('ok');
        return { empty: true };
      }
      /* v1.6.17 — lastRev 캐시는 '그 리비전을 끝까지 받아 맞췄다'는 뜻일 때만 믿는다.
         · 수동 [지금 동기화](manual)는 언제나 전체 재조회
         · 팀원 명단·근무표가 비어 있으면 meta.rev === lastRev 여도 무조건 전체 재조회 */
      var metaRev = (meta && meta.rev) || '';
      var forceFull = (reason === 'manual') || localDataMissing();
      if (!forceFull && metaRev && metaRev === state.lastRev) {
        if (!Object.keys(state.etags || {}).length) loadEtags(metaRev);   /* v1.7.3 — 새로고침 뒤 ETag 복원 */
        if (meta.splash_rev && meta.splash_rev !== lsGet(SPLASH_REV_KEY)) fetchSplash();
        setSyncState('ok');
        return pullWantedOnly();   /* v1.6.9 — 팀원 원티드 저장은 rev 를 올리지 않으므로 wanted 만 가볍게 확인 */
      }
      return pullAll(meta);
    }).catch(function (e) {
      if (e && e.code === 'no_token') setSyncState('signedout');
      else setSyncState('fail', e);
      return { error: e };
    });
    state.syncing = p;
    p.then(function () { state.syncing = null; }, function () { state.syncing = null; });
    return p;
  }

  /* v1.6.9 — /roster/wanted 만 따로 확인(팀원이 저장한 원티드가 rev 변화 없이도 모두에게 반영되게) */
  function pullWantedOnly() {
    /* v1.7.4 — wanted 도 X-Firebase-ETag 로 읽어 ETag 를 최신으로 맞춘다(팀원 원티드 저장은 rev 를 올리지 않는다).
       최신 ETag 없이 관리자가 저장하면 PUT + If-Match 가 거짓 412 로 막히므로, 같은 GET 으로 데이터와 ETag 를 함께 받는다. */
    return cloudGetEtag(rosterRoot() + '/wanted').catch(function () { return undefined; }).then(function (r) {
      var w = r ? r.data : undefined;
      if (w === undefined || w === null || typeof w !== 'object') return { unchanged: true };
      if (r.etag) {
        state.etags = state.etags || {};
        state.etags.wanted = r.etag;
        saveEtags(state.lastRev);
      }
      normWantedZones(w);   /* v1.7.2 — 가볍게 다시 읽은 wanted 의 layout.zones 도 '슬기' → '술기' */
      var t = JSON.stringify(w);
      if (lsGet(DATA_PREFIX + 'wanted') === t) return { unchanged: true };
      lsSet(DATA_PREFIX + 'wanted', t);
      rerender();
      return { changed: ['wanted'] };
    });
  }

  var syncDebounce = null;
  function scheduleSync() {
    if (syncDebounce) return;
    syncDebounce = setTimeout(function () {
      syncDebounce = null;
      syncNow('live');
    }, 600);
  }

  function startLive() {
    if (state.liveStarted) return;
    state.liveStarted = true;
    /* 1) 실시간: RTDB 스트리밍(SSE)으로 rev 변화만 감시 — 토큰은 ?auth= 로 붙는다 */
    restartLiveFeed();
    /* 2) 보완: 15초마다 rev 만 가볍게 확인 (화면이 꺼져 있거나 로그인 전이면 쉰다) */
    state.pollTimer = setInterval(function () {
      try {
        if (document.hidden) return;
        if (!hasToken()) return;
        if (Date.now() - state.lastSyncAt < 5000) return;
        syncNow('poll');
      } catch (e) {}
    }, 15000);
    /* 3) 포그라운드 복귀 시 바로 확인 */
    /* 4) 권한은 바뀔 수 있다(강등·삭제). 2분마다, 화면 복귀 때 한 번 더 확인한다. */
    setInterval(function () {
      try {
        if (document.hidden || !state.session || !hasToken()) return;
        refreshSessionFromCloud();
      } catch (e) {}
    }, 120000);

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (state.session && hasToken()) refreshSessionFromCloud();
      if (hasToken()) syncNow('resume');
      /* 화면으로 돌아오면 그 사이 바뀐 근무표·설정을 알람에 다시 반영한다 */
      try { scheduleAlarmSync(200); } catch (e) {}
      if (state.needRoleReload) {
        state.needRoleReload = false;
        setTimeout(function () { try { location.reload(); } catch (e) {} }, 1200);
      }
    });
  }

  /* 토큰이 바뀌면(로그인·갱신) 스트림을 새 토큰으로 다시 연다. 로그아웃이면 닫는다. */
  function restartLiveFeed() {
    try {
      if (state.sse) { try { state.sse.close(); } catch (e) {} }
    } catch (e) {}
    state.sse = null;
    state.sseToken = '';
    if (typeof window.EventSource !== 'function') return;
    if (!hasToken()) { updateSyncCard(); return; }
    try {
      var token = state.session.idToken;
      var es = new EventSource(CLOUD_BASE + '/' + rosterRoot() + '/meta/rev.json?auth=' + encodeURIComponent(token));
      state.sse = es;
      state.sseToken = token;
      es.onmessage = function (ev) {
        try {
          var obj = JSON.parse(ev.data);
          var rev = obj && obj.data;
          if (rev === null || rev === undefined) return;
          rev = String(rev);
          if (rev && rev !== state.lastRev) scheduleSync();
        } catch (e) {}
      };
      es.onerror = function () {
        /* EventSource 자동 재연결 + 아래 15초 확인이 보완. 토큰이 바뀌었으면 새 URL 로 다시 연다 */
        try {
          if (hasToken() && state.session.idToken !== state.sseToken) restartLiveFeed();
        } catch (e) {}
      };
    } catch (e) {
      state.sse = null;
    }
    updateSyncCard();
  }

  /* =====================================================================
   * 6. 첫 화면(스플래시) 이미지 — localStorage + Firebase /roster/splash
   * =================================================================== */
  function dataUrlToBlob(dataUrl) {
    var comma = dataUrl.indexOf(',');
    var header = dataUrl.slice(0, comma);
    var mime = (header.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    var bin = atob(dataUrl.slice(comma + 1));
    var len = bin.length;
    var arr = new Uint8Array(len);
    for (var i = 0; i < len; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  function hasSplash() {
    try { return !!lsGet(SPLASH_KEY); } catch (e) { return false; }
  }

  function splashResponse() {
    var data = lsGet(SPLASH_KEY);
    if (!data) return jsonResponse({ ok: false, error: 'not_found' }, 404);
    try {
      var blob = dataUrlToBlob(data);
      return new Response(blob, { status: 200, headers: { 'Content-Type': blob.type || 'image/jpeg' } });
    } catch (e) {
      return jsonResponse({ ok: false, error: 'not_found' }, 404);
    }
  }

  function saveSplash(init) {
    return new Promise(function (resolve) {
      if (!hasWriteRight()) { resolve(jsonResponse({ ok: false, error: 'admin_only' }, 403)); return; }
      try {
        var fd = init && init.body;
        var file = fd && typeof fd.get === 'function' ? fd.get('file') : null;
        if (!file) { resolve(jsonResponse({ ok: false, error: 'no_file' }, 400)); return; }
        var fr = new FileReader();
        fr.onload = function () {
          var dataUrl = String(fr.result);
          if (dataUrl.length > 260 * 1024) { resolve(jsonResponse({ ok: false, error: 'too_large' }, 400)); return; }
          lsSet(SPLASH_KEY, dataUrl);
          var rev = newRev();
          var mime = (dataUrl.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
          var patch = { splash: { data: dataUrl, mime: mime, updated_at: nowIso() }, meta: { rev: rev, splash_rev: rev, updated_at: nowIso(), updated_by: (state.session && state.session.name) || '' } };
          cloudRequest('PATCH', 'roster', patch).then(function () {
            state.lastRev = rev;
            lsSet(LAST_REV_KEY, rev);
            lsSet(SPLASH_REV_KEY, rev);
            setSyncState('ok');
            resolve(jsonResponse({ ok: true }));
          }).catch(function () {
            resolve(jsonResponse({ ok: false, error: 'network' }, 503));
          });
        };
        fr.onerror = function () { resolve(jsonResponse({ ok: false, error: 'read_fail' }, 400)); };
        fr.readAsDataURL(file);
      } catch (e) {
        resolve(jsonResponse({ ok: false, error: 'fail' }, 400));
      }
    });
  }

  function deleteSplash() {
    if (!isOwnerNow()) return Promise.resolve(jsonResponse({ ok: false, error: 'owner_only' }, 403));
    lsRemove(SPLASH_KEY);
    lsRemove(SPLASH_REV_KEY);
    var rev = newRev();
    return cloudRequest('PATCH', 'roster', { splash: null, meta: { rev: rev, updated_at: nowIso(), updated_by: (state.session && state.session.name) || '' } })
      .then(function () {
        state.lastRev = rev;
        lsSet(LAST_REV_KEY, rev);
        return jsonResponse({ ok: true });
      })
      .catch(function () { return jsonResponse({ ok: false, error: 'network' }, 503); });
  }

  function fetchSplash() {
    return cloudRequest('GET', 'roster/splash').then(function (s) {
      if (!s || !s.data) return;
      lsSet(SPLASH_KEY, String(s.data));
      lsSet(SPLASH_REV_KEY, String((s && s.updated_at) || ''));
      try { if (typeof window.updateSplashUI === 'function') window.updateSplashUI(true); } catch (e) {}
    }).catch(function () {});
  }

  /* 페이지는 <img src="api/splash?t=..."> 로 그림을 그린다. fetch 가로채기로는 잡히지 않으므로
     src 설정을 가로채 저장된 data URL 로 바꿔 준다. */
  (function patchImageSrc() {
    try {
      var desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      if (!desc || !desc.set) return;
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () { return desc.get.call(this); },
        set: function (value) {
          if (typeof value === 'string' && value.indexOf('api/splash') >= 0) {
            var data = lsGet(SPLASH_KEY);
            desc.set.call(this, data || BLANK_PIXEL);
            return;
          }
          desc.set.call(this, value);
        }
      });
    } catch (e) {}
  })();

  /* =====================================================================
   * 7. 파일 내보내기(.ics · .xlsx · .csv) → 안드로이드 저장/공유
   * =================================================================== */
  var blobRegistry = {};
  (function patchCreateObjectURL() {
    try {
      var origCreate = URL.createObjectURL;
      if (!origCreate) return;
      URL.createObjectURL = function (obj) {
        var url = origCreate.call(URL, obj);
        try {
          blobRegistry[url] = obj;
          var keys = Object.keys(blobRegistry);
          if (keys.length > 6) delete blobRegistry[keys[0]];
        } catch (e) {}
        return url;
      };
    } catch (e) {}
  })();

  function sendToAndroid(blob, filename) {
    var bridge = window.RosterAndroid;
    if (!bridge || typeof bridge.saveFile !== 'function') return false;
    try {
      var fr = new FileReader();
      fr.onload = function () {
        var dataUrl = String(fr.result);
        var base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        try {
          bridge.saveFile(filename, blob.type || 'application/octet-stream', base64);
        } catch (e) {}
      };
      fr.readAsDataURL(blob);
      return true;
    } catch (e) {
      return false;
    }
  }

  (function patchAnchorDownload() {
    if (!window.HTMLAnchorElement || !HTMLAnchorElement.prototype.click) return;
    var origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      try {
        var href = this.getAttribute('href') || '';
        var filename = this.getAttribute('download');
        if (filename && (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0)) {
          var blob = null;
          if (blobRegistry[href]) blob = blobRegistry[href];
          else if (href.indexOf('data:') === 0) blob = dataUrlToBlob(href);
          if (blob && sendToAndroid(blob, filename)) {
            if (blobRegistry[href]) delete blobRegistry[href];
            return;
          }
        }
      } catch (e) {}
      return origClick.call(this);
    };
  })();

  /* =====================================================================
   * 8. 엑셀(.xlsx) 읽기 — 서버의 /api/parse-excel 을 자바스크립트로 대체
   *    xlsx 는 zip 이므로 중앙 디렉터리를 읽고 deflate 를 DecompressionStream 으로 푼다.
   * =================================================================== */
  function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('no_inflate'));
    }
    var ds = new DecompressionStream('deflate-raw');
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }

  function bytesToText(bytes) {
    return new TextDecoder('utf-8').decode(bytes);
  }

  function readZipEntries(buffer) {
    var dv = new DataView(buffer);
    var len = buffer.byteLength;
    var eocd = -1;
    var stop = Math.max(0, len - 65557);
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
      var name = new TextDecoder('utf-8').decode(new Uint8Array(buffer, p + 46, nameLen));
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
    return inflateRaw(bytes);
  }

  function colIndexFromRef(ref) {
    var m = /^([A-Z]+)/.exec(ref || '');
    if (!m) return -1;
    var idx = 0;
    for (var i = 0; i < m[1].length; i++) idx = idx * 26 + (m[1].charCodeAt(i) - 64);
    return idx - 1;
  }

  function sheetXmlToRows(sharedXml, sheetXml) {
    var shared = [];
    var parser = new DOMParser();
    if (sharedXml) {
      var sdoc = parser.parseFromString(sharedXml, 'application/xml');
      var sis = sdoc.getElementsByTagName('si');
      for (var i = 0; i < sis.length; i++) {
        var ts = sis[i].getElementsByTagName('t');
        var s = '';
        for (var j = 0; j < ts.length; j++) s += ts[j].textContent || '';
        shared.push(s);
      }
    }
    var doc = parser.parseFromString(sheetXml, 'application/xml');
    var rowEls = doc.getElementsByTagName('row');
    var rows = [];
    for (var r = 0; r < rowEls.length; r++) {
      var cells = rowEls[r].getElementsByTagName('c');
      var map = {};
      var maxCol = -1;
      for (var c = 0; c < cells.length; c++) {
        var cell = cells[c];
        var ci = colIndexFromRef(cell.getAttribute('r'));
        if (ci < 0) ci = maxCol + 1;
        if (ci > maxCol) maxCol = ci;
        var type = cell.getAttribute('t') || '';
        var val = '';
        if (type === 'inlineStr') {
          var its = cell.getElementsByTagName('t');
          for (var q = 0; q < its.length; q++) val += its[q].textContent || '';
        } else {
          var vEl = cell.getElementsByTagName('v')[0];
          if (vEl && vEl.textContent != null) {
            var raw = vEl.textContent;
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

  function parseXlsx(buffer) {
    var entries = readZipEntries(buffer);
    var sheetNames = Object.keys(entries).filter(function (n) {
      return n.indexOf('xl/worksheets/sheet') === 0 && /\.xml$/.test(n);
    }).sort();
    if (!sheetNames.length) return Promise.reject(new Error('no_sheet'));
    var sharedTask = entries['xl/sharedStrings.xml']
      ? readZipFile(buffer, entries['xl/sharedStrings.xml']).then(bytesToText)
      : Promise.resolve('');
    var sheetTask = readZipFile(buffer, entries[sheetNames[0]]).then(bytesToText);
    return Promise.all([sharedTask, sheetTask]).then(function (res) {
      return sheetXmlToRows(res[0], res[1]);
    });
  }

  function parseExcel(init) {
    return Promise.resolve().then(function () {
      var fd = init && init.body;
      var file = fd && typeof fd.get === 'function' ? fd.get('file') : null;
      if (!file) return jsonResponse({ ok: false, error: 'no_file' }, 400);
      return file.arrayBuffer().then(function (buffer) {
        return parseXlsx(buffer).then(function (rows) {
          return jsonResponse({ ok: true, rows: rows });
        });
      });
    }).catch(function (e) {
      return jsonResponse({ ok: false, error: String((e && e.message) || e) }, 400);
    });
  }

  /* =====================================================================
   * 9. 계정·권한 (Firebase /users)
   * =================================================================== */
  function fetchUsers() {
    return cloudRequest('GET', 'users').then(function (d) {
      return d && typeof d === 'object' ? d : {};
    });
  }

  function usersToArray(users) {
    return Object.keys(users || {}).map(function (uid) {
      var rec = users[uid] || {};
      return {
        uid: uid,
        emp_id: String(rec.emp_id || uid),
        name: String(rec.name || ''),
        status: String(rec.status || 'pending'),
        is_owner: !!rec.is_owner,
        is_admin: !!rec.is_admin,
        admin_request: !!rec.admin_request,
        role: rec.is_owner || rec.is_admin ? 'admin' : 'member',
        created_at: rec.created_at || ''
      };
    });
  }

  function netError(message) {
    return jsonResponse({ ok: false, error: 'network', message: message || '클라우드에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.' }, 503);
  }

  /* =====================================================================
   * 9-1. v1.4 로그인·가입 — Firebase Auth(이메일/비밀번호) + /users 권한 기록
   *   · 개인번호 = 내부 이메일({사번}@snuh-ems.local) 이고, 짧은 비밀번호는 'snuh!' 로 보정한다.
   *   · v1.3 계정(Firebase Auth 없음)은 예전 해시를 확인한 뒤 Auth 계정을 만들어 그대로 이어 쓴다.
   * =================================================================== */
  function invalidCredentials() {
    return jsonResponse({ ok: false, error: 'invalid_credentials', message: '개인번호 또는 비밀번호가 맞지 않습니다.' }, 401);
  }
  function pendingResponse() {
    return jsonResponse({ ok: false, error: 'pending', message: '대표 관리자 승인 대기 중입니다.' }, 403);
  }
  function rejectedResponse() {
    return jsonResponse({ ok: false, error: 'rejected', message: '접근이 승인되지 않은 계정입니다.' }, 403);
  }
  function authDisabledResponse() {
    return jsonResponse({
      ok: false, error: 'auth_disabled',
      message: 'Firebase 콘솔 ▸ Authentication ▸ 이메일/비밀번호 로그인이 꺼져 있어요. 콘솔에서 활성화한 뒤 다시 시도해 주세요.'
    }, 503);
  }
  function draftSession(uid, empNo, name) {
    return {
      uid: uid, emp_no: empNo, name: name || '',
      status: 'approved', is_admin: false, is_owner: false, admin_request: false, at: nowIso()
    };
  }

  /* Firebase Auth 로 인증된 뒤 /users 기록·권한을 확인해 로그인을 끝낸다 */
  function finishLoginWithAuth(res, uid, empNo) {
    var draft = draftSession(uid, empNo, '');
    state.session = draft;                 /* 토큰으로 /users 를 읽기 위한 임시 세션 */
    applyAuthTokens(res);
    return cloudRequest('GET', 'users/' + encodeURIComponent(uid)).then(function (rec) {
      if (!rec) {
        /* v1.6.6 — Auth 계정을 여기서 지우지 않는다(계정 삭제 호출 제거).
           중복 요청이 다른 사람의 가입 직후에 이 분기를 타면 멀쩡한 Auth 계정이
           사라져 로그인 불가 상태가 된다. 세션만 닫고 미등록 안내만 돌려준다. */
        clearSession();
        return jsonResponse({
          ok: false, error: 'not_registered',
          message: '인증은 되었지만 근무표 계정 정보(/users)가 없습니다. 잠시 뒤 다시 로그인하시거나 [가입 신청]에서 개인번호·이름으로 다시 등록해 주세요. 계속 안 되면 대표 관리자에게 문의해 주세요.'
        }, 404);
      }
      if (rec.status === 'pending') { clearSession(); return pendingResponse(); }
      if (rec.status !== 'approved') { clearSession(); return rejectedResponse(); }
      var s = {
        uid: uid,
        emp_no: rec.emp_id || empNo,
        name: rec.name || '',
        is_admin: !!(rec.is_admin || rec.is_owner),
        is_owner: !!rec.is_owner,
        status: 'approved',
        admin_request: !!rec.admin_request,
        at: nowIso(),
        idToken: draft.idToken,
        refreshToken: draft.refreshToken,
        expiresAt: draft.expiresAt,
        authUid: draft.authUid,
        authEmail: draft.authEmail
      };
      saveSession(s);
      ssSet(WELCOME_KEY, s.name);
      var link = { last_login_at: nowIso(), app: APP_VERSION };
      if (!rec.auth_uid || rec.auth_uid !== s.authUid) {
        link.auth_uid = s.authUid;
        link.auth_migrated_at = nowIso();
        link.updated_at = nowIso();
      }
      cloudRequest('PATCH', 'users/' + encodeURIComponent(uid), link).catch(function () {});
      syncMyMemberFromUser(s.name, s.emp_no);
      refreshEmpDirectory();
      startCloud();
      /* v1.7.2 — 첫 로그인 직후 동기화 끊김 수정: 700ms 타이머로 곧바로 reload 하면
         진행 중인 GET(sharedPrefs·layout·wanted·roster_locks·ots)이 net::ERR_ABORTED 로 끊겨
         첫 로그인에 그 값들이 반영되지 않았다. 초기 pull(성공·실패 모두)이 끝난 뒤에만 reload 한다. */
      reloadWhenPullSettled(syncNow('login'));
      return jsonResponse({ ok: true, token: s.idToken, user: userPayload(s) });
    }, function () {
      clearSession();
      return netError('클라우드에 연결하지 못해 로그인할 수 없어요. 인터넷 연결을 확인해 주세요.');
    });
  }

  /* v1.3 계정 이관 — Firebase Auth 에 없으면 예전 /users 해시를 확인해 계정을 만든다 */
  function migrateLegacyAccount(err, uid, empNo, pw) {
    var code = String((err && err.code) || '');
    if (code === 'OPERATION_NOT_ALLOWED' || code === 'CONFIGURATION_NOT_FOUND') return authDisabledResponse();
    if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
      return jsonResponse({ ok: false, error: 'too_many_attempts', message: '로그인 시도가 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' }, 429);
    }
    var possibleLegacy = (code === 'EMAIL_NOT_FOUND' || code === 'INVALID_LOGIN_CREDENTIALS' ||
      code === 'INVALID_PASSWORD' || code === 'INVALID_EMAIL');
    if (!possibleLegacy) {
      if (!err || !err.status) return netError('Firebase 인증 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
      return jsonResponse({ ok: false, error: 'auth_failed', message: '로그인하지 못했어요 (' + code + ')' }, 400);
    }
    /* 아직 규칙이 열려 있을 때만 읽을 수 있다(로그인 전이므로 토큰이 없다) */
    return cloudRequestOpen('GET', 'users/' + encodeURIComponent(uid)).then(function (rec) {
      if (!rec) return invalidCredentials();
      return verifyPassword(pw, rec).then(function (ok) {
        if (!ok) return invalidCredentials();
        if (rec.status === 'pending') return pendingResponse();
        if (rec.status !== 'approved') return rejectedResponse();
        var email = authEmailOf(empNo);
        var authPw = authPasswordOf(pw);
        return authPost('accounts:signUp', { email: email, password: authPw, returnSecureToken: true })
          .then(function (res) {
            return finishLoginWithAuth(res, uid, rec.emp_id || empNo);
          }, function (e2) {
            if (String((e2 && e2.code) || '') === 'EMAIL_EXISTS') {
              /* 이미 Auth 계정이 있다 — 같은 비밀번호로 다시 시도 */
              return authPost('accounts:signInWithPassword', { email: email, password: authPw, returnSecureToken: true })
                .then(function (res) { return finishLoginWithAuth(res, uid, rec.emp_id || empNo); },
                  function () { return invalidCredentials(); });
            }
            return jsonResponse({
              ok: false, error: 'migration_failed',
              message: 'v1.3 계정을 Firebase Auth로 옮기지 못했어요 (' + String((e2 && e2.code) || '') + ')'
            }, 500);
          });
      });
    }, function () {
      return jsonResponse({
        ok: false, error: 'migration_blocked',
        message: '비밀번호가 다르거나 인증 계정이 아직 준비되지 않았습니다. 잠시 뒤 다시 로그인하시거나 대표 관리자에게 문의해 주세요.'
      }, 409);
    });
  }

  function handleLogin(init) {
    var body = parseJsonText((init && init.body) || '{}', {});
    var empNo = String(body.emp_no || body.emp_id || '').trim().slice(0, 30);
    var pw = String(body.password || '');
    if (!empNo || !pw) {
      return Promise.resolve(jsonResponse({ ok: false, error: 'invalid_input', message: '개인번호와 비밀번호를 입력해 주세요.' }, 400));
    }
    var uid = uidOf(empNo);
    if (!uid) {
      return Promise.resolve(jsonResponse({ ok: false, error: 'invalid_input', message: '개인번호에 쓸 수 없는 문자가 들어 있어요.' }, 400));
    }
    return authPost('accounts:signInWithPassword', {
      email: authEmailOf(empNo), password: authPasswordOf(pw), returnSecureToken: true
    }).then(function (res) {
      return finishLoginWithAuth(res, uid, empNo);
    }, function (err) {
      return migrateLegacyAccount(err, uid, empNo, pw);
    });
  }

  /* 가입 — Firebase Auth 계정을 만들고 /users 에 권한 기록을 남긴다 */
  function handleRegister(init) {
    var body = parseJsonText((init && init.body) || '{}', {});
    var empNo = String(body.emp_no || body.emp_id || '').trim().slice(0, 30);
    var name = String(body.name || '').trim().slice(0, 40);
    var pw = String(body.password || '');
    if (!empNo || !name || pw.length < 4) {
      return Promise.resolve(jsonResponse({ ok: false, error: 'invalid_input', message: '개인번호, 이름, 비밀번호(4자 이상)를 모두 입력해 주세요.' }, 400));
    }
    var uid = uidOf(empNo);
    if (!uid) {
      return Promise.resolve(jsonResponse({ ok: false, error: 'invalid_input', message: '개인번호에 쓸 수 없는 문자가 들어 있어요.' }, 400));
    }
    /* v1.6.6 — 같은 개인번호로 가입 요청이 이미 진행 중이면 두 번째 요청은 여기서 끝낸다.
       (중복 클릭 → signUp EMAIL_EXISTS → signIn → /users 미존재 → 계정 삭제 레이스 원천 차단) */
    if (registerInFlight[uid]) {
      return Promise.resolve(jsonResponse({
        ok: false, error: 'register_in_progress',
        message: '이미 가입 신청을 처리 중입니다. 잠시만 기다렸다가 다시 확인해 주세요.'
      }, 429));
    }
    registerInFlight[uid] = true;
    return authPost('accounts:signUp', {
      email: authEmailOf(empNo), password: authPasswordOf(pw), returnSecureToken: true
    }).then(function (res) {
      var draft = draftSession(uid, empNo, name);
      state.session = draft;
      applyAuthTokens(res);
      return cloudRequest('GET', 'users/' + encodeURIComponent(uid)).then(function (existing) {
        if (existing) {
          /* v1.6.6 — 이미 /users 에 있는 번호여도 Auth 계정을 지우지 않는다.
             다른 요청이 만든 Auth 계정을 두 번째 요청이 삭제하면 가입 직후 계정이
             사라진다. 세션만 닫고 already_pending / already_exists 안내만 돌려준다. */
          var wasPending = existing.status === 'pending';
          clearSession();
          return jsonResponse({
            ok: false,
            error: wasPending ? 'already_pending' : 'already_exists',
            message: wasPending ? '이미 가입 신청되어 대표 관리자 승인 대기 중입니다.' : '이미 등록된 개인번호입니다. 로그인을 이용해 주세요.'
          }, 409);
        }
        return cloudRequest('GET', 'users').then(function (users) {
          var list = usersToArray(users);
          var hasOwner = list.some(function (u) { return u.is_owner; });
          var becomesOwner = list.length === 0 || (!hasOwner && normName(name) === '최명재');
          var salt = randomHex(16);
          return hashPassword(pw, salt).then(function (hashed) {
            var rec = {
              emp_id: empNo,
              name: name,
              pw_hash: hashed.hash,
              salt: salt,
              kdf: hashed.kdf,
              auth_uid: draft.authUid || '',
              auth_email: draft.authEmail || authEmailOf(empNo),
              status: becomesOwner ? 'approved' : 'pending',
              is_owner: !!becomesOwner,
              is_admin: !!becomesOwner,
              admin_request: false,
              created_at: nowIso(),
              updated_at: nowIso(),
              app: APP_VERSION
            };
            return cloudRequest('PUT', 'users/' + encodeURIComponent(uid), rec).then(function () {
              if (!becomesOwner) {
                clearSession();
                return jsonResponse({
                  ok: true, status: 'pending',
                  message: '가입 신청이 완료되었습니다. 대표 관리자 승인 후 로그인할 수 있어요.'
                });
              }
              draft.name = name;
              draft.status = 'approved';
              draft.is_admin = true;
              draft.is_owner = true;
              saveSession(draft);
              ssSet(WELCOME_KEY, name);
              syncMyMemberFromUser(name, empNo);
              refreshEmpDirectory();
              startCloud();
              reloadWhenPullSettled(syncNow('register'));   /* v1.7.2 — pull 완료 후 reload */
              return jsonResponse({
                ok: true, status: 'approved', token: draft.idToken, user: userPayload(draft),
                message: '대표 관리자로 등록되었습니다. 잠시 후 자동으로 입장합니다.'
              });
            });
          });
        });
      }, function () {
        clearSession();
        return netError('가입 정보를 저장하지 못했어요. 인터넷 연결을 확인해 주세요.');
      });
    }, function (err) {
      var code = String((err && err.code) || '');
      if (code === 'EMAIL_EXISTS') {
        /* 이미 Firebase 계정이 있다 — 같은 비밀번호면 승인 대기/등록 상태를 그대로 안내 */
        return authPost('accounts:signInWithPassword', {
          email: authEmailOf(empNo), password: authPasswordOf(pw), returnSecureToken: true
        }).then(function (res) {
          return finishLoginWithAuth(res, uid, empNo);
        }, function () {
          return jsonResponse({ ok: false, error: 'already_exists', message: '이미 등록된 개인번호입니다. 로그인을 이용해 주세요.' }, 409);
        });
      }
      if (code === 'OPERATION_NOT_ALLOWED' || code === 'CONFIGURATION_NOT_FOUND') return authDisabledResponse();
      if (code === 'WEAK_PASSWORD') {
        return jsonResponse({ ok: false, error: 'weak_password', message: '비밀번호가 너무 짧아 Firebase가 거부했어요. 6자 이상으로 다시 시도해 주세요.' }, 400);
      }
      if (code === 'INVALID_EMAIL' || code === 'MISSING_PASSWORD') {
        return jsonResponse({ ok: false, error: 'invalid_input', message: '개인번호나 비밀번호 형식을 확인해 주세요.' }, 400);
      }
      if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
        return jsonResponse({ ok: false, error: 'too_many_attempts', message: '시도가 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' }, 429);
      }
      if (!err || !err.status) return netError('Firebase 인증 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
      return jsonResponse({ ok: false, error: 'auth_failed', message: '가입 신청에 실패했어요 (' + code + ')' }, 400);
    }).then(function (res) {
      delete registerInFlight[uid];
      return res;
    }, function (err) {
      delete registerInFlight[uid];
      throw err;
    });
  }

  function refreshSessionFromCloud() {
    var s = state.session;
    if (!s || !s.uid) return Promise.resolve(null);
    if (!hasToken()) return Promise.resolve(null);   /* v1.3 세션 → 다시 로그인 필요 */
    return cloudRequest('GET', 'users/' + encodeURIComponent(s.uid)).then(function (rec) {
      if (!rec) {
        clearSession();
        return null;
      }
      if (rec.status !== 'approved') {
        clearSession();
        toast('승인이 취소되어 로그아웃했어요');
        return null;
      }
      var wasAdmin = !!s.is_admin;
      s.name = rec.name || s.name;
      s.emp_no = rec.emp_id || s.emp_no;
      s.is_admin = !!(rec.is_admin || rec.is_owner);
      s.is_owner = !!rec.is_owner;
      s.admin_request = !!rec.admin_request;
      s.status = 'approved';
      saveSession(s);
      /* 로그인한 사람의 근무 달력이 이 기기의 기본값이 되게 맞춘다 */
      syncMyMemberFromUser(s.name, s.emp_no);
      if (wasAdmin !== s.is_admin) {
        if (s.is_admin) {
          state.needRoleReload = true;
          toast('관리자 권한이 적용되었어요. 앱을 다시 열면 입력 화면이 나타납니다');
        } else {
          state.needRoleReload = true;
          toast('관리자 권한이 해제되어 조회 전용으로 바뀌었어요');
        }
      }
      return s;
    }).catch(function (e) {
      if (e && e.code === 'no_token') { setSyncState('signedout'); return null; }
      return s;    /* 오프라인이면 마지막으로 알던 권한으로 계속 쓴다 */
    });
  }

  function decideForbidden(message) {
    return jsonResponse({ ok: false, error: 'owner_only', message: message || '대표 관리자만 할 수 있어요.' }, 403);
  }

  function handleAuthDecide(init) {
    if (!hasWriteRight()) return Promise.resolve(decideForbidden('관리자만 회원을 처리할 수 있어요.'));
    var body = parseJsonText((init && init.body) || '{}', {});
    var empNo = String(body.emp_no || '').trim();
    var action = String(body.action || '');
    var uid = uidOf(empNo);
    if (!uid || !action) return Promise.resolve(jsonResponse({ ok: false, error: 'invalid_params' }, 400));
    if ((action === 'approve_admin' || action === 'delete') && !isOwnerNow()) {
      return Promise.resolve(decideForbidden('지정 관리자 승격·해제와 회원 삭제는 대표 관리자만 할 수 있어요.'));
    }
    return cloudRequest('GET', 'users/' + encodeURIComponent(uid)).then(function (rec) {
      if (!rec) return jsonResponse({ ok: false, error: 'not_found', message: '해당 회원을 찾지 못했어요.' }, 404);
      if (rec.is_owner) return jsonResponse({ ok: false, error: 'owner_protected', message: '대표 관리자 계정은 바꿀 수 없어요.' }, 403);
      if (action === 'approve_member') {
        return cloudRequest('PATCH', 'users/' + encodeURIComponent(uid), {
          status: 'approved', is_admin: false, admin_request: false,
          decided_at: nowIso(), decided_by: (state.session && state.session.name) || '', updated_at: nowIso()
        }).then(function () { return jsonResponse({ ok: true }); });
      }
      if (action === 'approve_admin') {
        return cloudRequest('PATCH', 'users/' + encodeURIComponent(uid), {
          status: 'approved', is_admin: true, admin_request: false,
          decided_at: nowIso(), decided_by: (state.session && state.session.name) || '', updated_at: nowIso()
        }).then(function () { return jsonResponse({ ok: true }); });
      }
      if (action === 'reject') {
        return cloudRequest('PATCH', 'users/' + encodeURIComponent(uid), {
          status: 'rejected', admin_request: false,
          decided_at: nowIso(), decided_by: (state.session && state.session.name) || '', updated_at: nowIso()
        }).then(function () { return jsonResponse({ ok: true }); });
      }
      if (action === 'delete') {
        /* v1.6.7 — 대표 관리자의 '비번 초기화'도 이 delete 액션으로 /users/<사번> 기록만 지운다.
           Firebase Auth 계정은 무료 Spark 구조에서 앱이 지울 수 없어 콘솔에서 지우도록 안내한다. */
        return cloudRequest('DELETE', 'users/' + encodeURIComponent(uid)).then(function () { return jsonResponse({ ok: true }); });
      }
      return jsonResponse({ ok: false, error: 'invalid_params' }, 400);
    }).catch(function () { return netError(); });
  }

  function handleAuthUsers() {
    if (!hasWriteRight()) return Promise.resolve(decideForbidden('관리자만 회원 목록을 볼 수 있어요.'));
    return fetchUsers().then(function (users) {
      var list = usersToArray(users)
        .sort(function (a, b) {
          var rank = function (u) { return u.is_owner ? 0 : (u.status === 'pending' ? 1 : (u.is_admin ? 2 : (u.status === 'approved' ? 3 : 4))); };
          return rank(a) - rank(b) || (a.name < b.name ? -1 : 1);
        })
        .map(function (u) {
          return { emp_no: u.emp_id, name: u.name, status: u.status, role: u.role, is_owner: u.is_owner, is_admin: u.is_admin, admin_request: u.admin_request, created_at: u.created_at };
        });
      return jsonResponse({ ok: true, users: list });
    }).catch(function () { return netError(); });
  }

  function handleAdminList() {
    if (!isOwnerNow()) return Promise.resolve(decideForbidden());
    return fetchUsers().then(function (users) {
      var admins = usersToArray(users)
        .filter(function (u) { return u.is_owner || u.is_admin || u.admin_request; })
        .sort(function (a, b) {
          var rank = function (u) { return u.is_owner ? 0 : (u.is_admin ? 1 : 2); };
          return rank(a) - rank(b) || (a.name < b.name ? -1 : 1);
        })
        .map(function (u) {
          return { user_id: u.uid, name: u.name, status: u.is_admin || u.is_owner ? 'approved' : 'pending' };
        });
      return jsonResponse({ ok: true, admins: admins });
    }).catch(function () { return netError(); });
  }

  function handleAdminDecide(init) {
    if (!isOwnerNow()) return Promise.resolve(decideForbidden());
    var body = parseJsonText((init && init.body) || '{}', {});
    var target = String(body.user_id || '').trim();
    var action = String(body.action || '').trim();
    if (!target || (action !== 'approve' && action !== 'revoke')) {
      return Promise.resolve(jsonResponse({ ok: false, error: 'invalid_params' }, 400));
    }
    return cloudRequest('GET', 'users/' + encodeURIComponent(target)).then(function (rec) {
      if (!rec) return jsonResponse({ ok: false, error: 'not_found' }, 404);
      if (rec.is_owner) return jsonResponse({ ok: false, error: 'owner_protected', message: '대표 관리자 권한은 바꿀 수 없어요.' }, 403);
      var patch = action === 'approve'
        ? { is_admin: true, admin_request: false, status: 'approved', decided_at: nowIso(), decided_by: (state.session && state.session.name) || '' }
        : { is_admin: false, admin_request: false, decided_at: nowIso(), decided_by: (state.session && state.session.name) || '' };
      return cloudRequest('PATCH', 'users/' + encodeURIComponent(target), patch).then(function () { return jsonResponse({ ok: true }); });
    }).catch(function () { return netError(); });
  }

  function handleAdminRequest(init) {
    var s = state.session;
    if (!s) return Promise.resolve(jsonResponse({ ok: false, error: 'no_user', message: '로그인한 뒤 신청할 수 있어요.' }, 400));
    if (s.is_admin) return Promise.resolve(jsonResponse({ ok: true, status: 'approved' }));
    var body = parseJsonText((init && init.body) || '{}', {});
    var name = String(body.name || '').trim().slice(0, 40);
    if (!name) return Promise.resolve(jsonResponse({ ok: false, error: 'name_required' }, 400));
    return cloudRequest('PATCH', 'users/' + encodeURIComponent(s.uid), {
      admin_request: true, request_name: name, requested_at: nowIso()
    }).then(function () {
      s.admin_request = true;
      saveSession(s);
      toast('대표 관리자에게 관리자 권한을 신청했어요');
      return jsonResponse({ ok: true, status: 'pending' });
    }).catch(function () { return netError(); });
  }

  function handleRole() {
    var s = state.session;
    /* 로그인 전이거나 v1.3 세션(idToken 없음) — 화면은 로그인 문으로 */
    if (!s || !s.idToken) {
      return Promise.resolve(jsonResponse({
        ok: true, is_admin: false, is_owner: false, status: 'viewer',
        has_user: false, user: null, my_status: 'none',
        auth: 'firebase', migration_needed: !!(s && !s.idToken),
        saved_emp_no: (s && s.emp_no) || '', saved_name: (s && s.name) || ''
      }));
    }
    return refreshSessionFromCloud().then(function (cur) {
      var c = cur || state.session;
      if (!c || !c.idToken) {
        return jsonResponse({
          ok: true, is_admin: false, is_owner: false, status: 'viewer', has_user: false, user: null, my_status: 'none',
          auth: 'firebase', migration_needed: false
        });
      }
      if (Date.now() - (state.empDirAt || 0) > 300000) refreshEmpDirectory();
      return jsonResponse({
        ok: true,
        is_admin: !!c.is_admin,
        is_owner: !!c.is_owner,
        status: c.status || 'approved',
        has_user: true,
        user: {
          emp_no: c.emp_no, emp_id: c.emp_no, name: c.name,
          status: c.status || 'approved', role: c.is_admin ? 'admin' : 'member'
        },
        my_member_id: state.myMemberId || '',
        my_status: c.is_admin || c.is_owner ? 'approved' : (c.admin_request ? 'pending' : 'none')
      });
    });
  }


  /* =====================================================================
   * 9-B. 🗓️ 원티드 신청 저장 검증 (v1.6.9) — 미니앱 app.py POST /api/wanted/save 와 같은 규칙
   *  - 관리자(대표·지정): 모든 행 대리 수정 + 오픈 전·구역 확정 전·마감 후에도 기간/구역확정 게이트를
   *    우회해 저장 가능(코드·OFF 사유·OFF 한도 검증은 그대로 유지)
   *  - 승인된 일반 팀원: 본인 행(사번 또는 이름 일치)만, 기간 내·구역 확정 시에만. 저장은 이 핸들러가
   *    /roster/wanted 로 직접 PATCH 한다(RTDB 규칙이 허용할 때만 성공, 아니면 403 안내)
   *  - 미로그인·미승인: 403
   * =================================================================== */
  var WANTED_CODES = ['연차', '돌봄', '무급돌봄', '생휴', '교육', '필교', '교연', '연수', '훈련', '무급훈련', '예비군', '출장', '검진', '헌혈', '응보', '학회', '방보', '방훈', '민방위', '장기재직', '임신동행', '기타'];
  var WANTED_EXCLUDED_CODES = ['병가', '병가OFF', '리오', '청가', '무급', 'D', 'E', 'N', '9', '10', '11', '12', '9A', '10A', '11A', '12P'];
  var WANTED_ETC_CODE = '기타';   /* v1.6.15 — 무급(0h), 내용+시간 필수, OFF 월 한도 미포함 */

  function wantedKstToday() {
    try {
      if (typeof window !== 'undefined' && window.__ROSTER_WANTED_NOW__) {
        var d0 = new Date(window.__ROSTER_WANTED_NOW__);
        if (!isNaN(d0.getTime())) return new Date(d0.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
      }
    } catch (e) {}
    return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }
  function wantedPrevMonthOf(mk) {
    var y = parseInt(mk.slice(0, 4), 10), m = parseInt(mk.slice(5, 7), 10) - 1;
    if (m < 1) { m = 12; y -= 1; }
    return String(y) + '-' + (m < 10 ? '0' + m : m);
  }
  function wantedDateLabelOf(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return String(s || '');
    return parseInt(s.slice(5, 7), 10) + '월 ' + parseInt(s.slice(8, 10), 10) + '일';
  }

  function handleWantedSave(init) {
    var body = parseJsonText((init && init.body) || '{}', {});
    var month = String(body.month || '').trim();
    var dateStr = String(body.dateStr || '').trim();
    var memberId = String(body.memberId || '').trim().slice(0, 60);
    var code = String(body.code || '').trim();
    var note = String(body.note || '').trim().slice(0, 200);
    var reason = String(body.reason || '').trim().slice(0, 200);          /* v1.6.15 — 기타 내용 */
    var startTime = String(body.startTime || '').trim();                  /* v1.6.15 — 기타 시작 HH:MM */
    var endTime = String(body.endTime || '').trim();                      /* v1.6.15 — 기타 종료 HH:MM */
    var existingCode = String(body.existingCode || '').trim();
    var zoneConfirmed = body.zoneConfirmed === true;

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return jsonResponse({ ok: false, error: 'invalid_month', message: '대상 월 형식이 올바르지 않습니다.' }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || dateStr.indexOf(month + '-') !== 0) {
      return jsonResponse({ ok: false, error: 'invalid_date', message: '신청 날짜가 대상 월과 맞지 않습니다.' }, 400);
    }
    if (!memberId) {
      return jsonResponse({ ok: false, error: 'invalid_member', message: '신청할 팀원이 지정되지 않았습니다.' }, 400);
    }

    /* ① 권한: 관리자(대표/지정) 또는 승인된 일반 팀원 본인 행만 */
    var s = state.session;
    var isAdminNow = !!(s && s.status === 'approved' && s.is_admin && s.idToken);
    var loggedIn = !!(s && s.idToken && s.status === 'approved');
    if (!isAdminNow) {
      if (!loggedIn) {
        return jsonResponse({ ok: false, error: 'login_required', message: '승인된 로그인 후 본인 행만 신청할 수 있어요.' }, 403);
      }
      var memberEmp = String(body.memberEmpNo || '').replace(/\s+/g, '').toUpperCase();
      var memberName = String(body.memberName || '').replace(/\s+/g, '');
      var empOk = !!memberEmp && String(s.emp_no || '').replace(/\s+/g, '').toUpperCase() === memberEmp;
      var nameOk = !!memberName && normName(s.name) === memberName;
      if (!(empOk || nameOk)) {
        return jsonResponse({ ok: false, error: 'own_row_only', message: '본인 행만 신청할 수 있어요.' }, 403);
      }
    }

    /* ② 코드 화이트리스트 */
    if (code) {
      if (WANTED_EXCLUDED_CODES.indexOf(code) >= 0) {
        return jsonResponse({ ok: false, error: 'code_not_allowed', message: code + '는 원티드 신청 코드로 사용할 수 없어요.' }, 400);
      }
      if (code !== 'OFF' && WANTED_CODES.indexOf(code) < 0) {
        return jsonResponse({ ok: false, error: 'code_not_allowed', message: '원티드로 신청할 수 없는 코드예요.' }, 400);
      }
    }

    /* ②-b v1.6.15 — 기타(무급·0h): 내용 + 시작·종료 시간 필수. 무급(0h)이라 OFF 한도와 무관. */
    var etcTime = '';
    if (code === WANTED_ETC_CODE) {
      if (!reason) reason = note;   /* 하위 호환: note 에 담겨 오면 내용으로 읽는다 */
      if (!reason) {
        return jsonResponse({ ok: false, error: 'etc_reason_required', message: '기타 내용을 입력해 주세요.' }, 400);
      }
      if (!startTime || !endTime) {
        return jsonResponse({ ok: false, error: 'etc_time_required', message: '시작 시간과 종료 시간을 모두 입력해 주세요.' }, 400);
      }
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) {
        return jsonResponse({ ok: false, error: 'etc_time_invalid', message: '시간은 HH:MM 형식으로 입력해 주세요.' }, 400);
      }
      if (startTime >= endTime) {
        return jsonResponse({ ok: false, error: 'etc_time_range', message: '종료 시간은 시작 시간보다 늦어야 해요.' }, 400);
      }
      etcTime = startTime + '~' + endTime;
      note = reason;   /* 기존 note 필드에도 내용을 넣어 하위 호환 유지 */
    }

    /* v1.6.13 — app.py 와 같은 offLimit 검증: 없으면 2, 비정수·비숫자('abc' 등)는 400 invalid_off_limit */
    var offLimit;
    var offLimitRaw = body.offLimit;
    if (offLimitRaw === undefined) {
      offLimit = 2;
    } else if (typeof offLimitRaw === 'number' && isFinite(offLimitRaw) && Math.floor(offLimitRaw) === offLimitRaw) {
      offLimit = offLimitRaw;
    } else if (typeof offLimitRaw === 'string' && /^[+-]?\d+$/.test(offLimitRaw.trim())) {
      offLimit = parseInt(offLimitRaw.trim(), 10);
    } else {
      return jsonResponse({ ok: false, error: 'invalid_off_limit', message: 'OFF 최대 개수 설정이 올바르지 않습니다.' }, 400);
    }
    if (offLimit < 0 || offLimit > 10) {
      return jsonResponse({ ok: false, error: 'invalid_off_limit', message: 'OFF 최대 개수는 0~10 사이여야 합니다.' }, 400);
    }

    /* ③ OFF: 사유 필수 + 월별 offLimit 준수 */
    if (code === 'OFF') {
      if (!note) {
        return jsonResponse({ ok: false, error: 'reason_required', message: 'OFF 신청 사유를 입력해 주세요.' }, 400);
      }
      var existingOff = parseInt(body.existingOffCount, 10);
      if (!isFinite(existingOff)) existingOff = 10;
      if (existingCode !== 'OFF' && existingOff >= offLimit) {
        return jsonResponse({ ok: false, error: 'off_limit_exceeded', message: 'OFF는 한 달에 최대 ' + offLimit + '개까지 신청할 수 있어요 (현재 ' + existingOff + '/' + offLimit + ').' }, 409);
      }
    }

    /* ④ 신청 기간 검증 (시작일·차단일) */
    var pmk = wantedPrevMonthOf(month);
    var start = String(body.startDate || '').trim() || (pmk + '-01');
    var end = String(body.endDate || '').trim() || String(body.deadlineDate || '').trim() || (pmk + '-15');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      return jsonResponse({ ok: false, error: 'invalid_start_date', message: '신청 시작일 형식이 올바르지 않습니다.' }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return jsonResponse({ ok: false, error: 'invalid_end_date', message: '신청 차단일 형식이 올바르지 않습니다.' }, 400);
    }
    if (start > end) {
      return jsonResponse({ ok: false, error: 'invalid_date_range', message: '차단일은 시작일 이후 날짜로 선택해 주세요.' }, 400);
    }

    /* ⑤ 기간·구역 확정 게이트 — 관리자(대표·승인된 지정 관리자)는 우회, 비관리자는 409 */
    var today = wantedKstToday();
    var adminBypass = false;
    if (isAdminNow) {
      adminBypass = (today < start) || (today > end) || (!zoneConfirmed);
    } else {
      if (today < start) {
        return jsonResponse({ ok: false, error: 'not_open', message: '신청 시작 전이에요 · ' + wantedDateLabelOf(start) + ' 오픈' }, 409);
      }
      if (today > end) {
        return jsonResponse({ ok: false, error: 'deadline_passed', message: '신청 마감이에요 · ' + wantedDateLabelOf(end) + ' 차단' }, 409);
      }
      if (!zoneConfirmed) {
        return jsonResponse({ ok: false, error: 'zone_unconfirmed', message: '관리자 구역 확정 대기 중이에요.' }, 409);
      }
      return saveWantedEntryAsMember(body, month, dateStr, memberId, code, note, offLimit, start, end, reason, startTime, endTime, etcTime);
    }

    return jsonResponse({
      ok: true, allowed: true, month: month, memberId: memberId, dateStr: dateStr, code: code, note: note,
      reason: (code === WANTED_ETC_CODE ? reason : ''), startTime: (code === WANTED_ETC_CODE ? startTime : ''),
      endTime: (code === WANTED_ETC_CODE ? endTime : ''), time: etcTime,
      unpaid: (code === WANTED_ETC_CODE), hours: (code === WANTED_ETC_CODE ? 0 : null),
      offLimit: offLimit, startDate: start, endDate: end, deadlineDate: end,
      adminBypass: adminBypass, actor: (s && s.name) || '관리자'
    });
  }

  /* 일반 팀원의 신청: 검증을 통과했으면 이 핸들러가 /roster/wanted 로 직접 저장한다.
     RTDB 규칙이 /roster/wanted 팀원 쓰기를 허용하지 않으면 403 + 안내 문구를 돌려준다. */
  function saveWantedEntryAsMember(body, month, dateStr, memberId, code, note, offLimit, start, end, reason, startTime, endTime, etcTime) {
    var store = readJson(DATA_PREFIX + 'wanted', {});
    if (!store || typeof store !== 'object' || Array.isArray(store)) store = {};
    var cur = (store[month] && typeof store[month] === 'object' && !Array.isArray(store[month])) ? store[month] : {};
    var entries = (cur.entries && typeof cur.entries === 'object' && !Array.isArray(cur.entries)) ? cur.entries : {};
    var mine = (entries[memberId] && typeof entries[memberId] === 'object') ? Object.assign({}, entries[memberId]) : {};
    if (code) {
      var entry = { code: code, note: note || '', updatedAt: nowIso(), updatedBy: (state.session && state.session.name) || '' };
      if (code === WANTED_ETC_CODE) {
        entry.reason = reason || note || '';
        entry.startTime = startTime || '';
        entry.endTime = endTime || '';
        entry.time = etcTime || (startTime + '~' + endTime);
        entry.unpaid = true;
        entry.hours = 0;
      }
      mine[dateStr] = entry;
    } else {
      delete mine[dateStr];
    }
    if (Object.keys(mine).length === 0) delete entries[memberId];
    else entries[memberId] = mine;
    cur.entries = entries;
    if (!cur.settings || typeof cur.settings !== 'object') {
      cur.settings = { targetMonth: month, startDate: start, endDate: end, deadlineDate: end,
                       zoneConfirmed: body.zoneConfirmed === true, offLimit: offLimit };
    }
    store[month] = cur;

    return cloudRequest('PATCH', rosterRoot() + '/wanted', store).then(function () {
      lsSet(DATA_PREFIX + 'wanted', JSON.stringify(store));
      state.lastSyncAt = Date.now();
      setSyncState('ok');
      return jsonResponse({
        ok: true, allowed: true, month: month, memberId: memberId, dateStr: dateStr, code: code, note: note,
        reason: (code === WANTED_ETC_CODE ? reason : ''), startTime: (code === WANTED_ETC_CODE ? startTime : ''),
        endTime: (code === WANTED_ETC_CODE ? endTime : ''), time: etcTime,
        unpaid: (code === WANTED_ETC_CODE), hours: (code === WANTED_ETC_CODE ? 0 : null),
        offLimit: offLimit, startDate: start, endDate: end, deadlineDate: end,
        adminBypass: false, actor: (state.session && state.session.name) || ''
      });
    }, function (e) {
      var denied = !!(e && (e.status === 401 || e.status === 403));
      if (denied) {
        return jsonResponse({
          ok: false, error: 'permission_denied',
          message: '팀원 원티드 신청을 서버에 저장하지 못했어요. 대표 관리자에게 Firebase 규칙(/roster/wanted) 확인을 요청해 주세요.'
        }, 403);
      }
      return jsonResponse({ ok: false, error: 'network', message: '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 503);
    });
  }

  /* =====================================================================
   * 10. api/... 가로채기
   * =================================================================== */
  function jsonResponse(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  function apiPathOf(input) {
    var url = '';
    if (typeof input === 'string') url = input;
    else if (input && typeof input.url === 'string') url = input.url;
    if (!url) return '';
    var i = url.indexOf('api/');
    if (i < 0) return '';
    var rest = url.slice(i);
    if (rest.indexOf('://') >= 0) return '';
    return rest.split('?')[0].split('#')[0];
  }

  function handleApi(path, init) {
    var method = ((init && init.method) || 'GET').toUpperCase();

    if (path === 'api/load') return jsonResponse({ ok: true, has_splash: hasSplash() });
    if (path === 'api/role') return handleRole();

    if (path === 'api/splash') {
      if (method === 'GET') return splashResponse();
      if (method === 'POST') return saveSplash(init);
      if (method === 'DELETE') return deleteSplash();
    }

    if (path === 'api/parse-excel') return parseExcel(init);

    if (path === 'api/auth/login') return handleLogin(init);
    if (path === 'api/auth/register') return handleRegister(init);
    if (path === 'api/auth/logout') {
      clearSession();
      return jsonResponse({ ok: true });
    }
    if (path === 'api/auth/users') return handleAuthUsers();
    if (path === 'api/auth/decide') return handleAuthDecide(init).then(function (res) { refreshEmpDirectory(); return res; });

    if (path === 'api/wanted/save') return handleWantedSave(init);

    if (path === 'api/admin/list') return handleAdminList();
    if (path === 'api/admin/request') return handleAdminRequest(init);
    if (path === 'api/admin/decide') return handleAdminDecide(init).then(function (res) { refreshEmpDirectory(); return res; });

    return jsonResponse({ ok: false, error: 'not_found' }, 404);
  }

  if (realFetch) {
    window.fetch = function (input, init) {
      var path = apiPathOf(input);
      if (path) {
        try {
          var res = handleApi(path, init || {});
          return res && typeof res.then === 'function' ? res : Promise.resolve(res);
        } catch (e) {
          return Promise.resolve(jsonResponse({ ok: false, error: String((e && e.message) || e) }, 500));
        }
      }
      return realFetch(input, init);
    };
  }

  /* =====================================================================
   * 11. 화면 다듬기 — 로그인·가입·권한 관리 카드가 정상적으로 보이게 되살린다
   *     (v1.2 에서 숨겼던 #userManageCard · #adminManageCard · .auth-tabs ·
   *      #authLoginForm · #authRegForm 숨김 스타일은 더 이상 넣지 않는다.)
   * =================================================================== */
  var styleInjected = false;
  function injectStyle() {
    try {
      if (styleInjected) return;
      if (document.getElementById('roster-cloud-style')) { styleInjected = true; return; }
      var css = [
        '.auth-box{max-width:460px;}',
        '#rosterSyncCard .sync-row{display:flex;justify-content:space-between;gap:8px;font-size:13px;padding:3px 0;}',
        '#rosterSyncCard .sync-key{color:var(--text-muted);}',
        '#rosterSyncFoot{margin-top:8px;}',
        '#rosterSyncLogoutBtn{width:100%;justify-content:center;}',
        '#rosterSetupBox{border:1px solid var(--border);border-radius:14px;padding:12px;background:var(--surface);}',
        '#shiftAlarmCard .alarm-switch{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:800;white-space:nowrap;}',
        '#shiftAlarmCard .alarm-switch input{width:18px;height:18px;}',
        '#shiftAlarmCard .alarm-rows{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;margin-top:10px;}',
        '#shiftAlarmCard .alarm-row{display:flex;align-items:center;gap:8px;border:1px solid var(--border);border-radius:12px;padding:8px 10px;background:var(--surface);}',
        '#shiftAlarmCard .alarm-code{font-weight:800;min-width:34px;}',
        '#shiftAlarmCard .alarm-name{font-size:12px;color:var(--text-muted);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
        '#shiftAlarmCard .alarm-time{width:112px;padding:5px 8px;}',
        '#shiftAlarmCard .alarm-on{display:flex;align-items:center;gap:3px;font-size:12px;white-space:nowrap;}',
        '#shiftAlarmCard .alarm-on input{width:16px;height:16px;}',
        '#shiftAlarmNext{margin-top:10px;font-weight:700;}',
        '#shiftAlarmNativeInfo{margin-top:6px;}'
      ].join('\n');
      var style = document.createElement('style');
      style.id = 'roster-cloud-style';
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
      styleInjected = true;
    } catch (e) {}
  }

  /* v1.7.9 — 알림 · 설정에는 '👤 내 계정 · 로그아웃' 카드(모든 팀원)만 두고,
     '☁️ 클라우드 동기화 · [지금 동기화]' 카드는 🛡 관리자 전용 → [시간 규칙] 탭 아래로 이동(관리자만). */
  function injectSyncCard() {
    try {
      var tab = document.getElementById('tab-alerts');
      if (tab && !document.getElementById('rosterAccountCard')) {
        var acct = document.createElement('div');
        acct.className = 'card';
        acct.id = 'rosterAccountCard';
        acct.innerHTML =
          '<div class="card-head"><div>' +
          '<div class="card-title">👤 내 계정 · 로그아웃</div>' +
          '<div class="card-desc">지금 로그인한 계정입니다. 로그아웃하면 로그인 화면으로 돌아갑니다.</div>' +
          '</div></div>' +
          '<div id="rosterAccountBody"></div>';
        tab.insertBefore(acct, tab.firstChild);
        /* 어느 탭에서든 바로 로그아웃할 수 있게 계정 카드 안에도 둔다(v1.4.1) */
        var foot = document.createElement('div');
        foot.id = 'rosterSyncFoot';
        var outBtn = document.createElement('button');
        outBtn.type = 'button';
        outBtn.id = 'rosterSyncLogoutBtn';
        outBtn.className = 'btn btn-sm';
        outBtn.textContent = '로그아웃';
        outBtn.addEventListener('click', function () { logoutFromCard(); });
        foot.appendChild(outBtn);
        acct.appendChild(foot);
      }
      var rulesPanel = document.getElementById('adminSub-rules');
      if (rulesPanel && !document.getElementById('rosterSyncCard')) {
        var card = document.createElement('div');
        card.className = 'card admin-only hidden';
        card.id = 'rosterSyncCard';
        card.innerHTML =
          '<div class="card-head"><div>' +
          '<div class="card-title">☁️ 클라우드 동기화</div>' +
          '<div class="card-desc">팀 근무표는 Firebase에 저장되어 팀원 모두의 폰에 실시간으로 반영됩니다. 개인 설정(내 이름·알림 시각)은 이 폰에만 저장됩니다.</div>' +
          '</div><button class="btn btn-sm btn-primary" id="rosterSyncNowBtn">지금 동기화</button></div>' +
          '<div id="rosterSyncBody"></div>';
        /* 🛡 관리자 전용 → [시간 규칙] 탭의 규칙 카드 바로 아래에 둔다 */
        var rulesCard = document.getElementById('rulesCard');
        if (rulesCard && rulesCard.parentNode === rulesPanel) rulesCard.insertAdjacentElement('afterend', card);
        else rulesPanel.appendChild(card);
        var btn = document.getElementById('rosterSyncNowBtn');
        if (btn) {
          btn.addEventListener('click', function () {
            syncNow('manual');
            refreshSessionFromCloud().then(function () { rerender(); });
            toast('클라우드와 맞추는 중이에요');
          });
        }
      }
      updateSyncCard();
    } catch (e) {}
  }

  /* 계정 카드의 로그아웃 — 우측 상단 #logoutBtn 과 같은 일을 한다(서버 세션 종료 → 로그인 화면) */
  function logoutFromCard() {
    try { fetch('api/auth/logout', { method: 'POST' }); } catch (e) {}
    try {
      window.sessionStorage.removeItem('roster_auth_token');
      window.sessionStorage.removeItem('roster_owner_entered');
    } catch (e) {}
    var pageBtn = null;
    try { pageBtn = document.getElementById('logoutBtn'); } catch (e) {}
    if (pageBtn && typeof pageBtn.click === 'function') {
      try { pageBtn.click(); } catch (e) {}
    } else {
      try {
        var gate = document.getElementById('authGate');
        if (gate) gate.classList.remove('hidden');
      } catch (e) {}
      try { if (typeof window.renderAll === 'function') window.renderAll(); } catch (e) {}
    }
    setSyncState('signedout');
    toast('로그아웃되었습니다');
    updateSyncCard();
  }

  function updateSyncCard() {
    try {
      refreshModeUi();
      /* 로그인 상태일 때만 계정 카드 안 로그아웃 버튼을 보여 준다 */
      var outBtn = document.getElementById('rosterSyncLogoutBtn');
      if (outBtn) {
        if (state.session) outBtn.classList.remove('hidden');
        else outBtn.classList.add('hidden');
      }
      var s = state.session;
      var who = s
        ? (s.name + ' · ' + (s.is_owner ? '대표 관리자' : (s.is_admin ? '지정 관리자' : '일반 팀원(조회)')))
        : '로그인하지 않음 (조회 전용)';
      var syncTxt = state.lastSyncAt
        ? ('마지막 확인 ' + clockText(new Date(state.lastSyncAt)))
        : '아직 확인 전';
      var liveTxt = state.sse ? '실시간 연결' : (hasToken() ? '15초마다 확인' : '로그인 후 연결');
      var authTxt = hasToken()
        ? ('Firebase Auth 연결' + (state.session && state.session.authEmail ? ' (' + state.session.authEmail + ')' : ''))
        : (state.session ? '다시 로그인 필요 (v1.3 계정 이전)' : '로그인 전');
      /* 👤 내 계정 · 로그아웃 카드 (알림 · 설정 · 모든 팀원) */
      var acctBody = document.getElementById('rosterAccountBody');
      if (acctBody) acctBody.innerHTML =
        '<div class="sync-row"><span class="sync-key">내 계정</span><span>' + escapeText(who) + '</span></div>' +
        '<div class="sync-row"><span class="sync-key">보안 인증</span><span>' + escapeText(authTxt) + '</span></div>';
      /* ☁️ 클라우드 동기화 카드 (🛡 관리자 전용 → [시간 규칙] 아래) */
      var body = document.getElementById('rosterSyncBody');
      if (!body) return;
      body.innerHTML =
        '<div class="sync-row"><span class="sync-key">내 계정</span><span>' + escapeText(who) + '</span></div>' +
        '<div class="sync-row"><span class="sync-key">동기화</span><span>' + escapeText(syncTxt) + ' · ' + escapeText(liveTxt) + '</span></div>' +
        '<div class="sync-row"><span class="sync-key">상태</span><span id="rosterSyncState">' + escapeText(syncStateText()) + '</span></div>';
    } catch (e) {}
  }

  var syncState = 'idle';
  function setSyncState(kind, err) {
    syncState = kind;
    if (kind === 'fail') syncStateError = err ? String(err.message || err) : '';
    updateSyncCard();
  }
  var syncStateError = '';
  function syncStateText() {
    if (syncState === 'ok') return '✅ 최신 상태';
    if (syncState === 'conflict') return '⚠ 다른 기기에서 먼저 수정됨 · 새로고침 후 다시 저장';
    if (syncState === 'fail') return '⚠️ 연결 실패 — 연결되면 자동으로 다시 시도합니다';
    if (syncState === 'signedout') return '🔒 로그인하면 팀 근무표가 동기화됩니다';
    return '준비 중';
  }
  function escapeText(v) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* 첫 설정: 아직 계정이 하나도 없을 때 대표 관리자 계정 만들기 안내 */
  function injectSetupBox() {
    if (state.setupInjected) return;
    var gate = document.getElementById('authGate');
    if (!gate) return;
    var tabs = gate.querySelector('.auth-tabs');
    if (!tabs) return;
    state.setupInjected = true;
    var box = document.createElement('div');
    box.id = 'rosterSetupBox';
    box.style.marginBottom = '12px';
    box.innerHTML =
      '<div style="font-size:13px;font-weight:800;margin-bottom:4px;">👑 처음 설정 — 대표 관리자 계정</div>' +
      '<div style="font-size:12px;color:var(--text-muted);line-height:1.5;margin-bottom:8px;">아직 등록된 계정이 없습니다. 대표 관리자(최명재) 계정을 먼저 만들면 팀원 승인과 근무표 수정 권한을 갖습니다.</div>' +
      '<button class="btn btn-primary" id="rosterSetupBtn" style="width:100%;padding:10px;">👑 대표 관리자(최명재)로 첫 설정</button>';
    tabs.parentNode.insertBefore(box, tabs);
    var btn = document.getElementById('rosterSetupBtn');
    if (btn) {
      btn.addEventListener('click', function () {
        try {
          var regTab = document.getElementById('authTabReg');
          if (regTab) regTab.click();
          var nameInput = document.getElementById('regName');
          if (nameInput) nameInput.value = '최명재';
          var empInput = document.getElementById('regEmpNo');
          if (empInput && empInput.focus) empInput.focus();
          if (typeof window.showAuthMsg === 'function') {
            window.showAuthMsg('개인번호와 비밀번호(4자 이상)를 정한 뒤 [가입 신청하기]를 누르면 대표 관리자로 바로 입장합니다.', false);
          }
        } catch (e) {}
      });
    }
  }

  function ensureDomPatches() {
    if (state.domPatched) return;
    if (!document.getElementById('authGate') && !document.getElementById('tab-alerts')) return;
    state.domPatched = true;
    try {
      /* 회원 관리 카드는 대표 관리자 + 지정 관리자 모두 사용한다 */
      var um = document.getElementById('userManageCard');
      if (um) {
        um.classList.remove('owner-only');
        um.classList.add('admin-only', 'hidden');
        var title = um.querySelector('.card-title');
        if (title) title.textContent = '👥 승인·명단';
        var desc = um.querySelector('.card-desc');
        if (desc) desc.textContent = '가입 신청한 팀원을 승인하거나 거절하고 구역·팀원 명단을 관리합니다. 지정 관리자 승격·해제와 회원 삭제는 대표 관리자만 할 수 있습니다. [상세] 안에서 임용일·A구역 가능·소아 가능·N 가능(🔒 잠금)을 저장할 수 있습니다.';
      }
      /* 근무표 주기(전월 26일~) 전환은 팀 전체에 영향을 주므로 관리자만 */
      var tc = document.getElementById('toggleCycleBtn');
      if (tc) tc.classList.add('admin-only', 'hidden');
      /* 서버 없는 앱에서 쓰던 '바로 입장' 버튼은 계정 흐름으로 대체 */
      var ob = document.getElementById('ownerEnterBox');
      if (ob) ob.style.display = 'none';
      injectStyle();
      injectSyncCard();
      injectAlarmCard();
      wrapRenderAllForAlarm();
      updateAlarmCard();
      refreshAlarmNativeStatus();
      scheduleAlarmSync(500);
      injectMigrationNotice();
      injectModeUi();
      updateSyncCard();
      var rb = document.getElementById('refreshUsersBtn');
      if (rb) {
        rb.addEventListener('click', function () {
          if (!isOwnerNow()) renderUsersForAdmin();
        });
      }
      /* 방금 바꿈 클래스(admin-only)가 첫 화면에 바로 적용되게 다시 그린다 */
      if (typeof window.applyAdminVisibility === 'function') window.applyAdminVisibility();
    } catch (e) {}
  }


  /* =====================================================================
   * v1.7.3 — 전역 서버 모드 UI: 상단 관리자 전용 전환 버튼 · 🧪 테스트 모드 노란 배너 · 412 충돌 알림
   * =================================================================== */
  var modeUiBound = false;
  function injectModeUi() {
    try {
      if (!document.body || document.getElementById('rosterModeBar')) return;
      var topbar = document.querySelector('.topbar');
      if (!topbar) return;
      var css = [
        '.mode-top-row{display:flex;justify-content:flex-end;align-items:center;gap:6px;max-width:1360px;margin:6px auto 0;}',
        '.mode-top-btn{border:1px solid rgba(255,255,255,.34);background:rgba(255,255,255,.10);color:#f8fafc;padding:4px 9px;border-radius:8px;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap;}',
        '.mode-top-btn.staging{background:#fde68a;color:#78350f;border-color:#f59e0b;}',
        '#rosterStagingBanner{display:flex;flex-wrap:wrap;align-items:center;gap:6px;justify-content:space-between;margin:0 0 10px;padding:8px 12px;border-radius:10px;background:#fde68a;color:#78350f;font-weight:800;font-size:12.5px;line-height:1.35;border:1px solid #f59e0b;max-width:100%;box-sizing:border-box;}',
        '#rosterStagingBanner.hidden{display:none;}',
        '#rosterStagingBanner button{border:1px solid #b45309;background:#fff7db;color:#78350f;border-radius:8px;padding:4px 9px;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap;}',
        '#rosterConflictBanner{display:flex;flex-wrap:wrap;align-items:center;gap:6px;justify-content:space-between;padding:8px 12px;border-radius:10px;background:#fee2e2;border:1px solid #ef4444;color:#7f1d1d;font-weight:800;font-size:12.5px;line-height:1.35;margin:0 0 8px;}',
        '#rosterConflictBanner.hidden{display:none;}',
        '#rosterConflictBanner button{border:1px solid #b91c1c;background:#fff;color:#7f1d1d;border-radius:8px;padding:4px 9px;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap;}'
      ].join('\n');
      var st = document.createElement('style'); st.id = 'roster-mode-style'; st.textContent = css;
      (document.head || document.documentElement).appendChild(st);

      var row = document.createElement('div');
      row.className = 'mode-top-row'; row.id = 'rosterModeBar';
      row.innerHTML = '<button type="button" class="mode-top-btn" id="rosterModeToggleBtn"></button>';
      topbar.insertBefore(row, topbar.firstChild);

      var banner = document.createElement('div');
      banner.id = 'rosterStagingBanner'; banner.className = 'hidden'; banner.setAttribute('role', 'status');
      banner.innerHTML = '<span id="rosterStagingBannerText">🧪 테스트 모드 — 모든 화면이 테스트 서버 (/roster_staging/) 를 보고 저장해요</span>' +
        '<button type="button" id="rosterStagingBackBtn">🟢 실서버로 돌아가기</button>';
      topbar.insertBefore(banner, topbar.firstChild);

      var cb = document.createElement('div');
      cb.id = 'rosterConflictBanner'; cb.className = 'hidden'; cb.setAttribute('role', 'alert');
      cb.innerHTML = '<span id="rosterConflictText">⚠ 다른 기기에서 먼저 수정됨 · 새로고침 후 다시 저장</span>' +
        '<button type="button" id="rosterConflictReloadBtn">🔄 새로고침</button>';
      var main = document.querySelector('.main');
      if (main) main.insertBefore(cb, main.firstChild);
      else topbar.insertBefore(cb, topbar.firstChild);

      if (!modeUiBound) {
        modeUiBound = true;
        document.addEventListener('click', function (ev) {
          var t = ev.target;
          if (!t || !t.id) return;
          if (t.id === 'rosterModeToggleBtn') setServerMode(effectiveMode() === 'staging' ? 'live' : 'staging');
          else if (t.id === 'rosterStagingBackBtn') setServerMode('live');
          else if (t.id === 'rosterConflictReloadBtn') { try { lsRemove(revKeyForMode()); lsRemove('roster_cloud_etags_' + effectiveMode()); } catch (e) {} try { location.reload(); } catch (e) {} }
        });
      }
      refreshModeUi();
    } catch (e) {}
  }
  function refreshModeUi() {
    try {
      var admin = hasWriteRight();
      var mode = effectiveMode();
      var staging = mode === 'staging';
      /* v1.7.7 — 전환 버튼은 1곳만: 🟢 실서버일 때 헤더 오른쪽 [🧪 테스트 서버로 전환] / 🧪 테스트 모드일 때 노란 배너 [🟢 실서버로 돌아가기] */
      var btn = document.getElementById('rosterModeToggleBtn');
      if (btn) {
        if (!admin || staging) { btn.classList.add('hidden'); btn.setAttribute('aria-hidden', 'true'); }
        else {
          btn.classList.remove('hidden'); btn.removeAttribute('aria-hidden');
          btn.textContent = '🧪 테스트 서버로 전환';
          btn.classList.remove('staging');
          btn.setAttribute('data-mode', mode);
          btn.title = '관리자 테스트 서버 /roster_staging/ 로 전환';
        }
      }
      var bar = document.getElementById('rosterModeBar');
      if (bar) bar.classList.toggle('hidden', !admin || staging);
      var banner = document.getElementById('rosterStagingBanner');
      if (banner) {
        banner.classList.toggle('hidden', !(admin && staging));
        var bt = document.getElementById('rosterStagingBannerText');
        if (bt) bt.textContent = '🧪 테스트 모드 — 모든 화면이 테스트 서버 (/roster_staging/) 를 보고 저장해요 · 실제 근무표는 바뀌지 않아요';
      }
      var cb = document.getElementById('rosterConflictBanner');
      if (cb) cb.classList.toggle('hidden', !state.conflict);
      var live = !staging;
      var notice = live
        ? '🟢 실서버(/roster/)에 저장돼요 — 연습은 상단 [🧪 테스트 서버로 전환]을 눌러 주세요'
        : '🧪 테스트 서버(/roster_staging/)에 저장돼요 — 실제 근무표는 바뀌지 않아요';
      ['wantedSaveNotice', 'wantedAdminSaveNotice'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.textContent = notice;
      });
    } catch (e) {}
  }
  try {
    window.__rosterMode = {
      get: function () { return effectiveMode(); },
      stored: modeStored,
      set: setServerMode,
      isStaging: function () { return effectiveMode() === 'staging'; },
      root: rosterRoot
    };
  } catch (e) {}

  /* v1.3 계정(토큰 없음)으로 들어온 기기 — 한 번만 다시 로그인하면 자동 이전된다고 알린다 */
  function injectMigrationNotice() {
    try {
      if (!state.session || state.session.idToken) return;
      var gate = document.getElementById('authGate');
      if (!gate) return;
      if (document.getElementById('rosterMigrateBox')) return;
      var box = document.createElement('div');
      box.id = 'rosterMigrateBox';
      box.style.cssText = 'margin-bottom:10px;padding:10px 12px;border:1px solid #fbbf24;border-radius:12px;background:#fffbeb;color:#92400e;font-size:12px;line-height:1.55;';
      box.innerHTML = '<b>v1.4 업데이트 — 한 번만 다시 로그인해 주세요</b><br>' +
        escapeText((state.session.name || '') + (state.session.emp_no ? ' (' + state.session.emp_no + ')' : '')) +
        ' 계정을 보안 인증(Firebase Auth)으로 옮깁니다. 쓰시던 개인번호와 비밀번호를 그대로 넣으면 자동으로 이전되고, 근무표는 그대로입니다.';
      var tabs = gate.querySelector('.auth-tabs');
      if (tabs && tabs.parentNode) tabs.parentNode.insertBefore(box, tabs);
      else gate.insertBefore(box, gate.firstChild);
      var emp = document.getElementById('loginEmpNo');
      if (emp && !emp.value) emp.value = state.session.emp_no || '';
      var pw = document.getElementById('loginPw');
      if (pw && pw.focus) pw.focus();
    } catch (e) {}
  }

  function retryMigrationNotice(tries) {
    if (!state.migrationNeeded || tries > 14) return;
    setTimeout(function () {
      injectMigrationNotice();
      if (!document.getElementById('rosterMigrateBox')) retryMigrationNotice(tries + 1);
    }, 400);
  }

  /* 지정 관리자용 회원 목록 — v1.7.6 승인·명단 단일 허브(구역 드롭다운 · [상세] 인라인 편집 · 승인/거절).
     퇴사·삭제는 대표 관리자 전용(index.html loadUsersList)이라 여기에는 없다. */
  var adminDetailOpen = {};
  function toggleAdminUserDetail(empId) {
    if (adminDetailOpen[empId]) delete adminDetailOpen[empId]; else adminDetailOpen[empId] = true;
    var open = !!adminDetailOpen[empId];
    var rows = document.querySelectorAll('#userListBox .user-row');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dataset.empNo !== empId) continue;
      var det = rows[i].querySelector('.user-detail'); if (det) det.classList.toggle('hidden', !open);
      var b = rows[i].querySelector('.user-detail-btn'); if (b) { b.textContent = open ? '상세 닫기' : '상세'; b.setAttribute('aria-expanded', open ? 'true' : 'false'); }
    }
  }
  function renderUsersForAdmin() {
    if (!hasWriteRight() || isOwnerNow()) return;
    var box = document.getElementById('userListBox');
    if (!box) return;
    box.innerHTML = '<div class="card-desc">불러오는 중…</div>';
    cloudRequest('GET', 'users').then(function (users) {
      var list = usersToArray(users);
      box.innerHTML = '';
      if (!list.length) {
        var empty = document.createElement('div');
        empty.className = 'card-desc';
        empty.textContent = '아직 가입 신청한 회원이 없습니다.';
        box.appendChild(empty);
        return;
      }
      var zu = window.__rosterZoneUi || null;   /* v1.7.6 — index.html 이 여는 구역 기준·변경 경로 */
      list.forEach(function (u) {
        var row = document.createElement('div');
        row.className = 'member-row user-row';
        row.dataset.empNo = u.emp_id;
        var main = document.createElement('div');
        main.className = 'user-row-main';
        var info = document.createElement('div');
        info.className = 'user-row-info';
        var nm = document.createElement('span');
        nm.className = 'user-name';
        nm.textContent = u.name + ' (' + u.emp_id + ')';
        info.appendChild(nm);
        var zi = (zu && u.status === 'approved') ? zu.zoneInfoOfUser(u) : { member: null, zone: '' };
        var sb = zu ? zu.statusBadgeOf(u, zi) : { text: '', cls: '' };
        var sbEl = document.createElement('span');
        sbEl.className = 'zone-badge ' + sb.cls + ' user-status-badge';
        sbEl.textContent = sb.text;
        info.appendChild(sbEl);
        /* v1.7.13 — ☑ N 가능 해제된 팀원은 상태 배지 옆에 'N 제외' 칩 (index.html 과 같은 규칙) */
        if (zu && u.status === 'approved' && zi && zi.zone && typeof zu.nExcludedChipFor === 'function') {
          var nxEl = zu.nExcludedChipFor(u.emp_id, u.name, zi.zone);
          if (nxEl) info.appendChild(nxEl);
        }
        main.appendChild(info);

        var btns = document.createElement('div');
        btns.className = 'btn-row';
        /* v1.7.8 — 승인된 회원 구역 드롭다운 5종(구역대기·휴직·3교대·술기·총괄). A/B/C구역은 3교대로 표시 · 기존 구역 보존 */
        if (zu && u.status === 'approved') {
          var uiZones = zu.UI_ZONES || zu.ZONES || [];
          var uiZoneVal = zi.zone ? (zu.toUiZone ? zu.toUiZone(zi.zone) : zi.zone) : '';
          var sel = document.createElement('select');
          sel.className = 'input user-zone-select';
          sel.dataset.empNo = u.emp_id;
          sel.dataset.realZone = zi.zone || '';
          sel.setAttribute('aria-label', u.name + ' 구역');
          if (!uiZoneVal) { var ph = document.createElement('option'); ph.value = ''; ph.textContent = '구역 선택'; sel.appendChild(ph); }
          uiZones.forEach(function (z) { var o = document.createElement('option'); o.value = z; o.textContent = z; sel.appendChild(o); });
          if (uiZoneVal && uiZones.indexOf(uiZoneVal) < 0) { var oc = document.createElement('option'); oc.value = uiZoneVal; oc.textContent = uiZoneVal; sel.appendChild(oc); }
          sel.value = uiZoneVal;
          if (zu.isTriZone && zu.isTriZone(zi.zone)) sel.title = '3교대(' + zi.zone + ') — 3교대를 고르면 기존 ' + zi.zone + ' 그대로 보존';
          if (zi && zi.pending) {
            var pdEl = document.createElement('span');
            pdEl.className = 'user-pending-zone';
            pdEl.textContent = '→ ' + zi.pending.fromMonth + ' ' + zi.pending.zone + ' 예정';
            pdEl.title = zi.pending.fromMonth + '부터 ' + zi.pending.zone + '(으)로 바뀌는 예약이 있어요 — 지금 보고 있는 달은 ' + zi.zone + ' 그대로입니다';
            info.appendChild(pdEl);
          }
          sel.addEventListener('change', function () {
            if (!sel.value) return;
            var prevZone = zu.normZone(zi.zone);
            var nextZone = zu.resolveUiZone ? zu.resolveUiZone(sel.value, prevZone) : zu.normZone(sel.value);
            if (prevZone && nextZone === prevZone) {
              toast(u.name + ' · 3교대(' + prevZone + ') 그대로 — 기존 A/B/C구역은 보존돼요');
              renderUsersForAdmin();
              return;
            }
            if (nextZone === '휴직') {
              zu.openLeaveConfirm({ emp_no: u.emp_id, name: u.name, is_admin: !!u.is_admin, is_owner: !!u.is_owner });
              renderUsersForAdmin();
              return;
            }
            if (prevZone && zu.isNonWorkingZone(prevZone) && !zu.isNonWorkingZone(nextZone)) {
              zu.openReturnConfirm({ emp_no: u.emp_id, name: u.name }, nextZone);
              renderUsersForAdmin();
              return;
            }
            zu.assignZoneNow({ emp_no: u.emp_id, name: u.name }, nextZone, sel.value);
            toast(u.name + ' · ' + (zu.uiZoneDisplay ? zu.uiZoneDisplay(nextZone) : nextZone) + '로 배치했어요');
            renderUsersForAdmin();
            if (typeof window.__rosterMembersChanged === 'function') window.__rosterMembersChanged();
          });
          btns.appendChild(sel);
        }
        var dtBtn = document.createElement('button');
        dtBtn.className = 'btn btn-sm user-detail-btn';
        dtBtn.dataset.empNo = u.emp_id;
        var isOpen = !!adminDetailOpen[u.emp_id];
        dtBtn.textContent = isOpen ? '상세 닫기' : '상세';
        dtBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        dtBtn.addEventListener('click', function () { toggleAdminUserDetail(u.emp_id); });
        btns.appendChild(dtBtn);
        main.appendChild(btns);
        row.appendChild(main);

        /* [상세] — 임용일·소아 자격 · 복직 예정(원티드 허용, 휴직일 때만) · 승인/거절 액션 */
        var det = document.createElement('div');
        det.className = 'user-detail' + (isOpen ? '' : ' hidden');
        det.dataset.empNo = u.emp_id;
        var meta = (zu && typeof zu.memberMetaOf === 'function') ? (zu.memberMetaOf(u.emp_id, u.name) || {}) : {};
        /* v1.7.7 — [상세] 임용일 · A구역 가능 · 소아 가능 (🔒 잠금 편집) — index.html 과 같은 편집기를 쓴다 */
        if (zu && typeof zu.buildMetaEditor === 'function') {
          det.appendChild(zu.buildMetaEditor(u.emp_id, u.name, meta));
        }
        if (zu && zu.normZone(zi.zone) === '휴직' && zi.member) {
          var lw = document.createElement('label');
          lw.className = 'leave-wanted-label';
          lw.title = '휴직 중이지만 복직 예정이라 원티드 신청은 허용합니다 (근무표·정산·자동 편성에서는 계속 제외)';
          var chk = document.createElement('input');
          chk.type = 'checkbox';
          chk.className = 'user-leave-wanted';
          chk.dataset.empNo = u.emp_id;
          chk.checked = zi.member.wantedAllowOnLeave === true;
          chk.addEventListener('change', function () {
            zu.setWantedAllowOnLeave(u.emp_id, chk.checked);
            toast(u.name + ' · 복직 예정(원티드 허용) ' + (chk.checked ? '켬' : '끔'));
            renderUsersForAdmin();
            if (typeof window.__rosterMembersChanged === 'function') window.__rosterMembersChanged();
          });
          lw.appendChild(chk);
          lw.appendChild(document.createTextNode(' 복직 예정 · 원티드 허용'));
          det.appendChild(lw);
        }
        var acts = document.createElement('div');
        acts.className = 'btn-row user-detail-actions';
        if (!u.is_owner && u.status !== 'approved') {
          var ok = document.createElement('button');
          ok.className = 'btn btn-primary btn-sm';
          ok.textContent = '팀원 승인';
          ok.addEventListener('click', function () { decideUser(u.emp_id, 'approve_member', u.name); });
          acts.appendChild(ok);
        }
        if (!u.is_owner) {
          var no = document.createElement('button');
          no.className = 'btn btn-danger btn-sm';
          no.textContent = '거절';
          no.addEventListener('click', function () { decideUser(u.emp_id, 'reject'); });
          acts.appendChild(no);
        }
        det.appendChild(acts);
        row.appendChild(det);
        box.appendChild(row);
      });
      if (window.__rosterZoneUi && typeof window.__rosterZoneUi.ensureMemberMeta === 'function') {
        Promise.resolve(window.__rosterZoneUi.ensureMemberMeta()).then(function (changed) { if (changed) renderUsersForAdmin(); }).catch(function () {});
      }
    }).catch(function () {
      box.innerHTML = '<div class="card-desc">회원 목록을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</div>';
    });
  }

  function decideUser(empNo, action, name) {
    /* v1.7.6 — 승인은 구역 선택 모달(기본 구역대기 · 승인 후 명단 자동 편입)을 거친다 */
    if ((action === 'approve_member' || action === 'approve_admin') && typeof window.__rosterZoneUi === 'object' && window.__rosterZoneUi && typeof window.__rosterZoneUi.openApproveModal === 'function') {
      window.__rosterZoneUi.openApproveModal({ emp_no: empNo, name: name || '' }, action);
      return;
    }
    fetch('api/auth/decide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emp_no: empNo, action: action })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.ok) {
        toast(action === 'reject' ? '거절했습니다' : '승인했습니다');
      } else {
        toast((d && d.message) || '처리하지 못했어요');
      }
      renderUsersForAdmin();
    }).catch(function () { toast('처리 중 오류가 났어요'); });
  }

  /* =====================================================================
   * 12. 근무별 자동 알람 (v1.6)
   *   알림 · 설정 탭에 '⏰ 근무별 자동 알람' 카드를 붙인다.
   *   - 코드별(D·9A·10A·11A·12P·E·N) 알람 시각 · 개별 켬/끔 · 전체 켬/끔
   *   - OFF · 연차 · 생휴 · 돌봄 · 리오 같은 비근무 코드는 자동으로 울리지 않는다.
   *   - 설정은 기기 localStorage('roster_shift_alarm')에만 저장하고(팀 공유 아님),
   *     내 근무표(오늘~30일 뒤)와 함께 RosterAndroid.syncShiftAlarms(JSON) 로 넘겨
   *     안드로이드 AlarmManager 가 앱이 꺼져 있어도 정확한 시각에 울리게 한다.
   *   - 근무표가 클라우드에서 바뀌거나 · 내 이름/근무가 바뀌거나 · 설정을 바꿀 때마다 다시 넘긴다.
   * =================================================================== */
  var ALARM_STORE_KEY = 'roster_shift_alarm';
  var ALARM_ORDER = ['D', '9A', '10A', '11A', '12P', 'E', 'N'];
  var ALARM_LABELS = { 'D': '데이', '9A': '9A', '10A': '10A', '11A': '11A', '12P': '12P', 'E': '이브닝', 'N': '나이트' };
  /* 기본 알람 시각 — D 는 출근 1시간 전(07:00→06:00), 나머지는 출근 2시간 전 */
  var ALARM_DEFAULT_TIMES = { 'D': '06:00', '9A': '07:00', '10A': '08:00', '11A': '09:00', '12P': '10:00', 'E': '13:00', 'N': '20:30' };
  var ALARM_DAYS_AHEAD = 30;     /* 오늘부터 30일 뒤까지 내 근무를 네이티브에 넘긴다 */
  var ALARM_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  function alarmValidTime(t) {
    return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  }
  function alarmParseTime(t) {
    if (!alarmValidTime(t)) return null;
    var p = t.split(':');
    return { h: parseInt(p[0], 10), m: parseInt(p[1], 10) };
  }
  /* 화면(index.html normalizeShiftCode)과 같은 규칙 — "9"→"9A", "11"→"11A", "/"→"OFF" */
  function alarmNormalizeCode(raw) {
    var s = String(raw === undefined || raw === null ? '' : raw).trim();
    if (!s || s === '/' || /^off$/i.test(s)) return 'OFF';
    var m = s.match(/^(\d+)\s*([aApP]?)$/);
    if (m) {
      var n = parseInt(m[1], 10);
      var suf = String(m[2] || '').toUpperCase();
      if (n === 12) return '12P';
      if (suf === 'P') return n + 'P';
      return n + 'A';
    }
    if (/^[dDeEnN]$/.test(s)) return s.toUpperCase();
    return s;
  }
  function alarmDateStr(dt) {
    return dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2);
  }

  function alarmDefaultConfig() {
    var codes = {};
    ALARM_ORDER.forEach(function (c) { codes[c] = { on: true, time: ALARM_DEFAULT_TIMES[c] }; });
    return { v: 1, enabled: false, codes: codes };
  }

  /* 기기 localStorage 의 설정 — 없는 항목은 기본값으로 채운다 */
  function alarmLoadConfig() {
    var cfg = alarmDefaultConfig();
    var raw = parseJsonText(lsGet(ALARM_STORE_KEY) || 'null', null);
    if (!raw || typeof raw !== 'object') return cfg;
    cfg.enabled = !!raw.enabled;
    var codes = (raw.codes && typeof raw.codes === 'object') ? raw.codes : {};
    ALARM_ORDER.forEach(function (c) {
      var r = codes[c];
      if (!r || typeof r !== 'object') return;
      cfg.codes[c] = {
        on: r.on === undefined ? true : !!r.on,
        time: alarmValidTime(r.time) ? r.time : ALARM_DEFAULT_TIMES[c]
      };
    });
    return cfg;
  }
  function alarmSaveConfig(cfg) {
    lsSet(ALARM_STORE_KEY, JSON.stringify(cfg));
  }

  /**
   * 지금(now) 뒤에 오는 가장 가까운 알람 하나.
   * days: {"2026-12-23": "9A", ...}  /  cfg: alarmLoadConfig() 와 같은 모양
   * 울리지 않는 코드(OFF·연차·생휴·돌봄·리오 등)는 cfg.codes 에 없으므로 건너뛴다.
   */
  function alarmComputeNext(now, days, cfg) {
    if (!cfg || !cfg.enabled) return null;
    var nowMs = (now instanceof Date) ? now.getTime() : Number(now);
    if (!isFinite(nowMs)) nowMs = Date.now();
    var keys = Object.keys(days || {}).sort();
    for (var i = 0; i < keys.length; i++) {
      var dateStr = keys[i];
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
      if (!m) continue;
      var code = alarmNormalizeCode(days[dateStr]);
      var st = cfg.codes ? cfg.codes[code] : null;
      if (!st || !st.on) continue;
      var time = alarmParseTime(st.time);
      if (!time) continue;
      var at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), time.h, time.m, 0, 0).getTime();
      if (at > nowMs) {
        return { dateStr: dateStr, code: code, time: st.time, at: at };
      }
    }
    return null;
  }

  /** "12/23(수) [9A] 07:00" */
  function alarmFormatParts(dateStr, code, time) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return '';
    var dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number(m[2]) + '/' + Number(m[3]) + '(' + ALARM_WEEKDAYS[dt.getDay()] + ') [' + code + '] ' + time;
  }
  function alarmFormatNext(next) {
    return next ? alarmFormatParts(next.dateStr, next.code, next.time) : '';
  }

  /** 내 근무표에서 오늘~30일 뒤까지의 날짜별 근무 코드 */
  function alarmBuildDays(memberId, now) {
    var days = {};
    if (!memberId) return days;
    var shifts = readJson(DATA_PREFIX + 'shifts', null);
    if (!shifts || typeof shifts !== 'object') shifts = (SEED && SEED.shifts) || {};
    var base = (now instanceof Date) ? now : new Date(now === undefined ? Date.now() : now);
    var y = base.getFullYear(), mo = base.getMonth(), d = base.getDate();
    for (var i = 0; i <= ALARM_DAYS_AHEAD; i++) {
      var dt = new Date(y, mo, d + i);
      var ds = alarmDateStr(dt);
      var rawCode = shifts[memberId + '_' + ds];
      if (rawCode === undefined || rawCode === null || rawCode === '') continue;
      days[ds] = alarmNormalizeCode(rawCode);
    }
    return days;
  }

  /** 이 기기의 '내 근무' 주인 — 로그인 사용자 → 개인 달력에서 고른 이름 → prefs.myMemberId → 첫 팀원 */
  function alarmFindMember() {
    var members = toArray(readJson(DATA_PREFIX + 'members', []));
    if (!members.length) members = (SEED && SEED.members) || [];
    if (!members.length) return null;
    var s = state.session;
    if (s && (s.name || s.emp_no)) {
      var emp = normEmp(s.emp_no || '');
      var nm = normName(s.name);
      var i, byEmp = [], byName = [];
      if (emp) {
        for (i = 0; i < members.length; i++) {
          if (normEmp(memberEmpNoOf(members[i])) === emp) byEmp.push(members[i]);
        }
        if (byEmp.length === 1) return byEmp[0];
        if (byEmp.length > 1) {
          /* 같은 사번이 여러 명이면(예전 사번 중복) 이름까지 일치하는 한 명만 고른다 */
          if (!nm) return null;
          for (i = 0; i < byEmp.length; i++) if (normName(byEmp[i].name) === nm) byName.push(byEmp[i]);
          return byName.length === 1 ? byName[0] : null;
        }
      }
      if (nm) {
        byName = [];
        for (i = 0; i < members.length; i++) if (normName(members[i].name) === nm) byName.push(members[i]);
        if (byName.length === 1) return byName[0];
      }
      /* 로그인한 사람이 명단에 없으면 남의 알람을 걸지 않는다(화면의 resolveMyMember 와 같은 규칙) */
      return null;
    }
    var dev = lsGet(DEVICE_MEMBER_KEY) || ssGet('roster_device_my_member_id') || '';
    if (dev) {
      for (var k = 0; k < members.length; k++) if (members[k].id === dev) return members[k];
    }
    var prefs = readJson(DATA_PREFIX + 'prefs', {});
    if (prefs && prefs.myMemberId) {
      for (var q = 0; q < members.length; q++) if (members[q].id === prefs.myMemberId) return members[q];
    }
    return members[0] || null;
  }

  /** 네이티브(AlarmScheduler)에 넘기는 JSON — 설정 + 내 근무표(오늘~30일 뒤) */
  function buildShiftAlarmPayload(now) {
    var cfg = alarmLoadConfig();
    var nowDate = (now instanceof Date) ? now : new Date();
    var mine = alarmFindMember();
    var memberId = mine ? mine.id : '';
    return {
      v: 1,
      enabled: !!cfg.enabled,
      memberId: memberId,
      name: mine ? mine.name : '',
      codes: cfg.codes,
      days: alarmBuildDays(memberId, nowDate)
    };
  }

  var alarmSyncTimer = null;
  var alarmPushedJson = '';
  function scheduleAlarmSync(delay) {
    if (alarmSyncTimer) return;
    alarmSyncTimer = setTimeout(function () {
      alarmSyncTimer = null;
      pushShiftAlarms();
    }, typeof delay === 'number' ? delay : 400);
  }
  function pushShiftAlarms() {
    try {
      var bridge = window.RosterAndroid;
      if (!bridge || typeof bridge.syncShiftAlarms !== 'function') return;
      var payload = buildShiftAlarmPayload(new Date());
      var json = JSON.stringify(payload);
      if (json !== alarmPushedJson) {
        var res = bridge.syncShiftAlarms(json);
        if (res === 'ok') alarmPushedJson = json;
      }
      refreshAlarmNativeStatus();
    } catch (e) {}
  }

  /** 안드로이드가 알려 주는 권한·기기 예약 상태를 카드에 보여 준다 */
  function refreshAlarmNativeStatus() {
    try {
      var info = document.getElementById('shiftAlarmNativeInfo');
      var permBtn = document.getElementById('shiftAlarmPermBtn');
      var bridge = window.RosterAndroid;
      if (!bridge || typeof bridge.getAlarmStatus !== 'function') {
        if (info) info.textContent = '근무 알람은 안드로이드 앱에서 울립니다.';
        if (permBtn) permBtn.classList.add('hidden');
        return;
      }
      var st = parseJsonText(bridge.getAlarmStatus(), null);
      if (!st) return;
      var missing = [];
      if (st.notifications === false) missing.push('알림');
      if (st.exactAlarm === false) missing.push('알람 및 리마인더');
      if (permBtn) {
        if (missing.length) permBtn.classList.remove('hidden');
        else permBtn.classList.add('hidden');
      }
      if (!info) return;
      var parts = [];
      if (missing.length) {
        parts.push('⚠️ 권한 필요: ' + missing.join(', ') + ' — [권한 설정]을 눌러 허용해 주세요');
      } else {
        parts.push('✅ 알림·알람 권한 허용됨');
      }
      if (st.scheduledAt && st.scheduledDate) {
        parts.push('기기 예약: ' + alarmFormatParts(st.scheduledDate, st.scheduledCode, st.scheduledTime));
      } else if (st.enabled) {
        parts.push('기기 예약 없음');
      } else {
        parts.push('기기 알람 꺼짐');
      }
      info.textContent = parts.join(' · ');
    } catch (e) {}
  }

  /** 카드의 토글·시각 칸·미리보기를 지금 설정·근무표에 맞춘다 */
  function updateAlarmCard() {
    try {
      if (!document.getElementById('shiftAlarmCard')) return;
      var cfg = alarmLoadConfig();
      var sw = document.getElementById('shiftAlarmEnabled');
      if (sw) sw.checked = !!cfg.enabled;
      ALARM_ORDER.forEach(function (code) {
        var t = document.getElementById('shiftAlarmTime_' + code);
        if (t) t.value = cfg.codes[code].time;
        var c = document.getElementById('shiftAlarmOn_' + code);
        if (c) c.checked = !!cfg.codes[code].on;
      });
      var nextBox = document.getElementById('shiftAlarmNext');
      if (!nextBox) return;
      if (!cfg.enabled) {
        nextBox.textContent = '알람 꺼짐 — [알람 사용]을 켜면 다음 알람 시각을 안내합니다.';
        return;
      }
      var now = new Date();
      var mine = alarmFindMember();
      var days = alarmBuildDays(mine ? mine.id : '', now);
      var next = alarmComputeNext(now, days, cfg);
      if (!next) {
        nextBox.textContent = '예정된 알람 없음 — 향후 30일 안에 울릴 근무가 없습니다.';
      } else {
        nextBox.textContent = '다음 알람: ' + alarmFormatNext(next);
      }
    } catch (e) {}
  }

  function onAlarmEnabledChange() {
    var sw = document.getElementById('shiftAlarmEnabled');
    var cfg = alarmLoadConfig();
    cfg.enabled = !!(sw && sw.checked);
    alarmSaveConfig(cfg);
    updateAlarmCard();
    alarmPushedJson = '';
    pushShiftAlarms();
    if (cfg.enabled && window.RosterAndroid && typeof window.RosterAndroid.requestAlarmPermissions === 'function') {
      try { window.RosterAndroid.requestAlarmPermissions(); } catch (e) {}
      setTimeout(function () { alarmPushedJson = ''; pushShiftAlarms(); }, 800);
    }
    toast(cfg.enabled ? '근무별 자동 알람을 켰어요' : '근무별 자동 알람을 껐어요');
  }

  function onAlarmTimeChange(code, value) {
    var cfg = alarmLoadConfig();
    if (!cfg.codes[code]) return;
    cfg.codes[code].time = alarmValidTime(value) ? value : ALARM_DEFAULT_TIMES[code];
    alarmSaveConfig(cfg);
    updateAlarmCard();
    alarmPushedJson = '';
    pushShiftAlarms();
  }

  function onAlarmCodeToggle(code, on) {
    var cfg = alarmLoadConfig();
    if (!cfg.codes[code]) return;
    cfg.codes[code].on = !!on;
    alarmSaveConfig(cfg);
    updateAlarmCard();
    alarmPushedJson = '';
    pushShiftAlarms();
  }

  function onAlarmRequestPerm() {
    var bridge = window.RosterAndroid;
    if (bridge && typeof bridge.requestAlarmPermissions === 'function') {
      try { bridge.requestAlarmPermissions(); } catch (e) {}
      setTimeout(refreshAlarmNativeStatus, 600);
    } else {
      toast('앱의 알림 권한을 허용해 주세요');
    }
  }

  function onAlarmTest() {
    var bridge = window.RosterAndroid;
    if (!bridge || typeof bridge.testShiftAlarm !== 'function') {
      toast('테스트 알람은 안드로이드 앱에서만 울려요');
      return;
    }
    try {
      var res = bridge.testShiftAlarm();
      toast(res === 'ok' ? '테스트 알람이 울려요' : '테스트 알람을 울리지 못했어요');
    } catch (e) {
      toast('테스트 알람을 울리지 못했어요');
    }
  }

  /** 알림 · 설정 탭에 '⏰ 근무별 자동 알람' 카드를 붙인다 */
  function injectAlarmCard() {
    try {
      var tab = document.getElementById('tab-alerts');
      if (!tab || document.getElementById('shiftAlarmCard')) return;
      var cfg = alarmLoadConfig();

      var card = document.createElement('div');
      card.className = 'card';
      card.id = 'shiftAlarmCard';

      var head = document.createElement('div');
      head.className = 'card-head';
      var headText = document.createElement('div');
      var title = document.createElement('div');
      title.className = 'card-title';
      title.textContent = '⏰ 근무별 자동 알람';
      var desc = document.createElement('div');
      desc.className = 'card-desc';
      desc.textContent = '근무 코드마다 알람 시각을 정해 두면 앱이 꺼져 있어도 정한 시각에 알람음·진동·알림이 울립니다. OFF·연차·생휴·돌봄·리오 같은 비근무 코드는 자동으로 울리지 않습니다.';
      headText.appendChild(title);
      headText.appendChild(desc);
      head.appendChild(headText);

      var swLabel = document.createElement('label');
      swLabel.className = 'alarm-switch';
      var sw = document.createElement('input');
      sw.type = 'checkbox';
      sw.id = 'shiftAlarmEnabled';
      sw.checked = !!cfg.enabled;
      var swTxt = document.createElement('span');
      swTxt.textContent = ' 알람 사용';
      sw.addEventListener('change', onAlarmEnabledChange);
      swLabel.appendChild(sw);
      swLabel.appendChild(swTxt);
      head.appendChild(swLabel);
      card.appendChild(head);

      var rows = document.createElement('div');
      rows.id = 'shiftAlarmRows';
      rows.className = 'alarm-rows';
      ALARM_ORDER.forEach(function (code) {
        var row = document.createElement('div');
        row.className = 'alarm-row';
        var codeEl = document.createElement('span');
        codeEl.className = 'alarm-code';
        codeEl.textContent = code;
        var nameEl = document.createElement('span');
        nameEl.className = 'alarm-name';
        nameEl.textContent = ALARM_LABELS[code] || code;
        var timeInput = document.createElement('input');
        timeInput.type = 'time';
        timeInput.className = 'input alarm-time';
        timeInput.id = 'shiftAlarmTime_' + code;
        timeInput.value = cfg.codes[code].time;
        timeInput.addEventListener('change', function () { onAlarmTimeChange(code, timeInput.value); });
        var onLabel = document.createElement('label');
        onLabel.className = 'alarm-on';
        var onChk = document.createElement('input');
        onChk.type = 'checkbox';
        onChk.id = 'shiftAlarmOn_' + code;
        onChk.checked = !!cfg.codes[code].on;
        onChk.addEventListener('change', function () { onAlarmCodeToggle(code, onChk.checked); });
        var onTxt = document.createElement('span');
        onTxt.textContent = ' 울림';
        onLabel.appendChild(onChk);
        onLabel.appendChild(onTxt);
        row.appendChild(codeEl);
        row.appendChild(nameEl);
        row.appendChild(timeInput);
        row.appendChild(onLabel);
        rows.appendChild(row);
      });
      card.appendChild(rows);

      var nextBox = document.createElement('div');
      nextBox.className = 'notice-box';
      nextBox.id = 'shiftAlarmNext';
      card.appendChild(nextBox);

      var btnRow = document.createElement('div');
      btnRow.className = 'btn-row';
      var testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'btn btn-sm';
      testBtn.id = 'shiftAlarmTestBtn';
      testBtn.textContent = '🔔 지금 테스트';
      testBtn.addEventListener('click', onAlarmTest);
      var permBtn = document.createElement('button');
      permBtn.type = 'button';
      permBtn.className = 'btn btn-sm hidden';
      permBtn.id = 'shiftAlarmPermBtn';
      permBtn.textContent = '권한 설정';
      permBtn.addEventListener('click', onAlarmRequestPerm);
      btnRow.appendChild(testBtn);
      btnRow.appendChild(permBtn);
      card.appendChild(btnRow);

      var info = document.createElement('div');
      info.className = 'card-desc';
      info.id = 'shiftAlarmNativeInfo';
      card.appendChild(info);

      /* 👤 내 계정 · 로그아웃 카드 바로 아래에 둔다 */
      var accountCard = document.getElementById('rosterAccountCard');
      if (accountCard && accountCard.parentNode === tab) tab.insertBefore(card, accountCard.nextSibling || null);
      else tab.insertBefore(card, tab.firstChild);

      updateAlarmCard();
    } catch (e) {}
  }

  /* 페이지가 화면을 다시 그릴 때마다 알람 카드의 '다음 알람' 미리보기도 맞춘다 */
  function wrapRenderAllForAlarm() {
    try {
      if (typeof window.renderAll !== 'function' || window.renderAll.__rosterAlarmWrapped) return;
      var orig = window.renderAll;
      var wrapped = function () {
        var r = orig.apply(this, arguments);
        try { updateAlarmCard(); } catch (e) {}
        return r;
      };
      wrapped.__rosterAlarmWrapped = true;
      window.renderAll = wrapped;
    } catch (e) {}
  }

  /* 테스트·점검용으로 계산 함수를 밖에서도 부를 수 있게 열어 둔다 */
  try {
    window.rosterShiftAlarm = {
      ORDER: ALARM_ORDER,
      LABELS: ALARM_LABELS,
      DEFAULTS: ALARM_DEFAULT_TIMES,
      DAYS_AHEAD: ALARM_DAYS_AHEAD,
      validTime: alarmValidTime,
      normalizeCode: alarmNormalizeCode,
      defaultConfig: alarmDefaultConfig,
      loadConfig: alarmLoadConfig,
      saveConfig: alarmSaveConfig,
      computeNext: alarmComputeNext,
      formatParts: alarmFormatParts,
      formatNext: alarmFormatNext,
      buildDays: alarmBuildDays,
      findMember: alarmFindMember,
      buildPayload: buildShiftAlarmPayload,
      push: pushShiftAlarms,
      scheduleSync: scheduleAlarmSync,
      updateCard: updateAlarmCard,
      refreshNativeStatus: refreshAlarmNativeStatus
    };
  } catch (e) {}

  /* =====================================================================
   * 13. 부팅
   * =================================================================== */
  /* v1.6.3 — 2026-12 초기 시드 명단의 순서·구역을 첫 달 스냅샷으로 넣는다(1월 업로드가 12월을 덮지 않게) */
  function seedLayout2026_12() {
    var out = [];
    var ms = (SEED && SEED.members) || [];
    for (var i = 0; i < ms.length; i++) {
      var z = String(ms[i].zone || '기타');
      if (z === '슬기') z = '술기';
      out.push({ id: ms[i].id, zone: z });
    }
    return out;
  }

  /* v1.6.9 — roster_v2_wanted 초기 기본값(2027-02 · 2027-01-01~2027-01-15 · OFF 2 · 구역 미확정) */
  function wantedSeedDefault() {
    return {
      _meta: { targetMonth: '2027-02' },
      '2027-02': {
        entries: {},
        settings: { targetMonth: '2027-02', zoneConfirmed: false, zoneConfirmedAt: '', zoneConfirmedBy: '',
                    offLimit: 2, startDate: '2027-01-01', endDate: '2027-01-15', deadlineDate: '2027-01-15' }
      }
    };
  }

  function seedLocalIfNeeded() {
    try {
      var hasMembers = !!lsGet(DATA_PREFIX + 'members');
      var hasShifts = !!lsGet(DATA_PREFIX + 'shifts');
      if (!lsGet(DATA_PREFIX + 'layout')) {
        var lay = {};
        lay['2026-12'] = seedLayout2026_12();
        lsSet(DATA_PREFIX + 'layout', JSON.stringify(lay));
      }
      if (!lsGet(DATA_PREFIX + 'wanted')) lsSet(DATA_PREFIX + 'wanted', JSON.stringify(wantedSeedDefault()));
      if (hasMembers && hasShifts) {
        if (!lsGet('roster_seed_version')) lsSet('roster_seed_version', SEED_VERSION);
        return;
      }
      if (!hasMembers) lsSet(DATA_PREFIX + 'members', JSON.stringify(SEED.members));
      if (!lsGet(DATA_PREFIX + 'rules')) lsSet(DATA_PREFIX + 'rules', JSON.stringify(ensureRuleCodes(SEED.rules)));
      if (!lsGet(DATA_PREFIX + 'prefs')) lsSet(DATA_PREFIX + 'prefs', JSON.stringify(SEED.prefs));
      if (!hasShifts) lsSet(DATA_PREFIX + 'shifts', JSON.stringify(SEED.shifts));
      if (!lsGet(DATA_PREFIX + 'ots')) lsSet(DATA_PREFIX + 'ots', JSON.stringify(SEED.ots));
      lsSet('roster_seed_version', SEED_VERSION);
    } catch (e) {}
  }

  /* 개인 달력에서 고른 내 이름 — 앱을 껐다 켜도 유지 */
  function restoreDeviceMember() {
    try {
      var saved = lsGet(DEVICE_MEMBER_KEY) || '';
      if (!saved) {
        var cur = ssGet('roster_device_my_member_id');
        if (cur) lsSet(DEVICE_MEMBER_KEY, cur);
        return;
      }
      var cur2 = ssGet('roster_device_my_member_id');
      if (!cur2) ssSet('roster_device_my_member_id', saved);
    } catch (e) {}
  }

  function checkFirstRun() {
    /* 로그인 전에는 RTDB 에 요청하지 않는다(401 방지). 첫 실행 안내는 로그인 후 판단 */
    if (!hasToken()) return Promise.resolve(false);
    return cloudRequest('GET', 'users', undefined, 'shallow=true').then(function (d) {
      var keys = d && typeof d === 'object' ? Object.keys(d) : [];
      state.noUsers = keys.length === 0;
      if (state.noUsers) {
        injectSetupBox();
        retrySetupBox(0);
        if (!state.session) {
          try {
            var gate = document.getElementById('authGate');
            if (gate) gate.classList.remove('hidden');
          } catch (e) {}
        }
      }
      return state.noUsers;
    }).catch(function () { return false; });
  }

  /* 처음 실행 안내는 화면(DOM)이 준비된 뒤에 붙는다 — 잠시 재시도 */
  function retrySetupBox(tries) {
    if (state.setupInjected || tries > 12) return;
    setTimeout(function () {
      injectSetupBox();
      if (!state.setupInjected) retrySetupBox(tries + 1);
    }, 400);
  }

  function startCloud() {
    if (state.cloudStarted) return;
    state.cloudStarted = true;
    checkFirstRun().then(function () {
      return refreshSessionFromCloud();
    }).then(function () {
      if (!hasToken()) { setSyncState('signedout'); return null; }
      loadEmpDirCache();
      refreshEmpDirectory();
      return syncNow('boot');
    }).catch(function () {});
    startLive();
  }

  /* ---------- 첫 실행 준비 ---------- */
  seedLocalIfNeeded();
  normalizeZoneStorage();   /* v1.7.2 — 기기에 이미 저장된 '슬기' 구역명을 '술기'로 정규화(서버 쓰기 없음) */
  loadEmpDirCache();
  restoreDeviceMember();
  injectStyle();
  (function restoreSession() {
    var s = loadSession();
    if (s) {
      state.session = s;
      mirrorRoleToSessionStorage();
      state.lastRev = lsGet(revKeyForMode()) || '';   /* v1.7.3 — 모드별 마지막 rev */
      loadEtags(state.lastRev);
      if (s.idToken) {
        syncMyMemberFromUser(s.name, s.emp_no);
        if (!lsGet(SERVER_TIME_KEY)) { try { noteServerTimeFromToken(s.idToken); } catch (e) {} }
      } else {
        /* v1.3 세션 — Firebase Auth 토큰이 없다. 개인번호만 미리 채워 둔다 */
        state.migrationNeeded = true;
      }
    }
  })();

  /* 페이지가 읽는 초기값(window.initialData.has_splash) */
  try {
    window.initialData = window.initialData || {};
    window.initialData.has_splash = hasSplash();
  } catch (e) {}

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      ensureDomPatches();
      injectModeUi();
      updateSyncCard();
      showWelcomeIfAny();
    });
  } else {
    ensureDomPatches();
    injectModeUi();
    showWelcomeIfAny();
  }

  /* 로그인 직후 돌아왔으면 환영 인사 */
  function showWelcomeIfAny() {
    try {
      var name = ssGet(WELCOME_KEY);
      if (name) {
        ssRemove(WELCOME_KEY);
        setTimeout(function () { toast(name + '님 환영합니다!'); }, 900);
      }
    } catch (e) {}
  }

  setTimeout(startCloud, 300);
  setTimeout(function () { if (state.migrationNeeded) retryMigrationNotice(0); }, 600);

  /* 페이지가 앱 모드임을 알 수 있게 표시 */
  try { document.documentElement.setAttribute('data-android-app', '1'); } catch (e) {}
  try { document.documentElement.setAttribute('data-app-version', APP_VERSION); } catch (e) {}

  /* v1.7.0 — 🤖 근무표 자동 편성(🛡 관리자 전용 탭)이 앱의 Firebase Auth 세션·RTDB 를 그대로 쓰도록 여는 최소 브리지 */
  try {
    window.__rosterCloud = {
      base: CLOUD_BASE,
      request: cloudRequest,   /* (method, path, body, query[, opts]) → Promise<data> · ?auth=idToken 자동·만료 시 갱신 1회 */
      getEtag: cloudGetEtag,   /* v1.7.3 — { data, etag } */
      setEtag: function (child, etag) { if (child && etag) { state.etags = state.etags || {}; state.etags[child] = etag; } },
      /* v1.7.5 — 순수 로컬 캐시 갱신: Storage.prototype.setItem 훅(서버 저장 트리거)을 건너뛰고 localStorage 에만 쓴다.
         fetchFreshMonthLock 이 서버에서 막 읽어 온 잠금 상태를 캐시에 반영할 때 PUT roster_locks 가 나가지 않게. */
      cacheSet: function (key, value) { try { lsSet(String(key), String(value)); return true; } catch (e) { return false; } },
      lastEtag: function () { return lastResponseEtag; },
      mode: function () { return effectiveMode(); },
      root: rosterRoot,
      refreshEtags: function (rootArg) {
        var root = rootArg || rosterRoot();
        var names = ['members', 'shifts', 'rules', 'ots', 'sharedPrefs', 'layout', 'wanted', 'roster_locks'];
        return Promise.all(names.map(function (nm) {
          return cloudGetEtag(root + '/' + nm).then(function (r) { if (state.etags) state.etags[nm] = r.etag || ''; }, function () {});
        })).then(function () { saveEtags(state.lastRev); });
      },
      reload: function () { try { location.reload(); } catch (e) {} },
      token: function () { return ensureToken(false); },
      session: function () {
        var s = state.session;
        if (!s) return null;
        return { uid: s.uid, emp_no: s.emp_no, name: s.name, email: s.authEmail || '', is_admin: !!s.is_admin, is_owner: !!s.is_owner, status: s.status || '' };
      },
      isAdmin: hasWriteRight
    };
    /* v1.7.6 — index.html 의 승인·휴직·복직·퇴사 처리 뒤 지정 관리자 화면 회원 목록을 다시 그린다 */
    window.__rosterAdminUsersRefresh = function () { try { if (!isOwnerNow()) renderUsersForAdmin(); } catch (e) {} };
  } catch (e) {}
})();
