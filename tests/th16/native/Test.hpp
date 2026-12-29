// th16 原生参考用例的公共件：断言计数、黄金 JSON 读取。
//
// 职责与生命周期：只编入 tests/th16/native 的测试可执行文件；黄金在 main() 开头读入，随进程结束。
// 与相邻用例的关系：各用例经 golden() 读取 tests/th16/golden/<名称>.json，与 node --test 共用同一份黄金文件，
// 原生与浏览器两条构建因此对拍同一组原版参考值。
#pragma once

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace th16test {

// 黄金文件的 JSON 子集：null / 布尔 / 数值 / 字符串 / 数组 / 对象（对象保留文件顺序）
struct Json {
    enum class Kind { Null, Bool, Number, String, Array, Object };

    Kind kind = Kind::Null;
    bool boolean = false;
    double number = 0.0;
    std::int64_t integer = 0;   // 整数写法的数值；小数写法的数值为 0
    std::string string;
    std::vector<Json> array;
    std::vector<std::pair<std::string, Json>> object;

    const Json* find(std::string_view key) const {
        for (const auto& [name, value] : object)
            if (name == key) return &value;
        return nullptr;
    }
    const Json& at(std::string_view key) const {
        const Json* value = find(key);
        if (value == nullptr) std::abort();
        return *value;
    }
    const Json& operator[](std::size_t index) const { return array.at(index); }
    bool is_null() const { return kind == Kind::Null; }
};

// 解析失败时返回 false 并给出原因
bool parse_json(std::string_view text, Json& out, std::string& error);

// 读取 tests/th16/golden/<name>.json（目录来自构建时的 TH16_GOLDEN_DIR）
bool golden(const char* name, Json& out, std::string& error);

struct Report {
    int failures = 0;
    int checks = 0;

    void check(bool ok, std::string_view what) {
        ++checks;
        if (ok) return;
        ++failures;
        std::fprintf(stderr, "FAIL %.*s\n", int(what.size()), what.data());
    }
    void equal(long long actual, long long expected, std::string_view what) {
        check(actual == expected, what);
    }
    // 任一断言失败返回 1
    int exit(const char* name) const {
        std::printf("%s: %d checks, %d failures\n", name, checks, failures);
        return failures == 0 ? 0 : 1;
    }
};

inline std::string label(const char* what, long long index) { return std::string(what) + " [" + std::to_string(index) + "]"; }

}  // namespace th16test
