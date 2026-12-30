# The advocate's guess, its switch and its marks

A window or a phone may ask its home `inf:settings:advocate-guess:get`, which answers `{ on, marks }`: whether Settings → Appearance → Advocate's guess is on, and each mark by its card, that card's exact version, the guessed values or button, a whole percent and whether the guess is not sure.
`inf:settings:advocate-guess:set` with true or false saves the switch and answers the same view; the home pushes `inf:advocate-guess` with it after each change of the switch or the marks, and `marks` is empty while the switch is off.
A past card (`PastCard`) may carry `offerId`, the version it shows, so its mark is found; a home leaves it out for a reader that does not list this change, since such a reader reads a past card strictly.
An older window or phone asks for neither and draws no mark; a window or phone joined to an older home shows no switch and no mark.
