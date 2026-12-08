"""
AI 경영정보 비서 (Before 버전: MCP 없이 단일 파일에 모든 연동을 직접 구현)

- LLM      : Google Gemini (google-genai SDK, Tool Use = Automatic Function Calling)
- 웹 UI    : Streamlit
- 연동     : Google Weather API / 한국수출입은행 환율 API / sales.db(SQLite)

실행:
    pip install -r requirements.txt
    streamlit run before/service_a.py

.env (프로젝트 루트 또는 before/ 폴더):
    GEMINI_API_KEY=...
    GOOGLE_WEATHER_API_KEY=...
    KOREAEXIM_API_KEY=...
"""

import os
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

import requests
import streamlit as st
from dotenv import load_dotenv
from google import genai
from google.genai import types

# ---------------------------------------------------------------------------
# 설정 (.env 에서 API 키 로드)
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")          # before/.env
load_dotenv(BASE_DIR.parent / ".env")   # 프로젝트 루트 .env (이미 설정된 값은 덮어쓰지 않음)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GOOGLE_WEATHER_API_KEY = os.getenv("GOOGLE_WEATHER_API_KEY")
KOREAEXIM_API_KEY = os.getenv("KOREAEXIM_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
SALES_DB_PATH = Path(os.getenv("SALES_DB_PATH", BASE_DIR.parent / "sales.db"))

HTTP_TIMEOUT = 10

# ---------------------------------------------------------------------------
# 1) 날씨: 도시명 → 위도/경도 변환표 + Google Weather API
# ---------------------------------------------------------------------------
CITY_COORDS = {
    "서울": (37.5665, 126.9780),
    "뉴욕": (40.7128, -74.0060),
    "베를린": (52.5200, 13.4050),
    "도쿄": (35.6762, 139.6503),
}

# 영문 입력도 허용
CITY_ALIASES = {
    "seoul": "서울",
    "new york": "뉴욕",
    "newyork": "뉴욕",
    "berlin": "베를린",
    "tokyo": "도쿄",
}


def get_weather(city: str) -> dict:
    """지정한 도시의 현재 날씨를 조회합니다.

    Args:
        city: 도시 이름. 지원 도시: 서울, 뉴욕, 베를린, 도쿄

    Returns:
        기온(섭씨), 체감온도, 날씨 상태, 습도, 강수확률, 풍속 등을 담은 딕셔너리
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
#    https://www.koreaexim.go.kr/ir/HPHKIR020M01?apino=2&viewtype=C
# ---------------------------------------------------------------------------
KOREAEXIM_URL = "https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON"
KOREAEXIM_RESULT_MSG = {2: "DATA 코드 오류", 3: "인증코드 오류", 4: "일일 제한횟수 마감"}


def _to_float(value: str):
    """'1,351.5' 같은 숫자 문자열에서 쉼표를 제거하고 float 로 변환."""
    if value is None:
        return None
    text = str(value).replace(",", "").strip()
    try:
        return float(text)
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


def get_exchange_rate(currency_code: str) -> dict:
    """한국수출입은행 기준 원화(KRW) 대비 환율을 조회합니다.

    주말/공휴일이나 영업일 11시 이전에는 당일 데이터가 없으므로 가장 최근 영업일 환율을 반환합니다.

    Args:
        currency_code: 통화 코드 (예: USD, JPY, EUR, CNY, GBP)

    Returns:
        매매기준율, 송금 받을 때/보낼 때 환율, 기준 단위 등을 담은 딕셔너리.
        JPY, IDR 은 100 단위 기준입니다 (unit 필드 참고).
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
            continue  # 비영업일 또는 11시 이전 → 전날로

        result_code = rows[0].get("result")
        if result_code != 1:
            return {"error": KOREAEXIM_RESULT_MSG.get(result_code, f"알 수 없는 오류(result={result_code})")}

        for row in rows:
            cur_unit = row.get("cur_unit", "")          # 예: "USD", "JPY(100)"
            base_code = cur_unit.split("(")[0]
            if base_code == code:
                unit = int(cur_unit[cur_unit.find("(") + 1 : -1]) if "(" in cur_unit else 1
                return {
                    "date": search_date,
                    "currency": base_code,
                    "currency_name": row.get("cur_nm"),
                    "unit": unit,
                    "deal_bas_r": _to_float(row.get("deal_bas_r")),  # 매매 기준율
                    "ttb": _to_float(row.get("ttb")),                # 송금 받을 때
                    "tts": _to_float(row.get("tts")),                # 송금 보낼 때
                    "krw_per_1_unit": round(_to_float(row.get("deal_bas_r")) / unit, 4),
                }
        return {"error": f"통화 코드를 찾을 수 없습니다: {code}", "date": search_date}

    return {"error": "최근 7일간 환율 데이터가 없습니다."}


# ---------------------------------------------------------------------------
# 3) Sales DB (SQLite) 직접 연결
#    스키마: sales(country TEXT, amount REAL, currency TEXT)
# ---------------------------------------------------------------------------
def _db_connect() -> sqlite3.Connection:
    # 읽기 전용으로 연결 (LLM 이 DB 를 변경하지 못하도록)
    return sqlite3.connect(f"file:{SALES_DB_PATH.as_posix()}?mode=ro", uri=True)


def get_sales(country: str = "") -> dict:
    """매출 DB에서 국가별 매출을 조회합니다. 금액은 각 국가의 현지 통화 기준입니다.

    Args:
        country: 국가명 (예: 미국, 일본, 독일). 빈 문자열이면 전체 국가를 조회합니다.

    Returns:
        국가, 금액, 통화를 담은 매출 목록
    """
    try:
        with _db_connect() as conn:
            conn.row_factory = sqlite3.Row
            if country.strip():
                cur = conn.execute(
                    "SELECT country, amount, currency FROM sales WHERE country = ?",
                    (country.strip(),),
                )
            else:
                cur = conn.execute("SELECT country, amount, currency FROM sales")
            rows = [dict(r) for r in cur.fetchall()]
    except sqlite3.Error as e:
        return {"error": f"DB 조회 실패: {e}"}

    if not rows:
        return {"error": f"매출 데이터가 없습니다: {country}"}
    return {"sales": rows}


# ---------------------------------------------------------------------------
# Gemini 설정 (Tool Use: Python 함수를 그대로 tools 로 전달 → 자동 함수 호출)
# ---------------------------------------------------------------------------
SYSTEM_PROMPT = """당신은 'AI 경영정보 비서'입니다. 경영진의 질문에 한국어로 간결하고 정확하게 답합니다.

사용 가능한 도구:
- get_weather: 서울/뉴욕/베를린/도쿄의 현재 날씨
- get_exchange_rate: 한국수출입은행 기준 원화 환율
- get_sales: 국가별 매출 (현지 통화 기준)

규칙:
- 숫자 데이터는 반드시 도구로 조회하고 추측하지 마세요.
- 매출을 원화로 환산할 때는 get_exchange_rate 의 krw_per_1_unit 을 사용하세요 (JPY 는 100엔 단위 주의).
- 계산 과정과 기준일(환율 date)을 짧게 함께 보여주세요.
- 도구가 error 를 반환하면 그 내용을 사용자에게 알리세요.
"""

TOOLS = [get_weather, get_exchange_rate, get_sales]


def create_chat(client: genai.Client):
    return client.chats.create(
        model=GEMINI_MODEL,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            tools=TOOLS,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(
                maximum_remote_calls=10
            ),
        ),
    )


# ---------------------------------------------------------------------------
# Streamlit 웹 UI
# ---------------------------------------------------------------------------
def main():
    st.set_page_config(page_title="AI 경영정보 비서", page_icon="📊")
    st.title("📊 AI 경영정보 비서")
    st.caption("날씨 · 환율 · 매출 데이터를 물어보세요. (Gemini Tool Use, MCP 미사용)")

    if not GEMINI_API_KEY:
        st.error("GEMINI_API_KEY 가 .env 에 설정되지 않았습니다.")
        st.stop()

    if "chat" not in st.session_state:
        st.session_state.client = genai.Client(api_key=GEMINI_API_KEY)
        st.session_state.chat = create_chat(st.session_state.client)
        st.session_state.messages = []

    with st.sidebar:
        st.subheader("예시 질문")
        st.markdown(
            "- 지금 뉴욕 날씨 어때?\n"
            "- 오늘 달러 환율 알려줘\n"
            "- 일본 매출을 원화로 환산하면?\n"
            "- 전체 매출을 원화 합계로 보여줘"
        )
        if st.button("대화 초기화"):
            st.session_state.chat = create_chat(st.session_state.client)
            st.session_state.messages = []
            st.rerun()

    for msg in st.session_state.messages:
        with st.chat_message(msg["role"]):
            st.markdown(msg["content"])

    if prompt := st.chat_input("질문을 입력하세요"):
        st.session_state.messages.append({"role": "user", "content": prompt})
        with st.chat_message("user"):
            st.markdown(prompt)

        with st.chat_message("assistant"):
            with st.spinner("데이터 조회 중..."):
                try:
                    response = st.session_state.chat.send_message(prompt)
                    answer = response.text or "(응답이 비어 있습니다)"
                except Exception as e:  # noqa: BLE001
                    answer = f"오류가 발생했습니다: {e}"
            st.markdown(answer)
        st.session_state.messages.append({"role": "assistant", "content": answer})


if __name__ == "__main__":
    main()
