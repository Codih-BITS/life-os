ALTER TABLE memories ADD COLUMN tags TEXT NOT NULL DEFAULT '';      -- ' tag other ' with a space either side
ALTER TABLE memories ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE decisions ADD COLUMN area TEXT NOT NULL DEFAULT '';
ALTER TABLE decisions ADD COLUMN lesson TEXT NOT NULL DEFAULT '';
