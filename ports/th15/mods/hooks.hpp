#pragma once
#include "../../../tools/cpp-hooks/hooks.hpp"

#define MODIFY_CONSTANT(method, expression) [[clang::annotate("ModifyConstant", &method, #expression)]]
#define MODIFY_ARG(method, callee, index) [[clang::annotate("ModifyArg", &method, &callee, index)]]
#define MOD_RETURN(method, count) [[clang::annotate("RETURN", &method, count)]]
#define MOD_BEFORE(method) [[clang::annotate("before", &method)]]
#define MOD_HANDLED_IF(method) [[clang::annotate("handled_if", &method)]]
#define REDIRECT(method, callee) [[clang::annotate("Redirect", &method, &callee)]]
#define MODIFY_VARIABLE(method, at, variable, anchor) [[clang::annotate("Variable." #at, &method, #variable, #anchor)]]
#define INJECT(method, at, expression) [[clang::annotate("Inject." #at, &method, #expression)]]
#define ROLLBACK_FIELD [[clang::annotate("rollback")]]
#define PRESENTATION_FIELD [[clang::annotate("presentation")]]
#define CANCELLABLE(method, member) [[clang::annotate("Cancel", &method, #member)]]
#define WRAP_WITH_CONDITION(method, at, expr, ...) \
    [[clang::annotate("Wrap." #at, &method, #expr __VA_OPT__(, &__VA_ARGS__))]]
#define ROLLBACK_STATE(member) [[clang::annotate("RollbackState", &member)]]
