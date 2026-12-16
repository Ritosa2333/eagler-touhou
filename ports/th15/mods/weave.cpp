// Host tool. The ports compile the resulting ordinary C++ on every target.
#include "../../../tools/cpp-hooks/rewrite.hpp"

// Canonicalize this->field and field, including field chains passed as
// arguments. Keep casts, the receiver and the actual declarations significant.
static void operand(const Expr& expr, ASTContext& ctx, llvm::FoldingSetNodeID& id) {
    auto* base = expr.IgnoreParens();
    while (auto* member = dyn_cast<MemberExpr>(base)) {
        if (member->hasQualifier() || !isa<FieldDecl>(member->getMemberDecl())) break;
        id.AddPointer(member->getMemberDecl());
        base = member->getBase()->IgnoreParens();
    }
    if (isa<CXXThisExpr>(base)) id.AddInteger(Stmt::CXXThisExprClass);
    else base->Profile(id, ctx, true);
}

static llvm::FoldingSetNodeID profile(const Expr& expr, ASTContext& ctx) {
    llvm::FoldingSetNodeID id;
    id.AddInteger(expr.getStmtClass());
    if (auto* op = dyn_cast<BinaryOperator>(&expr)) {
        operand(*op->getLHS(), ctx, id);
        id.AddInteger(op->getOpcode());
        op->getRHS()->Profile(id, ctx, true);
        return id;
    }
    if (auto* call = dyn_cast<CXXMemberCallExpr>(&expr)) {
        call->getCallee()->Profile(id, ctx, true);
        id.AddInteger(call->getNumArgs());
        for (auto* arg : call->arguments()) {
            auto* cast = dyn_cast<ImplicitCastExpr>(arg);
            if (cast && cast->getCastKind() == CK_LValueToRValue) {
                id.AddInteger(CK_LValueToRValue);
                arg = cast->getSubExpr();
            }
            operand(*arg, ctx, id);
        }
        return id;
    }
    expr.Profile(id, ctx, true);
    return id;
}


// Parse a pattern in its method's scope so names resolve to the real declarations.
struct Pattern {
    std::string text;
    llvm::FoldingSetNodeID id;
    unsigned end = 0;
};

namespace clang::ast_matchers {
AST_MATCHER_P(QualType, cppType, std::string, expected) {
    return Node.getCanonicalType().getAsString(Finder->getASTContext().getPrintingPolicy()) == expected;
}

AST_MATCHER_P(Expr, sameExpression, const Pattern*, pattern) {
    auto& ctx = Finder->getASTContext();
    auto& sm = ctx.getSourceManager();
    if (!sm.isWrittenInMainFile(Node.getBeginLoc()) || Node.getBeginLoc().isMacroID() ||
        Node.getEndLoc().isMacroID() || sm.getFileOffset(Node.getBeginLoc()) < pattern->end)
        return false;
    return profile(Node, ctx) == pattern->id;
}
}

static const CompoundStmt* bodyOf(ASTContext& ctx, const std::string& name) {
    auto found = match(cxxMethodDecl(isExpansionInMainFile(), returns(booleanType()),
        hasName("::th15::PlayerLife::" + name), hasBody(compoundStmt().bind("body"))), ctx);
    if (found.size() != 1) {
        std::cerr << name << ": expected one method body, got " << found.size() << '\n';
        return nullptr;
    }
    return found[0].getNodeAs<CompoundStmt>("body");
}

class Weave : public RewritePlan {
    std::map<std::string, std::deque<Pattern>> patterns;
    std::map<std::string, std::string> calls;
    std::string definitions;
public:
    auto pattern(const std::string& fn, const char* expression) {
        auto& list = patterns[fn];
        for (const auto& p : list)
            if (p.text == expression) return sameExpression(&p);
        auto& entry = list.emplace_back(Pattern{expression});
        return sameExpression(&entry);
    }


    static const CXXMethodDecl* methodPointer(const Expr* expr) {
        auto* address = dyn_cast<UnaryOperator>(expr->IgnoreUnlessSpelledInSource());
        auto* ref = address && address->getOpcode() == UO_AddrOf
            ? dyn_cast<DeclRefExpr>(address->getSubExpr()->IgnoreParens()) : nullptr;
        return ref ? dyn_cast<CXXMethodDecl>(ref->getDecl()) : nullptr;
    }

    // Resolve a short selector before inserting probes. A second call to the
    // same method is ambiguous even if only one still has the reviewed values.
    static std::string checkedCall(ASTContext& ctx, const FunctionDecl& fn,
                                   const FunctionDecl* def, const CXXMethodDecl* calleeDecl,
                                   std::optional<unsigned> index) {
        auto calls = match(cxxMemberCallExpr(forCallable(functionDecl(equalsNode(def))),
                            callee(cxxMethodDecl(equalsNode(calleeDecl)))).bind("call"), ctx);
        if (calls.size() != 1) {
            std::cerr << fn.getNameAsString() << ": expected one call to "
                      << calleeDecl->getQualifiedNameAsString() << ", got " << calls.size() << '\n';
            return {};
        }
        const auto* call = calls.front().getNodeAs<CXXMemberCallExpr>("call");
        if (call->getBeginLoc().isMacroID() || call->getEndLoc().isMacroID() ||
            (index && (*index >= call->getNumArgs() || isa<CXXDefaultArgExpr>(call->getArg(*index))))) return {};
        if (!index) {
            // A redirect receives exactly the explicit arguments, with the
            // callee's original reference qualifiers. Omitted defaults stay out.
            unsigned explicitArgs = call->getNumArgs();
            while (explicitArgs && isa<CXXDefaultArgExpr>(call->getArg(explicitArgs - 1))) --explicitArgs;
            if (calleeDecl->isVariadic() || !explicitArgs || fn.getNumParams() != explicitArgs + 2 ||
                !ctx.hasSameType(fn.getReturnType(), calleeDecl->getReturnType()) ||
                !ctx.hasSameType(fn.getParamDecl(1)->getType(),
                    ctx.getLValueReferenceType(calleeDecl->getThisType()->getPointeeType()))) return {};
            for (unsigned i = 0; i < explicitArgs; ++i)
                if (!ctx.hasSameType(fn.getParamDecl(i + 2)->getType(), calleeDecl->getParamDecl(i)->getType()))
                    return {};
        }
        auto& sm = ctx.getSourceManager();
        auto path = std::filesystem::path(sm.getFilename(fn.getLocation()).str());
        path.replace_extension(".calls");
        const auto key = fn.getNameAsString() + " | " + def->getQualifiedNameAsString() +
            " | " + calleeDecl->getQualifiedNameAsString() + " " +
            calleeDecl->getType().getCanonicalType().getAsString(ctx.getPrintingPolicy()) +
            " | " + (index ? std::to_string(*index) : "redirect") + " | ";
        std::ifstream input(path);
        std::string expression;
        for (std::string line; std::getline(input, line);) {
            if (!line.starts_with(key)) continue;
            if (!expression.empty()) {
                std::cerr << "duplicate call in " << path << '\n';
                return {};
            }
            expression = line.substr(key.size());
        }
        if (expression.empty()) {
            std::string actual;
            llvm::raw_string_ostream out(actual);
            auto policy = ctx.getPrintingPolicy();
            policy.SuppressImplicitBase = true;
            call->printPretty(out, nullptr, policy);
            std::cerr << "review call for " << path << ":\n" << key << actual << '\n';
        }
        return expression;
    }

    // Bind INIT to the declaration, not to an arbitrary expression that
    // happens to be spelled the same way. Only a direct nullary lambda call
    // initializing one const int local is supported by this pilot.
    bool localInit(ASTContext& ctx, const FunctionDecl* def, const std::string& variable,
                   const std::string& lambda, ASTEdit wrap) {
        auto owner = forCallable(functionDecl(equalsNode(def)));
        auto local = [&](const std::string& name) -> const VarDecl* {
            auto found = match(varDecl(hasName(name), hasLocalStorage(),
                hasInitializer(expr(owner))).bind("var"), ctx);
            return found.size() == 1 ? found.front().getNodeAs<VarDecl>("var") : nullptr;
        };
        auto* source = local(lambda);
        auto* result = local(variable);
        if (!source || !result || !isa<LambdaExpr>(source->getInit()->IgnoreParenImpCasts()) ||
            !ctx.hasSameType(result->getType(), ctx.IntTy.withConst())) return false;
        add("init." + variable, makeRule(varDecl(equalsNode(result),
            hasInitializer(cxxOperatorCallExpr(hasOverloadedOperatorName("()"), argumentCountIs(1),
                hasType(cppType("int")), hasArgument(0, ignoringParenImpCasts(
                    declRefExpr(to(varDecl(equalsNode(source))))))).bind("value"))), std::move(wrap)));
        return true;
    }


    struct Guard {
        const FunctionDecl* method;
        const CXXMethodDecl* callee;
        std::string site, selector, predicate;
    };
    std::map<std::string, Guard> guards;

    // Multiple predicates on the same statement form one short-circuiting
    // condition. An AFTER callback stays outside the guarded statement.
    void installGuards() {
        for (auto& [id, guard] : guards) {
            auto method = functionDecl(equalsNode(guard.method));
            auto anchor = pattern(guard.method->getNameAsString(), guard.selector.c_str());
            auto assignment = binaryOperator(hasOperatorName("="), anchor, hasType(cppType("int")));
            auto test = "if (" + guard.predicate + ") ";
            if (guard.site == "Wrap.STORE") {
                add(id, makeRule(binaryOperator(assignment, hasParent(compoundStmt(hasParent(method)))),
                                 insertBefore(node(RootID), cat(test))));
            } else if (guard.site == "Wrap.BLOCK") {
                // Never turn a match inside a larger block into a guard on the method.
                add(id, makeRule(compoundStmt(forCallable(method), hasParent(compoundStmt()),
                    has(assignment)), insertBefore(node(RootID), cat(test))));
            } else {
                add(id, makeRule(ifStmt(forCallable(method), hasParent(compoundStmt()),
                    hasCondition(anchor), hasElse(stmt()), hasThen(stmt(hasDescendant(
                        cxxMemberCallExpr(callee(cxxMethodDecl(equalsNode(guard.callee)))))))),
                    changeTo(statement(RootID), cat(test, "{\n            ", statement(RootID), "\n        }"))));
            }
        }
    }

    bool cancellation(ASTContext& ctx, const FunctionDecl& fn, const CXXMethodDecl& target,
                      const FunctionDecl* def, const std::string& member, const std::string& call) {
        auto fields = match(fieldDecl(hasParent(cxxRecordDecl(equalsNode(target.getParent()))),
                                       hasName(member)).bind("field"), ctx);
        if (fields.size() != 1 || fn.getNumParams() != 1 || target.getNumParams() ||
            !fn.getReturnType()->isRecordType()) return false;
        auto field = fields[0].getNodeAs<FieldDecl>("field")->getType().getNonReferenceType();
        auto* result = dyn_cast<ClassTemplateSpecializationDecl>(fn.getReturnType()->getAsCXXRecordDecl());
        if (!result || result->getSpecializedTemplate()->getQualifiedNameAsString() != "std::optional" ||
            !ctx.hasSameType(result->getTemplateArgs()[0].getAsType(), target.getReturnType()) ||
            !ctx.hasSameType(fn.getParamDecl(0)->getType(), ctx.getLValueReferenceType(field.withConst())) ||
            (target.getType()->castAs<FunctionProtoType>()->isNothrow() &&
             !fn.getType()->castAs<FunctionProtoType>()->isNothrow())) return false;
        add("before." + target.getNameAsString(), makeRule(functionDecl(equalsNode(def),
            hasBody(compoundStmt().bind("body"))), insertBefore(statements("body"),
            cat("\n    if (auto decision = ", call, "(this->", member, ")) return *decision;\n    "))));
        return true;
    }

    // Collect expression probes first. Resolve all declarations in the final AST,
    // because pointers into the probe-free AST cannot survive a reparse.
    bool installHooks(ASTContext& ctx, const std::string& space, bool collect) {
        auto spaces = match(namespaceDecl(hasName("::th15::" + space)).bind("hooks"), ctx);
        if (spaces.size() != 1) {
            std::cerr << "expected one th15::" << space << " namespace\n";
            return false;
        }
        std::string functions;
        for (auto* decl : spaces.front().getNodeAs<NamespaceDecl>("hooks")->decls()) {
            auto* fn = dyn_cast<FunctionDecl>(decl);
            if (!fn) return false;
            auto invalid = [&](const char* why) {
                std::cerr << fn->getQualifiedNameAsString() << ": " << why << '\n';
                return false;
            };
            auto* tag = fn->getAttr<AnnotateAttr>();
            if (!tag || !tag->args_size() || !llvm::hasSingleElement(fn->specific_attrs<AnnotateAttr>()))
                return invalid("expected one annotation with a method pointer");
            const auto kind = tag->getAnnotation();
            const bool handled = kind == "handled_if", before = kind == "before";
            const bool arg = kind == "ModifyArg", constant = kind == "ModifyConstant";
            const bool ret = kind == "RETURN";
            const bool redirect = kind == "Redirect", inject = kind == "Inject.AFTER";
            const bool load = kind == "Variable.LOAD", init = kind == "Variable.INIT";
            const bool cancel = kind == "Cancel";
            const bool branch = kind == "Wrap.BRANCH";
            const bool guard = branch || kind == "Wrap.STORE" || kind == "Wrap.BLOCK";
            if (!(handled || before || arg || constant || ret || redirect || inject || load || init || cancel || guard))
                return invalid("unknown hook kind");
            if (tag->args_size() != (arg || load || init || branch ? 3 : (before || handled) ? 1 : 2))
                return invalid("wrong annotation arity");
            const auto args = tag->args_begin();
            auto* target = methodPointer(args[0]);
            if (!target || target->isStatic() || (!cancel && target->isConst()) || target->isVolatile() ||
                target->isVariadic() || !target->getReturnType()->isBooleanType() ||
                target->getParent()->getQualifiedNameAsString() != (cancel ? "th15::BombController" : "th15::PlayerLife") ||
                ((before || handled) && target->getNumParams()))
                return invalid("expected bool PlayerLife::method()");
            auto* def = target->getDefinition();
            if (!def || !ctx.getSourceManager().isWrittenInMainFile(def->getLocation()))
                return invalid("target not defined in this unit");
            const auto name = target->getNameAsString();
            std::string text;
            const CXXMethodDecl* calleeDecl = nullptr;
            unsigned n = 0;
            if (ret || arg) {
                auto* number = dyn_cast<IntegerLiteral>(args[arg ? 2 : 1]->IgnoreUnlessSpelledInSource());
                if (!number || number->getValue().getActiveBits() > 31)
                    return invalid("expected a nonnegative integer literal");
                n = number->getValue().getZExtValue();
            }
            std::string variable;
            if (load || init) {
                variable = literal(args[1]);
                if (variable.empty()) return invalid("expected variable name");
            }
            if (constant || inject || load || init || guard) {
                text = literal(args[load || init ? 2 : 1]);
                if (text.empty()) return invalid("expected a selector expression");
            }
            if (arg || redirect) {
                calleeDecl = methodPointer(args[1]);
                if (!calleeDecl || calleeDecl->isStatic()) return invalid("expected a member function");
                if (arg && (n >= calleeDecl->getNumParams() ||
                    !ctx.hasSameType(calleeDecl->getParamDecl(n)->getType(), ctx.IntTy)))
                    return invalid("expected an int parameter of a member function");
                auto& saved = calls[fn->getNameAsString()];
                if (collect) saved = checkedCall(ctx, *fn, def, calleeDecl,
                                                arg ? std::optional<unsigned>(n) : std::nullopt);
                if (saved.empty()) return invalid(redirect ? "unverified redirect or wrong signature" :
                                                            "unverified argument selector");
                text = saved;
            }
            if (collect && !init && !text.empty()) pattern(name, text.c_str());
            if (collect) continue;
            if (!fn->doesThisDeclarationHaveABody() || fn->getStorageClass() != SC_None || fn->isVariadic())
                return invalid("expected a plain function definition");
            auto code = Lexer::getSourceText(CharSourceRange::getTokenRange(fn->getSourceRange()),
                                             ctx.getSourceManager(), ctx.getLangOpts());
            if (code.empty() || fn->getBeginLoc().isMacroID()) return invalid("expected a source definition");
            functions += "static " + code.str() + "\n\n";
            const auto handler = space + "::" + fn->getNameAsString();
            if (cancel) {
                auto member = literal(args[1]);
                if (member.empty() || !cancellation(ctx, *fn, *target, def, member, handler))
                    return invalid("expected matching member, optional result and noexcept contract");
                continue;
            }
            const auto self = target->getThisType()->getPointeeType();
            const auto value = load ? ctx.UnsignedIntTy : (arg || constant || init) ? ctx.IntTy : ctx.BoolTy;
            const bool unary = handled || before || inject || guard;
            const bool withSelf = unary || redirect || fn->getNumParams() == 2;
            if (fn->getNumParams() < 1 || (!redirect && fn->getNumParams() > (unary ? 1u : 2u)))
                return invalid("expected a function definition with matching arity");
            if (withSelf) {
                const auto param = fn->getParamDecl(0)->getType();
                const bool readOnly = ctx.hasSameType(param, ctx.getLValueReferenceType(self.withConst()));
                const bool writable = ctx.hasSameType(param, ctx.getLValueReferenceType(self));
                if (!((!before && readOnly) || (!handled && writable)))
                    return invalid("incorrect PlayerLife receiver");
            }
            if (!redirect && ((!unary && !ctx.hasSameType(fn->getParamDecl(fn->getNumParams() - 1)->getType(), value)) ||
                !ctx.hasSameType(fn->getReturnType(), before || inject ? ctx.VoidTy : value)))
                return invalid(unary ? "incorrect entry hook return type" :
                               load ? "expected unsigned int callback with unsigned int value" :
                               ret ? "expected bool callback with bool value" :
                                     "expected int callback with int value");
            const auto call = handler + "(" + (withSelf ? "*this" : "");
            if (guard) {
                const auto* anchor = branch ? methodPointer(args[2]) : nullptr;
                if (branch && !anchor) return invalid("expected a branch member call");
                auto key = kind.str() + "." + name + "." + text;
                auto [slot, first] = guards.emplace(key, Guard{def, anchor, kind.str(), text, call + ")"});
                if (!first) {
                    if (slot->second.callee != anchor || branch || kind != "Wrap.STORE")
                        return invalid("conflicting guard selectors");
                    slot->second.predicate += " && " + call + ")";
                }
                continue;
            }
            if (handled || before) {
                auto entry = handled ? "if (" + call + ")) return true;" : call + ");";
                add("before." + name, makeRule(
                    functionDecl(equalsNode(def), hasBody(compoundStmt().bind("body"))),
                    insertBefore(statements("body"), cat("\n    ", entry))));
                continue;
            }
            const auto owner = forCallable(functionDecl(equalsNode(def)));
            const auto wrap = changeTo(node("value"), cat(call, withSelf ? ", (" : "(", node("value"), "))"));
            if (redirect) {
                add("redirect." + name + "." + calleeDecl->getNameAsString(), makeRule(
                    cxxMemberCallExpr(owner, pattern(name, text.c_str()),
                        callee(cxxMethodDecl(equalsNode(calleeDecl))), on(expr().bind("receiver"))),
                    changeTo(cat(call, ", ", node("receiver"), ", ", callArgs(RootID), ")"))));
                continue;
            }
            if (inject) {
                add("after." + name + "." + text, makeRule(binaryOperator(owner, hasOperatorName("="),
                    pattern(name, text.c_str()), hasParent(compoundStmt(hasParent(functionDecl(equalsNode(def)))))),
                    insertAfter(statement(RootID), cat("\n    ", call, ");"))));
                continue;
            }
            if (load) {
                const ParmVarDecl* param = nullptr;
                for (auto* p : def->parameters())
                    if (p->getName() == variable) param = p;
                if (!param || !ctx.hasSameType(param->getType(), value))
                    return invalid("expected an unsigned int parameter of the target method");
                // The read can occur in a lambda capturing the method parameter.
                add("load." + variable, makeRule(expr(hasAncestor(functionDecl(equalsNode(def))),
                    pattern(name, text.c_str()), forEachDescendant(implicitCastExpr(
                        hasCastKind(CK_LValueToRValue), hasSourceExpression(declRefExpr(
                            to(parmVarDecl(equalsNode(param)))).bind("value"))))), wrap));
                continue;
            }
            if (init) {
                if (!localInit(ctx, def, variable, text, wrap))
                    return invalid("expected one const int local and one lambda");
                continue;
            }
            if (constant) {
                add("constant." + text, makeRule(binaryOperator(owner, pattern(name, text.c_str()),
                    hasLHS(ignoringParenImpCasts(expr(hasType(cppType("int"))))),
                    hasRHS(integerLiteral(hasType(cppType("int"))).bind("value"))), wrap));
                continue;
            }
            if (ret) {
                if (!n) return invalid("RETURN needs a positive count");
                add("return." + name, makeRule(returnStmt(owner,
                    hasReturnValue(expr(hasType(booleanType())).bind("value"))), wrap), n);
            } else {
                add("argument." + text + "." + std::to_string(n), makeRule(
                    cxxMemberCallExpr(owner, pattern(name, text.c_str()),
                        callee(cxxMethodDecl(equalsNode(calleeDecl))),
                        hasArgument(n, expr(hasType(cppType("int"))).bind("value"))), wrap));
            }
        }
        if (collect) return true;
        if (functions.empty()) return false;
        definitions += "namespace th15::" + space + " {\n" + functions + "}\n";
        return true;
    }

    bool apply(std::string source, const std::vector<std::string>& args, const std::string& file,
               const std::vector<std::string>& hooks) {
        auto parse = [&] { return tooling::buildASTFromCodeWithArgs(source, args, file); };
        auto ast = parse();
        if (!ast || ast->getDiagnostics().hasErrorOccurred()) return false;
        for (const auto& space : hooks)
            if (!installHooks(ast->getASTContext(), space, true)) return false;
        if (!patterns.empty()) {
            // The extra blocks exist only in the analysis AST. Remove each whole
            // block through the same checked replacement set as the real edits.
            std::map<unsigned, std::string, std::greater<>> blocks;
            for (auto& [fn, list] : patterns) {
                auto* body = bodyOf(ast->getASTContext(), fn);
                if (!body || body->getLBracLoc().isMacroID()) return false;
                auto offset = ast->getSourceManager().getFileOffset(body->getLBracLoc()) + 1;
                std::string block = "{";
                for (auto& pat : list) block += "static_cast<void>((" + pat.text + "));";
                blocks.emplace(offset, block + "}");
            }
            for (auto& [offset, block] : blocks) source.insert(offset, block);
            ast.reset();
            ast = parse();
            if (!ast || ast->getDiagnostics().hasErrorOccurred()) return false;
            auto& ctx = ast->getASTContext();
            auto& sm = ctx.getSourceManager();
            for (auto& [fn, list] : patterns) {
                auto* body = bodyOf(ctx, fn);
                if (!body || body->body_empty()) return false;
                auto* block = dyn_cast<CompoundStmt>(body->body_front());
                if (!block || block->size() != list.size()) return false;
                unsigned start = sm.getFileOffset(block->getBeginLoc());
                unsigned end = sm.getFileOffset(block->getEndLoc()) + 1;
                auto it = block->body_begin();
                for (auto& pat : list) {
                    auto* probe = dyn_cast<CXXStaticCastExpr>(*it++);
                    if (!probe) return false;
                    pat.id = profile(*probe->getSubExpr()->IgnoreParenImpCasts(), ctx);
                    pat.end = end;
                }
                if (auto err = changes.add(tooling::Replacement(file, start, end - start, "")))
                    fail(fn, std::move(err));
            }
        }
        for (const auto& space : hooks)
            if (!installHooks(ast->getASTContext(), space, false)) return false;
        installGuards();
        if (!definitions.empty())
            add("hook.definitions", makeRule(namespaceDecl(isExpansionInMainFile(), hasName("::th15"),
                has(cxxMethodDecl(isDefinition(), ofClass(hasAnyName("::th15::PlayerLife", "::th15::BombController"))))),
                insertBefore(node(RootID), cat(definitions))));
        auto output = finish(source, ast->getASTContext());
        if (!output) return false;
        std::cout << *output;
        return true;
    }

};

#include "members.inc"

int main(int argc, char** argv) {
    if (argc < 4) return 1;
    const std::string mode = argv[1], unit = argv[2];
    if (mode == "members" && unit == "PlayerLife") {
        std::ifstream file(argv[3], std::ios::binary);
        if (!file) return 1;
        std::string source((std::istreambuf_iterator<char>(file)), {});
        return weaveMembers(std::move(source), {argv + 4, argv + argc}) ? 0 : 3;
    }
    const bool test = mode == "return-test" && unit == "PlayerLifecycle";
    if (!test && mode != "mp") return 1;
    Weave w;
    if (unit != "PlayerLife" && unit != "PlayerLifecycle" && unit != "BombController") return 1;
    std::ifstream input(argv[3], std::ios::binary);
    if (!input) return 1;
    std::string source((std::istreambuf_iterator<char>(input)), {});
    std::vector<std::string> args(argv + 4, argv + argc);
    std::vector<std::string> hooks;
    auto include = [&](const char* space, const char* header) {
        hooks.emplace_back(space);
        args.insert(args.end(), {"-include", header});
    };
    if (test) include("test_hooks", "return-test.hpp");
    else if (unit == "BombController") {
        source.insert(0, "#include <optional>\n");
        include("multiplayer_hooks", "multiplayer-bomb.hpp");
    } else {
        const bool life = unit == "PlayerLife";
        include("multiplayer_hooks", life ? "multiplayer-life.hpp" : "multiplayer-lifecycle.hpp");
    }
    return w.apply(std::move(source), args, unit + ".cpp", hooks) ? 0 : 3;
}
