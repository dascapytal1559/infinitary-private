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

    /** Each project group's picture by its group id, made on the main thread for the render thread to draw. */
    data class Pictures(val images: Map<String, Bitmap> = emptyMap(), val glow: Double = 0.1) {
        fun at(roster: PhoneSceneRoster) = PhoneSceneSuns(
            groups(roster).mapNotNull { group -> images[group.id]?.let { Sun(group.id, roster.center(group), it) } }, glow,
        )
    }

    /** The colors a project without an icon draws its initial in, as packed ARGB. */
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
            val images = HashMap<String, Bitmap>()
            for (group in groups(roster)) {
                val project = projects.firstOrNull { it.id == group.id.removePrefix(PhoneCrewGroups.PREFIX) }
                val hash = project?.icon
                val data = hash?.let { icons[it] }
                val room = nameRoom(group, roster, scale)
                val mark = if (names != null) "name $room $names" else if (data == null) "initial ${project?.key}" else hash
                val key = listOf(mark, group.name, tile.toString()).joinToString("\n")
                val held = drawn[group.id]?.takeIf { it.first == key }
                val image = held?.second
                    ?: (if (names != null) namePicture(group.name, room, names) else picture(group.name, project?.key, data, tile))
                        .also { drawn[group.id] = key to it }
                images[group.id] = image
            }
            return Pictures(images, if (light) 0.12 else 0.1)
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
         * their centers never cover each other. 8 points keep them apart, and a touch target's 44 stay.
         */
        fun nameRoom(group: PhoneSceneRoster.Computer, roster: PhoneSceneRoster, scale: Double): Int {
            val nearest = roster.computers.filter { it.id != group.id && abs(it.y - group.y) * scale < ICON_POINTS }
                .minOfOrNull { abs(it.x - group.x) }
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

        /**
         * The project's icon, or its key (else its initial) on a quiet tile, with a 7-point corner radius. The tile
         * widens past 30 points to hold a key of up to four letters at 14 points, 6 points each side, as the desktop's
         * `ProjectIcon` does.
         */
        fun picture(name: String, key: String?, icon: ByteArray?, tile: Tile): Bitmap {
            val side = (ICON_POINTS * SCALE).toInt()
            val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
            paint.textSize = 14f * SCALE; paint.typeface = Typeface.create(Typeface.DEFAULT, 500, false)
            val letters = key ?: initial(name)
            val picture = icon?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
            val wide = if (picture != null) side else maxOf(side, ceil(paint.measureText(letters) + 12f * SCALE).toInt())
            val bitmap = Bitmap.createBitmap(wide, side, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            val bounds = RectF(0f, 0f, wide.toFloat(), side.toFloat())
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
            canvas.drawRoundRect(RectF(half, half, wide - half, side - half), radius - half, radius - half, paint)
            paint.style = Paint.Style.FILL; paint.color = tile.letter; paint.textAlign = Paint.Align.CENTER
            canvas.drawText(letters, wide / 2f, side / 2f - (paint.ascent() + paint.descent()) / 2, paint)
            return bitmap
        }

        /** The letter a project without an icon or a key shows (the desktop's `projectInitial`). */
        fun initial(name: String): String = name.trim().let { if (it.isEmpty()) "?" else String(Character.toChars(it.codePointAt(0))).uppercase() }
    }
}
