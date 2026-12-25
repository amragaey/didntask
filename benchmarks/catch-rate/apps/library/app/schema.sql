BEGIN;
CREATE TABLE members (
    id integer PRIMARY KEY,
    card text NOT NULL UNIQUE,
    role text NOT NULL CHECK (role IN ('reader', 'librarian'))
);
CREATE TABLE books (
    id integer PRIMARY KEY,
    title text NOT NULL
);
CREATE TABLE loans (
    id serial PRIMARY KEY,
    book_id integer NOT NULL REFERENCES books(id),
    member_id integer NOT NULL REFERENCES members(id),
    due_on date NOT NULL,
    returned_on date
);
CREATE UNIQUE INDEX one_open_loan ON loans(book_id) WHERE returned_on IS NULL;
CREATE TABLE reservations (
    id serial PRIMARY KEY,
    book_id integer NOT NULL REFERENCES books(id),
    member_id integer NOT NULL REFERENCES members(id),
    UNIQUE (book_id, member_id)
);
COMMIT;
