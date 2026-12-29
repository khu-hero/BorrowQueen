# BorrowQueen design

## The problem

A student club owns things that everyone uses: cameras, tents, speakers, guitars. Borrowing is
arranged in a group chat, so nobody can see at a glance who has what or when it comes back. A
spreadsheet helps the person who runs it, but not the people who want to borrow. Things come back
late, or get left somewhere, and the next person finds out too late.

The first version planned instruments for a band's rehearsals. It was narrowed too far: the same
trouble happens with anything a club shares. This version lends any item, and keeps the part that
worked, a planner that sees trouble coming and tests its own fixes.

## What the app answers

1. What is free at the time I want it?
2. Who has each item now, and who has it next?
3. If something is late or broken, which bookings does it hurt, and what fixes that?

## Data

| Thing   | Fields |
| ------- | ------ |
| Item    | name, kind, home, place (where it was last left), state (`ok` or `repair`) |
| Booking | who, purpose, start, end, lines (kind and count), status, given items, returned items |

A booking goes `asked` → `approved` → `out` → `returned`, or ends as `declined`.

## Rules

1. **People book a kind, not an item.** You ask for two tents. Which two is decided when they are
   handed out. That way a late or broken tent hurts nobody while another one is free.
2. **One item, one place.** An item goes to two bookings only if the first ends before the second starts.
3. **A late item is not counted on** until someone says it is back.
4. **An item in repair is not counted on** either.
5. **You can only ask for what is free.** The app counts requests that are still waiting, too.
6. **Fewest gaps wins** when there is not enough. An approved booking counts as ten requests.
   Ties go to the plan that leaves at least an hour between two loans of the same item.

## Screens

- **Board**: every item against the next ten days, with what is short and how to fix it.
- **Borrow**: choose a time, see what is free, ask for it.
- **Desk**: answer requests, hand out, take back.
- **My loans**: one person's requests, pick-ups and returns.
- **Items**: everything the club owns.

## Online

A club is one row in the database, and a save replaces it as a whole. That suits a club's size (a few
hundred bookings) and means that the same planner runs everywhere, with no second copy of the rules on
the server. The price is that two saves at once must be ordered, so each save names the version it
started from, and the loser tries again on the newer club.

The server decides only who may do what. A desk key can save anything, so the check that an item is not
lent twice is made in the desk's browser, again after every conflict. A members' key can only add a
request or take one back, and the server builds that request itself.

There are no accounts, because people would have to sign up before they could borrow a tent. A link is
the key, as with a shared document.

## Not in this version

Accounts, reminders sent by the app, and a history of past loans beyond what the desk keeps.
