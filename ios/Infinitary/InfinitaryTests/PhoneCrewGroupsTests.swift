import SwiftUI
import XCTest
@testable import Infinitary
import InfinitaryKit

/// Grouping the crew animation (docs/crew-orbits.md, "Grouping the crew"): the phone seats each crewmate in the group
/// the desktop's own rule picks (src/renderer/src/character/crew/crewGroups.ts), read for rosters across the captain's
/// answers on the middle ring, no grouping (INF-14053) and an away computer (scripts/generate-phone-scene.ts).
final class PhoneCrewGroupsTests: XCTestCase {
    func testThePhonesGroupsMatchTheDesktopsForEachRoster() throws {
        struct Project: Decodable { let id: String; let name: String; let builtIn: Bool; let organization: PhoneBoard.Project.Organization? }
        struct Member: Decodable { let id: String; let computer: String; let away: Bool; let project: String? }
        struct Group: Decodable { let id: String; let name: String }
        struct Plan: Decodable { let none: Bool; let middle: String?; let groups: [Group] }
        struct Roster: Decodable {
            let name: String; let grouping: String; let focus: String?
            let crew: [Member]; let plan: Plan?; let groups: [String: String]?
        }
        struct Readings: Decodable { let projects: [Project]; let units: [String: String]; let rosters: [Roster] }
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "PhoneCrewGroups.generated", withExtension: "json"))
        let readings = try JSONDecoder().decode(Readings.self, from: Data(contentsOf: url))
        let projects = readings.projects.map { PhoneCrewGroups.Project(id: $0.id, name: $0.name, builtIn: $0.builtIn, organization: $0.organization) }
        XCTAssertEqual(Dictionary(uniqueKeysWithValues: projects.map { ($0.id, $0.unit) }), readings.units)
        for roster in readings.rosters {
            let projectOf = Dictionary(uniqueKeysWithValues: roster.crew.compactMap { m in m.project.map { (m.id, $0) } })
            let crew = roster.crew.map { PhoneCrewGroups.Crew(id: $0.id, computer: $0.computer, away: $0.away) }
            let plan = PhoneCrewGroups.plan(grouping: roster.grouping, projects: projects, projectOf: { projectOf[$0] },
                                            focus: roster.focus, crew: crew)
            XCTAssertEqual(plan?.none, roster.plan?.none, roster.name)
            XCTAssertEqual(plan?.middle, roster.plan?.middle, roster.name)
            XCTAssertEqual(plan?.groups.map(\.id), roster.plan?.groups.map(\.id), roster.name)
            XCTAssertEqual(plan?.groups.map(\.name), roster.plan?.groups.map(\.name), roster.name)
            guard let plan, let groups = roster.groups else {
                XCTAssertNil(plan, roster.name); XCTAssertNil(roster.groups, roster.name); continue
            }
            for member in crew {
                XCTAssertEqual(PhoneCrewGroups.group(plan, projects: projects, projectOf: { projectOf[$0] }, member),
                               groups[member.id], "\(roster.name), \(member.id)")
            }
        }
    }

    /// docs/crew-orbits.md, "Grouping the crew": a program draws once, where its live parts run, as the desktop's
    /// routePrograms. The phone's focus moves north-pier's live part from its project's group to the first mate's ring,
    /// and its program moves with it instead of keeping a copy in the group it left.
    @MainActor func testAProgramDrawsOnceWhereItsLivePartsRunWhenTheFocusMovesThem() throws {
        func task(_ id: String, _ project: String, parent: String? = nil, program: Bool = false) -> [String: Any] {
            var task: [String: Any] = ["id": id, "key": id, "projectId": project, "kind": "work", "title": id, "status": "active",
                                       "createdAt": 0.0, "blockedBy": [String](), "activity": "running"]
            if let parent { task["parentId"] = parent }
            if program { task["program"] = true }
            return task
        }
        let json: [String: Any] = [
            "seq": 1, "links": [[String: Any]](),
            "projects": [["id": "north", "name": "north-pier", "repo": ["name": "north-pier", "kind": "git"]],
                         ["id": "south", "name": "south-pier", "repo": ["name": "south-pier", "kind": "git"]]],
            "tasks": [task("survey", "north", program: true), task("north-part", "north", parent: "survey"), task("south-crew", "south")],
        ]
        let board = try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
        let cache = PhoneSceneRoster.Cache()
        func drawnAt(focus: String?) -> [String] {
            cache.read(board: board, presence: [], homeName: "Mac", inReach: true, generation: 1, revision: 1, grouping: "project", focus: focus)
                .computers.filter { $0.programs.contains { $0.id == "survey" } }.map(\.id)
        }
        XCTAssertEqual(drawnAt(focus: nil), ["project:north"], "Two projects' crew and no focus: north-pier keeps its own group")
        XCTAssertEqual(drawnAt(focus: "north"), ["home"], "Focused on north-pier, its program sits with the first mate alone")
        XCTAssertEqual(drawnAt(focus: nil), ["project:north"], "At All projects it goes back to north-pier's group alone")
    }

    /// docs/crew-orbits.md, "Grouping the crew", as the desktop lists only the plan's groups: a program between stages
    /// keeps the group its parts last ran in, draws nothing while the focus makes that project the middle, and comes
    /// back to the group at All projects, never drawn alone in a group the plan does not have.
    @MainActor func testAProgramBetweenStagesDrawsNothingWhileItsGroupLeavesThePlan() throws {
        func task(_ id: String, _ project: String, parent: String? = nil, program: Bool = false) -> [String: Any] {
            var task: [String: Any] = ["id": id, "key": id, "projectId": project, "kind": "work", "title": id, "status": "active",
                                       "createdAt": 0.0, "blockedBy": [String](), "activity": "running"]
            if let parent { task["parentId"] = parent }
            if program { task["program"] = true }
            return task
        }
        func board(_ tasks: [[String: Any]], seq: Int) throws -> PhoneBoard {
            let json: [String: Any] = [
                "seq": seq, "links": [[String: Any]](), "tasks": tasks,
                "projects": [["id": "north", "name": "north-pier", "repo": ["name": "north-pier", "kind": "git"]],
                             ["id": "south", "name": "south-pier", "repo": ["name": "south-pier", "kind": "git"]]],
            ]
            return try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
        }
        let cache = PhoneSceneRoster.Cache()
        let running = try board([task("survey", "north", program: true), task("north-part", "north", parent: "survey"),
                                 task("north-crew", "north"), task("south-crew", "south")], seq: 1)
        let between = try board([task("survey", "north", program: true), task("north-crew", "north"), task("south-crew", "south")], seq: 2)
        func read(_ board: PhoneBoard, revision: Int, focus: String?) -> (groups: [String], program: [String]) {
            let roster = cache.read(board: board, presence: [], homeName: "Mac", inReach: true, generation: 1, revision: revision,
                                    grouping: "project", focus: focus)
            return (roster.computers.map(\.id), roster.computers.filter { $0.programs.contains { $0.id == "survey" } }.map(\.id))
        }
        XCTAssertEqual(read(running, revision: 1, focus: nil).program, ["project:north"])
        XCTAssertEqual(read(between, revision: 2, focus: nil).program, ["project:north"], "Between stages it keeps north-pier's group")
        let focused = read(between, revision: 2, focus: "north")
        XCTAssertEqual(focused.groups, ["home", "project:south"], "Focused on north-pier, no group is left for north-pier alone")
        XCTAssertEqual(focused.program, [], "Its group left the plan, so the program draws nothing, as on the desktop")
        XCTAssertEqual(read(between, revision: 2, focus: nil).program, ["project:north"], "At All projects it is back in north-pier's group")
    }

    /// The captain's ask on INF-219: "a toggle settings in appearance that allows us to toggle between project icon and
    /// project names", with the approved plan's "up to 150 px or the available gap". Names marks each project's group
    /// with its name in the icon's place; Icons keeps the 30-point picture.
    @MainActor func testAProjectsGroupWearsItsIconOrItsName() throws {
        let long = "infinitary-fork-long-project-name"
        func task(_ id: String, _ project: String) -> [String: Any] {
            ["id": id, "key": id, "projectId": project, "kind": "work", "title": id, "status": "active",
             "createdAt": 0.0, "blockedBy": [String](), "activity": "running"]
        }
        let json: [String: Any] = [
            "seq": 1, "links": [[String: Any]](),
            "projects": [["id": "long", "name": long, "repo": ["name": long, "kind": "git"]],
                         ["id": "shop", "name": "shop", "repo": ["name": "shop", "kind": "git"]]],
            "tasks": [task("long-crew", "long"), task("shop-crew", "shop")],
        ]
        let board = try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
        let roster = PhoneSceneRoster(board: board, presence: [], homeName: "Mac", inReach: true, generation: 1,
                                      grouping: "project", focus: nil)
        let cache = PhoneSceneSuns.Cache()
        func sizes(_ labels: PhoneProjectLabels, scale: CGFloat = 100) -> [String: CGSize] {
            cache.read(roster, board: board, icons: [:], labels: labels, scale: scale, scheme: .dark, theme: "")
                .images.mapValues(PhoneSceneSuns.points)
        }
        let icon = CGSize(width: 30, height: 30)
        XCTAssertEqual(sizes(.icons), ["project:long": icon, "project:shop": icon])
        let names = sizes(.names)
        let longName = try XCTUnwrap(names["project:long"]), shortName = try XCTUnwrap(names["project:shop"])
        XCTAssertEqual(longName.height, 30, accuracy: 0.5)
        XCTAssertGreaterThan(longName.width, shortName.width, "A longer name is a wider picture")
        XCTAssertEqual(longName.width, 150, accuracy: 0.5, "A long name is cut at 150 points")

        // Zoomed so that the nearest group is 100 screen points away, the name keeps to that room less 8 points.
        let group = try XCTUnwrap(roster.computers.first { $0.id == "project:long" })
        let gap = try XCTUnwrap(roster.computers.filter { $0.id != group.id }.map { abs($0.x - group.x) }.min())
        XCTAssertEqual(try XCTUnwrap(sizes(.names, scale: 100 / gap)["project:long"]).width, 92, accuracy: 0.5)
        XCTAssertEqual(sizes(.icons), ["project:long": icon, "project:shop": icon], "Back to Icons, the picture returns")
    }

    /// The captain's ask: Scratch workers orbiting in the center sit above other projects' workers and shapes.
    @MainActor func testScratchCenterOrbitDrawsAboveOtherProjects() throws {
        func task(_ id: String, _ project: String, at createdAt: Double) -> [String: Any] {
            ["id": id, "key": id, "projectId": project, "kind": "work", "title": id, "status": "active",
             "createdAt": createdAt, "blockedBy": [String](), "activity": "idle"]
        }
        let json: [String: Any] = [
            "seq": 1, "links": [[String: Any]](),
            "projects": [
                ["id": "scratch", "name": "Scratch"],
                ["id": "north", "name": "north-pier", "repo": ["name": "north-pier", "kind": "git"]],
                ["id": "south", "name": "south-pier", "repo": ["name": "south-pier", "kind": "git"]],
            ],
            "tasks": [
                task("scratch-1", "scratch", at: 1), task("scratch-2", "scratch", at: 2),
                task("scratch-3", "scratch", at: 3), task("scratch-4", "scratch", at: 4),
                task("north-1", "north", at: 5), task("north-2", "north", at: 6),
                task("north-3", "north", at: 7), task("north-4", "north", at: 8),
                task("south-1", "south", at: 9), task("south-2", "south", at: 10),
            ],
        ]
        let board = try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
        let roster = PhoneSceneRoster(board: board, presence: [], homeName: "Mac", inReach: true, generation: 1,
                                      grouping: "project", focus: nil)
        let motion = PhoneSceneMotion()
        let frame = motion.frame(roster: roster, now: 0, settled: true)
        let firstHome = try XCTUnwrap(frame.glyphs.firstIndex { $0.group == PhoneCrewGroups.home })
        let lastOther = try XCTUnwrap(frame.glyphs.lastIndex { $0.group != PhoneCrewGroups.home })
        XCTAssertGreaterThan(firstHome, lastOther, "Every center (Scratch) glyph sorts after other projects' glyphs")
        let otherDepths = frame.glyphs[..<firstHome].map(\.depth)
        let homeDepths = frame.glyphs[firstHome...].map(\.depth)
        XCTAssertEqual(otherDepths, otherDepths.sorted())
        XCTAssertEqual(homeDepths, homeDepths.sorted())

        // Painter draw order around a sun: other far -> Scratch far -> project sun image -> other near -> Scratch near.
        let otherTask = try XCTUnwrap(roster.tasks.first { $0.id == "north-1" })
        let scratchTask = try XCTUnwrap(roster.tasks.first { $0.id == "scratch-1" })
        var otherFar = PhoneSceneMotion.Glyph(mate: PhoneSceneRoster.Crewmate(otherTask), point: CGPoint(x: 60, y: 120), center: CGPoint(x: 60, y: 120), group: "project:north", depth: 0.2)
        otherFar.alpha = 1; otherFar.unfold = 1
        var otherNear = PhoneSceneMotion.Glyph(mate: PhoneSceneRoster.Crewmate(otherTask), point: CGPoint(x: 260, y: 120), center: CGPoint(x: 260, y: 120), group: "project:north", depth: 0.8)
        otherNear.alpha = 1; otherNear.unfold = 1
        var scratchFar = PhoneSceneMotion.Glyph(mate: PhoneSceneRoster.Crewmate(scratchTask), point: CGPoint(x: 360, y: 120), center: CGPoint(x: 360, y: 120), group: PhoneCrewGroups.home, depth: 0.1)
        scratchFar.alpha = 1; scratchFar.unfold = 1
        var scratchNear = PhoneSceneMotion.Glyph(mate: PhoneSceneRoster.Crewmate(scratchTask), point: CGPoint(x: 450, y: 120), center: CGPoint(x: 450, y: 120), group: PhoneCrewGroups.home, depth: 0.9)
        scratchNear.alpha = 1; scratchNear.unfold = 1
        let drawFrame = PhoneSceneMotion.Frame(glyphs: [otherFar, otherNear, scratchFar, scratchNear], marks: [], packets: [], links: [],
                                              places: ["project:north": .init(center: CGPoint(x: 160, y: 120), near: 0.5)])

        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let bitmap = try XCTUnwrap(CGContext(data: nil, width: 4, height: 4, bitsPerComponent: 8, bytesPerRow: 16,
                                             space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        let sunImage = try XCTUnwrap(bitmap.makeImage())
        let suns = PhoneSceneSuns(images: ["project:north": sunImage], glow: 0.1)

        let batch = PenBatch()
        batch.reset(width: 500, height: 300, scale: 1)
        var pen = ScenePen(batch)
        let palette = CharacterPainter.Palette(.dark)
        PhoneCrewPainter.draw(drawFrame, roster: roster, now: 0, still: true, in: &pen, palette: palette, suns: suns)

        let instances = batch.targets[0].instances
        let sunIdx = try XCTUnwrap(instances.firstIndex { $0.kind == .layer })
        let otherFarLast = try XCTUnwrap(instances.lastIndex { $0.kind != .layer && abs($0.quad.x - 60) < 35 })
        let otherNearFirst = try XCTUnwrap(instances.firstIndex { $0.kind != .layer && abs($0.quad.x - 260) < 35 })
        let otherNearLast = try XCTUnwrap(instances.lastIndex { $0.kind != .layer && abs($0.quad.x - 260) < 35 })
        let scratchFarFirst = try XCTUnwrap(instances.firstIndex { $0.kind != .layer && abs($0.quad.x - 360) < 35 })
        let scratchFarLast = try XCTUnwrap(instances.lastIndex { $0.kind != .layer && abs($0.quad.x - 360) < 35 })
        let scratchNearFirst = try XCTUnwrap(instances.firstIndex { $0.kind != .layer && abs($0.quad.x - 450) < 35 })
        XCTAssertLessThan(otherFarLast, scratchFarFirst, "Scratch center far worker draws above other projects' far workers")
        XCTAssertLessThan(scratchFarLast, sunIdx, "Every far worker, Scratch's included, draws behind a project's sun")
        XCTAssertLessThan(sunIdx, otherNearFirst, "Other project's near worker draws above its sun")
        XCTAssertLessThan(otherNearLast, scratchNearFirst, "Scratch center near worker draws above other projects' near workers and suns")
    }

    /// The captain's ask on INF-161: "when a new project worker is added the other project clusters shift too much position
    /// rather than shifting minimum needed to produce space, like workers around a project already do". The board lists
    /// projects in the order they were added, so docs, added second, gains its first crewmate after projects added later
    /// already have groups; it goes outermost on the right, and every other group keeps its side and its place from home.
    @MainActor func testAProjectJoiningLeavesEveryOtherGroupWhereItWas() throws {
        let added = ["website", "docs", "shop", "studio", "billing"]
        func board(_ crew: [String], seq: Int) throws -> PhoneBoard {
            let json: [String: Any] = [
                "seq": seq, "links": [[String: Any]](),
                "projects": added.map { ["id": $0, "name": $0, "repo": ["name": $0, "kind": "git"]] },
                "tasks": crew.map { ["id": $0 + "-1", "key": $0 + "-1", "projectId": $0, "kind": "work", "title": $0, "status": "active",
                                     "createdAt": 0.0, "blockedBy": [String](), "activity": "running"] },
            ]
            return try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
        }
        let cache = PhoneSceneRoster.Cache()
        func sides(_ crew: [String], revision: Int) throws -> [String: Double] {
            let roster = cache.read(board: try board(crew, seq: revision), presence: [], homeName: "Mac", inReach: true, generation: 1,
                                    revision: revision, grouping: "project", focus: nil)
            return Dictionary(uniqueKeysWithValues: roster.sides.map { ("\($0.key.dropFirst(PhoneCrewGroups.prefix.count))", $0.value) })
        }
        let before = try sides(["website", "shop", "studio", "billing"], revision: 1)
        XCTAssertEqual(before.keys.sorted(), ["billing", "shop", "studio", "website"])
        let joined = try sides(["website", "docs", "shop", "studio", "billing"], revision: 2)
        for id in before.keys { XCTAssertEqual(joined[id], before[id], "\(id) keeps its side and its place from home") }
        let docs = try XCTUnwrap(joined["docs"])
        XCTAssertGreaterThan(docs, max(before["website"] ?? 0, before["studio"] ?? 0), "Docs goes outermost on the right")
        // Shop, nearest home on the left, leaves: billing moves in, and the right holds still.
        let left = try sides(["website", "docs", "studio", "billing"], revision: 3)
        for id in ["website", "studio", "docs"] { XCTAssertEqual(left[id], joined[id], "\(id) holds still") }
        XCTAssertGreaterThan(left["billing"] ?? 0, joined["billing"] ?? 0, "Billing moves in toward home")
        XCTAssertLessThan(left["billing"] ?? 0, 0, "Billing stays on the left")
    }

    /// A picture's pixels, four bytes each, row by row from its top.
    private func pixels(_ image: CGImage) throws -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
        let context = try XCTUnwrap(CGContext(data: &bytes, width: image.width, height: image.height, bitsPerComponent: 8,
                                              bytesPerRow: image.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        return bytes
    }

    /// The captain's ask: letter icons "just smaller text to accommodate the same size icon", with "slight padding on the
    /// letter icons. Maybe just four pixels on each side." Every tile is the picture's own square, and no letter reaches
    /// the 4 points inside its 1-point border, held to a third of a point (one pixel).
    @MainActor func testLettersKeepClearOfTheirSquareTilesEdges() throws {
        let blank = try pixels(XCTUnwrap(PhoneSceneSuns.picture(letters: " ", icon: nil, scheme: .dark)))
        for letters in ["B", "AL", "WW", "SHO", "WWW", "WOLF", "WWWW"] {
            let tile = try XCTUnwrap(PhoneSceneSuns.picture(letters: letters, icon: nil, scheme: .dark))
            XCTAssertEqual(PhoneSceneSuns.points(tile), CGSize(width: 30, height: 30), letters)
            let drawn = try pixels(tile)
            let inked = Set((0..<drawn.count).filter { drawn[$0] != blank[$0] }.map { $0 / 4 % tile.width })
            XCTAssertGreaterThanOrEqual(try XCTUnwrap(inked.min()), 14, "\(letters) keeps the start clear")
            XCTAssertLessThanOrEqual(try XCTUnwrap(inked.max()), 75, "\(letters) keeps the end clear")
        }
    }

    /// The captain's ask: "Can we get project groups an icon as well?", with letters while it has none. The group's icon
    /// stands in for its letters once it is read, its letters follow its name, and Names draws neither.
    @MainActor func testAGroupWearsItsIconOrItsLetters() throws {
        let png = try XCTUnwrap(UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).image { context in
            UIColor.systemGreen.setFill(); context.fill(CGRect(x: 0, y: 0, width: 8, height: 8))
        }.pngData())
        func mark(_ name: String, icon: String? = nil, labels: PhoneProjectLabels = .icons) throws -> [UInt8]? {
            let group = ["id": "github.com/acme-labs", "name": name, "icon": icon].compactMapValues { $0 }
            let json: [String: Any] = [
                "seq": 1, "links": [[String: Any]](),
                "projects": ["website", "billing", "support"].map { id -> [String: Any] in
                    let project: [String: Any] = ["id": id, "name": id, "repo": ["name": id, "kind": "git"]]
                    return id == "website" ? project : project.merging(["organization": group]) { $1 }
                },
                "tasks": ["website", "billing", "support"].map {
                    ["id": $0 + "-1", "key": $0 + "-1", "projectId": $0, "kind": "work", "title": $0, "status": "active",
                     "createdAt": 0.0, "blockedBy": [String](), "activity": "running"]
                },
            ]
            let board = try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
            XCTAssertEqual(board.iconHashes, icon.map { [$0, $0] } ?? [], "The phone reads the group's icon")
            let roster = PhoneSceneRoster(board: board, presence: [], homeName: "Mac", inReach: true, generation: 1,
                                          grouping: "project", focus: nil)
            let suns = PhoneSceneSuns.Cache().read(roster, board: board, icons: ["logo": png], labels: labels, scale: 1,
                                                   scheme: .dark, theme: "")
            return try suns.organizations["organization:github.com/acme-labs"].map(pixels)
        }
        func letters(_ words: String) throws -> [UInt8] {
            try pixels(XCTUnwrap(PhoneSceneSuns.picture(letters: words, icon: nil, scheme: .dark)))
        }
        XCTAssertEqual(try mark("Acme Labs"), try letters("AL"))
        XCTAssertEqual(try mark("Billing and support"), try letters("BA"), "A renamed group's letters follow its name")
        XCTAssertEqual(try mark("Acme Labs", icon: "unread"), try letters("AL"), "Letters stand in until the icon is read")
        XCTAssertEqual(try mark("Acme Labs", icon: "logo"),
                       try pixels(XCTUnwrap(PhoneSceneSuns.picture(letters: "AL", icon: png, scheme: .dark))))
        XCTAssertNil(try mark("Acme Labs", icon: "logo", labels: .names), "Names draws the name")
    }

    /// The captain's ask: "the home animations to group projects by their organization". The ring an organization's projects
    /// share is the desktop's own (`organizationRing` and `onRing` in src/renderer/src/character/crew/projectSeats.ts), on
    /// the crew's tilted plane by the approved plan: "only the group rings tilt, on iPhone, iPad and Android alike".
    func testAnOrganizationsRingMatchesTheDesktops() throws {
        struct Point: Decodable { let x: Double; let y: Double; let near: Double }
        struct Ring: Decodable {
            let radii: [Double]; let ring: Double; let reach: Double; let below: Double; let angles: [Double]
            /// Where each stands once the ring has turned for `turned` seconds.
            let turned: Double; let at: [Point]
        }
        struct Readings: Decodable { let rings: [Ring] }
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "PhoneCrewGroups.generated", withExtension: "json"))
        let readings = try JSONDecoder().decode(Readings.self, from: Data(contentsOf: url))
        XCTAssertFalse(readings.rings.isEmpty)
        for desktop in readings.rings {
            let ring = PhoneCrewGroups.organizationRing(desktop.radii, scale: 1), name = "\(desktop.radii)"
            XCTAssertEqual(ring.ring, desktop.ring, accuracy: 1e-6, name)
            XCTAssertEqual(ring.reach, desktop.reach, accuracy: 1e-6, name)
            XCTAssertEqual(ring.below, desktop.below, accuracy: 1e-6, name)
            XCTAssertEqual(ring.angles.count, desktop.at.count, name)
            for (angle, drawn) in zip(ring.angles, desktop.at) {
                let at = PhoneCrewGroups.onRing(angle + PhoneCrewGroups.turn(desktop.turned), radius: ring.ring)
                XCTAssertEqual(at.point.x, drawn.x, accuracy: 1e-6, name); XCTAssertEqual(at.point.y, drawn.y, accuracy: 1e-6, name)
                XCTAssertEqual(at.near, drawn.near, accuracy: 1e-6, name)
            }
        }
    }

    /// The captain's ask: "the home animations to group projects by their organization", with the approved plan's one place
    /// for a group's projects and its rule that a project joining leaves the ones already there where they were. Two of an
    /// organization's projects stand round one center, apart from each other; a third joins them without moving another
    /// project's group to its other side; one left alone has no name.
    @MainActor func testAnOrganizationsProjectsShareOnePlace() throws {
        let cache = PhoneSceneRoster.Cache()
        func read(_ crew: [String], revision: Int, in cache: PhoneSceneRoster.Cache) throws -> PhoneSceneRoster {
            try Self.organized(crew, revision: revision, in: cache)
        }
        XCTAssertTrue(try read(["website", "billing", "shop"], revision: 1, in: cache).organizations.isEmpty, "One project alone is not a group")
        let two = try read(["website", "billing", "shop", "support"], revision: 2, in: cache)
        let group = try XCTUnwrap(two.organizations.first)
        XCTAssertEqual(two.organizations.count, 1)
        XCTAssertEqual(group.name, "Acme Labs")
        XCTAssertEqual(group.members, ["project:billing", "project:support"])
        let pair = two.computers.filter { group.members.contains($0.id) }.map { two.center($0, turned: 0) }
        XCTAssertEqual((pair[0].x + pair[1].x) / 2, group.x, accuracy: 1e-6, "They stand across the ring's middle from each other")
        XCTAssertLessThan(pair[0].y, two.height / 2, "The first project stands at the ring's top")
        XCTAssertGreaterThan(pair[1].y, two.height / 2)
        XCTAssertEqual(two.sides.count, 3, "Four busy projects take three places")

        let three = try read(["website", "billing", "shop", "support", "studio"], revision: 3, in: cache)
        XCTAssertEqual(three.organizations.first?.members, ["project:billing", "project:support", "project:studio"])
        for id in two.sides.keys {
            XCTAssertEqual(try XCTUnwrap(three.sides[id]).sign, try XCTUnwrap(two.sides[id]).sign, "\(id) keeps its side")
        }
    }

    /// The captain's ask that the projects' orbits stay "consistent with the upstream's orbit style", with the approved
    /// plan's "On the phone only the group rings tilt" and its travel: a group's projects go round its ring on the crew's
    /// tilted plane in the direction and at the speed of the desktop's, their crew with them, and a press finds a project's
    /// icon where it is drawn now. A project on its own holds its place, and with motion reduced so does the ring.
    @MainActor func testAGroupsProjectsTravelItsTiltedRing() throws {
        let roster = try Self.organized(["website", "billing", "shop", "support"], revision: 1, in: PhoneSceneRoster.Cache())
        let group = try XCTUnwrap(roster.organizations.first), motion = PhoneSceneMotion()
        let start = motion.frame(roster: roster, now: 0, settled: false)
        var frame = start
        for step in 1...(40 * 60) { frame = motion.frame(roster: roster, now: Double(step) / 60, settled: false) }
        let touches = PhoneSceneTouchView(crew: motion)
        touches.roster = roster; touches.offset = CGSize(width: 12, height: 30); touches.scale = 0.5
        let suns = touches.suns(in: frame)
        XCTAssertEqual(Set(suns.map(\.id)), ["project:website", "project:billing", "project:shop", "project:support"])
        let middle = CGPoint(x: group.x, y: roster.height / 2), lean = -0.42, flat = cos(42 * Double.pi / 180)
        /// Where a place stands round the ring, on the plane the ring lies on, degrees.
        func angle(_ at: CGPoint) -> Double {
            let x = at.x - middle.x, y = at.y - middle.y
            let u = x * cos(lean) + y * sin(lean), v = (y * cos(lean) - x * sin(lean)) / flat
            XCTAssertEqual(hypot(u, v), group.ring, accuracy: 1e-6, "On the tilted ring")
            return atan2(v, u) * 180 / .pi
        }
        for (id, before) in ["project:billing": -90.0, "project:support": 90] {
            let place = try XCTUnwrap(frame.places[id]), crew = try XCTUnwrap(frame.glyphs.first { $0.group == id })
            XCTAssertEqual(angle(try XCTUnwrap(start.places[id]).center), before, accuracy: 1e-6)
            // 40 seconds at 1.75 times a degree and a half a second is 105 degrees.
            XCTAssertEqual(remainder(angle(place.center) - before, 360), 105, accuracy: 1e-6, "\(id) has gone round with its ring")
            XCTAssertEqual(crew.center.x, place.center.x, accuracy: 1e-6); XCTAssertEqual(crew.center.y, place.center.y, accuracy: 1e-6)
            let area = try XCTUnwrap(suns.first { $0.id == id }).area
            XCTAssertEqual(area.midX, place.center.x * 0.5 + 12, accuracy: 1e-6); XCTAssertEqual(area.midY, place.center.y * 0.5 + 30, accuracy: 1e-6)
        }
        for id in ["project:website", "project:shop"] { XCTAssertEqual(frame.places[id]?.center, start.places[id]?.center, "\(id) stands alone") }
        let held = motion.frame(roster: roster, now: 60, settled: true)
        XCTAssertEqual(held.places["project:billing"]?.center, frame.places["project:billing"]?.center, "Reduced motion holds the ring")
    }

    /// The captain's ask that every ring's line look like the ring a task's parts circle on, and the approved plan's "no
    /// brightness step" in it: round a program's ring and round a group's, each stroke's light is close to the next one's,
    /// from 0.13 at the far end to 0.3 at the near one.
    @MainActor func testARingsLineBrightensWithNoStep() throws {
        let palette = CharacterPainter.Palette(.dark)
        for (name, crew) in [("program", ["website"]), ("group", ["website", "billing", "shop", "support"])] {
            let program = name == "program"
            let roster = try Self.organized(crew, program: program, revision: 1, in: PhoneSceneRoster.Cache())
            let marks = PhoneSceneMotion().frame(roster: roster, now: 0, settled: true).marks
            XCTAssertEqual(marks.count, program ? 1 : 0); XCTAssertEqual(roster.organizations.count, program ? 0 : 1)
            let batch = PenBatch()
            batch.reset(width: Int(roster.width), height: Int(roster.height), scale: 1)
            var pen = ScenePen(batch)
            PhoneCrewPainter.draw(.init(glyphs: [], marks: marks, packets: [], links: []), roster: roster, now: 0, still: true, in: &pen, palette: palette)
            let light = batch.targets[0].instances.filter { $0.kind == .segment }.map { Double($0.color0.w) }
            XCTAssertGreaterThanOrEqual(light.count, 48, name)
            XCTAssertEqual(try XCTUnwrap(light.max()), 0.3, accuracy: 0.002, name)
            XCTAssertEqual(try XCTUnwrap(light.min()), 0.13, accuracy: 0.002, name)
            for (one, next) in zip(light, light.dropFirst()) { XCTAssertEqual(one, next, accuracy: 0.0125, name) }
        }
    }

    /// A crew web behind a sun is drawn as a web, the same as one in front. Past 96 crew each crewmate is a light, a
    /// glow under its core (INF-16390's approved plan), so neither side of the sun shows a solid's wires.
    @MainActor func testACrewWebDrawsItsLightsBehindASunAsInFront() throws {
        func task(_ id: String, _ project: String, at createdAt: Double) -> [String: Any] {
            ["id": id, "key": id, "projectId": project, "kind": "work", "title": id, "status": "active",
             "createdAt": createdAt, "blockedBy": [String](), "activity": "running"]
        }
        let json: [String: Any] = [
            "seq": 1, "links": [[String: Any]](),
            "projects": [["id": "north", "name": "north-pier", "repo": ["name": "north-pier", "kind": "git"]],
                         ["id": "south", "name": "south-pier", "repo": ["name": "south-pier", "kind": "git"]]],
            "tasks": (0..<97).map { task("north-\($0)", "north", at: Double($0)) } + [task("south-crew", "south", at: 97)],
        ]
        let board = try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
        let roster = PhoneSceneRoster(board: board, presence: [], homeName: "Mac", inReach: true, generation: 1,
                                      grouping: "project", focus: nil)
        let suns = PhoneSceneSuns.Cache().read(roster, board: board, icons: [:], labels: .icons, scale: 1, scheme: .dark, theme: "")
        let scene = PhoneSceneMotion().frame(roster: roster, now: 0, settled: true)
        let web = scene.glyphs.filter { $0.group == "project:north" }
        XCTAssertEqual(web.map(\.web), Array(repeating: 1, count: 97), "Every crewmate of the project is in its web")
        let far = try XCTUnwrap(web.first { $0.depth < 0.5 }), near = try XCTUnwrap(web.last { $0.depth >= 0.5 })

        let batch = PenBatch()
        batch.reset(width: Int(roster.width), height: Int(roster.height), scale: 1)
        var pen = ScenePen(batch)
        PhoneCrewPainter.draw(.init(glyphs: [far, near], marks: [], packets: [], links: [], places: scene.places), roster: roster,
                              now: 0, still: true, in: &pen, palette: CharacterPainter.Palette(.dark), suns: suns)
        let kinds = batch.targets[0].instances.map(\.kind)
        let behind = kinds.prefix { $0 != .layer }, inFront = kinds.dropFirst(behind.count).drop { $0 == .layer }
        XCTAssertEqual(kinds.count - behind.count - inFront.count, 2, "Each project's sun is drawn between the two")
        XCTAssertEqual(Array(inFront), [.ellipse, .ellipse], "In front of the sun, a glow and its core")
        XCTAssertEqual(Array(behind), [.ellipse, .ellipse], "Behind the sun, the same glow and core")
    }

    /// Home's inspect-only crossing waits: one organization ring contains both a local and a remote blocker.
    @MainActor func testCrossingWaitsShowOnlyWhileInspectingEitherEnd() throws {
        let roster = try Self.organized(["billing", "support", "studio", "shop"], revision: 1, in: PhoneSceneRoster.Cache(),
                                        waits: ["billing": ["support-1", "shop-1", "studio-1"]], remote: "studio")
        let motion = PhoneSceneMotion()
        func frame(_ inspected: String?) -> PhoneSceneMotion.Frame {
            motion.frame(roster: roster, now: 0, settled: true, inspected: inspected)
        }
        let still = frame(nil), points = Dictionary(uniqueKeysWithValues: still.glyphs.map { ($0.task.id, $0.point) })
        func targets(_ frame: PhoneSceneMotion.Frame) -> [String] {
            frame.links.map { link in points.first { $0.value == link.1 }?.key ?? "missing" }.sorted()
        }
        let cache = CharacterPainter.Cache()
        let suns = PhoneSceneSuns.Cache().read(roster, board: nil, icons: [:], labels: .icons, scale: 1, scheme: .dark, theme: "")
        for (name, scene) in [("rest", still), ("inspected", frame("billing-1"))] {
            let renderer = ImageRenderer(content: Canvas { context, _ in
                let palette = cache.palette(context.environment)
                context.withCGContext { cg in
                    var pen = ScenePen(cg)
                    PhoneCrewPainter.draw(scene, roster: roster, now: 0, still: true, in: &pen, palette: palette, suns: suns)
                }
                var center = context; center.translateBy(x: roster.homeX - 140, y: roster.height / 2 - 140)
                CharacterPainter.draw(.still(.idle, at: 0), in: &center, size: CGSize(width: 280, height: 280), cache: cache)
            }.frame(width: roster.width, height: roster.height).background(PhoneTheme.background).environment(\.colorScheme, .dark))
            renderer.scale = 2
            let picture = XCTAttachment(image: try XCTUnwrap(renderer.uiImage))
            picture.name = "native-scene-crossing-waits-\(name)"; picture.lifetime = .keepAlways; add(picture)
        }
        XCTAssertEqual(targets(still), ["support-1"])
        XCTAssertEqual(targets(frame("billing-1")), ["shop-1", "studio-1", "support-1"])
        XCTAssertEqual(targets(frame("shop-1")), ["shop-1", "support-1"])
        XCTAssertEqual(targets(frame("studio-1")), ["studio-1", "support-1"])
        XCTAssertEqual(targets(frame(nil)), ["support-1"])
    }

    /// A board of five projects, three of them in one group, with one crewmate on each project named, every one a part
    /// of one task when `program`.
    @MainActor private static func organized(_ crew: [String], program: Bool = false, revision: Int, in cache: PhoneSceneRoster.Cache,
                                             waits: [String: [String]] = [:], remote: String? = nil) throws -> PhoneSceneRoster {
        let json: [String: Any] = [
            "seq": revision, "links": [[String: Any]](),
            "projects": ["website", "billing", "shop", "support", "studio"].map { id -> [String: Any] in
                var project: [String: Any] = ["id": id, "name": id, "repo": ["name": id, "kind": "git"]]
                if ["billing", "support", "studio"].contains(id) { project["organization"] = ["id": "github.com/acme-labs", "name": "Acme Labs"] }
                return project
            },
            "tasks": ((program ? ["plan"] : []) + crew).map { id -> [String: Any] in
                var task: [String: Any] = ["id": id + "-1", "key": id + "-1", "projectId": id == "plan" ? crew[0] : id, "kind": "work", "title": id,
                                           "status": "active", "createdAt": 0.0, "blockedBy": waits[id] ?? [], "activity": "running"]
                if id == remote { task["executionDeviceId"] = "studio" }
                if id == "plan" { task["program"] = true } else if program { task["parentId"] = "plan-1" }
                return task
            },
        ]
        let board = try JSONDecoder().decode(PhoneBoard.self, from: JSONSerialization.data(withJSONObject: json))
        let presence = remote == nil ? [] : try JSONDecoder().decode([PhoneComputerPresence].self, from: Data(#"[{"id":"studio","name":"Studio","inReach":true}]"#.utf8))
        return cache.read(board: board, presence: presence, homeName: "Mac", inReach: true, generation: 1, revision: revision,
                          grouping: "project", focus: nil)
    }
}
