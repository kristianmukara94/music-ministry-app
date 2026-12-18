-- Adds the songs.hymnal_code column: the parish's own songbook number for a song ("195"), sent by the laptop so two songs with the
-- same title can be told apart on the web. schema.sql has it, but CREATE TABLE only applies to a new database, and without the column
-- every song push fails at its first read (42703). Run it on production BEFORE the server that reads it is deployed. Safe to run more
-- than once. Existing songs get an empty code until the next push from a laptop that sends one.
ALTER TABLE songs ADD COLUMN IF NOT EXISTS hymnal_code TEXT NOT NULL DEFAULT ''
  CHECK (char_length(hymnal_code) <= 40);
