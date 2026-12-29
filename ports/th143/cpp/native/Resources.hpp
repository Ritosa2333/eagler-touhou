#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <vector>
#include <nlohmann/json.hpp>

namespace th143 {
using Bytes = std::vector<uint8_t>;
using Json = nlohmann::json;
Bytes readFile(const std::string& path, size_t limit = 256 * 1024 * 1024);
void writeFile(const std::string& path, const Bytes& bytes);

// One archive, one set of immutable script modules. Only low-frequency
// metadata uses JSON. Textures, archives and packed stages stay binary.
class Resources {
    struct Engine;
    std::unique_ptr<Engine> engine;
public:
    explicit Resources(const Bytes& codepages);
    ~Resources();
    Bytes loadPreview(const std::string& folder,int day,int scene);
    void savePreview(const std::string& folder,int day,int scene,const Bytes& pixels);
    Json metadata(const char* operation, const Json& args = nullptr, const Bytes& data = {});
    Bytes binary(const char* operation, const Json& args = nullptr, const Bytes& data = {});
};
}
