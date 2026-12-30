import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app import agent as agent_mod  # noqa: E402
from app.agent import NO_INFO_MESSAGE, NOT_AVAILABLE_MESSAGE, ToolAgent  # noqa: E402
from app.llm import LLMError, strip_think  # noqa: E402
from tools import sql_tool  # noqa: E402


class FakeLLM:
    ready = True

    def __init__(self, script):
        self.script = list(script)
        self.calls = []

    def chat(self, messages, tools=None, max_tokens=800):
        self.calls.append((list(messages), tools))
        item = self.script.pop(0) if len(self.script) > 1 else self.script[0]
        if isinstance(item, Exception):
            raise item
        return item


def call(name, args, id_="c1"):
    return {"content": "", "tool_calls": [{"id": id_, "name": name, "args": args}]}


def say(text):
    return {"content": text, "tool_calls": []}


class FakeRag:
    def __init__(self, hits):
        self.hits = hits

    def search(self, q, k=5):
        return self.hits


def hit(score=0.8, below=False):
    return {"id": "r1", "text": "نص البند", "source": "ضوابط العمرة 1448", "section": "الباب 2", "sub": "",
            "clauses": "7", "pages": "3", "synthetic": False, "score": score, "below_threshold": below}


class FakeConn:
    def cursor(self):
        return self

    description = [("supplier_name",), ("balance",)]

    def execute(self, sql, params):
        pass

    def fetchmany(self, n):
        return [("Makkah Hotel A (SYN)", 30000.0)]

    def close(self):
        pass


def patch_db(monkeypatch):
    monkeypatch.setattr(sql_tool, "default_conn_factory", lambda: FakeConn())


def test_rules_question_cited(monkeypatch):
    llm = FakeLLM([call("search_rules", {"query": "سن المعتمر"}), say("حسب ضوابط العمرة 1448، الباب 2، البند 7: ...")])
    r = ToolAgent(llm, FakeRag([hit()])).answer("سن المعتمر؟", [], "Reception")
    assert "البند 7" in r["answer"] and r["confidence"] == "high"
    assert r["sources"][0]["id"] == "r1" and r["sources"][0]["clauses"] == "7"
    assert r["tool_calls"] == [{"name": "search_rules", "args": {"query": "سن المعتمر"}, "ok": True}]


def test_below_threshold_no_info():
    llm = FakeLLM([call("search_rules", {"query": "x"}), say("إجابة متخمنة")])
    r = ToolAgent(llm, FakeRag([hit(0.2, True)])).answer("سؤال", [], "Manager")
    assert r["answer"] == NO_INFO_MESSAGE and r["confidence"] == "none" and r["sources"] == []


def test_reception_profit_refused(monkeypatch):
    patch_db(monkeypatch)
    llm = FakeLLM([call("run_query", {"name": "supplier_balances", "params": {}}),
                   say("الرصيد 30000 ريال")])
    r = ToolAgent(llm, FakeRag([])).answer("أرصدة الموردين؟", [], "Reception")
    assert r["tool_calls"][0]["ok"] is False
    assert not any(ch.isdigit() for ch in r["answer"])
    # the Reception tool list does not even mention the money query
    tools = llm.calls[0][1]
    desc = [t for t in tools if t["function"]["name"] == "run_query"][0]["function"]["description"]
    assert "supplier_balances" not in desc and "upcoming_departures" in desc


def test_manager_sql_ok(monkeypatch):
    patch_db(monkeypatch)
    llm = FakeLLM([call("run_query", {"name": "supplier_balances", "params": {}}),
                   say("الرصيد 30000 ريال")])
    r = ToolAgent(llm, FakeRag([])).answer("أرصدة الموردين؟", [], "Manager")
    assert r["tool_calls"][0]["ok"] is True and "30000" in r["answer"]


def test_max_three_rounds():
    llm = FakeLLM([call("search_rules", {"query": "x"})])  # never stops asking
    r = ToolAgent(llm, FakeRag([hit()])).answer("سؤال", [], "Manager")
    assert len(r["tool_calls"]) == 3
    assert len(llm.calls) == 4 and llm.calls[-1][1] is None  # last call has no tools
    assert r["answer"] == NO_INFO_MESSAGE


def many(n, start=0):
    return {"content": "", "tool_calls": [{"id": f"c{start + i}", "name": "search_rules", "args": {"query": "x"}} for i in range(n)]}


def test_total_cap():
    llm = FakeLLM([many(3)])  # asks for 3 calls every round
    r = ToolAgent(llm, FakeRag([hit()])).answer("سؤال", [], "Manager")
    assert len(r["tool_calls"]) <= 8
    assert llm.calls[-1][1] is None  # final call has no tools


def test_llm_error_message():
    r = ToolAgent(FakeLLM([LLMError("down")]), FakeRag([])).answer("سؤال", [], "Manager")
    assert r["answer"] == NOT_AVAILABLE_MESSAGE and r["confidence"] == "none"


def test_think_stripped():
    assert strip_think("<think>سر داخلي</think>الإجابة") == "الإجابة"
    assert strip_think("<think>مقطوع") == ""


def test_init_agent_keeps_not_wired_without_token(monkeypatch):
    monkeypatch.setattr(agent_mod, "agent", agent_mod.NotWiredAgent())
    monkeypatch.setattr(agent_mod.llm_mod.llm, "_token", None)
    agent_mod.init_agent()
    assert isinstance(agent_mod.agent, agent_mod.NotWiredAgent)
