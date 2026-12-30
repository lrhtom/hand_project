CREATE TABLE IF NOT EXISTS hand_catalog (
 section VARCHAR(32) NOT NULL,
 item_id VARCHAR(64) NOT NULL,
 ordinal INT NOT NULL,
 payload JSON NOT NULL,
 PRIMARY KEY(section, item_id),
 UNIQUE KEY(section, ordinal)
);
CREATE TABLE IF NOT EXISTS user_card_state (
 user_id BIGINT NOT NULL,
 concept VARCHAR(64) NOT NULL,
 direction ENUM('recognize','produce') NOT NULL,
 revision BIGINT NOT NULL,
 due DATETIME(6) NOT NULL,
 state JSON NOT NULL,
 paused BOOLEAN NOT NULL DEFAULT FALSE,
 PRIMARY KEY(user_id,concept,direction),
 KEY due_queue(user_id,paused,due),
 FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS review_events (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 user_id BIGINT NOT NULL,
 request_key VARCHAR(80) NOT NULL,
 concept VARCHAR(64) NOT NULL,
 direction ENUM('recognize','produce') NOT NULL,
 revision BIGINT NOT NULL,
 rating TINYINT NOT NULL CHECK (rating BETWEEN 1 AND 4),
 reviewed_at DATETIME(6) NOT NULL,
 due DATETIME(6) NOT NULL,
 state JSON NOT NULL,
 UNIQUE KEY(user_id,request_key),
 UNIQUE KEY(user_id,concept,direction,revision),
 KEY study_day(user_id,reviewed_at),
 FOREIGN KEY (user_id) REFERENCES all_users(id) ON DELETE CASCADE
);
INSERT INTO schema_migrations (version) SELECT 'hand-002'
WHERE NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version='hand-002');
