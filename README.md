# BorrowQueen

BorrowQueen plans which instrument goes to which rehearsal, from the first practice to show night,
and tells a student band club what is missing while there is still time to fix it.

Made for Cosmo Hacks 2026, College+ division. Theme: Tech for Student & Community Life.

## Try it

Open the app and a sample club is already loaded. There is no sign-up, and everything you type stays
in your browser.

1. The board shows five gaps before the Winter Showcase. Press a red strip to see its fixes.
2. Press **It is back** on the late keyboard. The plan is worked out again.
3. Move one rehearsal by 30 minutes, then another. The board reaches zero gaps.
4. Open **My list** and choose a name to see what that person picks up and who has it next.

To run it yourself you need Node 20.11 or newer and nothing else:

```sh
npm start   # http://localhost:4173
npm test
```

There are no dependencies and there is no build step, so any static host can serve the folder.

## Why

I play in a student band club. In the week before a show we lend out instruments 10 to 20 times.
Bookings happen in a group chat, where nobody can see at a glance who has what. A spreadsheet did not
help the people who borrow, because they could not see it. Things come back late, or get left
somewhere. We have booked a rehearsal and then had no instrument in the room, so we had to ask an
older member to lend their own.

## How it works

You enter four things: instruments, songs with who plays what, rehearsals with their songs, and the
show. Nobody books an instrument by hand. The app works out what each session needs and who brings it.

**Needs.** Songs are played one after another, so a session needs as many guitars as its busiest
song. Two guitarists in different songs share one.

**The plan.** For each type of instrument, the planner walks through the calendar in order and tries
every way to fill the next slot. Two half-finished plans that leave every item in the same hands have
the same future, so it keeps only the cheaper one. This is the idea behind the Viterbi decoder.
The cost puts gaps first (one on show night counts as ten), then favours from people who own their
instrument, then handovers.

**Fixes.** For each gap the app tries real changes: ask an owner, get a late item back, or move a
rehearsal by up to four hours or three days. It applies each one to a copy, plans everything again,
and offers it only if gaps close and nobody ends up in two places at once.

| File | What it does |
| --- | --- |
| `js/planner.js` | Needs, rules, and the search |
| `js/issues.js` | Gaps and their reasons, late returns, lost items, double bookings |
| `js/fixes.js` | Tries changes and keeps the ones that work |
| `js/itinerary.js` | Turns the plan into pick-ups and handovers |
| `js/store.js` | Saving, undo, and share links |
| `js/views/` | The five screens and the forms |

The rules and the reasons behind them are in [docs/DESIGN.md](docs/DESIGN.md).

## How we know the plan is right

`npm test` compares the planner with an exhaustive search on 400 random small clubs and gets the same
cost every time. On 500 more it checks that no item is ever in two places at once. Very large clubs can exceed
the search limit, and the board says so when that happens.

## Limits

- A share link holds a read-only copy of the plan. It does not update by itself, so send a new one
  after a change. Anyone with the link can read the names in it.
- Each club lives in one browser. There is no live sync yet.

## Earlier work

The idea grew out of BorrowKing, a private lending app that I made earlier with a teammate. It had item
lending with QR codes, bookings and approvals before the event started. BorrowQueen was
started from an empty folder, without copying code from it. Everything in this repository was written during the event: the planner, the fixes, the
board, the personal list and the tests.

## How AI was used

The problem, the experience behind it and the direction are mine. The code, tests and texts in this
first version were written by Claude (Anthropic) from that direction. The commits show it as their author.
