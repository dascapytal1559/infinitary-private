import InfinitaryKit
import SwiftUI

/// What Home's row does as a card that waits for work is read and left, and as its deck keeps bodies loaded.
extension PhoneCards {
    func letGoLeft() {
        guard !moving, swipedFrom == nil, let left = leaving else { return }
        leaving = nil
        if selected != left { session.leaveWaiting(left) }
    }

    /// Tells the session which card is being read: none while another tab covers Home, so a wait that begins there takes
    /// its card off the stack at once.
    func readShown() {
        let shown = card.flatMap { $0.isPast || $0.isPhoneOwn ? nil : $0.id }
        session.readingCard = messageContext.cardsVisible ? shown : nil
    }

    /// INF-11143: the deck's next cards keep their bodies loaded, and the rest are let go, once the deck rests.
    func keepDeckBodies() {
        guard !moving, !deck.holdsDeck, !stack.isEmpty else { return }
        bodies.keep(only: keptCards)
        bodies.setAside(except: card)
    }
}
