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

## Not in this version

Live sync between phones. A club lives in one browser, and a plan is shared as a read-only link.
