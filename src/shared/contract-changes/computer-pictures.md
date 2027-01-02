# Computer pictures

A device in the home's list may carry `picture`: the content hash of the picture chosen for that computer, absent while it has none.
`inf:devices:picture` reads the picture by that hash, and `inf:devices:set-picture` sets it from a file on the first mate's computer or clears it.
A view whose hello does not list this change is sent the list without `picture`, since it reads a device strictly, and draws the box for every computer.
An older home sends no `picture` and serves neither request, so a newer window draws the box there too.
