package com.pcmaster.simulator

import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.RandomAccessFile

/**
 * GHARB storage foundation.
 *
 * This plugin only manages private raw disk-image containers and reports host
 * capabilities. It does NOT emulate a CPU, provide UEFI/devices, or boot Windows.
 */
@CapacitorPlugin(name = "GharbVm")
class GharbVmPlugin : Plugin() {

    private fun diskDirectory(): File = File(context.filesDir, "gharb/disks")

    private fun safeDiskId(raw: String): String {
        return raw.trim()
            .lowercase()
            .replace(Regex("[^a-z0-9_-]"), "-")
            .trim('-', '_')
            .take(36)
    }

    private fun diskJson(file: File): JSObject {
        return JSObject().apply {
            put("id", file.name.removeSuffix(".img"))
            put("name", file.name)
            put("sizeBytes", file.length())
            put("modifiedAt", file.lastModified())
            put("format", "raw")
        }
    }

    @PluginMethod
    fun getHostInfo(call: PluginCall) {
        val base = context.filesDir
        val abis = Build.SUPPORTED_ABIS?.toList() ?: emptyList()
        val kvmDevice = File("/dev/kvm")
        val abiArray = JSArray()
        abis.forEach { abiArray.put(it) }
        call.resolve(JSObject().apply {
            put("androidApi", Build.VERSION.SDK_INT)
            put("manufacturer", Build.MANUFACTURER ?: "unknown")
            put("model", Build.MODEL ?: "unknown")
            put("supportedAbis", abiArray)
            put("primaryAbi", abis.firstOrNull() ?: "unknown")
            put("supportsArm64", abis.contains("arm64-v8a"))
            put("kvmDevicePresent", kvmDevice.exists())
            put("kvmReadable", kvmDevice.canRead())
            put("kvmWritable", kvmDevice.canWrite())
            put("availableBytes", base.usableSpace)
            put("totalBytes", base.totalSpace)
            // Intentionally false until a real guest CPU + machine model exists.
            put("engineReady", false)
        })
    }

    @PluginMethod
    fun listDiskImages(call: PluginCall) {
        val directory = diskDirectory()
        val items = JSArray()
        val files = directory.listFiles()
            ?.filter { it.isFile && it.extension.equals("img", ignoreCase = true) }
            ?.sortedByDescending { it.lastModified() }
            ?: emptyList()

        files.forEach { items.put(diskJson(it)) }
        call.resolve(JSObject().apply {
            put("disks", items)
            put("availableBytes", context.filesDir.usableSpace)
        })
    }

    @PluginMethod
    fun createDiskImage(call: PluginCall) {
        val sizeGiB = call.getInt("sizeGiB") ?: 32
        if (sizeGiB !in listOf(32, 64)) {
            call.reject("GHARB disk size must be 32 or 64 GiB.")
            return
        }

        val id = safeDiskId(call.getString("name") ?: "windows")
        if (id.isBlank()) {
            call.reject("A valid disk name is required.")
            return
        }

        val sizeBytes = sizeGiB.toLong() * 1024L * 1024L * 1024L
        val safetyReserve = 2L * 1024L * 1024L * 1024L
        val available = context.filesDir.usableSpace
        if (available < sizeBytes + safetyReserve) {
            call.reject("Not enough free internal storage for this disk image.")
            return
        }

        val directory = diskDirectory()
        if (!directory.exists() && !directory.mkdirs()) {
            call.reject("Unable to create GHARB storage directory.")
            return
        }

        val destination = File(directory, "$id.img")
        if (destination.exists()) {
            call.reject("A GHARB disk with this name already exists.")
            return
        }

        val temporary = File(directory, ".$id-${System.currentTimeMillis()}.tmp")
        try {
            // setLength creates an empty raw container; the guest engine must
            // later provide block I/O before an OS installer can use it.
            RandomAccessFile(temporary, "rw").use { disk ->
                disk.setLength(sizeBytes)
                disk.fd.sync()
            }
            if (!temporary.renameTo(destination)) {
                throw IllegalStateException("Unable to finalize GHARB disk image.")
            }
            call.resolve(JSObject().apply {
                put("disk", diskJson(destination))
                put("availableBytes", context.filesDir.usableSpace)
            })
        } catch (error: Exception) {
            temporary.delete()
            destination.delete()
            call.reject("Unable to create GHARB disk image: ${error.message}")
        }
    }

    @PluginMethod
    fun deleteDiskImage(call: PluginCall) {
        val id = safeDiskId(call.getString("id") ?: "")
        if (id.isBlank()) {
            call.reject("A valid disk id is required.")
            return
        }

        val directory = diskDirectory().canonicalFile
        val target = File(directory, "$id.img").canonicalFile
        if (target.parentFile != directory || !target.name.endsWith(".img")) {
            call.reject("Invalid GHARB disk path.")
            return
        }
        if (!target.exists()) {
            call.reject("GHARB disk was not found.")
            return
        }
        if (!target.delete()) {
            call.reject("Unable to delete GHARB disk image.")
            return
        }
        call.resolve(JSObject().apply { put("deleted", true) })
    }
}
