# A revision and the answer written with it

A card thread's revision line (`CardMessage.revision`) may carry `withReply`: the thread's next line is the answer its writer sent with that revision.
A view that reads it draws the two as one message, the answer first and what changed under it.
A desktop reads a card's thread lines strictly, so the connection leaves `withReply` out of each revision line, answered or pushed, for a desktop whose hello does not list `revision-with-reply`; that desktop draws the two lines apart as before, an iPhone from before the change ignores the field, and Android, which draws the two apart, is sent none.
An older home sends none, and a line saved before the change has none.
