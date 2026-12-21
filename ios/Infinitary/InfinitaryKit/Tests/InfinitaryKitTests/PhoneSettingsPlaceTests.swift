import Testing
@testable import InfinitaryKit

/// INF-6295's piece B: a panel's `point.openSettings` opens the phone's Settings where the phone has the section, by the
/// desktop's section ids (src/shared/showActions.ts) and the items the Automation panel passes (src/panels/automation/panel.tsx).
struct PhoneSettingsPlaceTests {
    @Test func aRuleOpensItsOwnPageInAutomation() {
        #expect(PhoneSettingsPlace(section: "automation", item: "rule-7")?.detail == .rule("rule-7"))
        #expect(PhoneSettingsPlace(section: "automation", item: nil)?.detail == nil)
    }

    @Test func aKeptJobOpensAutomationSinceThePhoneListsNoKeptJobs() {
        let place = PhoneSettingsPlace(section: "automation", item: "kept:INF-12-backup")
        #expect(place?.section == .automation)
        #expect(place?.detail == nil)
    }

    /// INF-489's approved plan, part iphone-programs: a link to the desktop's Programs, whose section id is not its name,
    /// opens the phone's.
    @Test func theDesktopsProgramsIdOpensProgramsAndItsItemThatProgram() {
        let place = PhoneSettingsPlace(section: "jobs-and-programs", item: "docker:jellyfin@nas")
        #expect(place?.section == .programs)
        #expect(place?.detail == .program("docker:jellyfin@nas"))
        #expect(PhoneSettingsPlace(section: "jobs-and-programs", item: nil)?.detail == nil)
    }

    /// INF-190's and INF-296's approved plans, and INF-330's part phone-card: the Knowledge panel's rows, All directions,
    /// Graph and Open Knowledge open the Settings card's Knowledge page, with the items src/panels/knowledge/panel.tsx passes.
    @Test func theKnowledgePanelsItemsOpenKnowledgeWithTheItem() {
        for item in ["d:dir-7", "tab:graph", "tab:directions"] {
            let place = PhoneSettingsPlace(section: "knowledge", item: item)
            #expect(place?.section == .knowledge, "\(item)")
            #expect(place?.detail == .knowledge(item), "\(item)")
        }
        let header = PhoneSettingsPlace(section: "knowledge", item: nil)
        #expect(header?.section == .knowledge)
        #expect(header?.detail == nil)
    }

    @Test func theDesktopsIntelligenceIdOpensIntelligence() {
        #expect(PhoneSettingsPlace(section: "subscriptions", item: nil)?.section == .intelligence)
    }

    /// INF-14041's approved plan: the phone has no General or Devices page, so the desktop's General opens About and
    /// its Devices the computer's own page.
    @Test func theDesktopsGeneralOpensAboutAndDevicesTheComputersPage() {
        #expect(PhoneSettingsPlace(section: "general", item: nil)?.section == .about)
        #expect(PhoneSettingsPlace(section: "devices", item: nil)?.section == .computer)
    }

    @Test func aSectionThePhoneDoesNotHaveOpensNothing() {
        for section in ["panels", "keyboard", "secrets", "observe", "intelligence", "my-plugin"] {
            #expect(PhoneSettingsPlace(section: section, item: nil) == nil, "\(section)")
        }
    }
}
