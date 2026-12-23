CREATE TABLE orders (id int PRIMARY KEY, customer text NOT NULL, total_cents int NOT NULL, currency text NOT NULL DEFAULT 'USD');
CREATE TABLE refunds (id uuid PRIMARY KEY, order_id int NOT NULL REFERENCES orders(id), amount_cents int NOT NULL, reason text, status text NOT NULL, created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE audit_log (id serial PRIMARY KEY, refund_id uuid, action text NOT NULL, at timestamptz NOT NULL);
