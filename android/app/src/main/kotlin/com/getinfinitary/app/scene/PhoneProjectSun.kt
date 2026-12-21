package com.getinfinitary.app.scene

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.text.TextPaint
import android.text.TextUtils
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * The project groups' suns in one frame (docs/crew-orbits.md, "Project suns"), as the iPhone's `PhoneSceneSuns`: each
 * picture at its group's center, in scene points.
 */
class PhoneSceneSuns(val at: List<Sun>, val glow: Double) {
    data class Sun(val id: String, val center: Pt, val image: Bitmap)

    /**
     * Each project group's picture by its group id, made on the main thread for the render thread to draw, and each
     * organization's icon or letters by its id, which its press draws in the middle of its ring; empty on Names.
     */
    data class Pictures(
        val images: Map<String, Bitmap> = emptyMap(), val glow: Double = 0.1, val organizations: Map<String, Bitmap> = emptyMap(),
    ) {
        /** The suns where `frame` drew their groups, from the farthest on its ring to the nearest. */
        fun at(roster: PhoneSceneRoster, frame: PhoneSceneMotion.Frame) = PhoneSceneSuns(
            groups(roster).mapNotNull { group -> frame.places[group.id]?.let { group.id to it } }.sortedBy { it.second.near }
                .mapNotNull { (id, place) -> images[id]?.let { Sun(id, place.center, it) } },
            glow,
        )
    }

    /** The colors a mark without an icon draws its letters in, as packed ARGB. */
    data class Tile(val fill: Int, val line: Int, val letter: Int)

    /** What Names draws a project's name with: its color and Space Grotesk. */
    data class Names(val color: Int, val face: Typeface)

    /** The pictures of the last roster drawn, so a board change redraws only what changed. */
    class Cache {
        private val drawn = HashMap<String, Pair<String, Bitmap>>()

        fun read(
            roster: PhoneSceneRoster, projects: List<SceneBoard.Project>, icons: Map<String, ByteArray>, tile: Tile, light: Boolean,
            names: Names? = null, scale: Double = 1.0,
        ): Pictures {
            fun kept(id: String, vararg mark: String, draw: () -> Bitmap): Bitmap {
                val key = (mark.toList() + tile.toString()).joinToString("\n")
                return drawn[id]?.takeIf { it.first == key }?.second ?: draw().also { drawn[id] = key to it }
            }
            fun tiled(id: String, letters: String, hash: String?): Bitmap {
                val data = hash?.let { icons[it] }
                return if (data == null) kept(id, "letters", letters) { picture(letters, null, tile) }
                else kept(id, "icon", hash.orEmpty()) { picture(letters, data, tile) }
            }
            val images = HashMap<String, Bitmap>()
            for (group in groups(roster)) {
                val room = nameRoom(group, roster, scale)
                val project = projects.firstOrNull { it.id == group.id.removePrefix(PhoneCrewGroups.PREFIX) }
                images[group.id] =
                    if (names != null) kept(group.id, "name $room $names", group.name) { namePicture(group.name, room, names) }
                    else tiled(group.id, project?.key ?: initial(group.name), project?.icon)
            }
            val organizations = if (names != null) emptyMap() else roster.organizations.associate { organization ->
                val group = projects.firstNotNullOfOrNull { project ->
                    project.organization?.takeIf { PhoneCrewGroups.ORGANIZATION_PREFIX + it.id == organization.id }
                }
                organization.id to tiled(organization.id, initials(organization.name), group?.icon)
            }
            return Pictures(images, if (light) 0.12 else 0.1, organizations)
        }
    }

    companion object {
        /** A sun's icon and its glow, in screen points. */
        const val ICON_POINTS = 30.0
        const val GLOW_POINTS = 46.0

        /** The widest a name is drawn, in screen points. */
        const val NAME_POINTS = 150.0

        /** A picture's size in screen points. */
        fun width(image: Bitmap): Double = image.width.toDouble() / SCALE
        fun height(image: Bitmap): Double = image.height.toDouble() / SCALE

        /**
         * The widest a group's name may be drawn, in screen points: two names on one line held to the distance between
         * their centers never cover each other, wherever their rings have turned them. 8 points keep them apart, and a
         * touch target's 44 stay.
         */
        fun nameRoom(group: PhoneSceneRoster.Computer, roster: PhoneSceneRoster, scale: Double): Int {
            val others = roster.computers.filter { it.id != group.id }
            // Every ring turns alike, so one turn of it holds every place two groups take beside each other.
            val turn = 360 / CharacterCatalog.shared.ring["groupDegS"]!!; val moments = if (roster.organizations.isEmpty()) 1 else 72
            val nearest = (0 until moments).flatMap { i ->
                val turned = turn * i / moments; val at = roster.center(group, turned)
                others.map { roster.center(it, turned) }.filter { abs(it.y - at.y) * scale < ICON_POINTS }.map { abs(it.x - at.x) }
            }.minOrNull()
            val room = nearest?.let { it * scale - 8 } ?: NAME_POINTS
            return room.coerceIn(44.0, NAME_POINTS).roundToInt()
        }

        /** The project's name on one line at 14 points medium, cut with an ellipsis at `room` points. */
        fun namePicture(name: String, room: Int, names: Names): Bitmap {
            val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = names.color; typeface = names.face; textSize = 14f * SCALE; textAlign = Paint.Align.CENTER
                fontVariationSettings = "'wght' 500"
            }
            val line = TextUtils.ellipsize(name, paint, (room * SCALE).toFloat(), TextUtils.TruncateAt.END).toString()
            val wide = ceil(paint.measureText(line).toDouble()).toInt().coerceIn(1, room * SCALE)
            val tall = (ICON_POINTS * SCALE).toInt()
            val bitmap = Bitmap.createBitmap(wide, tall, Bitmap.Config.ARGB_8888)
            Canvas(bitmap).drawText(line, wide / 2f, tall / 2f - (paint.ascent() + paint.descent()) / 2, paint)
            return bitmap
        }

        /** Pixels a point of a sun's picture, enough for the densest screens. */
        private const val SCALE = 4

        val NONE = PhoneSceneSuns(emptyList(), 0.1)

        /** The groups that show a sun, in the scene's order: the project groups, never the first mate's ring. */
        fun groups(roster: PhoneSceneRoster): List<PhoneSceneRoster.Computer> =
            if (roster.computers.size > 1) roster.computers.filter { it.id.startsWith(PhoneCrewGroups.PREFIX) && it.name.isNotEmpty() }
            else emptyList()

        /** An icon, or its letters on a quiet tile, 30 points square with a 7-point corner radius. */
        fun picture(letters: String, icon: ByteArray?, tile: Tile): Bitmap {
            val side = (ICON_POINTS * SCALE).toInt()
            val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
            val picture = icon?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
            val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            val bounds = RectF(0f, 0f, side.toFloat(), side.toFloat())
            val radius = 7f * SCALE
            if (picture != null) {
                canvas.clipPath(android.graphics.Path().apply { addRoundRect(bounds, radius, radius, android.graphics.Path.Direction.CW) })
                canvas.drawBitmap(picture, null, bounds, paint)
                return bitmap
            }
            paint.color = tile.fill
            canvas.drawRoundRect(bounds, radius, radius, paint)
            paint.color = tile.line; paint.style = Paint.Style.STROKE; paint.strokeWidth = SCALE.toFloat()
            val half = SCALE / 2f
            canvas.drawRoundRect(RectF(half, half, side - half, side - half), radius - half, radius - half, paint)
            paint.style = Paint.Style.FILL; paint.color = tile.letter; paint.textAlign = Paint.Align.CENTER
            fit(letters, paint)
            canvas.drawText(letters, side / 2f, side / 2f - (paint.ascent() + paint.descent()) / 2, paint)
            return bitmap
        }

        /**
         * Sizes a tile's letters as the desktop's `ProjectIcon` fits them in its square: fewer are larger, four stand
         * closer together, and a wide set shrinks to keep 4 points clear inside the 1-point border on each side.
         */
        private fun fit(letters: String, paint: Paint) {
            val count = letters.codePointCount(0, letters.length)
            paint.typeface = Typeface.create(Typeface.DEFAULT, 500, false)
            paint.textSize = (if (count < 3) 14f else if (count == 3) 11f else 8.5f) * SCALE
            if (count > 3) paint.letterSpacing = -0.06f
            val room = (ICON_POINTS.toFloat() - 10) * SCALE
            val width = paint.measureText(letters)
            if (width > room) paint.textSize *= room / width
        }

        /** The letters a project group without an icon shows: its first two words' first letters (the desktop's `groupInitials`). */
        fun initials(name: String): String = name.trim().split(Regex("\\s+")).take(2).joinToString("", transform = ::initial)

        /** The letter a project without an icon or a key shows (the desktop's `projectInitial`). */
        fun initial(name: String): String = name.trim().let { if (it.isEmpty()) "?" else String(Character.toChars(it.codePointAt(0))).uppercase() }
    }
}
