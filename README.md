# Xeneon Edge Widgets

CORSAIR **XENEON EDGE** 터치 디스플레이용 iCUE 위젯 모음이에요.
흰색·회색·민트 톤의 미러 글래스 디자인이고, 위젯마다 따로 받아서 쓸 수 있어요.

![롤 전적](docs/screenshots/lol.png)

## 위젯 목록 · 다운로드

🌐 **다운로드 페이지: https://slow-cosmos.github.io/xeneon-edge-widgets/**

각 위젯 이름을 누르면 최신 버전 `.icuewidget` 파일이 바로 받아져요.
**도우미 필요**로 표시된 위젯은 아래 [도우미 프로그램](#도우미-프로그램-helper)도 함께 받아야 해요.

| 위젯 | 크기 | 도우미 | 하는 일 |
|---|---|---|---|
| [롤 전적](../../releases/latest/download/lol-stats.icuewidget) | XL | 필요 | 티어·LP 링, 최근 20경기, 이번 시즌 플레이 시간과 챔피언별 시간. 아이콘을 누르면 전적 사이트 열기 |
| [플레이리스트 가사](../../releases/latest/download/playlist-lyrics.icuewidget) | XL | 필요 | 유튜브 뮤직(Pear Desktop) 재생 곡, 싱크 가사, 재생 목록, 아이팟 휠 컨트롤, 앨범 색 테마 |
| [시계·날짜](../../releases/latest/download/clock-and-date.icuewidget) | L | 선택 | 큰 시계(초 표시 토글), 눌러서 여는 달력, 음악에 맞춰 숫자에 앨범 색이 흐르는 효과 |
| [스팀 플레이 시간](../../releases/latest/download/steam-playtime.icuewidget) | M | 필요 | 총·최근 2주 플레이 시간, 많이 한 게임 순위 |
| [닌텐도 플레이 시간](../../releases/latest/download/nintendo-playtime.icuewidget) | M | 필요 | 닌텐도 스위치·스위치 2 플레이 기록 (총·최근 7일) |
| [스팀 찜 목록 할인](../../releases/latest/download/steam-wishlist-sales.icuewidget) | M | 필요 | 찜한 게임 중 할인 중인 게임, 할인율·남은 기간. 누르면 스팀 상점 열기 |
| [바로가기 덱](../../releases/latest/download/quick-deck.icuewidget) | M | 필요 | 12칸 바로가기 + 볼륨·미디어, 할 일 목록, 마우스·키보드·헤드셋 배터리 (3페이지) |
| [도우미 프로그램](../../releases/latest/download/xeneon-edge-helper.zip) | – | – | 위젯에 데이터를 전달하는 PC 프로그램 (Node.js) |

> 다운로드 링크가 열리지 않으면 [Releases](../../releases) 페이지에서 받으세요.

![플레이리스트 가사](docs/screenshots/lyrics.png)

<p>
  <img src="docs/screenshots/clock.png" width="66%" />
  <img src="docs/screenshots/deck.png" width="32%" />
</p>
<p>
  <img src="docs/screenshots/steam.png" width="32%" />
  <img src="docs/screenshots/nintendo.png" width="32%" />
  <img src="docs/screenshots/wishlist.png" width="32%" />
</p>
<p>
  <img src="docs/screenshots/deck-todo.png" width="32%" />
  <img src="docs/screenshots/deck-battery.png" width="32%" />
</p>

---

## 설치

### 0. 준비물
- **iCUE 5.47 이상** · **XENEON EDGE**
- **Node.js LTS** — https://nodejs.org (도우미 실행에 필요)

### 1. 위젯 넣기
1. 위 표에서 원하는 위젯의 `.icuewidget` 파일을 받아요.
2. iCUE → 위젯 화면 → 위젯 목록 위의 **+** → 받은 파일 선택.
3. 권한 창(`localhost:8765` 등)이 뜨면 **허용**.
4. 표의 크기(XL / L / M)에 맞춰 배치해요.

### 2. 도우미 프로그램 (helper)
스팀·롤·닌텐도 같은 외부 서비스는 위젯(브라우저)이 직접 부를 수 없어서, PC 안에서 대신 불러 주는 작은 프로그램이 필요해요. 모든 키와 기록은 **내 PC 안에만** 저장돼요.

1. [xeneon-edge-helper.zip](../../releases/latest/download/xeneon-edge-helper.zip)을 받아 원하는 곳에 압축을 풀어요.
2. `helper\start-helper.bat`을 한 번 실행하면 `helper\config.json`이 만들어져요. 메모장으로 열어 키를 넣어요(아래 [설정](#설정-configjson)).
3. 잘 되면 `helper\install-autostart.bat` 실행 → 윈도우를 켤 때마다 백그라운드에서 자동 실행돼요.
4. 설정을 바꾼 뒤에는 `restart-helper.bat`.

## 설정 (config.json)

```json
"steam": { "apiKey": "STEAM_API_키", "steamId": "SteamID64_17자리" },
"riot":  { "apiKey": "RGAPI-…", "gameName": "닉네임", "tagLine": "KR1", "seasonStart": "2026-01-08" }
```

| 항목 | 받는 곳 |
|---|---|
| Steam API 키 | https://steamcommunity.com/dev/apikey (도메인은 `localhost` 아무거나) |
| SteamID64 | 스팀 프로필 주소의 17자리 숫자. 프로필 → 개인정보 설정에서 **게임 세부 정보 공개** 필요 |
| Riot API 키 | https://developer.riotgames.com — 개발용 키는 24시간마다 만료. 오래 쓰려면 Personal API Key 신청 |
| `seasonStart` | "이번 시즌" 플레이 시간을 세는 시작 날짜 |
| `riot.profileUrl` *(선택)* | 롤 아이콘을 눌렀을 때 열 주소. 없으면 deeplol 전적 페이지 |

### 위젯별 추가 준비
- **플레이리스트 가사** — [Pear Desktop](https://github.com/pear-devs/pear-desktop)(구 th-ch/youtube-music) 설치 → 메뉴 *Plugins → API Server* 켜기(포트 26538). 처음 연결할 때 승인 창에서 허용. 가사는 LRCLIB → NetEase 순서로 찾아요.
- **닌텐도 플레이 시간** — `helper\nintendo-login.bat` 실행 → 열린 닌텐도 로그인 페이지에서 로그인 → **"이 사람으로 선택"** 버튼 위에서 오른쪽 클릭 → *링크 주소 복사* → 같이 열린 메모장에 붙여넣고 저장. 기록은 닌텐도 서버 기준이라 최대 하루 늦고, 본체에 표시되는 시간과 다를 수 있어요.
  > ⚠️ 공식 API가 없어 Nintendo Store 앱의 비공식 통로를 써요. 이용약관상 계정 제재 가능성이 아주 없진 않아요.
- **스팀 찜 목록 할인** — 스팀 설정만 있으면 돼요(한국 스토어 원화 가격).
- **시계 · 음악 색깔 파동** — 도우미가 켜져 있으면 PC 소리 크기에 반응해요. 유튜브 뮤직 재생 중이면 앨범 색을 써요. 도우미가 없어도 시계·달력은 그대로 동작해요.
- **바로가기 덱**
  - 버튼은 `helper\deck.json`에서 바꿔요(처음 실행 시 `deck.default.json`이 복사돼요). 동작 종류: `url` · `uri` · `folder` · `app` · `keys` · `desktop` · `audioSwitch` · `micMute` · `mute` · `wifi` · `hueLights`.
  - 휴 조명: `helper\hue-pair.bat` 실행 → 휴 브리지 가운데 버튼 누르기(한 번만).
  - 배터리: 로지텍 기기는 **G HUB가 켜져 있어야** 해요. 블루투스 기기는 윈도우에서 읽어요(2.4G 동글 연결은 기기에 따라 안 될 수 있어요).
  - 할 일 목록은 `helper\todo.json`에 저장돼요.

## iCUE 위젯 설정

| 위젯 | 설정 |
|---|---|
| 플레이리스트 가사 | 색상 모드(기본 민트 / 노래에 맞춤), 아이팟 느낌 가운데 버튼, 가사 싱크 |
| 롤 전적 | 새로고침 간격, 티어 이미지 크기·위치 |
| 시계·날짜 | 24시간 표시, 음악 색깔 파동, 배경 그라데이션 |
| 스팀 · 닌텐도 · 찜 목록 | 새로고침 간격, 배경 그라데이션 |
| 바로가기 덱 | 아이콘 크기, 페이지 켜기/끄기(바로가기·할 일·배터리), 배경 그라데이션 |

## 직접 패키징하기

소스를 고친 뒤 직접 `.icuewidget`을 만들려면 Node.js 설치 후:

```
package-widgets.bat        ← 위젯 7개 한 번에
package-lol.bat 등          ← 하나만
```

Corsair 공식 도구 [`icuewidget-cli`](https://docs.elgato.com/icue/widgets)를 자동으로 받아서 `widgets\` 폴더에 만들어요.
저장소에 `v*` 태그를 올리면 GitHub Actions가 위젯 7개와 도우미 zip을 만들어 Release에 올려요.

## 폴더 구조

```
widgets/            위젯 원본 (index.html · manifest.json · translation.json · resources/)
helper/             도우미 프로그램 (Node.js, 외부 패키지 없음)
  server.js           localhost:8765 에서 데이터 제공
  config.example.json 설정 예시 → 첫 실행 때 config.json 으로 복사
  deck.default.json   바로가기 기본 버튼 → 첫 실행 때 deck.json 으로 복사
  *.cs                Windows 기능(오디오·키 입력·배터리·소리 크기)용 C# — PowerShell 이 컴파일
  nintendo-login.*    닌텐도 계정 연결
  hue-pair.*          휴 브리지 연결
package-*.bat       위젯 패키징
restart-helper.bat  도우미 재시작 + 자동 실행 등록
```

## 문제 해결

| 증상 | 해결 |
|---|---|
| "도우미 프로그램이 꺼져 있어요" | `helper\start-helper.bat` 실행. 자동 실행을 등록했다면 재부팅 |
| 롤: "API 키가 만료됐거나…" | 개발용 키는 24시간 만료. 새 키를 넣고 `restart-helper.bat` |
| 스팀: "게임 목록이 비공개예요" | 스팀 개인정보 설정에서 게임 세부 정보 공개 |
| 닌텐도: "로그인이 만료됐어요" | `nintendo-login.bat` 다시 실행 |
| 가사: "앱이 꺼져 있어요" | Pear Desktop 실행 + API Server 플러그인 켜기 |
| 위젯 페이지가 안 넘어가요 | 위젯 위에서는 iCUE 페이지 넘김 대신 위젯 안의 동작이 우선돼요. 빈 곳에서 넘기세요 |

## 개인정보

- API 키, 닌텐도·휴 로그인 정보, 할 일 목록은 모두 `helper\` 폴더 안의 파일(`config.json`, `todo.json` 등)에만 저장되고 외부로 보내지 않아요.
- 이 파일들은 `.gitignore`에 들어 있어서 저장소에 올라가지 않아요.

## 라이선스

[MIT](LICENSE). Riot Games, Valve(Steam), Nintendo, Philips Hue, Logitech, CORSAIR 등 각 상표는 해당 회사의 것이며, 이 프로젝트는 그 회사들과 관련이 없어요.
