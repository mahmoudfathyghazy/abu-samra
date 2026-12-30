import os
import re
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from tools import sql_tool  # noqa: E402
from tools.sql_tool import QUERIES, ToolError, describe_for_llm, run  # noqa: E402


class FakeCursor:
    description = [("a",), ("b",)]

    def __init__(self, log):
        self.log = log

    def execute(self, sql, params):
        self.log.append((sql, params))

    def fetchmany(self, n):
        return [(1, "x")]


class FakeConn:
    def __init__(self):
        self.log = []
        self.closed = False

    def cursor(self):
        return FakeCursor(self.log)

    def close(self):
        self.closed = True


def test_unknown_query_rejected():
    with pytest.raises(ToolError):
        run("drop_everything", {}, "Manager", FakeConn)


def test_wrong_role_rejected():
    with pytest.raises(ToolError):
        run("supplier_balances", {}, "Reception", FakeConn)
    with pytest.raises(ToolError):
        run("pending_approvals", {}, "Accounts", FakeConn)


def test_bad_param_type_rejected():
    with pytest.raises(ToolError):
        run("upcoming_departures", {"days_ahead": "30"}, "Manager", FakeConn)
    with pytest.raises(ToolError):
        run("upcoming_departures", {"days_ahead": True}, "Manager", FakeConn)
    with pytest.raises(ToolError):
        run("departure_seats", {"departure_code": "D-1'; DROP TABLE x"}, "Manager", FakeConn)
    with pytest.raises(ToolError):
        run("departure_seats", {"departure_code": "D-20270501" + chr(10)}, "Manager", FakeConn)
    with pytest.raises(ToolError):
        run("departure_seats", {}, "Manager", FakeConn)
    with pytest.raises(ToolError):
        run("departure_seats", {"departure_code": "D-1", "extra": 1}, "Manager", FakeConn)


def test_ok_run_uses_params_and_closes():
    conn = FakeConn()
    out = run("departure_seats", {"departure_code": "D-20270501"}, "Reception", lambda: conn)
    assert out == {"columns": ["a", "b"], "rows": [[1, "x"]], "row_count": 1}
    assert conn.log[0][1] == ["D-20270501"]
    assert conn.closed


def test_describe_for_llm_filters_by_role():
    rec = {q["name"] for q in describe_for_llm("Reception")}
    mgr = {q["name"] for q in describe_for_llm("Manager")}
    assert "pending_approvals" not in rec and "pending_approvals" in mgr
    assert "supplier_balances" not in rec


def test_every_query_is_safe_select():
    bad = re.compile(r"\b(INSERT|UPDATE|DELETE|EXEC|EXECUTE|DROP|ALTER|CREATE|MERGE|TRUNCATE)\b", re.I)
    for name, q in QUERIES.items():
        sql = q["sql"]
        assert sql.lstrip().upper().startswith("SELECT"), name
        assert ";" not in sql, name
        assert not bad.search(sql), name
        assert sql.count("?") == len(q["params"]), name
        assert set(q["roles"]) <= set(sql_tool.ROLES), name


def test_only_views_referenced():
    for name, q in QUERIES.items():
        tables = re.findall(r"\b(?:FROM|JOIN)\s+([A-Za-z0-9_.\[\]]+)", q["sql"], re.I)
        assert tables, name
        for t in tables:
            assert t.split(".")[-1].strip("[]").startswith("v_"), (name, t)


def test_no_personal_columns():
    pii = re.compile(r"\b(name_ar|phone|passport\w*|customer\w*|national_id)\b", re.I)
    for name, q in QUERIES.items():
        assert not pii.search(q["sql"]), name


def test_demo_database_answers_every_query():
    params = {"int": 365, "code": "D-20270501", "date": "2027-05-01"}
    for name, q in QUERIES.items():
        out = run(name, {p: params[kind] for p, kind in q["params"]}, "Manager")
        assert out["columns"], name
    seats = run("departure_by_date", {"depart_date": "2027-05-01"}, "Reception")
    assert dict(zip(seats["columns"], seats["rows"][0]))["seats_left"] == 12


def test_bad_date_rejected():
    for bad in ("1 May", "2027-02-30", "20270501", 5):
        with pytest.raises(ToolError):
            run("departure_by_date", {"depart_date": bad}, "Manager")


def test_demo_database_is_read_only():
    import sqlite3
    with pytest.raises(sqlite3.OperationalError):
        sql_tool.default_conn_factory().execute("DELETE FROM v_ai_supplier_balance")
