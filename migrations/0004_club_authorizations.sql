-- Groups a Bot operator added the bot to (requisites 004). One row per authorized Club, keyed
-- by its chat_id (ADR 0004). The row goes away when the bot leaves or is removed from the group.
CREATE TABLE club_authorizations (
  chat_id       INTEGER PRIMARY KEY,
  authorized_by INTEGER NOT NULL,   -- Telegram user id of the Bot operator who added the bot
  authorized_at TEXT    NOT NULL
);
