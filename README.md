# BorrowQueen

BorrowQueen is a lending desk for student clubs. See what is free, ask for it, and know who has what.
When something comes back late or breaks, it shows which bookings that will hurt and offers fixes it
has already tested.

Made for Cosmo Hacks 2026, College+ division. Theme: Tech for Student & Community Life.

## Try it

A sample club is already loaded. There is no sign-up, and everything you type stays in your browser.

1. The **Board** says two bookings will come up short. Camera 1 is late, and one tent is in repair.
2. Press **Take it back** on the camera, then move the two bookings to the times it suggests. The
   board changes to "Every booking is covered".
3. Open **Borrow**, choose a time and a few things, and send a request.
4. Open **Desk** to approve it, hand it out and take it back. Say where each item was left.

To run it yourself you need Node 20.11 or newer and nothing else:

```sh
npm start   # http://localhost:4173
npm test
```

There are no dependencies and there is no build step, so any static host can serve the folder.

## Why

Club things are usually borrowed through a group chat, where nobody can see at a glance who has what.
A spreadsheet helps the person who runs it, but the people who borrow cannot see it. Things come back
late, or get left somewhere. I have run into this with shared instruments: right before a show they
were borrowed 10 to 20 times in a week, booking times were hard to work out, and sometimes the
instrument was not there when practice started.

## How it works

**You book a kind, not an item.** Someone asks for two tents, not for Tent 1 and Tent 3. The app
decides which ones when they are handed out. So a late or broken tent hurts nobody while another one
is free.

**The plan.** For each kind, the planner goes through the bookings by start time and tries every way
to cover the next one. Two half-finished plans whose items come back at the same times have the same
future, so it keeps only the cheaper one. This is the idea behind the Viterbi decoder. A gap costs the
most, and an approved booking counts as ten requests.

**Late items.** Nobody knows when a late item will return, so the plan stops counting on it. The board
then shows, days ahead, which bookings will be short.

**Fixes.** For each short booking the app tries real changes: get an item back, move the booking, or
lend fewer. It applies each one to a copy, plans everything again, and offers it only if gaps close.

| File | What it does |
| --- | --- |
| `js/planner.js` | The rules, the search, and what is free at a given time |
| `js/issues.js` | Short bookings and their reasons, late loans, items left elsewhere |
| `js/fixes.js` | Tries changes and keeps the ones that work |
| `js/store.js` | Saving, undo, and share links |
| `js/views/` | The five screens and the forms |

The rules and the reasons behind them are in [docs/DESIGN.md](docs/DESIGN.md).

## How we know the plan is right

`npm test` compares the planner with an exhaustive search on 400 random small clubs and gets the same
cost every time. It also checks on random clubs that no item is ever lent to two people at once, and
that whatever the app calls free can really be booked.

## Limits

- Each club lives in one browser. Requests do not travel between phones yet.
- A share link holds a read-only copy. It does not update by itself, and anyone with the link can read
  the names in it.

## Earlier work

BorrowQueen takes up the same idea as BorrowKing, a private lending app that I made earlier with a
teammate. BorrowKing had item lending with QR codes, bookings and approvals before the event started.

BorrowQueen was started from an empty folder during the event, without copying code or screens from it.
Everything in this repository is new. The parts that go beyond the usual lending app are booking by
kind, the planner that picks the items, the warning about bookings that will come up short, and the
tested fixes. The commit history also shows a first version that planned instruments for a band.

## How AI was used

The problem, the experience behind it and the direction are mine, including the change from a band
planner to a lending desk for any club. The code, tests and texts so far were written by Claude
(Anthropic) from that direction. The commits show it as their author.
