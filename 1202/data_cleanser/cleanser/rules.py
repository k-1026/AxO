"""셀 단위 정규화·파싱·검증 규칙 (순수 파이썬, 외부 의존성 없음)."""

from __future__ import annotations

import html
import math
import re
import unicodedata
from datetime import date, datetime, time, timedelta
from difflib import SequenceMatcher
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

# ---------------------------------------------------------------------------
# 상수
# ---------------------------------------------------------------------------

MISSING_TOKENS = {
    "", "null", "none", "nan", "nat", "n/a", "na", "-", "--", "---",
    "없음", "미입력", "undefined", "(blank)", "(빈칸)", "(없음)",
}

EXCEL_ERRORS = {
    "#N/A", "#VALUE!", "#REF!", "#DIV/0!", "#NAME?", "#NUM!", "#NULL!",
    "#SPILL!", "#CALC!", "#GETTING_DATA", "#FIELD!", "#BLOCKED!", "#UNKNOWN!",
}

TOTAL_ROW_TOKENS = {"합계", "소계", "총계", "총합", "계", "total", "sum", "subtotal",
                    "grand total", "합 계", "소 계", "총 계"}

PLACEHOLDER_TEXTS = [
    "삭제된 게시글", "삭제된 게시물", "삭제된 글", "삭제된 댓글", "비밀글", "비공개 게시",
    "관리자에 의해 삭제", "작성자에 의해 삭제", "블라인드 처리", "deleted", "[removed]",
    "this post has been removed", "내용 없음",
]

BOOL_TRUE = {"y", "yes", "true", "t", "1", "예", "네", "o", "참", "사용", "on"}
BOOL_FALSE = {"n", "no", "false", "f", "0", "아니오", "아니요", "x", "거짓", "미사용", "off"}

ZERO_WIDTH = re.compile("[​‌‍⁠﻿­]")
CONTROL_CHARS = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
ODD_SPACES = re.compile("[      　]")
MULTISPACE = re.compile(r"[ \t]+")
HALFWIDTH_TABLE = {i: i - 0xFEE0 for i in range(0xFF01, 0xFF5F)}

HTML_TAGS = (
    "a|abbr|b|blockquote|body|br|center|code|div|em|font|h[1-6]|head|hr|html|i|iframe|img|"
    "li|ol|p|pre|s|section|article|small|span|strike|strong|sub|sup|table|tbody|td|th|thead|"
    "tr|u|ul|video|source|figure|figcaption|label|input|button|meta|link|nav|header|footer"
)
TAG_BR = re.compile(r"<\s*br\s*/?\s*>|</\s*(p|div|li|tr|h[1-6])\s*>", re.I)
TAG_ANY = re.compile(r"</?\s*(?:%s)\b[^<>]*>" % HTML_TAGS, re.I)
TAG_SCRIPT = re.compile(r"<\s*(script|style)\b[^>]*>.*?<\s*/\s*\1\s*>", re.I | re.S)
ENTITY = re.compile(r"&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]{2,8});")

MOJIBAKE = re.compile("�|占쏙옙|ï¿½|[ÃÂ][\u0080-¿]|ì[\u0080-¿]|ë[\u0080-¿]")

PHONE_RE = re.compile(r"(?<!\d)(01[016789])[-.\s]?(\d{3,4})[-.\s]?(\d{4})(?!\d)")
RRN_RE = re.compile(r"(?<!\d)(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))[-\s]?([1-4])(\d{6})(?!\d)")
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
EMAIL_FULL = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$")
URL_IN_TEXT = re.compile(r"https?://[^\s<>\"']+", re.I)

TRACKING_PARAMS = re.compile(r"^(utm_.*|fbclid|gclid|igshid|mc_cid|mc_eid|_ga|yclid|msclkid)$", re.I)

EXCEL_CELL_LIMIT = 32767


# ---------------------------------------------------------------------------
# 공통 유틸
# ---------------------------------------------------------------------------

def is_blank(v) -> bool:
    if v is None:
        return True
    if isinstance(v, float) and math.isnan(v):
        return True
    if isinstance(v, str) and v.strip() == "":
        return True
    return False


def display(v) -> str:
    """로그·리포트에 표시할 문자열."""
    if v is None:
        return "(빈값)"
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(v, date):
        return v.strftime("%Y-%m-%d")
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    s = str(v)
    return s if len(s) <= 200 else s[:200] + "…"


# ---------------------------------------------------------------------------
# 텍스트 정규화
# ---------------------------------------------------------------------------

def normalize_text(s: str) -> str:
    """NFC 정규화, 제로폭/특수 공백 제거, 전각→반각, HTML 잔여물 제거, 공백 정리."""
    s = unicodedata.normalize("NFC", s)
    s = ZERO_WIDTH.sub("", s)
    s = CONTROL_CHARS.sub("", s)
    s = ODD_SPACES.sub(" ", s)
    s = s.translate(HALFWIDTH_TABLE)
    if "<" in s:
        s = TAG_SCRIPT.sub("", s)
        s = TAG_BR.sub("\n", s)
        s = TAG_ANY.sub("", s)
    if "&" in s and ENTITY.search(s):
        s = html.unescape(s)
        s = ODD_SPACES.sub(" ", s)
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    if "\n" in s:
        lines = [MULTISPACE.sub(" ", ln).strip() for ln in s.split("\n")]
        s = "\n".join(lines)
        s = re.sub(r"\n{3,}", "\n\n", s)
    else:
        s = MULTISPACE.sub(" ", s)
    return s.strip()


def is_missing_token(s: str) -> bool:
    return s.strip().lower() in MISSING_TOKENS


def is_excel_error(s: str) -> bool:
    return s.strip().upper() in EXCEL_ERRORS


def has_mojibake(s: str) -> bool:
    return bool(MOJIBAKE.search(s))


def looks_like_formula(s: str) -> bool:
    """CSV를 엑셀로 열 때 수식으로 해석될 위험이 있는 텍스트."""
    if not s:
        return False
    if s[0] in "=@":
        return True
    if s[0] in "+-" and len(s) > 1 and (s[1] == "=" or re.match(r"^[+\-][A-Za-z_]+\(", s)):
        return True
    return False


def compact_key(s: str) -> str:
    """표기 흔들림 비교용 키 (대소문자·공백·구두점 무시)."""
    s = unicodedata.normalize("NFC", str(s)).lower()
    return re.sub(r"[\s\-_.·,/()\[\]{}'\"]+", "", s)


def jamo(s: str) -> str:
    """한글을 자모 단위로 분해 (오타 유사도 비교용)."""
    return unicodedata.normalize("NFD", s)


def similarity(a: str, b: str) -> float:
    return SequenceMatcher(None, jamo(a.lower()), jamo(b.lower())).ratio()


# ---------------------------------------------------------------------------
# 숫자
# ---------------------------------------------------------------------------

_UNIT_SUFFIX = re.compile(r"(회|건|개|명|원|번|점|views?|likes?|times|ea|pcs)$", re.I)
_COMMA_OK = re.compile(r"^[+-]?\d{1,3}(,\d{3})+(\.\d+)?")
_PLAIN = re.compile(r"^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$")
_SI = re.compile(r"^([+-]?\d+(?:\.\d+)?)([kKmMbB])$")
_KOR = re.compile(r"^([+-]?)(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)만)?(?:(\d+(?:\.\d+)?)천)?(\d+(?:\.\d+)?)?$")


def parse_number(v):
    """'1,234' '1.2만' '3.4K' '3,400회' 등을 숫자로. 실패 시 None."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
            return None
        return v
    if not isinstance(v, str):
        return None
    s = v.strip()
    if not s:
        return None
    if "," in s:
        if not _COMMA_OK.match(s):
            return None
        s = s.replace(",", "")
    s = s.replace(" ", "")
    s = _UNIT_SUFFIX.sub("", s)
    if not s:
        return None
    if _PLAIN.match(s):
        f = float(s)
        return int(f) if f.is_integer() and "e" not in s.lower() and "." not in s else f
    m = _SI.match(s)
    if m:
        mult = {"k": 1e3, "m": 1e6, "b": 1e9}[m.group(2).lower()]
        return float(m.group(1)) * mult
    if any(u in s for u in ("억", "만", "천")):
        m = _KOR.match(s)
        if m and any(m.group(i) for i in range(2, 6)):
            sign = -1 if m.group(1) == "-" else 1
            total = 0.0
            for idx, mult in ((2, 1e8), (3, 1e4), (4, 1e3), (5, 1)):
                if m.group(idx):
                    total += float(m.group(idx)) * mult
            return sign * total
    return None


def tidy_number(x):
    if isinstance(x, float) and x.is_integer() and abs(x) < 1e15:
        return int(x)
    return x


# ---------------------------------------------------------------------------
# 날짜
# ---------------------------------------------------------------------------

_KOR_DATE = re.compile(
    r"^(\d{2,4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?"
    r"(?:\s*\(?[월화수목금토일]\)?)?"
    r"(?:\s*(오전|오후)?\s*(\d{1,2})\s*(?:시|:)\s*(?:(\d{1,2})\s*분?)?\s*(?:(\d{1,2})\s*초?)?)?$"
)
_GEN_DATE = re.compile(
    r"^(\d{4}|\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?"
    r"(?:\s*\(?[월화수목금토일]\)?)?"
    r"(?:[ T]+(오전|오후|AM|PM|am|pm)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM|am|pm|오전|오후)?)?"
    r"\s*(Z|[+-]\d{2}:?\d{2})?$"
)
_US_DATE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|am|pm)?)?$")
_COMPACT = re.compile(r"^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?$")
_RELATIVE = re.compile(r"(방금|\d+\s*(초|분|시간|일|주|개월|달|년)\s*전|어제|그제|오늘|yesterday|ago)", re.I)
_NO_YEAR = re.compile(r"^(\d{1,2})\s*월\s*(\d{1,2})\s*일")

EXCEL_EPOCH = datetime(1899, 12, 30)


def _year(y: str) -> int:
    n = int(y)
    if len(y) == 2:
        return 2000 + n if n < 70 else 1900 + n
    return n


def _hour(h, ampm) -> int:
    h = int(h)
    if ampm:
        a = ampm.lower()
        if a in ("오후", "pm") and h < 12:
            h += 12
        if a in ("오전", "am") and h == 12:
            h = 0
    return h


def _build(y, mo, d, h=0, mi=0, se=0):
    try:
        return datetime(y, mo, d, h, mi, se)
    except ValueError:
        return None


def parse_date(v, allow_serial: bool = False, to_kst: bool = True):
    """여러 날짜 표기를 datetime 으로. 반환: (datetime | None, note | None)."""
    if isinstance(v, datetime):
        return v.replace(tzinfo=None), None
    if isinstance(v, date):
        return datetime.combine(v, time()), None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if allow_serial and 20000 <= v <= 80000:
            return EXCEL_EPOCH + timedelta(days=float(v)), "엑셀 일련번호 날짜 변환"
        if allow_serial and 19000101 <= v <= 21001231 and float(v).is_integer():
            return parse_date(str(int(v)), allow_serial=False)
        return None, None
    if not isinstance(v, str):
        return None, None
    s = v.strip()
    if not s:
        return None, None

    m = _GEN_DATE.match(s)
    if m:
        y, mo, d, ap1, h, mi, se, ap2, tz = m.groups()
        dt = _build(_year(y), int(mo), int(d),
                    _hour(h, ap1 or ap2) if h else 0, int(mi or 0), int(se or 0))
        if dt is None:
            return None, "존재하지 않는 날짜"
        note = None
        if tz and to_kst:
            if tz == "Z":
                off = timedelta(0)
            else:
                t = tz.replace(":", "")
                sign = 1 if t[0] == "+" else -1
                off = sign * timedelta(hours=int(t[1:3]), minutes=int(t[3:5]))
            new = dt - off + timedelta(hours=9)
            if off != timedelta(hours=9):
                note = f"시간대({tz}) → KST 변환"
            dt = new
        return dt, note

    m = _KOR_DATE.match(s)
    if m:
        y, mo, d, ap, h, mi, se = m.groups()
        dt = _build(_year(y), int(mo), int(d), _hour(h, ap) if h else 0, int(mi or 0), int(se or 0))
        return (dt, None) if dt else (None, "존재하지 않는 날짜")

    m = _US_DATE.match(s)
    if m:
        a, b, y, h, mi, se, ap = m.groups()
        a, b = int(a), int(b)
        if a > 12 and b <= 12:
            mo, d, note = b, a, "일/월/연 순서로 해석"
        else:
            mo, d, note = a, b, "월/일/연 순서로 해석" if b <= 12 else None
        dt = _build(int(y), mo, d, _hour(h, ap) if h else 0, int(mi or 0), int(se or 0))
        return (dt, note) if dt else (None, "존재하지 않는 날짜")

    if allow_serial:
        m = _COMPACT.match(s)
        if m:
            y, mo, d, h, mi, se = m.groups()
            dt = _build(int(y), int(mo), int(d), int(h or 0), int(mi or 0), int(se or 0))
            if dt:
                return dt, None
        n = parse_number(s)
        if isinstance(n, (int, float)) and 20000 <= n <= 80000:
            return EXCEL_EPOCH + timedelta(days=float(n)), "엑셀 일련번호 날짜 변환"

    if _RELATIVE.search(s):
        return None, "상대 시간 표기(예: 3시간 전) - 기준 시각이 없어 변환 불가"
    if _NO_YEAR.match(s):
        return None, "연도 없는 날짜"
    return None, None


# ---------------------------------------------------------------------------
# URL / 이메일 / 불리언
# ---------------------------------------------------------------------------

def normalize_url(s: str):
    """반환: (정규화된 URL, 유효 여부)."""
    t = s.strip().replace(" ", "")
    if t.lower().startswith("www."):
        t = "https://" + t
    if not re.match(r"^https?://", t, re.I):
        return s, False
    try:
        p = urlsplit(t)
    except ValueError:
        return s, False
    if not p.netloc or "." not in p.netloc:
        return t, False
    query = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if not TRACKING_PARAMS.match(k)]
    path = p.path
    if path.endswith("/") :
        path = path.rstrip("/")
    return urlunsplit((p.scheme.lower(), p.netloc.lower(), path, urlencode(query), p.fragment)), True


def url_dedupe_key(u: str) -> str:
    return re.sub(r"^https?://(www\.)?", "", u.lower()).rstrip("/")


def parse_bool(s):
    k = str(s).strip().lower()
    if k in BOOL_TRUE:
        return "Y"
    if k in BOOL_FALSE:
        return "N"
    return None


# ---------------------------------------------------------------------------
# 개인정보
# ---------------------------------------------------------------------------

def find_pii(s: str):
    kinds = []
    if PHONE_RE.search(s):
        kinds.append("휴대폰번호")
    if RRN_RE.search(s):
        kinds.append("주민등록번호")
    if EMAIL_RE.search(s):
        kinds.append("이메일")
    return kinds


def mask_pii(s: str) -> str:
    s = RRN_RE.sub(lambda m: f"{m.group(1)}-{m.group(2)}******", s)
    s = PHONE_RE.sub(lambda m: f"{m.group(1)}-****-{m.group(3)}", s)

    def _mask_email(m):
        local, _, dom = m.group(0).partition("@")
        return (local[:2] + "***@" + dom) if len(local) > 2 else ("***@" + dom)

    return EMAIL_RE.sub(_mask_email, s)
