# GHARB foundation APK test guide

## Test package

- App ID: `com.pcmaster.simulator.gharbtest`
- Build type: Android debug APK
- Intended first test device: Redmi 14C (8 GB RAM / 256 GB storage as reported by the user)
- This debug package is designed to install beside the existing PC MASTER release app.

## Install and test

1. Install the GHARB test APK without uninstalling the existing PC MASTER app.
2. Open the new PC MASTER test icon.
3. Open the separate **GHARB** tab in the bottom navigation.
4. Check the reported Android API, device name, ABI, free app storage and KVM visibility.
5. Create one 32 GiB test disk first. Confirm it remains listed after closing and reopening the app.
6. Delete the test disk from the GHARB screen after confirming the list works.

Do not create multiple large test disks unnecessarily. Keep adequate free space for Android. The disk images live in app-private storage and are removed if this test app is uninstalled or its data is cleared.

## Expected behavior

This build tests the GHARB screen, native plugin registration, host diagnostics and raw disk-image lifecycle. It does not boot UEFI, Windows Setup or Windows itself. The KVM status is diagnostic only; it does not turn x86-64 Windows into a hardware-accelerated ARM guest.

## Report back

Useful checks to report:
- Whether the GHARB tab opens.
- The exact ABI shown.
- Whether KVM is absent, present-but-blocked, or accessible.
- Whether a 32 GiB disk creates and remains listed.
- Whether the app shows any error or closes unexpectedly.

Do not send serial numbers, account tokens, private keys or other identifiers in screenshots.
