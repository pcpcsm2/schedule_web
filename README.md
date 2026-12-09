# schedule_web

폰에서 혼자 쓰는 달력 앱.

- **달력**: 날짜마다 일정(시간·제목·메모, 달력에 제목 표시), 체크리스트, 수입·지출(항목별), 메모. 맨 위에 이번 달 쓴 돈(누르면 항목별 합계), 아래에 마크다운 메모장
- **공부 / 취업**: 폴더를 만들고 그 안에 글(마크다운: 표·굵게·목록, .md로 저장·불러오기)을 쓰거나 파일(PDF 등)을 올림

- 기록은 Supabase(무료 DB)에 저장되고 폰·PC가 자동으로 맞춰진다. 이 저장소에는 올라오지 않는다.
  - 로그인한 본인 것만 읽고 쓸 수 있게 막아 둠 (`supabase_setup.sql`)
  - 기기에도 사본을 둬서(글은 localStorage, 파일은 IndexedDB) 인터넷이 없어도 쓰고, 연결되면 올라간다.
  - 폰과 PC에서 같은 기록을 고치면 더 나중에 고친 쪽이 남는다.
- GitHub Pages로 앱 파일만 배포한다. 폰 크롬에서 열고 "홈 화면에 추가"하면 오프라인에서도 동작한다.
- 백업: 달력 탭 맨 아래 "백업 내보내기"로 JSON 파일 하나(글 + 파일 포함)를 받아 보관한다. "백업 불러오기"는 지금 기록에 합친다.

## 파일

| 파일 | 내용 |
|---|---|
| `index.html` | 앱 전체 (화면, 동작) |
| `manifest.webmanifest` | 홈 화면 앱 설정 (이름, 아이콘) |
| `sw.js` | 오프라인용 캐시 |
| `supabase.js` | Supabase 연결 라이브러리 (@supabase/supabase-js 2.120.0, 오프라인용으로 저장소에 포함) |
| `marked.js`, `purify.js` | 글을 마크다운으로 보여주는 라이브러리 (marked 18.4.1, DOMPurify 3.5.1) |
| `pdfjs/` | PDF를 앱 안에서 보여주는 라이브러리 (pdfjs-dist 6.5.438, 한글 PDF용 cmaps 포함, Apache-2.0) |
| `supabase_setup.sql` | Supabase 표·파일 저장소·접근 권한 설정 |
| `icon-192.png`, `icon-512.png` | 앱 아이콘 |

## 수정할 때

`index.html`을 고쳐서 올릴 때 버전 숫자 세 곳을 같이 올린다: `index.html`의 `APP_VERSION`, `version.txt`, `sw.js`의 `CACHE`. 앱이 열려 있으면 "새 버전이 있어요" 알림이 뜨고, 누르면 새로 고침된다.
