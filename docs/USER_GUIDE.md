# User guide

How to use the book club bot inside a Telegram group. For deployment and operator setup, see
[`SETUP.md`](SETUP.md); for the full product scope, see [`PRODUCT.md`](PRODUCT.md).

The bot turns a Telegram group into a **Club**: members add the books they want to read by
pasting a link, and the bot stores the title, author and cover. Today two commands work:
`/book_add` and `/book_remove`. Reading tracking, recommendations and the club book are planned
(see [Coming soon](#coming-soon)).

Bot messages are in English.

## Terms

| Term | Meaning |
|---|---|
| Club | A Telegram group authorized to use the bot. Each club has its own data; nothing is shared between clubs. |
| Member | Anyone in the group who uses the bot. |
| Book | A book added to the club from its link. The same book in two clubs is two separate Books. |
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
| `/book_remove` | Shows the books you added; tap one to remove it. |

You can also mention the bot instead of using a command, when Telegram delivers the mention:
`@<bot> add <link>` and `@<bot> remove`. Any other text after the mention gets the list of
commands.

### Add a book: `/book_add <link>`

```
/book_add https://openlibrary.org/works/OL45804W
```

- The link is **mandatory** and must start with `https://`. Without a valid link, the bot
  replies with an example.
- The bot answers right away with "Added … Fetching details…" and then edits that message with
  the title, author and cover once it has read them from the page.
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

- Reply directly to the bot's request message. The author is optional (`Dune` alone works).
- Only the member who added the book can complete it; replies from others are ignored.
- If the reply isn't in the expected format, the bot shows the format again.

### Remove a book: `/book_remove`

- The bot shows a keyboard with **only the books you added** in this club, 8 per page, with
  « Previous / Next » buttons when there are more.
- Tap a book to remove it. There is **no undo**.
- Only the member who added a book can remove it. Group admins have no exception.
- Each list belongs to the member who asked for it; other members tapping it get a message to
  send `/book_remove` themselves.
- If you haven't added any books, the bot tells you there's nothing to remove.

## Privacy

- The bot runs with Telegram **privacy mode on**: it doesn't read regular group conversation,
  only commands, mentions of the bot and replies to its messages.
- Each club's books are visible only inside that club.

## Coming soon

Planned, not available yet (see [`PRODUCT.md`](PRODUCT.md)):

| Command | Purpose |
|---|---|
| `/book_want`, `/book_reading`, `/book_done`, `/book_abandon` | Set your reading status for a club book. |
| `/book_shelf` | See who in the club is reading what, and the current club book. |
| `/book_recommend` | Recommend a club book to the club, optionally mentioning members. |
| `/book_club` | Show or set the book the club reads together. |
