BEGIN;
INSERT INTO memberships VALUES
    ('lark-fern', 'basic', CURRENT_DATE, CURRENT_DATE + 29),
    ('moss-finch', 'plus', CURRENT_DATE, CURRENT_DATE + 29);
INSERT INTO classes VALUES
    ('amber-arc', 'mobility', CURRENT_DATE, 1),
    ('silver-reed', 'balance', CURRENT_DATE + 1, 3),
    ('cedar-step', 'balance', CURRENT_DATE + 1, 2);
INSERT INTO bookings (member, code, status) VALUES
    ('lark-fern', 'amber-arc', 'confirmed'),
    ('moss-finch', 'amber-arc', 'waiting');
COMMIT;
