-- Baholash (1-5), taklif qilgan odam, kabinet uchun indeks
CREATE TABLE ratings (
  user_id INTEGER NOT NULL,
  title_id INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (title_id, user_id)
);
CREATE INDEX idx_ratings_user ON ratings (user_id);
ALTER TABLE users ADD COLUMN ref_by INTEGER;
CREATE INDEX idx_users_ref ON users (ref_by) WHERE ref_by IS NOT NULL;
CREATE INDEX idx_views_user ON views (user_id, title_id);
