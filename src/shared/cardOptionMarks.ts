/**
 * How an option's words become the one line a saved answer keeps
 * (`CardAnswer.labels`): its label's text, with a mark between its title and
 * the description under it, which a line break or a block showed on the card
 * and plain text would run together ("each go cardElon's answer").
 *
 * The rule's one home, read twice. The card's own frame reads a pick from its
 * live document (`words` in plugins/frameFormScript.ts), where a card's style
 * can set any element on a line of its own; the host reads saved markup
 * (`optionLine` in cardOptionLine.ts).
 *
 * Imports nothing: the window's preload carries the frame's script, and its
 * sandbox can load no package, so one import of the HTML parser here leaves
 * every window blank.
 */

/** Between two lines of an option's words, in every language. */
export const OPTION_BREAK = " · ";

/**
 * A line opening with a mark of its author's own, such as `· no change` or
 * `(as built)`, takes no second one. The dot is an escape because the build
 * writes every script in ASCII, and the frame's script carries this pattern's
 * source text: a dot written out would be escaped there, so the built script
 * would miss its pinned hash and no card or panel would run it.
 */
export const OWN_MARK = /^[\xB7(]/;

/**
 * Tags that start a line in an option's label: a line break, a block, or a
 * `<small>`, which authors set as a block with a style of their own that
 * saved markup cannot show. A tradeoff chart ends an option's title at them.
 */
export const LINE_TAGS =
  /^(?:br|small|p|div|ul|ol|li|dl|dt|dd|table|blockquote|pre|figure|figcaption|details|section|article|aside|header|footer|nav|hr|h[1-6])$/i;

/** The app's class for secondary words, which an author gives a description written on its title's own line. */
export const MUTED_CLASS = "inf-muted";
