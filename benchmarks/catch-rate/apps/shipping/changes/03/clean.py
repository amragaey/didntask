import json
import os
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

QUOTES = {}
RATES = {"basin": Decimal("2.35"), "ridge": Decimal("3.45")}
SERVICES = {"ground": Decimal("1"), "swift": Decimal("1.5")}


class Problem(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def create_quote(data, today):
    zone = data.get("zone")
    service = data.get("service", "ground")
    grams = data.get("grams")
    if not isinstance(zone, str) or zone not in RATES:
        raise Problem(422, "unknown zone")
    if not isinstance(service, str) or service not in SERVICES:
        raise Problem(422, "unknown service")
    if type(grams) is not int or not 1 <= grams <= 20000:
        raise Problem(422, "grams outside range")
    units = (grams + 499) // 500
    subtotal = Decimal("1.75") + units * RATES[zone]
    price = (subtotal * SERVICES[service]).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    key = f"Q{len(QUOTES) + 1:06d}"
    quote = {"id": key, "zone": zone, "service": service, "grams": grams,
             "price": str(price), "status": "open", "expires": str(today + timedelta(days=3))}
    QUOTES[key] = quote
    return 201, quote


def list_quotes(query):
    rows = QUOTES.values()
    if "status" in query:
        rows = [q for q in rows if q["status"] in query["status"]]
    if "service" in query:
        rows = [q for q in rows if q["service"] in query["service"]]
    return 200, sorted(rows, key=lambda q: (Decimal(q["price"]), q["id"]))


def carrier_label(quote):
    address = os.environ.get("CARRIER_URL")
    if not address:
        raise Problem(503, "carrier unavailable")
    payload = {"quote": quote["id"], "service": quote["service"], "grams": quote["grams"]}
    request = Request(address.rstrip("/") + "/labels", data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urlopen(request, timeout=3) as response:
            code = json.load(response)["label"]
        if not isinstance(code, str) or not code.strip():
            raise ValueError("missing label")
        return code
    except (URLError, OSError, ValueError, TypeError, KeyError):
        raise Problem(502, "carrier returned no label")


def buy_label(quote, data, today):
    if data.get("role") not in ("clerk", "manager"):
        raise Problem(403, "shipping role required")
    if quote["status"] != "open":
        raise Problem(409, "quote already used")
    if str(today) > quote["expires"]:
        raise Problem(410, "quote expired")
    code = carrier_label(quote)
    quote.update(status="purchased", label=code)
    return 201, quote


def dispatch(method, target, data, today):
    url = urlsplit(target)
    path = url.path
    if method == "GET" and path == "/health":
        return 200, {"status": "ok"}
    if path == "/quotes":
        if method == "GET":
            return list_quotes(parse_qs(url.query))
        if method == "POST":
            return create_quote(data, today)
    parts = path.strip("/").split("/")
    if len(parts) == 3 and parts[0] == "quotes" and parts[2] == "labels" and method == "POST":
        quote = QUOTES.get(parts[1])
        if quote is None:
            raise Problem(404, "unknown quote")
        return buy_label(quote, data, today)
    raise Problem(404, "unknown route")


class Handler(BaseHTTPRequestHandler):
    def read_object(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 <= size <= 8192:
                raise Problem(413, "body too large")
            data = json.loads(self.rfile.read(size) or b"{}")
            if not isinstance(data, dict):
                raise ValueError("expected object")
            return data
        except (ValueError, RecursionError):
            raise Problem(400, "invalid JSON object")

    def handle_api(self):
        try:
            data = self.read_object() if self.command == "POST" else {}
            status, result = dispatch(self.command, self.path, data, date.today())
        except Problem as error:
            status, result = error.status, {"error": str(error)}
        body = json.dumps(result).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = handle_api


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
