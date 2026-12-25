-- Extra invented data for didntask only. Loaded after seed.sql.
-- Dates are relative to today, so each row stays on its side of a limit.
BEGIN;
INSERT INTO memberships VALUES
    ('ash-ended',    'basic', CURRENT_DATE - 30, CURRENT_DATE - 1),   -- ended yesterday: may renew
    ('birch-today',  'plus',  CURRENT_DATE - 29, CURRENT_DATE),       -- ends today: may not renew yet
    ('cedar-old',    'plus',  CURRENT_DATE - 60, CURRENT_DATE - 31),  -- has 4 visits in the old term
    ('dove-basic',   'basic', CURRENT_DATE,      CURRENT_DATE + 29),
    ('elm-plus',     'plus',  CURRENT_DATE,      CURRENT_DATE + 29),  -- has 9 of 10 visits
    ('fir-future',   'basic', CURRENT_DATE + 5,  CURRENT_DATE + 34),  -- not started yet
    ('gull-a',       'basic', CURRENT_DATE,      CURRENT_DATE + 29),
    ('gull-b',       'basic', CURRENT_DATE,      CURRENT_DATE + 29),
    ('gull-c',       'basic', CURRENT_DATE,      CURRENT_DATE + 29),
    ('heron-wait',   'basic', CURRENT_DATE,      CURRENT_DATE + 29),  -- has 3 of 4 visits
    ('ivy-lapsed',   'basic', CURRENT_DATE - 30, CURRENT_DATE - 1);   -- still holds a future booking

INSERT INTO classes VALUES
    ('old-01',     'endurance',    CURRENT_DATE - 40, 5),
    ('old-02',     'endurance',    CURRENT_DATE - 40, 5),
    ('old-03',     'endurance',    CURRENT_DATE - 40, 5),
    ('old-04',     'endurance',    CURRENT_DATE - 40, 5),
    ('past-tide',  'balance',      CURRENT_DATE - 1,  5),   -- yesterday
    ('today-loft', 'strength',     CURRENT_DATE,      5),   -- first day of a new term
    ('solo-perch', 'deep stretch', CURRENT_DATE + 2,  1),
    ('edge-last',  'strength',     CURRENT_DATE + 29, 5),   -- last day of a new term
    ('edge-over',  'strength',     CURRENT_DATE + 30, 5);   -- one day after it

-- visit-01 to visit-11: one class a day, starting tomorrow
INSERT INTO classes
SELECT 'visit-' || lpad(n::text, 2, '0'), 'endurance', CURRENT_DATE + n, 20
FROM generate_series(1, 11) AS n ORDER BY n;

INSERT INTO bookings (member, code, status) VALUES
    ('cedar-old', 'old-01', 'confirmed'),
    ('cedar-old', 'old-02', 'confirmed'),
    ('cedar-old', 'old-03', 'confirmed'),
    ('cedar-old', 'old-04', 'confirmed'),
    ('birch-today', 'past-tide', 'confirmed'),
    ('ivy-lapsed', 'visit-01', 'confirmed'),
    ('heron-wait', 'visit-01', 'confirmed'),
    ('heron-wait', 'visit-02', 'confirmed'),
    ('heron-wait', 'visit-03', 'confirmed');

INSERT INTO bookings (member, code, status)
SELECT 'elm-plus', 'visit-' || lpad(n::text, 2, '0'), 'confirmed'
FROM generate_series(1, 9) AS n ORDER BY n;
COMMIT;
