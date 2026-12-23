package ai.nayra.app

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.provider.CalendarContract
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

internal object IrisLocationHelper {
    @Suppress("MissingPermission")
    fun lastKnownLocation(context: Context, preferPrecise: Boolean = false): Location? {
        if (!IrisPermissionChecks.has(context, Manifest.permission.ACCESS_COARSE_LOCATION) &&
            !IrisPermissionChecks.has(context, Manifest.permission.ACCESS_FINE_LOCATION)
        ) return null
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
        return try {
            val enabledProviders = manager.getProviders(true)
            val preferred = if (preferPrecise) {
                listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            } else {
                listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
            }
            val now = System.currentTimeMillis()
            val minimumFreshTime = now - TimeUnit.MINUTES.toMillis(15)
            (preferred + enabledProviders.filterNot { it in preferred })
                .asSequence()
                .filter { it in enabledProviders }
                .mapNotNull { provider -> runCatching { manager.getLastKnownLocation(provider) }.getOrNull() }
                .filter { it.time in minimumFreshTime..now }
                .sortedWith(
                    compareBy<Location> { location -> if (location.provider == preferred.first()) 0 else 1 }
                        .thenByDescending { location -> location.time }
                        .thenBy { location -> location.accuracy },
                )
                .firstOrNull()
        } catch (_: SecurityException) {
            null
        } catch (_: Exception) {
            null
        }
    }
}

internal object IrisCalendarHelper {
    fun readUpcoming(context: Context, limit: Int = 12): JSONArray {
        val now = System.currentTimeMillis()
        val end = now + TimeUnit.DAYS.toMillis(7)
        val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also { builder ->
            ContentUris.appendId(builder, now)
            ContentUris.appendId(builder, end)
        }.build()
        val projection = arrayOf(
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Events.ALL_DAY,
            CalendarContract.Events.EVENT_LOCATION,
        )
        val events = JSONArray()
        context.contentResolver.query(
            uri,
            projection,
            null,
            null,
            "${CalendarContract.Instances.BEGIN} ASC",
        )?.use { cursor ->
            val titleIndex = cursor.getColumnIndex(CalendarContract.Instances.TITLE)
            val beginIndex = cursor.getColumnIndex(CalendarContract.Instances.BEGIN)
            val endIndex = cursor.getColumnIndex(CalendarContract.Instances.END)
            val allDayIndex = cursor.getColumnIndex(CalendarContract.Events.ALL_DAY)
            val locationIndex = cursor.getColumnIndex(CalendarContract.Events.EVENT_LOCATION)
            var count = 0
            while (cursor.moveToNext() && count < limit.coerceIn(1, 30)) {
                events.put(JSONObject().apply {
                    put("title", if (titleIndex >= 0) cursor.getString(titleIndex).orEmpty() else "")
                    put("begin", if (beginIndex >= 0) cursor.getLong(beginIndex) else 0L)
                    put("end", if (endIndex >= 0) cursor.getLong(endIndex) else 0L)
                    put("allDay", allDayIndex >= 0 && cursor.getInt(allDayIndex) != 0)
                    put("location", if (locationIndex >= 0) cursor.getString(locationIndex).orEmpty() else "")
                })
                count++
            }
        }
        return events
    }
}

/** APK metadata inspection only; the temporary copy is deleted immediately after parsing. */
internal object IrisManifestAnalyzer {
    private const val MAX_APK_BYTES = 160L * 1024L * 1024L

    fun analyze(context: Context, uri: Uri, requestedMode: String): JSONObject {
        val mode = requestedMode.trim().lowercase().takeIf { it in setOf("summary", "components", "permissions", "full") }
            ?: "summary"
        if (uri.scheme != "content") {
            return JSONObject().put("ok", false).put("error", "Choose an APK using Android's document picker.")
        }
        var tempFile: File? = null
        return try {
            val file = File.createTempFile("iris_manifest_", ".apk", context.cacheDir)
            tempFile = file
            val input = context.contentResolver.openInputStream(uri)
                ?: return JSONObject().put("ok", false).put("error", "Could not read the selected APK.")
            input.use { source ->
                FileOutputStream(file).use { target ->
                    val buffer = ByteArray(32 * 1024)
                    var total = 0L
                    while (true) {
                        val read = source.read(buffer)
                        if (read < 0) break
                        total += read
                        if (total > MAX_APK_BYTES) return JSONObject().put("ok", false).put("error", "APK exceeds the 160 MB analysis limit.")
                        target.write(buffer, 0, read)
                    }
                }
            }
            val flags = PackageManager.GET_ACTIVITIES or
                PackageManager.GET_SERVICES or
                PackageManager.GET_RECEIVERS or
                PackageManager.GET_PROVIDERS or
                PackageManager.GET_PERMISSIONS or
                PackageManager.GET_META_DATA
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageArchiveInfo(file.absolutePath, PackageManager.PackageInfoFlags.of(flags.toLong()))
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageArchiveInfo(file.absolutePath, flags)
            } ?: return JSONObject().put("ok", false).put("error", "Android could not parse this APK manifest.")

            val application = info.applicationInfo
            JSONObject().apply {
                put("ok", true)
                put("mode", mode)
                put("packageName", info.packageName.orEmpty())
                put("versionName", info.versionName.orEmpty())
                put("versionCode", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode)
                put("targetSdk", application?.targetSdkVersion ?: 0)
                put("minSdk", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) application?.minSdkVersion ?: 0 else 0)
                if (mode == "components" || mode == "full") {
                    put("activities", names(info.activities?.map { it.name }))
                    put("services", names(info.services?.map { it.name }))
                    put("receivers", names(info.receivers?.map { it.name }))
                    put("providers", names(info.providers?.map { it.name }))
                }
                if (mode == "permissions" || mode == "full") {
                    put("requestedPermissions", names(info.requestedPermissions?.toList()))
                }
            }
        } catch (_: SecurityException) {
            JSONObject().put("ok", false).put("error", "Permission to read the selected APK was not granted.")
        } catch (_: Exception) {
            JSONObject().put("ok", false).put("error", "Manifest analysis failed for the selected APK.")
        } finally {
            runCatching { tempFile?.delete() }
        }
    }

    private fun names(values: List<String?>?): JSONArray = JSONArray().apply {
        values.orEmpty().filterNotNull().map { it.take(240) }.take(500).forEach { put(it) }
    }
}
