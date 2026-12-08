"""HTML -> PDF with a locally installed Chrome/Edge in headless mode (no extra Python packages)."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any


class PdfError(Exception):
    pass


def find_browser(candidates: list[str]) -> Path | None:
    for c in candidates:
        p = Path(c)
        if p.is_file():
            return p
    return None


def html_to_pdf(html_path: Path, pdf_path: Path, pdf_settings: dict[str, Any]) -> Path:
    browser = find_browser(list(pdf_settings["browser_candidates"]))
    if browser is None:
        raise PdfError("PDF 변환용 Chrome/Edge를 찾지 못했습니다 (settings.toml [pdf] browser_candidates 확인).")
    tmp = pdf_path.with_suffix(".tmp.pdf")
    cmd = [
        str(browser),
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        "--run-all-compositor-stages-before-draw",
        "--virtual-time-budget=10000",
        f"--print-to-pdf={tmp}",
        html_path.resolve().as_uri(),
    ]
    try:
        subprocess.run(cmd, capture_output=True, timeout=float(pdf_settings["timeout_sec"]), check=False)
    except subprocess.TimeoutExpired as e:
        raise PdfError(f"PDF 변환 시간 초과 ({pdf_settings['timeout_sec']}초)") from e
    if not tmp.is_file() or tmp.stat().st_size == 0:
        raise PdfError("PDF 파일이 만들어지지 않았습니다.")
    tmp.replace(pdf_path)
    return pdf_path
