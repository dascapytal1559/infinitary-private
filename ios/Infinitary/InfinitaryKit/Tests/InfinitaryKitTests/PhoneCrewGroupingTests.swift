import Foundation
import Testing
@testable import InfinitaryKit

/// INF-14053's plan, the captain's "make this setting per-device, so different devices can render different grouping":
/// this device keeps its own Group crew animation, and one that has not chosen starts on By computer (FORK.md).
@Suite struct PhoneCrewGroupingTests {
    @Test func savesEachChoiceOnThisDeviceOnly() {
        let suite = "PhoneCrewGroupingTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        #expect(PhoneCrewGrouping.saved(in: defaults) == nil)
        for grouping in ["none", "project", "computer"] {
            PhoneCrewGrouping.save(grouping, in: defaults)
            #expect(PhoneCrewGrouping.saved(in: defaults) == grouping)
        }
        // A value a later version saved and this one does not know reads as no choice yet.
        defaults.set("by-team", forKey: "phone-crew-grouping")
        #expect(PhoneCrewGrouping.saved(in: defaults) == nil)
    }

    /// The captain's pick (FORK.md): a device with no saved choice starts on By computer, whatever the computer's own
    /// choice is, and a later computer change never overrides the device's own.
    @Test func startsOnByComputerAndKeepsItsOwnAfter() {
        let suite = "PhoneCrewGroupingTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        #expect(PhoneCrewGrouping.seed(heard: nil, in: defaults) == nil)
        #expect(PhoneCrewGrouping.seed(heard: "by-team", in: defaults) == nil)
        #expect(PhoneCrewGrouping.saved(in: defaults) == nil)
        #expect(PhoneCrewGrouping.seed(heard: "project", in: defaults) == "computer")
        #expect(PhoneCrewGrouping.saved(in: defaults) == "computer")
        PhoneCrewGrouping.save("project", in: defaults)
        #expect(PhoneCrewGrouping.seed(heard: "none", in: defaults) == "project")
        #expect(PhoneCrewGrouping.saved(in: defaults) == "project")
    }

    @Test func drawsThisDevicesChoiceOverTheComputersAndByComputerWhereTheComputerCannotGroup() {
        #expect(PhoneCrewGrouping.drawn(saved: "none", heard: "project", homeGroupsCrew: true) == "none")
        #expect(PhoneCrewGrouping.drawn(saved: nil, heard: "project", homeGroupsCrew: true) == "project")
        #expect(PhoneCrewGrouping.drawn(saved: nil, heard: nil, homeGroupsCrew: true) == "computer")
        #expect(PhoneCrewGrouping.drawn(saved: "none", heard: nil, homeGroupsCrew: false) == "computer")
    }
}
