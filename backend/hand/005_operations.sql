CREATE TABLE IF NOT EXISTS comment_reports (
 comment_id BIGINT NOT NULL,
 reporter BIGINT NOT NULL,
 reason ENUM('spam','abuse','other') NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(comment_id,reporter),
 FOREIGN KEY(comment_id) REFERENCES comments(id) ON DELETE CASCADE,
 FOREIGN KEY(reporter) REFERENCES all_users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS comment_decisions (
 comment_id BIGINT PRIMARY KEY,
 hidden BOOLEAN NOT NULL,
 reviewer BIGINT,
 decided_at DATETIME(6) NOT NULL,
 FOREIGN KEY(comment_id) REFERENCES comments(id) ON DELETE CASCADE,
 FOREIGN KEY(reviewer) REFERENCES all_users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS study_outbox (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT NOT NULL,
 kind ENUM('lesson','review') NOT NULL,
 source_id VARCHAR(100) NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 available_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 attempts INT NOT NULL DEFAULT 0,
 status ENUM('pending','sent','done','failed') NOT NULL DEFAULT 'pending',
 UNIQUE KEY origin(user_id,kind,source_id),
 KEY dispatch(status,available_at),
 FOREIGN KEY(user_id) REFERENCES all_users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS study_rollups (
 user_id BIGINT NOT NULL,
 activity_day DATE NOT NULL,
 kind ENUM('lesson','review') NOT NULL,
 total BIGINT NOT NULL,
 PRIMARY KEY(user_id,activity_day,kind),
 FOREIGN KEY(user_id) REFERENCES all_users(id) ON DELETE CASCADE
);
INSERT INTO schema_migrations(version) SELECT 'hand-005'
WHERE NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version='hand-005');
