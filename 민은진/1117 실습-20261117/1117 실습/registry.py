"""서브에이전트 레지스트리: agents/ 폴더의 정의 파일(*.yaml)을 읽어 에이전트 목록을 만든다.

- agents/에 YAML 파일을 하나 추가하면 코드 수정 없이 에이전트가 늘어난다.
- 시스템 프롬프트는 모든 에이전트가 agents/_template.md(공용 템플릿 + 보고 양식)를 쓰고,
  {role}과 {role_specific_rules} 자리만 정의 파일 값으로 채운다.
- 각 에이전트는 agent_loop.run_agent로 자기 도구만 가지고 루프를 돈다.
"""

import threading
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from agent_loop import run_agent
from tool import TOOL_REGISTRY

AGENTS_DIR = Path(__file__).resolve().parent / "agents"
TEMPLATE = (AGENTS_DIR / "_template.md").read_text(encoding="utf-8")


@dataclass
class Agent:
    name: str
    description: str                 # 오케스트레이터가 읽는 설명 (무엇을 · 언제 · 언제 쓰지 않는지)
    system_prompt: str               # 서브에이전트 자신이 읽는 지침 (공용 템플릿으로 만든 것)
    tools: list[str] = field(default_factory=list)
    max_tool_calls: int = 5


def _load(path: Path) -> Agent:
    """정의 파일 하나를 Agent로 만든다."""
    d = yaml.safe_load(path.read_text(encoding="utf-8"))
    rules = "\n- ".join(d["role_specific_rules"])  # 템플릿의 '- {role_specific_rules}' 자리에 여러 줄로
    unknown = [t for t in d["tools"] if t not in TOOL_REGISTRY]
    if unknown:
        raise ValueError(f"{path.name}: tool.py에 없는 도구 {unknown}")
    return Agent(
        name=d["name"],
        description=" ".join(d["description"].split()),
        system_prompt=TEMPLATE.format(role=d["role"], role_specific_rules=rules),
        tools=d["tools"],
        max_tool_calls=d.get("max_tool_calls", 5),
    )


DEFINITIONS: dict[str, Agent] = {a.name: a for a in map(_load, sorted(AGENTS_DIR.glob("*.yaml")))}


def agent_list() -> str:
    """오케스트레이터 시스템 프롬프트에 끼워 넣을 '- 이름: 설명' 목록."""
    return "\n".join(f"- {a.name}: {a.description}" for a in DEFINITIONS.values())


# ---------------------------------------------------------------- 진행 알림 (화면용)
_local = threading.local()  # 요청을 처리하는 스레드마다 따로 알림 받을 함수를 둔다


def set_listener(fn) -> None:
    """서브에이전트 안의 도구 호출 알림을 받을 함수 fn(agent_name, event)을 등록한다 (없으면 None)."""
    _local.listener = fn


def _runner(agent: Agent):
    """오케스트레이터가 부를 함수: task(업무 지시서) → 서브에이전트 최종 보고."""
    def run(task: str) -> str:
        listener = getattr(_local, "listener", None)
        return run_agent(
            task,
            system_prompt=agent.system_prompt,
            tools=[TOOL_REGISTRY[t][0] for t in agent.tools],         # 이 에이전트 전용 도구 명세
            functions={t: TOOL_REGISTRY[t][1] for t in agent.tools},  # 이 에이전트 전용 도구 함수
            max_tool_calls=agent.max_tool_calls,
            on_event=(lambda e: listener(agent.name, e)) if listener else None,
        )
    return run


AGENTS = {name: _runner(a) for name, a in DEFINITIONS.items()}  # 이름 → 실행 함수 (orchestrator.py가 씀)
