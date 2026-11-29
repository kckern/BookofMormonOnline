-- Bot LLM spend counters (src/bots/budget.ts). One row per UTC hour and per UTC day;
-- replaces the Redis counter, which prod does not run. Additive and reversible:
--   DROP TABLE bom_bot_budget;
CREATE TABLE IF NOT EXISTS bom_bot_budget (
  bucket VARCHAR(32) NOT NULL,
  used INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (bucket)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
