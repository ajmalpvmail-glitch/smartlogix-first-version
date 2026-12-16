CREATE TABLE IF NOT EXISTS login_sessions (
  sid VARCHAR(36) PRIMARY KEY,
  user_id INT NOT NULL,
  expires_at BIGINT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX login_expiry(expires_at)
);
