/// A note asks nothing in its body, so a stop before reveal need not strand its button beside Retry.
public enum PhoneCardDraw {
    public static func ready(revealed: Bool, stopped: Bool, hasChoices: Bool) -> Bool {
        revealed || (stopped && !hasChoices)
    }

    /// A card's choices wait for its body and for a merge card's fact strip, which draws after the body and moves them as
    /// it does. `strip` is nil where there is none to wait for; a strip that stopped holds no choices, so `ready` counts it.
    public static func offersChoices(body: Bool, strip: Bool?) -> Bool {
        body && strip != false
    }
}
