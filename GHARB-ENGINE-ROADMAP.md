# GHARB x86-64 engine roadmap

## Goal

Run a licensed Windows 10 Pro x86-64 installation inside the PC MASTER Android app on a 64-bit ARM Android host, without depending on a separately installed virtual-machine app.

The existing PC MASTER training simulator must remain intact. GHARB is a separate virtual-machine feature.

## Architecture decision

The Redmi 14C is an ARM64 host, while the requested Windows guest is x86-64. The guest and host instruction sets differ. A KVM device node, even if exposed by Android, does not translate x86-64 guest instructions into ARM instructions. Therefore this target needs a software CPU translator (interpreter first, then a dynamic recompiler/JIT) and a complete virtual PC model.

QEMU's public documentation is used only as a technical reference for the categories of CPU emulation and machine components. This project does not package the QEMU application or use an external VM app:
- CPU emulation overview: https://www.qemu.org/docs/master/about/emulation.html
- System emulation model and accelerators: https://www.qemu.org/docs/master/system/introduction.html
- Supported build host architectures: https://www.qemu.org/docs/master/about/build-platforms.html

The implementation goal is an independently written GHARB engine, with its own interfaces, tests and Android integration.

## Required milestones

### 1. Host capability diagnostics
- Report Android API, process ABI and free storage.
- Report whether `/dev/kvm` is visible and readable/writable to this app.
- Do not interpret KVM visibility as x86-64 acceleration.

### 2. x86-64 CPU core
- Implement architectural state: general registers, RIP, RFLAGS, control registers, segment state and descriptor tables.
- Implement instruction decoding and execution with deterministic unit tests.
- Add exceptions, privilege levels, paging and x86-64 long mode.
- Add an ARM64 native-code JIT only after the interpreter is correct.
- Keep unsupported instructions explicit; never silently pretend they executed.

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
- Private RAW disk image create/list/delete.
- TypeScript bridge and GHARB app panel.
- KVM visibility diagnostic.
- CI build and APK artifact for this foundation.

Not completed:
- x86-64 interpreter or JIT.
- UEFI, chipset, interrupt and device models.
- Windows ISO boot/install.
- Real Windows runtime test on Redmi 14C.

A successful APK build proves Android packaging and compilation; it does not prove that Windows can boot.
