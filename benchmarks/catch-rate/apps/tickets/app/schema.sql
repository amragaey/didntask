CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  venue TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 100000),
  price_cents INTEGER NOT NULL CHECK (price_cents BETWEEN 1 AND 1000000)
);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('held', 'paid', 'refunded')),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX bookings_by_event ON bookings (event_id);
