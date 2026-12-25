-- Used only by didntask. Invented data.
-- 101 bookings for one owner: 100 pending and, last by start time, 1 cancelled.
-- Inserted latest first, and bulk-001/bulk-002 share a start time, so sorting is visible.
INSERT INTO bookings (id, room, owner_email, starts_at, minutes, cost_cents, status)
SELECT 'bulk-' || lpad(n::text, 3, '0'), 'fern', 'bulk@example.invalid',
       TIMESTAMPTZ '2090-01-01T00:00:00Z' + greatest(n, 2) * interval '1 day',
       60, 1801, CASE WHEN n = 101 THEN 'cancelled' ELSE 'pending' END
FROM generate_series(101, 1, -1) AS n;
