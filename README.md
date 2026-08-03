# 여행 에이전트 (TravelAgent)

여행 에이전트는 한국어 우선, 모바일 1열로 설계한 오프라인 여행 PWA입니다. 여행별 항공·호텔·일정과 PDF·이미지 문서를 브라우저의 IndexedDB에 보관하고, 필요한 여행만 암호화해 공유하거나 전체 백업으로 복원할 수 있습니다.

## 주요 기능

- 오늘, 일정, 문서, 여행의 네 탭과 여러 여행 관리
- 항공, 호텔, 일반 일정 등록·수정·삭제 및 날짜순 정렬
- PDF, JPEG, PNG, WebP 첨부와 문서 이름 변경·삭제
- OpenStreetMap 지도, Nominatim 장소 검색, Google·카카오·네이버 길찾기 링크
- 사용자가 버튼을 눌렀을 때만 요청하는 현재 위치 권한
- 선택한 첨부만 포함하는 암호화된 `.travelagent` 공유 파일
- 읽기 전용 공유본 가져오기, 내 사본 만들기, 최신 리비전 교체
- 모든 여행을 묶는 암호화 백업과 복원
- 다음 일정의 시간별 날씨와 여행 기간 중 최대 7일 예보
- Amadeus 운항 상태 확인과 변경 시 Web Push 알림

## 요구 환경

- Node.js `^20.19.0` 또는 `>=22.12.0` (GitHub Actions는 Node.js 22 사용)
- npm
- IndexedDB, Web Crypto, Service Worker를 지원하는 최신 브라우저

## 설치와 로컬 실행

의존성을 설치합니다.

```bash
npm install
```

개발 서버를 실행합니다.

```bash
npm run dev
```

품질 검사와 프로덕션 빌드는 다음 명령으로 각각 실행합니다.

```bash
npm test
npm run lint
npm run build
```

빌드한 결과를 로컬에서 확인하려면 다음 명령을 실행합니다.

```bash
npm run preview
```

### Avast 인증서 환경

일반 환경에서는 `NODE_USE_SYSTEM_CA` 설정이 필요하지 않습니다. Windows에서 Avast의 HTTPS 검사로 인해 Node.js가 인증서 체인을 신뢰하지 못해 빌드가 실패할 때만 PowerShell에서 시스템 인증서를 사용해 다시 빌드합니다.

```powershell
$env:NODE_USE_SYSTEM_CA='1'; npm run build
```

## iPhone 또는 iPad에 PWA 설치

1. Safari에서 배포된 여행 에이전트 주소를 엽니다.
2. Safari의 공유 버튼을 누릅니다.
3. `홈 화면에 추가`를 선택한 뒤 `추가`를 누릅니다.
4. 홈 화면의 여행 아이콘으로 앱을 실행합니다.

앱 셸을 처음 캐시하려면 최초 실행 시 인터넷 연결이 필요합니다. 설치 후에도 지도 타일, 장소 검색, 외부 길찾기는 온라인 기능입니다.

## GitHub Pages 배포

`main` 브랜치에 푸시하거나 GitHub Actions에서 워크플로를 수동 실행하면 `.github/workflows/deploy.yml`이 다음 순서로 동작합니다.

1. Node.js 22에서 `npm ci` 실행
2. 린트, 테스트, 프로덕션 빌드 실행
3. `dist`를 GitHub Pages 아티팩트로 업로드하고 배포

`vite.config.ts`의 기본 경로는 `/TravelAgent/`입니다. 저장소 이름이 다르면 `base`도 함께 바꿔야 합니다.

GitHub Pages에 공개되는 것은 빌드된 HTML, JavaScript, CSS, 아이콘, 서비스 워커 같은 앱 셸뿐입니다. 사용자가 만든 여행, 일정, 예약번호, 메모, 첨부 문서는 배포 파일에 포함되지 않으며 GitHub로 전송되지 않습니다.

## 실시간 항공편과 푸시 설정

날씨는 별도 키 없이 동작합니다. 실시간 항공편과 푸시는 Supabase 프로젝트, Amadeus 운영 API 자격 증명, VAPID 키, Cloudflare Turnstile 사이트가 필요합니다. 설정하지 않으면 해당 UI만 비활성화되고 기존 로컬 기능과 날씨는 그대로 동작합니다.

1. `.env.example`을 `.env.local`로 복사하고 공개 클라이언트 값을 채웁니다.
2. Supabase에서 익명 로그인을 활성화하고 Turnstile CAPTCHA를 연결합니다.
3. Supabase CLI로 `supabase/migrations`를 적용하고 `flight-watch`, `monitor-flights` 함수를 배포합니다.
4. Edge Function secrets에 다음 값을 등록합니다.

```text
AMADEUS_CLIENT_ID
AMADEUS_CLIENT_SECRET
VAPID_PUBLIC_KEY
VAPID_PRIVATE_KEY
VAPID_SUBJECT
CRON_SECRET
APP_ORIGIN
```

`APP_ORIGIN`에는 경로 없이 배포 origin만 넣습니다. 예: `https://사용자명.github.io`.

5. Supabase Vault에 `project_url`, `travelagent_cron_secret`을 저장한 뒤 `supabase/cron.sql.example`의 Cron을 실행합니다.

Cron은 15분마다 실행되지만 출발 24시간 전부터 5시간 전까지는 항공편별로 매시간만 조회합니다. 출발 5시간 전부터 도착까지는 15분마다 조회하며, 상태·예상 시각·터미널·게이트가 바뀐 경우에만 푸시합니다. API 비밀값과 VAPID 개인 키를 `VITE_` 환경 변수나 Git 저장소에 넣으면 안 됩니다.

iOS/iPadOS 푸시는 16.4 이상에서 홈 화면에 설치한 PWA만 지원합니다. 알림 권한은 사용자가 항공 일정의 버튼을 누른 순간에만 요청합니다.

## 로컬 데이터와 오프라인 범위

- 여행, 일정, 예약 정보, 좌표, 첨부 파일은 현재 브라우저 프로필의 IndexedDB에 저장됩니다. 서버 동기화나 계정 복구 기능은 없습니다.
- 서비스 워커는 같은 출처의 `/TravelAgent/` 앱 셸을 캐시하고 오프라인 탐색에 `index.html`을 사용합니다. 캐시된 앱과 IndexedDB 데이터는 오프라인에서도 열 수 있습니다.
- OpenStreetMap 타일, Nominatim 장소 검색, Google·카카오·네이버 길찾기와 Google Fonts는 외부 네트워크에 의존하며 오프라인 캐시 대상이 아닙니다.
- 브라우저 데이터 삭제, 비공개 브라우징 종료, 운영체제의 저장공간 정리로 로컬 데이터가 사라질 수 있습니다. 중요한 여행은 정기적으로 전체 백업을 내려받아 다른 위치에 보관하세요.

## 첨부, 저장량, 백업

- 첨부 형식은 PDF, JPEG, PNG, WebP이며 파일당 최대 크기는 15MB입니다.
- 전체 저장 가능 용량은 기기와 브라우저 정책에 따라 달라집니다. 사용량이 할당량의 80% 이상이거나 남은 할당량이 50MB 미만이면 앱이 저장공간 경고를 표시합니다.
- 더보기 메뉴의 `전체 백업`은 모든 여행을 ZIP으로 내려받습니다. ZIP 안의 각 여행 패키지는 입력한 암호로 암호화됩니다.
- 기기 교체, 브라우저 데이터 정리, 많은 문서 추가 전에는 백업 파일을 만들고 실제로 다시 가져올 수 있는지 확인하세요.

## 암호 공유와 복원 주의사항

- `.travelagent` 파일은 PBKDF2-SHA-256으로 키를 만들고 AES-256-GCM으로 암호화합니다. 첨부 체크섬과 manifest 검증으로 누락·손상을 확인합니다.
- 공유할 첨부의 기본값은 미선택입니다. 예약번호, 여권 등 개인정보가 든 문서는 필요한 것만 직접 선택하세요.
- 앱은 공유·백업 암호를 저장하지 않습니다. 암호를 잊으면 파일을 복구할 수 없으므로 파일과 다른 안전한 경로로 전달하고 보관하세요.
- 가져온 `.travelagent` 여행은 읽기 전용입니다. 수정하려면 여행 탭에서 `내 사본 만들기`를 사용하세요.
- 같은 원본의 더 최신 공유본을 가져오면 기존 여행 교체 여부를 묻습니다. 백업 ZIP 복원은 포함된 여행들을 로컬 IndexedDB에 저장하므로, 복원 전 현재 데이터도 별도로 백업하는 편이 안전합니다.

## 지도와 외부 통신

- 지도 타일은 OpenStreetMap에서 온라인으로 불러오며 지도에 `© OpenStreetMap 기여자` 출처를 표시합니다.
- 장소 검색 버튼을 눌렀을 때만 검색어가 Nominatim으로 전송됩니다. 요청 간 최소 1초 간격을 적용하고, 같은 검색어 결과는 실행 중 메모리에 7일간 캐시합니다.
- 지도 타일과 Nominatim 응답은 서비스 워커에 저장하지 않습니다. 오프라인에서는 저장된 좌표와 일정은 볼 수 있지만 새 지도 타일이나 검색 결과는 불러올 수 없습니다.
- 길찾기 버튼은 목적지 좌표와 이름을 Google, 카카오 또는 네이버 지도에 전달해 외부 페이지를 엽니다.

## 알려진 빌드 참고사항

- 빌드 시 `src/security.ts`가 정적 import와 동적 import 양쪽에서 사용되어 별도 청크로 분리되지 않는다는 Vite 경고가 나타날 수 있습니다.
- 최소화된 JavaScript 청크가 500kB를 넘는다는 Rollup 경고가 나타날 수 있습니다.
- 두 항목은 현재 알려진 비차단 경고이며 빌드는 정상 완료됩니다.
- `build.emptyOutDir`은 의도적으로 `false`입니다. OneDrive가 `dist`를 동기화하는 동안 Vite가 출력 디렉터리를 일괄 삭제하면 Node 프로세스가 빠르게 실패할 수 있어, 기존 산출물을 먼저 모두 지우지 않고 덮어쓰도록 설정했습니다.
