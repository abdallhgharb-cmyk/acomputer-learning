#include <jni.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <string>
#include <vector>
#include <unistd.h>
#include <sys/types.h>
#include <sys/wait.h>

namespace {

std::string toString(JNIEnv* env, jstring value) {
    if (value == nullptr) return {};
    const char* chars = env->GetStringUTFChars(value, nullptr);
    if (chars == nullptr) return {};
    std::string result(chars);
    env->ReleaseStringUTFChars(value, chars);
    return result;
}

std::vector<std::string> toStringVector(JNIEnv* env, jobjectArray values) {
    std::vector<std::string> result;
    if (values == nullptr) return result;
    const jsize count = env->GetArrayLength(values);
    result.reserve(static_cast<size_t>(count));
    for (jsize i = 0; i < count; ++i) {
        auto value = static_cast<jstring>(env->GetObjectArrayElement(values, i));
        result.push_back(toString(env, value));
        if (value != nullptr) env->DeleteLocalRef(value);
    }
    return result;
}

std::vector<char*> makePointers(std::vector<std::string>& values) {
    std::vector<char*> result;
    result.reserve(values.size() + 1);
    for (auto& value : values) result.push_back(const_cast<char*>(value.c_str()));
    result.push_back(nullptr);
    return result;
}

bool processExists(pid_t pid) {
    if (kill(pid, 0) == 0) return true;
    return errno == EPERM;
}

}  // namespace

extern "C" JNIEXPORT jint JNICALL
Java_com_pcmaster_simulator_GharbNativeProcess_start(
    JNIEnv* env,
    jclass,
    jstring executableValue,
    jobjectArray argumentsValue,
    jobjectArray environmentValue,
    jstring workingDirectoryValue,
    jintArray inheritedFileDescriptorsValue,
    jint logFileDescriptor) {

    std::string executable = toString(env, executableValue);
    std::string workingDirectory = toString(env, workingDirectoryValue);
    if (executable.empty()) return -EINVAL;
    if (access(executable.c_str(), X_OK) != 0) return -errno;

    std::vector<std::string> argumentStrings;
    argumentStrings.push_back(executable);
    auto suppliedArguments = toStringVector(env, argumentsValue);
    argumentStrings.insert(argumentStrings.end(), suppliedArguments.begin(), suppliedArguments.end());

    std::vector<std::string> environmentStrings = toStringVector(env, environmentValue);
    auto argv = makePointers(argumentStrings);
    auto envp = makePointers(environmentStrings);

    std::vector<jint> inheritedFds;
    if (inheritedFileDescriptorsValue != nullptr) {
        const jsize count = env->GetArrayLength(inheritedFileDescriptorsValue);
        inheritedFds.resize(static_cast<size_t>(count));
        if (count > 0) {
            env->GetIntArrayRegion(inheritedFileDescriptorsValue, 0, count, inheritedFds.data());
            if (env->ExceptionCheck()) return -EINVAL;
        }
    }

    const pid_t pid = fork();
    if (pid < 0) return -errno;

    if (pid == 0) {
        // Keep the SAF file descriptors open across exec so QEMU can open /proc/self/fd/N.
        (void)setpgid(0, 0);
        for (const jint fd : inheritedFds) {
            if (fd < 0) continue;
            const int flags = fcntl(fd, F_GETFD);
            if (flags >= 0) (void)fcntl(fd, F_SETFD, flags & ~FD_CLOEXEC);
        }

        if (logFileDescriptor >= 0) {
            (void)dup2(logFileDescriptor, STDOUT_FILENO);
            (void)dup2(logFileDescriptor, STDERR_FILENO);
            if (logFileDescriptor > STDERR_FILENO) close(logFileDescriptor);
        }

        if (!workingDirectory.empty() && chdir(workingDirectory.c_str()) != 0) {
            const char message[] = "GHARB QEMU runner: unable to change working directory.\n";
            (void)write(STDERR_FILENO, message, sizeof(message) - 1);
            _exit(126);
        }

        execve(executable.c_str(), argv.data(), envp.data());
        const char message[] = "GHARB QEMU runner: execve failed.\n";
        (void)write(STDERR_FILENO, message, sizeof(message) - 1);
        _exit(127);
    }

    return static_cast<jint>(pid);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_pcmaster_simulator_GharbNativeProcess_poll(JNIEnv*, jclass, jint rawPid) {
    if (rawPid <= 0) return -2;
    const pid_t pid = static_cast<pid_t>(rawPid);
    int status = 0;
    const pid_t result = waitpid(pid, &status, WNOHANG);
    if (result == 0) return -1;  // Still running.
    if (result == pid) {
        if (WIFEXITED(status)) return WEXITSTATUS(status);
        if (WIFSIGNALED(status)) return 128 + WTERMSIG(status);
        return -2;
    }
    if (result < 0 && errno == ECHILD) return processExists(pid) ? -1 : -2;
    return -2;
}

extern "C" JNIEXPORT jint JNICALL
Java_com_pcmaster_simulator_GharbNativeProcess_stop(JNIEnv*, jclass, jint rawPid) {
    if (rawPid <= 0) return -EINVAL;
    const pid_t pid = static_cast<pid_t>(rawPid);

    if (kill(-pid, SIGTERM) != 0) (void)kill(pid, SIGTERM);

    int status = 0;
    for (int attempt = 0; attempt < 40; ++attempt) {
        const pid_t result = waitpid(pid, &status, WNOHANG);
        if (result == pid || (result < 0 && errno == ECHILD && !processExists(pid))) return 0;
        usleep(100000);
    }

    (void)kill(-pid, SIGKILL);
    (void)kill(pid, SIGKILL);
    (void)waitpid(pid, &status, 0);
    return 0;
}
