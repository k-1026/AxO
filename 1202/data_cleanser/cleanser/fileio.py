"""CSV / Excel 읽기와 결과 파일 쓰기."""

from __future__ import annotations

import codecs
import csv
import io
import os
from dataclasses import dataclass, field
from datetime import date, datetime

from . import rules

SUPPORTED_EXT = {".csv", ".tsv", ".txt", ".xlsx", ".xlsm", ".xls"}
CSV_EXT = {".csv", ".tsv", ".txt"}


@dataclass
class Table:
    name: str
    columns: list
    rows: list                      # list[list]
    rownums: list                   # 원본 스프레드시트 행 번호 (1부터)
    notes: list = field(default_factory=list)          # 구조 관련 메모 (리포트용)
    hidden_rows: set = field(default_factory=set)
    formula_missing: set = field(default_factory=set)  # (rownum, col_idx) 수식 계산값 없음
    row_issues: list = field(default_factory=list)     # (rownum, 메시지)
    col_types: dict = field(default_factory=dict)
    col_formats: dict = field(default_factory=dict)
    flagged: set = field(default_factory=set)          # (rownum, col_name) → 노란색 표시
    rows_before: int = 0


# ---------------------------------------------------------------------------
# 읽기
# ---------------------------------------------------------------------------

def _decode(raw: bytes):
    if raw.startswith(codecs.BOM_UTF8):
        return raw[3:].decode("utf-8", errors="replace"), "UTF-8 (BOM)"
    if raw.startswith(codecs.BOM_UTF16_LE) or raw.startswith(codecs.BOM_UTF16_BE):
        return raw.decode("utf-16"), "UTF-16"
    for enc, label in (("utf-8", "UTF-8"), ("cp949", "CP949(EUC-KR)")):
        try:
            return raw.decode(enc), label
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace"), "UTF-8 (일부 글자 깨짐)"


def read_csv(path: str):
    with open(path, "rb") as f:
        raw = f.read()
    text, enc = _decode(raw)
    sample = text[:65536]
    ext = os.path.splitext(path)[1].lower()
    if ext == ".tsv":
        delim = "\t"
    else:
        try:
            delim = csv.Sniffer().sniff(sample, delimiters=",;\t|").delimiter
        except csv.Error:
            delim = ","
    grid = [row for row in csv.reader(io.StringIO(text, newline=""), delimiter=delim)]
    grid = [[(c if c != "" else None) for c in row] for row in grid]
    name = os.path.splitext(os.path.basename(path))[0]
    t = _grid_to_table(name, grid)
    label = {",": "쉼표", "\t": "탭", ";": "세미콜론", "|": "파이프"}.get(delim, delim)
    t.notes.insert(0, f"인코딩 {enc}, 구분자 {label}(으)로 읽음")
    return [t], {"encoding": enc, "delimiter": delim}


def read_xlsx(path: str):
    import openpyxl

    wb = openpyxl.load_workbook(path, data_only=True)
    try:
        wbf = openpyxl.load_workbook(path, data_only=False, read_only=True)
    except Exception:
        wbf = None
    tables = []
    for ws in wb.worksheets:
        grid = [list(r) for r in ws.iter_rows(values_only=True)]
        notes = []
        if ws.sheet_state != "visible":
            notes.append("숨김 시트입니다")
        merged = list(ws.merged_cells.ranges)
        for mr in merged:
            r0, c0 = mr.min_row - 1, mr.min_col - 1
            if r0 >= len(grid):
                continue
            v = grid[r0][c0] if c0 < len(grid[r0]) else None
            for r in range(mr.min_row - 1, min(mr.max_row, len(grid))):
                for c in range(mr.min_col - 1, min(mr.max_col, len(grid[r]))):
                    grid[r][c] = v
        if merged:
            notes.append(f"병합 셀 {len(merged)}개를 풀고 같은 값으로 채움")
        hidden_rows = {r for r, d in ws.row_dimensions.items() if d.hidden}
        hidden_cols = [k for k, d in ws.column_dimensions.items() if d.hidden]
        if hidden_cols:
            notes.append(f"숨김 열 있음: {', '.join(hidden_cols)}")

        formula_missing, n_formula = set(), 0
        if wbf is not None and ws.title in wbf.sheetnames:
            for r_idx, row in enumerate(wbf[ws.title].iter_rows(values_only=True), start=1):
                for c_idx, v in enumerate(row):
                    if isinstance(v, str) and v.startswith("="):
                        n_formula += 1
                        cached = grid[r_idx - 1][c_idx] if r_idx - 1 < len(grid) and c_idx < len(grid[r_idx - 1]) else None
                        if cached is None:
                            formula_missing.add((r_idx, c_idx))
        if n_formula:
            notes.append(f"수식 셀 {n_formula}개는 계산된 값으로 저장함")

        t = _grid_to_table(ws.title, grid)
        t.notes = notes + t.notes
        t.hidden_rows = hidden_rows
        t.formula_missing = formula_missing
        if hidden_rows & set(t.rownums):
            t.notes.append(f"숨김 행 {len(hidden_rows & set(t.rownums))}개 포함 (정제 대상에 포함됨)")
        tables.append(t)
    wb.close()
    if wbf is not None:
        wbf.close()
    return tables, {}


def read_xls(path: str):
    try:
        import xlrd
    except ImportError as e:
        raise RuntimeError(".xls 파일을 읽으려면 xlrd 패키지가 필요합니다.") from e
    book = xlrd.open_workbook(path)
    tables = []
    for sh in book.sheets():
        grid = []
        for r in range(sh.nrows):
            row = []
            for c in range(sh.ncols):
                cell = sh.cell(r, c)
                if cell.ctype == xlrd.XL_CELL_DATE:
                    try:
                        row.append(xlrd.xldate_as_datetime(cell.value, book.datemode))
                    except Exception:
                        row.append(cell.value)
                elif cell.ctype == xlrd.XL_CELL_ERROR:
                    row.append(xlrd.error_text_from_code.get(cell.value, "#N/A"))
                elif cell.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
                    row.append(None)
                else:
                    row.append(cell.value)
            grid.append(row)
        t = _grid_to_table(sh.name, grid)
        if sh.visibility:
            t.notes.insert(0, "숨김 시트입니다")
        tables.append(t)
    return tables, {}


def read_any(path: str):
    ext = os.path.splitext(path)[1].lower()
    if ext in CSV_EXT:
        return read_csv(path)
    if ext in (".xlsx", ".xlsm"):
        return read_xlsx(path)
    if ext == ".xls":
        return read_xls(path)
    raise ValueError(f"지원하지 않는 파일 형식입니다: {ext}")


def _grid_to_table(name: str, grid: list) -> Table:
    """헤더 행을 찾아 Table 로 변환. 헤더 위의 제목·메모 행은 제외."""
    def nonnull(row):
        return [v for v in row if not rules.is_blank(v)]

    head = grid[:30]
    counts = [len(nonnull(r)) for r in head]
    maxc = max(counts) if counts else 0
    header_idx = 0
    for i, r in enumerate(head):
        nn = nonnull(r)
        if maxc and len(nn) >= max(1, 0.6 * maxc) and sum(isinstance(v, str) for v in nn) >= 0.6 * len(nn):
            header_idx = i
            break
    notes = []
    if header_idx > 0:
        notes.append(f"헤더가 {header_idx + 1}행에 있어 위쪽 {header_idx}개 행(제목·메모)을 제외함")

    header = list(grid[header_idx]) if grid else []
    body = grid[header_idx + 1:]
    width = max([len(header)] + [len(r) for r in body]) if grid else 0
    row_issues = []
    header_len = len(header)
    rows, rownums = [], []
    for i, r in enumerate(body):
        rn = header_idx + 2 + i
        r = list(r)
        if header_len and len(r) > header_len and any(not rules.is_blank(v) for v in r[header_len:]):
            row_issues.append((rn, f"헤더보다 값이 많음 ({len(nonnull(r))}개) - 컬럼 밀림 의심"))
        r += [None] * (width - len(r))
        rows.append(r)
        rownums.append(rn)
    header += [None] * (width - len(header))
    t = Table(name=name, columns=header, rows=rows, rownums=rownums, notes=notes, row_issues=row_issues)
    t.rows_before = len(rows)
    return t


# ---------------------------------------------------------------------------
# 쓰기
# ---------------------------------------------------------------------------

def output_paths(src: str):
    folder, base = os.path.split(src)
    stem, ext = os.path.splitext(base)
    ext_l = ext.lower()
    if ext_l in CSV_EXT:
        data = os.path.join(folder, f"{stem}_cleansed{ext}")
        report = os.path.join(folder, f"{stem}_cleansed_report.xlsx")
        return data, report
    out_ext = ".xlsx" if ext_l in (".xls", ".xlsx") else ext
    return os.path.join(folder, f"{stem}_cleansed{out_ext}"), None


def _safe_cell_value(v):
    if isinstance(v, str):
        v = rules.CONTROL_CHARS.sub("", v)
        if len(v) > rules.EXCEL_CELL_LIMIT:
            v = v[: rules.EXCEL_CELL_LIMIT]
    return v


def _set(ws, r, c, v, fmt=None):
    v = _safe_cell_value(v)
    cell = ws.cell(row=r, column=c, value=v)
    if isinstance(v, str) and v.startswith("="):
        cell.data_type = "s"   # 수식으로 실행되지 않게 텍스트로 저장
    if fmt:
        cell.number_format = fmt
    return cell


def _sheet_title(name: str, used: set) -> str:
    bad = '[]:*?/\\'
    t = "".join("_" if ch in bad else ch for ch in str(name))[:31] or "Sheet"
    base, i = t, 2
    while t.lower() in used:
        suffix = f"_{i}"
        t = base[: 31 - len(suffix)] + suffix
        i += 1
    used.add(t.lower())
    return t


def _autowidth(ws, ncols, sample_rows):
    from openpyxl.utils import get_column_letter
    for c in range(1, ncols + 1):
        width = 8
        for r in range(1, min(ws.max_row, sample_rows) + 1):
            v = ws.cell(row=r, column=c).value
            if v is None:
                continue
            s = rules.display(v).split("\n")[0]
            w = sum(2 if ord(ch) > 0x2E80 else 1 for ch in s[:60]) + 2
            width = max(width, w)
        ws.column_dimensions[get_column_letter(c)].width = min(width, 60)


def _styles():
    from openpyxl.styles import Alignment, Font, PatternFill
    return {
        "head_font": Font(bold=True, color="FFFFFF"),
        "head_fill": PatternFill("solid", fgColor="4472C4"),
        "flag_fill": PatternFill("solid", fgColor="FFF2CC"),
        "title_font": Font(bold=True, size=14),
        "bold": Font(bold=True),
        "wrap": Alignment(wrap_text=True, vertical="top"),
    }


def _write_header(ws, row, values, st):
    for c, v in enumerate(values, 1):
        cell = _set(ws, row, c, v)
        cell.font = st["head_font"]
        cell.fill = st["head_fill"]


def write_data_tables(wb, tables, used, st):
    for t in tables:
        ws = wb.create_sheet(_sheet_title(t.name, used))
        _write_header(ws, 1, t.columns, st)
        col_idx = {c: i for i, c in enumerate(t.columns)}
        flagged_by_row = {}
        for rn, col in t.flagged:
            if col in col_idx:
                flagged_by_row.setdefault(rn, set()).add(col_idx[col])
        for r, (row, rn) in enumerate(zip(t.rows, t.rownums), start=2):
            fl = flagged_by_row.get(rn, ())
            for c, v in enumerate(row):
                fmt = t.col_formats.get(t.columns[c]) if isinstance(v, (datetime, date)) else None
                cell = _set(ws, r, c + 1, v, fmt)
                if c in fl:
                    cell.fill = st["flag_fill"]
        ws.freeze_panes = "A2"
        if t.columns:
            ws.auto_filter.ref = ws.dimensions
        _autowidth(ws, len(t.columns), 200)


def write_report_sheets(wb, ctx, tables, used, st, src_name):
    # 요약
    ws = wb.create_sheet(_sheet_title("_요약", used), 0 if ctx.report_first else None)
    _set(ws, 1, 1, f"데이터 클린징 결과 - {src_name}").font = st["title_font"]
    r = 3
    for line in ctx.summary_lines():
        if isinstance(line, tuple):
            cell = _set(ws, r, 1, line[0])
            cell.font = st["bold"]
            if len(line) > 1:
                _set(ws, r, 2, line[1])
        else:
            _set(ws, r, 1, line)
        r += 1
    ws.column_dimensions["A"].width = 48
    ws.column_dimensions["B"].width = 60

    # 검토 필요
    ws = wb.create_sheet(_sheet_title("_검토필요", used))
    _write_header(ws, 1, ["시트", "원본행", "컬럼", "값", "문제 유형", "상세"], st)
    for i, it in enumerate(ctx.issues, start=2):
        for c, v in enumerate(it, 1):
            _set(ws, i, c, v)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    _autowidth(ws, 6, 300)

    # 변경 로그
    ws = wb.create_sheet(_sheet_title("_변경로그", used))
    _write_header(ws, 1, ["시트", "원본행", "컬럼", "변경 전", "변경 후", "규칙"], st)
    for i, ch in enumerate(ctx.changes, start=2):
        for c, v in enumerate(ch, 1):
            _set(ws, i, c, v)
    if ctx.changes_truncated:
        _set(ws, len(ctx.changes) + 3, 1,
             f"※ 변경이 너무 많아 처음 {len(ctx.changes):,}건만 기록했습니다. 전체 건수는 요약 시트를 보세요.")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:F{len(ctx.changes) + 1}"
    _autowidth(ws, 6, 300)

    # 제거된 행
    ws = wb.create_sheet(_sheet_title("_제거된행", used))
    r = 1
    if not ctx.removed:
        _set(ws, 1, 1, "제거된 행이 없습니다.")
    by_table = {}
    for item in ctx.removed:
        by_table.setdefault(item[0], []).append(item)
    for t in tables:
        items = by_table.get(t.name)
        if not items:
            continue
        _set(ws, r, 1, f"[{t.name}]").font = st["bold"]
        r += 1
        _write_header(ws, r, ["원본행", "제거 사유"] + list(t.columns), st)
        r += 1
        for _, rn, reason, values in items:
            _set(ws, r, 1, rn)
            _set(ws, r, 2, reason)
            for c, v in enumerate(values, start=3):
                fmt = "yyyy-mm-dd hh:mm:ss" if isinstance(v, datetime) else None
                _set(ws, r, c, v, fmt)
            r += 1
        r += 1
    _autowidth(ws, max([len(t.columns) for t in tables] + [0]) + 2, 200)

    # 컬럼 정보
    ws = wb.create_sheet(_sheet_title("_컬럼정보", used))
    head = ["시트", "컬럼", "추정 유형", "값 있음", "결측", "결측률", "고유값 수", "최솟값", "최댓값", "0의 개수", "자주 나오는 값"]
    _write_header(ws, 1, head, st)
    for i, p in enumerate(ctx.profile, start=2):
        for c, v in enumerate(p, 1):
            fmt = "0.0%" if c == 6 else ("yyyy-mm-dd hh:mm:ss" if isinstance(v, datetime) else None)
            _set(ws, i, c, v, fmt)
    ws.freeze_panes = "A2"
    _autowidth(ws, len(head), 300)


def save_workbook(wb, path):
    """열려 있어 저장이 막히면 _1, _2 … 를 붙여 저장."""
    stem, ext = os.path.splitext(path)
    candidate, i = path, 1
    while True:
        try:
            wb.save(candidate)
            return candidate
        except PermissionError:
            candidate = f"{stem}_{i}{ext}"
            i += 1
            if i > 20:
                raise


def write_csv(path, table, delimiter=","):
    stem, ext = os.path.splitext(path)
    candidate, i = path, 1
    while True:
        try:
            with open(candidate, "w", encoding="utf-8-sig", newline="") as f:
                w = csv.writer(f, delimiter=delimiter)
                w.writerow(["" if c is None else c for c in table.columns])
                for row in table.rows:
                    out = []
                    for c, v in enumerate(row):
                        if v is None:
                            out.append("")
                        elif isinstance(v, (datetime, date)):
                            fmt = table.col_formats.get(table.columns[c], "yyyy-mm-dd hh:mm:ss")
                            out.append(v.strftime("%Y-%m-%d" if fmt == "yyyy-mm-dd" else "%Y-%m-%d %H:%M:%S"))
                        else:
                            out.append(v)
                    w.writerow(out)
            return candidate
        except PermissionError:
            candidate = f"{stem}_{i}{ext}"
            i += 1
            if i > 20:
                raise
