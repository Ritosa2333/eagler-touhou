#pragma once
#include <optional>

// Only the host tool parses these attributes. The target builds get ordinary C++.
#if defined(CPP_HOOKS_INDEXING)
#define MOD_HOOK(target, ...) [[clang::annotate("hook_index", #target, #__VA_ARGS__)]]
#define MOD_HOOK_SIG(target, type, ...) [[clang::annotate("hook_index", #target, #__VA_ARGS__, #type)]]
#elif defined(CPP_HOOKS_WEAVING)
#define MOD_HOOK_SIG_DECL(target, type, point, ...) \
    [[clang::annotate("source_bind", static_cast<type>(&target), #point __VA_OPT__(, __VA_ARGS__))]]
#define MOD_HOOK_DECL(target, point, ...) \
    [[clang::annotate("source_bind", &target, #point __VA_OPT__(, __VA_ARGS__))]]
#define MOD_HOOK(target, point, ...) \
    [[clang::annotate("bind", &target, #point __VA_OPT__(, __VA_ARGS__))]]
#else
#define MOD_HOOK_SIG_DECL(...)
#define MOD_HOOK_SIG(...)
#define MOD_HOOK_DECL(target, point, ...)
#define MOD_HOOK(target, point, ...)
#endif

#include <type_traits>
#define MOD_SHADOW(type, field) static_assert(std::is_same_v<decltype(field), type>, "shadow type mismatch")
#define MOD_ACCESSOR(type, field, name) \
    MOD_SHADOW(type, field); \
    type& name() noexcept { return field; } \
    const type& name() const noexcept { return field; }
#define MOD_INVOKER(owner, method, name, signature) \
    static constexpr auto name = static_cast<signature>(&owner::method)
#define MOD_UNIQUE(type, name, ...) type name{__VA_ARGS__}
#define MOD_SLICE(start, end) &start, &end
