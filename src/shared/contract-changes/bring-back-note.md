# Bringing back a note closed with Got it

A new request, `inf:cards:bring-back` with a card's id, reopens a note the captain closed with Got it under the same id, with its thread and files, and answers `card`, the card now up, or `refusal`, why it stays closed.
A closed card a view reads takes a new optional field, `bringBack`, true while the captain may bring it back.
A Got it round of the conversation takes two new optional fields: `bringBack`, true while that press is the one that keeps its note closed, and `takenBack`, true once the captain brought the note back.
An older home has no such request, so a view offers it only on a home that lists this change.
A view that does not list the change gets the closed card without `bringBack`, and ignores both fields of the round.
