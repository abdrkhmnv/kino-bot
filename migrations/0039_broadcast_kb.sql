-- Broadcast tagidagi havolali tugmalar (inline_keyboard JSON), boʻlmasa NULL
ALTER TABLE broadcasts ADD COLUMN kb TEXT;
