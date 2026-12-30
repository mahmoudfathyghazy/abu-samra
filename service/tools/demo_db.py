"""SYNTHETIC demo database: SQLite in memory, made again for every question. All rows are invented (SYN); no real trip, supplier or price."""
import datetime as dt
import sqlite3

SCHEMA = """
CREATE TABLE v_ai_departure_seats (departure_code TEXT, program_name TEXT, depart_date TEXT, status TEXT,
  capacity INT, seats_sold INT, seats_on_hold INT, seats_left INT);
CREATE TABLE v_ai_follow_up_open (due_date TEXT, open_count INT);
CREATE TABLE v_ai_pending_approval (request_type TEXT, pending_count INT);
CREATE TABLE v_ai_supplier_balance (supplier_name TEXT, supplier_type TEXT, currency TEXT, billed REAL, paid REAL, balance REAL);
"""
DEPARTURES = [  # code, program, date, status, capacity, sold, on hold
    ("D-20270115", "عمرة نص السنة 10 ليالي (SYN)", "2027-01-15", "OPEN", 45, 38, 3),
    ("D-20270205", "عمرة شعبان 15 ليلة (SYN)", "2027-02-05", "OPEN", 50, 22, 5),
    ("D-20270301", "عمرة رمضان أول العشر (SYN)", "2027-03-01", "OPEN", 60, 57, 2),
    ("D-20270320", "عمرة العشر الأواخر (SYN)", "2027-03-20", "FULL", 40, 40, 0),
    ("D-20270501", "عمرة مايو اقتصادي (SYN)", "2027-05-01", "OPEN", 45, 29, 4),
    ("D-20270610", "عمرة الصيف (SYN)", "2027-06-10", "DRAFT", None, 6, 1),
]
FOLLOW_UPS = [(-3, 2), (-1, 4), (0, 5), (2, 3), (7, 6)]  # days from today, open count
APPROVALS = [("استرداد", 2), ("خصم استثنائي", 1), ("تمديد حجز مؤقت", 3)]
SUPPLIERS = [
    ("Makkah Hotel A (SYN)", "HOTEL", "SAR", 120000, 90000, 30000),
    ("Madinah Hotel B (SYN)", "HOTEL", "SAR", 64000, 64000, 0),
    ("Ground Services A (SYN)", "GROUND", "SAR", 48000, 30000, 18000),
    ("Airline Group Desk (SYN)", "AIRLINE", "EGP", 950000, 700000, 250000),
]


def connect() -> sqlite3.Connection:
    con = sqlite3.connect(":memory:")
    con.executescript(SCHEMA)
    con.executemany("INSERT INTO v_ai_departure_seats VALUES (?,?,?,?,?,?,?,?)",
                    [(*d, d[4] - d[5] - d[6] if d[4] else None) for d in DEPARTURES])
    today = dt.date.today()
    con.executemany("INSERT INTO v_ai_follow_up_open VALUES (?,?)",
                    [((today + dt.timedelta(days=n)).isoformat(), count) for n, count in FOLLOW_UPS])
    con.executemany("INSERT INTO v_ai_pending_approval VALUES (?,?)", APPROVALS)
    con.executemany("INSERT INTO v_ai_supplier_balance VALUES (?,?,?,?,?,?)", SUPPLIERS)
    con.commit()
    con.execute("PRAGMA query_only = ON")  # from here on: reading only
    return con
