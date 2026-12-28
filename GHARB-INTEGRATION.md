# GHARB integration status

This document tracks the first integration slice of GHARB into PC MASTER / Learn Computer.

## Current branch

- Branch: `feature/gharb-foundation`
- Base: `main`
- The existing training simulator remains available and unchanged as a separate section.
- A new GHARB screen is available from desktop and mobile navigation.

## Implemented in this branch

1. Native Android plugin registration for `GharbVm`.
2. Host capability report: Android API, device identity, supported ABIs, and app-private free/total storage.
3. Private RAW disk-image container management under the app's internal files directory:
   - Create 32 GiB or 64 GiB empty `.img` containers.
   - List existing GHARB containers.
   - Delete a selected container after confirmation.
   - Check free space and keep a 2 GiB reserve before creation.
4. TypeScript bridge and an app screen for device status and disk management.
5. Explicit UI status: `engineReady=false`. No fake Windows boot control is exposed.
6. Android Storage Access Framework flow to select a USB/SSD folder, persist its read/write permission, display its status, and release the permission when the user disconnects it.
7. TypeScript bridge and GHARB UI for external-drive selection.
8. Create a 32/64 GiB RAW disk file under the selected USB/SSD folder using Android SAF and a file descriptor.
9. Persist external disk metadata, restore its status after app restart, and provide confirmed deletion.
10. Select a Windows ISO from local or external storage and persist read permission for later engine integration.
11. Persist RAM and virtual CPU core choices with limits computed from currently available host memory and CPU count.
12. Add a Windows 10 installation readiness wizard. It validates the selected ISO, 32 GiB external disk and native engine status; installation remains disabled until the engine reports ready.
13. Add a CI job based on the Termux Android NDK build recipe for `qemu-system-x86-64-headless`, targeting `x86_64-softmmu` on Android ARM64; the job checks the package architecture and preserves a build artifact.

## QEMU build plan and licensing

The first Android engine baseline is pinned to the Termux recipe for QEMU 11.1.4 because that recipe documents the Android ARM64 toolchain, source checksum and the `x86_64-softmmu` target. The build workflow pins the Termux recipes repository to commit `571972c5f7743fdc334c63e10037c6e60d5b04c3` for reproducibility. Upstream QEMU 11.2.0 is newer, but the Android recipe is not yet updated to that release at the time this build plan was written. The first objective is a reproducible Android ARM64 engine candidate; the version can be advanced after the Android build recipe and patches are validated. QEMU is GPL-2.0 in the selected Termux package: any APK distribution containing it must preserve notices and comply with corresponding-source requirements.

The QEMU build CI verifies an ARM64 executable package. It does not yet make that package runnable inside the APK. The subsequent integration work must bundle the executable and every required runtime library/data file in a way compatible with Android's native-library loading and execution restrictions, then expose safe lifecycle controls to the app.

## Important limitation

A RAW disk image is only a storage container. It is not a bootable Windows installation by itself. This branch does **not** contain a guest CPU emulator, UEFI firmware, virtual chipset, interrupt controller, display adapter, block-device driver, network adapter, or Windows ISO installer flow. Windows cannot boot yet.

The external-drive selection is only a permission and mount-point foundation: it now supports creating a RAW container file on the selected USB/SSD and selecting a Windows ISO, but it still does not expose a block device to a guest or connect an emulation engine. These are file-management foundations, not a bootable virtual machine. A selected ISO URI and USB disk URI are not yet passed to an emulator process. The existing RAW containers remain private to the app. The next engineering milestone is to integrate an actual ARM64-hosted x86/x86-64 TCG engine, then add UEFI and the minimum virtual devices. For the Redmi 14C, x86-64 Windows would require software instruction translation unless a suitable hardware virtualization path is proven on the device. Performance must be measured on the actual phone.

## Storage and data safety

- Existing RAW disk images are stored in the app-private directory. They are not directly exposed as USB files in this milestone.
- USB/SSD folder selection stores a persistent Android SAF permission. The user can now create a 32/64 GiB RAW container file on that volume; success depends on the selected Android document provider and filesystem. exFAT is recommended; FAT32 cannot hold a single file larger than 4 GiB.
- Windows ISO selection stores a persistent read permission and URI; the ISO is not copied, parsed, mounted, or booted yet.
- The SAF permission can be revoked from the GHARB screen or by Android/user storage management.
- Uninstalling the app normally removes its private app data. A later export/import feature is needed before these disks should hold valuable data.
- Deleting a disk is destructive and the UI asks for confirmation.
- The current code deliberately does not request broad external-storage permissions for private disk management.

## Validation

A pull-request workflow is included to run TypeScript checks, unit tests, the web production build, Capacitor sync, and an Android debug APK build. A successful run validates packaging and compilation only; it does not prove Windows boot or acceptable emulation speed.
