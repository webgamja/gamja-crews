# gamja-crews

Crews for [Gamja](https://github.com/webgamja/gamja) — instructions you can add to your crew tab and keep up to date.
감자 크루탭에 추가하고 최신으로 유지할 수 있는 크루 지침 모음이에요. 감자 크루 스토어의 원본 저장소예요.

## 구조 / Layout

```
crews/<id>/crew.json   이름·소개·아이콘·예시·분류·제작자·최신 버전
crews/<id>/<n.n.n>.md  버전별 지침 (옛 버전도 지우지 않아요)
categories.json        크루 탭의 분류 (회사·가게·개인…)
bundles.json           한 번에 추가하는 크루 묶음 (사장님·창업자…)
publishers/<handle>.json  제작자 (이름, GitHub 계정)
OFFICIAL-PUBLISHERS.json  공식 제작자 목록 (지금은 gamja) — 관리자만 고쳐요
OFFICIAL.json          🌱 감자 배지를 받은(직접 시험한) 크루 목록 — 관리자만 고쳐요
REVOKED.json           (있으면) 회수한 크루·버전 — 관리자만 고쳐요
index.json             자동 생성 (v1, 옛 감자알용, 🌱 크루만) — 손으로 고치지 마세요
v2/catalog.json        자동 생성 (v2, 크루 스토어 목록) — 손으로 고치지 마세요
v2/keys.json           발행 서명을 확인하는 공개키 (현재·다음) — 관리자만 고쳐요
v2/release/            발행된 서명본 (catalog.json + .sig) — 발행 작업만 만들어요
tools/build-index.js   검사 + index.json·v2/catalog.json 생성
```

감자는 목록만 읽어서 새 크루·새 버전이 있는지 확인하고, 사용자가 추가·업데이트를 누를 때만 지침 파일을 받아요. 받은 파일은 목록의 해시와 같아야 적용돼요.
`v2/catalog.json`은 검토용 초안(서명 없음)이에요. 관리자가 **release-catalog** 작업을 실행하고 승인자가 승인하면, 초안에 발행 번호(seq)·원본 커밋을 붙이고 Ed25519로 서명한 `v2/release/catalog.json`과 `.sig`가 만들어져요. 감자알은 앱에 들어 있는 공개키로 서명이 확인된 발행본만 써요. 발행 번호는 서명이 확인된 이전 발행본에서만 이어지고, 첫 발행은 `first`를 켜야 해요.

## 등급 / Trust levels

- **🌱 공식**: 감자 팀이 직접 시험하고 올린 크루. `OFFICIAL.json`에 있어요.
- **감자 크루**: 공식 제작자(`OFFICIAL-PUBLISHERS.json`)가 만든 크루. 카탈로그의 `tier`가 `official`이에요. 🌱은 이 중 `OFFICIAL.json`에 있는 크루만 받아요.
- **검토된 크루**: 다른 제작자가 올리고 감자 팀이 읽어 본 뒤 합친 크루(`tier: reviewed`). 추가하기 전에 "다른 제작자가 만든 크루"라는 안내와 지침 미리보기가 나와요.

## 크루 올리기 / Contributing

1. `publishers/<handle>.json`에 제작자를 등록해요 (`handle`은 영문 소문자·숫자·`-` 3~20자, `name: {ko}`, `github`). 제작자 등록은 관리자가 승인해요.
2. `crews/<handle>-<이름>/` 폴더에 `crew.json`과 `<버전>.md`를 만들어요. 감자 팀이 아닌 제작자의 크루 이름은 `<handle>-`로 시작해야 해요. `crew.json`의 `publisher`(필수)에 handle을 적어요.
3. `node tools/build-index.js` 로 검사하고 생성 파일을 새로 만들어요.
4. PR을 열고, 커밋에 서명(`git commit -s`, DCO)을 붙여요. 관리자가 지침을 읽어 본 뒤 합쳐요. 새 버전도 매번 검토해요.

지침은 64KB 이하의 UTF-8 글이어야 하고, 라이선스는 Apache-2.0이에요. 사용자 파일을 지우거나 비밀 정보를 보내라는 식의 지시, 다른 크루·감자·사이트인 척하는 내용, 광고·결제 유도는 받지 않아요. 새 버전은 n.n.n 모양(예: `1.2.0`)의 새 파일(`<새버전>.md`)로 올리고 `crew.json`의 `latest`를 바꿔요.

## 라이선스 / License

Apache-2.0
