import json
import os
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

import psycopg
from psycopg.rows import dict_row


class Problem(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


def fee(due, end):
    days = max(0, (end - due).days)
    amount = min(Decimal("12.00"), days * Decimal("0.375"))
    return amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def loans(db, member, query, today):
    status = next((s for s in query.get("status", []) if s), "all")
    if status not in ("all", "open", "returned"):
        raise Problem(400, "Unknown loan status")
    book = None
    if "book_id" in query:
        value = query["book_id"][0]
        if not value.isascii() or not value.isdecimal() or int(value) < 1:
            raise Problem(400, "Expected a positive book_id")
        book = int(value)
    rows = db.execute("SELECT id, book_id, due_on, returned_on FROM loans WHERE member_id = %s "
                      "ORDER BY due_on ASC, id DESC", (member["id"],)).fetchall()
    result = []
    for row in rows:
        if book is not None and row["book_id"] != book:
            continue
        state = "returned" if row["returned_on"] else "open"
        if status in ("all", state):
            end = row["returned_on"] or today
            result.append({**row, "status": state, "fee": fee(row["due_on"], end)})
    return result


def change(db, action, member, book, today):
    mid = member["id"]
    loan = db.execute("SELECT * FROM loans WHERE book_id = %s AND returned_on IS NULL", (book,)).fetchone()
    first = db.execute("SELECT member_id FROM reservations WHERE book_id = %s ORDER BY id LIMIT 1",
                       (book,)).fetchone()
    if action == "/reservations":
        if not loan or loan["member_id"] == mid:
            raise Problem(409, "Only another reader's checked-out book can be reserved")
        added = db.execute("INSERT INTO reservations (book_id, member_id) VALUES (%s, %s) "
                           "ON CONFLICT DO NOTHING RETURNING id", (book, mid)).fetchone()
        if not added:
            raise Problem(409, "Already reserved")
        return 201, added, None
    if action == "/loans":
        if loan or (first and first["member_id"] != mid):
            raise Problem(409, "Book unavailable")
        count = db.execute("SELECT count(*) AS n FROM loans WHERE member_id = %s AND returned_on IS NULL",
                           (mid,)).fetchone()["n"]
        if count >= 4:
            raise Problem(409, "Loan limit reached")
        due = today + timedelta(days=21)
        new = db.execute("INSERT INTO loans (book_id, member_id, due_on) VALUES (%s, %s, %s) RETURNING id",
                         (book, mid, due)).fetchone()
        if first:
            db.execute("DELETE FROM reservations WHERE book_id = %s AND member_id = %s", (book, mid))
        return 201, {**new, "due_on": due}, None
    if not loan:
        raise Problem(409, "No open loan")
    if loan["member_id"] != mid and member["role"] != "librarian":
        raise Problem(403, "Return requires borrower or librarian")
    db.execute("UPDATE loans SET returned_on = %s WHERE id = %s", (today, loan["id"]))
    notice = {"member_id": first["member_id"], "book_id": book, "event": "available"} if first else None
    return 200, {"fee": fee(loan["due_on"], today)}, notice


def notify(message):
    url = os.environ["NOTIFY_URL"].rstrip("/") + "/messages"
    request = Request(url, json.dumps(message).encode(), {"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=3):
        pass


class API(BaseHTTPRequestHandler):
    def respond(self, status, data):
        body = json.dumps(data, default=str).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_api(self):
        route = urlsplit(self.path)
        if (self.command, route.path) == ("GET", "/health"):
            return self.respond(200, {"status": "ok"})
        listing = (self.command, route.path) == ("GET", "/loans")
        notice = None
        try:
            if not listing and (self.command != "POST" or route.path not in ("/loans", "/returns", "/reservations")):
                raise Problem(404, "Unknown route")
            book = None
            if not listing:
                length = int(self.headers.get("Content-Length", "0"))
                if not 1 <= length <= 4096:
                    raise Problem(400, "Expected a small JSON body")
                data = json.loads(self.rfile.read(length))
                book = data.get("book_id") if isinstance(data, dict) else None
                if type(book) is not int or not 1 <= book <= 2147483647:
                    raise Problem(400, "Expected a positive book_id")
            with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as db:
                member = db.execute("SELECT id, role FROM members WHERE card = %s FOR UPDATE",
                                    (self.headers.get("X-Library-Card"),)).fetchone()
                if not member:
                    raise Problem(401, "Unknown library card")
                today = date.today()
                if listing:
                    status, data = 200, loans(db, member, parse_qs(route.query, keep_blank_values=True), today)
                else:
                    if not db.execute("SELECT id FROM books WHERE id = %s FOR UPDATE", (book,)).fetchone():
                        raise Problem(404, "Unknown book")
                    status, data, notice = change(db, route.path, member, book, today)
            if notice:
                try:
                    notify(notice)
                except (OSError, URLError):
                    data["notification"] = "failed"
        except Problem as exc:
            status, data = exc.status, {"error": exc.message}
        except (ValueError, RecursionError):
            status, data = 400, {"error": "Invalid request body"}
        except psycopg.Error:
            status, data = 503, {"error": "Database unavailable"}
        self.respond(status, data)

    do_GET = do_POST = handle_api


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8000), API).serve_forever()
