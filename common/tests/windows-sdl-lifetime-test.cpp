// Exercise the Windows device notification owner without opening a game window.
#include <SDL3/SDL.h>
#include <windows.h>
#include <tlhelp32.h>
#include <winternl.h>
#include <processsnapshot.h>
#include <bcrypt.h>

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

namespace {
struct Counts { int events = 0, handles = 0; };
volatile int active_cycle = 0;
volatile const char* active_phase = "startup";

void check(DWORD error) {
    if (error == ERROR_SUCCESS) return;
    std::fprintf(stderr, "Windows handle snapshot failed (%lu)\n", error);
    std::exit(2);
}

std::string Location(const void* address) {
    HMODULE base = nullptr;
    char path[MAX_PATH] = "unknown";
    auto offset = reinterpret_cast<std::uintptr_t>(address);
    if (GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                           static_cast<LPCSTR>(address), &base) && base) {
        GetModuleFileNameA(base, path, MAX_PATH);
        offset -= reinterpret_cast<std::uintptr_t>(base);
    }
    const char* name = std::strrchr(path, '\\');
    char text[MAX_PATH + 32];
    std::snprintf(text, sizeof(text), "%s+0x%llx", name ? name + 1 : path,
                  static_cast<unsigned long long>(offset));
    return text;
}

LONG WINAPI ReportCrash(PEXCEPTION_POINTERS info) {
    const auto* rec = info->ExceptionRecord;
    std::fprintf(stderr, "fatal exception 0x%08lX at %s (cycle=%d phase=%s",
                 static_cast<unsigned long>(rec->ExceptionCode),
                 Location(rec->ExceptionAddress).c_str(),
                 static_cast<int>(active_cycle),
                 active_phase ? active_phase : "?");
    if (rec->ExceptionCode == EXCEPTION_ACCESS_VIOLATION && rec->NumberParameters >= 2) {
        std::fprintf(stderr, " access=%llu addr=0x%llx",
                     static_cast<unsigned long long>(rec->ExceptionInformation[0]),
                     static_cast<unsigned long long>(rec->ExceptionInformation[1]));
    }
    std::fputs(")\n", stderr);
    void* frames[48]{};
    const auto count = RtlCaptureStackBackTrace(0, 48, frames, nullptr);
    for (USHORT index = 0; index < count; ++index)
        std::fprintf(stderr, "  %u %s\n", index, Location(frames[index]).c_str());
    std::fflush(stderr);
    return EXCEPTION_CONTINUE_SEARCH;
}

std::string FileDigest(const char* path) {
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    unsigned char buffer[65536], digest[32]{};
    std::string result = "unavailable";
    if (BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0) >= 0 &&
        BCryptCreateHash(algorithm, &hash, nullptr, 0, nullptr, 0, 0) >= 0) {
        bool complete = false;
        if (FILE* file = std::fopen(path, "rb")) {
            complete = true;
            size_t size;
            while ((size = std::fread(buffer, 1, sizeof(buffer), file)) > 0)
                if (BCryptHashData(hash, buffer, static_cast<ULONG>(size), 0) < 0) { complete = false; break; }
            std::fclose(file);
        }
        if (complete && BCryptFinishHash(hash, digest, sizeof(digest), 0) >= 0) {
            static constexpr char digits[] = "0123456789abcdef";
            result.clear();
            for (const auto byte : digest) { result += digits[byte >> 4]; result += digits[byte & 15]; }
        }
    }
    if (hash) BCryptDestroyHash(hash);
    if (algorithm) BCryptCloseAlgorithmProvider(algorithm, 0);
    return result;
}

const char* CompilerTag() {
#if defined(_MSC_VER)
    return "MSVC";
#elif defined(__VERSION__)
    return __VERSION__;
#else
    return "unknown";
#endif
}

// Record the library this process actually loaded, not the one a search path offers first.
void DescribeRuntime() {
    const int ver = SDL_GetVersion();
    char path[MAX_PATH] = "static";
    const HMODULE module = GetModuleHandleA("SDL3.dll");
    if (module) GetModuleFileNameA(module, path, MAX_PATH);
    std::printf("SDL %d.%d.%d %s | %s %s | %s | sha256 %s\n",
                SDL_VERSIONNUM_MAJOR(ver), SDL_VERSIONNUM_MINOR(ver), SDL_VERSIONNUM_MICRO(ver),
                SDL_GetRevision(), CompilerTag(), sizeof(void*) == 8 ? "x64" : "x86", path,
                module ? FileDigest(path).c_str() : "n/a");
}

int ThreadCount() {
    int count = 0;
    const HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
    if (snapshot == INVALID_HANDLE_VALUE) return -1;
    THREADENTRY32 entry{};
    entry.dwSize = sizeof(entry);
    const auto process = GetCurrentProcessId();
    for (BOOL more = Thread32First(snapshot, &entry); more; more = Thread32Next(snapshot, &entry))
        if (entry.th32OwnerProcessID == process) ++count;
    CloseHandle(snapshot);
    return count;
}

Counts Snapshot() {
    const auto process = GetCurrentProcess();
    HPSS snapshot{};
    HPSSWALK marker{};
    // Type-specific PSS capture races with handles closing during SDL teardown
    // on Windows Server 2022. Snapshot just our handle values, then query the
    // current type of each live handle. Never inspect the object name or payload.
    static const auto queryType = reinterpret_cast<decltype(&NtQueryObject)>(
        GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryObject"));
    if (!queryType) check(ERROR_PROC_NOT_FOUND);
    check(PssCaptureSnapshot(process, PSS_CAPTURE_HANDLES, 0, &snapshot));
    check(PssWalkMarkerCreate(nullptr, &marker));
    Counts counts;
    PSS_HANDLE_ENTRY entry{};
    for (;;) {
        const auto result = PssWalkSnapshot(snapshot, PSS_WALK_HANDLES, marker, &entry, sizeof(entry));
        if (result == ERROR_NO_MORE_ITEMS) break;
        check(result);
        ++counts.handles;
        struct { PUBLIC_OBJECT_TYPE_INFORMATION info; wchar_t buffer[256]; } type{};
        const auto status = queryType(entry.Handle, ObjectTypeInformation, &type, sizeof(type), nullptr);
        if (static_cast<DWORD>(status) == STATUS_INVALID_HANDLE) continue; // Already closed.
        if (status < 0) {
            std::fprintf(stderr, "Handle type query failed (0x%08lX)\n", static_cast<DWORD>(status));
            std::exit(2);
        }
        const auto& name = type.info.TypeName;
        constexpr wchar_t event[] = L"Event";
        constexpr auto bytes = sizeof(event) - sizeof(wchar_t);
        if (name.Length == bytes && std::memcmp(name.Buffer, event, bytes) == 0) ++counts.events;
    }
    check(PssWalkMarkerFree(marker));
    check(PssFreeSnapshot(process, snapshot));
    return counts;
}
}

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::setvbuf(stderr, nullptr, _IONBF, 0);
    SetUnhandledExceptionFilter(ReportCrash);
    constexpr int warmup = 4, cycles = 12;
    int first = 0, previous = 0, increases = 0;
    for (int cycle = 1; cycle <= warmup + cycles; ++cycle) {
        active_cycle = cycle;
        active_phase = "init-gamepad";
        if (!SDL_InitSubSystem(SDL_INIT_GAMEPAD)) {
            std::fprintf(stderr, "SDL gamepad initialization failed: %s\n", SDL_GetError());
            return 2;
        }
        if (cycle == 1) {
            active_phase = "describe-runtime";
            DescribeRuntime();
        }
        active_phase = "quit";
        SDL_Quit();
        if (SDL_WasInit(0)) return 2;
        if (cycle < warmup) continue;
        active_phase = "snapshot";
        const auto counts = Snapshot();
        std::printf("cycle %d | %d events | %d threads | %d handles\n",
                    cycle, counts.events, ThreadCount(), counts.handles);
        if (cycle == warmup) first = counts.events;
        else if (counts.events > previous) ++increases;
        previous = counts.events;
    }
    active_phase = "exit";
    // Allow occasional background activity. An unreleased hotplug event adds
    // one handle on each init/quit pair, even when worker threads have exited.
    if (first == 0) return 2;
    if (increases >= cycles - 1 && previous - first >= cycles - 2) {
        std::fputs("SDL device notification events accumulate after shutdown\n", stderr);
        return 1;
    }
    return 0;
}
