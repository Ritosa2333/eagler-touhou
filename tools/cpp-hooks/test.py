"""Integration test against an unmodified TinyXML-2 10.0.0 checkout."""
from pathlib import Path
import hashlib
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parent
tool, xml, work = (Path(arg).resolve() for arg in sys.argv[1:4])
compiler = sys.argv[4]
work.mkdir(parents=True, exist_ok=True)
(work/"tinyxml2.h").unlink(missing_ok=True)
host, api = xml / "tinyxml2.cpp", xml / "tinyxml2.h"
plugin = root / "xml_hooks.cpp"
driver = [sys.executable, "-B", root / "bind.py", tool]
flags = ["-I" + str(xml), "-I" + str(root)]
inputs = [host, api, xml / "xmltest.cpp"]


def fingerprints():
    return [hashlib.sha256(f.read_bytes()).hexdigest() for f in inputs]


def run(*args, fail=None):
    result = subprocess.run(args, cwd=work, capture_output=True)
    output = (result.stdout + result.stderr).decode(errors="replace")
    if fail:
        if not result.returncode or fail not in output:
            raise RuntimeError(f"expected rejection: {fail}\n{output[-1200:]}")
        print("rejected", fail)
    elif result.returncode:
        raise RuntimeError(output[-2500:])
    return output


def instrument(name, plugins, defines=(), fail=None):
    index, generated = work / (name + ".hpp"), work / (name + ".cpp")
    extra = [arg for unit in plugins[1:] for arg in ("--plugin", unit)]
    run(*driver, plugins[0], index, "--host", host, *extra, *flags, *defines)
    run(*driver, host, generated, "--header", api, "--header", index, *flags, fail=fail)
    return generated


def execute(name, *sources):
    binary = work / (name + ".exe")
    run(compiler, "-std=c++20", *sources, *flags, "-o", binary)
    return run(binary)


def check_field_updates():
    header = work/"stock.hpp"
    source = work/"stock.cpp"
    extension = work/"inventory.cpp"
    index = work/"stock_hooks.hpp"
    bound = work/"stock_bound.cpp"
    header.write_text("""#pragma once
struct Bin { int units = 0; };
struct Stock {
    Bin left, right;
    int visit = 0;
    void record() {}
    int count = 3, totals[2] = {};
    void update();
};
""")
    source.write_text("""#include "stock.hpp"
#include <algorithm>
void Stock::update() {
    if (count < 1) return;
    totals[0] = count--;
    --count;
    if (count == 2) { int local = 9; record(); }
    record();
    totals[1] = count;
    switch (count) { case 2: left.units = count; break; }
    struct Reset {
        Stock& stock;
        ~Reset() { stock.right.units = 0; }
    };
    right.units = std::clamp(count, 0, 10);
}
""")
    extension.write_text("""#include "hooks.hpp"
#include "stock.hpp"
#include <cassert>
namespace inventory {
MOD_HOOK(Stock::update, GUARD_DECREMENT, &Stock::count)
bool spend() { return false; }
MOD_HOOK(Stock::update, AFTER_ELEMENT_STORE, &Stock::totals, 1)
void audit(Stock& self) { self.totals[1] *= 10; }
MOD_HOOK(Stock::update, AFTER_MEMBER_STORE, &Stock::right, &Bin::units)
void pack(Stock& self) { self.right.units *= 3; }
MOD_HOOK(Stock::update, BEFORE_CALL, &Stock::record, 0, 2)
void first(Stock& self, int local) { self.visit = local; }
MOD_HOOK(Stock::update, AFTER_CASE, 2)
void scale(Stock& self) { self.left.units *= 2; }
MOD_HOOK(Stock::update, FALLTHROUGH)
void close(Stock& self) { self.totals[0] += self.totals[1]; }
}
int main() {
    Stock stock;
    stock.update();
    assert(stock.visit == 9);
    assert(stock.count == 2 && stock.totals[0] == 23 && stock.totals[1] == 20);
    assert(stock.left.units == 4 && stock.right.units == 6);
    stock.count = 0;
    stock.update();
    assert(stock.totals[0] == 23);
}
""")
    for code in ["--count;", "count--;"]:
        source.write_text(source.read_text().replace("--count;", code))
        run(*driver, extension, index, "--host", source, "--cxx", compiler,
            "--depfile", work/"stock_index.d", *flags)
        run(*driver, source, bound, "--header", header, "--header", index, "--cxx", compiler,
            "--depfile", work/"stock_bound.d", *flags)
        for dep in ("stock_index.d", "stock_bound.d"):
            assert header.name in (work/dep).read_text()
        execute("inventory", bound, extension)
    source.write_text(source.read_text().replace("    count--;", "    count--; count--;"))
    run(*driver, source, bound, "--header", header, "--header", index, *flags,
        fail="expected one field assignment")
    source.write_text(source.read_text().replace("    count--; count--;", "    count--;"))
    extension.write_text(extension.read_text().replace("&Stock::totals, 1", "&Stock::totals, 2"))
    run(*driver, extension, index, "--host", source, *flags)
    run(*driver, source, bound, "--header", header, "--header", index, *flags,
        fail="expected in-bounds array index")


def check_fragments():
    header, source, outer, inner, plugin, index, bound = (
        work / name for name in ("warehouse.hpp", "warehouse.cpp", "aisle.inc", "bin.inc",
                                 "restock.cpp", "restock.hpp", "warehouse_bound.cpp"))
    header.write_text("""#pragma once
namespace storage {
inline bool enabled = false;
static void move(bool);
}
""")
    outer.write_text('#pragma once\n#include "bin.inc"\n')
    inner.write_text("""namespace storage {
struct Bin { int level = 0; };
static Bin bin;
static int units = 4, visits = 0, fees = 0;
static void move(bool charge) {
    ++visits;
    bin.level = 2;
    --units;
    if (charge) fees = fees + 1; else fees += 9;
}
}
""")
    source.write_text("""#include "warehouse.hpp"
#include "aisle.inc"
int main() {
    using namespace storage;
    move(true);
    if (bin.level!=2 || visits!=1 || units!=3 || fees!=1) return 1;
    enabled=true;
    move(true);
    if (bin.level!=7 || visits!=1 || units!=3 || fees!=1) return 2;
    move(false);
    return fees != 10;
}
""")
    plugin.write_text("""#include "hooks.hpp"
namespace app {
MOD_HOOK(storage::move, MODIFY_ASSIGNMENT, "level", 1)
int level(int value, bool charge) { return charge ? value+5 : value; }
MOD_HOOK(storage::move, GUARD_WRITE, "visits", "++")
bool visit() { return false; }
MOD_HOOK(storage::move, GUARD_WRITE, "units", "--")
bool sell() { return false; }
MOD_HOOK(storage::move, GUARD_WRITE, "fees", "=")
bool charge() { return false; }
}
""")
    pieces = ["--fragment", outer, "--fragment", inner]
    listing = [*driver, plugin, index, "--host", source, *pieces, *flags]
    weaving = [*driver, source, bound, "--header", header, "--header", index,
               "--gate", "::storage::enabled", *pieces, *flags]
    initial = inner.read_text()
    run(*listing)
    run(*weaving)
    execute("warehouse", bound, plugin)
    if inner.read_text() != initial:
        raise RuntimeError("fragment modified")
    inner.write_text(initial.replace("--units;", "--units; --units;"))
    run(*weaving, fail="expected one standalone update")
    inner.write_text("#define SELL --units\n" + initial.replace("--units;", "SELL;"))
    run(*weaving, fail="macro update")
    inner.write_text(initial)
    outer.write_text('#include "bin.inc"\n#include "bin.inc"\n')
    run(*listing, fail="repeated or cyclic fragment")
    outer.write_text('#include "aisle.inc"\n')
    run(*listing, fail="repeated or cyclic fragment")
    outer.write_text('')
    run(*listing, fail="missing direct fragment include")


def check_checkout():
    header, source, plugin, index, bound = (work / name for name in
        ("checkout.hpp", "checkout.cpp", "discount.cpp", "discount.hpp", "bill.cpp"))
    header.write_text("""#pragma once
namespace store {
inline bool enabled = false;
struct Bill {
    int total = 0, calls = 0;
    int add(int price) { return total += price; }
    int finish();
};
}
""")
    source.write_text("""#include "checkout.hpp"
int store::Bill::finish() {
    add(3);
    if (total > 0) { add(5); }
    return total + 1;
}
int main() {
    store::Bill bill;
    if (bill.finish()!=9 || bill.calls!=0) return 1;
    store::enabled=true;
    if (bill.finish()!=0 || bill.calls!=1 || bill.total!=16) return 2;
    if (bill.finish()!=25 || bill.calls!=2) return 3;
    bill.total=-10;
    return bill.finish()!=-6 || bill.calls!=2;
}
""")
    plugin.write_text("""#include "hooks.hpp"
#include "checkout.hpp"
namespace shop {
MOD_HOOK(store::Bill::finish, CANCEL_AFTER_CALL, &store::Bill::add, 1, 2)
std::optional<int> discount(store::Bill& self) {
    ++self.calls;
    if (self.total == 16) return 0;
    return std::nullopt;
}
}
""")
    listing = [*driver, plugin, index, "--host", source, *flags]
    weaving = [*driver, source, bound, "--header", header, "--header", index,
               "--gate", "::store::enabled", *flags]
    run(*listing)
    run(*weaving)
    execute("checkout", bound, plugin)
    original = source.read_text()
    for code, message in [("add(5); add(1);", "duplicate matching call"),
                          ("", "missing matching call"),
                          ("int price = add(5);", "needs a standalone call")]:
        source.write_text(original.replace("add(5);", code))
        run(*weaving, fail=message)
    source.write_text(original)
    plugin.write_text(plugin.read_text().replace("optional<int>", "optional<long>"))
    run(*listing)
    run(*weaving, fail="needs std::optional of the original return type")

    # A price adjustment must affect just one of two identical callees.
    # Keep the original cancellation case and its rejection checks above.
    source.write_text(original.split("int main()")[0] + """int main() {
    store::Bill bill;
    if (bill.finish() != 9 || bill.total != 8) return 1;
    store::enabled = true;
    return bill.finish() != 22 || bill.total != 21;
}
""")
    modifier = """#include "hooks.hpp"
#include "checkout.hpp"
namespace shop {
MOD_HOOK(store::Bill::finish, MODIFY_ARG, &store::Bill::add, 0, 1, 2)
int double_price(int price) { return price * 2; }
}
"""
    plugin.write_text(modifier)
    run(*listing)
    run(*weaving)
    execute("price", bound, plugin)
    for selector, error in [("0, 2, 2", "invalid call index or count"),
                            ("0, 0, 1", "duplicate matching call"),
                            ("0, 0, 3", "missing matching call")]:
        plugin.write_text(modifier.replace("0, 1, 2", selector))
        run(*listing)
        run(*weaving, fail=error)

    # A string literal decays to the callee's pointer type. Check both
    # invocations, including the unmodified one, and keep type errors fatal.
    header.write_text("""#pragma once
namespace store {
inline bool enabled = false;
struct Bill {
    int code = 0;
    void label(const char* text) { code = code * 10 + (text[0] - '0'); }
    void receipt();
};
}
""")
    source.write_text("""#include "checkout.hpp"
void store::Bill::receipt() {
    label("1");
    label("2");
}
int main() {
    store::Bill bill;
    bill.receipt();
    if (bill.code != 12) return 1;
    store::enabled = true;
    bill.receipt();
    return bill.code != 1232;
}
""")
    label = """#include "hooks.hpp"
#include "checkout.hpp"
namespace shop {
MOD_HOOK(store::Bill::receipt, MODIFY_ARG, &store::Bill::label, 0, 0, 2)
const char* first_label(const char* text) { return text[0] == '1' ? "3" : text; }
}
"""
    plugin.write_text(label)
    run(*listing)
    run(*weaving)
    execute("receipt", bound, plugin)
    plugin.write_text(label.replace("const char* first_label", "const void* first_label"))
    run(*listing)
    run(*weaving, fail="argument transform must preserve type")

    # Only the outer test gates the shipment. The nested stock check
    # remains part of the original operation.
    header.write_text("""#pragma once
namespace store {
inline bool enabled = false;
struct Bill {
    int units = 0, visits = 0;
    bool hold = false;
    void ship();
};
}
""")
    shipment = """#include "checkout.hpp"
void store::Bill::ship() {
    ++visits;
    if (units > 0) {
        --units;
        if (units > 3) --units;
    }
}
int main() {
    store::Bill bill;
    bill.units = 8;
    bill.hold = true;
    bill.ship();
    if (bill.units != 6 || bill.visits != 1) return 1;
    store::enabled = true;
    bill.ship();
    if (bill.units != 6 || bill.visits != 2) return 2;
    bill.hold = false;
    bill.ship();
    return bill.units != 4 || bill.visits != 3;
}
"""
    source.write_text(shipment)
    plugin.write_text("""#include "hooks.hpp"
#include "checkout.hpp"
namespace shop {
MOD_HOOK(store::Bill::ship, GUARD_OUTER_FIELD, &store::Bill::units)
bool release(store::Bill& self) { return !self.hold; }
}
""")
    run(*listing)
    run(*weaving)
    execute("shipment", bound, plugin)
    for condition in ("if (visits > 0)", "if (units > 0) ++visits; if (units > 0)"):
        source.write_text(shipment.replace("if (units > 0)", condition))
        run(*weaving, fail="expected one conditional reading that field")
    source.write_text(shipment.replace("if (units > 3) --units;\n    }",
                                       "if (units > 3) --units;\n    } else ++visits;"))
    run(*weaving, fail="guard needs a standalone if without else")


check_checkout()
check_field_updates()
check_fragments()

before = fingerprints()
for name, defines in [("extended", ["-DTRANSFORM"]), ("basic", [])]:
    source = instrument(name, [plugin], defines)
    print(execute(name, source, plugin, "-DRUN_EXAMPLE", *defines))
shutil.copytree(xml/"resources", work/"resources", dirs_exist_ok=True)
(work/"resources/out").mkdir(exist_ok=True)
for name, files in [("original", [host]), ("injected", [source, plugin])]:
    result = execute(name, *files, xml/"xmltest.cpp")
    (work / (name + ".log")).write_text(result)
    if "Pass 508, Fail 0" not in result:
        raise RuntimeError(result[-300:])
    print(name, result.strip().splitlines()[-1])

# Two plugins request the same entry. Check actual invocation order and cancellation.
first, second = work/"first.cpp", work/"second.cpp"
first.write_text('''#include "hooks.hpp"
#include "tinyxml2.h"
#include <cassert>
namespace one {
int order;
MOD_HOOK(tinyxml2::XMLPrinter::PushHeader, HEAD)
void audit() { order = order*10+1; }
}
int main() {
    tinyxml2::XMLPrinter printer;
    printer.PushHeader(false,true);
    assert(one::order==12 && printer.CStrSize()==1);
}
''')
second.write_text('''#include "hooks.hpp"
namespace one { extern int order; }
namespace two {
MOD_HOOK(tinyxml2::XMLPrinter::PushHeader, CANCEL_IF)
bool skip(bool writeDec) { one::order = one::order*10+2; return writeDec; }
}
''')
execute("composed", instrument("both", [first, second]), first, second)
print("ordered entry and cancellation passed")
for name, old, new, error in [
    ("count", "RETURN, 2", "RETURN, 3", "wrong return count"),
    ("ambiguous", "MOD_HOOK_SIG(tinyxml2::XMLPrinter::PushText, void (tinyxml2::XMLPrinter::*)(int),",
     "MOD_HOOK(tinyxml2::XMLPrinter::PushText,", "overloaded"),
    ("capture", "integerOnly(int value)", "integerOnly(long value)", "capture type mismatch"),
    ("local", '"count", 1', '"absent", 1', "wrong expression count"),
]:
    invalid = work/(name+"-bad.cpp")
    invalid.write_text(plugin.read_text().replace(old, new))
    instrument(name, [invalid], ["-DTRANSFORM"], fail=error)

collision = work/"overlap.cpp"
collision.write_text('''#include "hooks.hpp"
namespace other {
MOD_HOOK(tinyxml2::XMLDocument::NewText, MODIFY_ARG, &tinyxml2::XMLNode::SetValue, 0)
const char* change(const char* value) { return value; }
}
''')
instrument("overlap", [plugin, collision], fail="overlap")
# Every translation unit uses the same generated class definition.
fragment = work/"document.inc"
overlay = work/"tinyxml2.h"
fragment.write_text("""MOD_SHADOW(int, _parsingDepth);
public:
MOD_ACCESSOR(bool, _writeBOM, pluginBOM)
MOD_ACCESSOR(int, _parsingDepth, pluginDepth)
MOD_INVOKER(XMLDocument, PushDepth, push, void (XMLDocument::*)());
MOD_INVOKER(XMLDocument, PopDepth, pop, void (XMLDocument::*)());
MOD_UNIQUE(int, visits, 0);
""")
def members(path, fail=None):
    run(*driver, api, overlay, "--members", "tinyxml2::XMLDocument="+str(path), *flags, fail=fail)

members(fragment)
saved = overlay.read_bytes()
for old, new, error in [
    ("int, _parsingDepth", "bool, _parsingDepth", "shadow type mismatch"),
    ("visits", "_writeBOM", "duplicate member"),
    ("PushDepth", "MissingDepth", "no member named"),
]:
    invalid = work/"invalid.inc"
    invalid.write_text(fragment.read_text().replace(old,new))
    members(invalid, fail=error)
    assert overlay.read_bytes()==saved
# Copy sources to the overlay so quoted includes cannot see the upstream header first.
for file in (host,xml/"xmltest.cpp"):
    shutil.copyfile(file,work/file.name)
checks=execute("layout", work/host.name, work/"xmltest.cpp")
assert "Pass 508, Fail 0" in checks
(work/"layout.log").write_text(checks)
print("shared class layout",checks.strip().splitlines()[-1])
advanced=work/"advanced-plugin.cpp"
advanced.write_text("""#include "tinyxml2.h"
#include <cassert>
#include <cstring>
namespace advanced {
int skipped=0;
MOD_HOOK_SIG(tinyxml2::XMLDocument::Parse, tinyxml2::XMLError (tinyxml2::XMLDocument::*)(const char*, size_t),
             RETURN, 1, MOD_SLICE(tinyxml2::XMLDocument::Clear, tinyxml2::XMLDocument::Error))
void early() { ++skipped; }
MOD_HOOK(tinyxml2::XMLUtil::ToBool, MODIFY_ARGS, &tinyxml2::XMLUtil::ToInt)
void both(const char*& text, int*& dest) {
    static int other;
    if (!std::strcmp(text,"swap")) { text="1"; dest=&other; }
    if (!std::strcmp(text,"enable")) text="1";
}
MOD_HOOK(tinyxml2::XMLDocument::Clear, HEAD)
void clear(tinyxml2::XMLDocument& self) { ++self.visits; }
}
int main() {
    tinyxml2::XMLDocument a,b;
    int start=a.visits;
    a.Clear();
    assert(a.visits==start+1 && b.visits==start);
    a.pluginBOM()=true;
    assert(a.HasBOM() && !b.HasBOM());
    int depth=a.pluginDepth();
    (a.*a.push)();
    assert(a.pluginDepth()==depth+1);
    (a.*a.pop)();
    assert(a.pluginDepth()==depth);
    assert(a.Parse("")==tinyxml2::XML_ERROR_EMPTY_DOCUMENT);
    assert(a.Parse("<r/>")==tinyxml2::XML_SUCCESS && advanced::skipped==1);
    bool value=false;
    assert(tinyxml2::XMLUtil::ToBool("enable",&value) && value);
    assert(tinyxml2::XMLUtil::ToBool("swap",&value) && !value);
}
""")
host, api = work/host.name, overlay
execute("members",instrument("advanced",[advanced]), advanced)
print("private access, invoker, independent state, sliced return and multiple arguments passed")
for old,new,error in [
    ("::Clear, tinyxml2::XMLDocument::Error","::Error, tinyxml2::XMLDocument::Clear","invalid slice"),
    ("int*& dest","int* dest","exact mutable scalar references"),
]:
    bad=work/"invalid-plugin.cpp"
    bad.write_text(advanced.read_text().replace(old,new))
    instrument("advanced-bad",[bad],fail=error)
redirect=work/"member-redirect.cpp"
redirect.write_text("""#include "tinyxml2.h"
#include <cassert>
namespace advanced {
MOD_HOOK(tinyxml2::XMLDocument::DeepCopy, REDIRECT_CALL, &tinyxml2::XMLDocument::Clear, 1)
void retain(tinyxml2::XMLDocument& receiver) { ++receiver.visits; }
}
int main() {
    tinyxml2::XMLDocument a,b;
    a.Parse("<new/>");
    b.Parse("<old/>");
    plugin_enabled=false;
    a.DeepCopy(&b);
    assert(!b.FirstChildElement("old") && b.FirstChildElement("new") && b.visits==0);
    plugin_enabled=true;
    b.Parse("<old/>");
    a.DeepCopy(&b);
    assert(b.FirstChildElement("old") && b.FirstChildElement("new") && b.visits==1);
}
""")
switch=work/"switch.hpp"
switch.write_text("#pragma once\ninline bool plugin_enabled=false;\n")
index=work/"redirect.hpp"
output=work/"redirect.cpp"
run(*driver, redirect, index, "--host", host, "-include", switch, *flags)
run(*driver, host, output, "--header", api, "--header", index, "--gate", "::plugin_enabled",
    "-include", switch, *flags)
execute("redirect",output,redirect,"-include",switch)
print("instance redirect, gate off/on passed")
overlay.unlink()
if fingerprints() != before:
    raise RuntimeError("upstream inputs changed")
print("upstream inputs unchanged", before[0])
