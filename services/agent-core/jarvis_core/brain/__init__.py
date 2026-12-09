"""JARVIS Phase 6 AI Brain subsystem (Tool Registry, Prompt Injection Guard, Local Intent & DAG Planner)."""

from .planner import build_local_plan, detect_prompt_injection, probe_ollama, wrap_untrusted_data
from .tools import TOOL_REGISTRY, get_tool_definition, list_tools

__all__ = [
    "TOOL_REGISTRY",
    "get_tool_definition",
    "list_tools",
    "probe_ollama",
    "wrap_untrusted_data",
    "detect_prompt_injection",
    "build_local_plan",
]
