# 디자인 레퍼런스 (연출 참고용)

패키징·팝업 이미지를 만들 때 이미지 AI에 **연출 참고**로 넘기는 다른 브랜드 사진이에요. (우리 제품 샘플은 `public/IMAGE/LOGO/cheonghyang-logo-02/application-examples/*-nologo.png` 이고 '유지할 대상'으로 따로 넘겨요.)

- 팀이 모은 레퍼런스(`package+offline pop-up_idea.zip`, 인스타그램 캡처)를 화면 UI 없이 이미지 부분만 잘라 내고, **브랜드 로고·글자는 흐리게 가렸어요.** 그래도 이미지 AI에는 "로고·문구·고유 디자인을 복제하지 말고 분위기·구조·소재 아이디어만 빌리라"는 설명을 사진마다 붙여요.
- 공개 폴더(`public/`)가 아니라 서버에만 둬요. 사이트 방문자에게는 보이지 않아요.
- 어떤 파일을 쓰는지, 사진마다 붙는 설명은 `server/agents/designer.js` 의 `STYLE_REFS` 에 있어요. 기획안마다 3장씩 다른 묶음을 골라요(`styleRefsFor`).
- 새 레퍼런스를 넣으려면: 로고·글자를 가린 jpg(긴 변 1024px 이하)를 `packaging/` 또는 `popup/` 에 넣고 `STYLE_REFS` 에 한 줄 추가해요.

| 폴더 | 파일 | 참고할 점 |
|---|---|---|
| packaging | bojagi-gift-box.jpg | 보자기 포장 + 뚜껑 없는 종이 상자 |
| packaging | celadon-paper-box.jpg | 청자 톤 2단 종이 상자, 구김 종이 안감 |
| packaging | satin-pouch.jpg | 새틴 주머니 + 대비색 리본 |
| packaging | folded-gift-box.jpg | 접는 삼각 상자·리본, 대비색 받침 상자 |
| packaging | clear-box-knot-tassel.jpg | 투명 선물 상자 + 넓은 리본 + 매듭 술 장식 |
| packaging | counter-display-stand.jpg | 계단형 매장 진열대(단상자 쌓기 + 독특한 모양 용기 한 줄), 한 가지 색 계열 (광고 모델 사진은 지움) |
| popup | hanok-storefront.jpg | 한옥 처마·나무 기둥 + 통유리 쇼윈도 |
| popup | medicine-cabinet-booth.jpg | 약장(서랍장)·목재 진열 부스 |
| popup | store-plan-zones.jpg | 진열·테스터·계산대 구역 배치 |
| popup | iso-booth-display.jpg | 제형 체험 테이블 + 진열 선반 |
| popup | facade-wrap.jpg | 제품 색으로 감싼 외벽 |
| popup | iso-lounge-diorama.jpg | 한 가지 색 테마 라운지, 큰 제품 소품, 제형 체험 테이블 |
| popup | iso-lab-zones.jpg | 작은 구역으로 나눈 매장과 관람 동선 |
| popup | iso-counter-display.jpg | 타일 진열 카운터, 벽 선반, 가운데 원형 대표 제품 진열대 |
| popup | green-house-facade.jpg | 집 모양 외관, 큰 창 너머 파스텔 내부 |
