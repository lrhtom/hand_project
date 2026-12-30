CREATE TABLE IF NOT EXISTS hand_preferences (
  user_id BIGINT PRIMARY KEY,
  new_limit TINYINT UNSIGNED NOT NULL DEFAULT 5 CHECK (new_limit <= 20),
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Shanghai',
  FOREIGN KEY(user_id) REFERENCES all_users(id) ON DELETE CASCADE
);
INSERT INTO schema_migrations(version) SELECT 'hand-003'
WHERE NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version='hand-003');
