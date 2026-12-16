#pragma once
#include <clang/Tooling/Transformer/Transformer.h>
#include <clang/Tooling/Transformer/Stencil.h>
#include <clang/Tooling/Tooling.h>
#include <llvm/ADT/FoldingSet.h>
#include <deque>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <optional>

using namespace clang;
using namespace clang::ast_matchers;
using namespace clang::transformer;

// The project-specific legacy generator also uses this checked edit collector.
class RewritePlan {
    std::map<const CompoundStmt*, std::string> heads;
protected:
    MatchFinder finder;
    std::vector<std::unique_ptr<tooling::Transformer>> rules;
    struct Count { unsigned expected, actual = 0; };
    std::map<std::string, Count> hits;
    tooling::Replacements changes;
    bool failed = false;

    void fail(const std::string& name, llvm::Error error) {
        std::cerr << name << ": " << llvm::toString(std::move(error)) << '\n';
        failed = true;
    }
public:
    // Same-entry injections run in plugin order, then declaration order.
    // Other overlapping rewrites must still be rejected by Replacements.
    void atEntry(const CompoundStmt* body, const std::string& text) {
        heads[body] += "\n    " + text + "\n";
    }
    void add(std::string name, RewriteRule rule, unsigned expected = 1) {
        if (!hits.emplace(name, Count{expected}).second) {
            std::cerr << "duplicate rule: " << name << '\n';
            failed = true;
            return;
        }
        tooling::Transformer::ChangeSetConsumer collect = [this, name](auto result) {
            if (!result) return fail(name, result.takeError());
            for (const auto& change : *result) {
                for (const auto& edit : change.getReplacements()) {
                    ++hits.at(name).actual;
                    if (auto err = changes.add(edit)) fail(name, std::move(err));
                }
            }
        };
        rules.push_back(std::make_unique<tooling::Transformer>(std::move(rule), collect));
        rules.back()->registerMatchers(&finder);
    }
    static std::string literal(const Expr* arg) {
        auto* lit = dyn_cast<StringLiteral>(arg->IgnoreUnlessSpelledInSource());
        if (!lit || !lit->isOrdinary() || lit->containsNonAsciiOrNull()) return {};
        return lit->getString().str();
    }
    std::optional<std::string> finish(const std::string& source, ASTContext& ctx) {
        unsigned i=0;
        for (const auto& [body, text]:heads) {
            add("#head"+std::to_string(i++),makeRule(compoundStmt(equalsNode(body)),
                insertBefore(statements(RootID),cat(text))));
        }
        finder.matchAST(ctx);
        for (const auto& [name, count] : hits) {
            if (count.actual != count.expected) {
                std::cerr << name << ": expected " << count.expected << " edits, got " << count.actual << '\n';
                failed = true;
            }
        }
        if (failed) return std::nullopt;
        auto output = tooling::applyAllReplacements(source, changes);
        if (!output) {
            fail("apply", output.takeError());
            return std::nullopt;
        }
        return std::move(*output);
    }
};
