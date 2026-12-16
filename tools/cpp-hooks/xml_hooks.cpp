#include "hooks.hpp"
#include "tinyxml2.h"
#include <cassert>
#include <optional>
#include <cstring>
#include <cstdio>

namespace sample {
int attempts, returns, created, changed, pushed;

MOD_HOOK_SIG(tinyxml2::XMLDocument::Parse,
             tinyxml2::XMLError (tinyxml2::XMLDocument::*)(const char*, size_t), HEAD)
void entering(const char* xml) { if (xml) ++attempts; }

MOD_HOOK_SIG(tinyxml2::XMLDocument::Parse,
             tinyxml2::XMLError (tinyxml2::XMLDocument::*)(const char*, size_t), RETURN, 2)
void leaving() { ++returns; }

MOD_HOOK(tinyxml2::XMLDocument::NewElement, TAIL)
void createdElement() { ++created; }

MOD_HOOK(tinyxml2::XMLDocument::NewText, MODIFY_ARG, &tinyxml2::XMLNode::SetValue, 0)
const char* label(const char* text) {
    if (text && !std::strcmp(text, "draft")) { ++changed; return "ready"; }
    return text;
}

MOD_HOOK_SIG(tinyxml2::XMLPrinter::PushText, void (tinyxml2::XMLPrinter::*)(int), HEAD)
void integerOnly(int value) { pushed += value; }

#ifdef TRANSFORM
MOD_HOOK(tinyxml2::XMLDocument::NewComment, CANCEL_WITH)
std::optional<tinyxml2::XMLComment*> suppress(const char* str) {
    if (str && !std::strcmp(str,"omit")) return nullptr;
    return std::nullopt;
}

MOD_HOOK(tinyxml2::XMLUtil::ToUnsigned, OVERWRITE)
bool customUnsigned(const char* str, unsigned* value) {
    *value = 73;
    return str != nullptr;
}

MOD_HOOK_SIG(tinyxml2::XMLNode::ChildElementCount, int (tinyxml2::XMLNode::*)() const,
             MODIFY_VARIABLE, "count", 1)
int seed(int value) { return value + 10; }

MOD_HOOK_SIG(tinyxml2::XMLNode::ChildElementCount, int (tinyxml2::XMLNode::*)(const char*) const,
             MODIFY_CONSTANT, 0, 1)
int constant(int value) { return value + 20; }

MOD_HOOK(tinyxml2::XMLUtil::ToBool, REDIRECT_CALL, &tinyxml2::XMLUtil::ToInt, 1)
bool customInt(const char* str, int* value) {
    if (!std::strcmp(str,"enabled")) { *value=1; return true; }
    return tinyxml2::XMLUtil::ToInt(str,value);
}
MOD_HOOK(tinyxml2::XMLUtil::ToInt, MODIFY_RETURN, 3)
bool transform(bool value) { return !value; }
#endif
}

#ifdef RUN_EXAMPLE
int main() {
    using namespace tinyxml2;
    using namespace sample;
    XMLDocument doc;
    assert(doc.Parse("")==XML_ERROR_EMPTY_DOCUMENT);
    assert(doc.Parse("<root><a/><b/></root>")==XML_SUCCESS);
    auto* node=doc.RootElement();
    const int before=created;
    node->InsertEndChild(doc.NewElement("a"));
    auto* text=doc.NewText("draft");
    assert(!std::strcmp(text->Value(),"ready"));
    XMLPrinter printer;
    printer.PushText(7);
    printer.PushText(true);
    assert(attempts==2 && returns==2 && created==before+1 && changed==1 && pushed==7);
    std::printf("parse=%d returns=%d text=%s integer=%d\n", attempts,returns,text->Value(),pushed);
#ifdef TRANSFORM
    assert(doc.NewComment("omit")==nullptr && doc.NewComment("keep")!=nullptr);
    unsigned n=0;
    assert(tinyxml2::XMLUtil::ToUnsigned("1",&n) && n==73);
    std::puts("conditional return and overwrite passed");
    assert(node->ChildElementCount()==13);
    assert(node->ChildElementCount("a")==22);
    bool yes=false;
    assert(XMLUtil::ToBool("enabled",&yes) && yes);
    int value=0;
    assert(!XMLUtil::ToInt("42",&value) && value==42);
    std::puts("counts=13/22 redirect=enabled all-return transform=ok");
#endif
}
#endif
