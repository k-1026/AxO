from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer, PageBreak
from reportlab.lib.styles import ParagraphStyle
from pypdf import PdfReader

root=Path(r'C:\Users\Green\Desktop\AxO')
out=root/'output/pdf/HerbHub_심사대비_키워드.pdf'
pdfmetrics.registerFont(TTFont('Malgun',r'C:\Windows\Fonts\malgun.ttf'))
pdfmetrics.registerFont(TTFont('MalgunBold',r'C:\Windows\Fonts\malgunbd.ttf'))
styles={
 'title':ParagraphStyle('title',fontName='MalgunBold',fontSize=20,leading=27,textColor=colors.HexColor('#163D32')),
 'sub':ParagraphStyle('sub',fontName='Malgun',fontSize=9,leading=14,textColor=colors.HexColor('#444444')),
 'section':ParagraphStyle('section',fontName='MalgunBold',fontSize=11,leading=16,spaceBefore=10,spaceAfter=6),
 'q':ParagraphStyle('q',fontName='MalgunBold',fontSize=8.8,leading=13,wordWrap='CJK'),
 'k':ParagraphStyle('k',fontName='MalgunBold',fontSize=8.8,leading=13,wordWrap='CJK',textColor=colors.HexColor('#163D32')),
 'a':ParagraphStyle('a',fontName='Malgun',fontSize=8.7,leading=13,wordWrap='CJK'),
 'th':ParagraphStyle('th',fontName='MalgunBold',fontSize=9,leading=13,textColor=colors.white),
}
sections=[
('서비스와 범위 선택',[
('어떤 서비스인가요?','한방 기초라인 / 근거 연결','한방 기초라인을 처음 기획하는 사람이 자료를 기획안으로 연결하도록 돕습니다.'),
('누가 사용하나요?','신생 브랜드 / 입문 기획자','한방 분야를 처음 맡거나 전문 인력이 부족한 브랜드의 기획 담당자입니다.'),
('무슨 문제를 해결하나요?','흩어진 자료 / 선택 기준','자료를 찾은 뒤 원료와 제품을 선택하는 판단 과정을 돕습니다.'),
('실제로 있는 문제인가요?','문제 가설 / 직접 검증','공개 자료로 가설을 세웠으며, 실제 기획자의 경험과 일치하는지 추가 검증이 필요합니다.'),
('왜 일반 뷰티보다 한방인가요?','약전골목 / 축적 자료 / 집중','팀이 쌓아온 약전골목·한방 원료 조사 기반을 활용해 구체적인 분야부터 시작했습니다.'),
('왜 기초라인인가요?','제품 역할 / 라인 구성','원료와 계절 자료를 토너·세럼·크림의 역할과 라인 구성으로 연결하기 위해서입니다.'),
('왜 색조는 제외했나요?','색상 / 발색 / 별도 기준','색상과 발색 등 추가 평가 기준이 필요해 초기 범위에서 제외했습니다.'),
('왜 헤어는 제외했나요?','두피·모발 / 별도 자료','두피·모발에 맞는 자료와 추천 기준이 별도로 필요해 기초라인부터 검증합니다.'),
('범위가 너무 좁지 않나요?','고객 명확화 / 먼저 검증','특정 사용자의 문제를 제대로 해결하는지 먼저 확인하려고 범위를 좁혔습니다.'),
('청향·CHAHAR와 관계는요?','서비스 / 기획 사례','HerbHub는 서비스이고, 청향·CHAHAR는 활용 과정을 보여주는 브랜드 기획 사례입니다.'),
]),
('AI와 차별성 - 핵심 질문',[
('그냥 ChatGPT 쓰면 안 되나요?','질문 설계 / 기준 / 근거','일반 AI로도 가능합니다. 저희는 매번 기획 절차와 판단 기준을 만드는 부담을 줄이려 합니다.'),
('차이가 검증됐나요?','같은 과제 / 시간 / 누락','아직 충분히 검증되지 않았고, 동일 과제로 시간과 근거 누락을 비교해야 합니다.'),
('프롬프트를 포장한 건가요?','후보 / 비교 기준 / 근거','AI 답변을 보여주는 것에 더해, 후보 비교와 선택 이유 확인이 핵심입니다. 실제 기능으로 보여드리겠습니다.'),
('기존 서비스보다 나은가요?','한방 특화 / 비교 검증','한방 기초라인에 집중한 흐름이 특징입니다. 우수성은 동일 과제 비교로 검증해야 합니다.'),
]),
('추천 로직과 AI 구현',[
('어디까지 AI인가요?','수집 / 규칙 계산 / 생성','실제 모델 호출과 정해진 조건·점수 계산을 구분해 설명합니다. [발표 전 구현 확인]'),
('순위는 어떻게 정하나요?','기준 / 가중치 / 적합도','설정한 기획 기준에 얼마나 맞는지 비교한 순위입니다.'),
('가중치가 자의적이지 않나요?','초기 가정 / 공개 / 변화','초기 가정이 포함돼 있어 기준을 공개하고 가중치 변화에 따른 순위도 확인해야 합니다.'),
('점수 높으면 잘 팔리나요?','적합도 / 판매 예측 구분','기획 조건에 대한 적합도이며, 판매 가능성은 별도 검증 대상입니다.'),
('계절 입력만으로 충분한가요?','쉬운 시작 / 추가 조건','계절은 시작점입니다. 실제 기획에는 타깃·가격·예산 등의 조건이 더 필요합니다.'),
('원료 후보가 제한적이죠?','검토 범위 / 근거 관리','전체 원료의 최적안이 아니라, 자료를 구축한 후보 안에서의 비교입니다.'),
('다른 추천은 왜 달라지나요?','조건 변화 / 대안 탐색','다른 조건에서 검토할 대안을 보여줍니다. 실제로 바뀌는 조건을 설명해야 합니다.'),
]),
('데이터와 신뢰성',[
('AI가 틀린 내용을 만들면요?','출처 / 확인 상태 / 대조','근거와 미확인 항목을 구분하고, 해석이 원문과 맞는지도 점검해야 합니다.'),
('트렌드의 기준은 뭔가요?','기사 / 검색 / 판매 구분','기사 언급과 검색은 관심의 흐름이며, 실제 판매량으로 해석하지 않습니다.'),
('실시간이면 모두 최신인가요?','출처별 갱신 / 검토일','뉴스 수집과 원료·규정 자료의 갱신은 다르므로 각각 확인해야 합니다.'),
('데이터 수집에 실패하면요?','실패 기록 / 미확인','확보하지 못한 값을 다른 종류의 데이터로 대신 채우지 않고 구분합니다.'),
('추천 원료는 안전한가요?','기획 점검 / 규격·조건','추천만으로 안전성이나 사용 가능성을 보장하지 않으며 실제 원료 조건을 확인해야 합니다.'),
('광고 문구 그대로 써도 되나요?','검토 보조 / 최종 확인','표현 점검은 보조 자료이며, 실제 제품 근거와 최종 문구를 함께 확인해야 합니다.'),
('이미지대로 제조되나요?','디자인 시안 / 제조 협의','이미지는 방향 제시용이며 용기·제형의 생산 가능성은 제조사 확인이 필요합니다.'),
('기획 정보는 보호되나요?','저장 / 권한 / 전송 / 삭제','실제 구현된 처리 방식을 확인해 답합니다. 미확인 보호 조치는 약속하지 않습니다.'),
]),
('효과와 사업성',[
('시간이 얼마나 줄어드나요?','효과 미측정 / 동일 과제','아직 감소율을 확정할 수 없으며 검토와 수정까지 포함해 비교해야 합니다.'),
('빨라져도 품질이 낮으면요?','시간 + 누락 + 근거','속도뿐 아니라 필수 항목 누락, 근거의 적절성, 보완 사항을 함께 평가합니다.'),
('왜 돈을 내야 하나요?','절약 / 누락 감소 / 결제','업무상 가치가 확인돼야 하며 만족도와 실제 결제 행동은 구분해 검증해야 합니다.'),
('수익모델은요?','체험 / 건당 / 구독 제안','무료 체험·건당 이용·월 구독을 제안했으며 가격과 수익성은 추가 검증 대상입니다.'),
('가끔 쓰는데 구독이 맞나요?','비정기 수요 / 건당 병행','건당 이용도 함께 검토하며 실제 사용 빈도에 맞춰 결정해야 합니다.'),
('AI 비용으로 적자가 나면요?','재시도 / 운영비 / 실측','실패·재시도, 인프라와 운영비를 포함해 실제 비용을 확인해야 합니다.'),
('화장품 시장이 서비스 시장인가요?','제품 시장 / 서비스 시장','서비스 시장은 이용 기획자·브랜드 수, 사용 빈도, 지불 의향으로 따로 봐야 합니다.'),
('초기 고객 확보는요?','타깃 접촉 / 실제 과제','초기 방안은 실제 기획 과제를 함께 수행하며 유용성을 확인하는 것입니다.'),
('경쟁사가 따라 하면요?','자료 / 기준 개선 / 피드백','기능만으로 방어하기 어려워 검토 자료와 현업 피드백을 축적해야 합니다.'),
('가장 부족한 점은요?','현업 검증 / 반복 사용','데모를 넘어 실제 업무에서 계속 사용할 가치가 있는지 확인하는 부분입니다.'),
]),
('팀원 개인 질문',[
('직접 한 일은요?','산출물 / 결정 / 기여','저는 ○○를 맡아 △△를 만들었고, 특히 □□ 기준을 정했습니다.'),
('왜 그렇게 결정했나요?','대안 / 이유 / 한계','A와 B를 비교했고, 현재 목적에는 ○○가 중요해 A를 선택했습니다.'),
('자료는 어떻게 골랐나요?','선정 / 원문 / 충돌','출처 선정 기준과 확인한 자료·미확인 자료의 구분 방법을 설명합니다.'),
('이 후보가 왜 상위죠?','조건 / 점수 / 사례','화면의 후보 하나를 골라 평가 기준과 연결해 설명합니다.'),
('실제 작동하는 부분은요?','연결 기능 / 시안 / 실패','작동하는 기능과 계획 단계 기능, 실패 시 동작을 구분합니다.'),
('돈이 된다는 근거는요?','자료·가정 / 비용 / 한계','수익을 확정하지 않고 계산 전제와 부족한 입력을 밝힙니다.'),
('다시 만들면 뭘 바꾸나요?','약한 가정 / 검증 방법','가장 불확실한 가정 하나와 그것을 확인할 방법을 답합니다.'),
]),
]

def para(s,key): return Paragraph(s,styles[key])
def table(rows):
 data=[[para('예상 질문','th'),para('기억할 키워드','th'),para('짧은 답변','th')]]
 for q,k,a in rows: data.append([para(q,'q'),para(k,'k'),para(a,'a')])
 t=Table(data,colWidths=[119,124,280],repeatRows=1,hAlign='LEFT')
 t.setStyle(TableStyle([
 ('BACKGROUND',(0,0),(-1,0),colors.HexColor('#254C40')),
 ('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#F3F5F3')]),
 ('VALIGN',(0,0),(-1,-1),'TOP'),
 ('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),
 ('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),
 ('LINEBELOW',(0,0),(-1,0),0.5,colors.HexColor('#254C40')),
 ('LINEBELOW',(0,1),(-1,-1),0.25,colors.HexColor('#D9DFDB')),
 ]))
 return t

def footer(c,d):
 c.setStrokeColor(colors.HexColor('#C9D1CD')); c.line(36,34,A4[0]-36,34)
 c.setFont('Malgun',8); c.setFillColor(colors.HexColor('#555555'))
 c.drawString(36,21,'HerbHub | 심사 대비 연습용 · 확인된 기능만 현재형으로 설명')
 c.drawRightString(A4[0]-36,21,f'{d.page} / 3')

story=[]
for page,(start,end,title) in enumerate([(0,2,'서비스·범위·차별성'),(2,4,'추천·데이터·신뢰성'),(4,6,'효과·사업성·개인 질문')]):
 if page: story.append(PageBreak())
 story.append(para('HerbHub 심사 대비 키워드', 'title'))
 story.append(para(f'{title} | 키워드를 보고 한두 문장으로 답하기', 'sub'))
 if page==0:
  story.append(Spacer(1,5)); story.append(para('답변 순서: 결론 → 근거 → 한계 → 확인 방법. 아래 내용은 답변 초안이며 팀의 실제 결정·구현 상태에 맞춰 사용합니다.','sub'))
 for name,rows in sections[start:end]:
  story.append(para(name,'section'));story.append(table(rows))
 if page==2:
  story.append(Spacer(1,8));story.append(para('막혔을 때: “현재 확인된 것은 ○○입니다. 아직 △△는 확인하지 못했고, □□ 방식으로 검증해야 합니다.”','sub'))
doc=SimpleDocTemplate(str(out),pagesize=A4,rightMargin=36,leftMargin=36,topMargin=30,bottomMargin=45,title='HerbHub 심사 대비 키워드',author='HerbHub')
doc.build(story,onFirstPage=footer,onLaterPages=footer)
r=PdfReader(str(out))
assert len(r.pages)==3, f'Expected 3 pages, got {len(r.pages)}'
text='\n'.join(p.extract_text() for p in r.pages)
for s in ['왜 색조는','왜 헤어는','프롬프트','개인 질문','3 / 3']: assert s in text,s
print(out)
print('pages:',len(r.pages),'questions:',sum(len(rows) for _,rows in sections))
