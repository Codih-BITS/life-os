-- Links are now found by what their page says. 1 means the page behind an imported link has not been read yet.
ALTER TABLE memories ADD COLUMN page_due INTEGER NOT NULL DEFAULT 0;
CREATE INDEX memories_due ON memories (user_id) WHERE page_due = 1;
UPDATE memories SET page_due = 1 WHERE kind = 'Website' AND url IS NOT NULL;
-- Searches now look for whole words, so the text they look through has a space on both sides of each word.
UPDATE memories SET search = ' ' || replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
  search, char(10), ' '), '.', ' '), ',', ' '), ':', ' '), ';', ' '), '/', ' '), '-', ' '), '_', ' '), '(', ' '), ')', ' '), '?', ' '), '!', ' '), '=', ' '), '&', ' '), '"', ' '), '''', ' ') || ' ';
