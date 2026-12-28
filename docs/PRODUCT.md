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
| **Recommendation** | A member recommending a book to the whole club, with a Rating. At most one per member and book. |
| **Rating** | How many stars, a whole number from 1 to 5, a member gives a book they recommend. Always part of a Recommendation. |
| **Club book** | The single book the club is currently reading together. At most one active per club. |
| **Shelf** | The club's lists, opened with `/book_shelf`: its Books (all of them, or those one member added) and its Readings (who is reading or wants to read what, and who finished or abandoned what). |
| **Bot operator** | A Telegram user, identified by user id, whom the deployment allows to authorize groups as clubs by adding the bot. Not a Telegram role: unrelated to a group's owner or admins. |

## Features

### Add a book
- `/book_add <url>` — the link is **mandatory** (ADR 0003).
- **Private addition (007):** `/book_add` is an *ephemeral* command (see Interaction model). A bare
  `/book_add` opens a private dialog: a message only the member sees asks for the book's `https://`
  link, with a **Cancel** button. The member's answer adds the book exactly as `/book_add <url>`
  does, and closes the dialog. A member has at most one open dialog per club; a new `/book_add`
  replaces it, and Cancel closes it privately ("Cancelled: no book added."). A bare `/book_add` sent
  as a normal message gets the public usage message instead (no dialog).
- Invalid links and books already in the club get a **private** answer (on the ephemeral path); in
  the dialog, the dialog stays open for another link.
- **Every new book is announced publicly** in the group as a new message, never as a reply to the
  private command: "📚 Alice added *Dune* to the club", naming the member, with the title (or the
  link-derived label) linked to the book's link and **Telegram's preview of that link**. The edits
  below keep the same preview.
- The bot extracts title, author, cover and ISBN from the link when possible.
- If extraction fails, the book is still saved with its link and the bot asks the member
  to reply with title and author, in a public message that replies to the announcement and
  mentions them.
- Adding a link already present in the club (same canonical URL or same ISBN) does not
  create a duplicate; the bot points to the existing book. Tracking parameters (`utm_*`, `ref`,
  `fbclid`, …) and fragments are ignored when comparing links; Amazon product links are
  compared by their ASIN alone (`https://www.amazon.<tld>/dp/<ASIN>`), whatever slug, `ref`,
  affiliate tag or session parameters they carry.
- The bot announces the book immediately ("Fetching details…") and edits that message once the
  title, author and cover are read (JSON-LD `schema.org/Book`, then OpenGraph). Until a book has a title
  it is shown by a label derived from its link (domain + path).
- Any member can complete a book's title by replying "Title — Author" to the bot's request (the
  author is optional). Only the first reply with a title counts: later replies are ignored, so a
  completed book is never overwritten.

### Remove a book
- `/book_remove` — shows an inline keyboard with only the books the requesting member added in
  this club (8 per page); tapping one removes it. Only the member who added a book can remove it
  (group admins included: no exception). There is no undo.
- Removing a book also removes every reading and recommendation of it in the club.
- **Private removal (006):** `/book_remove` is an *ephemeral* command (see Interaction model): the
  list is a message only the requester sees, its buttons edit it for them alone, and removing a
  book turns it into "Removed … from the club." **Nothing is posted in the group**: other members
  aren't told, and their readings of the book go with it (accepted, requisites 006 RISK-001).

### Track reading
- `/book_want`, `/book_reading`, `/book_done`, `/book_abandon` — show an inline keyboard of the
  club's books (most recently added first, 10 per page, « Previous / Next » buttons that edit the
  keyboard). Tapping a book sets that reading status (`want_to_read`, `reading`, `finished`,
  `abandoned`) for the **member who taps**, whoever ran the command. The keyboard stays in place
  after a tap, so more books can be marked.
- **Private keyboards (006):** the four status commands are *ephemeral* (see Interaction model):
  each member opens their own keyboard, which only they see and page. On the public fallback the
  keyboard is shared: any member can tap it or turn its pages.
- A member has at most one reading status per book: picking a book again with another command
  replaces the status.
- Every tap posts a short **public** group confirmation naming the member, the book and the new
  status, from private and public keyboards alike. It carries a **Clear my status** button that
  clears the status of whoever taps it on that book (leaving no reading) and confirms it **only to
  that member** ("↩️ You cleared your status on …", an ephemeral reply to the tap, 006). A member
  with no status on the book only gets a private toast saying so.
- A club with no books gets a hint to use `/book_add`. Tapping a book that was removed since
  creates nothing and says the book no longer exists.
- No progress, dates or notifications (requisites 002 non-goals). Ratings come with a
  Recommendation (`/book_recommend`), not with a Reading status.

### Shelf
- `/book_shelf` — lists the club's Books, most recently added first, 10 per page, with
  « Previous / Next » buttons that edit the same message. Each entry shows the title linked to
  the Book's link (or the link-derived label until it has a title) and the author when known,
  then, for a Book with Recommendations, its average Rating to one decimal and how many
  Recommendations it has ("★ 4.3 (3)", 010). The header gives the number of Books and the page.
- `/book_shelf mine` lists only the Books the requesting member added in this club. Paging a
  member's list keeps showing that member's Books, whoever taps.
- **Private Shelf (003):** `/book_shelf` is an *ephemeral* command: other members don't see it
  being sent, and the bot answers with an ephemeral message only the requester sees. Its buttons
  edit that message for the requester only, so browsing the Shelf adds nothing to the chat.
  Telegram doesn't guarantee ephemeral messages arrive, and they may disappear after a while or
  when the app restarts; sending `/book_shelf` again reopens the Shelf. A `/book_shelf` that
  arrives as a normal message (e.g. from a client without ephemeral commands) still gets the
  public Shelf, and its buttons edit that public message for everyone.
- Under the list, a toggle switches lists from page 1, on three rows: **All books | My books**,
  **Reading now | History** and **Recommended**. "My books" always means the member who taps it.
  A `✓` marks the list shown.
- **Reading now (003)** shows the club's Readings in two sections, *Reading* then *Want to read*;
  **History** shows *Finished* then *Abandoned*. Each entry is a Book (linked title and author, or
  link-derived label) followed by the members with that status on it, by their current display
  names, in the order they set it; a long list of names ends with "and N more". Empty sections are
  omitted. Entries are ordered by section, then by the most recent status change first; 10 per
  page with the same « Previous / Next » buttons, and a section continuing on the next page
  repeats its heading.
- **Recommended (010)** lists the club's Books with at least one Recommendation, best average
  Rating first, then the most recommended, then the most recently (re)rated; 10 per page with the
  same « Previous / Next » buttons. Each entry is a Book (linked title and author, or link-derived
  label) with its average and count, and on the next line its recommenders by current display
  name with their stars ("Alice ★★★★☆, Bob ★★★★★"), in the order they recommended it; a long list
  ends with "and N more". With nothing recommended it says so, hinting `/book_recommend`, and
  keeps the toggle.
- Every tap reads the list afresh: Books, Readings and Recommendations added, changed or removed since are
  reflected, and a page that no longer exists shows the last one. Any member can tap the buttons.
- A club with no Books gets a hint to use `/book_add`; a member who added none is told so, and
  keeps the toggle to switch back. A Reading view with nothing to show says nobody is reading
  or wants to read a book yet (hinting `/book_reading` and `/book_want`), or nobody has finished
  or abandoned one (hinting `/book_done` and `/book_abandon`), and keeps the toggle.
- Removing a Book removes it from every list, along with its Readings.
- Planned: the current club book on the Shelf.

### Recommend
- `/book_recommend` (008) — an *ephemeral* command (see Interaction model): it opens a keyboard of
  the club's books only the requester sees, paged like the Reading status keyboards (newest first,
  10 per page, « Previous / Next »). Tapping a book turns it into a star picker (★☆☆☆☆ to
  ★★★★★); tapping the stars saves the Recommendation for the **member who taps**, whoever ran the
  command. Any club book can be recommended, whatever the member's Reading status on it.
- A member has at most one Recommendation per book, always with a Rating of 1 to 5.
- The **first** Recommendation of a book by a member is **announced publicly** in the group as a
  new message: "⭐ Alice recommends *Dune* by Frank Herbert ★★★★☆", naming the member, with the
  title (or link-derived label) linked to the book's link and its preview. The private picker turns
  into "⭐ You recommended …".
- Recommending a book again **replaces the Rating** and is confirmed **only to that member**;
  nothing new is posted, so the earlier announcement keeps the old stars (accepted, requisites 008
  RISK-001); the Shelf always shows the current Ratings (010). A retried tap is a replacement too, so a Recommendation is never announced twice.
- Every announcement carries a **Withdraw** button. Only the recommender's tap deletes the
  Recommendation, confirmed only to them ("↩️ You withdrew your recommendation of …", an ephemeral
  reply to the tap). Anyone else, or the recommender once it is gone, only gets a private notice;
  no admin exception. The announcement stays in the chat, and a later Recommendation of the same
  book is announced again.
- On the public fallback (the command sent as a normal message), the book keyboard and star picker
  are shared: whoever taps recommends for themselves, and a changed Rating is told only to them as
  an ephemeral reply to the tap.
- A club with no books gets a hint to use `/book_add`. Picking a book that was removed since saves
  nothing and says the book no longer exists. Removing a book removes its Recommendations.
- Ratings are seen on the Shelf (its Book entries and the Recommended view, 010), not on the
  Reading views or the keyboards. No written reviews or `@member` targets (requisites 008, 010
  non-goals).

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
  Every command, `/book_add` included, is registered as **ephemeral** (003, 006, 007): other members don't see
  it being sent, and the bot answers with a message only the requester sees, whose buttons edit it
  for them alone. Telegram doesn't guarantee these messages arrive, and they may disappear after a
  while or when the app restarts; sending the command again reopens them. A command that arrives
  as a normal message (e.g. from a client that doesn't send ephemeral commands), a mention alias, and
  buttons on public messages already in the chat keep the public behaviour.
  Only Book announcements, the "Title — Author" request, Reading status confirmations and first
  Recommendation announcements stay public.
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
- Written reviews (Ratings are part of a Recommendation since 008).
- Club book scheduling: deadlines, reading calendars, reminders.
- Voting or polls to choose the club book.

## Open questions

- **Bot UI language:** English for the MVP. Localizing per member (`language_code`) later is still open.
- **Data retention** when the bot is removed from a group, or leaves one that isn't authorized:
  delete the club's data or keep it? For now it is kept, so a Bot operator re-adding the bot
  gets the club's books back.
- **Duplicate books** with different links and no ISBN (e.g. Amazon vs. another store):
  accept as separate, or offer a merge?
