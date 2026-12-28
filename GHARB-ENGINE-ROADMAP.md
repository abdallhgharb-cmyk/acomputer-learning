# GHARB x86-64 engine roadmap

## Goal

Run a licensed Windows 10 Pro x86-64 installation inside the PC MASTER Android app on a 64-bit ARM Android host, without depending on a separately installed virtual-machine app.

The existing PC MASTER training simulator must remain intact. GHARB is a separate virtual-machine feature.

## Architecture decision

The Redmi 14C is an ARM64 host while the requested Windows 10 guest is x86-64. The guest therefore needs software CPU translation; KVM device visibility alone cannot accelerate an x86-64 guest on ARM64.

GHARB will use the upstream, open-source QEMU TCG implementation as its CPU translation and virtual-machine foundation, built and integrated into the Android application. We will not attempt to reimplement the x86-64 instruction set, paging, privilege levels, UEFI, PCI, ACPI and device models from scratch: that would be a separate multi-year emulator project and would not produce a reliable Windows installer in this project.

Integration requirements:
- Pin a reviewed QEMU source release/commit and preserve its license notices and corresponding source offer.
- Build the required ARM64 Android native libraries with a reproducible NDK toolchain and documented patches.
- Expose a narrow JNI interface for VM lifecycle, RAM/CPU configuration, ISO attachment, block storage, display and input.
- Use a UEFI firmware image and a documented virtual machine machine type.
- Keep engine readiness false until the native library, firmware and minimum devices are present and smoke-tested.
- Do not download or execute arbitrary native binaries at runtime.

References:
- QEMU system emulation: https://www.qemu.org/docs/master/system/introduction.html
- QEMU TCG: https://www.qemu.org/docs/master/devel/tcg.html
- QEMU licensing: https://www.qemu.org/docs/master/about/license.html

## Required milestones

### 1. Host capability diagnostics
- Report Android API, process ABI and free storage.
- Report whether `/dev/kvm` is visible and readable/writable to this app.
- Do not interpret KVM visibility as x86-64 acceleration.

### 2. x86-64 CPU core
- Build upstream QEMU TCG for the Android ARM64 host using the Termux NDK build recipe.
- Validate the resulting package and ELF architecture in CI.
- Package the engine binary and required runtime libraries into the Android app only after a licensing and Android execution review.
- Add JNI/process lifecycle, ISO access, block-device and display/input interfaces.
- Keep unsupported host/device combinations explicit; never report a guest boot when the engine has not started.

### 3. Virtual PC and firmware
- Guest physical memory map and RAM allocator.
- Interrupt controller, timers, RTC, PCI bus and ACPI tables.
- UEFI firmware and persistent variable store.
- Stable virtual machine configuration and snapshot-safe state.

### 4. Devices
- Block storage backed by the GHARB disk-image API.
- Bootable optical media / Windows ISO reader.
- Display adapter and framebuffer.
- Keyboard, pointer, audio and network devices.
- USB passthrough only after the guest/device model and Android permissions are validated.

### 5. Windows installation and testing
- Boot from a user-supplied, licensed Windows ISO.
- Install to a persistent virtual disk.
- Shut down and boot again without losing data.
- Test files, network, input, display resizing and recovery.
- Benchmark on the actual Redmi 14C and publish measured results.

## Performance and device constraints

- A software-translated x86-64 guest on an ARM phone is expected to be substantially slower than native Android applications. No speed claim should be made before a benchmark on the target phone.
- The host must retain sufficient memory and free storage for Android and the app. The current 32/64 GiB disk container feature is storage scaffolding only.
- Windows boot is not considered complete until firmware, devices, storage drivers and guest CPU behavior pass the tests above.

## Current status

Completed:
- Native Android host information and storage plugin.
- Persisted host-limited guest RAM/CPU settings and an installation readiness screen.
- PR CI pipeline now includes a Termux-based Android ARM64 QEMU package build and ELF architecture verification.
- Private RAW disk image create/list/delete.
- TypeScript bridge and GHARB app panel.
- KVM visibility diagnostic.
- CI build and APK artifact for this foundation.

Not completed:
- QEMU ARM64 package build result must pass CI before it is considered available.
- Packaging QEMU and its runtime dependencies in the APK, plus a safe native process/JNI lifecycle.
- ISO and external disk block I/O bridge.
- UEFI, chipset, interrupt and display/input device integration.
- Windows ISO boot/install.
- Real Windows runtime test on Redmi 14C.

A successful APK build proves Android packaging and compilation; it does not prove that Windows can boot.
