#include "Convert.hpp"

namespace th12host::prepared {
namespace {

Bytes platform(const Files& files, const Json& atlases, const Json& menu, const Json& sounds, const Json& camera) {
    const auto& types = array(atlases.at("bullet").at("types"), 31);
    require(types.size() == 31 && array(sounds, 60).size() == 60, "incomplete platform tables");
    Writer w;
    w.append("TH12META");
    w.word(1);
    w.real(camera.value("near", 30.f));
    w.real(camera.value("far", 1800.f));
    w.word(u32(types.size()));
    for (const auto& type : types) {
        w.word(bits(type.at("script")));
        const auto& colors = array(type.at("colors"), 16);
        require(colors.size() == 16, "incomplete bullet colors");
        for (const auto& color : colors)
            for (const auto* field : {"sprite", "spawnSprite", "cancelSprite"})
                w.word(bits(color.at(field)));
        w.real(type.at("size").get<float>());
        w.word(bits(type.at("flags")));
    }
    w.word(u32(sounds.size()));
    for (const auto& sound : sounds) {
        const auto& name = text(sound.at("file"));
        require(name.ends_with(".wav") && files.contains(name), "missing sound");
        w.word(number(sound.at("id")));
        w.word(bits(sound.at("volume")));
        w.word(sound.at("loop").get<bool>());
        w.string(sound.at("file"));
    }
    const auto& warning = array(menu.at("musicWarning").at("lines"), 64);
    w.word(u32(warning.size()));
    for (const auto& line : warning)
        w.string(line);
    return std::move(w.data);
}

Bytes comments(const Json& menu) {
    Writer w;
    const auto& tracks = array(menu.at("musicComments"), 64);
    w.append("TH12MUS1");
    w.word(u32(tracks.size()));
    for (const auto& track : tracks) {
        for (const auto* field : {"id", "label", "title"})
            w.string(track.at(field));
        const auto& lines = array(track.at("lines"), 64);
        w.word(u32(lines.size()));
        for (const auto& line : lines)
            w.string(line);
    }
    return std::move(w.data);
}

Bytes format(const Json& music) {
    Writer w;
    u32 offset = 0;
    for (const auto& track : array(music, 64)) {
        const auto name = text(track.at("id")) + ".wav";
        const auto rate = track.value("sampleRate", 44100u);
        require(name.size() < 16 && track.value("channels", 2u) == 2 && rate && rate <= UINT32_MAX / 4,
                "invalid track format");
        const auto start = std::round(track.at("loopStart").get<double>() * rate) * 4;
        const auto end = std::round(track.at("loopEnd").get<double>() * rate) * 4;
        require(start >= 0 && end > start && end <= UINT32_MAX - offset, "invalid loop points");
        w.append(name);
        w.data.resize(w.data.size() + 16 - name.size());
        w.word(offset);
        w.word(u32(end));
        w.word(u32(start));
        w.word(u32(end));
        w.half(1);
        w.half(2);
        w.word(rate);
        w.word(rate * 4);
        w.half(4);
        w.half(16);
        w.word(0); // Last four bytes of the 52-byte record are reserved.
        offset += u32(end);
    }
    return std::move(w.data);
}

} // namespace

void tables(Files& files, const Json& atlases, const Json& menu, const Json& sounds, const Json& music,
            const Json& camera) {
    files["native-tables.bin"] = platform(files, atlases, menu, sounds, camera);
    files["native-music.bin"] = comments(menu);
    files["thbgm.fmt"] = format(music);
    // The native language loader applies a separately verified pack after
    // reading the original assets. No translations ship in the base container.
    Writer w;
    w.append("TH12LOC2");
    w.word(0);
    w.word(0);
    w.word(0);
    files["native-translations.bin"] = std::move(w.data);
}

} // namespace th12host::prepared
