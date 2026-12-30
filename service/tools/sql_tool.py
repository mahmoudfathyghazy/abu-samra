"""SQL tool for the AI agent: a fixed whitelist of named, parameterized queries over views.

The LLM never writes SQL. It picks a query name and fills the parameters.
No query selects customer names, phones or passport numbers.
"""
import datetime
import decimal
import re

from . import demo_db

MANAGER, RECEPTION, ACCOUNTS = "Manager", "Reception", "Accounts"
ROLES = (MANAGER, RECEPTION, ACCOUNTS)

MAX_ROWS = 50
_CODE_RE = re.compile(r"[A-Za-z0-9_-]{1,20}")

QUERIES = {
    "upcoming_departures": {
        "description": "Departures leaving in the next N days with capacity, seats sold, seats on hold and seats left (empty when capacity is unknown).",
        "sql": "SELECT departure_code, program_name, depart_date, status, capacity, seats_sold, seats_on_hold, seats_left FROM v_ai_departure_seats "
               "WHERE depart_date BETWEEN date('now', 'localtime') AND date('now', 'localtime', '+' || ? || ' days') "
               "AND status NOT IN ('CANCELLED','CLOSED') ORDER BY depart_date",
        "params": [("days_ahead", "int")],
        "roles": [MANAGER, RECEPTION, ACCOUNTS],
    },
    "departure_seats": {
        "description": "Seats left for one departure, by departure code (example D-20270501).",
        "sql": "SELECT departure_code, program_name, depart_date, status, capacity, seats_sold, seats_on_hold, seats_left FROM v_ai_departure_seats WHERE departure_code = ?",
        "params": [("departure_code", "code")],
        "roles": [MANAGER, RECEPTION, ACCOUNTS],
    },
    "departure_by_date": {
        "description": "Seats left for the departures leaving on one date, as YYYY-MM-DD (example 1 May = 2027-05-01).",
        "sql": "SELECT departure_code, program_name, depart_date, status, capacity, seats_sold, seats_on_hold, seats_left FROM v_ai_departure_seats WHERE depart_date = ?",
        "params": [("depart_date", "date")],
        "roles": [MANAGER, RECEPTION, ACCOUNTS],
    },
    "follow_ups_due": {
        "description": "Count of open customer follow-ups that are due today, overdue, and due later.",
        "sql": "SELECT SUM(CASE WHEN due_date = date('now', 'localtime') THEN open_count ELSE 0 END) AS due_today, "
               "SUM(CASE WHEN due_date < date('now', 'localtime') THEN open_count ELSE 0 END) AS overdue, "
               "SUM(CASE WHEN due_date > date('now', 'localtime') THEN open_count ELSE 0 END) AS later FROM v_ai_follow_up_open",
        "params": [],
        "roles": [MANAGER, RECEPTION],
    },
    "pending_approvals": {
        "description": "Count of requests waiting for the manager's decision, by request type.",
        "sql": "SELECT request_type, pending_count FROM v_ai_pending_approval ORDER BY pending_count DESC",
        "params": [],
        "roles": [MANAGER],
    },
    "supplier_balances": {
        "description": "Supplier accounts: billed, paid and balance per currency (balance above 0 means we owe).",
        "sql": "SELECT supplier_name, supplier_type, currency, billed, paid, balance FROM v_ai_supplier_balance ORDER BY ABS(balance) DESC",
        "params": [],
        "roles": [MANAGER, ACCOUNTS],
    },
}


class ToolError(ValueError):
    """Raised for an unknown query, a forbidden role or a bad parameter."""


def default_conn_factory():
    """The synthetic demo database. Point this at your own read-only views to use real tables."""
    return demo_db.connect()


def _check_param(name, kind, value):
    if kind == "int":
        if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 365:
            raise ToolError(f"param '{name}' must be an integer 0..365")
    elif kind == "code":
        if not isinstance(value, str) or not _CODE_RE.fullmatch(value):
            raise ToolError(f"param '{name}' must be a code of letters, digits, - or _ (max 20)")
    elif kind == "date":
        try:
            if not isinstance(value, str) or datetime.date.fromisoformat(value).isoformat() != value:
                raise ValueError
        except ValueError:
            raise ToolError(f"param '{name}' must be a date YYYY-MM-DD") from None
    else:
        raise ToolError(f"unknown param type '{kind}'")
    return value


def _jsonable(v):
    if isinstance(v, decimal.Decimal):
        return float(v)
    if isinstance(v, (datetime.date, datetime.datetime)):
        return v.isoformat()
    return v


def run(name, params, role, conn_factory=None):
    """Run one whitelisted query. Returns {"columns", "rows", "row_count"}."""
    q = QUERIES.get(name) if isinstance(name, str) else None
    if q is None:
        raise ToolError(f"unknown query '{name}'")
    if role not in q["roles"]:
        raise ToolError(f"role '{role}' may not run '{name}'")
    params = params or {}
    if not isinstance(params, dict):
        raise ToolError("params must be an object")
    expected = [p[0] for p in q["params"]]
    if set(params) != set(expected):
        raise ToolError(f"params must be exactly: {expected}")
    values = [_check_param(n, k, params[n]) for n, k in q["params"]]

    conn = (conn_factory or default_conn_factory)()
    try:
        cur = conn.cursor()
        cur.execute(q["sql"], values)
        columns = [c[0] for c in cur.description]
        rows = [[_jsonable(v) for v in r] for r in cur.fetchmany(MAX_ROWS)]
    finally:
        conn.close()
    return {"columns": columns, "rows": rows, "row_count": len(rows)}


def describe_for_llm(role):
    """Queries this role may use, as JSON-able dicts."""
    return [
        {
            "name": n,
            "description": q["description"],
            "params": [{"name": p, "type": "integer" if t == "int" else "string"} for p, t in q["params"]],
        }
        for n, q in QUERIES.items()
        if role in q["roles"]
    ]
