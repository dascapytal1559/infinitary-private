import SwiftUI

extension View {
    /// This view behind `AnyView`, so the type built on it starts over rather than nesting this view's whole type.
    /// Swift decodes a type's metadata recursively the first time it is used, about 1.3 KB of stack a level, and a view
    /// first drawn deep in a layout pass can use up the phone's 1 MB main-thread stack doing so; a simulator's 8 MB never
    /// shows it. `fork/phone-type-depth.ts` holds every type the app decodes to its limit; break a long modifier chain or
    /// wrap a large part with this where the check names a view.
    func eraseToAnyView() -> AnyView { AnyView(self) }
}
