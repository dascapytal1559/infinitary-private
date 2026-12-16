package com.getinfinitary.kit

/**
 * Project labels on this phone, as the iPhone's `PhoneProjectLabels`: what marks a project's group on Home, its icon (the
 * default) or its name. Saved on the phone and never sent to the computer.
 */
enum class PhoneProjectLabels(val raw: String) {
    Icons("icons"), Names("names");

    fun save(saved: PhoneSaved) = saved.write(KEY, raw)

    companion object {
        private const val KEY = "phone-project-labels"
        fun saved(saved: PhoneSaved): PhoneProjectLabels = entries.firstOrNull { it.raw == saved.read(KEY) } ?: Icons
    }
}
