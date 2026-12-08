"""엔진 동작 확인용 테스트. 지저분한 샘플(CSV·XLSX)을 만들어 정제 결과를 검증한다.

실행: python tests/run_tests.py
"""

import csv
import os
import shutil
import sys
import tempfile
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import openpyxl  # noqa: E402

from cleanser import rules  # noqa: E402
from cleanser.engine import Options, cleanse_file  # noqa: E402

HEADER = ["게시글ID", " 제목 ", "본문", "작성자ID", "작성자", "카테고리", "작성일시", "수정일시",
          "조회수", "좋아요", "댓글수", "URL", "공개여부", ""]

ROWS = [
    ["1001", "첫 글", "안녕하세요&nbsp;반갑습니다<br>둘째 줄", "u01", "홍길동", "공지", "2024-01-05 10:00:00", "2024-01-06", "1,234", "10", "3", "https://ex.com/p/1001?utm_source=x", "Y", None],
    ["1002", "두번째​ 글", "본문입니다", "u01", "홍길동", "공지 ", "2024.1.7", "2024.1.6", "1.2만", "20", "5", "www.ex.com/p/1002/", "예", None],
    ["1003", "세번째", "연락처 010-1234-5678 로 주세요", "u02", "김철수", "자유", "2024년 1월 8일 오후 3시 20분", None, "N/A", "5", "2", "https://ex.com/p/1003", "N", None],
    ["1003", "세번째", "연락처 010-1234-5678 로 주세요", "u02", "김철수", "자유", "2024년 1월 8일 오후 3시 20분", None, "N/A", "5", "2", "https://ex.com/p/1003", "N", None],
    ["1004", "네번째", "#N/A", "u03", "Admin", "free", "45300", None, "300회", "500", "1", "https://ex.com/p/1004", "TRUE", None],
    ["1005", "다섯번째", "=HYPERLINK(\"x\")", "u03", "admin", "FREE", "2099-01-01", None, "-5", "1", "0", "ex.com/p/1005", "아니오", None],
    [None, None, None, None, None, None, None, None, None, None, None, None, None, None],
    ["게시글ID", "제목", "본문", "작성자ID", "작성자", "카테고리", "작성일시", "수정일시", "조회수", "좋아요", "댓글수", "URL", "공개여부", None],
    ["1006", "여섯번째", "삭제된 게시글입니다", "u01", "홍길똥", "공지", "3시간 전", None, "40", "2", "0", "https://ex.com/p/1006", "Y", None],
    ["1007", "일곱번째", "ㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋ", "u04", "이영희", "자유", "2024-02-01T01:00:00Z", None, "3.4K", "7", "1", "https://ex.com/p/1007", "Y", None],
    ["1008", "여덟", "글", "u01", "홍길동", "공지", "2024-02-02", None, "100", "1", "1", "https://ex.com/p/1008", "Y", None],
    ["1008", "여덟", "글 (수정)", "u01", "홍길동", "공지", "2024-02-02", "2024-02-03", "120", "2", "1", "https://ex.com/p/1008", "Y", None],
    ["1009", "아홉", "중복 의심 본문", "u05", "박민수", "자유", "2024-02-05", None, "10", "1", "0", "https://ex.com/p/1009", "Y", None],
    ["1010", "아홉", "중복 의심 본문", "u05", "박민수", "자유", "2024-02-05", None, "11", "1", "0", "https://ex.com/p/1010", "Y", None],
    ["합계", None, None, None, None, None, None, None, "9999", None, None, None, None, None],
]


def make_csv(path):
    with open(path, "w", encoding="cp949", newline="") as f:
        w = csv.writer(f)
        w.writerow(HEADER)
        for r in ROWS:
            w.writerow(["" if v is None else v.replace("​", "") for v in r])


def make_xlsx(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "posts"
    ws.append(["게시글 데이터 추출본"])       # 제목 행 (헤더 위)
    ws.append([])
    ws.append(HEADER)
    for r in ROWS:
        ws.append(r)
    ws.cell(row=8, column=7).value = 45300      # 엑셀 일련번호 날짜(숫자)
    ws.cell(row=9, column=3).data_type = "s"    # '=HYPERLINK..' 는 수식이 아닌 텍스트로 입력된 경우
    wb.save(path)


def read_sheet(path, name):
    wb = openpyxl.load_workbook(path)
    ws = wb[name]
    rows = [list(r) for r in ws.iter_rows(values_only=True)]
    return wb, rows


def check(cond, msg):
    print(("  ✔ " if cond else "  ✘ ") + msg)
    if not cond:
        check.failed += 1


check.failed = 0


def test_rules():
    print("[규칙 단위 테스트]")
    check(rules.parse_number("1,234") == 1234, "쉼표 숫자")
    check(rules.parse_number("1.2만") == 12000, "만 단위")
    check(rules.parse_number("3.4K") == 3400, "K 단위")
    check(rules.parse_number("300회") == 300, "단위 접미사")
    check(rules.parse_number("1,2,3") is None, "잘못된 쉼표")
    check(rules.parse_date("2024.1.7")[0] == datetime(2024, 1, 7), "점 구분 날짜")
    check(rules.parse_date("2024년 1월 8일 오후 3시 20분")[0] == datetime(2024, 1, 8, 15, 20), "한글 날짜")
    check(rules.parse_date("2024-02-01T01:00:00Z")[0] == datetime(2024, 2, 1, 10, 0), "UTC → KST")
    check(rules.parse_date(45300, allow_serial=True)[0].date().isoformat() == "2024-01-09", "엑셀 일련번호")
    check(rules.parse_date("3시간 전")[0] is None, "상대 시간은 변환하지 않음")
    check(rules.normalize_text("a  b​&amp;<br>c") == "a b&\nc", "텍스트 정규화")
    check(rules.normalize_url("www.ex.com/a/?utm_source=x&id=3")[0] == "https://www.ex.com/a?id=3", "URL 정리")
    check(rules.mask_pii("010-1234-5678") == "010-****-5678", "전화번호 마스킹")
    check(rules.similarity("홍길동", "홍길똥") >= 0.85, "자모 유사도")


def test_xlsx(tmp):
    print("[XLSX 통합 테스트]")
    src = os.path.join(tmp, "posts_test.xlsx")
    make_xlsx(src)
    res = cleanse_file(src, Options())
    out = res.outputs[0]
    check(os.path.basename(out) == "posts_test_cleansed.xlsx", "출력 파일명 = 원본_cleansed")
    wb, rows = read_sheet(out, "posts")
    header = rows[0]
    check(header[1] == "제목", "컬럼명 공백 제거")
    check("column_14" not in header and None not in header, "빈 열 제거")
    ids = [r[0] for r in rows[1:]]
    check(ids.count(1003) + ids.count("1003") == 1, "완전 중복 제거")
    check(ids.count(1008) + ids.count("1008") == 1, "ID 중복 정리")
    check("게시글ID" not in ids and "합계" not in ids, "반복 헤더·합계 행 제거")
    check(len(rows) - 1 == 10, f"남은 행 수 10 (실제 {len(rows) - 1})")
    by_id = {str(r[0]): dict(zip(header, r)) for r in rows[1:]}
    check(by_id["1008"]["본문"] == "글 (수정)", "ID 중복 시 최신·정보 많은 행 유지")
    check(by_id["1001"]["본문"] == "안녕하세요 반갑습니다\n둘째 줄", "HTML 엔티티·태그 정리")
    check(by_id["1002"]["제목"] == "두번째 글", "제로폭 공백 제거")
    check(by_id["1002"]["조회수"] == 12000, "1.2만 → 12000")
    check(by_id["1001"]["조회수"] == 1234, "1,234 → 1234")
    check(by_id["1003"]["조회수"] is None, "N/A → 빈값")
    check(isinstance(by_id["1003"]["작성일시"], datetime), "한글 날짜 → 날짜형")
    check(by_id["1004"]["작성일시"].date().isoformat() == "2024-01-09", "엑셀 일련번호 → 날짜")
    check(by_id["1005"]["작성자"] == by_id["1004"]["작성자"], "Admin/admin 표기 통일")
    check(by_id["1004"]["카테고리"] == by_id["1005"]["카테고리"], "free/FREE 표기 통일")
    check(by_id["1002"]["카테고리"] == "공지", "카테고리 뒤 공백 제거")
    check(by_id["1002"]["URL"] == "https://www.ex.com/p/1002", "www URL 정리")
    check(by_id["1001"]["URL"] == "https://ex.com/p/1001", "utm 파라미터 제거")
    check(by_id["1002"]["공개여부"] == "Y" and by_id["1005"]["공개여부"] == "N", "Y/N 통일")
    check(by_id["1005"]["본문"] == '=HYPERLINK("x")', "수식처럼 보이는 텍스트를 글자 그대로 보존")
    ws = wb["posts"]
    for row in ws.iter_rows(min_row=2):
        if str(row[0].value) == "1005":
            check(row[2].data_type == "s", "수식 텍스트가 실행되지 않음(텍스트 저장)")
    _, issues = read_sheet(out, "_검토필요")
    kinds = {r[4] for r in issues[1:]}
    for k in ["미래 날짜", "날짜 형식 오류", "음수 값", "개인정보 포함", "오타·유사 표기 의심", "의미 없는 본문",
              "스팸·반복 의심", "날짜 순서 오류", "지표 모순", "내용 중복 의심", "URL 형식 오류", "엑셀 오류값"]:
        check(k in kinds, f"검토필요: {k}")
    for s in ["_요약", "_변경로그", "_제거된행", "_컬럼정보"]:
        check(s in wb.sheetnames, f"리포트 시트 {s}")


def test_csv(tmp):
    print("[CSV(CP949) 통합 테스트]")
    src = os.path.join(tmp, "posts_test.csv")
    make_csv(src)
    res = cleanse_file(src, Options(mask_pii=True))
    names = [os.path.basename(o) for o in res.outputs]
    check(names == ["posts_test_cleansed.csv", "posts_test_cleansed_report.xlsx"], f"출력 파일 {names}")
    with open(res.outputs[0], encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    header = rows[0]
    by_id = {r[0]: dict(zip(header, r)) for r in rows[1:]}
    check(by_id["1003"]["본문"] == "연락처 010-****-5678 로 주세요", "개인정보 마스킹 옵션")
    check(by_id["1005"]["본문"].startswith("'="), "CSV 수식 실행 방지")
    check(by_id["1003"]["작성일시"] == "2024-01-08 15:20:00", "CSV 날짜 문자열 형식")
    check(len(rows) - 1 == 10, f"남은 행 수 10 (실제 {len(rows) - 1})")


def main():
    tmp = tempfile.mkdtemp(prefix="cleanser_test_")
    try:
        test_rules()
        test_xlsx(tmp)
        test_csv(tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if check.failed:
        print(f"\n실패 {check.failed}건")
        sys.exit(1)
    print("\n모든 테스트 통과")


if __name__ == "__main__":
    main()
