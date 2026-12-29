# BorrowQueen design

## The problem

A student band club shares a few instruments between several teams. Before a show,
borrowing goes up sharply, everyone books in a group chat, and nobody can see who has
what. A rehearsal gets booked, and then there is no bass in the room.

## What the app answers

1. Will every rehearsal, and the show, have the instruments its songs need?
2. If not, which one is missing, why, and what is the smallest change that fixes it?
3. What do I carry, who do I get it from, and who has it next?

## Data

| Thing   | Fields |
| ------- | ------ |
| Gear    | name, type, owner (empty means the club), lend (`yes`, `ask`, `no`), home |
| Song    | title, team, parts: which player needs which type |
| Session | rehearsal or show, start, end, place, songs |
| Hold    | someone keeps an item from one time to another |
| Loan    | an owner said yes to lending an item for one session |
| Check   | an item was seen again after a session |

A session never lists instruments. They follow from its songs, so changing a song
updates every rehearsal that plays it.

## Rules

1. **Songs in one session are played one after another.** A session needs as many
   guitars as its busiest song, not one for every guitarist.
2. **One item, one place.** An item can go to two sessions only if the first one ends
   before the second starts, plus travel time when the places differ.
3. **A held item is out**, unless the person who holds it plays in that session and brings it.
4. **An overdue item is not counted on** until someone says it is back.
5. **Someone's own instrument** is used by its owner. Others get it only if the owner
   lends it freely, or said yes for that session.
6. **Fewest gaps wins.** A gap on show night counts as ten rehearsal gaps. Ties go to the
   plan that borrows less from people, then to the one with fewer handovers.

## Screens

- **Board**: every item against every session, then the gaps with their fixes.
- **Rehearsals**: what each session needs, who brings it, and the check afterwards.
- **My list**: one person's pick-ups and handovers.
- **Songs** and **Gear**: the two lists that everything is worked out from.

## Not in the first version

Live sync between phones. A plan is shared as a link that holds a read-only copy.
