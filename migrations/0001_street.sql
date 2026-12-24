-- Stall holders, what visitors say about them, and the one map they stand on.
--
-- Money is in fen, scores are in halves (2 is 1.0, 10 is 5.0), times are
-- milliseconds since 1970, and opening hours are minutes since midnight.

CREATE TABLE vendors (
    -- Never used twice, so an old link to a stall can't lead to another one.
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    intro TEXT NOT NULL DEFAULT '',
    -- [{ id, name, price }]
    dishes TEXT NOT NULL DEFAULT '[]',
    opens INTEGER NOT NULL,
    -- Past 1440 when it shuts after midnight.
    closes INTEGER NOT NULL,
    -- One bit a day: Monday is 1, Sunday 64.
    days INTEGER NOT NULL DEFAULT 127,

    -- For the admin only; these two never leave the admin's endpoints.
    contact TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',

    -- Made up, to show the page before there are real stalls.
    sample INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE reviews (
    -- Later reviews have higher ids; lists are read in that order.
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vendor_id INTEGER NOT NULL REFERENCES vendors (id) ON DELETE CASCADE,
    -- Who wrote it: the random id in their cookie.
    visitor TEXT NOT NULL,
    score INTEGER NOT NULL CHECK (score BETWEEN 2 AND 10),
    spent INTEGER,
    -- The ids of the dishes they recommend.
    dishes TEXT NOT NULL DEFAULT '[]',
    name TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    -- Taken out of sight by the admin: not listed, not counted.
    hidden INTEGER NOT NULL DEFAULT 0,
    sample INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (vendor_id, visitor)
);
CREATE INDEX reviews_shown ON reviews (vendor_id, hidden);

-- One row. The admin draws on the draft; readers see the published copy.
CREATE TABLE map (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    draft TEXT NOT NULL,
    -- Goes up whenever the row changes. A save names the one it started from.
    rev INTEGER NOT NULL DEFAULT 1,
    saved_at INTEGER,
    -- Null until the map is published.
    published TEXT,
    published_at INTEGER,
    -- The made-up map as it was put in, with nobody on it: tells whether it has been touched since.
    sample TEXT
);
INSERT INTO map (id, draft) VALUES (1, '{"v":1,"items":[]}');

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
