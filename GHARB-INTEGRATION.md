# GHARB integration status

This document tracks the first integration slice of GHARB into PC MASTER / Learn Computer.

## Current branch

- Branch: `feature/gharb-foundation`
- Base: `main`
- The existing training simulator remains available and unchanged as a separate section.
- A new GHARB screen is available from desktop and mobile navigation.

## Implemented in this branch

1. Native Android plugin registration for `GharbVm`, host capability report, ABI and free-space diagnostics.
2. External USB/SSD folder selection through Android Storage Access Framework, with persisted permissions.
3. Creation of 32/64 GiB RAW disk files on the selected USB/SSD, persisted status and confirmed deletion.
4. Windows ISO selection, persisted read permission and ISO9660 primary-volume-descriptor validation. The ISO is revalidated on app refresh and immediately before VM start.
5. External-disk status includes a seekability test; the install wizard requires at least 32 GiB and random-access support.
6. Host-limited RAM and virtual CPU settings, saved explicitly by the user.
7. QEMU 11.1.4 Android ARM64 / x86_64-softmmu build integrated into the PR validation pipeline using a pinned Termux recipe and Android NDK.
8. CI assembly of a GHARB runtime candidate containing the QEMU executable, firmware, runtime libraries and corresponding source. Runtime symlinks are flattened before placing the bundle in APK assets so Android extraction can recreate regular files safely.
9. Native JNI process helper with start/poll/stop operations and inheritance of SAF file descriptors into the QEMU process. This is how ISO and USB disk handles are passed to the guest without copying a 32 GiB disk into phone storage.
10. Android QEMU runtime extraction into app-private storage, executable permission setup, and smoke checks for QEMU version, x86 PC machine, TCG startup and local VNC WebSocket port.
11. VM start/stop/status methods, a foreground service notification while a guest is running, and a React VNC WebSocket framebuffer/input console.
12. Windows installation and post-install disk-boot actions are wired to the native VM API, but remain gated until the QEMU runtime bundle passes CI and the runtime is tested on a real device.

## QEMU build plan and licensing

The Android build baseline is QEMU 11.1.4, using the Termux NDK recipe pinned to commit `571972c5f7743fdc334c63e10037c6e60d5b04c3`. It targets `x86_64-softmmu` for an AArch64 Android host and uses TCG software translation. QEMU is GPL-2.0 in the selected Termux package: an APK distributing it must preserve copyright/license notices and provide corresponding source, including the Termux package recipe and any patches. The CI job uploads a separate corresponding-source artifact.

The first VM profile currently uses a legacy PC machine with SeaBIOS (`bios-256k.bin`), IDE RAW storage, an emulated CD-ROM, USB keyboard/tablet, an E1000 user-mode network adapter and a local VNC/WebSocket display. UEFI/OVMF is not yet integrated; the initial target is a legacy-BIOS Windows 10 ISO and MBR-style guest installation. UEFI/GPT support is a later milestone.

## Current verification boundary

The CI workflow must build QEMU, assemble the runtime bundle, insert it into the Android APK, and compile the JNI layer before a build can be called ready for installation. Even after this succeeds, CI cannot prove Android runtime execution on the Redmi 14C. The device test must verify QEMU process launch, VNC connection, ISO boot, USB disk visibility, Windows setup, guest reboot and successful boot from the installed disk. Until all those tests pass, GHARB remains an engineering prototype, not a completed Windows installation environment.

## Storage and data safety

- Existing RAW disk images are stored in the app-private directory. They are not directly exposed as USB files in this milestone.
- USB/SSD folder selection stores a persistent Android SAF permission. GHARB creates a 32/64 GiB RAW container file on that volume; success depends on the document provider and filesystem. exFAT is recommended; FAT32 cannot hold a single file larger than 4 GiB.
- The guest process receives inherited file descriptors for the USB disk and Windows ISO. This avoids copying the large disk image into internal phone storage. The USB provider must support random access and keep the volume connected while the guest is running.
- Windows ISO selection stores a persistent read permission and validates its ISO9660 primary volume descriptor. A successful structural check does not prove the ISO is a genuine Microsoft image or that it will boot.
- The SAF permission can be revoked from the GHARB screen or by Android/user storage management.
- Uninstalling the app normally removes its private app data. A later export/import feature is needed before these disks should hold valuable data.
- Deleting a disk is destructive and the UI asks for confirmation.
- The current code deliberately does not request broad external-storage permissions for private disk management.

## Validation

A pull-request workflow is included to run TypeScript checks, unit tests, the web production build, Capacitor sync, and an Android debug APK build. A successful run validates packaging and compilation only; it does not prove Windows boot or acceptable emulation speed.
