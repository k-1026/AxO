import pytest

from app.calc import build_series, cagr, share_total

FACTS = {
    "A": {"value": 10, "unit": "조 원", "year": 2021},
    "B": {"value": 17, "unit": "조 원", "year": 2024},
    "C": {"value": 100, "unit": "억 달러", "year": 2025},
    "D": {"value": 11, "unit": "조 원", "year": 2021},
    "E": {"unit": "조 원", "year": 2022},
}


def test_cagr():
    assert cagr(100, 121, 2) == pytest.approx(0.10)
    assert cagr(0, 10, 2) is None
    assert cagr(10, 20, 0) is None


def test_build_series_sorts_and_computes_cagr():
    s = build_series(["B", "A"], FACTS)
    assert [p["year"] for p in s["points"]] == [2021, 2024]
    assert s["unit"] == "조 원"
    assert s["cagr"] == pytest.approx(0.1935, abs=1e-4)
    assert s["cagr_period"] == "2021~2024"


def test_build_series_skips_bad_facts():
    s = build_series(["A", "C", "D", "E", "Z", "B"], FACTS)
    assert s["skipped_fact_ids"] == ["C", "D", "E", "Z"]  # unit, dup year, no value, unknown
    assert [p["fact_id"] for p in s["points"]] == ["A", "B"]


def test_build_series_single_point_has_no_cagr():
    s = build_series(["A"], FACTS)
    assert s["cagr"] is None and len(s["points"]) == 1


def test_share_total():
    assert share_total([30.1, 20.25]) == 50.35
