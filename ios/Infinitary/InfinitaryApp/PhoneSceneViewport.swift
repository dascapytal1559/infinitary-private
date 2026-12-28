import CoreGraphics

/// One owner for the scene's placement: roster growth preserves the viewed world point,
/// while a new connection centers home. The scroll view must not also resize-anchor its content.
struct PhoneSceneViewport: Equatable {
    let generation: Int
    let size: CGSize
    let content: CGSize
    let offset: CGSize
    let home: CGPoint
    let scale: CGFloat
    let opening: CGFloat
    let scene: CGSize
    let sceneHome: CGPoint

    init(scene: CGSize, home: CGPoint, size: CGSize, generation: Int, opening: CGFloat = 1, zoom: CGFloat? = nil) {
        self.scene = scene; sceneHome = home
        self.opening = opening
        self.scale = zoom ?? opening
        let scene = CGSize(width: scene.width * self.scale, height: scene.height * self.scale)
        let home = CGPoint(x: home.x * self.scale, y: home.y * self.scale)
        self.generation = generation; self.size = size
        // Even a wide viewport can center home without asking for a negative scroll offset.
        let margin = self.scale >= opening ? max(0, size.width / 2 - home.x) : 0
        content = CGSize(width: max(scene.width + margin * 2, size.width), height: max(scene.height, size.height))
        offset = CGSize(width: (content.width - scene.width) / 2, height: (content.height - scene.height) / 2)
        self.home = CGPoint(x: home.x + offset.width, y: home.y + offset.height)
    }

    var centered: CGPoint { clamped(CGPoint(x: home.x - size.width / 2, y: home.y - size.height / 2)) }

    /// Where the scroller goes for `point`, read in `read`: the same place around home, or home centered before any reading.
    func placing(_ point: CGPoint, readIn read: Self?) -> CGPoint { read.map { preserving(point, from: $0) } ?? centered }

    func preserving(_ point: CGPoint, from previous: Self) -> CGPoint {
        guard generation == previous.generation else { return centered }
        let from = CGPoint(x: previous.size.width / 2, y: previous.size.height / 2)
        let to = CGPoint(x: size.width / 2, y: size.height / 2)
        return placing(point, from: previous, at: from, to: to)
    }

    private static func fittedScale(scene: CGSize, size: CGSize) -> CGFloat {
        // A stage in its first layout can briefly have no size; it cannot anchor a pinch yet.
        guard size.width > 0, size.height > 0 else { return 1 }
        return min(1, size.width / max(1, scene.width), size.height / max(1, scene.height))
    }

    var reset: Self { Self(scene: scene, home: sceneHome, size: size, generation: generation, opening: opening) }

    func zooming(_ magnification: CGFloat, point: CGPoint, at anchor: CGPoint) -> (Self, CGPoint) {
        // Fit limits the gesture, not a restored zoom. A smaller crew can already fit at a larger scale.
        let floor = min(opening, scale, Self.fittedScale(scene: scene, size: size))
        let next = Self(scene: scene, home: sceneHome, size: size, generation: generation, opening: opening,
                        zoom: min(1, max(floor, scale * magnification)))
        return (next, next.placing(point, from: self, at: anchor, to: anchor))
    }

    private func placing(_ point: CGPoint, from previous: Self, at anchor: CGPoint, to target: CGPoint) -> CGPoint {
        let ratio = scale / previous.scale
        let x = home.x + (point.x + anchor.x - previous.home.x) * ratio - target.x
        let y = home.y + (point.y + anchor.y - previous.home.y) * ratio - target.y
        return clamped(CGPoint(x: x, y: y))
    }

    func clamped(_ point: CGPoint) -> CGPoint {
        CGPoint(x: min(max(0, content.width - size.width), max(0, point.x)),
                y: min(max(0, content.height - size.height), max(0, point.y)))
    }
}
