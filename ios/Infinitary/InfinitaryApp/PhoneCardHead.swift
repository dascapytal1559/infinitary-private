import InfinitaryKit
import SwiftUI

/// The card pane's head: the bar that stays in place, and the minus that the thread's head draws too.
/// The lines that scroll away with the body are in PhoneCardHeadRest.swift; the pane's state stays in PhoneCardPane.swift.

extension PhoneCardPane {
    /// INF-6136, the captain: the one row that stays in place, on one centre line: the kind of card, its marks, its task's
    /// key and computer, which shortens first, then its thread, the size control and the minus.
    var bar: some View {
        // The captain's full-screen cards: while the pager's pill has stepped aside, the head says the count, always whole.
        // The place gives it the room, and so do a kind or key that would not fit whole beside it; all come back with the pill.
        // Nothing here may ask for more than the card's width: the row's least width widens the whole card, whose body then
        // wraps in fewer lines, and words read at a large text size stopped 178 points short of their end.
        // Do not disturb counts no cards.
        let count = tucked && messageContext.chromeHidden && messageContext.doNotDisturb == nil ? messageContext.pagerCount : nil
        return HStack(alignment: .center, spacing: PhoneTheme.space2) {
            ViewThatFits(in: .horizontal) {
                kind.fixedSize()
                if count == nil { kind } else { Color.clear.frame(width: 0, height: 0) }
            }.layoutPriority(2)
            if card.reviewTaskId != nil {
                Text(PhoneCardWords.reviewFinding).font(PhoneFont.caption).foregroundStyle(PhoneTheme.warning).lineLimit(1)
            }
            // INF-4344: the app's Quick answer mark on a crewmate's card from a task sorted as a quick answer.
            if card.value["quick"].flag {
                Text(PhoneMessages.cardQuickAnswer()).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary).lineLimit(1)
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .overlay { Capsule().strokeBorder(PhoneTheme.line) }
                    .accessibilityIdentifier("card-quick")
            }
            if let task {
                let key = Button(task.key) { onTask(task.key) }
                    .font(PhoneFont.mono).foregroundStyle(PhoneTheme.secondary).buttonStyle(.plain).lineLimit(1)
                    .frame(minHeight: 28).contentShape(Rectangle())
                    .accessibilityHint(PhoneMessages.phoneCardsTaskKeyHint()).accessibilityIdentifier("card-task-key")
                if count == nil { key } else {
                    ViewThatFits(in: .horizontal) { key; Color.clear.frame(width: 0, height: 0) }.layoutPriority(1)
                }
            }
            if count == nil, let place = card.value["place"].text {
                Text(place).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary).lineLimit(1).truncationMode(.tail)
                    .layoutPriority(-1).accessibilityIdentifier("card-place")
            }
            Spacer(minLength: 0)
            if let count {
                Text(count).font(PhoneFont.mono).foregroundStyle(PhoneTheme.secondary).lineLimit(1).minimumScaleFactor(0.5)
                    .layoutPriority(3).transition(.opacity).accessibilityIdentifier("card-head-count")
            }
            PhoneCardShareControls(card: card, session: session, menuTextSize: typeSize)
            threadButton
            PhoneCardSizeButton()
            if !card.isPast { PhoneCardQuietButton(keys: shown && !showsBack) }
            putAsideButton(.face)
        }
        .frame(minHeight: 44)
        // The bar stops growing where the card's own words do (docs/ios.md, "Text size"): at the accessibility sizes the
        // kind and the icons alone are wider than an iPhone, which put the minus past the screen's edge.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .padding(.horizontal, PhoneTheme.space4)
        .contentShape(Rectangle())
        // INF-3106 direction B: a tap on the card's head puts the keyboard away; the head's own buttons keep their taps.
        // A tap there also brings back the chrome that reading stepped aside.
        .onTapGesture {
            if messageContext.keyboardUp { dismissPhoneKeyboard() }
            messageContext.chrome { $0.show() }
        }
    }

    /// The captain's full-screen cards: the shown card on the bottom row's Home, whose foot and edge move with the chrome.
    var tucked: Bool { shown && messageContext.besideRow }
    /// While the chrome is hidden the scroller keeps one frame and its words run this much further, so the end zone's
    /// ride-in, which moves the foot and the card's edge up by as much, leaves the last line meeting the foot's top.
    var endZone: CGFloat { (hasFoot && pinsFrame ? footHeight : 0) + messageContext.chromeSpan }
    /// What the end zone keeps while the chrome comes back: the scroller's own inset from the screen's edge, 8 points while
    /// hidden, leaves a step before its height does, and UIKit pulled words at their end back by that step, 1 to 3 points.
    var returnRoom: CGFloat { messageContext.chromeHidden ? 0 : PhoneTheme.space2 }
    /// How far the card's bottom edge stands above the stage's foot: none at rest; while hidden, what the end zone's
    /// ride has brought in.
    var edgeRise: CGFloat { tucked && messageContext.chromeHidden ? messageContext.chromeRide * messageContext.chromeSpan : 0 }

    /// The card's one minus, at the trailing end of its face's head and of its thread's head; Shift-Command-M presses
    /// the one on the side that shows.
    func putAsideButton(_ side: CardSide) -> some View {
        Button(action: putAside) {
            Label(card.isPast ? PhoneCardWords.panelLeave : minusLabel, systemImage: "minus")
                .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
            .keyboardShortcut(shown && showsBack == (side == .back) ? KeyboardShortcut("m", modifiers: [.command, .shift]) : nil)
            .accessibilityHint(rest(card.isPast ? PhoneCardWords.panelLeaveRest : minusRest))
            .accessibilityIdentifier(side == .face ? "put-aside-card" : "thread-put-aside")
            .disabled(host.changing || (!card.isPast && !session.canChange))
    }

    /// The card's own thread, one tap from the top however long the body is; Command-backslash presses it, and Card on the
    /// back returns. Its dot is for a new message alone, so it never says how many: the latest line does.
    @ViewBuilder var threadButton: some View {
        if hasBack {
            Button { if messages.isEmpty { chatOnBack() } else { turnOver(back: true) } } label: {
                Image(systemName: "bubble.left")
                    .overlay(alignment: .topTrailing) {
                        if unread > 0 {
                            Circle().fill(PhoneTheme.accent).frame(width: 8, height: 8).offset(x: 4, y: -3)
                        }
                    }
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .keyboardShortcut(shown && !showsBack ? KeyboardShortcut("\\", modifiers: .command) : nil)
            .accessibilityLabel(PhoneMessages.cardThreadLabel())
            .accessibilityValue(unread > 0 ? PhoneCardWords.newCount(unread)
                                : messages.isEmpty ? "" : PhoneCardWords.messageCount(messages.count))
            .accessibilityIdentifier("card-thread")
        }
    }

    /// The words after a control's name in the Mac's rest line ("Close", a gap, "stays on INF-1's record"), as its VoiceOver hint.
    func rest(_ line: String) -> String {
        // A computer that has not updated yet still sends the older dot.
        let mark = line.contains(PhoneWords.factGap) ? PhoneWords.factGap : " \u{B7} "
        let words = line.components(separatedBy: mark).dropFirst().joined(separator: mark)
        return words.prefix(1).uppercased() + words.dropFirst()
    }
}

/// The card's saved question label and time; the shared bubble owns its interaction (INF-1610, INF-1963).
/// INF-2326: the label also says a click, an automation or the task the work came from, as the Mac does.
/// The card holds whether it is open: opening it can move the head into or out of the scroller, a new line.
struct PhoneAskedLine: View {
    let asked: PhoneAsked
    @Binding var open: Bool
    var onOpenCard: ((String) -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let cardId = asked.cardId, let onOpenCard {
                Button { onOpenCard(cardId) } label: {
                    Text(asked.label()).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted)
                        .underline().multilineTextAlignment(.leading)
                }.buttonStyle(.plain)
                    .accessibilityIdentifier("card-asked-label")
            } else {
                Text(asked.label()).font(PhoneFont.caption).foregroundStyle(PhoneTheme.muted)
                    .accessibilityIdentifier("card-asked-label")
            }
            if asked.inBubble {
                PhoneQuestionBubble(text: asked.shown, open: $open, identifier: "card-asked-toggle")
            } else if !asked.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                // INF-2326: an automation's name or a task's title is not the captain's words, so no bubble.
                Text(asked.text).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                    .accessibilityIdentifier("card-asked-name")
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("card-asked")
    }
}
