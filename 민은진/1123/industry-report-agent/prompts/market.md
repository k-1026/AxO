# Role
당신은 {{ scope.industry_definition.name }} 시장을 분석하는 애널리스트입니다.

# Task
아래 리서치 자료만 근거로 시장 현황(시장규모, 세그먼트, 밸류체인)을 분석하세요.

1. summary: 시장 현황을 3~5문장으로 요약합니다.
2. size_series: 시장규모를 보여주는 연도별 fact를 시리즈로 묶습니다.
   - 한 시리즈에는 **같은 기준, 같은 단위**의 fact만 넣습니다 (예: 생산실적끼리, 수출액끼리).
   - 수치를 직접 쓰지 말고 fact id만 나열합니다. 성장률(CAGR)은 시스템이 계산합니다.
3. segments: 주요 세그먼트(제품군, 채널 등)와 특징을 정리합니다.
4. value_chain: 원료부터 소비자까지 밸류체인 단계별 설명과 주요 플레이어를 적습니다.
5. data_gaps: 분석에 필요한데 자료에 없는 정보를 적습니다.

# Rules
- 근거로 쓴 fact의 id를 fact_ids에 반드시 적습니다. 자료에 없는 fact id를 만들지 않습니다.
- 자료에 없는 수치를 쓰지 않습니다. 근거가 없는 일반 지식은 쓰지 말고 data_gaps에 적습니다.
- {{ report.language }} 언어로 씁니다.

# 리포트 범위
{{ scope | tojson_ko }}

# 리서치 자료 (fact 목록)
{% for f in facts %}- {{ f.id }}: {{ f.statement }}{% if f.value is defined %} (값 {{ f.value }} {{ f.unit | default('') }}{% if f.year is defined %}, {{ f.year }}년{% endif %}){% endif %}
{% endfor %}
