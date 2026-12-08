# PEACOCK_01 | 스토리보드 v2
상태: **v2 승인 (2026-11-25, 사용자: "v2 승인")** — 장면 구성, 타이밍, S04→S3 통합, 카피·오디오 방향 포함. 카피 문구의 최종 게시 승인과 음원·생성 오디오 권리, 모델 선택, 시작 프레임은 별도 확인.
이전 버전: `storyboard_v1.md` (수정하지 않고 보존).
콘셉트: 보석처럼 빛나는 우아함이 오래된 약령시 골목에 나타난다. 상품 없는 캐릭터 중심 티저. 15초 / 9:16 / 1080×1920 / 30fps / 450프레임.
컷별 생성 프롬프트: `video/scenes/prompts.md` (S1–S3).

## 타임라인

| 컷 | 시간(초) | 프레임 | 화면 및 움직임 | 카피(제안) | 오디오(제안) | 검수 |
|---|---|---|---|---|---|---|
| S1 | 0–5 | 1–150 | 약령시 골목 입구 바깥 2m에서 안쪽 6m까지 눈높이 1.6m 직선 돌리인, 부드러운 가감속. 캐릭터 미등장 | 없음 | 단일 벨 + 은은한 골목 앰비언스 | 프리비즈 카메라 경로 일치, 읽히는 간판 없음 |
| S2 | 5–8 | 151–240 | 원본 얼굴 클로즈업에서 바스트샷까지 천천히 후퇴. 눈 깜빡임 1회, 배경은 골목 빛망울 | 빛나는 순간 | 부드러운 현악 진입 | 속눈썹·크림 패치·부리·티아라·귀걸이 유지 |
| S3 | 8–13 | 241–390 | 실사 질감 골목 한가운데 원본 정면 전신 포즈, 꼬리 활짝. 아주 느린 드리프트 | 우아함을 만나다 (8–10.5) → 특별한 아름다움의 시작 (10.5–13) | 생성 주변음(천 가림막·약초 자루·먼 골목 소리) + 상승하는 앰비언트 | 머리깃 3개, 전신 잘림 없음, 접지 그림자, 캐릭터 실사화 없음 |
| S4 | 13–15 | 391–450 | 딥 플럼 엔드카드, 작은 금색 장식선 | COMING SOON | 잔향 후 페이드 | 실제 브랜드명/로고 미삽입 |

합계: 150 + 90 + 150 + 60 = **450프레임 (15.0초)** 확인.
편집 경계: 0/150/240/390 프레임 (끝 경계 450 제외). 컷 간 짧은 디졸브는 기존 길이 안에서 처리.

## v1 대비 변경점

| v1 | v2 | 변경 내용 | 근거 |
|---|---|---|---|
| S01 티아라 보석 매크로 (0–3초) | S1 골목 진입 (0–5초) | 장면 교체, 길이 3→5초 | 사용자 승인 프리비즈 `video/previs/s1.blend` |
| S02 얼굴 클로즈업 (3–6초) | S2 얼굴 클로즈업 (5–8초) | 내용 유지, 배경을 스튜디오 → 골목 빛망울로 | 사용자 승인 S1–S3 구성 |
| S03 전신 포즈, 중성 배경 (6–10초) | S3 골목 속 전신 (8–13초) | 배경을 실사 질감 골목으로, 주변음 추가 | 사용자 지시 "실사 질감·주변음 강조" |
| S04 전신 유지 + 배경 빛 변화 (10–13초) | S3에 통합 | 별도 컷 삭제, S3 후반 카피로 승계 | 15초 유지, S3와 같은 전신 컷이라 드리프트 최소화 |
| S05 엔드카드 (13–15초) | S4 엔드카드 (13–15초) | 번호만 변경 | — |

제외된 요소: v1 S01의 티아라 보석 매크로 컷은 v2에서 사용하지 않는다. 필요하면 S2 시작부의 디테일로 대체할지 별도 결정.

## 컷별 생성 변수 (영문 요약)
공통: `brand/character/fixed.md` §8.1 고정 프롬프트 및 §8.3 네거티브 적용 (캐릭터 등장 컷). 원본 이미지 참조 필수. 텍스트는 후반 합성. 상세 프롬프트·금지 요소·모델 제안은 `video/scenes/prompts.md`.
- S1: Follow the camera motion of `video/previs/s1_previs.mp4` exactly; eye-level straight dolly into a narrow traditional herbal-medicine market alley, blank signboards, warm late-afternoon light. No character.
- S2: Intentional close-up crop of the canonical face, slow pullback to chest-up, original head tilt and smile, one blink, warm defocused alley bokeh, neutral soft key light.
- S3: Full-body canonical reference pose in a photorealistic alley (environment only), fully visible crest, tail and feet, contact shadow, very slow drift; character keeps its polished 3D illustration style. Generated ambience, no speech or music.
- S4: Clean deep plum background (#240923), thin warm gold ornamental line, no text, no product, no mascot required.

## 생성 길이와 편집 길이
| 컷 | 생성 길이 | 편집 사용 구간 |
|---|---|---|
| S1 | 5초 | 전체 5초 |
| S2 | 5초 (모델 최소 길이 고려) | 가장 안정적인 3초 구간 |
| S3 | 5초 | 전체 5초 |
| S4 | 생성 불필요 (편집 그래픽) | 2초 |

## 승인 게이트 (teaser_plan.md G1–G4 기준)
| 단계 | 상태 |
|---|---|
| 장면 구성 S1–S3 | ✅ 승인 (2026-11-25) |
| v2 타이밍, S04 통합, 카피, 오디오 | ✅ 승인 (2026-11-25) — 음원·생성 오디오 권리는 별도 확인 |
| 모델 선택·상업 이용 조건 | ⏳ 확인 필요 |
| 시작 프레임 3종 (S1, S2 크롭, S3 합성) | ⏳ 미제작 |
| 생성 결과 brand-qa 검수 | ⏳ 생성 전 |

## 보류 항목 (v1에서 승계)
브랜드명/캐릭터명, 상품, 로고, 공개일, 폰트·음원·생성 오디오의 상업 이용권, 약령시 실제 레퍼런스 사진, 원본 샷리스트(`video/shotlist.md` 미제공).
