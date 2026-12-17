# Silent Auction

Browser game for the TV and phones. The TV runs the game; phones bid, submit items and vote.

## Files

- `tv.html` / `tv.js`: the TV. Open it on the big screen. It creates a room code and
  shows the join address.
- `phone.html` / `phone.js`: the phone page. Players join with the room code or
  `phone.html?room=CODE`.
- `shared.js`: rules constants, helpers and the sync layer.
- `items.js`: items and categories. **Placeholder content**, to be replaced with the real list.
- `config.js`: Firebase config (see below).
- `assets/ella/ella_01.gif` to `ella_10.gif`: Ella host clips: `ella_01` to `ella_10` are the originals, `ella_11` to `ella_20` are the same clips played in reverse (360x640, 3 seconds each).

## Running it

Single browser (for testing): serve the folder over HTTP (for example `python3 -m http.server`),
open `tv.html` in one tab and `phone.html?room=CODE` in another, using the code shown on the TV.

Multiple devices: paste your Firebase web config into `config.js`. The TV and phones then sync
through the Realtime Database. Use the same Firebase project as DawnCorp, or a new one, and add
database rules that let the game read and write under `silentauction/`.

## Rules implemented

- 4 or more players, each starts with $100.
- Items needed = players x 2.5, rounded up. The auction keeps going until every player has at
  least 2 items.
- Each item: 15 seconds. Clues appear at 12, 8 and 4 seconds remaining. Bids are $1 to $99 and
  must be within the bidder's money. Not bidding counts as passing.
- Highest bid wins and pays. Ties go to the bidder with fewer items, then random.
- No valid bids: a random player gets the item for free.
- The TV shows only the winner's name, never prices or items.
- Category round: 10 seconds to submit one of your items. Each item goes to at most one
  category. Number of categories = number of players (see open questions).
- Voting: one vote per category. Each vote scores 1 point for the item's owner. In a category with
  3 or more entries you can't vote for your own item. In a category with exactly 2 entries, you
  can vote for either one, including your own (a self-vote scores you 1 point). Ties in a category
  all win. Points add up for the final ranking.
- A category with only one entry wins automatically, with no vote. It scores no points, since
  nobody voted.
- Categories: the pool in `items.js` holds 25 to 30 categories (placeholder list for now), and
  each game draws one per player.

## Open questions and assumptions

- **Clue timing:** I read "12, 8 and 4 seconds" as seconds remaining on the 15-second timer.
- **Clip use:** Ella's clip plays on every auction item, 3 loops with a 0.5-second gap. The clips
  are drawn without repeats per game. If an item count goes past 20, the pool reshuffles, so
  clips repeat. A 4-player game uses 10 items and an 8-player game uses 20.
- **Auto-win points:** a single-entry category wins with no points. If it should score 1 point
  for the owner, that's a one-line change.
- **Vote timer:** 20 seconds is a placeholder.
- **Clocks:** phones count down from the TV's timestamp, so a phone with a badly wrong clock
  will show the wrong time.
- **Keypad:** digits are plain numbers. The ASL number signs aren't built yet.
- **Items:** `items.js` now has the real 39 categories and 122 items. The items have no clues yet,
  so the TV shows nothing for clues until they're written.
- **Category pool:** the pool is 39, more than the 25 to 30 in the notes. Each game still draws
  one per player.
