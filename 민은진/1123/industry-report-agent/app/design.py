"""Reads 디자인시스템.md: the design-tokens JSON block and the writing-rules section."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

TOKENS_BLOCK = re.compile(r"```json design-tokens\s*\n(.*?)\n```", re.S)
RULES_HEADING = "## 작성 규칙"


class DesignError(Exception):
    pass


@dataclass(frozen=True)
class DesignSystem:
    tokens: dict[str, Any]
    writing_rules: str

    def css_variables(self) -> str:
        """`--color-primary: #...;` lines for colors, sizes and layout tokens."""
        lines = []
        for group, prefix in (("colors", "color"), ("sizes", "size"), ("layout", "layout")):
            for key, value in self.tokens.get(group, {}).items():
                lines.append(f"--{prefix}-{key}: {value};")
        for key, value in self.tokens.get("fonts", {}).items():
            if key != "stylesheet":
                lines.append(f"--font-{key}: {value};")
        return "\n".join(lines)


def load_design_system(path: Path) -> DesignSystem:
    if not path.is_file():
        raise DesignError(f"디자인 시스템 문서가 없습니다: {path}")
    text = path.read_text(encoding="utf-8")
    m = TOKENS_BLOCK.search(text)
    if not m:
        raise DesignError(f"{path.name}에 ```json design-tokens 블록이 없습니다.")
    try:
        tokens = json.loads(m.group(1))
    except json.JSONDecodeError as e:
        raise DesignError(f"{path.name}의 design-tokens JSON 오류: {e}") from e
    for group in ("brand", "colors", "fonts", "sizes", "layout", "chart"):
        if group not in tokens:
            raise DesignError(f"design-tokens에 '{group}' 항목이 없습니다.")

    rules = ""
    if RULES_HEADING in text:
        rules = text.split(RULES_HEADING, 1)[1]
        rules = re.split(r"\n## ", rules, maxsplit=1)[0].strip()
    return DesignSystem(tokens=tokens, writing_rules=rules)
