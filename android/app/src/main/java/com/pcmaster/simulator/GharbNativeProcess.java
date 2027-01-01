package com.pcmaster.simulator;

/**
 * Small native process helper used to pass Android SAF file descriptors to QEMU.
 * The child process inherits only the explicitly supplied storage descriptors.
 */
public final class GharbNativeProcess {
    static {
        System.loadLibrary("gharbprocess");
    }

    private GharbNativeProcess() {}

    public static native int start(
            String executable,
            String[] arguments,
            String[] environment,
            String workingDirectory,
            int[] inheritedFileDescriptors,
            int logFileDescriptor);

    /** Returns -1 while running, an exit code when reaped, or -2 when gone/unknown. */
    public static native int poll(int pid);

    /** Stops the QEMU process group and waits for it to exit. */
    public static native int stop(int pid);
}
