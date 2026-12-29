#include "Resources.hpp"
#include <eagler/text/Cp932Table.hpp>
#include <SDL3/SDL.h>
#include <quickjs.h>
#include <stdexcept>
#include <cstring>
#include <cstdio>
#include <filesystem>

namespace th143 {

Bytes readFile(const std::string& path, size_t limit) {
    std::unique_ptr<SDL_IOStream,decltype(&SDL_CloseIO)> file(SDL_IOFromFile(path.c_str(),"rb"),SDL_CloseIO);
    const auto size = file ? SDL_GetIOSize(file.get()) : -1;
    if (size <= 0 || uint64_t(size) > limit) throw std::runtime_error("Cannot read " + path);
    Bytes bytes(static_cast<size_t>(size));
    if (SDL_ReadIO(file.get(),bytes.data(),bytes.size()) != bytes.size())
        throw std::runtime_error("Incomplete file " + path);
    return bytes;
}

void writeFile(const std::string& path, const Bytes& bytes) {
    const auto temp = path + ".tmp";
    if (!SDL_SaveFile(temp.c_str(),bytes.data(),bytes.size()) || !SDL_RenamePath(temp.c_str(),path.c_str()))
        throw std::runtime_error("Cannot save " + path + " (" + SDL_GetError() + ")");
}

namespace {
struct Script { const char* name; const char* source; };
constexpr Script modules[]{
#include "Modules.inc"
};

// Bare QuickJS has no Web TextDecoder. The native content package already
// supplies the same little-endian CP932 lookup as the browser host.
constexpr char decoder[] = R"JS(
globalThis.TextDecoder = class {
    constructor(name) {
        this.utf8 = name === undefined;
        if (!this.utf8&&!['shift-jis','ascii','latin1'].includes(name)) throw Error('Unsupported encoding');
        this.sjis = name === 'shift-jis';
    }
    decode(bytes) {
        let text = '';
        for (let i=0; i<bytes.length; ++i) {
            let c=bytes[i];
            if (this.sjis) {
                if (((c>=129&&c<=159)||(c>=224&&c<=252))&&i+1<bytes.length) c=c*256+bytes[++i];
                c=cp932[c];
            }
            text+=String.fromCharCode(c);
        }
        return this.utf8 ? decodeURIComponent(escape(text)) : text;
    }
};
globalThis.TextEncoder = class {
    encode(text) {
        return Uint8Array.from(unescape(encodeURIComponent(text)),c=>c.charCodeAt(0));
    }
};
globalThis.cp932 = new Uint16Array(codepages,0,65536);
)JS";

struct Value {
    JSContext* context;
    JSValue value;
    Value(JSContext* ctx,JSValue v) : context(ctx),value(v) {}
    ~Value() { JS_FreeValue(context,value); }
    Value(const Value&) = delete;
    std::string text() const {
        const char* str = JS_ToCString(context,value);
        if (!str) throw std::runtime_error("Cannot convert TH143 metadata");
        std::string result(str);
        JS_FreeCString(context,str);
        return result;
    }
};
}

struct Resources::Engine {
    JSRuntime* runtime = JS_NewRuntime();
    JSContext* ctx = runtime ? JS_NewContext(runtime) : nullptr;
    JSValue function = JS_UNDEFINED;

    ~Engine() {
        if (ctx) {
            JS_FreeValue(ctx,function);
            JS_FreeContext(ctx);
        }
        if (runtime) JS_FreeRuntime(runtime);
    }

    [[noreturn]] void fail() const {
        throw std::runtime_error(Value(ctx,JS_GetException(ctx)).text());
    }

    Value resolve(JSValue result) const {
        if (JS_IsException(result)) fail();
        if (!JS_IsPromise(result)) return Value(ctx,result);
        Value promise(ctx,result);
        JSContext* current = nullptr;
        while (JS_PromiseState(ctx,result) == JS_PROMISE_PENDING) {
            const int completed = JS_ExecutePendingJob(runtime,&current);
            if (completed < 0) fail();
            if (!completed) throw std::runtime_error("Unresolved TH143 data request");
        }
        if (JS_PromiseState(ctx,result) == JS_PROMISE_REJECTED)
            throw std::runtime_error(Value(ctx,JS_PromiseResult(ctx,result)).text());
        return Value(ctx,JS_PromiseResult(ctx,result));
    }

    void init(const Bytes& codepages) {
        if (!ctx || codepages.size() < eagler::text::cp932Bytes)
            throw std::runtime_error("TH143 resource decoder initialization failed");
        JS_SetMemoryLimit(runtime,512u*1024*1024);
        Value global(ctx,JS_GetGlobalObject(ctx));
        if (JS_SetPropertyStr(ctx,global.value,"codepages",
                JS_NewArrayBufferCopy(ctx,codepages.data(),eagler::text::cp932Bytes)) < 0) fail();
        resolve(JS_Eval(ctx,decoder,sizeof(decoder)-1,"cp932",JS_EVAL_TYPE_GLOBAL));
        for (const auto& module : modules) {
            resolve(JS_Eval(ctx,module.source,std::strlen(module.source),module.name,JS_EVAL_TYPE_MODULE));
        }
        function = JS_GetPropertyStr(ctx,global.value,"th143Resource");
        if (!JS_IsFunction(ctx,function)) throw std::runtime_error("Missing TH143 resource bridge");
    }

    Value request(const char* op, const Json& args, const Bytes& bytes) {
        Value operation(ctx,JS_NewString(ctx,op)), metadata(ctx,JS_NewString(ctx,args.dump().c_str()));
        Value binary(ctx,JS_NewArrayBufferCopy(ctx,bytes.data(),bytes.size()));
        if (JS_IsException(operation.value) || JS_IsException(metadata.value) || JS_IsException(binary.value)) fail();
        JSValue argv[]{operation.value,metadata.value,binary.value};
        return resolve(JS_Call(ctx,function,JS_UNDEFINED,3,argv));
    }
};

Resources::Resources(const Bytes& codepages) : engine(std::make_unique<Engine>()) {
    engine->init(codepages);
}
Resources::~Resources() = default;

static std::string previewPath(const std::string& folder,int day,int scene) {
    if(unsigned(day)>=10||unsigned(scene)>=10) throw std::runtime_error("Invalid TH143 scene");
    char name[32];
    std::snprintf(name,sizeof(name),"sc%02d_%02d.dat",day+1,scene+1);
    return folder+name;
}

Bytes Resources::loadPreview(const std::string& folder,int day,int scene) {
    auto path=previewPath(folder,day,scene);
    if(!std::filesystem::exists(std::filesystem::u8path(path))) return {};
    return binary("preview",{{"day",day},{"scene",scene}},readFile(path,1024*1024));
}

void Resources::savePreview(const std::string& folder,int day,int scene,const Bytes& pixels) {
    auto packed=binary("encodePreview",{{"day",day},{"scene",scene}},pixels);
    writeFile(previewPath(folder,day,scene),packed);
}

Json Resources::metadata(const char* op, const Json& args, const Bytes& data) {
    return Json::parse(engine->request(op,args,data).text());
}

Bytes Resources::binary(const char* op, const Json& args, const Bytes& data) {
    auto result = engine->request(op,args,data);
    if (!JS_IsArrayBuffer(result.value)) throw std::runtime_error("Expected a TH143 binary resource");
    size_t size = 0;
    const auto* bytes = JS_GetArrayBuffer(engine->ctx,&size,result.value);
    return size ? Bytes(bytes,bytes+size) : Bytes{};
}
}
