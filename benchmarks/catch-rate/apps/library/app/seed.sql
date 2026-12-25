BEGIN;
INSERT INTO members (id, card, role) VALUES
    (1, 'drift-quill', 'reader'), (2, 'tin-orbit', 'reader'),
    (3, 'amber-kite', 'reader'), (4, 'moss-gyre', 'librarian');
INSERT INTO books (id, title) VALUES
    (1, 'The Tidal Abacus'), (2, 'An Atlas of Paper Frost'), (3, 'Copper Orchard Almanac'),
    (4, 'The Spare Horizon'), (5, 'Bridges of Pollen'), (6, 'The Glass Shoal');
INSERT INTO loans (book_id, member_id, due_on, returned_on) VALUES
    (1, 1, '2026-04-15', NULL), (2, 1, '2026-03-10', '2026-03-12');
INSERT INTO reservations (book_id, member_id) VALUES (1, 2), (1, 3);
COMMIT;
