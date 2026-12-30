#include <eagler/io/SdlCallbackLaunch.hpp>
#include <cassert>
#include <vector>

using Launch = eagler::io::SdlCallbackLaunch;

static std::string parse(const std::vector<std::string>& options, bool scoped = true) {
    std::vector<std::string> arguments{"game", "--archive", "data.dat", "--content", "bin"};
    arguments.insert(arguments.end(), options.begin(), options.end());
    std::vector<char*> argv;
    for (auto& argument : arguments) argv.push_back(argument.data());
    Launch launch;
    const auto argc = static_cast<int>(argv.size());
    const bool ok = scoped ? launch.Parse(argc, argv.data(), Launch::SaveScope::Language)
                           : launch.Parse(argc, argv.data());
    return ok ? launch.save : std::string{};
}

int main() {
    const auto root = std::filesystem::absolute(u8"save \u5b58\u6863");
    const auto path = Launch::Path(root);
    const auto jp = Launch::Path(root / "jp") + "/";
    const auto chs = Launch::Path(root / "chs") + "/";
    assert(parse({"--save", path, "--save-language", "jp"}) == jp);
    assert(parse({"--save-language", "chs", "--save", path + "/"}) == chs);
    assert(parse({"--save", jp}) == jp);
    assert(parse({"--save", path}, false) == path + "/");
    assert(parse({"--save", path, "--save-language", "jp"}, false).empty());

    assert(parse({"--save-language", "jp"}).empty());
    assert(parse({"--save", path, "--save-language"}).empty());
    assert(parse({"--save", path, "--save-language", "jp", "--save-language", "chs"}).empty());
    for (const auto* value : {"", "en", "..", "../jp", "jp/chs", "chs\\jp", "/jp"})
        assert(parse({"--save", path, "--save-language", value}).empty());
}
