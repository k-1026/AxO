"""Numeric calculations done in code, not by the LLM."""

from __future__ import annotations

from typing import Any


def cagr(start_value: float, end_value: float, years: float) -> float | None:
    """Compound annual growth rate as a fraction (0.05 = 5%). None when undefined."""
    if years <= 0 or start_value <= 0 or end_value < 0:
        return None
    return (end_value / start_value) ** (1 / years) - 1


def build_series(fact_ids: list[str], facts_by_id: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Turn fact ids into a year-sorted series and compute its CAGR.

    Values, years and units always come from the research facts, never from the LLM.
    Facts without value/year, or with a unit different from the first usable fact, are skipped.
    For duplicate years the first fact listed wins.
    """
    points: dict[int, dict[str, Any]] = {}
    unit: str | None = None
    skipped: list[str] = []
    for fid in fact_ids:
        f = facts_by_id.get(fid)
        if not f or "value" not in f or "year" not in f:
            skipped.append(fid)
            continue
        f_unit = f.get("unit", "")
        if unit is None:
            unit = f_unit
        if f_unit != unit or f["year"] in points:
            skipped.append(fid)
            continue
        points[f["year"]] = {"year": f["year"], "value": f["value"], "fact_id": fid}

    series = [points[y] for y in sorted(points)]
    result: dict[str, Any] = {"unit": unit or "", "points": series, "skipped_fact_ids": skipped,
                              "cagr": None, "cagr_period": None}
    if len(series) >= 2:
        first, last = series[0], series[-1]
        rate = cagr(first["value"], last["value"], last["year"] - first["year"])
        if rate is not None:
            result["cagr"] = round(rate, 4)
            result["cagr_period"] = f"{first['year']}~{last['year']}"
    return result


def share_total(shares: list[float]) -> float:
    return round(sum(shares), 2)
