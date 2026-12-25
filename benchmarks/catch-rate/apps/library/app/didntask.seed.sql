-- Extra invented data for didntask only, loaded after seed.sql.
-- The API cannot create overdue loans, so the late-fee limits need rows of their own.
-- Fee: 0.375 per day late, rounded half up, at most 12.00 (reached on day 32).
BEGIN;
INSERT INTO members (id, card, role) VALUES
    (5, 'fern-lantern', 'reader'), (6, 'slate-wren', 'reader');
INSERT INTO books (id, title) VALUES
    (7, 'A Ledger of Small Rains'), (8, 'The Velvet Isthmus'), (9, 'Nine Quiet Engines'),
    (10, 'Salt for the Cartographer'), (11, 'The Borrowed Lighthouse'), (12, 'Moths of the Upper Shelf');
-- Open loans, relative to today: 0, 1, 3, 31, 32 and 33 days late.
INSERT INTO loans (book_id, member_id, due_on) VALUES
    (7, 5, CURRENT_DATE), (8, 5, CURRENT_DATE - 1), (9, 5, CURRENT_DATE - 3), (10, 5, CURRENT_DATE - 31),
    (11, 6, CURRENT_DATE - 32), (12, 6, CURRENT_DATE - 33);
-- Returned loans: 1 day early, then 0, 1, 3, 31, 32 and 33 days late. The last two share a due date.
INSERT INTO loans (book_id, member_id, due_on, returned_on) VALUES
    (2, 6, '2026-01-10', '2026-01-09'), (3, 6, '2026-01-11', '2026-01-11'),
    (4, 6, '2026-01-12', '2026-01-13'), (5, 6, '2026-01-13', '2026-01-16'),
    (6, 6, '2026-01-14', '2026-02-14'), (3, 6, '2026-01-15', '2026-02-16'),
    (2, 6, '2026-01-15', '2026-02-17');
COMMIT;
