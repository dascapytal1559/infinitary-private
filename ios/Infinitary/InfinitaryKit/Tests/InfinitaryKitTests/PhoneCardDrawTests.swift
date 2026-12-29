import InfinitaryKit
import Testing

@Suite struct PhoneCardDrawTests {
    /// Cards on the phone: before reveal only a stopped note can take a press.
    @Test func presses() {
        for stopped in [false, true] {
            for choices in [false, true] {
                #expect(PhoneCardDraw.ready(revealed: true, stopped: stopped, hasChoices: choices))
                let early = PhoneCardDraw.ready(revealed: false, stopped: stopped, hasChoices: choices)
                #expect(early == (choices ? false : stopped))
            }
        }
    }

    /// The fleet's ask on the phone's fact strip: choices wait for a strip still drawing, and never stay dead on a card
    /// with no strip or one whose strip stopped.
    @Test func strip() {
        let loading = PhoneCardDraw.ready(revealed: false, stopped: false, hasChoices: false)
        let stopped = PhoneCardDraw.ready(revealed: false, stopped: true, hasChoices: false)
        #expect(!PhoneCardDraw.offersChoices(body: true, strip: loading))
        #expect(PhoneCardDraw.offersChoices(body: true, strip: nil))
        #expect(PhoneCardDraw.offersChoices(body: true, strip: stopped))
        #expect(!PhoneCardDraw.offersChoices(body: false, strip: nil))
    }
}
