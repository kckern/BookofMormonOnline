CREATE TABLE IF NOT EXISTS messenger_send_receipts (
  user_id VARCHAR(32) NOT NULL,
  channel_url VARCHAR(255) NOT NULL,
  client_message_id CHAR(36) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  message_id VARCHAR(11) DEFAULT NULL,
  PRIMARY KEY (user_id, channel_url, client_message_id),
  CONSTRAINT fk_send_receipts_channel FOREIGN KEY (channel_url)
    REFERENCES messenger_channels(channel_url) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_send_receipts_user FOREIGN KEY (user_id)
    REFERENCES messenger_users(user_id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;
