package com.pcmaster.simulator

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.RandomAccessFile
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.ServerSocket
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/**
 * GHARB Android virtual PC host.
 *
 * Manages internal/external disk images, persistent ISO access, RAM/CPU settings, QEMU runtime preparation,
 * native guest process lifecycle and the local VNC console endpoint. Actual
 * Windows installation and post-install guest boot still require on-device validation.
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
            // True only after QEMU version, PC/TCG/VGA, inherited-fd and El Torito CD boot smoke tests pass.
            put("engineReady", isQemuEngineReady())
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

    private fun externalDrivePreferences() =
        context.getSharedPreferences("gharb_vm_storage", Context.MODE_PRIVATE)

    private fun externalDriveDisplayName(uri: Uri): String {
        return try {
            context.contentResolver.query(
                uri,
                arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }?.takeIf { it.isNotBlank() }
                ?: DocumentsContract.getTreeDocumentId(uri).substringAfter(':', "USB storage")
        } catch (_: Exception) {
            "USB / external storage"
        }
    }

    @PluginMethod
    fun chooseExternalDrive(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
        }
        startActivityForResult(call, intent, "onExternalDrivePicked")
    }

    @ActivityCallback
    private fun onExternalDrivePicked(call: PluginCall?, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call?.resolve(JSObject().apply { put("selected", false) })
            return
        }

        val requestedFlags = result.data?.flags ?: 0
        val persistableFlags = requestedFlags and
            (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        try {
            context.contentResolver.takePersistableUriPermission(uri, persistableFlags)
        } catch (error: Exception) {
            call?.reject("Android could not keep access to this USB folder: ${error.message}")
            return
        }

        val canWrite = context.contentResolver.persistedUriPermissions.any {
            it.uri == uri && it.isWritePermission
        }
        if (!canWrite) {
            call?.reject("The selected storage did not grant write access. Select the USB drive folder again.")
            return
        }

        val displayName = externalDriveDisplayName(uri)
        externalDrivePreferences().edit()
            .putString("tree_uri", uri.toString())
            .putString("display_name", displayName)
            .apply()

        call?.resolve(JSObject().apply {
            put("selected", true)
            put("displayName", displayName)
            put("writable", true)
            put("treeId", try { DocumentsContract.getTreeDocumentId(uri) } catch (_: Exception) { "" })
        })
    }

    @PluginMethod
    fun getExternalDriveStatus(call: PluginCall) {
        val prefs = externalDrivePreferences()
        val rawUri = prefs.getString("tree_uri", null)
        val uri = try { rawUri?.let { Uri.parse(it) } } catch (_: Exception) { null }
        val permission = uri?.let { selected ->
            context.contentResolver.persistedUriPermissions.firstOrNull { it.uri == selected }
        }
        call.resolve(JSObject().apply {
            put("selected", uri != null && permission != null)
            put("displayName", prefs.getString("display_name", "") ?: "")
            put("writable", permission?.isWritePermission == true)
            put("readable", permission?.isReadPermission == true)
            put("treeId", try { uri?.let { DocumentsContract.getTreeDocumentId(it) } ?: "" } catch (_: Exception) { "" })
        })
    }

    @PluginMethod
    fun forgetExternalDrive(call: PluginCall) {
        val prefs = externalDrivePreferences()
        val rawUri = prefs.getString("tree_uri", null)
        try {
            rawUri?.let { Uri.parse(it) }?.let { uri ->
                val permission = context.contentResolver.persistedUriPermissions.firstOrNull { it.uri == uri }
                if (permission != null) {
                    var flags = 0
                    if (permission.isReadPermission) flags = flags or Intent.FLAG_GRANT_READ_URI_PERMISSION
                    if (permission.isWritePermission) flags = flags or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    context.contentResolver.releasePersistableUriPermission(uri, flags)
                }
            }
        } catch (_: Exception) {
            // Clear the saved selection even if Android has already revoked the grant.
        }
        prefs.edit().remove("tree_uri").remove("display_name").apply()
        call.resolve(JSObject().apply { put("forgotten", true) })
    }


    private fun externalDiskJson(
        uri: Uri,
        displayName: String,
        sizeBytes: Long,
        randomAccess: Boolean,
        ownedByGharb: Boolean = false
    ): JSObject = JSObject().apply {
        put("uri", uri.toString())
        put("name", displayName)
        put("sizeBytes", sizeBytes)
        put("format", "raw")
        put("location", "external")
        put("randomAccess", randomAccess)
        put("ownedByGharb", ownedByGharb)
    }

    private fun queryDocumentName(uri: Uri): String {
        return context.contentResolver.query(
            uri,
            arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME),
            null, null, null
        )?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        } ?: "GHARB-Windows.img"
    }

    @PluginMethod
    fun createExternalDiskImage(call: PluginCall) {
        val sizeGiB = call.getInt("sizeGiB") ?: 32
        if (sizeGiB !in listOf(32, 64)) {
            call.reject("GHARB external disk size must be 32 or 64 GiB.")
            return
        }
        val prefs = externalDrivePreferences()
        val rawTree = prefs.getString("tree_uri", null)
        val treeUri = try { rawTree?.let { Uri.parse(it) } } catch (_: Exception) { null }
        val permission = treeUri?.let { selected ->
            context.contentResolver.persistedUriPermissions.firstOrNull { it.uri == selected }
        }
        if (treeUri == null || permission?.isWritePermission != true) {
            call.reject("Select a writable USB / SSD folder first.")
            return
        }

        if (!prefs.getString("external_disk_uri", null).isNullOrBlank()) {
            call.reject("يوجد قرص خارجي مرتبط بالفعل. ألغِ ربطه أولاً دون حذفه قبل إنشاء قرص جديد.")
            return
        }

        val fileName = "GHARB-Windows-${sizeGiB}GB.img"
        var diskUri: Uri? = null
        try {
            val rootDocumentUri = DocumentsContract.buildDocumentUriUsingTree(
                treeUri,
                DocumentsContract.getTreeDocumentId(treeUri)
            )
            diskUri = DocumentsContract.createDocument(
                context.contentResolver,
                rootDocumentUri,
                "application/octet-stream",
                fileName
            ) ?: throw IllegalStateException("The USB provider could not create a disk file.")
            val descriptor = context.contentResolver.openFileDescriptor(diskUri, "rw")
                ?: throw IllegalStateException("The USB provider did not open the disk for writing.")
            descriptor.use { pfd ->
                val bytes = sizeGiB.toLong() * 1024L * 1024L * 1024L
                android.system.Os.ftruncate(pfd.fileDescriptor, bytes)
                val actualLength = android.system.Os.lseek(
                    pfd.fileDescriptor, 0L, android.system.OsConstants.SEEK_END
                )
                if (actualLength != bytes) {
                    throw IllegalStateException("The USB provider did not create the requested disk length.")
                }
                android.system.Os.lseek(pfd.fileDescriptor, 0L, android.system.OsConstants.SEEK_SET)
                android.system.Os.fsync(pfd.fileDescriptor)
            }
            val resultUri = diskUri
            val resultName = queryDocumentName(resultUri)
            prefs.edit()
                .putString("external_disk_uri", resultUri.toString())
                .putString("external_disk_name", resultName)
                .putLong("external_disk_size", sizeGiB.toLong() * 1024L * 1024L * 1024L)
                .putBoolean("external_disk_owned", true)
                .apply()
            call.resolve(JSObject().apply {
                put("disk", externalDiskJson(resultUri, resultName, sizeGiB.toLong() * 1024L * 1024L * 1024L, true, true))
                put("created", true)
            })
        } catch (error: Exception) {
            try { diskUri?.let { DocumentsContract.deleteDocument(context.contentResolver, it) } } catch (_: Exception) {}
            call.reject("Could not create a ${sizeGiB} GiB file on this USB / SSD. Use exFAT or a filesystem supporting files larger than 4 GiB. Details: ${error.message}")
        }
    }



    @PluginMethod
    fun chooseExternalDiskImage(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(
                "application/octet-stream",
                "application/x-raw-disk-image"
            ))
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
        }
        startActivityForResult(call, intent, "onExternalDiskPicked")
    }

    @ActivityCallback
    private fun onExternalDiskPicked(call: PluginCall?, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call?.resolve(JSObject().apply { put("selected", false) })
            return
        }

        val name = queryDocumentName(uri)
        if (!name.lowercase().endsWith(".img")) {
            call?.reject("اختر ملف قرص RAW موجوداً بامتداد .img.")
            return
        }

        val grantedFlags = (result.data?.flags ?: 0) and
            (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        if ((grantedFlags and Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0 ||
            (grantedFlags and Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) {
            call?.reject("لم يمنح Android صلاحية القراءة والكتابة للقرص المحدد. اختر الملف من منتقي المستندات.")
            return
        }

        val minimumDiskBytes = 32L * 1024L * 1024L * 1024L
        try {
            val actualSize = context.contentResolver.openFileDescriptor(uri, "rw")?.use { descriptor ->
                val length = android.system.Os.lseek(
                    descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_END
                )
                android.system.Os.lseek(
                    descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_SET
                )
                length
            } ?: throw IllegalStateException("Android could not open the selected image for reading and writing.")

            if (actualSize < minimumDiskBytes) {
                throw IllegalArgumentException("The selected disk image is smaller than 32 GiB.")
            }

            context.contentResolver.takePersistableUriPermission(uri, grantedFlags)
            externalDrivePreferences().edit()
                .putString("external_disk_uri", uri.toString())
                .putString("external_disk_name", name)
                .putLong("external_disk_size", actualSize)
                .putBoolean("external_disk_owned", false)
                .apply()

            call?.resolve(JSObject().apply {
                put("selected", true)
                put("disk", externalDiskJson(uri, name, actualSize, true, false))
                put("message", "تم ربط ملف القرص الموجود دون نسخه أو تهيئته.")
            })
        } catch (error: Exception) {
            call?.reject("تعذّر ربط ملف القرص الموجود: ${error.message}")
        }
    }

    @PluginMethod
    fun forgetExternalDiskImage(call: PluginCall) {
        val prefs = externalDrivePreferences()
        val raw = prefs.getString("external_disk_uri", null)
        try {
            raw?.let { Uri.parse(it) }?.let { uri ->
                val permission = context.contentResolver.persistedUriPermissions.firstOrNull { it.uri == uri }
                if (permission != null) {
                    var flags = 0
                    if (permission.isReadPermission) flags = flags or Intent.FLAG_GRANT_READ_URI_PERMISSION
                    if (permission.isWritePermission) flags = flags or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    if (flags != 0) context.contentResolver.releasePersistableUriPermission(uri, flags)
                }
            }
        } catch (_: Exception) {
            // Clear the registration even if Android already revoked the permission.
        }
        prefs.edit()
            .remove("external_disk_uri")
            .remove("external_disk_name")
            .remove("external_disk_size")
            .remove("external_disk_owned")
            .apply()
        call.resolve(JSObject().apply { put("forgotten", true) })
    }

    @PluginMethod
    fun getExternalDiskStatus(call: PluginCall) {
        val prefs = externalDrivePreferences()
        val raw = prefs.getString("external_disk_uri", null)
        val uri = try { raw?.let { Uri.parse(it) } } catch (_: Exception) { null }
        val name = prefs.getString("external_disk_name", "") ?: ""
        val size = prefs.getLong("external_disk_size", -1L)
        val ownedByGharb = prefs.getBoolean("external_disk_owned", false)
        val permission = uri?.let { selected ->
            context.contentResolver.persistedUriPermissions.firstOrNull { it.uri == selected }
        }
        val exists = try {
            uri != null && context.contentResolver.query(
                uri, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null
            )?.use { it.moveToFirst() } == true
        } catch (_: Exception) { false }
        val randomAccess = try {
            if (!exists || uri == null || size < 32L * 1024L * 1024L * 1024L ||
                permission?.isReadPermission != true || permission?.isWritePermission != true) false else {
                context.contentResolver.openFileDescriptor(uri, "rw")?.use { descriptor ->
                    val actualLength = android.system.Os.lseek(
                        descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_END
                    )
                    android.system.Os.lseek(
                        descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_SET
                    )
                    actualLength >= size
                } ?: false
            }
        } catch (_: Exception) { false }
        call.resolve(JSObject().apply {
            put("selected", exists)
            put("name", name)
            put("sizeBytes", size)
            put("uri", if (exists) uri.toString() else "")
            put("randomAccess", randomAccess)
            put("ownedByGharb", ownedByGharb)
        })
    }

    @PluginMethod
    fun deleteExternalDiskImage(call: PluginCall) {
        val prefs = externalDrivePreferences()
        if (!prefs.getBoolean("external_disk_owned", false)) {
            call.reject("هذا ملف قرص موجود ربطته من وحدة التخزين؛ لن يحذفه GHARB. ألغِ ربطه فقط إذا أردت.")
            return
        }
        val raw = prefs.getString("external_disk_uri", null)
        val uri = try { raw?.let { Uri.parse(it) } } catch (_: Exception) { null }
        if (uri == null) {
            call.reject("No GHARB external disk is registered.")
            return
        }
        try {
            if (!DocumentsContract.deleteDocument(context.contentResolver, uri)) {
                call.reject("The USB provider could not delete the disk file.")
                return
            }
            prefs.edit().remove("external_disk_uri").remove("external_disk_name").remove("external_disk_size").remove("external_disk_owned").apply()
            call.resolve(JSObject().apply { put("deleted", true) })
        } catch (error: Exception) {
            call.reject("Could not delete the external disk: ${error.message}")
        }
    }

    private fun readIsoBytesAt(
        fileDescriptor: java.io.FileDescriptor,
        fileOffset: Long,
        byteCount: Int
    ): ByteArray {
        if (fileOffset < 0L || byteCount <= 0) {
            throw IllegalArgumentException("Invalid ISO read range.")
        }
        val bytes = ByteArray(byteCount)
        var completed = 0
        while (completed < byteCount) {
            val count = android.system.Os.pread(
                fileDescriptor,
                bytes,
                completed,
                byteCount - completed,
                fileOffset + completed
            )
            if (count <= 0) {
                throw IllegalArgumentException("The ISO ended before the requested boot data could be read.")
            }
            completed += count
        }
        return bytes
    }

    private fun isoByte(bytes: ByteArray, index: Int): Int = bytes[index].toInt() and 0xff

    private fun isoLe16(bytes: ByteArray, index: Int): Int =
        isoByte(bytes, index) or (isoByte(bytes, index + 1) shl 8)

    private fun isoLe32(bytes: ByteArray, index: Int): Long =
        isoByte(bytes, index).toLong() or
            (isoByte(bytes, index + 1).toLong() shl 8) or
            (isoByte(bytes, index + 2).toLong() shl 16) or
            (isoByte(bytes, index + 3).toLong() shl 24)

    /**
     * Checks that the selected Windows ISO is not merely an ISO9660 data image:
     * it must also expose a valid El Torito x86/BIOS boot catalog and a readable
     * boot image. This is the media that SeaBIOS needs when QEMU uses order=d.
     */
    private fun validateWindowsIso(uri: Uri): Long {
        val descriptor = context.contentResolver.openFileDescriptor(uri, "r")
            ?: throw IllegalStateException("Android could not open the selected ISO.")
        return descriptor.use { pfd ->
            validateWindowsIsoFileDescriptor(pfd.fileDescriptor, pfd.statSize)
        }
    }

    private fun validateWindowsIsoFileDescriptor(
        fd: java.io.FileDescriptor,
        reportedSize: Long
    ): Long {
        val isoSize = if (reportedSize > 0L) reportedSize else android.system.Os.fstat(fd).st_size
        val sectorSize = 2048L
        if (isoSize < 64L * 1024L) {
            throw IllegalArgumentException("The ISO file is incomplete or too small.")
        }

        var primaryDescriptorFound = false
        var bootCatalogLba = -1L
        val descriptorLimit = minOf(64L, isoSize / sectorSize)
        for (sector in 16L until descriptorLimit) {
            val volumeDescriptor = readIsoBytesAt(fd, sector * sectorSize, sectorSize.toInt())
            if (String(volumeDescriptor, 1, 5, Charsets.US_ASCII) != "CD001" ||
                isoByte(volumeDescriptor, 6) != 1
            ) {
                if (sector == 16L) {
                    throw IllegalArgumentException("The selected file does not contain a valid ISO9660 volume descriptor.")
                }
                break
            }

            when (isoByte(volumeDescriptor, 0)) {
                1 -> primaryDescriptorFound = true
                0 -> {
                    val systemId = String(volumeDescriptor, 7, 32, Charsets.US_ASCII).trimEnd('\u0000', ' ')
                    if (systemId.startsWith("EL TORITO SPECIFICATION")) {
                        bootCatalogLba = isoLe32(volumeDescriptor, 71)
                    }
                }
                255 -> break
            }
        }

        if (!primaryDescriptorFound) {
            throw IllegalArgumentException("The ISO has no ISO9660 primary volume descriptor.")
        }
        if (bootCatalogLba <= 0L || bootCatalogLba >= isoSize / sectorSize) {
            throw IllegalArgumentException("The ISO has no readable El Torito boot catalog; it may be a data-only image.")
        }

        val catalogOffset = bootCatalogLba * sectorSize
        val catalog = readIsoBytesAt(fd, catalogOffset, sectorSize.toInt())
        if (isoByte(catalog, 0) != 1 ||
            isoByte(catalog, 30) != 0x55 ||
            isoByte(catalog, 31) != 0xaa
        ) {
            throw IllegalArgumentException("The ISO El Torito boot catalog validation entry is invalid.")
        }

        var checksum = 0L
        for (index in 0 until 32 step 2) {
            checksum = (checksum + isoLe16(catalog, index)) and 0xffffL
        }
        if (checksum != 0L) {
            throw IllegalArgumentException("The ISO El Torito boot catalog checksum is invalid.")
        }
        if (isoByte(catalog, 1) != 0) {
            throw IllegalArgumentException("The ISO boot catalog does not advertise an x86 BIOS boot platform.")
        }

        val defaultEntryOffset = 32
        if (isoByte(catalog, defaultEntryOffset) != 0x88) {
            throw IllegalArgumentException("The ISO has no bootable default El Torito BIOS entry.")
        }
        val loadSectorCount = maxOf(1, isoLe16(catalog, defaultEntryOffset + 6))
        val bootImageLba = isoLe32(catalog, defaultEntryOffset + 8)
        val bootImageOffset = bootImageLba * sectorSize
        val minimumBootImageBytes = maxOf(512L, loadSectorCount.toLong() * 512L)
        if (bootImageLba <= 0L || bootImageOffset > isoSize ||
            minimumBootImageBytes > isoSize - bootImageOffset
        ) {
            throw IllegalArgumentException("The ISO El Torito boot image points outside the file.")
        }

        // Read real boot-image bytes now, while Android still owns the SAF descriptor.
        readIsoBytesAt(fd, bootImageOffset, 512)
        return isoSize
    }

    /**
     * SAF descriptors can be valid for Android reads while their /proc/self/fd
     * reopen path is not a reliable backing filename for QEMU's block layer.
     * Stage the already-selected ISO into app-private storage so BIOS and QEMU
     * read the exact same ordinary seekable file. This never touches a Windows disk.
     */
    private fun stagedWindowsIsoDirectory(): File =
        File(context.filesDir, "gharb/iso-cache")

    private fun clearStagedWindowsIso() {
        val directory = stagedWindowsIsoDirectory()
        if (directory.exists()) directory.deleteRecursively()
        externalDrivePreferences().edit()
            .remove("staged_iso_uri")
            .remove("staged_iso_size")
            .remove("staged_iso_sha256")
            .apply()
    }

    private fun stageSelectedWindowsIsoForQemu(): File {
        val prefs = externalDrivePreferences()
        val rawUri = prefs.getString("windows_iso_uri", null)
            ?: throw IllegalStateException("اختر ملف Windows ISO أولاً.")
        val isoUri = Uri.parse(rawUri)
        val isoSize = prefs.getLong("windows_iso_size", -1L)
        if (isoSize < 64L * 1024L) {
            throw IllegalStateException("حجم ملف ISO المحفوظ غير صالح؛ أعد اختياره من مكانه الحالي.")
        }
        val permission = context.contentResolver.persistedUriPermissions
            .firstOrNull { it.uri == isoUri }
        if (permission?.isReadPermission != true) {
            throw IllegalStateException("صلاحية قراءة ملف ISO غير متاحة؛ أعد اختياره من مكانه الحالي.")
        }

        val directory = stagedWindowsIsoDirectory()
        if (!directory.exists() && !directory.mkdirs()) {
            throw IllegalStateException("تعذّر إنشاء مجلد ISO المحلي داخل مساحة GHARB.")
        }
        val destination = File(directory, "windows-install.iso")
        val cachedForUri = prefs.getString("staged_iso_uri", null) == rawUri
        val cachedForSize = prefs.getLong("staged_iso_size", -1L) == isoSize
        if (destination.isFile && destination.length() == isoSize && cachedForUri && cachedForSize) {
            try {
                RandomAccessFile(destination, "r").use { cached ->
                    validateWindowsIsoFileDescriptor(cached.fd, cached.length())
                }
                return destination
            } catch (_: Exception) {
                if (!destination.delete()) {
                    throw IllegalStateException("ملف ISO المحلي السابق غير صالح وتعذّر استبداله.")
                }
            }
        }

        if (destination.exists() && !destination.delete()) {
            throw IllegalStateException("تعذّر استبدال نسخة ISO المحلية القديمة.")
        }
        val temporary = File(directory, "windows-install.iso.partial")
        if (temporary.exists() && !temporary.delete()) {
            throw IllegalStateException("تعذّر حذف نسخة ISO المؤقتة غير المكتملة.")
        }

        val reserveBytes = 512L * 1024L * 1024L
        val requiredBytes = isoSize + reserveBytes
        val availableBytes = context.filesDir.usableSpace
        if (availableBytes < requiredBytes) {
            throw IllegalStateException(
                "لا توجد مساحة كافية لإنشاء نسخة ISO محلية آمنة. المطلوب ${requiredBytes} بايت " +
                    "(حجم ISO مع احتياطي 512MB)، والمتاح ${availableBytes} بايت. " +
                    "لم يبدأ QEMU ولم يتم تعديل قرص Windows."
            )
        }

        var copiedBytes = 0L
        val digest = MessageDigest.getInstance("SHA-256")
        try {
            val source = context.contentResolver.openInputStream(isoUri)
                ?: throw IllegalStateException("Android لم يستطع فتح ملف ISO المصدر للقراءة.")
            source.use { input ->
                java.io.FileOutputStream(temporary).use { output ->
                    val buffer = ByteArray(1024 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        if (count == 0) continue
                        if (copiedBytes > isoSize - count.toLong()) {
                            throw IllegalStateException("ملف ISO المصدر أكبر من الحجم المسجل؛ أوقفنا النسخ لحماية التخزين.")
                        }
                        output.write(buffer, 0, count)
                        digest.update(buffer, 0, count)
                        copiedBytes += count.toLong()
                    }
                    output.flush()
                    output.fd.sync()
                }
            }
            if (copiedBytes != isoSize || temporary.length() != isoSize) {
                throw IllegalStateException(
                    "اكتمل نسخ ${copiedBytes} من ${isoSize} بايت فقط؛ لم نعتمد النسخة الناقصة."
                )
            }

            // Validate the staged file descriptor, not the original SAF descriptor.
            RandomAccessFile(temporary, "r").use { staged ->
                validateWindowsIsoFileDescriptor(staged.fd, staged.length())
            }
            if (!temporary.renameTo(destination)) {
                throw IllegalStateException("تعذّر اعتماد نسخة ISO المحلية بعد اكتمال فحصها.")
            }

            val sha256 = digest.digest().joinToString("") { byte ->
                "%02x".format(byte.toInt() and 0xff)
            }
            prefs.edit()
                .putString("staged_iso_uri", rawUri)
                .putLong("staged_iso_size", isoSize)
                .putString("staged_iso_sha256", sha256)
                .apply()
            return destination
        } catch (error: Throwable) {
            temporary.delete()
            throw IllegalStateException(
                "تعذّر تجهيز نسخة ISO محلية لـQEMU بعد نسخ ${copiedBytes} من ${isoSize} بايت: " +
                    (error.message ?: error.javaClass.simpleName),
                error
            )
        }
    }

    @PluginMethod
    fun chooseWindowsIso(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(
                "application/octet-stream",
                "application/x-iso9660-image",
                "application/x-cd-image"
            ))
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
        }
        startActivityForResult(call, intent, "onWindowsIsoPicked")
    }

    @ActivityCallback
    private fun onWindowsIsoPicked(call: PluginCall?, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call?.resolve(JSObject().apply { put("selected", false) })
            return
        }
        val name = queryDocumentName(uri)
        if (!name.lowercase().endsWith(".iso")) {
            call?.reject("Choose a Windows ISO file ending in .iso.")
            return
        }
        val size = try {
            validateWindowsIso(uri)
        } catch (error: Exception) {
            call?.reject("The selected file failed ISO validation: ${error.message}")
            return
        }
        val flags = (result.data?.flags ?: 0) and Intent.FLAG_GRANT_READ_URI_PERMISSION
        try {
            context.contentResolver.takePersistableUriPermission(uri, flags)
        } catch (error: Exception) {
            call?.reject("Android could not keep access to this ISO: ${error.message}")
            return
        }
        externalDrivePreferences().edit()
            .putString("windows_iso_uri", uri.toString())
            .putString("windows_iso_name", name)
            .putLong("windows_iso_size", size)
            .putBoolean("windows_iso_validated", true)
            .apply()
        call?.resolve(JSObject().apply {
            put("selected", true)
            put("name", name)
            put("sizeBytes", size)
            put("readable", true)
            put("validated", true)
        })
    }

    @PluginMethod
    fun getWindowsIsoStatus(call: PluginCall) {
        val prefs = externalDrivePreferences()
        val raw = prefs.getString("windows_iso_uri", null)
        val uri = try { raw?.let { Uri.parse(it) } } catch (_: Exception) { null }
        val permission = uri?.let { selected ->
            context.contentResolver.persistedUriPermissions.firstOrNull { it.uri == selected }
        }
        val readable = permission?.isReadPermission == true
        val validated = try {
            if (!readable || uri == null) false else {
                validateWindowsIso(uri)
                true
            }
        } catch (_: Exception) { false }
        call.resolve(JSObject().apply {
            put("selected", uri != null && readable && validated)
            put("name", prefs.getString("windows_iso_name", "") ?: "")
            put("sizeBytes", prefs.getLong("windows_iso_size", -1L))
            put("readable", readable)
            put("validated", validated)
        })
    }

    @PluginMethod
    fun forgetWindowsIso(call: PluginCall) {
        val prefs = externalDrivePreferences()
        val raw = prefs.getString("windows_iso_uri", null)
        try {
            raw?.let { Uri.parse(it) }?.let { uri ->
                val permission = context.contentResolver.persistedUriPermissions.firstOrNull { it.uri == uri }
                if (permission?.isReadPermission == true) {
                    context.contentResolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
            }
        } catch (_: Exception) {}
        prefs.edit().remove("windows_iso_uri").remove("windows_iso_name").remove("windows_iso_size").remove("windows_iso_validated").apply()
        if (vmProcessPreferences().getInt("pid", -1) <= 0) clearStagedWindowsIso()
        call.resolve(JSObject().apply { put("forgotten", true) })
    }


    private fun qemuRuntimeDirectory(): File = File(context.filesDir, "gharb/runtime")

    private fun qemuEnginePreferences() =
        context.getSharedPreferences("gharb_qemu_engine", Context.MODE_PRIVATE)

    private fun isQemuEngineReady(): Boolean {
        val root = qemuRuntimeDirectory()
        val executable = File(root, "bin/qemu-system-x86_64")
        val firmwareDirectory = File(root, "share/qemu")
        val firmware = File(firmwareDirectory, "bios-256k.bin")
        val vapicRom = File(firmwareDirectory, "kvmvapic.bin")
        val vgaFirmware = File(firmwareDirectory, "vgabios-stdvga.bin")
        val vncKeymap = File(firmwareDirectory, "keymaps/en-us")
        val libraries = File(root, "lib")
        return qemuEnginePreferences().getBoolean("ready", false) &&
            executable.isFile && executable.canExecute() &&
            firmware.isFile && vapicRom.isFile && vgaFirmware.isFile && vncKeymap.isFile && libraries.isDirectory
    }

    private fun extractQemuRuntime(destination: File) {
        val staging = File(context.cacheDir, "gharb-qemu-stage-${System.currentTimeMillis()}")
        if (staging.exists()) staging.deleteRecursively()
        if (!staging.mkdirs()) throw IllegalStateException("Unable to create QEMU staging directory.")
        try {
            ZipInputStream(context.assets.open("gharb-qemu-runtime.zip").buffered()).use { zip ->
                var entry = zip.nextEntry
                while (entry != null) {
                    val target = File(staging, entry.name).canonicalFile
                    val base = staging.canonicalFile
                    if (target != base && !target.path.startsWith(base.path + File.separator)) {
                        throw SecurityException("Unsafe path in QEMU runtime archive.")
                    }
                    if (entry.isDirectory) {
                        if (!target.exists() && !target.mkdirs()) {
                            throw IllegalStateException("Unable to create QEMU runtime directory.")
                        }
                    } else {
                        target.parentFile?.let { if (!it.exists() && !it.mkdirs()) {
                            throw IllegalStateException("Unable to create QEMU runtime parent directory.")
                        } }
                        target.outputStream().buffered().use { output -> zip.copyTo(output) }
                    }
                    zip.closeEntry()
                    entry = zip.nextEntry
                }
            }

            val executable = File(staging, "bin/qemu-system-x86_64")
            val firmwareDirectory = File(staging, "share/qemu")
            val firmware = File(firmwareDirectory, "bios-256k.bin")
            val vapicRom = File(firmwareDirectory, "kvmvapic.bin")
            val vgaFirmware = File(firmwareDirectory, "vgabios-stdvga.bin")
            val vncKeymap = File(firmwareDirectory, "keymaps/en-us")
            val libraries = File(staging, "lib")
            if (!executable.isFile || !firmware.isFile || !vapicRom.isFile || !vgaFirmware.isFile ||
                !vncKeymap.isFile || !libraries.isDirectory) {
                throw IllegalStateException(
                    "The QEMU runtime archive is missing required BIOS/VGA ROM files, the en-us VNC keymap or libraries."
                )
            }
            if (!executable.setExecutable(true, false) || !executable.canExecute()) {
                throw IllegalStateException("Android did not allow GHARB to mark the QEMU engine executable.")
            }

            if (destination.exists() && !destination.deleteRecursively()) {
                throw IllegalStateException("Unable to replace the previous QEMU runtime.")
            }
            destination.parentFile?.let { if (!it.exists() && !it.mkdirs()) {
                throw IllegalStateException("Unable to create GHARB runtime directory.")
            } }
            if (!staging.renameTo(destination)) {
                throw IllegalStateException("Unable to install the QEMU runtime into GHARB storage.")
            }
        } catch (error: Exception) {
            staging.deleteRecursively()
            throw error
        }
    }

    private fun runQemuCommand(root: File, vararg arguments: String): String {
        val executable = File(root, "bin/qemu-system-x86_64")
        val log = File(root, "qemu-check-${arguments.joinToString("-").replace(Regex("[^a-zA-Z0-9_-]"), "_")}.log")
        val linker = File("/system/bin/linker64")
        if (!linker.canExecute()) {
            throw IllegalStateException("Android 64-bit system linker is unavailable.")
        }
        // Android 10+ may block direct execve() of binaries extracted into app data.
        // Invoke the system linker with the app-private QEMU ELF as its first argument.
        val builder = ProcessBuilder(listOf(linker.absolutePath, executable.absolutePath) + arguments)
            .directory(root)
            .redirectErrorStream(true)
            .redirectOutput(log)
        val environment = builder.environment()
        environment["LD_LIBRARY_PATH"] = File(root, "lib").absolutePath
        environment["QEMU_DATADIR"] = File(root, "share/qemu").absolutePath
        environment["HOME"] = context.filesDir.absolutePath
        environment["TMPDIR"] = context.cacheDir.absolutePath
        val process = builder.start()
        if (!process.waitFor(20, java.util.concurrent.TimeUnit.SECONDS)) {
            process.destroyForcibly()
            throw IllegalStateException("QEMU command timed out: ${arguments.joinToString(" ")}")
        }
        val output = if (log.isFile) log.readText() else ""
        if (process.exitValue() != 0) {
            throw IllegalStateException("QEMU command failed (${arguments.joinToString(" ")}): ${output.take(1200)}")
        }
        return output
    }

    private fun verifyVncWebSocket(port: Int, processAlive: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 8000L
        var lastError: Exception? = null
        while (System.currentTimeMillis() < deadline && processAlive()) {
            try {
                Socket().use { socket ->
                    socket.soTimeout = 2500
                    socket.connect(InetSocketAddress("127.0.0.1", port), 1000)
                    val request = (
                        "GET / HTTP/1.1\r\n" +
                        "Host: 127.0.0.1:$port\r\n" +
                        "Upgrade: websocket\r\n" +
                        "Connection: Upgrade\r\n" +
                        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
                        "Sec-WebSocket-Version: 13\r\n" +
                        "Origin: http://localhost\r\n\r\n"
                    ).toByteArray(Charsets.US_ASCII)
                    socket.getOutputStream().write(request)
                    socket.getOutputStream().flush()

                    val response = ByteArrayOutputStream()
                    val terminator = byteArrayOf(13, 10, 13, 10)
                    while (response.size() < 8192) {
                        val next = socket.getInputStream().read()
                        if (next < 0) throw IllegalStateException("VNC closed during WebSocket upgrade.")
                        response.write(next)
                        val bytes = response.toByteArray()
                        val n = bytes.size
                        if (n >= 4 && bytes[n - 4] == terminator[0] &&
                            bytes[n - 3] == terminator[1] && bytes[n - 2] == terminator[2] &&
                            bytes[n - 1] == terminator[3]) break
                    }
                    val headers = String(response.toByteArray(), Charsets.US_ASCII)
                    if (!headers.startsWith("HTTP/1.1 101") && !headers.startsWith("HTTP/1.0 101")) {
                        throw IllegalStateException("VNC WebSocket upgrade was rejected: ${headers.lineSequence().firstOrNull().orEmpty()}")
                    }

                    val input = DataInputStream(socket.getInputStream())
                    val first = input.read()
                    val second = input.read()
                    if (first < 0 || second < 0) throw IllegalStateException("No RFB banner arrived after WebSocket upgrade.")
                    val opcode = first and 0x0f
                    if (opcode != 2 && opcode != 0) {
                        throw IllegalStateException("VNC WebSocket sent an unexpected frame opcode: $opcode")
                    }
                    var length = second and 0x7f
                    if (length == 126) {
                        val high = input.read()
                        val low = input.read()
                        if (high < 0 || low < 0) throw IllegalStateException("Truncated VNC WebSocket frame.")
                        length = (high shl 8) or low
                    } else if (length == 127) {
                        throw IllegalStateException("Unexpected oversized initial VNC frame.")
                    }
                    val masked = (second and 0x80) != 0
                    val mask = if (masked) ByteArray(4).also { input.readFully(it) } else null
                    if (length < 12 || length > 4096) {
                        throw IllegalStateException("Unexpected RFB banner frame length: $length")
                    }
                    val payload = ByteArray(length)
                    input.readFully(payload)
                    if (mask != null) for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
                    val banner = String(payload, 0, 12, Charsets.US_ASCII)
                    if (!banner.startsWith("RFB 003.")) {
                        throw IllegalStateException("VNC WebSocket did not return an RFB protocol banner.")
                    }
                    return
                }
            } catch (error: Exception) {
                lastError = error
                Thread.sleep(250)
            }
        }
        throw IllegalStateException("Timed out waiting for a valid VNC WebSocket/RFB banner.", lastError)
    }

    private fun qemuRuntimeAssetSha256(): String {
        val digest = MessageDigest.getInstance("SHA-256")
        context.assets.open("gharb-qemu-runtime.zip").use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
    }

    private fun runQemuVersionCheck(root: File): String {
        val version = runQemuCommand(root, "--version")
        if (!version.contains("QEMU emulator version")) {
            throw IllegalStateException("The QEMU executable did not report a valid version.")
        }
        val machines = runQemuCommand(root, "-machine", "help")
        if (!machines.contains("pc", ignoreCase = true)) {
            throw IllegalStateException("The QEMU build does not expose an x86 PC system machine.")
        }

        val executable = File(root, "bin/qemu-system-x86_64")
        val firmwareDirectory = File(root, "share/qemu")
        val firmware = File(firmwareDirectory, "bios-256k.bin")
        val vgaFirmware = File(firmwareDirectory, "vgabios-stdvga.bin")
        val log = File(root, "qemu-tcg-smoke.log")
        val linker = File("/system/bin/linker64")
        if (!linker.canExecute()) {
            throw IllegalStateException("Android 64-bit system linker is unavailable.")
        }
        if (!vgaFirmware.isFile) {
            throw IllegalStateException("QEMU runtime is missing the standard VGA BIOS (vgabios-stdvga.bin).")
        }

        // A successful ServerSocket probe cannot reserve the port for QEMU. Retry
        // with a different pair if another local process wins the bind race.
        val attemptedPorts = mutableSetOf<Int>()
        var lastPortConflict = ""
        var vncReady = false
        for (attempt in 0 until 8) {
            val (vncDisplay, vncWebSocketPort) = allocateVncPorts(attemptedPorts)
            attemptedPorts.add(vncWebSocketPort)
            val builder = ProcessBuilder(
                linker.absolutePath,
                executable.absolutePath,
                "-machine", "pc,accel=tcg",
                "-cpu", "qemu64",
                "-m", "256",
                "-smp", "1",
                "-display", "vnc=127.0.0.1:$vncDisplay,websocket=$vncWebSocketPort",
                // This smoke test executes BIOS with a real VGA device.
                "-vga", "std",
                "-k", "en-us",
                "-L", firmwareDirectory.absolutePath,
                "-bios", firmware.absolutePath,
                "-no-reboot",
                "-monitor", "none",
                "-serial", "none",
                "-parallel", "none",
            ).directory(root).redirectErrorStream(true).redirectOutput(log)
            val environment = builder.environment()
            environment["LD_LIBRARY_PATH"] = File(root, "lib").absolutePath
            environment["QEMU_DATADIR"] = firmwareDirectory.absolutePath
            environment["HOME"] = context.filesDir.absolutePath
            environment["TMPDIR"] = context.cacheDir.absolutePath

            val smoke = builder.start()
            val stayedAlive = !smoke.waitFor(5, java.util.concurrent.TimeUnit.SECONDS)
            if (!stayedAlive) {
                val output = if (log.isFile) log.readText() else ""
                if (isVncPortConflict(output)) {
                    lastPortConflict = output.takeLast(1200)
                    continue
                }
                throw IllegalStateException("QEMU could not boot the x86 PC using TCG/VGA: ${output.take(1200)}")
            }

            try {
                verifyVncWebSocket(vncWebSocketPort) { smoke.isAlive }
            } catch (error: Exception) {
                smoke.destroyForcibly()
                smoke.waitFor(5, java.util.concurrent.TimeUnit.SECONDS)
                val output = if (log.isFile) log.readText().takeLast(2400) else ""
                if (isVncPortConflict("$output ${error.message}")) {
                    lastPortConflict = output.takeLast(1200).ifBlank { error.message.orEmpty() }
                    continue
                }
                throw IllegalStateException("QEMU BIOS/VGA started, but the VNC WebSocket/RFB handshake failed: ${error.message}. ${output}")
            }

            smoke.destroyForcibly()
            smoke.waitFor(5, java.util.concurrent.TimeUnit.SECONDS)
            vncReady = true
            break
        }
        if (!vncReady) {
            throw IllegalStateException(
                "تعذّر تشغيل فحص شاشة QEMU بعد 8 محاولات بمنافذ مختلفة. " +
                    "آخر تعارض: ${lastPortConflict.ifBlank { "لم يتمكن QEMU من حجز منافذ VNC." }}"
            )
        }

        // Verify an actual El Torito CD boot through the same native inherited-FD
        // path used by Windows installation. The previous probe used -S, which
        // paused the CPU and never made SeaBIOS read sector 17 from the CD-ROM.
        verifyQemuInheritedDescriptorAccess(root)
        return version.lineSequence().firstOrNull().orEmpty()
    }

    /**
     * Builds a tiny, standards-shaped El Torito ISO whose boot image writes a
     * marker to isa-debug-exit. A successful exit proves that QEMU + SeaBIOS
     * read the boot record descriptor (LBA 17), boot catalog and boot image
     * through the inherited /proc/self/fd CD-ROM path.
     */
    private fun writeElToritoProbeIso(file: File) {
        val sectorSize = 2048
        val imageSectors = 21

        fun putLe16(bytes: ByteArray, offset: Int, value: Int) {
            bytes[offset] = (value and 0xff).toByte()
            bytes[offset + 1] = ((value ushr 8) and 0xff).toByte()
        }
        fun putLe32(bytes: ByteArray, offset: Int, value: Int) {
            for (index in 0 until 4) {
                bytes[offset + index] = ((value ushr (index * 8)) and 0xff).toByte()
            }
        }
        fun putBe16(bytes: ByteArray, offset: Int, value: Int) {
            bytes[offset] = ((value ushr 8) and 0xff).toByte()
            bytes[offset + 1] = (value and 0xff).toByte()
        }
        fun putBe32(bytes: ByteArray, offset: Int, value: Int) {
            for (index in 0 until 4) {
                bytes[offset + index] = ((value ushr ((3 - index) * 8)) and 0xff).toByte()
            }
        }

        RandomAccessFile(file, "rw").use { output ->
            output.setLength(imageSectors.toLong() * sectorSize)
            fun writeSector(lba: Int, bytes: ByteArray) {
                require(bytes.size == sectorSize)
                output.seek(lba.toLong() * sectorSize)
                output.write(bytes)
            }

            val primaryVolume = ByteArray(sectorSize)
            primaryVolume[0] = 1
            "CD001".toByteArray(Charsets.US_ASCII).copyInto(primaryVolume, 1)
            primaryVolume[6] = 1
            putLe32(primaryVolume, 80, imageSectors)
            putBe32(primaryVolume, 84, imageSectors)
            putLe16(primaryVolume, 128, sectorSize)
            putBe16(primaryVolume, 130, sectorSize)
            writeSector(16, primaryVolume)

            val bootRecord = ByteArray(sectorSize)
            bootRecord[0] = 0
            "CD001".toByteArray(Charsets.US_ASCII).copyInto(bootRecord, 1)
            bootRecord[6] = 1
            "EL TORITO SPECIFICATION".toByteArray(Charsets.US_ASCII)
                .copyInto(bootRecord, 7)
            putLe32(bootRecord, 71, 19)
            writeSector(17, bootRecord)

            val terminator = ByteArray(sectorSize)
            terminator[0] = 0xff.toByte()
            "CD001".toByteArray(Charsets.US_ASCII).copyInto(terminator, 1)
            terminator[6] = 1
            writeSector(18, terminator)

            val catalog = ByteArray(sectorSize)
            catalog[0] = 1
            catalog[1] = 0
            "GHARB QEMU CDROM PROBE".toByteArray(Charsets.US_ASCII)
                .copyInto(catalog, 4)
            catalog[30] = 0x55
            catalog[31] = 0xaa.toByte()
            var checksum = 0
            for (offset in 0 until 32 step 2) {
                val word = (catalog[offset].toInt() and 0xff) or
                    ((catalog[offset + 1].toInt() and 0xff) shl 8)
                checksum = (checksum + word) and 0xffff
            }
            putLe16(catalog, 28, (-checksum) and 0xffff)

            catalog[32] = 0x88.toByte()
            catalog[33] = 0
            putLe16(catalog, 34, 0x07c0)
            putLe16(catalog, 38, 1)
            putLe32(catalog, 40, 20)
            writeSector(19, catalog)

            val bootImage = ByteArray(sectorSize)
            // 16-bit real-mode code: OUT 0x10 to isa-debug-exit (port 0xF4).
            byteArrayOf(
                0xba.toByte(), 0xf4.toByte(), 0x00,
                0xb0.toByte(), 0x10, 0xee.toByte(), 0xf4.toByte()
            ).copyInto(bootImage, 0)
            bootImage[510] = 0x55
            bootImage[511] = 0xaa.toByte()
            writeSector(20, bootImage)
            output.fd.sync()
        }
    }

    private fun verifyQemuInheritedDescriptorAccess(root: File) {
        val executable = File(root, "bin/qemu-system-x86_64")
        val firmwareDirectory = File(root, "share/qemu")
        val firmware = File(firmwareDirectory, "bios-256k.bin")
        val linker = File("/system/bin/linker64")
        if (!linker.canExecute()) {
            throw IllegalStateException("Android 64-bit system linker is unavailable for the CD-ROM boot test.")
        }

        val probeSuffix = System.currentTimeMillis()
        val probeDisk = File(context.cacheDir, "gharb-cdrom-probe-$probeSuffix-disk.img")
        val probeIso = File(context.cacheDir, "gharb-cdrom-probe-$probeSuffix.iso")
        val log = File(root, "qemu-inherited-cdrom-boot-smoke.log")
        var probeDiskFd = -1
        var probeIsoFd = -1
        var logFd = -1
        var pid = -1
        try {
            RandomAccessFile(probeDisk, "rw").use { image ->
                image.setLength(4L * 1024L * 1024L)
                image.fd.sync()
            }
            writeElToritoProbeIso(probeIso)

            val probeDiskDescriptor = android.os.ParcelFileDescriptor.open(
                probeDisk,
                android.os.ParcelFileDescriptor.MODE_READ_WRITE
            )
            probeDiskFd = probeDiskDescriptor.use { it.detachFd() }
            val probeIsoDescriptor = android.os.ParcelFileDescriptor.open(
                probeIso,
                android.os.ParcelFileDescriptor.MODE_READ_ONLY
            )
            probeIsoFd = probeIsoDescriptor.use { it.detachFd() }
            if (probeDiskFd <= 2 || probeIsoFd <= 2 || probeDiskFd == probeIsoFd) {
                throw IllegalStateException("The inherited-descriptor probe did not receive distinct disk and ISO descriptors.")
            }

            val logDescriptor = android.os.ParcelFileDescriptor.open(
                log,
                android.os.ParcelFileDescriptor.MODE_CREATE or
                    android.os.ParcelFileDescriptor.MODE_TRUNCATE or
                    android.os.ParcelFileDescriptor.MODE_WRITE_ONLY
            )
            logFd = logDescriptor.use { it.detachFd() }

            val arguments = arrayOf(
                executable.absolutePath,
                "-machine", "pc,accel=tcg",
                "-cpu", "qemu64",
                "-m", "128",
                "-smp", "1",
                "-vga", "std",
                "-k", "en-us",
                "-L", firmwareDirectory.absolutePath,
                "-bios", firmware.absolutePath,
                "-drive", "file=/proc/self/fd/$probeDiskFd,if=ide,index=0,format=raw,cache=writeback",
                "-drive", "file=/proc/self/fd/$probeIsoFd,format=raw,if=ide,index=2,media=cdrom,readonly=on",
                "-boot", "order=d",
                "-device", "isa-debug-exit,iobase=0xf4,iosize=0x04",
                "-display", "none",
                "-monitor", "none",
                "-serial", "none",
                "-parallel", "none",
                "-no-reboot"
            )
            val environment = arrayOf(
                "LD_LIBRARY_PATH=${File(root, "lib").absolutePath}",
                "QEMU_DATADIR=${firmwareDirectory.absolutePath}",
                "HOME=${context.filesDir.absolutePath}",
                "TMPDIR=${context.cacheDir.absolutePath}",
                "ANDROID_ROOT=/system",
                "ANDROID_DATA=/data",
                "PATH=/system/bin"
            )

            pid = GharbNativeProcess.start(
                linker.absolutePath,
                arguments,
                environment,
                root.absolutePath,
                intArrayOf(probeDiskFd, probeIsoFd),
                logFd
            )
            if (pid <= 0) {
                throw IllegalStateException("Native El Torito CD-ROM probe could not start QEMU (error $pid).")
            }

            val deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(8)
            var exitCode = -1
            while (System.nanoTime() < deadline) {
                val state = GharbNativeProcess.poll(pid)
                if (state != -1) {
                    exitCode = state
                    break
                }
                Thread.sleep(50)
            }
            if (exitCode == -1) {
                throw IllegalStateException(
                    "QEMU did not reach the El Torito boot-image marker within 8 seconds; " +
                        "the BIOS/CD-ROM read path may be failing."
                )
            }
            if (exitCode != 33) {
                val output = if (log.isFile) log.readText().takeLast(2400) else ""
                throw IllegalStateException(
                    "QEMU CD-ROM boot probe exited with code $exitCode instead of marker 33. $output"
                )
            }
        } finally {
            if (pid > 0 && GharbNativeProcess.poll(pid) == -1) {
                try { GharbNativeProcess.stop(pid) } catch (_: Exception) {}
            }
            try {
                if (probeDiskFd >= 0) android.os.ParcelFileDescriptor.adoptFd(probeDiskFd).close()
            } catch (_: Exception) {}
            try {
                if (probeIsoFd >= 0) android.os.ParcelFileDescriptor.adoptFd(probeIsoFd).close()
            } catch (_: Exception) {}
            try {
                if (logFd >= 0) android.os.ParcelFileDescriptor.adoptFd(logFd).close()
            } catch (_: Exception) {}
            probeDisk.delete()
            probeIso.delete()
        }
    }

    /**
     * Creates a 1.44 MiB diagnostic floppy. Its real-mode boot sector uses
     * SeaBIOS INT 13h extensions to read LBA 17 from the ACTUAL selected ISO
     * through the inherited SAF descriptor, verify the El Torito descriptor,
     * then read the boot catalog and first boot-image sector. It reports a
     * distinct isa-debug-exit code for each failed stage.
     */
    private fun createCdromReadProbeFloppy(file: File) {
        val code = intArrayOf(
            250, 49, 192, 142, 216, 142, 192, 142, 208, 188, 0, 124, 251, 190, 160, 124,
            178, 224, 180, 66, 205, 19, 114, 110, 128, 62, 0, 126, 0, 117, 107, 102,
            129, 62, 1, 126, 67, 68, 48, 48, 117, 96, 129, 62, 5, 126, 49, 1,
            117, 88, 128, 62, 6, 126, 1, 117, 81, 102, 161, 71, 126, 102, 163, 168,
            124, 190, 160, 124, 178, 224, 180, 66, 205, 19, 114, 66, 128, 62, 0, 126,
            1, 117, 63, 128, 62, 1, 126, 0, 117, 56, 128, 62, 30, 126, 85, 117,
            49, 128, 62, 31, 126, 170, 117, 42, 128, 62, 32, 126, 136, 117, 35, 102,
            161, 40, 126, 102, 163, 168, 124, 190, 160, 124, 178, 224, 180, 66, 205, 19,
            114, 20, 176, 16, 235, 18, 176, 32, 235, 14, 176, 48, 235, 10, 176, 64,
            235, 6, 176, 80, 235, 2, 176, 96, 186, 244, 0, 238, 244, 235, 249, 144,
            16, 0, 1, 0, 0, 126, 0, 0, 17, 0, 0, 0, 0, 0, 0, 0
        ).map { it.toByte() }.toByteArray()

        val bootSector = ByteArray(512)
        code.copyInto(bootSector)
        bootSector[510] = 0x55
        bootSector[511] = 0xaa.toByte()

        RandomAccessFile(file, "rw").use { floppy ->
            floppy.setLength(1_474_560L)
            floppy.seek(0L)
            floppy.write(bootSector)
            floppy.fd.sync()
        }
    }

    /**
     * Tests the selected Windows ISO itself, not a synthetic stand-in.
     * The floppy contains only a read-only diagnostic program; no guest hard
     * disk is attached, so this probe cannot alter the user's Windows disk.
     */
    private fun verifySelectedWindowsIsoWithBios(root: File, isoFile: File) {
        if (!isoFile.isFile || !isoFile.canRead() || isoFile.length() < 64L * 1024L) {
            throw IllegalStateException("نسخة ISO المحلية غير موجودة أو غير قابلة للقراءة.")
        }
        val executable = File(root, "bin/qemu-system-x86_64")
        val firmwareDirectory = File(root, "share/qemu")
        val firmware = File(firmwareDirectory, "bios-256k.bin")
        val linker = File("/system/bin/linker64")
        if (!executable.canExecute() || !firmware.isFile || !linker.canExecute()) {
            throw IllegalStateException("QEMU or BIOS files are unavailable for the selected ISO read test.")
        }

        val suffix = System.currentTimeMillis()
        val floppyFile = File(context.cacheDir, "gharb-real-iso-probe-$suffix.img")
        val logDirectory = File(context.filesDir, "gharb/logs")
        if (!logDirectory.exists() && !logDirectory.mkdirs()) {
            throw IllegalStateException("تعذّر إنشاء مجلد سجل فحص ISO.")
        }
        val logFile = File(logDirectory, "windows-iso-bios-probe.log")
        var floppyFd = -1
        var logFd = -1
        var pid = -1

        try {
            createCdromReadProbeFloppy(floppyFile)
            val floppyDescriptor = android.os.ParcelFileDescriptor.open(
                floppyFile,
                android.os.ParcelFileDescriptor.MODE_READ_ONLY
            )
            floppyFd = floppyDescriptor.use { it.detachFd() }

            logFile.writeText(buildString {
                appendLine("GHARB local-file ISO BIOS probe")
                appendLine("ISO path: ${isoFile.absolutePath}")
                appendLine("ISO size: ${isoFile.length()} bytes")
                appendLine("QEMU CD-ROM: IDE secondary master (index=2), raw, read-only")
                appendLine("----- QEMU stderr/stdout follows -----")
            })
            val logDescriptor = android.os.ParcelFileDescriptor.open(
                logFile,
                android.os.ParcelFileDescriptor.MODE_CREATE or
                    android.os.ParcelFileDescriptor.MODE_APPEND or
                    android.os.ParcelFileDescriptor.MODE_WRITE_ONLY
            )
            logFd = logDescriptor.use { it.detachFd() }

            val arguments = arrayOf(
                executable.absolutePath,
                "-machine", "pc,accel=tcg",
                "-cpu", "qemu64",
                "-m", "128",
                "-smp", "1",
                "-vga", "std",
                "-L", firmwareDirectory.absolutePath,
                "-bios", firmware.absolutePath,
                "-drive", "file=/proc/self/fd/$floppyFd,if=floppy,index=0,format=raw,readonly=on",
                "-drive", "file=${isoFile.absolutePath},format=raw,if=ide,index=2,media=cdrom,readonly=on",
                "-boot", "order=a,strict=on",
                "-device", "isa-debug-exit,iobase=0xf4,iosize=0x04",
                "-display", "none",
                "-monitor", "none",
                "-serial", "none",
                "-parallel", "none",
                "-no-reboot"
            )
            val environment = arrayOf(
                "LD_LIBRARY_PATH=${File(root, "lib").absolutePath}",
                "QEMU_DATADIR=${firmwareDirectory.absolutePath}",
                "HOME=${context.filesDir.absolutePath}",
                "TMPDIR=${context.cacheDir.absolutePath}",
                "ANDROID_ROOT=/system",
                "ANDROID_DATA=/data",
                "PATH=/system/bin"
            )

            pid = GharbNativeProcess.start(
                linker.absolutePath,
                arguments,
                environment,
                root.absolutePath,
                intArrayOf(floppyFd),
                logFd
            )
            if (pid <= 0) {
                throw IllegalStateException("تعذّر بدء اختبار قراءة ISO بواسطة BIOS (native error $pid).")
            }

            val deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(15)
            var exitCode = -1
            while (System.nanoTime() < deadline) {
                val state = GharbNativeProcess.poll(pid)
                if (state != -1) {
                    exitCode = state
                    break
                }
                Thread.sleep(50)
            }

            if (exitCode != 33) {
                val output = if (logFile.isFile) logFile.readText().takeLast(2400) else ""
                val stage = when (exitCode) {
                    65 -> "BIOS لم يستطع قراءة قطاع ISO رقم 17 (El Torito boot record)."
                    97 -> "قُرئ القطاع 17 لكن توقيع CD001 أو إصدار واصف الإقلاع غير صحيح."
                    129 -> "قُرئ واصف الإقلاع، لكن BIOS فشل في قراءة كتالوج El Torito."
                    161 -> "قُرئ كتالوج El Torito لكن مدخل الإقلاع أو توقيعه غير صحيح."
                    193 -> "قُرئ الكتالوج، لكن BIOS فشل في قراءة أول قطاع من صورة الإقلاع."
                    -1 -> "لم يكمل BIOS الاختبار خلال 15 ثانية؛ لم يتم تأكيد قراءة ISO."
                    else -> "انتهى اختبار BIOS برمز غير متوقع ($exitCode)."
                }
                throw IllegalStateException(
                    "فشل اختبار ملف Windows ISO الحقيقي: $stage سجل QEMU: ${output.ifBlank { "لا توجد رسائل إضافية." }} " +
                        "السجل محفوظ في: ${logFile.absolutePath}"
                )
            }
        } finally {
            if (pid > 0 && GharbNativeProcess.poll(pid) == -1) {
                try { GharbNativeProcess.stop(pid) } catch (_: Exception) {}
            }
            try {
                if (floppyFd >= 0) android.os.ParcelFileDescriptor.adoptFd(floppyFd).close()
            } catch (_: Exception) {}
            try {
                if (logFd >= 0) android.os.ParcelFileDescriptor.adoptFd(logFd).close()
            } catch (_: Exception) {}
            floppyFile.delete()
        }
    }

    @PluginMethod
    fun testSelectedWindowsIso(call: PluginCall) {
        // This diagnostic opens only the selected ISO and a temporary floppy.
        // No Windows disk image is opened, attached or modified.
        bridge.saveCall(call)
        val worker = Thread({
            try {
                if (!isQemuEngineReady()) {
                    throw IllegalStateException("جهّز محرك QEMU واجتز اختبار BIOS أولاً.")
                }

                // This is the exact local ISO path that the full Windows VM will use.
                val stagedIso = stageSelectedWindowsIsoForQemu()
                verifySelectedWindowsIsoWithBios(qemuRuntimeDirectory(), stagedIso)
                call.resolve(JSObject().apply {
                    put("success", true)
                    put("message", "نجح BIOS في قراءة قطاع الإقلاع وكتالوج El Torito وأول قطاع من صورة الإقلاع من نسخة ISO المحلية التي سيستخدمها QEMU. لم يتم تشغيل Windows أو فتح قرصه.")
                    put("diskAttached", false)
                    put("windowsStarted", false)
                })
            } catch (error: Throwable) {
                val detail = error.message?.takeIf { it.isNotBlank() } ?: error.javaClass.simpleName
                call.reject("فشل اختبار قراءة Windows ISO بواسطة BIOS: $detail")
            } finally {
                bridge.releaseCall(call)
            }
        }, "gharb-selected-iso-bios-probe")
        try {
            worker.start()
        } catch (error: Throwable) {
            bridge.releaseCall(call)
            val detail = error.message?.takeIf { it.isNotBlank() } ?: error.javaClass.simpleName
            call.reject("تعذّر بدء فحص ملف ISO: $detail")
        }
    }

    @PluginMethod
    fun getEngineBundleStatus(call: PluginCall) {
        val available = try {
            context.assets.open("gharb-qemu-runtime.zip").use { true }
        } catch (_: Exception) { false }
        call.resolve(JSObject().apply {
            put("bundleAvailable", available)
            put("engineReady", isQemuEngineReady())
            put("version", qemuEnginePreferences().getString("version", "") ?: "")
        })
    }

    @PluginMethod
    fun prepareEngine(call: PluginCall) {
        // QEMU extraction and smoke tests outlive the synchronous plugin invocation.
        // Retain the call through the bridge and release it after its single result.
        bridge.saveCall(call)
        val worker = Thread({
            try {
                val runtime = qemuRuntimeDirectory()
                val executable = File(runtime, "bin/qemu-system-x86_64")
                val assetSha256 = qemuRuntimeAssetSha256()
                val installedSha256 = qemuEnginePreferences().getString("runtime_sha256", null)
                // A newer APK may contain a corrected QEMU bundle. Re-extract only
                // the engine directory when its asset hash changes; disks and ISO stay untouched.
                if (!isQemuEngineReady() || !executable.isFile || installedSha256 != assetSha256) {
                    extractQemuRuntime(runtime)
                }
                val version = runQemuVersionCheck(runtime)
                qemuEnginePreferences().edit()
                    .putBoolean("ready", true)
                    .putString("version", version)
                    .putString("runtime_sha256", assetSha256)
                    .apply()
                call.resolve(JSObject().apply {
                    put("ready", true)
                    put("version", version)
                    put("message", "نجح اختبار QEMU وBIOS وإقلاع CD-ROM التجريبي عبر واصفات الملفات الموروثة.")
                })
            } catch (error: Throwable) {
                try {
                    qemuEnginePreferences().edit().putBoolean("ready", false).apply()
                } catch (_: Throwable) {}
                val detail = error.message?.takeIf { it.isNotBlank() } ?: error.javaClass.simpleName
                call.reject("تعذّر تجهيز محرك QEMU: $detail")
            } finally {
                bridge.releaseCall(call)
            }
        }, "gharb-qemu-engine-prepare")
        try {
            worker.start()
        } catch (error: Throwable) {
            bridge.releaseCall(call)
            val detail = error.message?.takeIf { it.isNotBlank() } ?: error.javaClass.simpleName
            call.reject("تعذّر بدء فحص محرك QEMU: $detail")
        }
    }

    private fun vmProcessPreferences() =
        context.getSharedPreferences("gharb_vm_process", Context.MODE_PRIVATE)

    /**
     * Pick a free local VNC display and WebSocket port pair. A previous crashed
     * QEMU process may have left the default ports occupied, so never assume 5900/5700.
     */
    private fun allocateVncPorts(excludedWebSocketPorts: Set<Int> = emptySet()): Pair<Int, Int> {
        // Start at a moving offset and never reuse a pair during one smoke-test retry cycle.
        // The socket probes are advisory only: QEMU may lose the bind race after they close.
        val startOffset = (System.nanoTime() % 100L).toInt()
        for (offset in 0 until 100) {
            val webSocketPort = 5700 + ((startOffset + offset) % 100)
            if (webSocketPort in excludedWebSocketPorts) continue
            val displayPort = webSocketPort + 200
            val webSocketFree = try {
                ServerSocket().use { socket ->
                    socket.reuseAddress = false
                    socket.bind(InetSocketAddress("127.0.0.1", webSocketPort))
                    true
                }
            } catch (_: Exception) { false }
            if (!webSocketFree) continue
            val displayFree = try {
                ServerSocket().use { socket ->
                    socket.reuseAddress = false
                    socket.bind(InetSocketAddress("127.0.0.1", displayPort))
                    true
                }
            } catch (_: Exception) { false }
            if (displayFree) return Pair(displayPort - 5900, webSocketPort)
        }
        throw IllegalStateException("كل منافذ VNC المحلية من 5700 إلى 5799 مشغولة؛ أوقف جلسة QEMU القديمة ثم أعد المحاولة.")
    }

    private fun isVncPortConflict(output: String): Boolean {
        val normalized = output.lowercase()
        return normalized.contains("failed to find an available port") ||
            normalized.contains("address already in use") ||
            normalized.contains("bind: address already in use")
    }

    @PluginMethod
    fun startWindowsVm(call: PluginCall) {
        val installMode = call.getBoolean("installMode") ?: true
        bridge.saveCall(call)
        val worker = Thread({
            var diskFd = -1
            var logFd = -1
            var stagedIsoFile: File? = null
            var launchedPid = -1
            try {
                if (!isQemuEngineReady()) {
                    throw IllegalStateException("جهّز محرك QEMU واختبره أولاً.")
                }
                val previousPid = vmProcessPreferences().getInt("pid", -1)
                if (previousPid > 0 && GharbNativeProcess.poll(previousPid) == -1) {
                    throw IllegalStateException("يوجد جهاز افتراضي يعمل بالفعل.")
                }

                val storage = externalDrivePreferences()
                val minimumDiskBytes = 32L * 1024L * 1024L * 1024L
                val requestedDiskId = call.getString("diskId")?.trim().orEmpty()
                if (requestedDiskId.isNotEmpty()) {
                    val diskId = safeDiskId(requestedDiskId)
                    if (diskId.isBlank() || diskId != requestedDiskId) {
                        throw IllegalArgumentException("معرّف القرص الداخلي غير صالح.")
                    }
                    val internalRoot = diskDirectory().canonicalFile
                    val internalDisk = File(internalRoot, "$diskId.img").canonicalFile
                    if (internalDisk.parentFile != internalRoot || !internalDisk.isFile) {
                        throw IllegalStateException("لم يتم العثور على ملف القرص الداخلي المحدد.")
                    }
                    if (internalDisk.length() < minimumDiskBytes) {
                        throw IllegalStateException("القرص الداخلي يجب أن تكون سعته 32GB على الأقل.")
                    }
                    val diskPfd = android.os.ParcelFileDescriptor.open(
                        internalDisk,
                        android.os.ParcelFileDescriptor.MODE_READ_WRITE
                    )
                    diskFd = diskPfd.use { descriptor ->
                        val actualLength = android.system.Os.lseek(
                            descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_END
                        )
                        if (actualLength < minimumDiskBytes) {
                            throw IllegalStateException("ملف القرص الداخلي أقصر من 32GB.")
                        }
                        android.system.Os.lseek(
                            descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_SET
                        )
                        descriptor.detachFd()
                    }
                } else {
                    val diskRaw = storage.getString("external_disk_uri", null)
                        ?: throw IllegalStateException("أنشئ قرصًا داخليًا 32GB أو اختر قرص USB خارجيًا.")
                    val diskUri = Uri.parse(diskRaw)
                    val diskSize = storage.getLong("external_disk_size", -1L)
                    if (diskSize < minimumDiskBytes) {
                        throw IllegalStateException("قرص Windows الخارجي يجب أن يكون 32GB على الأقل.")
                    }

                    val diskPfd = context.contentResolver.openFileDescriptor(diskUri, "rw")
                        ?: throw IllegalStateException("تعذّر فتح قرص USB للقراءة والكتابة.")
                    diskFd = diskPfd.use { descriptor ->
                        val actualLength = android.system.Os.lseek(
                            descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_END
                        )
                        if (actualLength < diskSize) {
                            throw IllegalStateException("ملف قرص USB أقصر من السعة المحفوظة؛ أعد إنشاء القرص.")
                        }
                        android.system.Os.lseek(
                            descriptor.fileDescriptor, 0L, android.system.OsConstants.SEEK_SET
                        )
                        descriptor.detachFd()
                    }
                }

                if (installMode) {
                    // Stage the selected SAF ISO as a normal private file. QEMU no longer
                    // reopens a document-provider descriptor through /proc/self/fd.
                    stagedIsoFile = stageSelectedWindowsIsoForQemu()
                }
                // Only the writable Windows disk descriptor is inherited by QEMU.
                val inheritedFds = intArrayOf(diskFd)

                val runtime = qemuRuntimeDirectory()
                val executable = File(runtime, "bin/qemu-system-x86_64")
                val firmwareDirectory = File(runtime, "share/qemu")
                val firmware = File(firmwareDirectory, "bios-256k.bin")
                if (!executable.canExecute() || !firmware.isFile) {
                    throw IllegalStateException("ملفات محرك QEMU أو BIOS غير مكتملة.")
                }

                // Verify the staged local ISO file using BIOS before the real VM starts.
                // This probe has no Windows disk attached and cannot alter its contents.
                if (installMode) {
                    verifySelectedWindowsIsoWithBios(
                        runtime,
                        stagedIsoFile ?: throw IllegalStateException("لم يتم تجهيز نسخة ISO المحلية.")
                    )
                }

                val config = vmConfigJson()
                val (vncDisplay, vncWebSocketPort) = allocateVncPorts()
                val args = mutableListOf(
                    "-name", "GHARB Windows 10",
                    "-machine", "pc,accel=tcg",
                    "-cpu", "qemu64",
                    "-smp", config.getInt("cpuCores").toString(),
                    "-m", config.getInt("ramMiB").toString(),
                    "-L", firmwareDirectory.absolutePath,
                    "-bios", firmware.absolutePath,
                    "-vga", "std",
                    "-k", "en-us",
                    // QEMU inherits the authorized SAF descriptor across exec; procfs
                    // exposes it without fdset access-mode matching.
                    "-drive", "file=/proc/self/fd/$diskFd,if=ide,index=0,format=raw,cache=writeback",
                    "-boot", if (installMode) "order=d,menu=on" else "order=c,menu=on",
                    "-display", "vnc=127.0.0.1:$vncDisplay,websocket=$vncWebSocketPort",
                    "-rtc", "base=localtime",
                    "-usb",
                    "-device", "usb-tablet",
                    "-device", "usb-kbd",
                    "-netdev", "user,id=net0",
                    "-device", "e1000,netdev=net0",
                    "-monitor", "none",
                    "-serial", "none",
                    "-parallel", "none"
                )
                if (installMode) {
                    // Attach the staged private ISO as an ordinary read-only IDE CD-ROM file.
                    args.add("-drive")
                    // Force raw format explicitly; the app-private path is stable and seekable.
                    val isoFile = stagedIsoFile
                        ?: throw IllegalStateException("نسخة ISO المحلية غير جاهزة.")
                    args.add("id=gharb_windows_iso,file=${isoFile.absolutePath},format=raw,if=ide,index=2,media=cdrom,readonly=on")
                }

                val logDirectory = File(context.filesDir, "gharb/logs")
                if (!logDirectory.exists() && !logDirectory.mkdirs()) {
                    throw IllegalStateException("تعذّر إنشاء مجلد سجل GHARB.")
                }
                val logFile = File(logDirectory, "windows-vm.log")
                logFile.writeText(buildString {
                    appendLine("GHARB QEMU launch diagnostics")
                    appendLine("Machine: pc, accelerator: TCG")
                    appendLine("Boot mode: ${if (installMode) "CD-ROM first" else "virtual disk first"}")
                    appendLine("Windows disk: /proc/self/fd/$diskFd (raw, read-write)")
                    appendLine("ISO backing file: ${stagedIsoFile?.absolutePath ?: "not attached"}")
                    appendLine("ISO backing size: ${stagedIsoFile?.length() ?: 0L} bytes")
                    appendLine("QEMU argv:")
                    args.forEachIndexed { index, value -> appendLine("[$index] $value") }
                    appendLine("----- QEMU stderr/stdout follows -----")
                })
                val logPfd = android.os.ParcelFileDescriptor.open(
                    logFile,
                    android.os.ParcelFileDescriptor.MODE_CREATE or
                        android.os.ParcelFileDescriptor.MODE_APPEND or
                        android.os.ParcelFileDescriptor.MODE_WRITE_ONLY
                )
                logFd = logPfd.use { it.detachFd() }

                val environment = arrayOf(
                    "LD_LIBRARY_PATH=${File(runtime, "lib").absolutePath}",
                    "QEMU_DATADIR=${firmwareDirectory.absolutePath}",
                    "HOME=${context.filesDir.absolutePath}",
                    "TMPDIR=${context.cacheDir.absolutePath}",
                    "ANDROID_ROOT=/system",
                    "ANDROID_DATA=/data",
                    "PATH=/system/bin"
                )
                val linker = File("/system/bin/linker64")
                if (!linker.canExecute()) {
                    throw IllegalStateException("Android 64-bit system linker is unavailable.")
                }
                // Run QEMU through linker64 to satisfy Android's app-data execution policy.
                launchedPid = GharbNativeProcess.start(
                    linker.absolutePath,
                    arrayOf(executable.absolutePath) + args.toTypedArray(),
                    environment,
                    runtime.absolutePath,
                    inheritedFds,
                    logFd
                )
                if (launchedPid <= 0) {
                    throw IllegalStateException("تعذّر تشغيل QEMU (native error $launchedPid).")
                }

                Thread.sleep(900)
                val immediateExit = GharbNativeProcess.poll(launchedPid)
                if (immediateExit != -1) {
                    launchedPid = -1
                    val log = if (logFile.isFile) logFile.readText().takeLast(3000) else ""
                    throw IllegalStateException("توقف QEMU أثناء الإقلاع الأولي (code $immediateExit): $log")
                }

                try {
                    verifyVncWebSocket(vncWebSocketPort) { GharbNativeProcess.poll(launchedPid) == -1 }
                } catch (error: Exception) {
                    GharbNativeProcess.stop(launchedPid)
                    launchedPid = -1
                    val log = if (logFile.isFile) logFile.readText().takeLast(3000) else ""
                    throw IllegalStateException("بدأت عملية QEMU لكن شاشة VNC/RFB لم تصبح جاهزة: ${error.message}. $log")
                }

                val keepAliveIntent = Intent(context, GharbVmForegroundService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(keepAliveIntent)
                } else {
                    context.startService(keepAliveIntent)
                }

                vmProcessPreferences().edit()
                    .putInt("pid", launchedPid)
                    .putBoolean("install_mode", installMode)
                    .putLong("started_at", System.currentTimeMillis())
                    .putInt("vnc_websocket_port", vncWebSocketPort)
                    .putString("log_path", logFile.absolutePath)
                    .apply()

                val confirmedPid = launchedPid
                launchedPid = -1 // Saved session now owns the live process.
                call.resolve(JSObject().apply {
                    put("running", true)
                    put("pid", confirmedPid)
                    put("installMode", installMode)
                    put("vncWebSocketPort", vncWebSocketPort)
                    put("logPath", logFile.absolutePath)
                })
            } catch (error: Exception) {
                if (launchedPid > 0) {
                    try { GharbNativeProcess.stop(launchedPid) } catch (_: Exception) {}
                    vmProcessPreferences().edit().remove("pid").remove("vnc_websocket_port").apply()
                    context.stopService(Intent(context, GharbVmForegroundService::class.java))
                }
                call.reject("تعذّر تشغيل الكمبيوتر الافتراضي: ${error.message}")
            } finally {
                try { if (diskFd >= 0) android.os.ParcelFileDescriptor.adoptFd(diskFd).close() } catch (_: Exception) {}
                try { if (logFd >= 0) android.os.ParcelFileDescriptor.adoptFd(logFd).close() } catch (_: Exception) {}
                bridge.releaseCall(call)
            }
        }, "gharb-windows-vm-start")
        try {
            worker.start()
        } catch (error: Throwable) {
            bridge.releaseCall(call)
            call.reject("تعذّر بدء مهمة تشغيل الكمبيوتر الافتراضي: ${error.message}")
        }
    }

    @PluginMethod
    fun getWindowsVmStatus(call: PluginCall) {
        val prefs = vmProcessPreferences()
        val pid = prefs.getInt("pid", -1)
        val running = try { pid > 0 && GharbNativeProcess.poll(pid) == -1 } catch (_: Exception) { false }
        if (!running && pid > 0) {
            prefs.edit().remove("pid").remove("vnc_websocket_port").apply()
            context.stopService(Intent(context, GharbVmForegroundService::class.java))
            clearStagedWindowsIso()
        }
        call.resolve(JSObject().apply {
            put("running", running)
            put("pid", if (running) pid else -1)
            put("installMode", prefs.getBoolean("install_mode", true))
            put("vncWebSocketPort", if (running) prefs.getInt("vnc_websocket_port", 5700) else 5700)
            put("logPath", prefs.getString("log_path", "") ?: "")
        })
    }

    @PluginMethod
    fun getWindowsVmLog(call: PluginCall) {
        val logs = listOf(
            "سجل فحص محرك QEMU (يحتوي خطأ ROM/BIOS إن حدث أثناء التجهيز)" to
                File(context.filesDir, "gharb/runtime/qemu-tcg-smoke.log"),
            "سجل اختبار BIOS لنسخة ISO المحلية" to
                File(context.filesDir, "gharb/logs/windows-iso-bios-probe.log"),
            "سجل تشغيل Windows" to
                File(context.filesDir, "gharb/logs/windows-vm.log")
        )
        try {
            val maxBytesPerLog = 24L * 1024L
            val availableLogs = logs.filter { it.second.isFile }
            if (availableLogs.isEmpty()) {
                call.resolve(JSObject().apply {
                    put("available", false)
                    put("content", "لا توجد سجلات بعد. اضغط تجهيز محرك QEMU أولاً؛ سنعرض هنا سجل فحص BIOS/VGA وسجل تشغيل Windows.")
                    put("truncated", false)
                    put("sizeBytes", 0L)
                    put("modifiedAt", 0L)
                })
                return
            }
            var totalBytes = 0L
            var truncated = false
            var modifiedAt = 0L
            val sections = availableLogs.map { (label, logFile) ->
                totalBytes += logFile.length()
                modifiedAt = maxOf(modifiedAt, logFile.lastModified())
                val start = (logFile.length() - maxBytesPerLog).coerceAtLeast(0L)
                if (start > 0L) truncated = true
                val content = RandomAccessFile(logFile, "r").use { input ->
                    input.seek(start)
                    val length = (logFile.length() - start).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
                    val bytes = ByteArray(length)
                    input.readFully(bytes)
                    String(bytes, Charsets.UTF_8)
                }
                "===== $label =====\n${if (start > 0L) "[آخر 24KB من الملف]\n" else ""}$content"
            }
            call.resolve(JSObject().apply {
                put("available", true)
                put("content", sections.joinToString("\n\n"))
                put("truncated", truncated)
                put("sizeBytes", totalBytes)
                put("modifiedAt", modifiedAt)
            })
        } catch (error: Exception) {
            call.reject("تعذّرت قراءة سجلات QEMU: ${error.message}")
        }
    }

    @PluginMethod
    fun stopWindowsVm(call: PluginCall) {
        val prefs = vmProcessPreferences()
        val pid = prefs.getInt("pid", -1)
        try {
            if (pid > 0) GharbNativeProcess.stop(pid)
            prefs.edit().remove("pid").apply()
            context.stopService(Intent(context, GharbVmForegroundService::class.java))
            clearStagedWindowsIso()
            call.resolve(JSObject().apply { put("stopped", true) })
        } catch (error: Exception) {
            call.reject("تعذّر إيقاف الكمبيوتر الافتراضي: ${error.message}")
        }
    }

    private fun vmConfigPreferences() =
        context.getSharedPreferences("gharb_vm_config", Context.MODE_PRIVATE)

    private fun vmConfigJson(): JSObject {
        val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
        val memoryInfo = android.app.ActivityManager.MemoryInfo()
        activityManager.getMemoryInfo(memoryInfo)
        val availableMiB = (memoryInfo.availMem / (1024L * 1024L)).toInt()
        // Reserve at least 1.5 GiB for Android and cap the first GHARB profile at 3 GiB.
        // Align the slider ceiling to the 256 MiB quantum enforced by setVmConfig.
        val ramBudgetMiB = availableMiB - 1536
        val maxRamMiB = ((ramBudgetMiB / 256) * 256).coerceIn(512, 3072)
        val maxCpuCores = Runtime.getRuntime().availableProcessors().coerceIn(1, 4)
        val prefs = vmConfigPreferences()
        val ramMiB = (prefs.getInt("ram_mib", 2048)).coerceIn(512, maxRamMiB)
        val cpuCores = (prefs.getInt("cpu_cores", 2)).coerceIn(1, maxCpuCores)
        return JSObject().apply {
            put("ramMiB", ramMiB)
            put("cpuCores", cpuCores)
            put("maxRamMiB", maxRamMiB)
            put("maxCpuCores", maxCpuCores)
        }
    }

    @PluginMethod
    fun getVmConfig(call: PluginCall) {
        call.resolve(vmConfigJson())
    }

    @PluginMethod
    fun setVmConfig(call: PluginCall) {
        val requestedRam = call.getInt("ramMiB")
        val requestedCores = call.getInt("cpuCores")
        if (requestedRam == null || requestedCores == null) {
            call.reject("Both RAM and CPU core values are required.")
            return
        }
        val current = vmConfigJson()
        val maxRam = current.getInt("maxRamMiB")
        val maxCores = current.getInt("maxCpuCores")
        if (requestedRam !in 512..maxRam || requestedRam % 256 != 0 || requestedCores !in 1..maxCores) {
            call.reject("Requested VM resources exceed the safe host limits.")
            return
        }
        vmConfigPreferences().edit()
            .putInt("ram_mib", requestedRam)
            .putInt("cpu_cores", requestedCores)
            .apply()
        call.resolve(vmConfigJson())
    }

}
