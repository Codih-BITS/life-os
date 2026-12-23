-- How many questions someone has asked today, so that nobody uses up the day's free AI for everyone.
ALTER TABLE users ADD COLUMN asked_day TEXT;
ALTER TABLE users ADD COLUMN asked INTEGER NOT NULL DEFAULT 0;
