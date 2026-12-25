INSERT INTO rooms (code, hourly_cents) VALUES
    ('fern', 1801),
    ('larch', 2475);

INSERT INTO bookings (id, room, owner_email, starts_at, minutes, cost_cents, status) VALUES
    ('demo-fern', 'fern', 'mira@example.invalid', '2037-03-12T09:00:00Z', 45, 1351, 'pending'),
    ('demo-larch', 'larch', 'ivo@example.invalid', '2037-03-12T12:00:00Z', 60, 2475, 'confirmed');
