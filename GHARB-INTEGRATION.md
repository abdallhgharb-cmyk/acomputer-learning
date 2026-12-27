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

## Important limitation

A RAW disk image is only a storage container. It is not a bootable Windows installation by itself. This branch does **not** contain a guest CPU emulator, UEFI firmware, virtual chipset, interrupt controller, display adapter, block-device driver, network adapter, or Windows ISO installer flow. Windows cannot boot yet.

The next engineering milestone is to choose and implement the guest CPU/machine architecture for ARM64 Android, then add UEFI and the minimum virtual devices. For the Redmi 14C, x86-64 Windows would require software instruction translation unless a suitable hardware virtualization path is proven on the device. Performance must be measured on the actual phone.

## Storage and data safety

- Disk images are stored in the app-private directory. They are not directly exposed as USB files in this milestone.
- Uninstalling the app normally removes its private app data. A later export/import feature is needed before these disks should hold valuable data.
- Deleting a disk is destructive and the UI asks for confirmation.
- The current code deliberately does not request broad external-storage permissions for private disk management.

## Validation

A pull-request workflow is included to run TypeScript checks, unit tests, the web production build, Capacitor sync, and an Android debug APK build. A successful run validates packaging and compilation only; it does not prove Windows boot or acceptable emulation speed.
