BEGIN;
CREATE TABLE memberships (
    member TEXT PRIMARY KEY,
    plan TEXT NOT NULL CHECK (plan IN ('basic', 'plus')),
    starts DATE NOT NULL,
    ends DATE NOT NULL CHECK (ends >= starts)
);
CREATE TABLE classes (
    code TEXT PRIMARY KEY,
    style TEXT NOT NULL,
    day DATE NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity > 0)
);
CREATE TABLE bookings (
    ticket BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member TEXT NOT NULL REFERENCES memberships(member),
    code TEXT NOT NULL REFERENCES classes(code),
    status TEXT NOT NULL CHECK (status IN ('confirmed', 'waiting')),
    UNIQUE (member, code)
);
COMMIT;
