# User guide

How to use the book club bot inside a Telegram group. For deployment and operator setup, see
[`SETUP.md`](SETUP.md); for the full product scope, see [`PRODUCT.md`](PRODUCT.md).

The bot turns a Telegram group into a **Club**: members add the books they want to read by
pasting a link, and the bot stores the title, author and cover, and members say what they want
to read, are reading, finished or abandoned, and recommend books with a star rating. Today these
commands work: `/book_add`, `/book_remove`, `/book_shelf`, `/book_want`, `/book_reading`,
`/book_done`, `/book_abandon` and `/book_recommend`. The club book is planned (see
[Coming soon](#coming-soon)).

Bot messages are in English.

## Terms

| Term | Meaning |
|---|---|
| Club | A Telegram group authorized to use the bot. Each club has its own data; nothing is shared between clubs. |
| Member | Anyone in the group who uses the bot. |
| Book | A book added to the club from its link. The same book in two clubs is two separate Books. |
| Reading status | Where a member stands with a book: wants to read it, is reading it, finished it or abandoned it. One per member and book. |
| Recommendation | A member recommending a club book to the whole club, with a rating of 1 to 5 stars. One per member and book. |
| Bot operator | A Telegram user allowed by the deployment to authorize groups. Unrelated to being a group admin. |

## Getting started

Only a **Bot operator** can turn a group into a club, by adding the bot to it.

1. A Bot operator adds the bot to the group. The group is now a club.
2. Any member types `/` in the group to see the `/book_*` commands in autocomplete.
3. Add the first book with `/book_add <link>`.

Other cases:

- **Someone who isn't a Bot operator adds the bot:** it posts a "private bot" notice and leaves.
- **The bot is removed from the group:** the group stops being a club. Its books are kept and
  come back if a Bot operator adds the bot again.
- **The group is upgraded to a supergroup:** the club keeps its books and its authorization.
- **Private chat with the bot:** it only replies that it is a private bot. It works only in groups.

## Commands

| Command | What it does |
|---|---|
| `/book_add <link>` | Adds a book to the club from its link. |
| `/book_remove` | Shows the books you added, only to you; tap one to remove it. |
| `/book_shelf` | Shows the club's shelf, only to you: its books and their ratings, who is reading what, what members finished or abandoned, and what the club recommends. `/book_shelf mine` starts with the books you added. |
| `/book_want` | Pick a club book you want to read (the picker is only shown to you). |
| `/book_reading` | Pick a club book you're reading (the picker is only shown to you). |
| `/book_done` | Pick a club book you finished (the picker is only shown to you). |
| `/book_abandon` | Pick a club book you abandoned (the picker is only shown to you). |
| `/book_recommend` | Pick a club book and give it 1 to 5 stars to recommend it to the club (the picker is only shown to you). |

You can also mention the bot instead of using a command, when Telegram delivers the mention:
`@<bot> add <link>` and `@<bot> remove`. Any other text after the mention gets the list of
commands.

**Only you see your commands.** Every command is private: other members don't
see you send it, and the bot answers with a message only you can see (Telegram marks it "only
visible to you"). Its buttons edit that message for you alone, so the chat stays clean. Telegram
may not deliver it if you're offline, and it can disappear after a while or when you restart the
app: just send the command again. Older Telegram apps may send these commands as normal
messages: then everyone sees them, and the bot answers in the group.
Mentions (`@<bot> remove`) are always public.

### Add a book: `/book_add <link>`

```
/book_add https://openlibrary.org/works/OL45804W
```

- The link is **mandatory** and must start with `https://`.
- **Just `/book_add`:** the bot asks you, privately, for the book's link. Send the link and the
  book is added. Tap **Cancel** to stop without adding anything. If what you send isn't a link,
  or the book is already in the club, only you are told, and you can send another link. (From an
  older Telegram app that sends commands as normal messages, the bot replies with an example
  instead.)
- Mistakes stay between you and the bot: a bad link or a book already in the club gets an answer
  only you see.
- The group sees one message: "📚 Alice added Dune to the club. Fetching details…", with the
  title linked to the book's page and Telegram's preview of that link. The bot edits it with the
  title and author once it has read them from the page.
- Until the title is known, the book is shown by a label made from its link (domain + path).
- **Duplicates:** if the same book is already in the club (same link or same ISBN), the bot
  points to the existing one instead of adding it again. Tracking parameters (`utm_*`, `ref`,
  `fbclid`, …) and `#fragments` are ignored when comparing links. Amazon product links are
  compared by the product alone, so two different links to the same Amazon page count as one book.

**When the bot can't read the details**, it says so and asks the member who added the book to
reply with the title and author:

```
Dune — Frank Herbert
```

- Reply directly to the bot's request message (it replies to the book's announcement and mentions
  you). The author is optional (`Dune` alone works).
- Any member can complete it, not only the one who added it: just reply to the bot's request.
  Only the first reply with a title counts; once the book has a title, later replies are ignored.
- If the reply isn't in the expected format, the bot shows the format again.

### Remove a book: `/book_remove`

- The bot shows **only you** a keyboard with **only the books you added** in this club, 8 per
  page, with « Previous / Next » buttons when there are more.
- Tap a book to remove it. There is **no undo**. The bot confirms only to you: **nobody else is
  told**, and everyone's status on that book is removed with it.
- Only the member who added a book can remove it. Group admins have no exception.
- If the list was posted in the group (see above), it still belongs to the member who asked for
  it; other members tapping it get a message to send `/book_remove` themselves.
- If you haven't added any books, the bot tells you there's nothing to remove.

### The club's shelf: `/book_shelf`

- **Only you see it.** Other members don't see your `/book_shelf`, and the bot answers with a
  message only you can see. Paging and switching lists edit that message for you alone, so the
  chat stays clean. Telegram may not deliver it if you're offline, and it can disappear after a
  while or when you restart the app: just send `/book_shelf` again. Telegram marks it "only
  visible to you", and it may also show on your other devices with that label.
- **Use an up-to-date Telegram app.** Older Telegram apps may send `/book_shelf` as a normal
  message: then everyone sees it, and the bot answers in
  the group as before.
- The bot lists the club's books, **most recently added first**, 10 per page. Each book shows
  its title (a link to the book's page) and its author; a book without a title shows its link label.
  A recommended book also shows its average rating and how many members recommended it, for
  example "★ 4.3 (3)".
- The header says how many books there are and which page you're on. Use « Previous / Next »
  to move between pages.
- `/book_shelf mine` lists only the books **you** added in this club.
- Under the list, the buttons switch between five lists (a ✓ marks the one shown):
  - **All books** / **My books** — the club's books, or the ones you added.
  - **Reading now** — who is reading each book, then who wants to read it, for example
    "Dune by Frank Herbert — Alice, Bob".
  - **History** — who finished each book, then who abandoned it.
  - **Recommended** — the club's recommended books, best rated first, each with its average
    rating and who recommended it with how many stars, for example "Alice ★★★★☆, Bob ★★★★★".
- Members are shown by their current Telegram name; a long list ends with "and N more". Books
  where somebody changed their status most recently come first.
- If nobody is reading anything yet, *Reading now* suggests `/book_reading` and `/book_want`; an
  empty *History* suggests `/book_done` and `/book_abandon`; an empty *Recommended* suggests
  `/book_recommend`.
- Every tap reads the shelf again, so it always reflects books, statuses and ratings changed since.

### Track your reading: `/book_want`, `/book_reading`, `/book_done`, `/book_abandon`

- The bot shows **only you** a keyboard with the club's books, most recently added first, 10 per
  page, with « Previous / Next » buttons when there are more. A book without a title shows its
  link label.
- Tap a book to set **your** status on it. The keyboard stays open, so you can mark several books
  in a row. (If the keyboard was posted in the group, see above, whoever taps it gets the status
  and everyone can use the same one.)
- The bot confirms **in the group**, for example "📖 Alice is reading **Dune — Frank Herbert**.",
  so the club still sees what you're reading.
- You have one status per book. Picking the same book with another command replaces it (e.g.
  `/book_reading` and later `/book_done`).
- **Took it back?** Tap **Clear my status** under any confirmation for that book: it clears
  *your* status on it, whoever's confirmation it is, and **only you** are told ("↩️ You cleared
  your status on …"). If you had none, only you are told so too.
- If the club has no books, the bot suggests `/book_add`. A button for a book that was removed
  since just says the book no longer exists. Removing a book removes everyone's status on it.

### Recommend a book: `/book_recommend`

- The bot shows **only you** a keyboard with the club's books, like the reading status commands
  (10 per page, « Previous / Next »).
- Tap a book, then tap how many stars you give it, from ★☆☆☆☆ to ★★★★★. Any club book can be
  recommended, whatever your reading status on it.
- Your **first** recommendation of a book is announced **in the group**, for example
  "⭐ Alice recommends **Dune** by Frank Herbert ★★★★☆", and only you see "You recommended …".
- **Changed your mind about the stars?** Recommend the same book again: your rating is replaced
  and only you are told. Nothing new is posted, so the earlier announcement keeps showing the old
  stars.
- **Want to take it back?** Tap **Withdraw** under your announcement: your recommendation is
  deleted and only you are told. The announcement stays in the chat. Only the member who made a
  recommendation can withdraw it; anyone else tapping the button just gets a notice. If you
  recommend the book again later, it is announced again.
- If the club has no books, the bot suggests `/book_add`. A book that was removed since just says
  it no longer exists. Removing a book removes its recommendations.
- To see the current ratings (also after someone changed theirs), open `/book_shelf`: each book
  shows its average, and **Recommended** shows who gave what. Written reviews aren't available.

## Privacy

- The bot runs with Telegram **privacy mode on**: it doesn't read regular group conversation,
  only commands, mentions of the bot and replies to its messages.
- Each club's books are visible only inside that club.

## Coming soon

Planned, not available yet (see [`PRODUCT.md`](PRODUCT.md)):

| Command | Purpose |
|---|---|
| `/book_shelf` (more) | Also see the current club book. |
| `/book_club` | Show or set the book the club reads together. |
