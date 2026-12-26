# 서울대학교병원 응급구조사 근무표 — 아이폰 PWA (무료 · GitHub Pages)

안드로이드 APK v1.7.7(`assets/www`)과 **같은 Firebase DB(`snuh-ems-roster-default-rtdb`)**를 쓰는 정적 웹앱입니다.
아이폰 Safari에서 열어 [공유(⬆️) → 홈 화면에 추가]하면 앱처럼(standalone) 실행되고, 안드로이드 앱과 실시간으로 연동됩니다.

**공개 저장소용 정리본**: 내장 시드(팀원 이름·사번·근무표·시간외/병가 메모)를 모두 제거했습니다.
로그인하면 Firebase `/roster` 에서 팀 근무표를 받아 화면에 표시합니다.

## 파일
- `index.html` — APK v1.7.7 원본 + iOS PWA 메타·안전 영역 스타일·서비스워커 등록·설치 안내 배너 (내장 시드 `DEFAULT_MEMBERS=[]`, `SEED_2026_12={}`)
- `offline-shim.js` — APK v1.7.7 원본에서 내장 `SEED` 의 members·shifts·ots 만 빈 값으로 비운 것 (Firebase 인증·RTDB 동기화·xlsx 읽기·내보내기 로직은 동일)
- `manifest.webmanifest` — 앱 이름(Android 와 동일 `응급구조사 근무표`)·아이콘·standalone 설정
- `sw.js` — 앱 셸 캐시(외부 Firebase/API 요청은 캐시 우회)
- `scheduler-engine.js` — 🤖 근무표 자동 편성 엔진(순수 JS 이식, 개인정보 0건)
- `scheduler-worker.js` — 편성 엔진을 Web Worker 에서 실행(화면 멈춤 없음)
- `scheduler-ui.js` — `🛡 관리자 전용` 탭의 자동 편성 4단계 위저드 UI(관리자만 마운트)
- `holidays.json` — 2026~2028 한국 공휴일·대체공휴일 + 10/15 서울대학교병원 개원기념일(자동 편성 기본 공휴일 로더, 개인정보 없음)
- `splash.jpg` — 로그인 전 첫 화면에 표시하는 기본 이미지(SNUH 응급구조사 — 가로 1200px·JPEG 품질 87 최적화, 개인정보 없음)
- `favicon.png`, `icons/apple-touch-icon.png`(180), `icons/icon-192.png`, `icons/icon-512.png`, `icons/icon-maskable-512.png` — Android 런처 아이콘과 같은 SNUH 로고·흰 바탕·여백(0.88 / 적응형 0.64)
- `.nojekyll` — GitHub Pages 가 파일을 그대로 서빙하도록

## 배포 (GitHub Pages, 무료)
1. GitHub에 **Public** 저장소 `roster` 생성(예: `koreaemt21c-droid/roster`)
2. 이 폴더의 내용물을 저장소 **루트**에 올린다(index.html 이 루트에 오게)
3. 저장소 Settings ▸ Pages ▸ Source: **Deploy from a branch** ▸ `main` / `/ (root)` 저장
4. 주소: `https://koreaemt21c-droid.github.io/roster/`
5. 아이폰 Safari로 접속 → 공유(⬆️) → **홈 화면에 추가** → 홈 화면 아이콘으로 실행

## 업데이트할 때
- `index.html`·`offline-shim.js`를 새 APK 버전에 맞춰 다시 만들고 `sw.js`의 `CACHE_VERSION`을 올린다(예: `v1.7.7-pwa-1`).

## 버전
- **v1.7.7-pwa-1** (2026-12-26) — APK v1.7.7 와 동일 · [상세] ☑ A구역 가능·☑ 소아 가능 잠금 체크(🔓 수정하기 → 🔒 저장 후 잠그기 · memberMeta 공유 · 기존 명단 하위 호환 · 신규/복직 false/false) · 자동 편성 A/C 판정 = 체크값만 · 시간 계산 규칙 → 🛡 관리자 전용 [시간 규칙] 탭 · 테스트 서버 전환 버튼 1곳만 · 승인·명단 단일 허브 · 사용 설명서 한 줄 동선 치트시트.
- **v1.7.6-pwa-1** (2026-12-26) — APK v1.7.6 와 동일 · 🛌 구역대기·휴직 비근무 구역 2종(승인·명단 배지 ⏸ 구역대기 / 🛌 휴직자, 전체 근무표·정산·원티드·자동 편성 자동 제외) · 가입 승인 시 기본 구역대기로 members + 현재 달 layout 자동 편입(같은 사번 중복 0) · 승인·명단 행 구역 드롭다운 · 휴직 전환/복직·배치/퇴사·삭제 확인 모달의 적용 시작 월(이번 달/다음 달부터) · 대표 관리자 전용 [퇴사·삭제](과거 달 기록 보존) · 휴직 [복직 예정(원티드 허용)] · 지정 관리자 휴직 시 권한 함께 해제 · 자동 편성 buildMembers 단일 기준 연동(직원 명단은 읽기 전용 요약 + [승인·명단에서 수정하기]) · 승인·명단 단일 컨트롤 허브(행 [상세] 인라인 편집: 임용일·소아 가능 저장 · 복직 예정 · 승인/비번) · 사용 설명서 입사·휴직·복직·퇴사 안내.
- **v1.7.5-pwa-1** (2026-12-26) — APK v1.7.5 와 동일 · 🔧 새 기기 규칙 덮어쓰기 방지: 첫 pull 완료·⚙ 규칙 창을 열 때 자동 편성 `shiftTimes` 를 서버 `roster_v2_rules` 기준으로 재동기화하고, `⚙ 규칙` 저장은 `shiftTimes` 를 실제로 편집했을 때만 알림·설정 규칙으로 역반영(`nMin`/`nMaxMonth` 만 저장할 때 서버 `rules` 가 기본 시각으로 덮어쓰이던 문제). 잠금 캐시 갱신(`fetchFreshMonthLock`)이 불필요한 `PUT roster_locks` 를 보내지 않도록 `__rosterCloud.cacheSet` 추가. 원티드 실서버 안내 문구를 `🟢 실서버(/roster/)에 저장돼요 — 연습은 상단 [🧪 테스트 서버로 전환]을 눌러 주세요` 로 교체.
- **v1.7.4-pwa-1** (2026-12-26) — APK v1.7.4 와 동일 · 🚨 긴급 수정: 실제 Firebase RTDB 가 `PATCH`+`If-Match` 를 HTTP 400 으로 거부해 v1.7.3 에서 저장이 실패하던 문제를 고쳤습니다. 조건부 쓰기(`If-Match`)는 실제 Firebase 가 지원하는 **`PUT` + `If-Match`**(+ `X-Firebase-ETag: true` → 성공 응답의 새 ETag 수신)로만 보내고, ETag 가 없을 때만 If-Match 없는 `PATCH` 로 저장합니다. 다른 기기가 먼저 고쳤으면(412) 덮어쓰지 않고 `⚠ 다른 기기에서 먼저 수정됨 · 새로고침 후 다시 저장` 배너를 띄웁니다. 팀원 원티드 저장 뒤에도 `wanted` ETag 를 최신으로 맞춰 거짓 412 를 막습니다.
- **v1.7.3-pwa-1** (2026-12-25) — APK v1.7.3 와 동일: 앱 전체 `🧪 테스트 서버(/roster_staging/)` 모드 통합(기본 🟢 실서버 · 관리자 상단 전환 · 노란 테스트 모드 배너 · 일반 팀원 토글 비노출) · `알림·설정` 시간 계산 규칙 ↔ 자동 편성 `shiftTimes` 양방향 연동 · 기기 간 초안 임시 저장(`/drafts/current` 이어서 하기/버리기 배너) · 관리자 원티드 연속 저장 디바운스 PATCH 직렬 큐 · 자동 편성 `nMin(2)`·`nMaxMonth(8)` 편집 노출 · ETag(`If-Match`) 412 충돌 방지 인페이지 알림 · 잠긴 달 A안(대표 관리자 전용 잠금 + 저장 직전 최신 잠금 재조회).
- **v1.7.2-pwa-1** (2026-12-25) — APK v1.7.2 와 동일: 첫 로그인 동기화 끊김 수정 · 총괄 평일 `기타` 원티드 hard 0 · `슬기`→`술기` 정규화 · 원티드 실서버 저장 안내 배너 · `/roster/memberMeta` 임용일·소아 자격 공유 · 규칙·명단 JSON 내보내기/불러오기 · `❓ 사용 설명서` 모달 · `/backups` 최근 15개 자동 정리 · `holidays.json` 공휴일 로더 · 사번 필수·중복 차단 · `Date` 헤더 서버 시각(KST) 원티드 판정 · 2028-02 윤년·12/31 N→1/1 법정 7h.

## 주의
- Firebase 클라이언트 API 키(`AIza…`)는 웹에 공개되는 설정값이며, 실제 접근 제어는 Firebase 콘솔의 Realtime Database 보안 규칙이 담당한다.
- 이 폴더에는 팀원 명단·사번·근무표 시드가 들어 있지 않다. (로그인 전에는 빈 근무표, 로그인 후 Firebase 에서 수신)
