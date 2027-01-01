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
- Expose a narrow JNI interface for VM lifecycle, RAM/CPU configuration, ISO attachment, block storage, display and input. The first JNI runner now passes Android SAF file descriptors to QEMU.
- Initial boot profile: legacy PC machine with SeaBIOS for Windows 10 BIOS/MBR ISO compatibility.
- Add OVMF/UEFI and GPT support as a separately validated milestone.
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

Implemented in source:
- Native Android host and storage plugin, plus persisted 32/64 GiB USB RAW disk containers.
- ISO selection, persistent permission and ISO9660 signature validation.
- USB random-access check and host-limited RAM/CPU settings.
- Pinned Termux NDK QEMU 11.1.4 build job for Android ARM64 with x86_64-softmmu.
- CI assembly of a runtime bundle containing the QEMU binary, firmware, shared libraries and corresponding source; the bundle is injected into the APK build.
- JNI native process start/poll/stop helper. QEMU receives inherited Android SAF file descriptors for the ISO and external RAW disk.
- QEMU extraction and smoke-test code for version, x86 PC, TCG startup and local VNC WebSocket.
- VM lifecycle API, foreground notification service, VNC framebuffer console, touch/pointer and keyboard input.
- UI actions for starting Windows setup from ISO and booting an installed guest from the USB disk.

Still awaiting verified results:
- The integrated QEMU build/runtime/APK workflow must complete successfully on the latest commit. An earlier QEMU compilation succeeded, but runtime-library collection failed due a Docker volume permission issue; the archive transfer method has since been changed and needs a clean run.
- JNI/CMake compilation and the full APK with QEMU assets must pass CI.
- Runtime launch, TCG and VNC must be exercised on a physical Redmi 14C. The automated smoke-test code has not run on that phone.
- The Windows 10 ISO must boot; setup must recognise the USB-backed disk; the install must complete; the VM must reboot and boot from the installed disk without the ISO.
- Performance, thermal behaviour, input and data persistence must be measured on the actual phone.

A green CI run proves build/package checks only. It does not prove a Windows 10 installation has completed. The PR stays unmerged until reviewed.
