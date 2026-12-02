# 7080 기타동호회 이달의 연주곡

## 내 PC에서 실행

Python 3.10 이상이면 패키지 설치 없이 실행할 수 있습니다. PowerShell에서 이 폴더로 이동한 뒤 아래 명령을 실행하고 브라우저에서 `http://127.0.0.1:8000`을 여세요.

```powershell
$adminSecret = Read-Host "관리자 비밀번호" -AsSecureString
$env:ROULETTE_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $adminSecret).Password
Remove-Variable adminSecret
python server.py
```

관리자 화면에서 실제 곡 여섯 개와 유튜브 영상 주소를 저장합니다. 처음 접속하면 예시 곡과 검색 링크가 표시됩니다. 실제 운영 전에 곡을 등록하고, 시연에 사용한 DB와 별도의 운영 DB를 지정하세요. 한국 시간 기준으로 새 달이 시작되면 새 곡 목록을 등록할 수 있습니다. 이전 추첨 결과는 전체 회원 이력에서 월별로 조회할 수 있습니다.

추첨 기록은 SQLite에 보관합니다. 닉네임은 동호회에서 합의한 표기를 사용합니다. 같은 닉네임을 입력한 사람은 같은 회원으로 처리되며, 전체 이력은 링크를 아는 방문자가 볼 수 있습니다.

## GitHub Pages에서 서버 없이 실행

`config.js`의 `ROULETTE_API`를 빈 문자열로 두고 `index.html`, `style.css`, `app.js`, `config.js`를 GitHub에 게시합니다. 닉네임과 개인 추첨 순서는 사용한 브라우저에 저장됩니다. 운영자는 `config.js`의 `ROULETTE_MONTHLY_SONGS`에 `2027-01`처럼 월별로 여섯 곡과 영상 링크를 등록하고 해당 파일을 GitHub에 다시 올립니다. 다음 달 곡도 미리 입력할 수 있습니다.

## GitHub Pages + Firebase로 관리자 편집과 공용 이력 사용

1. Firebase 프로젝트를 만들고 웹 앱을 추가합니다. Authentication의 **이메일/비밀번호**와 **익명** 제공업체를 사용 설정하고, 필요한 경우 **승인된 도메인**에 `gnote-7080.github.io`를 추가합니다.
2. Authentication의 **Users**에서 관리용 이메일과 비밀번호로 계정을 만들고 **UID**를 복사합니다. 관리자 화면에서는 비밀번호만 입력합니다. 이메일은 공개 웹 설정에 들어가므로 관리 전용 주소를 사용하고, 비밀번호는 설정 파일에 넣지 않습니다.
3. Cloud Firestore Standard 데이터베이스를 만들고 **Rules** 탭에 `firestore.rules`를 게시합니다. **Data** 탭에서 `admins` 컬렉션에 관리자 UID를 문서 ID로 사용하는 문서를 만들고 `enabled` 필드를 `true`로 추가합니다. 권한을 회수하려면 해당 문서를 삭제합니다. 공용 비밀번호를 인계할 때는 Authentication에서 비밀번호를 재설정하거나 새 관리용 계정과 UID 문서로 교체합니다.
4. `config.js`에 Firebase 웹 앱 설정 객체를 `ROULETTE_FIREBASE`로, 관리용 이메일을 `ROULETTE_ADMIN_EMAIL`로 설정합니다. 저장소 최상위에 `index.html`, `style.css`, `app.js`, `config.js`, `firebase-backend.js`를 올립니다.
5. 룰렛의 **관리자** 화면에서 대상 월과 6곡을 등록합니다. 회원 추첨 후 다른 브라우저에서 **전체 회원 이력**을 열어 확인합니다.

공개 이력에는 닉네임과 선곡 결과가 표시됩니다. 같은 닉네임의 추첨을 이어가려면 해당 월 최초 추첨에 사용한 브라우저를 사용합니다. 기존 브라우저 전용 이력과 SQLite 이력은 Firebase에 자동으로 옮겨지지 않습니다.

## GitHub Pages에서 Python 저장 서버와 함께 실행

이 구성에서는 룰렛 주소를 아는 누구나 **전체 회원 이력**에서 조회 월을 골라 모든 회원의 닉네임과 추첨 순서를 볼 수 있습니다. 이력 화면을 열어 두면 15초마다 새 기록을 확인합니다. 관리자 비밀번호는 곡 목록을 수정할 때 사용합니다.

1. GitHub에서 `gnote-7080` 아래 `7080_roulette` 저장소를 사용합니다.
2. 영구 디스크를 사용하는 HTTPS 호스트에서 `server.py`와 정적 파일 네 개를 배치합니다. `ROULETTE_DB`는 영구 디스크의 SQLite 경로, `ROULETTE_ADMIN_PASSWORD`는 관리자 비밀번호, `ROULETTE_ALLOWED_ORIGIN`은 `https://gnote-7080.github.io`로 설정합니다. 프록시 연결에 필요한 경우 `ROULETTE_HOST`를 지정합니다.
3. `config.js`의 `ROULETTE_API`에 API 서버의 HTTPS 주소를 넣습니다. `index.html`, `style.css`, `app.js`, `config.js`를 저장소의 게시 경로에 올립니다.
4. 저장소의 **Settings → Pages**에서 브랜치와 게시 폴더를 선택합니다. 게시 주소는 `https://gnote-7080.github.io/7080_roulette/`입니다.
5. API 주소의 `/api/state`에서 곡 목록 JSON이 나오고, GitHub Pages에서 추첨 후 새로고침해도 이력이 표시되는지 확인합니다.
