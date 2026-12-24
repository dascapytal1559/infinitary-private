import InfinitaryKit
import SwiftUI

/// The part of the card pane's head that scrolls with the body, and the times its lines read. Split from
/// PhoneCards.swift; the pane's state stays there.

extension PhoneCardPane {
    /// The rest of the head, which scrolls away with the body: the model and risk, the first mate's line, the title, the
    /// revised line and the asked lines.
    var headRest: some View {
        let models = card.headModels(task)
        return VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            if models.head != nil || card.value["risk"]["declared"] != .null {
                PhoneFlowRow(spacing: PhoneTheme.space2, wrapOversize: card.author == "firstmate" && models.head != nil) {
                    if let model = models.head {
                        Text(model).font(PhoneFont.micro).foregroundStyle(PhoneTheme.secondary)
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .overlay { Capsule().strokeBorder(PhoneTheme.line) }
                            .accessibilityIdentifier("card-model")
                    }
                    if card.value["risk"]["declared"] != .null { PhoneRiskDots(declared: card.value["risk"]["declared"]) }
                }
            }
            // A core from before INF-2714 names the task a first mate card speaks about; a crewmate's own name stays off the head.
            if card.author == "firstmate", let meta = card.meta, meta != "firstmate" {
                Text(meta).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
            }
            Text(card.title).font(.custom("SpaceGrotesk-Light", size: 20, relativeTo: .title3).weight(.semibold))
                .accessibilityIdentifier("card-title")
            // With no revised line, the line shows only while another model wrote the card, ahead of when it did.
            if let line = revised ?? (models.writer == nil ? nil : written) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    if let writer = models.writer {
                        Text(writer).font(PhoneFont.micro).textCase(.uppercase)
                            .padding(.horizontal, 4)
                            .overlay { RoundedRectangle(cornerRadius: 4).strokeBorder(PhoneTheme.line) }
                            .accessibilityIdentifier("card-writer")
                    }
                    Text(line).font(PhoneFont.caption).accessibilityIdentifier("card-revised")
                }
                .foregroundStyle(PhoneTheme.secondary)
            }
            if let asked = card.asked {
                PhoneAskedLine(asked: asked, open: $askedOpen, onOpenCard: { messageContext.openCard($0, in: session) })
            }
            // A crewmate's card from an unsafe data reader: a link or request on it may be a stranger's.
            if card.value["unsafeData"].flag {
                Text(PhoneMessages.cardReaderUnsafeData()).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                    .accessibilityIdentifier("card-unsafe-data")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, PhoneTheme.space4).padding(.bottom, PhoneTheme.space3)
        .contentShape(Rectangle())
        // INF-3106 direction B: tapping only while the keyboard is up, so the body's taps, such as Point at's, reach it.
        .gesture(TapGesture().onEnded { dismissPhoneKeyboard() }, including: messageContext.keyboardUp ? .all : .subviews)
    }

    /// When the version shown was written.
    var written: String? { card.value["writtenAt"].numeric.map(clock) }

    /// A time of the card's, with its date once it is not today's.
    private func clock(_ at: Double) -> String {
        let date = Date(timeIntervalSince1970: at / 1000)
        return Calendar.current.isDateInToday(date) ? PhoneFormats.time(date) : PhoneFormats.dateTime(date)
    }

    /// The Mac's revised line under the title: when the card last changed, and how much of it.
    var revised: String? {
        let changes = card.value["changes"]
        guard !card.isPast, changes != .null, let at = changes["at"].numeric else { return nil }
        return PhoneCardWords.revisedLine(time: clock(at), added: Int(changes["added"].numeric ?? 0),
                                          removed: Int(changes["removed"].numeric ?? 0), rewritten: changes["rewritten"].flag)
    }
}
