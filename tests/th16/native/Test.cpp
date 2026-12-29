// th16 原生参考用例公共件的实现：黄金 JSON 的递归下降解析与文件读取。
//
// 职责与生命周期：无全局状态；每个用例进程读取一次黄金。
// 与相邻用例的关系：被 tests/th16/native/CoreTests.cmake 编成 th16_test_support，供全部用例链接。
#include "Test.hpp"

#include <charconv>
#include <cstdio>
#include <fstream>
#include <iterator>

namespace th16test {
namespace {

struct Parser {
    std::string_view text;
    std::size_t at = 0;

    void spaces() {
        while (at < text.size() && (text[at] == ' ' || text[at] == '\t' || text[at] == '\n' || text[at] == '\r')) ++at;
    }
    bool literal(const char* word) {
        const std::string_view rest = text.substr(at);
        if (rest.substr(0, std::char_traits<char>::length(word)) != word) return false;
        at += std::char_traits<char>::length(word);
        return true;
    }
    static void utf8(std::string& out, unsigned code) {
        if (code < 0x80) {
            out.push_back(char(code));
        } else if (code < 0x800) {
            out.push_back(char(0xc0 | (code >> 6)));
            out.push_back(char(0x80 | (code & 0x3f)));
        } else if (code < 0x10000) {
            out.push_back(char(0xe0 | (code >> 12)));
            out.push_back(char(0x80 | ((code >> 6) & 0x3f)));
            out.push_back(char(0x80 | (code & 0x3f)));
        } else {
            out.push_back(char(0xf0 | (code >> 18)));
            out.push_back(char(0x80 | ((code >> 12) & 0x3f)));
            out.push_back(char(0x80 | ((code >> 6) & 0x3f)));
            out.push_back(char(0x80 | (code & 0x3f)));
        }
    }
    static unsigned hex4(std::string_view digits) {
        unsigned value = 0;
        for (char digit : digits) {
            value *= 16;
            if (digit >= '0' && digit <= '9') value += unsigned(digit - '0');
            else if (digit >= 'a' && digit <= 'f') value += unsigned(digit - 'a' + 10);
            else value += unsigned(digit - 'A' + 10);
        }
        return value;
    }
    bool string(std::string& out) {
        out.clear();
        if (at >= text.size() || text[at] != '"') return false;
        ++at;
        for (;;) {
            if (at >= text.size()) return false;
            const char c = text[at++];
            if (c == '"') return true;
            if (static_cast<unsigned char>(c) < 0x20) return false;
            if (c != '\\') {
                out.push_back(c);
                continue;
            }
            if (at >= text.size()) return false;
            const char escape = text[at++];
            switch (escape) {
            case '"': out.push_back('"'); break;
            case '\\': out.push_back('\\'); break;
            case '/': out.push_back('/'); break;
            case 'b': out.push_back('\b'); break;
            case 'f': out.push_back('\f'); break;
            case 'n': out.push_back('\n'); break;
            case 'r': out.push_back('\r'); break;
            case 't': out.push_back('\t'); break;
            case 'u':
                if (text.size() - at < 4) return false;
                utf8(out, hex4(text.substr(at, 4)));
                at += 4;
                break;
            default: return false;
            }
        }
    }
    bool value(Json& out) {
        spaces();
        if (at >= text.size()) return false;
        const char c = text[at];
        if (c == 'n') {
            if (!literal("null")) return false;
            out = Json{};
            return true;
        }
        if (c == 't' || c == 'f') {
            const bool truth = c == 't';
            if (!literal(truth ? "true" : "false")) return false;
            out = Json{};
            out.kind = Json::Kind::Bool;
            out.boolean = truth;
            return true;
        }
        if (c == '"') {
            Json node;
            if (!string(node.string)) return false;
            node.kind = Json::Kind::String;
            out = std::move(node);
            return true;
        }
        if (c == '[' || c == '{') {
            const bool object = c == '{';
            ++at;
            Json node;
            node.kind = object ? Json::Kind::Object : Json::Kind::Array;
            spaces();
            if (at < text.size() && text[at] == (object ? '}' : ']')) {
                ++at;
                out = std::move(node);
                return true;
            }
            for (;;) {
                if (object) {
                    spaces();
                    std::string name;
                    if (!string(name)) return false;
                    spaces();
                    if (at >= text.size() || text[at] != ':') return false;
                    ++at;
                    Json member;
                    if (!value(member)) return false;
                    node.object.emplace_back(std::move(name), std::move(member));
                } else {
                    Json element;
                    if (!value(element)) return false;
                    node.array.push_back(std::move(element));
                }
                spaces();
                if (at >= text.size()) return false;
                if (text[at] == ',') {
                    ++at;
                    continue;
                }
                if (text[at] == (object ? '}' : ']')) {
                    ++at;
                    out = std::move(node);
                    return true;
                }
                return false;
            }
        }
        const char* begin = text.data() + at;
        const char* end = text.data() + text.size();
        std::int64_t integer = 0;
        const auto whole = std::from_chars(begin, end, integer);
        // "1e5" / "1.0" 不是整数写法：交给浮点分支
        if (whole.ec == std::errc{} && whole.ptr != begin &&
            (whole.ptr == end || (*whole.ptr != '.' && *whole.ptr != 'e' && *whole.ptr != 'E'))) {
            at = std::size_t(whole.ptr - text.data());
            out = Json{};
            out.kind = Json::Kind::Number;
            out.integer = integer;
            out.number = double(integer);
            return true;
        }
        double number = 0.0;
        const auto part = std::from_chars(begin, end, number);
        if (part.ec != std::errc{} || part.ptr == begin) return false;
        at = std::size_t(part.ptr - text.data());
        out = Json{};
        out.kind = Json::Kind::Number;
        out.number = number;
        return true;
    }
};
}

bool parse_json(std::string_view text, Json& out, std::string& error) {
    Parser parser{text};
    Json root;
    if (!parser.value(root)) {
        error = "golden JSON is not valid at byte " + std::to_string(parser.at);
        return false;
    }
    parser.spaces();
    if (parser.at != text.size()) {
        error = "golden JSON has trailing data at byte " + std::to_string(parser.at);
        return false;
    }
    out = std::move(root);
    return true;
}

bool golden(const char* name, Json& out, std::string& error) {
    const std::string path = std::string(TH16_GOLDEN_DIR) + "/" + name + ".json";
    std::ifstream file(path, std::ios::binary);
    if (!file) {
        error = "cannot read " + path;
        return false;
    }
    const std::string text{std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
    file.close();
    if (!parse_json(text, out, error)) {
        error += " in " + path;
        return false;
    }
    return true;
}
}
