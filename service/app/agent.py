from typing import Protocol

NOT_WIRED_MESSAGE = "المساعد الذكي لسه مش متوصل. جرّب تاني بعد ما تحط HF_TOKEN وتبني الفهرس (شوف README)."


class Agent(Protocol):
    def answer(self, question: str, history: list[dict], role: str) -> dict:
        """Return {"answer", "sources", "tool_calls", "confidence"}."""
        ...


class NotWiredAgent:
    ready = False

    def answer(self, question: str, history: list[dict], role: str) -> dict:
        return {"answer": NOT_WIRED_MESSAGE, "sources": [], "tool_calls": [], "confidence": "none"}


agent: Agent = NotWiredAgent()


# ---------------------------------------------------------------- ToolAgent
import json  # noqa: E402

from tools import sql_tool  # noqa: E402

from . import llm as llm_mod  # noqa: E402
from . import rag as rag_mod  # noqa: E402

MAX_ROUNDS = 3
MAX_CALLS_TOTAL = 8
NOT_AVAILABLE_MESSAGE = "المساعد مش متاح دلوقتي. جرّب تاني بعد شوية."
NO_INFO_MESSAGE = "معنديش معلومة مؤكدة عن ده. الأفضل تسأل المدير."
DENIED_MESSAGE = "صلاحيتك مش بتسمح بالمعلومة دي. اسأل المدير."
MAX_TEXT = 900

SYSTEM_PROMPT = """إنت «أبو سمرة»، مساعد داخلي لموظفين غازي تورز (عمرة). اتكلم بالعربي المصري، قصير ومباشر.
- جاوب من نتائج الأدوات بس. ماتخمنش ومالكش معلومات من عندك.
- للأسئلة عن الضوابط استخدم search_rules. للأرقام والرحلات استخدم run_query.
- اذكر المصدر: لو من كتاب الضوابط قول «ضوابط العمرة 1448، <القسم>، البند <رقم>». لو المستند اصطناعي (synthetic) اذكر اسمه وقول إنه مستند شركة اصطناعي.
- لو نتايج البحث كلها تحت الحد ومفيش إجابة من run_query، قول «معنديش معلومة مؤكدة عن ده» وانصح يسأل المدير.
- ماتعرضش أسماء عملاء ولا تليفونات ولا أرقام باسبور أبدًا.
- موظف Reception ماياخدش أي أرقام فلوس (إيراد، تكلفة، ربح، أرصدة). لو سأل، اعتذر وقوله يسأل المدير."""


def _tools_for(role: str) -> list[dict]:
    allowed = sql_tool.describe_for_llm(role)
    lines = []
    for q in allowed:
        ps = ", ".join(f"{p['name']}:{p['type']}" for p in q["params"]) or "no params"
        lines.append(f"- {q['name']}({ps}): {q['description']}")
    desc = "Run one named query. Allowed names for this user:\n" + ("\n".join(lines) or "(none)")
    return [
        {"type": "function", "function": {
            "name": "search_rules",
            "description": "Search the Umrah 1448 ministry rules and the synthetic company documents. Use for any rules/procedure question.",
            "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
        }},
        {"type": "function", "function": {
            "name": "run_query",
            "description": desc,
            "parameters": {"type": "object", "properties": {
                "name": {"type": "string", "enum": [q["name"] for q in allowed]},
                "params": {"type": "object", "description": "Parameters exactly as listed for the query."},
            }, "required": ["name"]},
        }},
    ]


class ToolAgent:
    def __init__(self, llm=None, rag=None):
        self.llm = llm or llm_mod.llm
        self.rag = rag or rag_mod

    @property
    def ready(self) -> bool:
        return bool(getattr(self.llm, "ready", False))

    def _exec(self, name, args, role, state) -> tuple[dict, bool]:
        """Run one tool. Returns (result for the LLM, ok)."""
        if name == "search_rules":
            q = args.get("query")
            if not isinstance(q, str) or not q.strip():
                return {"error": "query is required"}, False
            hits = self.rag.search(q.strip()[:500], 5)
            good = [h for h in hits if not h.get("below_threshold")]
            for h in good:
                state["sources"].setdefault(h["id"], {k: h.get(k) for k in ("id", "source", "section", "clauses", "score")})
            if good:
                state["evidence"] = True
            shown = [{**{k: h.get(k) for k in ("id", "source", "section", "sub", "clauses", "pages", "synthetic", "score", "below_threshold")},
                      "text": (h.get("text") or "")[:MAX_TEXT]} for h in hits]
            return {"results": shown, "all_below_threshold": not good}, True
        if name == "run_query":
            try:
                res = sql_tool.run(args.get("name"), args.get("params") or {}, role)
            except sql_tool.ToolError as e:
                state["denied"] = True
                return {"error": str(e)}, False
            except Exception:  # noqa: BLE001 - DB down etc.; never leak details
                return {"error": "query failed"}, False
            state["evidence"] = True
            return res, True
        return {"error": f"unknown tool '{name}'"}, False

    def answer(self, question: str, history: list[dict], role: str) -> dict:
        state = {"sources": {}, "evidence": False, "denied": False}
        calls_log: list[dict] = []
        msgs = [{"role": "system", "content": SYSTEM_PROMPT}]
        for m in history[-10:]:
            if m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str):
                msgs.append({"role": m["role"], "content": m["content"]})
        msgs.append({"role": "user", "content": question})
        tools = _tools_for(role)
        text = ""
        total_calls = 0
        try:
            for rnd in range(MAX_ROUNDS + 1):
                last = rnd == MAX_ROUNDS or total_calls >= MAX_CALLS_TOTAL
                reply = self.llm.chat(msgs, None if last else tools)
                if last or not reply["tool_calls"]:
                    text = reply["content"] or ""  # final round: tool calls are ignored
                    break
                msgs.append({"role": "assistant", "content": reply["content"] or "", "tool_calls": [
                    {"id": c["id"], "type": "function", "function": {"name": c["name"], "arguments": json.dumps(c["args"], ensure_ascii=False)}}
                    for c in reply["tool_calls"]]})
                for c in reply["tool_calls"]:
                    if total_calls >= MAX_CALLS_TOTAL:
                        msgs.append({"role": "tool", "tool_call_id": c["id"], "content": "skipped: too many calls"})
                        continue
                    total_calls += 1
                    result, ok = self._exec(c["name"], c["args"], role, state)
                    calls_log.append({"name": c["name"], "args": c["args"], "ok": ok})
                    msgs.append({"role": "tool", "tool_call_id": c["id"],
                                 "content": json.dumps(result, ensure_ascii=False, default=str)})
        except llm_mod.LLMError:
            return {"answer": NOT_AVAILABLE_MESSAGE, "sources": [], "tool_calls": calls_log, "confidence": "none"}

        if not state["evidence"]:
            msg = DENIED_MESSAGE if state["denied"] else NO_INFO_MESSAGE
            return {"answer": msg, "sources": [], "tool_calls": calls_log, "confidence": "none"}
        if not text:
            return {"answer": NO_INFO_MESSAGE, "sources": [], "tool_calls": calls_log, "confidence": "none"}
        sources = list(state["sources"].values())
        return {"answer": text, "sources": sources, "tool_calls": calls_log, "confidence": "high"}


def init_agent() -> None:
    """Use ToolAgent only when the LLM token and the RAG index are both available."""
    global agent
    try:
        if llm_mod.llm.ready and rag_mod.rag.ready:
            agent = ToolAgent()
    except Exception:  # noqa: BLE001 - keep NotWiredAgent
        pass
