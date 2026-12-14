import Foundation
import Testing
@testable import InfinitaryKit

/// The captain: "On my phone, I would rather not group crew animation by project, but on my computer I would like
/// that", and the approved plan's "a saved value on the device, off by default".
@Suite struct PhoneCrewGroupingTests {
    @Test func startsOffAndSurvivesARelaunch() throws {
        let suite = "PhoneCrewGroupingTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        #expect(PhoneCrewGrouping.saved(in: defaults) == false)
        PhoneCrewGrouping.save(true, in: defaults)
        #expect(PhoneCrewGrouping.saved(in: try #require(UserDefaults(suiteName: suite))) == true)
        PhoneCrewGrouping.save(false, in: defaults)
        #expect(PhoneCrewGrouping.saved(in: try #require(UserDefaults(suiteName: suite))) == false)
    }
}
