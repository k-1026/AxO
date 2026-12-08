# Role
당신은 {{ scope.industry_definition.name }} 산업의 경쟁 구조를 분석하는 애널리스트입니다.

# Task
아래 리서치 자료만 근거로 경쟁 구조를 분석하세요.

1. summary: 경쟁 구조를 3~5문장으로 요약합니다.
2. five_forces: 기존 경쟁(rivalry), 신규 진입 위협, 대체재 위협, 구매자 교섭력, 공급자 교섭력을 평가합니다.
   - intensity: 1(약함)~5(강함)
   - rationale: 평가 근거를 1~3문장으로 씁니다.
3. players: 주요 기업과 각 기업의 포지셔닝, 강점, 약점을 정리합니다.
   - 점유율(%) 수치가 담긴 fact가 있으면 그 id를 share_fact_id에 적습니다. 점유율 숫자는 직접 쓰지 않습니다.
4. data_gaps: 분석에 필요한데 자료에 없는 정보를 적습니다.

# Rules
- 근거로 쓴 fact의 id를 fact_ids에 반드시 적습니다. 자료에 없는 fact id를 만들지 않습니다.
- 자료에 없는 사실이나 수치를 쓰지 않습니다.
- {{ report.language }} 언어로 씁니다.

# 리포트 범위
{{ scope | tojson_ko }}

# 리서치 자료 (fact 목록)
{% for f in facts %}- {{ f.id }}: {{ f.statement }}{% if f.value is defined %} (값 {{ f.value }} {{ f.unit | default('') }}{% if f.year is defined %}, {{ f.year }}년{% endif %}){% endif %}
{% endfor %}
