# cpp-hooks

用 Clang AST 在构建时向 C++ 源码插入类型检查过的调用。插件实现仅编译一次。输入源码不变，生成的翻译单元替代原文件参与链接。支持离线使用。

## 构建与验证

需要 CMake 3.22+、Python 3.10+、C++20、LLVM 和 Clang 的开发文件。库与工具须匹配编译器 ABI。驱动使用 GCC 风格的参数。已实测 Windows x64、MSYS2 UCRT64、Clang/LLVM 23、GCC 15。运行时需能找到对应的 LLVM 和 clang-cpp 动态库。若未在工具所在目录的上一级 lib/clang 下找到唯一资源目录，设置 CLANG_RESOURCE_DIR 指向包含 include/stddef.h 的 Clang 版本目录。

```sh
git clone --depth 1 --branch 10.0.0 https://github.com/leethomason/tinyxml2.git ../tinyxml2
cmake -S . -B build -G Ninja -DTINYXML2_SOURCE_DIR=../tinyxml2
cmake --build build
ctest --test-dir build -V
```

TINYXML2_SOURCE_DIR 请使用绝对路径或从当前目录可解析的路径。没有 LLVM CMake 包时用 -DCPP_HOOKS_SDK 指向 SDK 根目录，可用 -DCLANG_CPP 和 -DLLVM_SHARED 指定具体链接库。测试将资源复制到构建目录，在那里执行上游测试、行为变化和失败用例。

## 最小接入

```cpp
#include "hooks.hpp"
#include "tinyxml2.h"
namespace example {
MOD_HOOK(tinyxml2::XMLDocument::NewText, MODIFY_ARG, &tinyxml2::XMLNode::SetValue, 0)
const char* replaceText(const char* value) {
    return value ? "example" : value;
}
}
```

在工具目录运行以下命令，按实际路径调整文件名。宿主有多个候选源文件时重复 --host。用 --plugin 添加更多插件。首个插件、附加插件和宿主应使用一致的头文件搜索路径与条件编译宏。

```sh
python bind.py build/cpp-hooks xml_hooks.cpp index.hpp --host ../tinyxml2/tinyxml2.cpp -I../tinyxml2 -I.
python bind.py build/cpp-hooks ../tinyxml2/tinyxml2.cpp generated.cpp --header ../tinyxml2/tinyxml2.h --header index.hpp -I../tinyxml2 -I.
g++ -std=c++20 -I. -I../tinyxml2 generated.cpp xml_hooks.cpp -DRUN_EXAMPLE -o sample
```

Windows 将工具名改为 cpp-hooks.exe。仅对索引中命中的宿主文件执行第二步。--header 依次导入声明，含签名中的自定义类型。--gate ::namespace::enabled 可在生成调用时加入运行期开关，变量须由头文件声明。--depfile 为构建系统输出依赖文件。

## 选择器

回调使用具名命名空间、外部链接和具名参数。捕获按宿主局部变量名绑定，self 对应当前对象。重载用 MOD_HOOK_SIG(全限定函数名, 函数指针或成员指针类型, 挂点, ...) 指定，示例见 xml_hooks.cpp。

| 挂点 | 约束 |
| --- | --- |
| HEAD / TAIL | 函数体开头 / 末尾独立 return 之前 |
| FALLTHROUGH | void 函数体自然结束时调用，提前返回时跳过。末尾有显式 return 时拒绝绑定 |
| RETURN, N | 每个带花括号的显式返回语句前，要求恰好 N 处，回调 void() |
| CANCEL_IF / CANCEL_WITH / HANDLED_IF | void 目标可由布尔回调取消，值目标由 std::optional<T> 决定提前返回，布尔目标可提前返回 true |
| MODIFY_RETURN, N | 对 N 个显式返回表达式执行同型值变换 |
| MODIFY_CONSTANT, 值, N | 非负整数字面量，N 为预期数量 |
| MODIFY_VARIABLE, "名称", N | 局部变量初始化表达式，非任意赋值 |
| MODIFY_ARG, &函数, 参数序号 | 唯一调用的实参，序号从 0 起 |
| MODIFY_ARG, &函数, 参数序号, 调用序号, 预期总数 | 在区间内按源码位置选取一次调用。两个序号均从 0 起，总数不符或序号越界时拒绝 |
| REDIRECT_CALL, &函数, N | 同型自由或静态函数，或以对象引用为首参的成员调用。可用 --gate |
| MODIFY_ARGS, &函数 | 唯一直接自由或静态调用，回调通过可写引用同时修改显式传入的标量参数 |
| OVERWRITE | 同返回类型的整函数替换，不支持构造和析构 |
| BEFORE_CALL / AFTER_CALL | 调用语句前后，按源码位置从 0 编号，可指定序号和预期总数 |
| BEFORE_STORE / AFTER_STORE / BEFORE_FIELD | 字段写入语句前后或读取字段的条件前 |
| GUARD_STORE / GUARD_FIELD / GUARD_CALL / GUARD_RECEIVER | 用布尔回调限制语句或指定接收者的调用 |
| GUARD_OUTER_FIELD, &类型::字段 | 只在函数体的直接子语句中定位唯一读取该字段的 if，保留其内部条件。拒绝零处、多处或带 else 的目标。|
| GUARD_DECREMENT, &类型::字段 | 仅限制独立的内置前置或后置自减语句，跳过嵌在表达式内的自减 |
| AFTER_MEMBER_STORE, &外层类型::成员, &内层类型::字段 | 仅在指定成员的内层字段被独立赋值后调用。要求唯一匹配 |
| AFTER_ELEMENT_STORE, &类型::数组字段, 下标 | 在固定长度数组字段的独立赋值后执行，下标须为范围内的整数字面量，且恰有一处匹配 |
| CASE / AFTER_CASE | 指定整型分支的首条语句前或首条表达式语句后 |
| CANCEL_AFTER_CALL | 独立调用结束后执行回调。返回 std::optional<T>，有值时从返回类型为 T 的宿主提前返回，空值时继续。默认要求唯一命中，可指定从零开始的序号和预期总数。拒绝嵌套表达式与无花括号分支。见 test.py 中的 check_checkout。|
| REQUIRE_BEFORE_CALL | 布尔函数中调用前的前置条件 |

同一入口按插件输入顺序及声明顺序执行，提前返回会跳过后续回调。相互冲突的表达式改写会报错。检查包括 Clang 解析、匹配数量、生成代码重解析、捕获类型和实际调用数量。构建命令失败必须中止，切勿继续使用旧输出。

## 区间与成员

MODIFY_ARG 要求回调的末参、返回值和目标形参同型。原调用将字符串字面量的数组转换为指针时，生成的回调以首字符地址传参，仍按完整指针类型核对。关闭时保留原表达式。

在 RETURN、MODIFY_RETURN、MODIFY_CONSTANT、MODIFY_VARIABLE、REDIRECT_CALL、MODIFY_ARG、MODIFY_ARGS、BEFORE_CALL 或 AFTER_CALL 的参数末尾加 `MOD_SLICE(A, B)`。A 和 B 是目标函数内各调用一次的函数名。按源码位置筛选 A 调用结束之后至 B 调用开始之前的匹配项，数量约束只统计区间内。成员重定向支持 this、简单对象和指针，要求显式实参且无副作用。

用 `--members` 将类体片段插入生成头，可重复指定。示例 document.inc 如下。

```cpp
MOD_SHADOW(int, _parsingDepth);
public:
MOD_ACCESSOR(bool, _writeBOM, pluginBOM)
MOD_INVOKER(XMLDocument, PushDepth, push, void (XMLDocument::*)());
MOD_UNIQUE(int, visits, 0);
```

```sh
python bind.py build/cpp-hooks ../tinyxml2/tinyxml2.h generated/tinyxml2.h --members tinyxml2::XMLDocument=document.inc
```

每个片段从 private 开始。SHADOW 静态检查已有字段类型。ACCESSOR 生成读写及只读引用。INVOKER 暴露经类型检查的成员指针，可用 `(doc.*doc.push)()` 调用。UNIQUE 添加字段，重名直接报错。改动实例布局后须统一重编全部使用者，不能混用原二进制。注意引号包含会优先查找源文件旁的头，测试将所有相关源复制到生成目录再编译。只有可信的 C++ 源码可以参与构建。运行期开关控制调用，不能撤销对象布局改动。

## 边界

当前扫描在候选翻译单元内按限定名定位，要求函数定义可见，文件主名唯一。尚未覆盖跨文件同名重载的消歧、模板实例、匿名作用域、宏展开中的任意注入和动态热加载。不会自动迁移外部程序的二进制地址补丁。

### 包含文件中的定义

对单个宿主单元，索引与绑定都可以重复传入 `--fragment 文件路径`。列表须包含从主文件到目标定义的完整包含链，各片段与主文件同目录且通过独立一行的双引号 include 唯一引入。驱动在临时输入中展开这些实现片段，保留行号，原文件不变。重复、缺失、循环或同名片段会报错。系统头、宏包含和可多次实例化的头不适用。

- `MODIFY_ASSIGNMENT, "field", 1` 在当前函数内选择指定名称的普通赋值右值。末项为精确次数，回调必须保持右值类型。
- `GUARD_WRITE, "units", "--"` 由无参布尔回调决定是否执行唯一独立写操作，支持 `=`、`++` 和 `--`。不接收嵌入取值表达式的写操作。关闭插件时保留原语句的执行条件和求值次数。

值变换回调的首参和返回类型必须与原表达式一致。附加参数只允许按名称捕获宿主的同型、非 volatile 标量形参。例如 `float choose(float value, float x, float y)` 可在变换返回值时读取宿主的 `x` 和 `y`，无需在函数入口缓存坐标。

`test.py` 的库存样例覆盖两级包含、无花括号的条件分支、开关和重复操作拒绝。
