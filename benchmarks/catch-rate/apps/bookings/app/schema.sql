CREATE TABLE rooms (
    code TEXT PRIMARY KEY,
    hourly_cents INTEGER NOT NULL CHECK (hourly_cents > 0)
);

CREATE TABLE bookings (
    id TEXT PRIMARY KEY,
    room TEXT NOT NULL REFERENCES rooms(code),
    owner_email TEXT NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    minutes INTEGER NOT NULL CHECK (minutes > 0),
    cost_cents INTEGER NOT NULL CHECK (cost_cents >= 0),
    status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled'))
);

CREATE INDEX bookings_by_start ON bookings (starts_at, id);
