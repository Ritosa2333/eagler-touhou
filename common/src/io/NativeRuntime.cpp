#include <eagler/io/NativeRuntime.hpp>
#include <eagler/io/OutputPath.hpp>
#include <eagler/io/SdlReadFile.hpp>
#include <nlohmann/json.hpp>
#include <openssl/evp.h>
#ifdef _WIN32
#include <windows.h>
#elif defined(__linux__)
#include <fcntl.h>
#include <unistd.h>
#endif
#include <algorithm>
#include <cctype>
#include <set>
#include <stdexcept>

namespace eagler::io {
namespace {
namespace fs = std::filesystem;
using Json = nlohmann::json;
constexpr auto Schema = "eagler-touhou/native-runtime/1";
constexpr auto Metadata = "native-runtime.json";
constexpr std::size_t MaxMetadata = 1024 * 1024;
void require(bool valid, const std::string& message) {
    if (!valid) throw std::runtime_error("Native Runtime: " + message);
}
class Digest {
    std::unique_ptr<EVP_MD_CTX, decltype(&EVP_MD_CTX_free)> context{EVP_MD_CTX_new(), EVP_MD_CTX_free};
public:
    Digest() { require(context && EVP_DigestInit_ex(context.get(), EVP_sha256(), nullptr) == 1, "cannot initialize SHA-256"); }
    void update(const void* data, std::size_t size) {
        require(EVP_DigestUpdate(context.get(), data, size) == 1, "cannot update SHA-256");
    }
    std::string finish() {
        unsigned char bytes[EVP_MAX_MD_SIZE]; unsigned size = 0;
        require(EVP_DigestFinal_ex(context.get(), bytes, &size) == 1 && size == 32, "cannot finish SHA-256");
        std::string result; result.reserve(64);
        for (unsigned i = 0; i < size; ++i) {
            result += "0123456789abcdef"[bytes[i] >> 4]; result += "0123456789abcdef"[bytes[i] & 15];
        }
        return result;
    }
};
std::string hash(const std::string& text) { Digest digest; digest.update(text.data(), text.size()); return digest.finish(); }
bool safe_path(const std::string& path) {
    if (path.empty() || path.size() > 256) return false;
    std::size_t start = 0;
    while (start < path.size()) {
        const auto end = path.find('/', start), stop = end == std::string::npos ? path.size() : end;
        if (stop == start || !std::isalnum(static_cast<unsigned char>(path[start])) || path[stop - 1] == '.' || path[stop - 1] == ' ') return false;
        for (auto i = start; i < stop; ++i) {
            const auto c = static_cast<unsigned char>(path[i]);
            if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '.' || c == '_' || c == '+' || c == '-' || c == ' ')) return false;
        }
        if (end == std::string::npos) return true;
        start = end + 1;
    }
    return false;
}
bool valid_target(const std::string& target) {
    const auto split = target.find('-');
    if (!split || split == std::string::npos) return false;
    const auto architecture = target.substr(split + 1);
    return (architecture == "x86" || architecture == "x64" || architecture == "arm64" || architecture == "arm") &&
        target.front() >= 'a' && target.front() <= 'z' &&
        std::all_of(target.begin(), target.begin() + split, [](char c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_'; });
}
fs::path payload_path(const fs::path& root, const std::string& name) {
    const auto path = fs::canonical(root / fs::u8path(name));
    const auto relative = path.lexically_relative(root);
    require(!relative.empty() && !relative.is_absolute() && *relative.begin() != "..", "payload escapes its root");
    require(fs::is_regular_file(path), "payload is not a regular file");
    return path;
}
void verify_file(const fs::path& path, std::uint64_t size, const std::string& expected) {
    std::unique_ptr<SDL_IOStream, decltype(&SDL_CloseIO)> stream(SDL_IOFromFile(path.u8string().c_str(), "rb"), SDL_CloseIO);
    require(bool(stream) && SDL_GetIOSize(stream.get()) == static_cast<Sint64>(size), "file size mismatch: " + path.u8string());
    Digest digest; std::array<unsigned char, 64 * 1024> bytes;
    for (std::uint64_t remaining = size; remaining;) {
        const auto count = SDL_ReadIO(stream.get(), bytes.data(), std::min<std::uint64_t>(remaining, bytes.size()));
        require(count != 0, "cannot read payload: " + path.u8string());
        digest.update(bytes.data(), count); remaining -= count;
    }
    require(SDL_GetIOSize(stream.get()) == static_cast<Sint64>(size) && digest.finish() == expected, "file digest mismatch: " + path.u8string());
}
}

NativeRuntime ReadNativeRuntime(const fs::path& directory, const fs::path& program,
                               std::string_view product, std::string_view target) {
    const auto root = fs::canonical(directory);
    const auto descriptor = payload_path(root, Metadata);
    std::vector<std::uint8_t> bytes;
    require(ReadSdlFile(descriptor.u8string().c_str(), bytes, MaxMetadata), "cannot read prepared package declaration");
    const auto metadata = Json::parse(bytes.begin(), bytes.end());
    require(metadata.at("schema") == Schema && metadata.at("product") == std::string(product), "product or schema mismatch");
    const auto& variants = metadata.at("variants");
    require(variants.is_array() && !variants.empty() && variants.size() <= 16, "invalid target set");
    std::vector<const Json*> ordered;
    std::set<std::string> targets;
    const Json* selected = nullptr;
    std::size_t count = 0;
    for (const auto& variant : variants) {
        const auto name = variant.at("target").get<std::string>();
        const auto entry = variant.at("entry").get<std::string>();
        require(valid_target(name) && targets.insert(name).second && safe_path(entry), "invalid target or entry");
        const auto& files = variant.at("files");
        require(files.is_array() && !files.empty(), "empty file set");
        std::set<std::string> paths; bool found = false;
        for (const auto& file : files) {
            const auto path = file.at("path").get<std::string>();
            auto key = path;
            if (name.rfind("windows-", 0) == 0) std::transform(key.begin(), key.end(), key.begin(), [](unsigned char c) { return char(std::tolower(c)); });
            const auto digest = file.at("sha256").get<std::string>();
            require(safe_path(path) && key != Metadata && paths.insert(key).second && file.at("bytes").is_number_unsigned() &&
                file.at("bytes").get<std::uint64_t>() > 0 && file.at("bytes").get<std::uint64_t>() <= 9007199254740991ULL &&
                digest.size() == 64 && std::all_of(digest.begin(), digest.end(), [](char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); }), "invalid file identity");
            found |= path == entry;
        }
        count += files.size(); require(found && count <= 2048, "entry outside file set or too many files");
        ordered.push_back(&variant);
        if (name == target) selected = &variant;
    }
    require(selected != nullptr, "target mismatch");
    std::sort(ordered.begin(), ordered.end(), [](const Json* a, const Json* b) { return a->at("target").get<std::string>() < b->at("target").get<std::string>(); });
    Json entries = Json::array(), declaration = Json::array();
    for (const auto* variant : ordered) declaration.push_back({variant->at("target"), variant->at("entry")});
    Json identity = {Schema, std::string(product), declaration};
    std::string compatible_generation;
    std::vector<std::uint32_t> compatible_build;
    if (const auto compatibility = metadata.find("compatibility"); compatibility != metadata.end()) {
        compatible_generation = compatibility->at("generation").get<std::string>();
        require(compatible_generation.size() == 64 && std::all_of(compatible_generation.begin(), compatible_generation.end(),
            [](char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); }), "invalid compatibility generation");
        const auto& words = compatibility->at("buildWords");
        require(words.is_array() && (words.size() == 3 || words.size() == 4), "invalid compatibility build");
        for (const auto& word : words) {
            require(word.is_number_unsigned() && word.get<std::uint64_t>() <= UINT32_MAX, "invalid compatibility build word");
            compatible_build.push_back(word.get<std::uint32_t>());
        }
        identity.push_back({compatible_generation, compatible_build});
    }
    const auto header = identity.dump();
    entries.push_back({Metadata, header.size(), hash(header)});
    for (const auto* variant : ordered) for (const auto& file : variant->at("files"))
        entries.push_back({variant->at("target").get<std::string>() + "/" + file.at("path").get<std::string>(), file.at("bytes"), file.at("sha256")});
    std::sort(entries.begin(), entries.end(), [](const Json& a, const Json& b) { return a[0].get<std::string>() < b[0].get<std::string>(); });
    NativeRuntime result; result.generation = hash(entries.dump());
    result.inputs = {descriptor, root / "release-manifest.json", root / "deployment.json", root / "checksums.txt"};
    require(metadata.at("generation") == result.generation, "generation mismatch");
    require(EquivalentFiles(payload_path(root, selected->at("entry").get<std::string>()), program), "entry does not identify the running program");
    for (const auto& file : selected->at("files")) {
        const auto path = payload_path(root, file.at("path").get<std::string>());
        verify_file(path, file.at("bytes").get<std::uint64_t>(), file.at("sha256").get<std::string>());
        result.inputs.push_back(path);
    }
    result.runtimeGeneration = compatible_generation.empty() ? result.generation : compatible_generation;
    if (compatible_build.empty())
        for (std::size_t i = 0; i < result.build.size(); ++i) result.build[i] = std::stoul(result.generation.substr(i * 8, 8), nullptr, 16);
    else std::copy(compatible_build.begin(), compatible_build.end(), result.build.begin());
    return result;
}

bool NativeRuntime::OutputAliases(const fs::path& output) const {
    return std::any_of(inputs.begin(), inputs.end(), [&](const fs::path& input) { return OutputAliasesInput(output, {input}); });
}

NativeRuntime ReadAndroidRoomRuntime(const char* asset) {
    std::vector<std::uint8_t> bytes;
    require(ReadSdlFile(asset, bytes, 4096), "cannot read Android room identity");
    const auto document = Json::parse(bytes);
    NativeRuntime runtime;
    runtime.runtimeGeneration = document.at("runtimeGeneration").get<std::string>();
    require(runtime.runtimeGeneration.size() == 64 &&
        runtime.runtimeGeneration.find_first_not_of("0123456789abcdef") == std::string::npos,
        "invalid Android room generation");
    const auto& words = document.at("buildWords");
    require(words.is_array() && words.size() == runtime.build.size(), "invalid Android room build length");
    for (std::size_t i = 0; i < runtime.build.size(); ++i) {
        require(words[i].is_number_unsigned() && words[i].get<std::uint64_t>() <= UINT32_MAX,
            "invalid Android room build word");
        runtime.build[i] = words[i].get<std::uint32_t>();
    }
    runtime.generation = runtime.runtimeGeneration;
    return runtime;
}

std::array<std::uint32_t, 2> RoomSessionIdentity(std::string_view identity) {
    Digest digest;
    digest.update(identity.data(), identity.size());
    const auto hex = digest.finish();
    std::array<std::uint32_t, 2> words{};
    for (std::size_t i = 0; i < 8; ++i)
        words[i / 4] |= std::uint32_t(std::stoul(hex.substr(i * 2, 2), nullptr, 16)) << (8 * (i % 4));
    if (!words[1]) words[1] = 1;
    return words;
}

NativeRuntime ReadDesktopNativeRuntime(std::string_view product, std::string_view target) {
    fs::path program;
#ifdef _WIN32
    wchar_t module[32768]; const auto length = GetModuleFileNameW(nullptr, module, DWORD(std::size(module)));
    require(length && length < std::size(module), "cannot locate the running program"); program = fs::path(module);
#elif defined(__linux__)
    struct ProgramFile {
        int descriptor = ::open("/proc/self/exe", O_RDONLY | O_CLOEXEC);
        ~ProgramFile() { if (descriptor >= 0) ::close(descriptor); }
    } module;
    require(module.descriptor >= 0, "cannot open the running program");
    program = fs::path("/proc/self/fd") / std::to_string(module.descriptor);
#else
    throw std::runtime_error("Native Runtime: this desktop platform must provide its package root and module");
#endif
    const auto installed = fs::canonical(program);
    return ReadNativeRuntime(installed.parent_path().parent_path(), program, product, target);
}
}
