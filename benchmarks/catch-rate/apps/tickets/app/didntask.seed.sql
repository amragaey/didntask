-- Invented data for didntask only. The app's own sample data is in seed.sql.
INSERT INTO events (id, title, venue, starts_at, capacity, price_cents) VALUES
  -- Same three events as seed.sql
  ('reed-dusk', 'Paper Moon Matinee', 'Reed Hall', '2038-04-18T16:00:00Z', 24, 1250),
  ('reed-late', 'Folded Lantern Parade', 'Reed Hall', '2038-04-18T19:00:00Z', 48, 1875),
  ('glass-dawn', 'The Copper Kite Hour', 'Glass Yard', '2038-04-18T16:00:00Z', 12, 900),
  -- Plenty of seats, for requests that are not about capacity
  ('open-field', 'Meadow Test Concert', 'Test Field', '2038-06-01T18:00:00Z', 1000, 1250),
  -- Capacity rules
  ('tiny-room', 'Six Seat Recital', 'Test Room', '2038-06-02T18:00:00Z', 6, 1000),
  ('mixed-room', 'Ten Seat Recital', 'Test Room', '2038-06-03T18:00:00Z', 10, 1000),
  -- Time rules: sales close at the start, refunds close 24 hours before it.
  -- Rounded to the minute so that both versions are seeded with the same times.
  ('past-show', 'Yesteryear Revue', 'Test Room', '2020-01-01T18:00:00Z', 20, 1000),
  ('starts-soon', 'Nearly Now Revue', 'Test Room', date_trunc('minute', now()) + interval '10 minutes', 20, 1000),
  ('refund-closed', 'Just Inside A Day', 'Test Room', date_trunc('minute', now()) + interval '23 hours 55 minutes', 20, 1000),
  ('refund-open', 'Just Over A Day', 'Test Room', date_trunc('minute', now()) + interval '24 hours 5 minutes', 20, 1000);

INSERT INTO bookings (id, event_id, quantity, total_cents, status, expires_at) VALUES
  -- mixed-room: only the paid and unexpired held rows count, so 3 of 10 seats are used
  ('mixed-paid', 'mixed-room', 2, 2000, 'paid', '2020-01-01T00:00:00Z'),
  ('mixed-held', 'mixed-room', 1, 1000, 'held', '2038-01-01T00:00:00Z'),
  ('mixed-expired', 'mixed-room', 4, 4000, 'held', '2020-01-01T00:00:00Z'),
  ('mixed-refunded', 'mixed-room', 3, 3000, 'refunded', '2020-01-01T00:00:00Z'),
  -- Bookings in each state, for charge and refund
  ('expired-hold', 'open-field', 1, 1250, 'held', '2020-01-01T00:00:00Z'),
  ('past-paid', 'past-show', 1, 1000, 'paid', '2020-01-01T00:00:00Z'),
  ('closed-paid', 'refund-closed', 1, 1000, 'paid', '2020-01-01T00:00:00Z'),
  ('open-paid', 'refund-open', 1, 1000, 'paid', '2020-01-01T00:00:00Z');
