// JNI bridge into the Node.js runtime bundled by nodejs-mobile.
// Mirrors the upstream nodejs-mobile sample: MainActivity.startNodeWithArguments(String[]) blocks
// the calling thread until the Node event loop exits (the app never restarts Node in-process).
#include <jni.h>
#include <string>
#include <vector>
#include <android/log.h>
#include <node.h>

#define LOG_TAG "Tele2DriveNode"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

extern "C" JNIEXPORT jint JNICALL
Java_com_freecode_tele2drive_MainActivity_startNodeWithArguments(
        JNIEnv *env, jobject /* this */, jobjectArray arguments) {
    if (arguments == nullptr) return -1;
    const jsize argc = env->GetArrayLength(arguments);
    std::vector<std::string> storage;
    storage.reserve(static_cast<size_t>(argc));
    for (jsize i = 0; i < argc; i++) {
        jstring arg = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        if (arg == nullptr) {
            storage.emplace_back("");
            continue;
        }
        const char *utf = env->GetStringUTFChars(arg, nullptr);
        storage.emplace_back(utf ? utf : "");
        if (utf) env->ReleaseStringUTFChars(arg, utf);
        env->DeleteLocalRef(arg);
    }
    std::vector<char *> argv;
    argv.reserve(storage.size() + 1);
    for (auto &s : storage) argv.push_back(const_cast<char *>(s.c_str()));
    argv.push_back(nullptr); // node::Start expects a NULL-terminated argv

    LOGI("starting node (%d arguments)", static_cast<int>(argc));
    int result = node::Start(argc, argv.data());
    LOGI("node exited with result %d", result);
    return static_cast<jint>(result);
}
