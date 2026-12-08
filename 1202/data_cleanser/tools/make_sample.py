"""대시보드 시연용 '지저분한 게시글' 샘플 엑셀 생성 (실제 데이터 아님).

실행: python tools/make_sample.py [출력경로]   (기본: samples/sample_posts.xlsx)
"""

import os
import random
import sys
from datetime import datetime, timedelta

import openpyxl

random.seed(1202)
N = 3000

AUTHORS = ["홍길동", "김철수", "이영희", "박민수", "최지우", "정다은", "강호동", "윤서연", "장민호", "임수빈",
           "한지민", "오세훈", "서지혜", "신동엽", "권나라", "황보람", "안재현", "송하늘", "유재석", "전소민",
           "Admin", "manager01", "bluesky", "coffee_lover", "seoul_kim"]
TYPO = {"홍길동": "홍길똥", "김철수": "김철슈", "이영희": "이영히", "박민수": "박민쑤", "유재석": "유재썩",
        "coffee_lover": "cofee_lover", "bluesky": "blueskyy"}
CASE = {"Admin": ["admin", "ADMIN", "Admin "], "manager01": ["Manager01", "manager 01"]}
CATS = ["공지", "자유", "질문", "후기", "이벤트"]
CAT_VARIANTS = {"자유": ["자유 ", " 자유", "자 유"], "질문": ["질문 ", "질 문"], "후기": ["후기  "],
                "공지": ["공지​"], "이벤트": ["이벤트 ", "이 벤트"]}
CAT_TYPO = {"이벤트": "이벤투", "후기": "후귀"}
WORDS = ["오늘", "날씨", "정말", "좋네요", "질문", "있습니다", "후기", "남깁니다", "추천", "부탁드려요", "감사합니다",
         "공유", "합니다", "확인", "필요", "이벤트", "참여", "방법", "문의", "드립니다", "맛집", "여행", "주말"]


def author_name(a):
    r = random.random()
    if a in TYPO and r < 0.04:
        return TYPO[a]
    if a in CASE and r < 0.25:
        return random.choice(CASE[a])
    if r < 0.03:
        return a + " "
    return a


def category():
    c = random.choices(CATS, weights=[5, 40, 25, 20, 10])[0]
    r = random.random()
    if c in CAT_TYPO and r < 0.01:
        return CAT_TYPO[c]
    if c in CAT_VARIANTS and r < 0.08:
        return random.choice(CAT_VARIANTS[c])
    return c


def date_text(dt):
    r = random.random()
    if r < 0.55:
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    if r < 0.70:
        return f"{dt.year}.{dt.month}.{dt.day}"
    if r < 0.80:
        ap = "오후" if dt.hour >= 12 else "오전"
        h = dt.hour - 12 if dt.hour > 12 else dt.hour
        return f"{dt.year}년 {dt.month}월 {dt.day}일 {ap} {h}시 {dt.minute}분"
    if r < 0.88:
        return (dt - timedelta(hours=9)).strftime("%Y-%m-%dT%H:%M:%SZ")
    if r < 0.96:
        return (dt - datetime(1899, 12, 30)).days + round((dt.hour * 60 + dt.minute) / 1440, 4)
    if r < 0.98:
        return random.choice(["3시간 전", "방금", "2일 전", "어제"])
    return f"{dt.month}월 {dt.day}일"


def views_text(v):
    r = random.random()
    if r < 0.25 and v >= 1000:
        return f"{v:,}"
    if r < 0.30 and v >= 10000:
        return f"{v / 10000:.1f}만"
    if r < 0.34 and v >= 1000:
        return f"{v / 1000:.1f}K"
    if r < 0.37:
        return f"{v}회"
    if r < 0.39:
        return random.choice(["N/A", "-", "NULL", ""])
    if r < 0.395:
        return -v
    return v


def body():
    text = " ".join(random.choices(WORDS, k=random.randint(4, 30)))
    r = random.random()
    if r < 0.05:
        text = text.replace(" ", "&nbsp;", 2) + "<br>추가 내용"
    elif r < 0.08:
        text += f" 연락처 010-{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
    elif r < 0.10:
        text = random.choice(["삭제된 게시글입니다", "비밀글입니다", "관리자에 의해 삭제된 글"])
    elif r < 0.12:
        text = "ㅋ" * random.randint(12, 30) + " http://spam.example/x http://spam.example/x http://spam.example/x"
    elif r < 0.15:
        text = text + "..."
    elif r < 0.16:
        text = random.choice(["#N/A", "#REF!", "#VALUE!"])
    elif r < 0.17:
        text = "=" + text
    return text


def url(pid):
    r = random.random()
    base = f"https://community.example.com/post/{pid}"
    if r < 0.15:
        return base + "?utm_source=newsletter&utm_medium=email"
    if r < 0.22:
        return f"www.community.example.com/post/{pid}/"
    if r < 0.25:
        return f"community.example.com/post/{pid}"
    if r < 0.27:
        return f" {base} "
    return base


def main(out):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "posts"
    ws.append(["커뮤니티 게시글 추출 (샘플)"])
    ws.append([])
    header = ["게시글ID", "제목 ", "본문", "작성자ID", "작성자", "카테고리", "작성일시", "수정일시",
              "조회수", "좋아요", "댓글수", "URL", "공개여부"]
    ws.append(header)
    rows = []
    start = datetime(2024, 1, 1)
    author_ids = {a: f"u{i + 1:03d}" for i, a in enumerate(AUTHORS)}
    weights = [random.paretovariate(1.2) for _ in AUTHORS]
    for i in range(N):
        pid = 100000 + i
        a = random.choices(AUTHORS, weights=weights)[0]
        dt = start + timedelta(days=random.betavariate(2, 1.3) * 365, minutes=random.randint(0, 1439))
        dt = dt.replace(second=0)
        upd = None
        if random.random() < 0.2:
            upd = dt + timedelta(days=random.randint(0, 20)) if random.random() > 0.08 else dt - timedelta(days=3)
            upd = upd.strftime("%Y-%m-%d")
        if random.random() < 0.004:
            dt = datetime(2099, 1, 1)
        v = int(random.lognormvariate(5.5, 1.3))
        likes = int(v * random.uniform(0.005, 0.08))
        if random.random() < 0.02:
            likes = v + random.randint(1, 50)
        comments = int(likes * random.uniform(0.1, 0.6))
        pub = random.choice(["Y"] * 8 + ["N", "예", "아니오", "TRUE", "FALSE"])
        aid = author_ids[a]
        if random.random() < 0.01:
            aid = random.choice(list(author_ids.values()))   # ID-이름 불일치
        rows.append([str(pid), " ".join(random.choices(WORDS, k=random.randint(2, 6))), body(), aid,
                     author_name(a), category(), date_text(dt), upd, views_text(v),
                     likes, comments, url(pid), pub])
    # 완전 중복 / ID 중복(수정본) / 내용 중복
    for _ in range(90):
        rows.insert(random.randint(0, len(rows)), list(random.choice(rows)))
    for _ in range(60):
        r = list(random.choice(rows))
        r[2] = r[2] + " (수정)"
        r[7] = "2024-12-30"
        rows.insert(random.randint(0, len(rows)), r)
    for _ in range(30):
        r = list(random.choice(rows))
        r[0] = str(200000 + random.randint(0, 99999))
        r[11] = f"https://community.example.com/post/{r[0]}"
        rows.insert(random.randint(0, len(rows)), r)
    # 빈 행·반복 헤더·합계 행
    for _ in range(25):
        rows.insert(random.randint(0, len(rows)), [None] * len(header))
    for _ in range(4):
        rows.insert(random.randint(0, len(rows)), [h.strip() for h in header])
    rows.append(["합계", None, None, None, None, None, None, None, 999999, None, None, None, None])
    for r in rows:
        ws.append(r)
        last = ws.max_row
        c = ws.cell(row=last, column=3)
        if isinstance(c.value, str) and c.value.startswith("="):
            c.data_type = "s"
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    wb.save(out)
    print(f"샘플 생성: {out} ({len(rows):,}행)")


if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, "samples", "sample_posts.xlsx"))
