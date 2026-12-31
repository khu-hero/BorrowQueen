# BorrowQueen

BorrowQueen is a lending desk for student clubs. See what is free, ask for it, and know who has what.
When something comes back late or breaks, it shows which bookings that will hurt and offers fixes it
has already tested.

Made for Cosmo Hacks 2026, College+ division. Theme: Tech for Student & Community Life.

## Try it

Open **https://khu-hero.github.io/BorrowQueen/** on a phone or a computer.

A sample club is already loaded. There is no sign-up, and everything you type stays in your browser
until you choose to put a club online.

1. The **Board** says two bookings will come up short. Camera 1 is late, and one tent is in repair.
2. Press **Take it back** on the camera, then move the two bookings to the times it suggests. The
   board changes to "Every booking is covered".
3. Open **Borrow**, choose a time and a few things, and send a request.
4. Open **Desk** to approve it, hand it out and take it back. Say where each item was left.

To see it on two phones, press **Share**, then **Put it online**. One phone keeps the desk and the other
scans the QR code. A request from one appears on the other by itself, and so does the answer.

To run it yourself you need Node 20.11 or newer:

```sh
npm start                 # http://localhost:4173
npm install && npm test   # the tests use a small Postgres that runs inside Node
```

The app itself has no dependencies and no build step, so any static host can serve the folder.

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
| `js/store.js` | A club in this browser: saving, undo, and read-only copies |
| `js/live.js` | A club online: the same store, shared between phones |
| `js/qr.js` | Draws the QR code for the members' link |
| `server/schema.sql` | The database side: who may read, ask and change |
| `js/views/` | The five screens and the forms |

The rules and the reasons behind them are in [docs/DESIGN.md](docs/DESIGN.md).

## Online clubs

An online club has two links. With the **members' link** people see the club, ask for things and take
their own requests back. With the **desk link** people also approve, hand out and change everything.

- **Access.** The browser cannot reach the table. It can only call a few database functions, and each
  one checks the club's id and key first. The database keeps hashes of the keys, not the keys. A member's
  phone cannot approve its own request, because the database builds the request and always marks it as asked.
- **Two people at once.** Every save says which version of the club it started from. If someone else was
  first, the app makes the change again on the newer club and checks it again. So the last camera cannot
  go to two people, even when they press at the same moment.
- **Live updates.** The server sends "this club changed" over a web socket, with no names in it. Each page
  then reads the club again with its own key. If no message comes through or the socket drops, the page
  asks every few seconds instead.

`js/config.js` points at the server used for the event. To use your own, make a Supabase project, run `server/schema.sql` in its SQL editor, and put the
project's URL and publishable key in `js/config.js`. That key is meant for browsers and opens no club.
Never put a secret or service key there. With both left empty, the app works without a server and hides the
online parts. A free project goes to sleep after about a week without use, so a scheduled GitHub Action
(`.github/workflows/keep-awake.yml`) asks it one small question twice a day. If the server is asleep, the
sample club still works.

## How we know the plan is right

`npm test` compares the planner with an exhaustive search on 400 random small clubs and gets the same
cost every time. It also checks on random clubs that no item is ever lent to two people at once, and
that whatever the app calls free can really be booked.

The tests also run the real `server/schema.sql` as the role that a browser gets. They check that strangers,
other clubs and members cannot read or change what they should not, and what happens when two desks or two
borrowers act at the same time or the connection drops.

## Limits

- There are no accounts. Whoever has a link has its rights, and a link cannot be changed later. If one gets
  out, delete the online club and put it online again.
- Members can see each other's names and bookings, and type their own name, so a member could ask under
  someone else's. The desk decides.
- If the desk link is lost, nobody can open the desk again.
- A read-only copy sent as a link does not update by itself.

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
