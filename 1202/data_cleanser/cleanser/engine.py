"""클린징 파이프라인.

단계: 구조 정리 → 셀 정규화 → 컬럼 유형 추정 → 유형별 정제 → 텍스트 검사
      → 필드 간 정합성 → 중복 처리 → 컬럼 프로필 → 저장
"""

from __future__ import annotations

import os
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta

from . import fileio, rules

MAX_CHANGE_LOG = 100_000
MAX_ISSUES = 100_000


@dataclass
class Options:
    mask_pii: bool = False        # 개인정보(전화번호·주민번호·이메일) 마스킹
    dedupe_keys: bool = True      # 같은 ID 행 중 하나만 남기기
    to_kst: bool = True           # 시간대 표기가 있는 날짜를 KST 로 변환
    outlier_k_count: float = 10.0  # 조회수 등 횟수 컬럼 이상치 기준 (Q3 + k×IQR)
    outlier_k: float = 3.0         # 그 밖의 숫자 컬럼 이상치 기준
    sim_threshold: float = 0.85    # 오타·유사 표기 판단 유사도 (자모 단위)


@dataclass
class Result:
    source: str
    outputs: list
    summary: str
    ctx: object = None
    tables: list = None


# ---------------------------------------------------------------------------
# 컬럼 이름 힌트
# ---------------------------------------------------------------------------

def _rx(p):
    return re.compile(p, re.I)


HINT = {
    "date": _rx(r"(date|time|일시|일자|날짜|시간|시각|created|updated|modified|posted|published|_at$|^at$|"
                r"등록일|작성일|수정일|게시일|발행일|_dt$|^dt$|timestamp|ymd)"),
    "id": _rx(r"(^id$|_id$|^id_|\sid$|[가-힣]id$|아이디|번호$|^no$|^no\.|_no$|코드|code$|^key$|_key$|uid|seq|순번)"),
    "count": _rx(r"(count|cnt|^num_|_num$|views?|likes?|comments?_?(cnt|count|num)?$|shares?|hits?|조회|좋아요|"
                 r"추천|댓글수|댓글 수|공유|스크랩|횟수|점수|score|price|amount|금액|가격|수량|qty|수$)"),
    "url": _rx(r"(url|link|링크|href|uri)"),
    "email": _rx(r"(e-?mail|이메일|메일)"),
    "bool": _rx(r"(^is_|^has_|여부|yn$|_yn|flag)"),
    "name": _rx(r"(author|writer|user|name|nick|작성자|이름|성명|닉네임|글쓴이|회원|등록자|담당자)"),
    "text": _rx(r"(content|body|text|본문|내용|desc|설명|메모|title|제목|subject|요약|summary)"),
    "category": _rx(r"(category|^cat$|type|분류|카테고리|유형|구분|게시판|board|tag|태그|status|상태|"
                    r"channel|채널|source|출처|section|섹션|지역|region)"),
    "created": _rx(r"(작성|등록|created|posted|게시|reg|insert|publish|발행)"),
    "updated": _rx(r"(수정|updated|modified|edit|변경|update)"),
    "views": _rx(r"(view|조회|hit|노출|impression)"),
    "engage": _rx(r"(like|좋아요|추천|comment|댓글|share|공유|scrap|스크랩)"),
}

TYPE_KO = {
    "date": "날짜", "id": "ID", "number": "숫자", "bool": "Y/N", "url": "URL", "email": "이메일",
    "name": "이름", "category": "범주(코드값)", "text": "긴 텍스트", "string": "문자열", "empty": "빈 컬럼",
}


# ---------------------------------------------------------------------------
# 기록용 컨텍스트
# ---------------------------------------------------------------------------

class Ctx:
    def __init__(self, src, opts: Options):
        self.src = src
        self.opts = opts
        self.changes = []
        self.changes_truncated = False
        self.change_counts = Counter()
        self.issues = []
        self.issue_counts = Counter()
        self.removed = []
        self.removed_counts = Counter()
        self.profile = []
        self.struct_notes = []
        self.tables = []
        self.report_first = False

    def change(self, t, rn, col, before, after, rule):
        self.change_counts[rule] += 1
        if len(self.changes) < MAX_CHANGE_LOG:
            self.changes.append((t.name, rn, col, rules.display(before), rules.display(after), rule))
        else:
            self.changes_truncated = True

    def issue(self, t, rn, col, value, kind, detail=""):
        self.issue_counts[kind] += 1
        if len(self.issues) < MAX_ISSUES:
            self.issues.append((t.name, rn, col if col is not None else "(행 전체)",
                                rules.display(value) if value is not None else "", kind, detail))
        if col is not None:
            t.flagged.add((rn, col))

    def remove(self, t, idx, reason_kind, reason):
        self.removed_counts[reason_kind] += 1
        self.removed.append((t.name, t.rownums[idx], reason, list(t.rows[idx])))

    def summary_lines(self):
        lines = [("원본 파일", os.path.basename(self.src)),
                 ("처리 시각", datetime.now().strftime("%Y-%m-%d %H:%M:%S")), ""]
        lines.append(("시트별 행 수", ""))
        for t in self.tables:
            lines.append((f"  {t.name}", f"{t.rows_before:,}행 → {len(t.rows):,}행, 컬럼 {len(t.columns)}개"))
        lines.append("")
        if self.struct_notes:
            lines.append(("구조 정리", ""))
            for n in self.struct_notes:
                lines.append(("", n))
            lines.append("")
        lines.append(("자동 수정 (변경로그 시트)", f"총 {sum(self.change_counts.values()):,}건"))
        for k, v in self.change_counts.most_common():
            lines.append((f"  {k}", f"{v:,}건"))
        lines.append("")
        lines.append(("제거된 행 (제거된행 시트)", f"총 {sum(self.removed_counts.values()):,}행"))
        for k, v in self.removed_counts.most_common():
            lines.append((f"  {k}", f"{v:,}행"))
        lines.append("")
        lines.append(("검토 필요 (검토필요 시트, 데이터에서 노란색 칸)", f"총 {sum(self.issue_counts.values()):,}건"))
        for k, v in self.issue_counts.most_common():
            lines.append((f"  {k}", f"{v:,}건"))
        lines.append("")
        lines.append(("적용한 옵션", ""))
        lines.append(("  개인정보 마스킹", "켬" if self.opts.mask_pii else "끔 (검토필요에만 표시)"))
        lines.append(("  같은 ID 중복 행 정리", "켬" if self.opts.dedupe_keys else "끔 (검토필요에만 표시)"))
        lines.append(("  시간대 → KST 변환", "켬" if self.opts.to_kst else "끔"))
        return lines

    def summary_text(self):
        out = []
        for line in self.summary_lines():
            if isinstance(line, tuple):
                a, b = (line + ("",))[:2]
                out.append(f"{a}  {b}".rstrip() if a else f"    {b}")
            else:
                out.append(line)
        return "\n".join(out)


# ---------------------------------------------------------------------------
# 1. 구조 정리
# ---------------------------------------------------------------------------

def step_structure(t, ctx: Ctx):
    # 컬럼명 정리
    new_cols, seen = [], Counter()
    header_rn = (t.rownums[0] - 1) if t.rownums else 1
    for i, c in enumerate(t.columns):
        if rules.is_blank(c):
            name = f"column_{i + 1}"
        else:
            name = rules.normalize_text(rules.display(c)).replace("\n", " ")
        if not rules.is_blank(c) and name != str(c):
            ctx.change(t, header_rn, name, c, name, "컬럼명 공백·특수문자 정리")
        seen[name] += 1
        if seen[name] > 1:
            dup = f"{name}_{seen[name]}"
            ctx.struct_notes.append(f"[{t.name}] 컬럼명 '{name}' 중복 → '{dup}'(으)로 변경")
            name = dup
        new_cols.append(name)
    original_blank = [rules.is_blank(c) for c in t.columns]
    t.columns = new_cols

    # 완전히 빈 열 제거 (헤더도 값도 없는 열) / 값만 없는 열은 알림
    keep = []
    for ci, col in enumerate(t.columns):
        has_data = any(not rules.is_blank(r[ci]) for r in t.rows)
        if not has_data and original_blank[ci]:
            continue
        if not has_data:
            ctx.struct_notes.append(f"[{t.name}] '{col}' 컬럼은 값이 하나도 없음")
        keep.append(ci)
    if len(keep) != len(t.columns):
        ctx.struct_notes.append(f"[{t.name}] 헤더와 값이 모두 없는 빈 열 {len(t.columns) - len(keep)}개 제거")
        t.columns = [t.columns[i] for i in keep]
        t.rows = [[r[i] for i in keep] for r in t.rows]
    if any(c.startswith("column_") for c in t.columns):
        ctx.struct_notes.append(f"[{t.name}] 이름 없는 컬럼에 column_N 이름을 붙임")

    # 빈 행 / 반복 헤더 / 합계 행 제거
    header_keys = [rules.compact_key(c) for c in t.columns]
    keep_idx = []
    for i, row in enumerate(t.rows):
        nn = [v for v in row if not rules.is_blank(v)]
        if not nn:
            ctx.remove(t, i, "빈 행", "빈 행")
            continue
        same = sum(1 for v, h in zip(row, header_keys)
                   if not rules.is_blank(v) and rules.compact_key(rules.display(v)) == h)
        if same >= max(2, 0.8 * len(nn)):
            ctx.remove(t, i, "중간에 반복된 헤더 행", "헤더와 같은 내용의 행")
            continue
        first = [rules.display(v).strip().lower() for v in nn[:2] if isinstance(v, str)]
        if any(f in rules.TOTAL_ROW_TOKENS for f in first):
            ctx.remove(t, i, "합계·소계 행", f"합계·소계 행 ('{first[0]}')")
            continue
        keep_idx.append(i)
    _keep_rows(t, keep_idx)

    for rn, msg in t.row_issues:
        if rn in t.rownums:
            ctx.issue(t, rn, None, None, "컬럼 밀림 의심", msg)
    for rn, ci in t.formula_missing:
        if rn in t.rownums and ci < len(t.columns):
            ctx.issue(t, rn, t.columns[ci], None, "수식 계산값 없음", "엑셀에서 열어 재계산 후 다시 저장 필요")
    for n in t.notes:
        ctx.struct_notes.append(f"[{t.name}] {n}")


def _keep_rows(t, keep_idx):
    t.rows = [t.rows[i] for i in keep_idx]
    t.rownums = [t.rownums[i] for i in keep_idx]


# ---------------------------------------------------------------------------
# 2. 셀 정규화 (전 컬럼 공통)
# ---------------------------------------------------------------------------

def step_cells(t, ctx: Ctx):
    for i, row in enumerate(t.rows):
        rn = t.rownums[i]
        for ci, v in enumerate(row):
            col = t.columns[ci]
            if isinstance(v, float) and v != v:
                row[ci] = None
                continue
            if not isinstance(v, str):
                continue
            if rules.is_excel_error(v):
                ctx.issue(t, rn, col, v, "엑셀 오류값", "원본 수식 오류 → 빈값으로 바꿈")
                ctx.change(t, rn, col, v, None, "엑셀 오류값(#N/A 등) 제거")
                row[ci] = None
                continue
            new = rules.normalize_text(v)
            if new != v:
                ctx.change(t, rn, col, v, new, "텍스트 정리(공백·전각·제로폭·HTML)")
            if rules.is_missing_token(new):
                if new != "":
                    ctx.change(t, rn, col, new, None, "결측 표현 통일(NULL·N/A·- 등 → 빈값)")
                new = None
            elif rules.has_mojibake(new):
                ctx.issue(t, rn, col, new, "인코딩 깨짐 의심", "원본 인코딩 확인 필요")
            row[ci] = new


# ---------------------------------------------------------------------------
# 3. 컬럼 유형 추정
# ---------------------------------------------------------------------------

def infer_type(col: str, values: list) -> str:
    vals = [v for v in values if v is not None]
    if not vals:
        return "empty"
    n = len(vals)
    h = {k: bool(rx.search(col)) for k, rx in HINT.items()}
    sample = vals if n <= 3000 else vals[:: max(1, n // 3000)]
    m = len(sample)

    def ratio(pred):
        return sum(1 for v in sample if pred(v)) / m

    strs = [v for v in sample if isinstance(v, str)]
    date_ratio = ratio(lambda v: rules.parse_date(v, allow_serial=h["date"])[0] is not None)
    num_ratio = ratio(lambda v: rules.parse_number(v) is not None)
    email_ratio = ratio(lambda v: isinstance(v, str) and bool(rules.EMAIL_FULL.match(v.strip())))
    url_ratio = ratio(lambda v: isinstance(v, str) and bool(re.match(r"^\s*(https?://|www\.)", v, re.I)))
    uniq = len(set(rules.display(v) for v in vals))
    avg_len = sum(len(s) for s in strs) / len(strs) if strs else 0

    if h["date"] and date_ratio >= 0.5:
        return "date"
    if h["id"] and not h["date"]:
        return "id"
    if email_ratio >= 0.5 or (h["email"] and email_ratio >= 0.3):
        return "email"
    if url_ratio >= 0.5 or (h["url"] and url_ratio >= 0.3):
        return "url"
    if date_ratio >= 0.8 and strs:
        return "date"
    lowered = {rules.display(v).strip().lower() for v in vals}
    if lowered <= (rules.BOOL_TRUE | rules.BOOL_FALSE):
        if h["bool"] or any(not x.isdigit() for x in lowered):
            return "bool"
    if num_ratio >= 0.8 or (h["count"] and num_ratio >= 0.5):
        return "number"
    if h["text"] or avg_len > 40:
        return "text"
    if h["name"]:
        return "name"
    if h["category"] or (n >= 5 and uniq <= 50 and uniq / n <= 0.5):
        return "category"
    return "string"


# ---------------------------------------------------------------------------
# 4. 유형별 정제
# ---------------------------------------------------------------------------

def _col_values(t, ci):
    return [r[ci] for r in t.rows]


def clean_date(t, ci, ctx):
    col = t.columns[ci]
    now = datetime.now()
    all_midnight = True
    for i, row in enumerate(t.rows):
        v = row[ci]
        if v is None:
            continue
        rn = t.rownums[i]
        dt, note = rules.parse_date(v, allow_serial=True, to_kst=ctx.opts.to_kst)
        if dt is None:
            ctx.issue(t, rn, col, v, "날짜 형식 오류", note or "날짜로 인식할 수 없는 값")
            continue
        dt = dt.replace(microsecond=0)
        same_text = isinstance(v, str) and v.strip() in (dt.strftime("%Y-%m-%d %H:%M:%S"), dt.strftime("%Y-%m-%d"))
        if not same_text and (not isinstance(v, datetime) or v != dt):
            rule = "날짜 형식 통일" + (f" ({note})" if note else "")
            ctx.change(t, rn, col, v, dt, rule)
        if note and ("해석" in note):
            ctx.issue(t, rn, col, v, "날짜 순서 모호", note)
        row[ci] = dt
        if dt.time() != datetime.min.time():
            all_midnight = False
        if dt > now + timedelta(days=1):
            ctx.issue(t, rn, col, dt, "미래 날짜", "")
        elif dt.year < 1990:
            ctx.issue(t, rn, col, dt, "비정상적으로 오래된 날짜", "1990년 이전")
    t.col_formats[col] = "yyyy-mm-dd" if all_midnight else "yyyy-mm-dd hh:mm:ss"


def clean_id(t, ci, ctx):
    col = t.columns[ci]
    zero_led_lens = []
    for i, row in enumerate(t.rows):
        v = row[ci]
        rn = t.rownums[i]
        if isinstance(v, float):
            if v.is_integer():
                row[ci] = int(v)
            else:
                ctx.issue(t, rn, col, v, "ID 형식 오류", "ID에 소수점 값")
        elif isinstance(v, str):
            if re.fullmatch(r"\d+\.0+", v):
                new = v.split(".")[0]
                ctx.change(t, rn, col, v, new, "ID 소수점(.0) 제거")
                row[ci] = new
            elif re.fullmatch(r"\d(\.\d+)?[eE]\+?\d+", v):
                ctx.issue(t, rn, col, v, "ID 손상(지수 표기)", "엑셀이 긴 숫자를 1.23E+15 형태로 바꿈 - 원본 확인 필요")
            elif re.fullmatch(r"0\d+", v):
                zero_led_lens.append(len(v))
    if zero_led_lens:
        L = Counter(zero_led_lens).most_common(1)[0][0]
        for i, row in enumerate(t.rows):
            v = row[ci]
            s = str(v) if isinstance(v, int) or (isinstance(v, str) and v.isdigit()) else None
            if s is not None and len(s) < L and not s.startswith("0"):
                ctx.issue(t, t.rownums[i], col, v, "앞자리 0 손실 의심",
                          f"다른 ID는 {L}자리(0으로 시작) - 예: {s.zfill(L)}")


def clean_number(t, ci, ctx):
    col = t.columns[ci]
    is_count = bool(HINT["count"].search(col))
    nums = []
    for i, row in enumerate(t.rows):
        v = row[ci]
        if v is None:
            continue
        rn = t.rownums[i]
        n = rules.parse_number(v)
        if n is None:
            ctx.issue(t, rn, col, v, "숫자 형식 오류", "숫자로 인식할 수 없는 값")
            continue
        n = rules.tidy_number(n)
        if isinstance(v, str) and rules.display(n) != v.strip():
            ctx.change(t, rn, col, v, n, "숫자 형식 통일(쉼표·단위·만/K 표기)")
        row[ci] = n
        nums.append((i, n))
        if is_count and n < 0:
            ctx.issue(t, rn, col, n, "음수 값", "수량·횟수 컬럼에 음수")
        if is_count and isinstance(n, float) and not n.is_integer():
            ctx.issue(t, rn, col, n, "소수점 값", "횟수 컬럼에 소수점")


def outlier_bounds(values, k):
    """IQR 기준 정상 범위 (lo, hi). 값이 10개 미만이거나 IQR=0 이면 None."""
    if len(values) < 10:
        return None
    s = sorted(values)
    q1, q3 = s[len(s) // 4], s[(3 * len(s)) // 4]
    iqr = q3 - q1
    if iqr <= 0:
        return None
    return q1 - k * iqr, q3 + k * iqr


def step_outliers(t, ctx: Ctx):
    """중복 제거 뒤 남은 값으로 숫자 컬럼 이상치 표시."""
    for ci, col in enumerate(t.columns):
        if t.col_types.get(col) != "number":
            continue
        is_count = bool(HINT["count"].search(col))
        k = ctx.opts.outlier_k_count if is_count else ctx.opts.outlier_k  # 조회수 등은 꼬리가 길어 기준을 넓게
        nums = [(i, r[ci]) for i, r in enumerate(t.rows)
                if isinstance(r[ci], (int, float)) and not isinstance(r[ci], bool)]
        b = outlier_bounds([n for _, n in nums], k)
        if not b:
            continue
        lo, hi = b
        for i, n in nums:
            if n > hi or n < lo:
                ctx.issue(t, t.rownums[i], col, n, "이상치 의심",
                          f"일반 범위 {rules.display(rules.tidy_number(lo))} ~ {rules.display(rules.tidy_number(hi))} 밖")


def step_typos(t, ctx: Ctx):
    """중복 제거 뒤 남은 값으로 오타·유사 표기 의심 표시."""
    for ci, col in enumerate(t.columns):
        if t.col_types.get(col) not in ("name", "category"):
            continue
        counts = Counter(r[ci] for r in t.rows if isinstance(r[ci], str))
        suspects = similar_pairs(counts, ctx.opts.sim_threshold)
        if not suspects:
            continue
        for i, row in enumerate(t.rows):
            v = row[ci]
            if v in suspects:
                common, ratio = suspects[v]
                ctx.issue(t, t.rownums[i], col, v, "오타·유사 표기 의심",
                          f"'{common}'({counts[common]}건)와 비슷함 (유사도 {ratio:.2f})")


def clean_bool(t, ci, ctx):
    col = t.columns[ci]
    for i, row in enumerate(t.rows):
        v = row[ci]
        if v is None:
            continue
        b = rules.parse_bool(rules.display(v))
        if b is None:
            ctx.issue(t, t.rownums[i], col, v, "Y/N 값 오류", "")
        elif b != v:
            ctx.change(t, t.rownums[i], col, v, b, "Y/N 표기 통일")
            row[ci] = b


def clean_url(t, ci, ctx):
    col = t.columns[ci]
    for i, row in enumerate(t.rows):
        v = row[ci]
        if v is None:
            continue
        new, ok = rules.normalize_url(rules.display(v))
        if not ok:
            ctx.issue(t, t.rownums[i], col, v, "URL 형식 오류", "http(s):// 로 시작하지 않거나 도메인이 없음")
        if new != v:
            ctx.change(t, t.rownums[i], col, v, new, "URL 정리(공백·추적 파라미터·끝 / 제거)")
            row[ci] = new


def clean_email(t, ci, ctx):
    col = t.columns[ci]
    for i, row in enumerate(t.rows):
        v = row[ci]
        if v is None:
            continue
        new = rules.display(v).strip().replace(" ", "").lower()
        if new != v:
            ctx.change(t, t.rownums[i], col, v, new, "이메일 소문자·공백 정리")
            row[ci] = new
        if not rules.EMAIL_FULL.match(new):
            ctx.issue(t, t.rownums[i], col, v, "이메일 형식 오류", "")


def clean_labels(t, ci, ctx):
    """범주·이름: 대소문자/띄어쓰기만 다른 표기 통일 + 오타 의심 표시."""
    col = t.columns[ci]
    counts = Counter(v for v in _col_values(t, ci) if isinstance(v, str))
    groups = defaultdict(list)
    for val, cnt in counts.items():
        groups[rules.compact_key(val)].append((val, cnt))
    mapping = {}
    for key, members in groups.items():
        if len(members) < 2 or not key:
            continue
        members.sort(key=lambda x: -x[1])
        canon = members[0][0]
        for val, _ in members[1:]:
            mapping[val] = canon
    for i, row in enumerate(t.rows):
        v = row[ci]
        if v in mapping:
            ctx.change(t, t.rownums[i], col, v, mapping[v], "표기 통일(대소문자·띄어쓰기·기호 차이)")
            row[ci] = mapping[v]


def similar_pairs(counts: Counter, min_ratio: float) -> dict:
    """오타 의심 후보: {드문 표기: (비슷한 주 표기, 유사도)}.

    자모 단위 유사도가 min_ratio 이상이고, 드문 표기가 주 표기보다 3배 이상 적게
    (또는 1건 vs 2건 이상) 나오는 경우. 드문 표기마다 가장 비슷한 주 표기 하나.
    """
    from difflib import SequenceMatcher

    vals = [v for v, _ in counts.most_common(3000)]
    commons = [v for v in vals if counts[v] >= 2][:300]
    jamo_of = {v: rules.jamo(v.lower()) for v in vals}
    out = {}
    for rare in vals:
        jr, cr = jamo_of[rare], counts[rare]
        if len(jr) < 4:
            continue
        best = None
        for common in commons:
            cc = counts[common]
            if common == rare or not (cc >= 3 * cr or (cr == 1 and cc >= 2)):
                continue
            jc = jamo_of[common]
            if abs(len(jc) - len(jr)) > 2:
                continue
            sm = SequenceMatcher(None, jr, jc)
            if sm.real_quick_ratio() < min_ratio or sm.quick_ratio() < min_ratio:
                continue
            r = sm.ratio()
            if r >= min_ratio and (best is None or r > best[1]):
                best = (common, r)
        if best:
            out[rare] = best
    return out


CLEANERS = {
    "date": clean_date, "id": clean_id, "number": clean_number, "bool": clean_bool,
    "url": clean_url, "email": clean_email, "category": clean_labels, "name": clean_labels,
}


def step_types(t, ctx: Ctx):
    for ci, col in enumerate(t.columns):
        typ = infer_type(col, _col_values(t, ci))
        t.col_types[col] = typ
        fn = CLEANERS.get(typ)
        if fn:
            fn(t, ci, ctx)


# ---------------------------------------------------------------------------
# 5. 텍스트 품질 검사
# ---------------------------------------------------------------------------

def step_text(t, ctx: Ctx, csv_output: bool):
    for ci, col in enumerate(t.columns):
        typ = t.col_types.get(col)
        pii_check = typ in ("text", "string", "name", "category")
        for i, row in enumerate(t.rows):
            v = row[ci]
            if not isinstance(v, str):
                continue
            rn = t.rownums[i]
            if typ == "text":
                if len(v) >= rules.EXCEL_CELL_LIMIT - 10:
                    ctx.issue(t, rn, col, v[:50], "본문 잘림 의심", "엑셀 셀 최대 길이(32,767자)에 도달")
                elif len(v) > 20 and (v.endswith("...") or v.endswith("…")):
                    ctx.issue(t, rn, col, v[-50:], "본문 잘림 의심", "'...'로 끝남")
                low = v.lower()
                if len(v) < 40 and any(p in low for p in rules.PLACEHOLDER_TEXTS):
                    ctx.issue(t, rn, col, v, "의미 없는 본문", "삭제·비밀글 등 안내 문구")
                urls = rules.URL_IN_TEXT.findall(v)
                if re.search(r"(.)\1{9,}", v) or (urls and max(Counter(urls).values()) >= 3):
                    ctx.issue(t, rn, col, v[:80], "스팸·반복 의심", "같은 글자나 링크가 반복됨")
            if pii_check:
                kinds = rules.find_pii(v)
                if kinds:
                    if ctx.opts.mask_pii:
                        new = rules.mask_pii(v)
                        ctx.change(t, rn, col, v, new, "개인정보 마스킹")
                        row[ci] = v = new
                    else:
                        ctx.issue(t, rn, col, v[:80], "개인정보 포함", ", ".join(kinds))
            if rules.looks_like_formula(v):
                if csv_output:
                    new = "'" + v
                    ctx.change(t, rn, col, v, new, "수식 실행 방지(앞에 ' 추가)")
                    row[ci] = new
                elif v.startswith("="):
                    ctx.issue(t, rn, col, v, "수식처럼 보이는 텍스트", "텍스트로 저장함 (실행되지 않음)")


# ---------------------------------------------------------------------------
# 6. 필드 간 정합성
# ---------------------------------------------------------------------------

def step_cross(t, ctx: Ctx):
    cols = t.columns
    types = t.col_types
    idx = {c: i for i, c in enumerate(cols)}

    dates = [c for c in cols if types.get(c) == "date"]
    created = [c for c in dates if HINT["created"].search(c)]
    updated = [c for c in dates if HINT["updated"].search(c)]
    for c1 in created:
        for c2 in updated:
            if c1 == c2:
                continue
            for i, row in enumerate(t.rows):
                a, b = row[idx[c1]], row[idx[c2]]
                if isinstance(a, datetime) and isinstance(b, datetime) and b < a:
                    ctx.issue(t, t.rownums[i], c2, b, "날짜 순서 오류", f"'{c2}'가 '{c1}'({rules.display(a)})보다 앞섬")

    nums = [c for c in cols if types.get(c) == "number"]
    views = [c for c in nums if HINT["views"].search(c)]
    engage = [c for c in nums if HINT["engage"].search(c) and c not in views]
    for vc in views:
        for ec in engage:
            for i, row in enumerate(t.rows):
                a, b = row[idx[vc]], row[idx[ec]]
                if isinstance(a, (int, float)) and isinstance(b, (int, float)) and b > a:
                    ctx.issue(t, t.rownums[i], ec, b, "지표 모순", f"'{ec}'가 '{vc}'({rules.display(a)})보다 큼")

    # ID ↔ 이름 일대일 확인 (author_id ↔ author 처럼 이름이 이어지는 컬럼 쌍)
    for c in cols:
        if types.get(c) != "id":
            continue
        m = re.match(r"^(.*?)[\s_\-.]*(id|아이디|번호|no|코드|code)$", c, re.I)
        prefix = rules.compact_key(m.group(1)) if m else ""
        if not prefix:
            continue
        for d in cols:
            if d == c or types.get(d) not in ("name", "string", "category"):
                continue
            if not rules.compact_key(d).startswith(prefix):
                continue
            names = defaultdict(Counter)
            for row in t.rows:
                if row[idx[c]] is not None and row[idx[d]] is not None:
                    names[row[idx[c]]][row[idx[d]]] += 1
            bad = {k: v for k, v in names.items() if len(v) > 1}
            for i, row in enumerate(t.rows):
                k = row[idx[c]]
                if k in bad:
                    main = bad[k].most_common(1)[0][0]
                    if row[idx[d]] != main:
                        ctx.issue(t, t.rownums[i], d, row[idx[d]], "ID-이름 불일치",
                                  f"같은 {c}({rules.display(k)})의 주 이름은 '{main}'")

    # 내용이 완전히 같은 컬럼
    for a in range(len(cols)):
        for b in range(a + 1, len(cols)):
            col_a = [r[a] for r in t.rows]
            if any(v is not None for v in col_a) and col_a == [r[b] for r in t.rows]:
                ctx.struct_notes.append(f"[{t.name}] '{cols[a]}'와 '{cols[b]}' 컬럼의 값이 완전히 같음 (중복 컬럼 의심)")


# ---------------------------------------------------------------------------
# 7. 중복
# ---------------------------------------------------------------------------

def _pick_key_column(t):
    n = len(t.rows)
    if n == 0:
        return None
    cands = []
    for ci, c in enumerate(t.columns):
        if t.col_types.get(c) != "id":
            continue
        vals = [r[ci] for r in t.rows if r[ci] is not None]
        if len(vals) < 0.9 * n:
            continue
        uniq = len(set(vals)) / len(vals)
        if uniq >= 0.8:
            score = uniq + (0.5 if re.search(r"(post|게시|글|article|^id$|^no$)", c, re.I) else 0)
            cands.append((score, ci))
    return max(cands)[1] if cands else None


def _row_quality(t, row):
    filled = sum(1 for v in row if v is not None)
    latest = max((v for v in row if isinstance(v, datetime)), default=datetime.min)
    return (filled, latest)


def step_duplicates(t, ctx: Ctx):
    # 7-1. 완전 중복
    seen = {}
    keep = []
    for i, row in enumerate(t.rows):
        key = tuple(rules.display(v) for v in row)
        if key in seen:
            ctx.remove(t, i, "완전 중복 행", f"완전 중복 ({seen[key]}행과 동일)")
        else:
            seen[key] = t.rownums[i]
            keep.append(i)
    _keep_rows(t, keep)

    # 7-2. ID 중복
    kc = _pick_key_column(t)
    if kc is not None:
        col = t.columns[kc]
        groups = defaultdict(list)
        for i, row in enumerate(t.rows):
            if row[kc] is not None:
                groups[row[kc]].append(i)
        drop = set()
        for k, idxs in groups.items():
            if len(idxs) < 2:
                continue
            best = max(idxs, key=lambda i: (_row_quality(t, t.rows[i]), -i))
            for i in idxs:
                if i == best:
                    continue
                if ctx.opts.dedupe_keys:
                    ctx.remove(t, i, f"ID 중복", f"{col}={rules.display(k)} 중복 - 정보가 더 많거나 최신인 {t.rownums[best]}행 유지")
                    drop.add(i)
                else:
                    ctx.issue(t, t.rownums[i], col, k, "ID 중복", f"{t.rownums[best]}행과 같은 ID, 다른 내용")
        if drop:
            _keep_rows(t, [i for i in range(len(t.rows)) if i not in drop])

    # 7-3. URL 중복 (쿼리·http/https·끝 / 차이 무시)
    for ci, c in enumerate(t.columns):
        if t.col_types.get(c) != "url":
            continue
        first = {}
        for i, row in enumerate(t.rows):
            v = row[ci]
            if not isinstance(v, str):
                continue
            k = rules.url_dedupe_key(v)
            if k in first:
                ctx.issue(t, t.rownums[i], c, v, "URL 중복", f"{first[k]}행과 같은 글로 보임")
            else:
                first[k] = t.rownums[i]

    # 7-4. 내용 중복 의심 (ID·숫자는 다르지만 제목·작성자·날짜·본문이 같은 행)
    fcols = [ci for ci, c in enumerate(t.columns) if t.col_types.get(c) in ("text", "name", "date", "category", "string")]
    if len(fcols) >= 2:
        first = {}
        for i, row in enumerate(t.rows):
            parts = [re.sub(r"[^0-9a-z가-힣]", "", rules.display(row[ci]).lower()) if row[ci] is not None else ""
                     for ci in fcols]
            if sum(1 for p in parts if p) < 2:
                continue
            k = "|".join(parts)
            if k in first:
                ctx.issue(t, t.rownums[i], None, None, "내용 중복 의심",
                          f"{first[k]}행과 제목·작성자·날짜·본문 등이 같음 (ID나 숫자만 다름)")
            else:
                first[k] = t.rownums[i]


# ---------------------------------------------------------------------------
# 8. 컬럼 프로필
# ---------------------------------------------------------------------------

def step_profile(t, ctx: Ctx):
    n = len(t.rows)
    for ci, c in enumerate(t.columns):
        vals = [r[ci] for r in t.rows if r[ci] is not None]
        typ = t.col_types.get(c, "string")
        nums = [v for v in vals if isinstance(v, (int, float)) and not isinstance(v, bool)]
        dts = [v for v in vals if isinstance(v, datetime)]
        mn = mx = None
        if typ == "number" and nums:
            mn, mx = min(nums), max(nums)
        elif typ == "date" and dts:
            mn, mx = min(dts), max(dts)
        zeros = sum(1 for v in nums if v == 0) if typ == "number" else None
        top = ""
        if typ in ("category", "bool", "name"):
            top = ", ".join(f"{rules.display(k)}({v})" for k, v in Counter(vals).most_common(5))
        ctx.profile.append((t.name, c, TYPE_KO.get(typ, typ), len(vals), n - len(vals),
                            (n - len(vals)) / n if n else 0, len(set(rules.display(v) for v in vals)),
                            mn, mx, zeros, top))


# ---------------------------------------------------------------------------
# 실행
# ---------------------------------------------------------------------------

def _drop_issues_of_removed_rows(ctx: Ctx):
    """제거된 행에 달린 검토 항목은 _제거된행 시트에서 볼 수 있으므로 검토필요에서 뺀다."""
    removed = {(name, rn) for name, rn, _r, _v in ctx.removed}
    if not removed or len(ctx.issues) >= MAX_ISSUES:
        return
    ctx.issues = [it for it in ctx.issues if (it[0], it[1]) not in removed]
    ctx.issue_counts = Counter(it[4] for it in ctx.issues)


def cleanse_file(path: str, opts: Options | None = None, progress=None, save: bool = True) -> Result:
    import openpyxl

    opts = opts or Options()
    say = progress or (lambda msg: None)
    ext = os.path.splitext(path)[1].lower()
    if ext not in fileio.SUPPORTED_EXT:
        raise ValueError(f"지원하지 않는 형식입니다 ({ext}). CSV, TSV, XLSX, XLSM, XLS 파일을 넣어주세요.")
    csv_input = ext in fileio.CSV_EXT

    say("파일 읽는 중…")
    tables, meta = fileio.read_any(path)
    ctx = Ctx(path, opts)
    ctx.tables = tables

    for t in tables:
        say(f"[{t.name}] 구조 정리")
        step_structure(t, ctx)
        say(f"[{t.name}] 셀 정규화")
        step_cells(t, ctx)
        say(f"[{t.name}] 컬럼 유형별 정제")
        step_types(t, ctx)
        say(f"[{t.name}] 텍스트 품질 검사")
        step_text(t, ctx, csv_output=csv_input)
        say(f"[{t.name}] 필드 간 정합성 검사")
        step_cross(t, ctx)
        say(f"[{t.name}] 중복 처리")
        step_duplicates(t, ctx)
        say(f"[{t.name}] 이상치·오타 검사")
        step_outliers(t, ctx)
        step_typos(t, ctx)
        step_profile(t, ctx)
    _drop_issues_of_removed_rows(ctx)

    if not save:
        return Result(source=path, outputs=[], summary=ctx.summary_text(), ctx=ctx, tables=tables)

    say("결과 저장 중…")
    data_path, report_path = fileio.output_paths(path)
    st = fileio._styles()
    outputs = []
    if csv_input:
        delim = meta.get("delimiter", ",")
        outputs.append(fileio.write_csv(data_path, tables[0], delimiter=delim))
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        fileio.write_report_sheets(wb, ctx, tables, set(), st, os.path.basename(path))
        outputs.append(fileio.save_workbook(wb, report_path))
    else:
        wb = openpyxl.Workbook()
        wb.remove(wb.active)
        used = set()
        fileio.write_data_tables(wb, tables, used, st)
        fileio.write_report_sheets(wb, ctx, tables, used, st, os.path.basename(path))
        outputs.append(fileio.save_workbook(wb, data_path))
    say("완료")
    return Result(source=path, outputs=outputs, summary=ctx.summary_text(), ctx=ctx, tables=tables)
