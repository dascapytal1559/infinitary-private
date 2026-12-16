import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's ask on INF-219 for a setting between project icons and names, and the approved plan's "Save per
/// computer and per mobile device; Icons by default".
@Suite struct PhoneProjectLabelsTests {
    @Test func startsAtIconsAndSurvivesARelaunch() throws {
        let suite = "PhoneProjectLabelsTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        #expect(PhoneProjectLabels.saved(in: defaults) == .icons)
        PhoneProjectLabels.save(.names, in: defaults)
        #expect(PhoneProjectLabels.saved(in: try #require(UserDefaults(suiteName: suite))) == .names)
        PhoneProjectLabels.save(.icons, in: defaults)
        #expect(PhoneProjectLabels.saved(in: try #require(UserDefaults(suiteName: suite))) == .icons)
    }
}
