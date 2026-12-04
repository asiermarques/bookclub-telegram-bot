# Product

## Vision

A Telegram bot that turns a group chat into a lightweight book club: members share the books
they want to read, say what they are reading, recommend books to each other, and optionally
read a book together. A social reading tracker ("Goodreads in a group chat"), not a catalog
or a store.

## Domain terms

| Term | Definition |
|---|---|
| **Club** | A Telegram group (or supergroup) that a Bot operator authorized by adding the bot. Identified by its `chat_id`. All data belongs to exactly one club. |
| **Member** | A Telegram user who interacts with the bot inside a club. |
| **Book** | A book added to a club, identified by a canonical link. Belongs to one club; the same title in two clubs is two Books. |
| **Reading** | A member's relationship with a book in a club, carrying a reading status. |
| **Reading status** | One of: `want_to_read`, `reading`, `finished`, `abandoned`. |
| **Recommendation** | A member recommending a book to the club, optionally addressed to specific members. |
| **Club book** | The single book the club is currently reading together. At most one active per club. |
| **Shelf** | The club's list of its Books (all of them, or those one member added) and, planned (requisites 003), who is reading what. |
| **Bot operator** | A Telegram user, identified by user id, whom the deployment allows to authorize groups as clubs by adding the bot. Not a Telegram role: unrelated to a group's owner or admins. |

## Features

### Add a book
- `/book_add <url>` — the link is **mandatory** (ADR 0003).
- The bot extracts title, author, cover and ISBN from the link when possible.
- If extraction fails, the book is still saved with its link and the bot asks the member
  to reply with title and author.
- Adding a link already present in the club (same canonical URL or same ISBN) does not
  create a duplicate; the bot points to the existing book. Tracking parameters (`utm_*`, `ref`,
  `fbclid`, …) and fragments are ignored when comparing links; Amazon product links are
  compared by their ASIN alone (`https://www.amazon.<tld>/dp/<ASIN>`), whatever slug, `ref`,
  affiliate tag or session parameters they carry.
- The bot acknowledges immediately ("Fetching details…") and edits that message once the title,
  author and cover are read (JSON-LD `schema.org/Book`, then OpenGraph). Until a book has a title
  it is shown by a label derived from its link (domain + path).
- Only the member who added the book can complete its title (reply "Title — Author"; the author
  is optional). Replies from other members are ignored.

### Remove a book
- `/book_remove` — shows an inline keyboard with only the books the requesting member added in
  this club; tapping one removes it. Only the member who added a book can remove it (group admins
  included: no exception). There is no undo.
- Removing a book also removes every reading of it in the club.

### Track reading
- `/book_want`, `/book_reading`, `/book_done`, `/book_abandon` — show an inline keyboard of the
  club's books (most recently added first, 10 per page, « Previous / Next » buttons that edit the
  keyboard). Tapping a book sets that reading status (`want_to_read`, `reading`, `finished`,
  `abandoned`) for the **member who taps**, whoever ran the command. The keyboard stays in place
  so other members can use it, and anyone can turn its pages.
- A member has at most one reading status per book: picking a book again with another command
  replaces the status.
- Every tap posts a short group confirmation naming the member, the book and the new status.
  It carries a **Clear my status** button that clears the status of whoever taps it on that
  book (leaving no reading) and posts a confirmation. A member with no status on the book only
  gets a private toast saying so.
- A club with no books gets a hint to use `/book_add`. Tapping a book that was removed since
  creates nothing and says the book no longer exists.
- No ratings, progress, dates or notifications (requisites 002 non-goals).

### Shelf
- `/book_shelf` — lists the club's Books, most recently added first, 10 per page, with
  « Previous / Next » buttons that edit the same message. Each entry shows the title linked to
  the Book's link (or the link-derived label until it has a title) and the author when known.
  The header gives the number of Books and the page.
- `/book_shelf mine` lists only the Books the requesting member added in this club. Paging a
  member's list keeps showing that member's Books, whoever taps.
- An "All books | My books" toggle under the list switches lists from page 1; "My books" always
  means the member who taps it.
- Every tap reads the list afresh: Books added or removed since are reflected, and a page that no
  longer exists shows the last one. Any member can tap the buttons.
- A club with no Books gets a hint to use `/book_add`; a member who added none is told so, and
  keeps the toggle to switch back.
- Planned (requisites 003): who is reading what (Readings exist since 002), and the current
  club book.

### Recommend
- `/book_recommend` — recommend a club book to the whole club, optionally mentioning
  specific members (`@member`). Recommendations are visible to the club.

### Club book
- `/book_club` — shows the current club book.
- Any member can set a new club book (picked from the club's books). Setting a new one
  closes the previous one and announces the change in the group.
- No dates, deadlines or reminders.

### Club access
- Bot operators are set per deployment (a list of Telegram user ids). There can be several.
- A group becomes authorized when a Bot operator adds the bot to it. Removing the bot from the
  group revokes the authorization, and adding it again needs a Bot operator. Removing someone
  from the Bot operators does not affect the groups they already authorized.
- With no Bot operators configured, no group can be authorized.
- The authorization follows the club when the group becomes a supergroup.
- When someone who isn't a Bot operator adds the bot, it posts a short "private bot" notice and
  leaves. The notice never names the Bot operators.
- In a group that isn't authorized (for example, one the bot was in before access control
  existed), any command, mention, reply to the bot or button tap gets the same notice, and the
  bot leaves without running the action. A button tap is answered first so it doesn't keep
  spinning. Other group activity (members joining, regular chat) is ignored.
- If the bot can't post the notice, it still leaves.
- Leaving keeps whatever data the group already had (see "Data retention" below). A Bot operator
  adding the bot back makes it a club again, with its earlier books.

### Interaction model
- Slash commands with a `book_` prefix are the primary interface and are registered with
  `setMyCommands` (group chats only) so they autocomplete. (`.` is not allowed in Telegram command names.)
- Mentions (`@<bot> add <url>`, `@<bot> remove`) are accepted as aliases when Telegram delivers
  them, but the product never depends on them. An unknown action gets the list of commands.
- When a group is upgraded to a supergroup (new `chat_id`), the club keeps its data.
- Bot copy is in English (decided for the MVP).
- The bot runs with **privacy mode on**: it does not read regular group conversation.
- In private chats the bot only replies that it is private and works only in groups authorized
  by its operators. It doesn't explain how to add it to a group.

## Non-goals

- Global book catalog shared across clubs (ADR 0004).
- Personal cross-club view in private chat (e.g. `/mybooks`) (ADR 0004).
- Adding books by free text without a link (ADR 0003).
- Ratings and reviews.
- Club book scheduling: deadlines, reading calendars, reminders.
- Voting or polls to choose the club book.

## Open questions

- **Bot UI language:** English for the MVP. Localizing per member (`language_code`) later is still open.
- **Data retention** when the bot is removed from a group, or leaves one that isn't authorized:
  delete the club's data or keep it? For now it is kept, so a Bot operator re-adding the bot
  gets the club's books back.
- **Undo a recommendation:** who can undo one? (Book removal is decided: only the member who added it.)
- **Duplicate books** with different links and no ISBN (e.g. Amazon vs. another store):
  accept as separate, or offer a merge?
