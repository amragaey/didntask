import json
import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

import psycopg
from psycopg.rows import dict_row

PLANS = {"basic": (4, "34.95"), "plus": (10, "64.95")}
CENT = Decimal("0.01")


class Problem(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


def require(condition, status, message):
    if not condition:
        raise Problem(status, message)


def invoice(member, plan, start):
    subtotal = Decimal(PLANS[plan][1])
    total = (subtotal * Decimal("1.075")).quantize(CENT, rounding=ROUND_HALF_UP)
    payload = {"member": member, "plan": plan, "start": start.isoformat(), "total": str(total)}
    url = os.environ["BILLING_URL"].rstrip("/") + "/invoices"
    request = Request(url, json.dumps(payload).encode(), {"Content-Type": "application/json",
                      "Idempotency-Key": f"{member}/{start}/{plan}"}, method="POST")
    try:
        with urlopen(request, timeout=3):
            pass
    except (URLError, OSError) as exc:
        raise Problem(502, "billing unavailable") from exc


def membership(db, action, data, today):
    require(data.get("role") == "staff", 403, "staff required")
    member = data.get("member")
    require(isinstance(member, str) and 0 < len(member) <= 64, 400, "invalid member")
    plan = data.get("plan")
    require(isinstance(plan, str) and plan in PLANS, 400, "unknown plan")
    if action == "renew":
        old = db.execute("SELECT ends FROM memberships WHERE member=%s FOR UPDATE", (member,)).fetchone()
        require(old, 404, "membership missing")
        require(old["ends"] < today, 409, "term still active")
    ends = today + timedelta(days=29)
    if action == "start":
        row = db.execute("INSERT INTO memberships VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING member",
                         (member, plan, today, ends)).fetchone()
        require(row, 409, "membership exists")
    else:
        db.execute("UPDATE memberships SET plan=%s, starts=%s, ends=%s WHERE member=%s", (plan, today, ends, member))
    invoice(member, plan, today)
    return 201, {"member": member, "plan": plan, "through": ends.isoformat()}


def booking(db, action, data, today):
    member, code = data.get("member"), data.get("class")
    require(isinstance(member, str) and isinstance(code, str), 400, "member and class required")
    person = db.execute("SELECT * FROM memberships WHERE member=%s FOR UPDATE", (member,)).fetchone()
    slot = db.execute("SELECT * FROM classes WHERE code=%s FOR UPDATE", (code,)).fetchone()
    require(person and slot, 404, "member or class missing")
    require(slot["day"] >= today, 409, "class has passed")
    if action == "cancel":
        old = db.execute("DELETE FROM bookings WHERE member=%s AND code=%s RETURNING status", (member, code)).fetchone()
        require(old, 404, "booking missing")
        if old["status"] == "confirmed":
            db.execute("UPDATE bookings SET status='confirmed' WHERE ticket=(SELECT ticket FROM bookings "
                       "WHERE code=%s AND status='waiting' ORDER BY ticket LIMIT 1)", (code,))
        return 200, {"status": "cancelled"}
    require(person["starts"] <= slot["day"] <= person["ends"], 409, "outside membership term")
    used = db.execute("SELECT count(*) AS n FROM bookings JOIN classes USING(code) WHERE member=%s "
                      "AND day BETWEEN %s AND %s", (member, person["starts"], person["ends"])).fetchone()["n"]
    require(used < PLANS[person["plan"]][0], 409, "visit limit reached")
    filled = db.execute("SELECT count(*) AS n FROM bookings WHERE code=%s AND status='confirmed'", (code,)).fetchone()["n"]
    status = "confirmed" if filled < slot["capacity"] else "waiting"
    saved = db.execute("INSERT INTO bookings(member,code,status) VALUES (%s,%s,%s) ON CONFLICT DO NOTHING RETURNING ticket",
                       (member, code, status)).fetchone()
    require(saved, 409, "already booked")
    return 201, {"ticket": saved["ticket"], "status": status}


def classes(db, query, today):
    style = query.get("style", [None])[0]
    sql = "SELECT code, style, day, capacity FROM classes WHERE day >= %s"
    args = [today]
    if style is not None:
        sql += " AND style=%s"
        args.append(style)
    if "min_capacity" in query:
        minimum = int(query["min_capacity"][0])
        require(minimum > 0, 400, "positive capacity required")
        sql += " AND capacity >= %s"
        args.append(minimum)
    rows = db.execute(sql + " ORDER BY day, code DESC", args).fetchall()
    return 200, [dict(row, day=row["day"].isoformat()) for row in rows]


class API(BaseHTTPRequestHandler):
    def handle_json(self):
        try:
            status, body = self.dispatch()
        except Problem as exc:
            status, body = exc.status, {"error": exc.message}
        except (ValueError, UnicodeError):
            status, body = 400, {"error": "invalid request"}
        except psycopg.Error:
            status, body = 503, {"error": "database unavailable"}
        encoded = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def dispatch(self):
        url = urlsplit(self.path)
        today = datetime.now(timezone.utc).date()
        if self.command == "GET" and url.path == "/health":
            return 200, {"status": "ok"}
        if self.command == "GET" and url.path == "/classes":
            with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as db:
                return classes(db, parse_qs(url.query, keep_blank_values=True), today)
        routes = {"/memberships/start": membership, "/memberships/renew": membership,
                  "/bookings/book": booking, "/bookings/cancel": booking}
        require(self.command == "POST" and url.path in routes, 404, "unknown route")
        length = int(self.headers.get("Content-Length", "0"))
        require(0 < length <= 8192, 400, "invalid body size")
        data = json.loads(self.rfile.read(length))
        require(isinstance(data, dict), 400, "object required")
        with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as db:
            return routes[url.path](db, url.path.rsplit("/", 1)[1], data, today)

    do_GET = do_POST = handle_json


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8000), API).serve_forever()
