-- Word, PowerPoint and text files can be added too now, so the type is called what it is.
UPDATE memories SET kind = 'Document' WHERE kind = 'PDF';
-- So that what the AI has not read yet is found without looking through everything.
CREATE INDEX memories_unread ON memories (user_id) WHERE embedding IS NULL;
