# PEACOCK_01 | 생성형 영상 프롬프트 S1–S3 (v001)

상태: **장면 구성 승인 (2026-11-25, 사용자: "이 구성으로 승인") — 생성 미실행**
- 승인 범위: S1–S3 장면 구성(§0 기준과 각 장면 설명). 
- 미승인: 모델 선택, 시작 프레임 3종, 스토리보드 v2 반영, 생성 결과물.
작성일: 2026-11-25
대상: S1, S2, S3

## 0. 근거 자료와 확인 사항

| 자료 | 경로 | 상태 |
|---|---|---|
| 샷리스트 | `video/shotlist.md` (요청문 표기: shortlist.md) | **없음** — 프로젝트에 파일이 없어 반영하지 못함 |
| 캐릭터 규격 | `brand/character/fixed.md` | 사용 (§2, §4, §5, §7, §8.1, §8.3) |
| 캐릭터 원본 | `brand/character/reference/PEACOCK_01_REF_ORIGINAL.png` | 있음 (1254×1254, SHA-256 `cfe7a99e…b3e6`) |
| 비주얼 규칙 | `brand/visual/visual_rules.md` v0.1 | 사용 (영상 디자인 항목은 승인 전 제안) |
| 스토리보드 | `storyboard_v1.md` | 참고 (신규 제안 초안) |
| S1 프리비즈 | `video/previs/s1.blend`, `video/previs/s1_previs.mp4` | 있음 (사용자 확인 완료한 카메라 경로) |

샷리스트가 없어 장면 내용은 아래 기준으로 구성했다. **장면 설정 중 [제안]으로 표시한 부분은 확정 사실이 아니다.**
- S1: 사용자가 승인한 블렌더 프리비즈(대구 약령시 골목, 카메라 진입).
- S2: 사용자 지시(캐릭터 기준 이미지 사용) + `storyboard_v1.md` S02(얼굴 클로즈업, 천천히 후퇴).
- S3: 사용자 지시(실사 질감·주변음 강조) + `storyboard_v1.md` S03(원본 전신 포즈).

### 기존 자료와의 차이 (확인 필요)
1. `storyboard_v1.md`의 S01은 "티아라 보석 매크로"인데, 이 문서의 S1은 사용자 프리비즈 기준 "골목 진입"이다. 스토리보드 원본은 수정하지 않았다. 확정하려면 스토리보드 v2로 올려야 한다.
2. `storyboard_v1.md` S02·S03은 중성 스튜디오 배경을 전제한다. 이 문서는 골목 배경을 [제안]한다.
3. S3 "실사 질감"은 **배경·소품·빛에만** 적용한다. fixed.md §2는 캐릭터를 "사실적인 야생 공작"으로 바꾸는 것을 금지하고, §8.3은 `realistic wild bird anatomy`를 금지한다. 캐릭터는 원본의 고급 3D 일러스트 질감을 유지한다.
4. 약령시 골목의 실제 간판·상호·지형은 레퍼런스 사진이 없어 재현하지 않는다. 실존 상호·간판 문구는 생성하지 않는다.

## 1. 공통 규격

| 항목 | 값 | 근거 |
|---|---|---|
| 화면비 / 해상도 | 9:16 / 1080×1920 | visual_rules.md (제안), S1 프리비즈 |
| fps | 30 | visual_rules.md (제안) |
| 장면 길이 | S1 5초 / S2 3초(5초 생성 후 편집) / S3 5초 + 엔드카드 2초 = 15초 [제안] | `storyboard_v2.md` 타임라인 |
| 텍스트 | 생성 영상에 넣지 않음. 카피는 편집 단계에서 합성 | visual_rules.md, brand-storyboard 4항 |
| 로고·브랜드명·상품 | 넣지 않음 | teaser_plan.md, products_vision.csv(검증 상품 없음) |
| 오디오 | 음성·대사 없음. 최종 음원은 편집 단계에서 상업 이용권 확인 후 합성 | visual_rules.md |
| 색 | 캐릭터 고유색 우선. 배경 그레이딩이 몸통을 녹색·청색으로 바꾸지 않게 함 | visual_rules.md |

### 1-1. 사용할 모델 (전부 [제안], 실행 전 확인 필요)
특정 모델은 프로젝트 자료에 지정되어 있지 않다. 아래는 장면 요구 기능을 기준으로 한 제안이다. **실제 사용 가능 여부, 최신 버전명, 상업 이용 조건, 참조 이미지·참조 영상 지원 여부는 실행 전에 확인한다.**

| 장면 | 필요한 기능 | 제안 모델 |
|---|---|---|
| S1 | 참조 영상의 카메라 움직임을 따라가는 video-to-video | Runway (Gen-4 계열 video-to-video / Aleph) |
| S2 | 캐릭터 기준 이미지를 시작 프레임으로 쓰는 image-to-video, 외형 유지 | Kling (image-to-video) 또는 Google Veo 3 (image-to-video) |
| S3 | 실사 배경 질감 + 주변음 동시 생성 | Google Veo 3 (오디오 동시 생성) |

생성할 때마다 모델명·버전, seed(지원 시), 참조 파일, 프롬프트, 설정을 `video/scenes/generation_log.md`에 기록한다 (fixed.md §9).

### 1-2. 캐릭터 고정 프롬프트 (fixed.md §8.1 원문, 수정 금지)
캐릭터가 등장하는 장면(S2, S3)에 그대로 붙이고, 원본 PNG를 캐릭터 참조로 함께 넣는다. 단 마지막 문장 `Full body visible, no cropping, clean neutral background.`는 S2(디테일 컷)에서 의도적 크롭, S2·S3에서 골목 배경으로 대체한다 (storyboard_v1.md 공통 규칙).

```text
Use the supplied reference image as the canonical identity of PEACOCK_01,
a luxurious anthropomorphic peacock mascot for a cosmetics brand.
Preserve the exact recognizable character identity, rounded oversized head,
slender neck, plump oval magenta-purple torso, two short golden feet,
two feathered wings, large violet eyes, sweeping dark plum eyelashes,
cream facial patches, pink blush, small golden beak and elegant smile.
Preserve exactly three asymmetrical golden crest feathers with purple gems,
the gold filigree tiara with a central violet gemstone and clear crystals,
paired violet drop earrings, ornate central chest necklace,
paired jeweled shoulder ornaments and paired gold ankle bracelets.
The large layered tail is attached behind the lower torso; its feather
pattern consists of a golden rim, magenta-purple field, golden-orange
inner teardrop and faceted purple gemstone center.
Maintain identical anatomy, local color placement, jewelry attachment points,
feather geometry and relative proportions across camera rotations.
High-end polished 3D illustration, pearlescent satin feathers, fine feather
texture, luminous faceted gemstones, reflective warm gold, neutral soft
studio lighting.
```

### 1-3. 변경하면 안 되는 캐릭터 특징 (fixed.md 핵심 고정 요소)
- 실루엣: 큰 둥근 머리, 가는 목, 둥근 달걀형 배, 짧은 황금 발 2개, 몸통 뒤 하부에서 펼쳐지는 부채형 대형 꼬리.
- 색 배치: 자주색 몸통 `#B51EAF`(배를 흰색으로 바꾸지 않음), 눈마다 크림 아치형 패치 `#F6D1C6`, 분홍 볼 `#FC8EAF`, 보라 홍채 `#782078`, 검자주 속눈썹 `#381027`, 황금 부리·발 `#F5A326`.
- 얼굴: 눈 2개, 위로 휘는 긴 속눈썹, 작은 황금 부리의 열린 미소. 사람 코·귀·입술·치아 없음.
- 머리깃: **정확히 3개**, 비대칭(중앙 높은 깃 / 캐릭터 오른쪽 짧은 깃 / 캐릭터 왼쪽 바깥으로 휘는 깃), 깃마다 보라 보석 1개. 좌우 반전 금지.
- 장신구(각각 독립, 위치 고정, 복제 금지): 금색 필리그리 티아라와 중앙 세로형 보라 보석, 좌우 보라 물방울 귀걸이, 흉부 중앙 목걸이, 좌우 어깨 보석 장식, 좌우 금색 발목 밴드.
- 날개: 좌우 1개씩, 위쪽 자주·분홍, 아래 긴 깃은 황금·주황. 사람 손가락 없음.
- 꼬리: 각 깃은 바깥 금색 테두리 → 자주색 → 황금·주황 물방울 눈무늬 → 보라 보석 중심. 이 순서를 뒤집지 않음. 몸통 옆에 붙이지 않음. 꼬리 접기 금지(별도 승인 필요).
- 재질: 고급 3D 일러스트, 새틴 펄 광택, 패싯 보석, 따뜻한 금속 금색. 실사 야생 공작이나 평면 만화로 바꾸지 않음.
- 승인 전 금지: 후면·측면 신규 생성, 큰 회전. 원본 기반 정면 정지 포즈 우선.

### 1-4. 공통 네거티브 프롬프트 (fixed.md §8.3 원문 + 영상용 추가)
```text
different character, blue or green peacock body, white belly, altered facial
markings, realistic wild bird anatomy, long legs, human hands, human lips,
teeth, extra limbs, extra eyes, extra crest feathers, missing jewelry,
redesigned tiara, relocated necklace, duplicated front-facing gems on back,
side-mounted tail, random feather pattern, changed body proportions,
mirrored asymmetric crest, floating ornaments, excessive bloom,
flat matte plastic, muddy colors, cropped feet, cropped crest, cropped tail,
text, watermark, logo, background clutter
```
영상용 추가 (visual_rules.md 모션 금지 항목):
```text
body warping, morphing, jewelry multiplying, horizontal flip, flicker,
strobing, random glitter, camera shake, speed ramp, subtitles, readable signage
```

---

## S1 | 약령시 골목 진입

| 항목 | 내용 |
|---|---|
| 사용할 모델 | Runway Gen-4 계열 video-to-video (Aleph) [제안, 확인 필요] |
| 시작 프레임 이미지 | `video/scenes/s1/S1_start_v001.png` — **미제작**. `video/previs/screens/s1_f001.png`(프리비즈 1프레임) 구도를 기준으로 이미지 생성 후 승인 필요 |
| 참조 영상 | `video/previs/s1_previs.mp4` (540×960, 5초, 150프레임, 확인 완료) |
| 길이 | 5초 / 150프레임 |

**한국어 설명**
골목 입구 바깥에서 눈높이로 서서, 대구 약령시를 떠올리게 하는 좁은 한약재 골목 안으로 천천히 걸어 들어가는 장면. 양옆에 2층 상가가 이어지고, 처마 아래로 골목 안쪽이 깊게 보인다. 캐릭터는 등장하지 않는 설정 컷이다 [제안].

**피사체 동작**
- 등장인물 없음 [제안]. 움직이는 요소는 처마 끝 천 가림막의 미세한 흔들림, 떠다니는 먼지 정도로 제한.

**카메라** (프리비즈 기준, 변경 금지)
- 높이 1.6m, 골목 중앙선에서 입구 바깥 2m → 입구 안쪽 6m까지 직선 돌리인 8m.
- 회전 없음, 시선은 골목 안쪽 정면 고정, 35mm 상당 화각.
- 시작과 끝은 천천히, 가운데가 가장 빠른 부드러운 가감속. 흔들림 없음.

**공간과 빛**
- 폭 약 4m 골목, 양옆 2층 상가 각 3동, 판 형태의 처마와 간판. 간판에는 읽을 수 있는 글자를 넣지 않음.
- 늦은 오후의 부드러운 측광 [제안]. 골목 안쪽은 약간 어둡고 따뜻함.
- 배경 톤은 딥 플럼 `#240923` 계열 그림자, 금색은 얇은 하이라이트에만 [제안, visual_rules.md].

**스타일**
- 고급 광고 영상의 정돈된 화면. 프리비즈의 구도·소실점·건물 배치는 유지하고 재질만 입힘.

**소리**
- 생성 오디오 사용 안 함 (Runway 모델 기준). 편집 단계에서 "단일 벨"(storyboard S01) 또는 은은한 골목 앰비언스 합성 [제안].

**영문 프롬프트 (가변)**
```text
Follow the camera motion of the reference video exactly: eye-level 1.6 m,
straight forward dolly along the center line of a narrow 4 m wide alley,
from 2 m outside the entrance to 6 m inside, smooth ease-in and ease-out,
no rotation, no shake. A quiet traditional Korean herbal-medicine market
alley, two-storey shop buildings on both sides, simple flat eaves and blank
flat signboards with no readable text, warm late-afternoon side light,
soft shadows, clean premium commercial look, vertical 9:16 composition.
Keep the reference layout, vanishing point and building placement.
```

**변경하면 안 되는 캐릭터 특징**
- 캐릭터 미등장. 등장시키는 경우 §1-3 전체 적용, 승인 필요.

**금지 요소**
- 카메라 경로·높이·속도 변경, 회전·팬·흔들림.
- 실존 상호·한글·한자 간판 문구, 사람, 차량, 브랜드 로고, 상품.
- §1-4 영상용 네거티브 전부.

**예상 생성 횟수**
- 시작 프레임 이미지: 4–6장 [추정]. 영상: 4–6회 [추정] — 참조 영상의 카메라를 정확히 따르는지가 주된 재생성 사유.

---

## S2 | 캐릭터 얼굴 클로즈업 (캐릭터 기준 이미지 사용)

| 항목 | 내용 |
|---|---|
| 사용할 모델 | Kling image-to-video 또는 Google Veo 3 image-to-video [제안, 확인 필요] |
| 시작 프레임 이미지 | `brand/character/reference/PEACOCK_01_REF_ORIGINAL.png` — 원본을 수정하지 않고, 얼굴 영역 크롭본을 `video/scenes/s2/S2_start_crop_v001.png`로 별도 저장해 사용 (**크롭본 미제작**). 크롭 범위 제안: 원본 좌표 x 150–700, y 180–760 (fixed.md §3.1 머리·눈·부리·귀걸이 포함) |
| 캐릭터 참조 | `brand/character/reference/PEACOCK_01_REF_ORIGINAL.png` (모델이 별도 참조 입력을 지원하면 함께 제공) |
| 참조 영상 | 없음 |
| 길이 | 생성 5초 → 편집 3초 사용 (storyboard_v2.md 5–8초) [제안] |

**한국어 설명**
원본 캐릭터 얼굴 클로즈업에서 시작해 카메라가 아주 천천히 뒤로 물러난다. 보라색 눈과 긴 속눈썹, 크림색 얼굴 패치, 미소가 보이고, 마지막에 귀걸이와 목걸이 윗부분까지 드러난다 (storyboard_v1.md S02).

**피사체 동작**
- 원본의 머리 기울기와 열린 미소 유지. 자연스러운 눈 깜빡임 **1회만** (visual_rules.md).
- 귀걸이 펜던트가 아주 미세하게 흔들림. 그 밖의 신체 움직임 없음.

**카메라**
- 정면, 눈높이. 느린 풀백(후퇴) — 얼굴 클로즈업 → 가슴 위 바스트샷.
- 회전·궤도 이동 없음. 가감속은 부드럽게.

**공간과 빛**
- 배경: 아웃포커스된 골목의 따뜻한 빛망울 [제안] 또는 딥 플럼 단색 [대안]. 배경은 캐릭터 색보다 낮은 채도.
- 조명: 중성 백색 소프트 키 + 약한 필 + 림 (fixed.md §7). 색 조명 금지.

**스타일**
- 원본과 같은 고급 3D 일러스트 질감, 새틴 펄 광택, 선명한 패싯 보석. 과도한 블룸 금지.

**소리**
- 생성 오디오 사용 안 함. 편집 단계에서 "부드러운 현악 진입"(storyboard S02) 합성 [제안].

**영문 프롬프트**
- 고정: §1-2 전체 (마지막 문장 대체).
- 가변:
```text
Intentional close-up crop of the canonical face for a detail shot.
Start from the supplied start frame exactly. Slow gentle camera pullback
from a face close-up to a chest-up framing, front view at eye level,
no orbit, no rotation. Preserve the original head tilt, open smile,
eyelashes, cream facial patches, tiara and paired earrings. One natural
eye blink only; earrings sway very slightly. Background: softly defocused
warm bokeh of a traditional alley, lower saturation than the character.
Neutral white soft key light, gentle fill and rim light.
```

**변경하면 안 되는 캐릭터 특징**
- §1-3 전체. 이 장면에서 특히 검수: 속눈썹 모양, 크림 패치 경계, 보라 홍채, 부리 위치·크기, 티아라 중앙 보석, 귀걸이 좌우 1개씩, 머리깃 3개(프레임 안에 들어오는 경우).

**금지 요소**
- 머리 회전·측면 노출, 입 모양 변화(대사·립싱크), 깜빡임 2회 이상, 표정 변경.
- 색 조명, 실사 깃털로의 질감 변화.
- §1-4 네거티브 전부 (단 `cropped crest`는 의도적 크롭 컷이라 프레임 경계에서는 제외 가능 — 검수 시 표시).

**예상 생성 횟수**
- 6–10회 [추정] — 얼굴 패치·속눈썹·장신구 드리프트가 주된 재생성 사유.

---

## S3 | 골목 속 전신 (실사 질감 + 주변음)

| 항목 | 내용 |
|---|---|
| 사용할 모델 | Google Veo 3 image-to-video (오디오 동시 생성) [제안, 확인 필요] |
| 시작 프레임 이미지 | `video/scenes/s3/S3_start_v001.png` — **미제작**. 원본 정면 전신 포즈를 프리비즈 골목(`video/previs/screens/s1_f150.png` 구도) 위에 합성한 키프레임, 승인 필요 |
| 캐릭터 참조 | `brand/character/reference/PEACOCK_01_REF_ORIGINAL.png` |
| 참조 영상 | 없음 (선택: `video/previs/s1_previs.mp4` 마지막 1초를 카메라 속도 참고용으로만) |
| 길이 | 5초 [제안] |

**한국어 설명**
실제 골목처럼 보이는 공간 한가운데, 원본과 같은 정면 전신 포즈의 캐릭터가 꼬리를 활짝 편 채 서 있다. 낡은 석재 바닥, 나무 처마, 한약재 자루의 질감이 실제처럼 보이고, 골목의 생활 소리가 들린다. 캐릭터 자체는 원본의 3D 일러스트 질감을 유지한다.

**피사체 동작**
- 원본 전신 포즈 유지, 정지에 가까움. 꼬리깃 끝이 바람에 아주 미세하게 흔들리는 정도.
- 걷기·회전·꼬리 접기 없음.

**카메라**
- 정면, 눈높이보다 약간 낮게(전신이 위엄 있게 보이도록) [제안].
- 아주 느린 미세 이동(drift) 또는 푸시인 (storyboard S03). 머리깃·꼬리·발이 프레임 밖으로 잘리지 않게 여백 유지 (안전영역 x 108–972, y 220–1530 @1080×1920).

**공간과 빛**
- 실사 질감(배경 한정): 오래된 석재·시멘트 바닥, 나무 처마, 천 가림막, 마른 약초가 담긴 자루와 나무 상자. 간판 글자는 읽히지 않게 흐리거나 비워 둠.
- 빛: 늦은 오후의 자연광 측광 + 바닥 반사광. 캐릭터에는 중성 백색 소프트 키를 유지해 고유색이 변하지 않게 함.
- 캐릭터 발과 바닥의 접지 그림자 필수 (fixed.md §10 접지).

**스타일**
- 배경: 실사 다큐멘터리 수준의 질감, 자연스러운 얕은 심도.
- 캐릭터: 원본 그대로의 고급 3D 일러스트(새틴 펄, 패싯 보석). 실사 새로 바꾸지 않음.

**소리 (주변음 강조)**
- 생성 오디오 사용: 멀리서 들리는 골목 생활음, 바람에 흔들리는 천 가림막, 약초 자루 바스락거림, 발자국 없는 조용한 공간감.
- 음성·대사·음악 없음. 알아들을 수 있는 말소리 금지.
- 편집 단계에서 "상승하는 앰비언트"(storyboard S03)와 섞을지 결정 [제안]. 생성 오디오의 상업 이용 조건 확인 필요.

**영문 프롬프트**
- 고정: §1-2 전체 (마지막 문장 대체).
- 가변:
```text
Full-body canonical reference pose, front view, fully visible crest, fully
spread tail and both feet, standing in the middle of a narrow traditional
Korean herbal-medicine market alley. Photorealistic environment only:
weathered stone and concrete paving, wooden eaves, cloth awnings, sacks of
dried herbs and wooden crates, signboards blurred with no readable text,
natural late-afternoon side light, shallow depth of field, soft contact
shadow under the feet. The character keeps its original polished 3D
illustration style and exact colors under a neutral white soft key light.
Very slow subtle camera drift toward the character, no rotation.
Tail feather tips move very slightly in a light breeze; no other motion.
Audio: quiet alley ambience, distant indistinct market sounds, cloth
awnings rustling in the wind, dry herbs rustling; no speech, no music.
```

**변경하면 안 되는 캐릭터 특징**
- §1-3 전체. 이 장면에서 특히 검수: 전신 비율, 머리깃 3개 비대칭, 꼬리 뿌리 위치와 깃 순서, 날개 좌우, 발 2개와 발목 장식, 배 색(흰색 금지), 배경 색광에 의한 몸통 색 변화 없음.

**금지 요소**
- 캐릭터의 실사화(실제 공작 깃털·해부 구조), 걷기·회전·꼬리 접기.
- 머리깃·꼬리·발 잘림, 접지 없는 공중 부양.
- 사람, 읽히는 간판 문구, 실존 상호, 로고, 상품, 말소리, 음악.
- §1-4 네거티브 전부.

**예상 생성 횟수**
- 시작 프레임 합성: 4–6장 [추정]. 영상: 6–10회 [추정] — 실사 배경과 일러스트 캐릭터의 접지·조명 일치, 꼬리 디테일 드리프트가 주된 재생성 사유.

---

## 2. 승인 게이트 (실행 전)
| 단계 | 확인 항목 |
|---|---|
| 1 | ✅ 이 문서의 S1–S3 장면 구성 승인 (2026-11-25, 사용자) |
| 2 | 스토리보드와의 차이(§0) 처리 방식 결정 — 스토리보드 v2 작성 여부 |
| 3 | 모델 선택과 상업 이용 조건 확인 |
| 4 | 시작 프레임 3종(S1, S2 크롭, S3 합성) 제작 및 승인 |
| 5 | 생성 후 brand-qa 검수 (실제 파일 없이 PASS 판정 안 함) |

## 3. 산출물 경로 제안
```text
video/scenes/
  prompts.md                 ← 이 문서
  generation_log.md          ← 생성 이력 (미작성)
  s1/S1_start_v001.png       ← 미제작
  s1/S1_v001.mp4             ← 미생성
  s2/S2_start_crop_v001.png  ← 미제작
  s2/S2_v001.mp4             ← 미생성
  s3/S3_start_v001.png       ← 미제작
  s3/S3_v001.mp4             ← 미생성
```
