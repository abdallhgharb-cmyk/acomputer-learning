# GHARB second track: direct Windows boot on Huawei MatePad SE

This is a separate hardware-porting track. It is not the Android-app virtual machine used on Redmi 14C.

## Target tablet

- Exact model: AGS5-W09 (Wi-Fi)
- SoC: Qualcomm Snapdragon 680
- User-reported configuration: 3 GB RAM, 32 GB storage
- Current system reported by the user: HarmonyOS 3

Huawei's public MatePad SE specification page lists Snapdragon 680, HarmonyOS 3, 3/4 GB RAM and 32/64/128 GB storage across configurations, and confirms the AGS5-W09 is the Wi-Fi variant with USB 2.0 Type-C and OTG.

## Current compatibility status

No device-specific UEFI port or complete Windows driver set for the exact Huawei AGS5-W09 was verified during this review.

The Renegade Project is device-specific: Windows-on-ARM boot depends on a SoC UEFI port, a board/device port and drivers. An older discussion about Snapdragon 680 explicitly reported that SDM680 had not yet been ported to UEFI at that time. The current Renegade device/status pages must be checked again before any future experiment; a different Snapdragon 680 phone being supported would not prove this Huawei tablet is supported.

Useful references:
- Huawei MatePad SE specifications: https://consumer.huawei.com/ae-en/tablets/matepad-se/specs/
- Renegade Project supported-device list: https://renegade-project.tech/en/devices
- Renegade Project support matrix: https://renegade-project.tech/en/state
- Snapdragon 680 UEFI discussion: https://forum.renegade-project.tech/t/can-w11-arm-be-installed-on-snapdragon-680/3355

## Required work before attempting direct boot

1. Identify the exact partition map, boot chain, firmware revision and secure-boot/bootloader state for AGS5-W09.
2. Locate an exact-model stock recovery package and verify its integrity and restore procedure.
3. Determine whether an unlock path exists for this exact model and whether it is reversible.
4. Port or obtain compatible EDK2/UEFI support for the Snapdragon 680 SoC and the AGS5-W09 board.
5. Implement and validate display, touch, storage, USB, Wi-Fi, audio, battery and thermal drivers.
6. Boot a recovery/UEFI test image without repartitioning the internal storage.
7. Only after reliable recovery and device support exist, test a Windows ARM64 image on separate/backup storage.

## Safety boundary

Do not erase HarmonyOS, repartition the tablet, flash an unverified boot image, or attempt Windows installation based only on the SoC name. The tablet must remain recoverable to its exact stock firmware. With 3 GB RAM and 32 GB storage, a full Windows installation would also face severe memory and storage constraints even if boot support were developed.

## Status

Research and scope documented only. No bootloader unlock, repartitioning, flashing, or operating-system replacement has been performed.
