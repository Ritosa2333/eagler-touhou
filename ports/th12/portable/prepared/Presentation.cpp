#include "Convert.hpp"
#include <charconv>

namespace th12host::prepared {
namespace {

// The original browser package stores the title and ending banks as command
// words and separate PNGs. Recreate only missing files, following
// src/sdl-content.mjs. Every offset here is relative to its own ANM entry.
using Records = std::vector<const Json*>;

Records records(const Json& table, std::size_t index, std::size_t count) {
    require(table.is_object() && table.size() <= 65535, "invalid presentation records");
    Records result;
    // JS enumerates numerical keys in ascending order, even above 9.
    for (std::size_t i = 0; i < table.size(); ++i) {
        const auto& item = table.at(std::to_string(i));
        const auto entry = number(item.at("entry"));
        require(entry < count, "invalid entry index");
        if (entry == index)
            result.push_back(&item);
    }
    return result;
}

void script(Writer& w, const Json& item) {
    const auto base = w.data.size();
    for (const auto& c : array(item.at("commands"), 65535)) {
        const auto offset = number(c.at("offset"), 16 * 1024 * 1024);
        require(w.data.size() == base + offset, "discontinuous command");
        const auto& words = array(c.at("ints"), (65535 - 8) / 4);
        w.half(number(c.at("op"), 65534));
        w.half(8 + u32(words.size()) * 4);
        w.half(bits(c.at("time")));
        w.half(number(c.at("mask"), 65535));
        for (const auto& word : words)
            w.word(bits(word));
    }
    w.word(65535);
    w.word(0);
}

Bytes bank(const Json& meta, Files& files) {
    Writer w;
    const auto& entries = array(meta.at("entries"), 256);
    require(!entries.empty(), "empty ANM");
    for (std::size_t i = 0; i < entries.size(); ++i) {
        const auto& entry = entries[i];
        const auto sprites = records(meta.at("sprites"), i, entries.size());
        const auto scripts = records(meta.at("scripts"), i, entries.size());
        const auto base = w.data.size();
        w.word(7);
        w.half(u32(sprites.size()));
        w.half(u32(scripts.size()));
        w.half(0);
        w.half(number(entry.at("width"), 65535));
        w.half(number(entry.at("height"), 65535));
        w.half(entry.value("textureFormat", 1));
        const auto name_at = 64 + sprites.size() * 4 + scripts.size() * 8;
        w.word(u32(name_at));
        w.half(entry.value("xOffset", 0));
        w.half(entry.value("yOffset", 0));
        w.data.resize(base + name_at);
        w.append(text(entry.at("name")));
        w.data.resize((w.data.size() + 4) & ~std::size_t(3));
        for (std::size_t j = 0; j < sprites.size(); ++j) {
            const auto& s = *sprites[j];
            w.patch(base + 64 + j * 4, u32(w.data.size() - base));
            w.word(s.contains("sourceId") ? bits(s.at("sourceId")) : u32(j));
            for (const char* key : {"x", "y", "w", "h"})
                w.real(s.at(key).get<float>());
        }
        for (std::size_t j = 0; j < scripts.size(); ++j) {
            const auto& s = *scripts[j];
            const auto at = base + 64 + sprites.size() * 4 + j * 8;
            w.patch(at, s.contains("sourceId") ? bits(s.at("sourceId")) : u32(j));
            w.patch(at + 4, u32(w.data.size() - base));
            script(w, s);
        }
        require(w.data.size() <= 128 * 1024 * 1024, "oversized ANM");
        if (i + 1 < entries.size())
            w.patch(base + 36, u32(w.data.size() - base));
        if (entry.contains("image") && !entry.at("image").is_null()) {
            const auto& image = text(entry.at("image"));
            require(image.ends_with(".png") && files.contains(image), "missing ANM image");
            files.try_emplace("overrides/" + image, files.at(image));
        }
    }
    return std::move(w.data);
}

void ending(Files& files, const Json& section) {
    const auto& name = text(section.at("file"));
    require(name == "staff.msg" || (name.size() == 7 && name.front() == 'e' && name.ends_with(".msg") &&
                                    name.find_first_not_of("0123456789", 1) == 3),
            "invalid ending name");
    if (files.contains(name))
        return;
    Writer w;
    w.word(1);
    w.word(12);
    w.word(0);
    for (const auto& command : array(section.at("commands"), 65535)) {
        const auto& hex = text(command.at("payloadHex"));
        require(hex.size() <= 510 && hex.size() % 2 == 0, "invalid ending payload");
        w.half(number(command.at("time"), 65535));
        w.data.push_back(static_cast<std::uint8_t>(number(command.at("op"), 255)));
        w.data.push_back(static_cast<std::uint8_t>(hex.size() / 2));
        for (auto at = hex.data(); at != hex.data() + hex.size(); at += 2) {
            std::uint8_t byte;
            const auto result = std::from_chars(at, at + 2, byte, 16);
            require(result.ec == std::errc{} && result.ptr == at + 2, "invalid ending byte");
            w.data.push_back(byte);
        }
    }
    files.emplace(name, std::move(w.data));
}

} // namespace

void presentation(Files& files, const Json& atlases, const Json& menu) {
    const auto& extra = menu.at("atlases");
    for (const auto* group : {&atlases, &extra}) {
        require(group->is_object() && group->size() <= 256, "invalid atlas index");
        for (const auto& [name, meta] : group->items()) {
            require(!name.empty() &&
                        name.find_first_not_of(
                            "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") == name.npos,
                    "invalid atlas name");
            const auto file = name + ".anm";
            if (files.contains(file) || (group == &atlases && extra.contains(name)))
                continue;
            files.emplace(file, bank(meta, files));
        }
    }
    for (const auto& section : array(menu.at("endings"), 12))
        ending(files, section);
    ending(files, menu.at("credits"));
    require(files.contains("sig.anm") && files.contains("ascii.anm"), "missing opening ANM");
}

} // namespace th12host::prepared
