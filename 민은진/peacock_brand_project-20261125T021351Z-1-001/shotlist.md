# PEACOCK_01 × 약령시 — 화장품 가게 입장 샷 리스트 v2

상태: **신규 제안 초안 (승인 전)**. 2026-11-25 작성.
표기: **[확정]** 원본 규격·기존 파일 값, **[제안]** 이 문서에서 새로 정한 값(승인 필요), **[미확정]** 자료 없음.

## 1. 프로젝트 개요

- 주제: PEACOCK_01이 대구 약령시 골목을 걸어가 화장품 가게에 들어간다.
- 구성: 골목 진입(훅) → 캐릭터 등장·걷기 → 가게 입장 → 가게 안 마무리 → 엔드카드
- 전체 길이: 30초 (900프레임) / 9:16 / 1080×1920 / 30fps / SDR Rec.709 / H.264 MP4
- 프레임 표기: 0부터 시작하며 종료 프레임을 포함한다. Blender 프리비즈의 1–150은 이 문서의 S1 0–149와 같은 구간이다.
- 캐릭터 외형 최우선: `brand/character/fixed.md`, `brand/character/reference/PEACOCK_01_REF_ORIGINAL.png` (1254×1254)
- 비주얼: `brand/visual/visual_rules.md` (제안값, 승인 필요)
- 기존 기획과의 관계: `storyboard_v1.md`·`teaser_plan.md`(15초 원본 스틸 티저)와 별개다. 이 30초판은 사용자 요청에 따른 신규 콘셉트이며, `visual_rules.md`의 15초 규격과 다른 추가 버전이므로 G2 승인이 필요하다.

### 이 콘셉트에서 새로 승인받아야 하는 것

1. **걷기 동작**: `fixed.md` §7의 포즈 목록(제품 소개, 날개 들기, 인사, 정면 스탠딩)에 걷기가 없다. 신규 포즈로 승인이 필요하다.
2. **보이는 방향**: 승인 전에는 후면·측면 신규 생성을 피해야 한다(`fixed.md` §12). 그래서 모든 캐릭터 컷은 **캐릭터가 카메라 쪽으로 다가오는 구도**로 짰다. 등이 보이는 "가게로 들어가는 뒷모습"은 쓰지 않는다.
   - 원본 포즈는 몸이 화면 왼쪽 앞을 향하고 꼬리가 화면 오른쪽으로 펼쳐져 있다. 걷는 방향도 화면 왼쪽 앞 대각선으로 맞춰 새 각도를 최소화한다.
3. **꼬리**: 걷는 동안에도 펼친 상태를 유지하고 약하게 흔들리는 정도만 허용한다. 접기와 끌기는 금지다(`fixed.md` §5.1).
4. **장소·가게**: 약령시는 실존 장소다. 가게는 가상 연출이며 실존 상점을 재현하거나 이름을 쓰지 않는다. 장소 표현과 이용 조건은 [미확정]이다.
5. **상품 없음**: `data/products_vision.csv`에 VERIFIED·APPROVED 행이 없다.
   - 가게 진열대에는 라벨·글자·로고가 없는 무지 용기만 흐리게 둔다.
   - 특정 상품·효능·성분은 넣지 않는다. 약재와 화장품 효능을 연결하는 문구나 연출(예: 한방 성분)도 금지한다.

## 2. 전체 타임라인

| ID | 시간(종료 제외) | 길이 | 프레임 | 장면 | 제작 도구 [제안] |
|---|---|---:|---|---|---|
| S1 | 00:00–00:05 | 5초 | 0–149 | 약령시 골목 진입 (캐릭터 없음) | Blender 프리비즈 → Kling |
| S2 | 00:05–00:11 | 6초 | 150–329 | 골목 안쪽에서 PEACOCK_01이 걸어 나옴 | Kling 이미지→영상 |
| S3 | 00:11–00:17 | 6초 | 330–509 | 가게 안에서 본 입구, 캐릭터가 문턱을 넘음 | Kling 이미지→영상 |
| S4 | 00:17–00:25 | 8초 | 510–749 | 가게 안, 걸음을 멈추고 원본 포즈로 정지 | Kling 이미지→영상 |
| S5 | 00:25–00:30 | 5초 | 750–899 | 엔드카드 | Remotion |
| 합계 | 00:00–00:30 | 30초 | 900프레임 | | |

## 3. 장면별 제작 명세

### S1 — 약령시 골목 진입 (Hook)

- 시간 / 프레임: 0–5초 / 0–149
- 화면: 전통 약재 상점이 늘어선 골목으로 카메라가 들어간다. 캐릭터는 아직 나오지 않는다.
- 샷 크기: 와이드 establishing shot
- 카메라 [확정, 프리비즈 값]: `video/previs/s1.blend`의 `CAM_S1`
  - 눈높이 1.6m, 35mm, 골목 중심선을 따라 직선 이동
  - (0, −2, 1.6) → (0, 6, 1.6), Bezier 가감속
  - 골목 폭 4m, 길이 20m, 좌우 2층 건물 6동
- 참조 영상: `video/previs/s1_previs.mp4`
  - 태양광(`Sun_Key`)을 추가한 v2 테스트 렌더다. 540×960, 150프레임, 5.000초를 ffprobe로 확인했고 검수 전이다.
  - 이전판은 `s1_previs_v1_ambient.mp4`다.
- 프리비즈의 알려진 문제(`video/previs/prompts.md` §6): 바닥이 대부분 그늘이고 간판이 잘 보이지 않는다. 시작 프레임에 골목 입구의 건물 전면이 화면에 들어오지 않는다.
- 공간·조명: 전통 목재 상점, 따뜻한 오후 자연광, 차분한 흙빛 계열.
- 가게 위치 [제안]: 오른쪽 두 번째 건물 `Bld_R2`(y 6.75–13.25m)를 화장품 가게로 정한다. S1 마지막 프레임 화면 오른쪽에 입구가 보이게 한다. 프리비즈를 고쳐야 하는지는 확인이 필요하다.
- 금지: 건물 왜곡, 급격한 회전, 카메라 흔들림, 읽을 수 있는 생성 글자, 실존 상호
- 출력: `video/scenes/s1_kling_v1.mp4`

### S2 — PEACOCK_01 등장·걷기

- 시간 / 프레임: 5–11초 / 150–329
- 화면: 골목 안쪽에서 PEACOCK_01이 카메라 쪽으로 천천히 우아하게 걸어 나온다. 걸음은 4–6보이며 짧은 황금색 발로 작게 딛는다 [제안].
- 샷 크기: 풀샷. 머리깃·꼬리·발이 잘리지 않아야 한다.
- 카메라 [제안]: 캐릭터와 같은 속도로 뒤로 물러나는 리딩 달리. 높이는 캐릭터 가슴 높이로 한다. 캐릭터 실제 키가 [미확정]이므로 키가 정해지면 카메라 높이도 정한다. 회전은 없다.
- 방향: 캐릭터 정면에서 원본과 같은 화면 왼쪽 앞 대각선 방향. 측면·후면은 금지다.
- 시작 프레임: 원본 PNG를 골목 배경 위에 합성한 키프레임 `video/keyframes/PEACOCK_01_S2_start_v001.png` [제안, 미제작]
  - 원본 배경이 흰색이라 누끼(알파)가 필요하다. 투명 마스터는 없다.
- 프롬프트 구성: `fixed.md` §8.1 고정 프롬프트 + 아래 장면 변수
  > Walking slowly and elegantly toward the camera along a narrow traditional Korean herbal-market alley, small steps on short golden feet, tail stays fully spread and attached behind the lower torso with only gentle sway, camera tracking backward at the same pace, warm afternoon light. Background only: wooden storefronts, no readable text.
  - §8.1의 "neutral soft lighting, clean neutral background"는 이 컷에서 장면 조명·배경으로 바꾼다. 마케팅 컷이라 색조명이 허용된다(`fixed.md` §7).
- 네거티브: `fixed.md` §8.3 전체 + `folded tail, dragging tail, side view, back view, long legs, stride with human legs`
- 조명 주의: 따뜻한 오후 빛이 자주색 몸통(C01)을 갈색·주황으로 바꾸면 안 된다(`visual_rules.md`).
- 주변음: 은은한 골목 환경음, 가벼운 발소리
- 출력: `video/scenes/s2_kling_v1.mp4`

### S3 — 가게 입장

- 시간 / 프레임: 11–17초 / 330–509
- 화면: 가게 안쪽에서 입구를 바라본다. 골목 쪽에서 입구를 향해 서 있던 PEACOCK_01이 문으로 다가와 문턱을 넘어 들어온다.
- 연결: S2와 S3 사이에서 방향을 트는 장면은 컷으로 생략한다. 그래서 측면이 나오지 않는다.
- 샷 크기: 풀샷 → 미디엄 풀샷 (캐릭터가 다가오며 커짐). 끝까지 머리깃과 발이 잘리지 않아야 한다.
- 카메라 [제안]: 고정 또는 아주 느린 후퇴
- 문 [제안]: 열린 미닫이 문, 또는 날개로 가볍게 미는 문. 사람 손은 만들지 않는다(`fixed.md` §7).
- 시작 프레임: 원본 PNG를 가게 입구 배경에 합성한 키프레임 [제안, 미제작]
- 장면 변수:
  > Viewed from inside a small elegant cosmetics boutique toward its open wooden doorway on a traditional herbal-market alley; the character walks toward the camera and steps over the threshold, tail fully spread, gentle warm interior light mixed with afternoon daylight. Unlabeled blank bottles on shelves, no text, no logos.
- 네거티브: S2와 동일 + `door passing through body, tail clipping through door frame`
- QA 포인트: 펼친 꼬리 폭이 문틀보다 넓으면 꼬리가 문을 뚫고 지나가는 오류가 생기기 쉽다. 입구를 넓게 설정한다 [제안].
- 주변음: 문 소리 또는 작은 풍경 소리
- 출력: `video/scenes/s3_kling_v1.mp4`

### S4 — 가게 안 마무리

- 시간 / 프레임: 17–25초 / 510–749
- 화면: 가게 안으로 몇 걸음 들어와 멈춘다. 원본과 같은 포즈와 기본 표정 `EXP_00`으로 정착하고, 진열대의 은은한 빛이 장신구에 반사된다.
- 끝 프레임: 원본 포즈와 일치해야 한다. 걷기 컷에서 생긴 외형 변화를 원본 기준으로 되돌리는 역할을 한다.
- 샷 크기: 풀샷. 진열대는 얕은 심도로 흐리게 처리한다.
- 카메라 [제안]: 느린 푸시인 1회
- 시작·끝 프레임: 끝 프레임으로 원본 PNG를 가게 내부에 합성한 이미지를 쓴다. 도구가 처음·끝 프레임 지정을 지원하는지는 [미확정]이다.
- 카피 (후반 합성): "특별한 아름다움의 시작" (`teaser_plan.md` 제안 카피)
- 장면 변수:
  > Inside a softly lit cosmetics boutique, the character takes a few final steps, stops and settles into the canonical reference pose with an elegant smile; soft reflections glint on the jewelry; shelves of unlabeled blank bottles softly out of focus; slow camera push-in.
- 네거티브: `fixed.md` §8.3 전체
- 주변음: 실내 앰비언트, 짧은 보석 반사 효과음
- 출력: `video/scenes/s4_kling_v1.mp4`

### S5 — 엔드카드 (CTA)

- 시간 / 프레임: 25–30초 / 750–899
- 화면: 딥 플럼 `#240923` 배경, 얇은 금색 `#EBA22F` 장식선, "COMING SOON"
- 카피: "COMING SOON"은 실제 론칭 예정이 확인된 뒤에만 공개한다(`teaser_plan.md`). 브랜드명·로고·날짜·URL은 넣지 않는다.
- 모션 [제안]: 장식선 그리기(750–775) → 텍스트 페이드 인(770–800) → 유지 → BGM 페이드 아웃
- 도구: Remotion. 생성형 영상 호출은 없다.
- 출력: 최종 Remotion Composition의 S5 시퀀스

## 4. 제작 및 검수 규칙

- 생성형 영상에는 글자·로고·숫자·상호를 넣지 않는다. 카피는 Remotion에서 합성한다.
  - 폰트 [제안]: Noto Serif KR SemiBold 76–100px, Noto Sans KR Medium
  - 안전영역: x 108–972, y 220–1530
- 모든 캐릭터 컷(S2–S4)에는 원본 PNG를 레퍼런스로 넣는다. 모델명·버전·seed·설정·프롬프트를 기록한다(`fixed.md` §9).
- 생성 횟수: 4컷(S1–S4), 컷마다 최초 1회 + 재시도 최대 1회로 총 최대 8회. 실제 크레딧을 확인하고 승인받은 뒤 생성한다.
- 길이: 모델 지원 길이가 목표(5/6/6/8초)와 다르면 길게 생성해 트리밍한다. 트리밍 후 최종 900프레임과 각 컷의 프레임 범위를 다시 검증한다.
- 캐릭터 검수 (매 컷, 프레임 단위, `fixed.md` §10):
  - 머리깃 3개와 비대칭 배치
  - 티아라·귀걸이 2·목걸이·어깨 장식 2·발목 장식 2
  - 자주색 몸통·크림 얼굴 패치·분홍 볼
  - 꼬리의 연결 위치와 펼침 상태
  - 발 2개, 사람 손·긴 다리 없음
  - 걷는 중 장신구가 늘어나거나 위치가 바뀌지 않음
- 핵심 외형이 하나라도 어긋나면 FAIL로 보고 재생성 또는 컷 재설계를 한다. 실제 결과물을 검수하기 전에는 승인으로 표시하지 않는다.
- 오디오: 음성 없이도 이해되게 만든다. 내레이션은 없다 [제안]. 음원 상업 이용권은 [미확정]이다.

## 5. 승인 게이트 (`teaser_plan.md` 준용)

| 단계 | 이 샷 리스트에서 승인할 것 |
|---|---|
| G1 | 걷기 신규 포즈, 정면 대각선 방향 제한, 30초 추가 버전, 조명 색 |
| G2 | 약령시 × 화장품 가게 콘셉트, 카피, COMING SOON 공개 여부, 장소 표현 |
| G3 | S2–S4 시작·끝 키프레임과 생성 결과의 프레임별 외형 일관성 |
| G4 | 900프레임 규격, 음원·폰트·원본·생성 도구 권리 |

## 6. 현재 상태

| 항목 | 상태 |
|---|---|
| S1 Blender 프리비즈 | `s1.blend`와 v2 테스트 렌더 `s1_previs.mp4` 존재. 검수 전 |
| 화장품 가게 위치·내부 | 미설계. 프리비즈에 없음 |
| S2–S4 시작·끝 키프레임 | 미제작. 원본 누끼(알파) 필요 |
| S1–S4 Kling 영상 | 미생성 (`video/scenes/` 없음) |
| S5 Remotion | 미제작 |
| 캐릭터 실제 키(골목 대비 크기) | [미확정] |
| 브랜드명·로고·공개일·URL·상품 | 없음. 화면에 넣지 않음 |

검증: 5 + 6 + 6 + 8 + 5 = 30초 / 150 + 180 + 180 + 240 + 150 = 900프레임. 경계 0·150·330·510·750·900, 중복·누락 없음.

## 7. 변경 기록

- v0·v1: 볼트 × 약령시 K-웰니스 실습판. 2026-11-25 11:58에 휴지통으로 이동된 상태다(`~/.Trash/shotlist.md`, `~/.Trash/shotlist_v0.md`).
- v2 (2026-11-25): 사용자 요청으로 PEACOCK_01이 약령시 골목을 걸어 화장품 가게에 들어가는 30초 구성으로 새로 작성했다.
  - S1은 기존 골목 프리비즈를 그대로 쓴다.
  - 볼트, 약재 서랍, 한방차 장면과 약령시 내레이션은 삭제했다.
