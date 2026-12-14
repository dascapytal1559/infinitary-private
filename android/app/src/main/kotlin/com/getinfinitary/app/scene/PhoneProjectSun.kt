package com.getinfinitary.app.scene

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface

/**
 * The project groups' suns in one frame (docs/crew-orbits.md, "Project suns"), as the iPhone's `PhoneSceneSuns`: each
 * picture at its group's center, in scene points.
 */
class PhoneSceneSuns(val at: List<Sun>, val glow: Double) {
    data class Sun(val id: String, val center: Pt, val image: Bitmap)

    /** Each project group's picture by its group id, made on the main thread for the render thread to draw. */
    data class Pictures(val images: Map<String, Bitmap> = emptyMap(), val glow: Double = 0.1) {
        fun at(roster: PhoneSceneRoster) = PhoneSceneSuns(
            groups(roster).mapNotNull { group -> images[group.id]?.let { Sun(group.id, Pt(group.x, roster.height / 2), it) } }, glow,
        )
    }

    /** The colors a project without an icon draws its initial in, as packed ARGB. */
    data class Tile(val fill: Int, val line: Int, val letter: Int)

    /** The pictures of the last roster drawn, so a board change redraws only what changed. */
    class Cache {
        private val drawn = HashMap<String, Pair<String, Bitmap>>()

        fun read(roster: PhoneSceneRoster, projects: List<SceneBoard.Project>, icons: Map<String, ByteArray>, tile: Tile, light: Boolean): Pictures {
            val images = HashMap<String, Bitmap>()
            for (group in groups(roster)) {
                val hash = projects.firstOrNull { it.id == group.id.removePrefix(PhoneCrewGroups.PREFIX) }?.icon
                val data = hash?.let { icons[it] }
                val key = listOf(if (data == null) "initial" else hash, group.name, tile.toString()).joinToString("\n")
                val held = drawn[group.id]?.takeIf { it.first == key }
                val image = held?.second ?: picture(group.name, data, tile).also { drawn[group.id] = key to it }
                images[group.id] = image
            }
            return Pictures(images, if (light) 0.12 else 0.1)
        }
    }

    companion object {
        /** A sun's icon and its glow, in screen points. */
        const val ICON_POINTS = 30.0
        const val GLOW_POINTS = 46.0

        /** Pixels a point of a sun's picture, enough for the densest screens. */
        private const val SCALE = 4

        val NONE = PhoneSceneSuns(emptyList(), 0.1)

        /** The groups that show a sun, in the scene's order: the project groups, never the first mate's ring. */
        fun groups(roster: PhoneSceneRoster): List<PhoneSceneRoster.Computer> =
            if (roster.computers.size > 1) roster.computers.filter { it.id.startsWith(PhoneCrewGroups.PREFIX) && it.name.isNotEmpty() }
            else emptyList()

        /** The project's icon, or its initial on a quiet tile, with a 7-point corner radius. */
        fun picture(name: String, icon: ByteArray?, tile: Tile): Bitmap {
            val side = (ICON_POINTS * SCALE).toInt()
            val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            val bounds = RectF(0f, 0f, side.toFloat(), side.toFloat())
            val radius = 7f * SCALE
            val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
            val picture = icon?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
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
            paint.style = Paint.Style.FILL; paint.color = tile.letter; paint.textSize = 14f * SCALE
            paint.textAlign = Paint.Align.CENTER; paint.typeface = Typeface.create(Typeface.DEFAULT, 500, false)
            canvas.drawText(initial(name), side / 2f, side / 2f - (paint.ascent() + paint.descent()) / 2, paint)
            return bitmap
        }

        /** The letter a project without an icon shows (the desktop's `projectInitial`). */
        fun initial(name: String): String = name.trim().let { if (it.isEmpty()) "?" else String(Character.toChars(it.codePointAt(0))).uppercase() }
    }
}
