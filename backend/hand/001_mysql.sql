CREATE TABLE IF NOT EXISTS all_users (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  account_id VARCHAR(191) NOT NULL UNIQUE,
  username VARCHAR(191) NOT NULL,
  avatar_path TEXT,
  currency DECIMAL(18,2) NOT NULL DEFAULT 0,
  learning_score BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY all_users_username_unique (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS products (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  price DECIMAL(18,2) NOT NULL CHECK (price >= 0),
  stock_quantity BIGINT DEFAULT 0,
  category TEXT,
  image_path TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  is_active BIGINT DEFAULT 1,
  CHECK (stock_quantity >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS sign_language_quiz (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  question TEXT NOT NULL,
  question_image TEXT,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  option_c TEXT,
  option_d TEXT,
  correct_answer TEXT NOT NULL,
  difficulty BIGINT CHECK (difficulty BETWEEN 1 AND 5),
  category TEXT,
  explanation TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS comments (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  name TEXT NOT NULL,
  content TEXT NOT NULL,
  publish_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  user_id BIGINT,
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE SET NULL,
  KEY comments_publish_date (publish_date DESC, id DESC),
  KEY comments_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS marathon_ranking (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL UNIQUE,
  username VARCHAR(191) NOT NULL,
  correct_answers BIGINT NOT NULL CHECK (correct_answers >= 0),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE,
  KEY marathon_ranking_scores (correct_answers DESC, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS auth_credentials (
  user_id BIGINT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  failed_attempts BIGINT NOT NULL DEFAULT 0,
  last_failed_at BIGINT,
  locked_until BIGINT,
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS auth_sessions (
  id VARCHAR(191) PRIMARY KEY,
  user_id BIGINT NOT NULL,
  user_agent VARCHAR(512) NOT NULL,
  created_at BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  idle_expires_at BIGINT NOT NULL,
  revoked_at BIGINT,
  revoked_reason TEXT,
  CHECK (idle_expires_at <= expires_at),
  CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL)),
  ip_address VARCHAR(512) NOT NULL DEFAULT '',
  token_version BIGINT NOT NULL DEFAULT 1,
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE,
  KEY auth_sessions_by_user (user_id, revoked_at, expires_at),
  KEY auth_sessions_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS auth_refresh_tokens (
  token_hash CHAR(64) PRIMARY KEY CHECK (length(token_hash) = 64),
  session_id VARCHAR(191) NOT NULL,
  issued_at BIGINT NOT NULL,
  used_at BIGINT,
  active_session VARCHAR(191) GENERATED ALWAYS AS (IF(used_at IS NULL, session_id, NULL)) VIRTUAL UNIQUE,
  FOREIGN KEY (session_id) REFERENCES auth_sessions(id) ON DELETE CASCADE,
  KEY auth_refresh_tokens_by_session (session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS learning_progress (
  user_id BIGINT NOT NULL,
  lesson_key VARCHAR(191) NOT NULL,
  completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, lesson_key),
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS learning_challenges (
  code VARCHAR(191) PRIMARY KEY,
  host_id BIGINT NOT NULL,
  guest_id BIGINT,
  deck LONGTEXT NOT NULL,
  created_at BIGINT NOT NULL,
  FOREIGN KEY (host_id) REFERENCES all_users(id) ON DELETE CASCADE,
  FOREIGN KEY (guest_id) REFERENCES all_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS learning_runs (
  id VARCHAR(191) PRIMARY KEY,
  user_id BIGINT NOT NULL,
  mode VARCHAR(191) NOT NULL,
  round_key VARCHAR(191),
  topic VARCHAR(191),
  challenge_code VARCHAR(191),
  deck LONGTEXT NOT NULL,
  position BIGINT NOT NULL DEFAULT 0,
  score BIGINT NOT NULL DEFAULT 0,
  lives BIGINT,
  points BIGINT NOT NULL DEFAULT 0,
  started_at BIGINT NOT NULL,
  deadline BIGINT,
  finished_at BIGINT,
  CHECK (position >= score AND score >= 0),
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE,
  FOREIGN KEY (challenge_code) REFERENCES learning_challenges(code) ON DELETE SET NULL,
  UNIQUE KEY learning_period_run (user_id, mode, round_key),
  UNIQUE KEY learning_challenge_run (challenge_code, user_id),
  KEY learning_scores (mode, round_key, score DESC, finished_at),
  KEY learning_runs_by_user (user_id, mode, started_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS learning_answers (
  run_id VARCHAR(191) NOT NULL,
  position BIGINT NOT NULL,
  choice BIGINT NOT NULL,
  PRIMARY KEY (run_id, position),
  FOREIGN KEY (run_id) REFERENCES learning_runs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS shop_orders (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL,
  request_key VARCHAR(191),
  contents LONGTEXT NOT NULL,
  total_cents BIGINT NOT NULL CHECK (total_cents >= 0),
  balance_after DECIMAL(18,2) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, request_key),
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE,
  KEY shop_orders_by_user (user_id, id DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS rate_limits (
  `key` VARCHAR(191) PRIMARY KEY,
  hits BIGINT NOT NULL DEFAULT 0,
  reset_at BIGINT NOT NULL,
  KEY rate_limits_reset (reset_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT,
  event_type TEXT NOT NULL,
  ip_address VARCHAR(512) NOT NULL DEFAULT '',
  user_agent VARCHAR(512) NOT NULL DEFAULT '',
  request_id VARCHAR(512) NOT NULL DEFAULT '',
  metadata JSON NOT NULL DEFAULT (JSON_OBJECT()),
  created_at BIGINT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE SET NULL,
  KEY audit_logs_by_user (user_id, created_at DESC, id DESC),
  KEY audit_logs_by_time (created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS marathon_ranking_unmatched (
  id BIGINT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  username VARCHAR(191) NOT NULL,
  correct_answers BIGINT NOT NULL,
  created_at DATETIME
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(191) PRIMARY KEY,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

INSERT INTO products (name, description, price, stock_quantity, category)
SELECT '手语练习册', '练习与复习用手册', 15, 200, '学习用品'
WHERE NOT EXISTS (SELECT 1 FROM products)
AND NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version='hand-001');

INSERT INTO schema_migrations (version) SELECT 'hand-001'
WHERE NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version='hand-001');
CREATE TRIGGER IF NOT EXISTS distinct_players_insert BEFORE INSERT ON learning_challenges
FOR EACH ROW SET NEW.host_id = IF(NEW.host_id = NEW.guest_id, NULL, NEW.host_id);
CREATE TRIGGER IF NOT EXISTS distinct_players_update BEFORE UPDATE ON learning_challenges
FOR EACH ROW SET NEW.host_id = IF(NEW.host_id = NEW.guest_id, NULL, NEW.host_id);

