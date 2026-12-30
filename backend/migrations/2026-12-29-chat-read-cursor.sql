ALTER TABLE messenger_members
  ADD COLUMN last_read_message_id VARCHAR(11) NULL AFTER last_read_at,
  ALGORITHM=INSTANT;
