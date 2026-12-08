"""
AI 경영정보 비서 - MCP 서버 (After 버전)

before/service_a.py 에 직접 들어 있던 외부 연동(날씨 / 환율 / 매출 DB)을
공식 MCP Python SDK(v2, MCPServer)로 분리한 서버입니다.

- SDK       : mcp 2.x  (from mcp.server import MCPServer)  ※ v1 의 FastMCP 는 v2 에서 MCPServer 로 변경됨
- Transport : Streamable HTTP, 포트 9000, 엔드포인트 /mcp
- 접속 URL  : http://127.0.0.1:9000/mcp

실행:
    python mcp_server/server.py

.env (프로젝트 루트 또는 mcp_server/ 폴더)  ※ mcp v2 는 .env 를 자동으로 읽지 않으므로 직접 로드
    GOOGLE_WEATHER_API_KEY=...
    KOREAEXIM_API_KEY=...
"""

import csv
import os
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

import requests
from dotenv import load_dotenv
from mcp.server import MCPServer
from mcp.types import ToolAnnotations

# ---------------------------------------------------------------------------
# 설정
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR.parent / ".env")

GOOGLE_WEATHER_API_KEY = os.getenv("GOOGLE_WEATHER_API_KEY")
KOREAEXIM_API_KEY = os.getenv("KOREAEXIM_API_KEY")
SALES_DB_PATH = Path(os.getenv("SALES_DB_PATH", BASE_DIR.parent / "sales.db"))
BRANCH_CSV_PATH = Path(os.getenv("BRANCH_CSV_PATH", BASE_DIR / "branch_offices.csv"))

MCP_HOST = os.getenv("MCP_SERVER_HOST", "127.0.0.1")
MCP_PORT = int(os.getenv("MCP_SERVER_PORT", "9000"))

HTTP_TIMEOUT = 10
READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=True)

mcp = MCPServer(
    "business-info",
    instructions="경영정보 조회용 도구 모음: 도시 날씨, 수출입은행 환율, 국가별 매출 DB",
)

# ---------------------------------------------------------------------------
# 1) 날씨: 도시명 → 위도/경도 변환표 + Google Weather API
# ---------------------------------------------------------------------------
CITY_COORDS = {
    "서울": (37.5665, 126.9780),
    "뉴욕": (40.7128, -74.0060),
    "베를린": (52.5200, 13.4050),
    "도쿄": (35.6762, 139.6503),
}
CITY_ALIASES = {
    "seoul": "서울",
    "new york": "뉴욕",
    "newyork": "뉴욕",
    "berlin": "베를린",
    "tokyo": "도쿄",
}


@mcp.tool(annotations=READ_ONLY)
def get_weather(city: str) -> dict:
    """지정한 도시의 현재 날씨를 조회합니다. 지원 도시: 서울, 뉴욕, 베를린, 도쿄

    Args:
        city: 도시 이름 (서울, 뉴욕, 베를린, 도쿄)
    """
    name = city.strip()
    name = CITY_ALIASES.get(name.lower(), name)
    if name not in CITY_COORDS:
        return {"error": f"지원하지 않는 도시입니다: {city}", "supported": list(CITY_COORDS)}
    if not GOOGLE_WEATHER_API_KEY:
        return {"error": "GOOGLE_WEATHER_API_KEY 가 .env 에 설정되지 않았습니다."}

    lat, lon = CITY_COORDS[name]
    try:
        resp = requests.get(
            "https://weather.googleapis.com/v1/currentConditions:lookup",
            params={
                "key": GOOGLE_WEATHER_API_KEY,
                "location.latitude": lat,
                "location.longitude": lon,
                "languageCode": "ko",
                "unitsSystem": "METRIC",
            },
            timeout=HTTP_TIMEOUT,
        )
        resp.raise_for_status()
        data = resp.json()
    except requests.RequestException as e:
        return {"error": f"날씨 API 호출 실패: {e}"}

    return {
        "city": name,
        "time": data.get("currentTime"),
        "condition": data.get("weatherCondition", {}).get("description", {}).get("text"),
        "temperature_c": data.get("temperature", {}).get("degrees"),
        "feels_like_c": data.get("feelsLikeTemperature", {}).get("degrees"),
        "humidity_pct": data.get("relativeHumidity"),
        "precipitation_probability_pct": data.get("precipitation", {})
        .get("probability", {})
        .get("percent"),
        "wind_speed_kmh": data.get("wind", {}).get("speed", {}).get("value"),
    }


# ---------------------------------------------------------------------------
# 2) 환율: 한국수출입은행 현재환율 API (AP01)
# ---------------------------------------------------------------------------
KOREAEXIM_URL = "https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON"
KOREAEXIM_RESULT_MSG = {2: "DATA 코드 오류", 3: "인증코드 오류", 4: "일일 제한횟수 마감"}


def _to_float(value):
    """'1,351.5' 같은 숫자 문자열에서 쉼표를 제거하고 float 로 변환."""
    if value is None:
        return None
    try:
        return float(str(value).replace(",", "").strip())
    except ValueError:
        return None


def _fetch_exim(search_date: str) -> list:
    resp = requests.get(
        KOREAEXIM_URL,
        params={"authkey": KOREAEXIM_API_KEY, "searchdate": search_date, "data": "AP01"},
        timeout=HTTP_TIMEOUT,
    )
    resp.raise_for_status()
    return resp.json() or []


@mcp.tool(annotations=READ_ONLY)
def get_exchange_rate(currency_code: str) -> dict:
    """한국수출입은행 기준 원화(KRW) 대비 환율을 조회합니다.

    주말/공휴일이나 영업일 11시 이전에는 가장 최근 영업일 환율을 반환합니다.
    JPY, IDR 은 100 단위 기준이므로 원화 환산 시 krw_per_1_unit 을 사용하세요.

    Args:
        currency_code: 통화 코드 (예: USD, JPY, EUR, CNY, GBP)
    """
    if not KOREAEXIM_API_KEY:
        return {"error": "KOREAEXIM_API_KEY 가 .env 에 설정되지 않았습니다."}

    code = currency_code.strip().upper()
    today = datetime.now()

    for days_back in range(0, 8):
        search_date = (today - timedelta(days=days_back)).strftime("%Y%m%d")
        try:
            rows = _fetch_exim(search_date)
        except (requests.RequestException, ValueError) as e:
            return {"error": f"환율 API 호출 실패: {e}"}

        if not rows:
            continue

        result_code = rows[0].get("result")
        if result_code != 1:
            return {"error": KOREAEXIM_RESULT_MSG.get(result_code, f"알 수 없는 오류(result={result_code})")}

        for row in rows:
            cur_unit = row.get("cur_unit", "")  # 예: "USD", "JPY(100)"
            base_code = cur_unit.split("(")[0]
            if base_code == code:
                unit = int(cur_unit[cur_unit.find("(") + 1 : -1]) if "(" in cur_unit else 1
                deal_bas_r = _to_float(row.get("deal_bas_r"))
                return {
                    "date": search_date,
                    "currency": base_code,
                    "currency_name": row.get("cur_nm"),
                    "unit": unit,
                    "deal_bas_r": deal_bas_r,              # 매매 기준율
                    "ttb": _to_float(row.get("ttb")),      # 송금 받을 때
                    "tts": _to_float(row.get("tts")),      # 송금 보낼 때
                    "krw_per_1_unit": round(deal_bas_r / unit, 4) if deal_bas_r else None,
                }
        return {"error": f"통화 코드를 찾을 수 없습니다: {code}", "date": search_date}

    return {"error": "최근 7일간 환율 데이터가 없습니다."}


# ---------------------------------------------------------------------------
# 3) Sales DB (SQLite, 읽기 전용)
#    스키마: sales(country TEXT, amount REAL, currency TEXT)
# ---------------------------------------------------------------------------
@mcp.tool(annotations=ToolAnnotations(read_only_hint=True, open_world_hint=False))
def get_sales(country: str = "") -> dict:
    """매출 DB에서 국가별 매출을 조회합니다. 금액은 각 국가의 현지 통화 기준입니다.

    Args:
        country: 국가명 (예: 미국, 일본, 독일). 빈 문자열이면 전체 국가를 조회합니다.
    """
    try:
        conn = sqlite3.connect(f"file:{SALES_DB_PATH.as_posix()}?mode=ro", uri=True)
        try:
            conn.row_factory = sqlite3.Row
            if country.strip():
                cur = conn.execute(
                    "SELECT country, amount, currency FROM sales WHERE country = ?",
                    (country.strip(),),
                )
            else:
                cur = conn.execute("SELECT country, amount, currency FROM sales")
            rows = [dict(r) for r in cur.fetchall()]
        finally:
            conn.close()
    except sqlite3.Error as e:
        return {"error": f"DB 조회 실패: {e}"}

    if not rows:
        return {"error": f"매출 데이터가 없습니다: {country}"}
    return {"sales": rows}


# ---------------------------------------------------------------------------
# 4) 해외지사 정보 (CSV)
#    컬럼: country, city, manager, phone, email
# ---------------------------------------------------------------------------
@mcp.tool(annotations=ToolAnnotations(read_only_hint=True, open_world_hint=False))
def get_branch_offices(country: str = "") -> dict:
    """해외지사 목록(국가, 도시, 담당자, 연락처)을 조회합니다. 현재 미국, 일본, 독일에 지사가 있습니다.

    Args:
        country: 국가명 (예: 미국, 일본, 독일). 빈 문자열이면 전체 지사를 조회합니다.
    """
    try:
        with open(BRANCH_CSV_PATH, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
    except OSError as e:
        return {"error": f"해외지사 데이터를 읽을 수 없습니다: {e}"}

    name = country.strip()
    if name:
        rows = [r for r in rows if r.get("country") == name]
    if not rows:
        return {"error": f"해외지사가 없습니다: {country}", "countries": ["미국", "일본", "독일"]}
    return {"branch_offices": rows}


if __name__ == "__main__":
    mcp.run(transport="streamable-http", host=MCP_HOST, port=MCP_PORT)
