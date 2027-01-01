import { Capacitor, registerPlugin } from '@capacitor/core';

export interface GharbHostInfo {
  androidApi: number;
  manufacturer: string;
  model: string;
  supportedAbis: string[];
  primaryAbi: string;
  supportsArm64: boolean;
  kvmDevicePresent: boolean;
  kvmReadable: boolean;
  kvmWritable: boolean;
  availableBytes: number;
  totalBytes: number;
  engineReady: boolean;
}

export interface GharbExternalDriveStatus {
  selected: boolean;
  displayName: string;
  writable: boolean;
  readable?: boolean;
  treeId?: string;
}

export interface GharbIsoStatus { selected: boolean; name: string; sizeBytes: number; readable: boolean; validated: boolean; }

export interface GharbExternalDisk { uri: string; name: string; sizeBytes: number; format: 'raw'; location: 'external'; randomAccess: boolean; ownedByGharb: boolean; }

export interface GharbDiskImage {
  id: string;
  name: string;
  sizeBytes: number;
  modifiedAt: number;
  format: 'raw';
}

interface GharbVmNativePlugin {
  getHostInfo(): Promise<GharbHostInfo>;
  getEngineBundleStatus(): Promise<{ bundleAvailable: boolean; engineReady: boolean; version: string }>;
  prepareEngine(): Promise<{ ready: boolean; version: string; message: string }>;
  testSelectedWindowsIso(): Promise<{ success: boolean; message: string; diskAttached: boolean; windowsStarted: boolean }>;
  startWindowsVm(options: { installMode: boolean; diskId?: string }): Promise<{ running: boolean; pid: number; installMode: boolean; vncWebSocketPort: number; logPath: string }>;
  getWindowsVmStatus(): Promise<{ running: boolean; pid: number; installMode: boolean; vncWebSocketPort: number; logPath: string }>;
  getWindowsVmLog(): Promise<{ available: boolean; content: string; truncated: boolean; sizeBytes: number; modifiedAt: number }>;
  stopWindowsVm(): Promise<{ stopped: boolean }>;
  chooseExternalDrive(): Promise<GharbExternalDriveStatus>;
  getExternalDriveStatus(): Promise<GharbExternalDriveStatus>;
  forgetExternalDrive(): Promise<{ forgotten: boolean }>;
  createExternalDiskImage(options: { sizeGiB: 32 | 64 }): Promise<{ disk: GharbExternalDisk; created: boolean }>;
  chooseExternalDiskImage(): Promise<{ selected: boolean; disk?: GharbExternalDisk; message?: string }>;
  getExternalDiskStatus(): Promise<{ selected: boolean; name: string; sizeBytes: number; uri: string; randomAccess: boolean; ownedByGharb: boolean }>;
  forgetExternalDiskImage(): Promise<{ forgotten: boolean }>;
  deleteExternalDiskImage(): Promise<{ deleted: boolean }>;
  getVmConfig(): Promise<GharbVmConfig>;
  setVmConfig(options: { ramMiB: number; cpuCores: number }): Promise<GharbVmConfig>;
  chooseWindowsIso(): Promise<GharbIsoStatus>;
  getWindowsIsoStatus(): Promise<GharbIsoStatus>;
  forgetWindowsIso(): Promise<{ forgotten: boolean }>;
  listDiskImages(): Promise<{
    disks: GharbDiskImage[];
    availableBytes: number;
  }>;
  createDiskImage(options: {
    name: string;
    sizeGiB: 32 | 64;
  }): Promise<{
    disk: GharbDiskImage;
    availableBytes: number;
  }>;
  deleteDiskImage(options: { id: string }): Promise<{ deleted: boolean }>;
}

export interface GharbVmConfig {
  ramMiB: number;
  cpuCores: number;
  maxRamMiB: number;
  maxCpuCores: number;
}

const GharbVmNative = registerPlugin<GharbVmNativePlugin>('GharbVm');

export function isGharbVmNativeAvailable(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('GharbVm')
    );
  } catch {
    return false;
  }
}

function requireGharbVm(): void {
  if (!isGharbVmNativeAvailable()) {
    throw new Error('GHARB_ANDROID_PLUGIN_UNAVAILABLE');
  }
}

export async function getGharbHostInfo(): Promise<GharbHostInfo> {
  requireGharbVm();
  return GharbVmNative.getHostInfo();
}

export async function getGharbEngineBundleStatus(): Promise<{ bundleAvailable: boolean; engineReady: boolean; version: string }> {
  requireGharbVm();
  return GharbVmNative.getEngineBundleStatus();
}

export async function prepareGharbEngine(): Promise<{ ready: boolean; version: string; message: string }> {
  requireGharbVm();
  return GharbVmNative.prepareEngine();
}

export async function testGharbWindowsIso(): Promise<{ success: boolean; message: string; diskAttached: boolean; windowsStarted: boolean }> {
  requireGharbVm();
  return GharbVmNative.testSelectedWindowsIso();
}

export async function startGharbWindowsVm(installMode: boolean, diskId?: string): Promise<{ running: boolean; pid: number; installMode: boolean; vncWebSocketPort: number; logPath: string }> {
  requireGharbVm();
  return GharbVmNative.startWindowsVm({ installMode, ...(diskId ? { diskId } : {}) });
}

export async function getGharbWindowsVmStatus(): Promise<{ running: boolean; pid: number; installMode: boolean; vncWebSocketPort: number; logPath: string }> {
  requireGharbVm();
  return GharbVmNative.getWindowsVmStatus();
}

export async function getGharbWindowsVmLog(): Promise<{ available: boolean; content: string; truncated: boolean; sizeBytes: number; modifiedAt: number }> {
  requireGharbVm();
  return GharbVmNative.getWindowsVmLog();
}

export async function stopGharbWindowsVm(): Promise<{ stopped: boolean }> {
  requireGharbVm();
  return GharbVmNative.stopWindowsVm();
}

export async function listGharbDiskImages(): Promise<{
  disks: GharbDiskImage[];
  availableBytes: number;
}> {
  requireGharbVm();
  return GharbVmNative.listDiskImages();
}

export async function createGharbDiskImage(
  name: string,
  sizeGiB: 32 | 64,
): Promise<{ disk: GharbDiskImage; availableBytes: number }> {
  requireGharbVm();
  return GharbVmNative.createDiskImage({ name, sizeGiB });
}

export async function deleteGharbDiskImage(
  id: string,
): Promise<{ deleted: boolean }> {
  requireGharbVm();
  return GharbVmNative.deleteDiskImage({ id });
}

export async function chooseGharbExternalDrive(): Promise<GharbExternalDriveStatus> {
  requireGharbVm();
  return GharbVmNative.chooseExternalDrive();
}

export async function getGharbExternalDriveStatus(): Promise<GharbExternalDriveStatus> {
  requireGharbVm();
  return GharbVmNative.getExternalDriveStatus();
}

export async function forgetGharbExternalDrive(): Promise<{ forgotten: boolean }> {
  requireGharbVm();
  return GharbVmNative.forgetExternalDrive();
}

export async function createGharbExternalDiskImage(sizeGiB: 32 | 64): Promise<{ disk: GharbExternalDisk; created: boolean }> {
  requireGharbVm();
  return GharbVmNative.createExternalDiskImage({ sizeGiB });
}

export async function chooseGharbWindowsIso(): Promise<GharbIsoStatus> {
  requireGharbVm();
  return GharbVmNative.chooseWindowsIso();
}

export async function getGharbWindowsIsoStatus(): Promise<GharbIsoStatus> {
  requireGharbVm();
  return GharbVmNative.getWindowsIsoStatus();
}

export async function forgetGharbWindowsIso(): Promise<{ forgotten: boolean }> {
  requireGharbVm();
  return GharbVmNative.forgetWindowsIso();
}

export async function getGharbExternalDiskStatus(): Promise<{ selected: boolean; name: string; sizeBytes: number; uri: string; randomAccess: boolean; ownedByGharb: boolean }> {
  requireGharbVm();
  return GharbVmNative.getExternalDiskStatus();
}

export async function chooseGharbExternalDiskImage(): Promise<{ selected: boolean; disk?: GharbExternalDisk; message?: string }> {
  requireGharbVm();
  return GharbVmNative.chooseExternalDiskImage();
}

export async function forgetGharbExternalDiskImage(): Promise<{ forgotten: boolean }> {
  requireGharbVm();
  return GharbVmNative.forgetExternalDiskImage();
}

export async function deleteGharbExternalDiskImage(): Promise<{ deleted: boolean }> {
  requireGharbVm();
  return GharbVmNative.deleteExternalDiskImage();
}

export async function getGharbVmConfig(): Promise<GharbVmConfig> {
  requireGharbVm();
  return GharbVmNative.getVmConfig();
}

export async function setGharbVmConfig(options: { ramMiB: number; cpuCores: number }): Promise<GharbVmConfig> {
  requireGharbVm();
  return GharbVmNative.setVmConfig(options);
}
