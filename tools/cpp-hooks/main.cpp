#include "rewrite.hpp"
// Source hooks share RewritePlan's conflict and exact-hit checks. The declarations
// may be inline or indexed from a plugin translation unit.
#include <clang/AST/QualTypeNames.h>
namespace {
bool indexHooks(bool definitions, const std::string& file, const std::vector<std::string>& args) {
    std::ifstream input(file, std::ios::binary);
    if (!input) return false;
    std::string source((std::istreambuf_iterator<char>(input)), {});
    auto ast=tooling::buildASTFromCodeWithArgs(source,args,file);
    if (!ast || ast->getDiagnostics().hasErrorOccurred()) return false;
    auto& ctx=ast->getASTContext();
    if (definitions) {
        for (auto& item:match(functionDecl(isExpansionInMainFile(),isDefinition(),unless(isImplicit())).bind("fn"),ctx))
            std::cout<<item.getNodeAs<FunctionDecl>("fn")->getQualifiedNameAsString()<<'\n';
        return true;
    }
    std::map<std::string,bool> names;
    for (auto& item:match(functionDecl(isExpansionInMainFile(),hasAttr(attr::Annotate)).bind("fn"),ctx)) {
        auto* f=item.getNodeAs<FunctionDecl>("fn");
        auto* a=f->getAttr<AnnotateAttr>();
        if (!a || a->getAnnotation()!="hook_index") continue;
        auto* ns=dyn_cast<NamespaceDecl>(f->getDeclContext());
        auto id=f->getQualifiedNameAsString();
        if (!ns || !f->isExternallyVisible() || f->isInlineSpecified() || f->isInlined() ||
            f->isTemplated() || !f->isThisDeclarationADefinition() || f->isVariadic() ||
            !f->getIdentifier() || (a->args_size()!=2 && a->args_size()!=3) || !llvm::hasSingleElement(f->specific_attrs<AnnotateAttr>()) ||
            !names.emplace(id,true).second) {
            std::cerr<<id<<": expected one externally linked, non-inline hook definition in a named namespace\n";
            return false;
        }
        auto targetName=RewritePlan::literal(a->args_begin()[0]);
        auto selector=RewritePlan::literal(a->args_begin()[1]);
        if (targetName.empty() || selector.empty()) {
            std::cerr<<id<<": invalid hook target or selector\n"; return false;
        }
        auto type=[&](QualType t){return TypeName::getFullyQualifiedName(t,ctx,ctx.getPrintingPolicy(),true);};
        std::cout<<"// hook-target "<<targetName<<"\nnamespace "<<ns->getQualifiedNameAsString()<<" {\n"
                 <<(a->args_size()==3 ? "MOD_HOOK_SIG_DECL(" : "MOD_HOOK_DECL(")<<targetName<<", ";
        if (a->args_size()==3) std::cout<<RewritePlan::literal(a->args_begin()[2])<<", ";
        std::cout<<selector<<")\n"<<type(f->getReturnType())<<" "<<f->getNameAsString()<<"(";
        for (unsigned i=0;i<f->getNumParams();++i) {
            auto* arg=f->getParamDecl(i);
            if (!arg->getIdentifier() || arg->hasDefaultArg()) {std::cerr<<id<<": expected named capture without default\n";return false;}
            if (i) std::cout<<", ";
            auto policy=ctx.getPrintingPolicy();
            policy.FullyQualifiedName=true;
            std::string decl;
            llvm::raw_string_ostream os(decl);
            TypeName::getFullyQualifiedType(arg->getType(),ctx,true).print(os,policy,arg->getName());
            std::cout<<decl;
        }
        std::cout<<")";
        if (f->getType()->castAs<FunctionProtoType>()->isNothrow()) std::cout<<" noexcept";
        std::cout<<";\n}\n";
    }
    if (names.empty()) std::cerr<<file<<": no source hooks\n";
    return !names.empty();
}
}
namespace {
const ValueDecl* referenceTarget(const Expr* arg) {
    auto* op = dyn_cast<UnaryOperator>(arg->IgnoreUnlessSpelledInSource()->IgnoreParenCasts());
    if (!op || op->getOpcode() != UO_AddrOf) return nullptr;
    auto* ref = dyn_cast<DeclRefExpr>(op->getSubExpr()->IgnoreParenImpCasts());
    return ref ? ref->getDecl() : nullptr;
}

// Lift a call or a field write to its complete containing statement.
// Never cross an unbraced branch or a nested function.
const Stmt* enclosingStatement(ASTContext& ctx, const Stmt* node) {
    while (node) {
        auto parents = ctx.getParents(*node);
        if (parents.size() != 1) return nullptr;
        if (auto* var = parents[0].get<VarDecl>()) {
            auto decl = ctx.getParents(*var);
            if (decl.size() != 1 || !decl[0].get<DeclStmt>()) return nullptr;
            node = decl[0].get<DeclStmt>();
            continue;
        }
        auto* up = parents[0].get<Stmt>();
        if (!up || isa<LambdaExpr>(up)) return nullptr;
        if (isa<CompoundStmt>(up)) return node;
        if (auto* branch = dyn_cast<IfStmt>(up); branch && node != branch->getCond()) return nullptr;
        if (isa<ForStmt, WhileStmt, DoStmt, ConditionalOperator>(up)) return nullptr;
        node = up;
    }
    return nullptr;
}

// Value transforms require an exact type and expected match count. Never
// evaluate an argument twice or silently modify additional return sites.
struct Slice {
    unsigned first=0, last=~0u;
    bool includes(const Stmt* node,ASTContext& ctx) const {
        auto& sm=ctx.getSourceManager();
        auto pos=sm.getFileOffset(sm.getExpansionLoc(node->getBeginLoc()));
        return first<=pos && pos<last;
    }
    bool init(ASTContext& ctx,const FunctionDecl& target,Expr* const* args) {
        unsigned* bounds[]={&first,&last};
        for (unsigned i=0;i<2;++i) {
            auto* fn=dyn_cast_or_null<FunctionDecl>(referenceTarget(args[i]));
            if (!fn) return false;
            unsigned n=0;
            for (auto& hit:match(callExpr(forCallable(functionDecl(equalsNode(&target)))).bind("call"),ctx)) {
                auto* call=hit.getNodeAs<CallExpr>("call");
                auto* callee=call->getDirectCallee();
                if (!callee || callee->getCanonicalDecl()!=fn->getCanonicalDecl()) continue;
                auto loc=i ? call->getBeginLoc() : call->getEndLoc();
                if (loc.isMacroID()) return false;
                *bounds[i]=ctx.getSourceManager().getFileOffset(loc)+(i ? 0 : 1);
                ++n;
            }
            if (n!=1) return false;
        }
        return first<last;
    }
};
std::optional<bool> bindTransform(RewritePlan& plan, ASTContext& ctx, const FunctionDecl& hook,
    const FunctionDecl& target, const std::string& point, Expr* const* args,
    unsigned arity, const std::string& gate) {
    const bool returns=point=="MODIFY_RETURN", before=point=="RETURN";
    const bool literal=point=="MODIFY_CONSTANT", local=point=="MODIFY_VARIABLE";
    const bool redirect=point=="REDIRECT_CALL";
    const bool assigned=point=="MODIFY_ASSIGNMENT";
    if (!(returns || before || literal || local || redirect || assigned)) return {};
    auto id=hook.getQualifiedNameAsString();
    auto reject=[&](const char* msg){std::cerr<<id<<": "<<msg<<'\n';return false;};
    Slice slice;
    unsigned base=returns || before ? 3u : 4u;
    if (arity==base+2) {
        if (!slice.init(ctx,target,args+base)) return reject("invalid slice");
        arity=base;
    }
    if (arity!=base) return reject("expected selector and exact count");
    auto number=[](const Expr* e)->std::optional<uint64_t>{
        auto* n=dyn_cast<IntegerLiteral>(e->IgnoreUnlessSpelledInSource());
        if (!n || n->getValue().getActiveBits()>63) return {};
        return n->getValue().getZExtValue();
    };
    auto expected=number(args[arity-1]);
    if (!expected || !*expected || *expected>65535) return reject("invalid match count");

    std::vector<const Expr*> values;
    if (returns || before) {
        auto sites=match(returnStmt(forCallable(functionDecl(equalsNode(&target)))).bind("ret"),ctx);
        llvm::erase_if(sites,[&](const auto& hit){return !slice.includes(hit.template getNodeAs<ReturnStmt>("ret"),ctx);});
        if (sites.size()!=*expected) return reject("wrong return count");
        for (auto& site:sites) {
            auto* ret=site.getNodeAs<ReturnStmt>("ret");
            if (ret->getBeginLoc().isMacroID()) return reject("macro return");
            if (before) {
                if (hook.getNumParams() || !hook.getReturnType()->isVoidType())
                    return reject("RETURN expects void()");
                auto text=(gate.empty()?"":"if ("+gate+") ")+"::"+id+"(); ";
                auto parents=ctx.getParents(*ret);
                if (parents.size()!=1 || !parents[0].get<CompoundStmt>())
                    return reject("RETURN requires a braced statement");
                plan.add(id+std::to_string(&site-sites.data()),
                         makeRule(returnStmt(equalsNode(ret)),insertBefore(node(RootID),cat(text))));
            } else {
                if (!ret->getRetValue() || target.getReturnType()->isReferenceType())
                    return reject("expected value return");
                values.push_back(ret->getRetValue()->IgnoreUnlessSpelledInSource());
            }
        }
        if (before) return true;
    } else if (literal) {
        auto wanted=number(args[2]);
        if (!wanted) return reject("expected unsigned literal");
        for (auto& site:match(integerLiteral(forCallable(functionDecl(equalsNode(&target)))).bind("lit"),ctx)) {
            auto* n=site.getNodeAs<IntegerLiteral>("lit");
            if (slice.includes(n,ctx) && n->getValue()==*wanted) values.push_back(n);
        }
    } else if (assigned) {
        auto name=RewritePlan::literal(args[2]);
        if (name.empty()) return reject("expected assignment target name");
        for (auto& site:match(binaryOperator(hasOperatorName("="),
                forCallable(functionDecl(equalsNode(&target)))).bind("write"),ctx)) {
            auto* write=site.getNodeAs<BinaryOperator>("write");
            auto* lhs=write->getLHS()->IgnoreParenImpCasts();
            auto* field=dyn_cast<MemberExpr>(lhs);
            auto* variable=dyn_cast<DeclRefExpr>(lhs);
            const auto* decl=field ? field->getMemberDecl() : variable ? variable->getDecl() : nullptr;
            if (!decl || decl->getNameAsString()!=name || !slice.includes(write,ctx)) continue;
            if (lhs->getBeginLoc().isMacroID() || write->getOperatorLoc().isMacroID())
                return reject("macro assignment");
            values.push_back(write->getRHS()->IgnoreUnlessSpelledInSource());
        }
    } else if (local) {
        auto name=RewritePlan::literal(args[2]);
        if (name.empty()) return reject("expected local name");
        for (auto& site:match(varDecl(hasAncestor(functionDecl(equalsNode(&target))),hasName(name),hasLocalStorage(),hasInitializer(expr())).bind("var"),ctx)) {
            auto* var=site.getNodeAs<VarDecl>("var");
            if (var->getDeclContext()==&target && slice.includes(var->getInit(),ctx)) values.push_back(var->getInit()->IgnoreUnlessSpelledInSource());
        }
    } else {
        auto* fn=dyn_cast_or_null<FunctionDecl>(referenceTarget(args[2]));
        if (!fn || fn->isVariadic()) return reject("redirect needs a direct function");
        auto* method=dyn_cast<CXXMethodDecl>(fn);
        bool instance=method && !method->isStatic();
        if (instance) {
            if (hook.getNumParams()!=fn->getNumParams()+1 ||
                !ctx.hasSameType(hook.getReturnType(),fn->getReturnType()) ||
                !ctx.hasSameType(hook.getParamDecl(0)->getType(),
                                 ctx.getLValueReferenceType(method->getThisType()->getPointeeType())))
                return reject("redirect needs exact receiver reference and return type");
            for (unsigned i=0;i<fn->getNumParams();++i)
                if (!ctx.hasSameType(hook.getParamDecl(i+1)->getType(),fn->getParamDecl(i)->getType()))
                    return reject("redirect argument type mismatch");
        } else if (!ctx.hasSameType(fn->getType(),hook.getType()))
            return reject("redirect needs same free/static function type");
        for (auto& site:match(callExpr(forCallable(functionDecl(equalsNode(&target)))).bind("call"),ctx)) {
            auto* call=site.getNodeAs<CallExpr>("call");
            auto* callee=call->getDirectCallee();
            if (!callee || callee->getCanonicalDecl()!=fn->getCanonicalDecl()) continue;
            if (!slice.includes(call,ctx)) continue;
            auto* ref=call->getCallee()->IgnoreParenImpCasts();
            if (call->getBeginLoc().isMacroID() || call->getEndLoc().isMacroID() ||
                call->getNumArgs()!=fn->getNumParams()) return reject("unsupported redirect expression");
            auto spelling=[&](const Expr* expr) {
                return Lexer::getSourceText(CharSourceRange::getTokenRange(expr->getSourceRange()),
                                            ctx.getSourceManager(),ctx.getLangOpts()).str();
            };
            std::string text="::"+id+"(";
            if (instance) {
                auto* member=dyn_cast<MemberExpr>(ref);
                if (!member) return reject("expected member call");
                auto* base=member->getBase()->IgnoreParenImpCasts();
                if (isa<CXXThisExpr>(base)) text+="*this";
                else {
                    if (!isa<DeclRefExpr>(base) || base->getBeginLoc().isMacroID() ||
                        base->getType().isVolatileQualified()) return reject("expected simple receiver");
                    text+=(member->isArrow() ? "*" : "")+spelling(base);
                }
            } else if (!isa<DeclRefExpr>(ref)) return reject("expected direct callee");
            for (unsigned i=0;i<call->getNumArgs();++i) {
                const auto* arg=call->getArg(i);
                if (isa<CXXDefaultArgExpr>(arg) || arg->getBeginLoc().isMacroID() ||
                    arg->getEndLoc().isMacroID() || (instance && arg->HasSideEffects(ctx)))
                    return reject("redirect needs explicit safe arguments");
                if (instance || i) text+=", ";
                text+=spelling(arg);
            }
            text+=")";
            if (!gate.empty()) text="("+gate+" ? "+text+" : "+spelling(call)+")";
            plan.add(id+"#"+std::to_string(values.size()),makeRule(callExpr(equalsNode(call)),changeTo(cat(text))));
            values.push_back(ref);
        }
    }
    if (values.size()!=*expected) return reject("wrong expression count");
    if (redirect) return true;
    unsigned ordinal=0;
    for (auto* value:values) {
        if (value->getBeginLoc().isMacroID() || value->getEndLoc().isMacroID())
            return reject("macro expression");
        auto type=value->getType();
        if (hook.getNumParams()<1 || !ctx.hasSameType(hook.getReturnType(),type) ||
            !ctx.hasSameType(hook.getParamDecl(0)->getType(),type)) return reject("transform must preserve type");
        std::string captures;
        for (unsigned i=1; i<hook.getNumParams(); ++i) {
            auto* param=hook.getParamDecl(i);
            if (!param->getIdentifier()) return reject("unnamed transform capture");
            const ParmVarDecl* input=nullptr;
            for (auto* arg:target.parameters())
                if (arg->getIdentifier()==param->getIdentifier()) input=arg;
            if (!input || !ctx.hasSameType(input->getType(),param->getType()) ||
                !input->getType()->isScalarType() || input->getType().isVolatileQualified())
                return reject("expected an exact scalar parameter capture");
            captures+=", "+param->getNameAsString();
        }
        auto transform=cat("::"+id+"(",node(RootID),captures+")");
        if (!gate.empty()) transform=cat("(",gate," ? ",transform," : (",node(RootID),"))");
        plan.add(id+"#"+std::to_string(ordinal++),makeRule(expr(equalsNode(value)),changeTo(transform)));
    }
    return true;
}

bool bindCallback(RewritePlan& w, ASTContext& ctx, const FunctionDecl& handler, const std::string& gate) {
    auto id = handler.getQualifiedNameAsString();
    auto reject = [&](const char* msg) { std::cerr << id << ": " << msg << '\n'; return false; };
    auto* attr = handler.getAttr<AnnotateAttr>();
    if (!attr || (attr->getAnnotation() != "bind" && attr->getAnnotation() != "source_bind") || attr->args_size() < 2 ||
        !llvm::hasSingleElement(handler.specific_attrs<AnnotateAttr>()) ||
        handler.isVariadic() || (!handler.isThisDeclarationADefinition() &&
            (!handler.hasExternalFormalLinkage() || attr->getAnnotation()!="source_bind")))
        return reject("expected an annotated callback definition");
    auto args = attr->args_begin();
    auto* target = dyn_cast_or_null<FunctionDecl>(referenceTarget(args[0]));
    auto* def = target ? target->getDefinition() : nullptr;
    if (!def || !ctx.getSourceManager().isWrittenInMainFile(def->getLocation()))
        return reject("expected the target definition in this unit");
    auto* body = dyn_cast<CompoundStmt>(def->getBody());
    if (!body) return reject("expected function body");
    auto point = RewritePlan::literal(args[1]);
    if (auto handled=bindTransform(w,ctx,handler,*def,point,args,attr->args_size(),gate)) return *handled;
    if (point=="GUARD_WRITE") {
        if (attr->args_size()!=4 || handler.getNumParams() || !handler.getReturnType()->isBooleanType())
            return reject("GUARD_WRITE expects a name, operator and bool() callback");
        const auto name=RewritePlan::literal(args[2]), op=RewritePlan::literal(args[3]);
        if (name.empty() || (op!="=" && op!="++" && op!="--"))
            return reject("expected a named assignment, increment or decrement");
        const Expr* site=nullptr;
        auto writes=expr(anyOf(binaryOperator(hasOperatorName("=")),
            unaryOperator(anyOf(hasOperatorName("++"),hasOperatorName("--")))),
            forCallable(functionDecl(equalsNode(def))));
        for (const auto& item:match(findAll(writes.bind("update")),*body,ctx)) {
            const auto* update=item.getNodeAs<Expr>("update");
            const auto* assign=dyn_cast<BinaryOperator>(update);
            const auto* unary=dyn_cast<UnaryOperator>(update);
            if (assign ? op!="=" : UnaryOperator::getOpcodeStr(unary->getOpcode())!=op) continue;
            const auto* lhs=(assign ? assign->getLHS() : unary->getSubExpr())->IgnoreParenImpCasts();
            const auto* field=dyn_cast<MemberExpr>(lhs);
            const auto* variable=dyn_cast<DeclRefExpr>(lhs);
            const auto* decl=field ? field->getMemberDecl() : variable ? variable->getDecl() : nullptr;
            if (!decl || decl->getNameAsString()!=name) continue;
            auto parents=ctx.getParents(*update);
            auto* branch=parents.size()==1 ? parents[0].get<IfStmt>() : nullptr;
            if (site || parents.size()!=1 || (!parents[0].get<CompoundStmt>() &&
                (!branch || (branch->getThen()!=update && branch->getElse()!=update))))
                return reject("expected one standalone update");
            if (update->getBeginLoc().isMacroID() || update->getEndLoc().isMacroID() ||
                (assign ? assign->getOperatorLoc() : unary->getOperatorLoc()).isMacroID())
                return reject("macro update");
            site=update;
        }
        if (!site) return reject("missing named update");
        const auto allow=(gate.empty() ? "" : "!("+gate+") || ")+"::"+id+"()";
        // An expression preserves the association of an unbraced else.
        w.add(id,makeRule(expr(equalsNode(site)),changeTo(
            cat("((", allow, ") ? (void)(",node(RootID),") : (void)0)"))));
        return true;
    }
    const bool cancel=point=="CANCEL_IF";
    const bool result=point=="CANCEL_WITH", overwrite=point=="OVERWRITE";
    if (overwrite && (isa<CXXConstructorDecl>(def) || isa<CXXDestructorDecl>(def) ||
        !ctx.hasSameType(handler.getReturnType(),def->getReturnType())))
        return reject("OVERWRITE needs the original return type and an ordinary function");
    const bool cancelAfter = point=="CANCEL_AFTER_CALL";
    if (result || cancelAfter) {
        auto* type=handler.getReturnType()->getAsCXXRecordDecl();
        auto* spec=dyn_cast_or_null<ClassTemplateSpecializationDecl>(type);
        if (!spec || !spec->isInStdNamespace() || spec->getNameAsString()!="optional" ||
            spec->getTemplateArgs().size()!=1 ||
            !ctx.hasSameType(spec->getTemplateArgs()[0].getAsType(),def->getReturnType()))
            return reject(cancelAfter ? "CANCEL_AFTER_CALL needs std::optional of the original return type"
                                      : "CANCEL_WITH needs std::optional of the original return type");
    }
    bool fallthrough = point == "FALLTHROUGH";
    bool head = point == "HEAD", tail = point == "TAIL", handled = point == "HANDLED_IF";
    bool atCase = point == "CASE" || point == "AFTER_CASE";
    bool outerField = point == "GUARD_OUTER_FIELD";
    bool field = outerField || point == "GUARD_FIELD" || point == "BEFORE_FIELD";
    bool nested = point == "AFTER_MEMBER_STORE";
    bool decrement = point == "GUARD_DECREMENT", element = point == "AFTER_ELEMENT_STORE";
    bool guardStore = point == "GUARD_STORE" || decrement, receiver = point == "GUARD_RECEIVER";
    bool guard = guardStore || receiver || outerField || point == "GUARD_FIELD" || point == "GUARD_CALL";
    bool require = point == "REQUIRE_BEFORE_CALL";
    bool store = nested || element || guardStore || point == "BEFORE_STORE" || point == "AFTER_STORE", arg = point == "MODIFY_ARG";
    bool multi=point=="MODIFY_ARGS";
    Slice slice;
    unsigned arity=attr->args_size();
    if ((arg || multi || point=="BEFORE_CALL" || point=="AFTER_CALL") &&
        arity>=5 && referenceTarget(args[arity-1])) {
        arity-=2;
        if (!slice.init(ctx,*def,args+arity)) return reject("invalid slice");
    }
    bool after = cancelAfter || nested || element || point == "AFTER_CALL" || point == "AFTER_STORE";
    const bool indexedArg = arg && arity == 6;
    const bool indexed = indexedArg || ((cancelAfter || point == "BEFORE_CALL" || point == "AFTER_CALL") && arity == 5);
    if (!(multi || head || result || overwrite || cancel || handled || tail || fallthrough || atCase || field || guard || require || store || arg || after || point == "BEFORE_CALL"))
        return reject("unknown injection point");
    if (arity != (head || result || overwrite || cancel || handled || tail || fallthrough ? 2u : indexedArg ? 6u : indexed ? 5u : (arg || receiver || element || nested) ? 4u : 3u))
        return reject("incorrect selector arity");
    if (cancel && !def->getReturnType()->isVoidType()) return reject("CANCEL_IF needs void target");
    if ((handled || require) && !def->getReturnType()->isBooleanType())
        return reject("early return needs a bool target");
    if (!arg && !result && !cancelAfter && !overwrite && ((handled || cancel || guard || require) ? !handler.getReturnType()->isBooleanType()
                                              : !handler.getReturnType()->isVoidType()))
        return reject("incorrect callback return type");
    std::string call = "::" + id + "(";
    for (unsigned i=0; i<handler.getNumParams(); ++i) {
        auto* param = handler.getParamDecl(i);
        if (i) call += ", ";
        if (arg && i+1 == handler.getNumParams()) break;
        if (!param->getIdentifier()) return reject("unnamed capture");
        if (param->getName()=="self" && isa<CXXMethodDecl>(def) && !cast<CXXMethodDecl>(def)->isStatic())
            call += "*this";
        else call += param->getNameAsString();
    }
    // A disabled plugin must leave the original operation and its operands intact.
    const auto invoke = (gate.empty() ? "" : "if (" + gate + ") ") + call + ");";
    const auto active = gate.empty() ? "" : gate + " && ";
    const auto bypass = gate.empty() ? "" : "!" + gate + " || ";
    const auto returnIfSet = [&]() {
        const auto text="{ auto cpp_hooks_result = "+call+"); if (cpp_hooks_result) return *cpp_hooks_result; }";
        return gate.empty() ? text : "if ("+gate+") "+text;
    };
    if (overwrite) {
        const auto code="return "+call+");";
        if (gate.empty())
            w.add(id,makeRule(compoundStmt(equalsNode(body)),changeTo(cat("{ "+code+" }"))));
        else
            w.atEntry(body,"if ("+gate+") "+code);
    } else if (result) {
        w.atEntry(body,returnIfSet());
    } else if (head || handled || cancel) {
        auto text = handled ? "if (" + active + call + ")) return true;" : invoke;
        if (cancel) text="if ("+active+call+")) return;";
        w.atEntry(body,text);
    } else if (fallthrough) {
        if (!def->getReturnType()->isVoidType() || body->getRBracLoc().isMacroID() ||
            (!body->body_empty() && isa<ReturnStmt>(body->body_back())))
            return reject("expected a void function without a final return");
        w.add(id,makeRule(compoundStmt(equalsNode(body)),
            insertAfter(statements(RootID),cat("\n    "+invoke+"\n"))));
    } else if (tail) {
        const auto* last=body->body_empty() ? nullptr : dyn_cast<ReturnStmt>(body->body_back());
        if (!last || last->getBeginLoc().isMacroID()) return reject("expected final standalone return");
        w.add(id,makeRule(returnStmt(equalsNode(last)),insertBefore(node(RootID),cat(invoke+"\n    "))));
    } else if (atCase) {
        auto* value = dyn_cast<IntegerLiteral>(args[2]->IgnoreUnlessSpelledInSource());
        if (!value || value->getValue().getActiveBits()>31) return reject("expected integer case");
        const Stmt* sub = nullptr;
        for (const auto& hit : match(findAll(caseStmt().bind("case")), *body, ctx)) {
            auto* branch = hit.getNodeAs<CaseStmt>("case");
            if (branch->getRHS()) continue;
            Expr::EvalResult result;
            if (!branch->getLHS()->EvaluateAsInt(result, ctx) ||
                result.Val.getInt().getSExtValue() != value->getValue().getZExtValue()) continue;
            if (sub) return reject("duplicate matching case");
            sub = branch->getSubStmt();
        }
        if (!sub) return reject("missing matching case");
        if (point == "AFTER_CASE") {
            if (!isa<Expr>(sub)) return reject("expected expression statement after case");
            w.add(id,makeRule(stmt(equalsNode(sub)),insertAfter(statement(RootID),cat("\n        "+invoke))));
        } else {
            w.add(id,makeRule(stmt(equalsNode(sub)),insertBefore(node(RootID),cat(" ",invoke+"\n        "))));
        }
    } else {
        auto* anchor = referenceTarget(args[2]);
        if (!anchor) return reject("expected member or function pointer");
        const Stmt* statementSite = nullptr;
        if (field || store) {
            auto* f = dyn_cast<FieldDecl>(anchor);
            if (!f) return reject("expected a field");
            auto use = memberExpr(member(fieldDecl(equalsNode(f))));
            if (field) {
                auto branch=ifStmt(hasCondition(expr(hasDescendant(use))));
                if (outerField)
                    branch=ifStmt(branch,hasParent(compoundStmt(equalsNode(body))));
                auto hits = match(findAll(branch.bind("if")), *body,ctx);
                if (hits.size()!=1) return reject("expected one conditional reading that field");
                statementSite=hits[0].getNodeAs<IfStmt>("if");
            } else {
                auto assignment = expr(anyOf(binaryOperator(hasOperatorName("="),hasLHS(use)),
                    cxxOperatorCallExpr(hasOverloadedOperatorName("="),hasArgument(0,ignoringParenImpCasts(use)))));
                if (decrement)
                    assignment = expr(unaryOperator(hasOperatorName("--"), hasUnaryOperand(ignoringParenImpCasts(use))));
                if (nested) {
                    const auto* inner = dyn_cast_or_null<FieldDecl>(referenceTarget(args[3]));
                    if (!inner) return reject("expected a member field");
                    auto lhs = memberExpr(member(fieldDecl(equalsNode(inner))),
                        hasObjectExpression(ignoringParenImpCasts(use)));
                    assignment = expr(anyOf(binaryOperator(hasOperatorName("="), hasLHS(lhs)),
                        cxxOperatorCallExpr(hasOverloadedOperatorName("="), hasArgument(0, ignoringParenImpCasts(lhs)))));
                }
                if (element) {
                    auto* index = dyn_cast<IntegerLiteral>(args[3]->IgnoreUnlessSpelledInSource());
                    auto* array = ctx.getAsConstantArrayType(f->getType());
                    if (!index || !array || index->getValue().getActiveBits() > 31 ||
                        array->getSize().ule(index->getValue().getZExtValue()))
                        return reject("expected in-bounds array index");
                    auto lhs = arraySubscriptExpr(hasBase(ignoringParenImpCasts(use)),
                        hasIndex(ignoringParenImpCasts(integerLiteral(equals(index->getValue().getZExtValue())))));
                    assignment = expr(binaryOperator(hasOperatorName("="), hasLHS(lhs)));
                }
                // Local classes and lambdas can write the same field in a different function.
                auto store = expr(assignment, forFunction(functionDecl(equalsNode(def))));
                for (const auto& h:match(findAll(store.bind("store")),*body,ctx)) {
                    auto* write=h.getNodeAs<Stmt>("store");
                    auto* site=enclosingStatement(ctx,write);
                    // A guard must only skip the assignment, never its enclosing branch.
                    auto* cleanup=dyn_cast_or_null<ExprWithCleanups>(site);
                    const auto* standalone=cleanup ? cleanup->getSubExpr() : site;
                    if ((guardStore || nested || element) && standalone!=write) continue;
                    if (!site || statementSite) return reject("expected one field assignment");
                    statementSite=site;
                }
                if (!statementSite) return reject("expected one field assignment");
            }
        } else {
            auto* fn = dyn_cast<FunctionDecl>(anchor);
            if (!fn) return reject("expected a callee");
            const CallExpr* site = nullptr;
            unsigned index=0, expected=1;
            std::vector<const CallExpr*> calls;
            if (indexed) {
                auto number=[&](unsigned i)->unsigned {
                    auto* n=dyn_cast<IntegerLiteral>(args[i]->IgnoreUnlessSpelledInSource());
                    return n && n->getValue().getActiveBits()<=31 ? n->getValue().getZExtValue() : ~0u;
                };
                index = number(arity - 2);
                expected = number(arity - 1);
                if (expected==~0u || index>=expected) return reject("invalid call index or count");
            }
            auto* recv=receiver ? dyn_cast_or_null<FieldDecl>(referenceTarget(args[3])) : nullptr;
            if (receiver && !recv) return reject("expected a receiver field");
            for (const auto& hit : match(callExpr(forCallable(functionDecl(equalsNode(def)))).bind("call"), ctx)) {
                auto* call = hit.getNodeAs<CallExpr>("call");
                if (!slice.includes(call,ctx)) continue;
                auto* callee = call->getDirectCallee();
                if (!callee || callee->getCanonicalDecl() != fn->getCanonicalDecl()) continue;
                if (recv) {
                    auto* member=dyn_cast<CXXMemberCallExpr>(call);
                    if (!member) continue;
                    auto* obj=dyn_cast<MemberExpr>(member->getImplicitObjectArgument()->IgnoreParenImpCasts());
                    if (!obj || obj->getMemberDecl()!=recv) continue;
                }
                calls.push_back(call);
            }
            if (calls.size()>expected) return reject("duplicate matching call");
            if (calls.size()!=expected) return reject("missing matching call");
            // AST match traversal can visit outer statements before earlier nested calls.
            auto& sm=ctx.getSourceManager();
            llvm::sort(calls, [&](const auto* a, const auto* b) {
                return sm.isBeforeInTranslationUnit(a->getBeginLoc(),b->getBeginLoc());
            });
            site=calls[index];
            if (multi) {
                if ((isa<CXXMethodDecl>(fn) && !cast<CXXMethodDecl>(fn)->isStatic()) || fn->isVariadic() || !fn->getNumParams() ||
                    fn->getNumParams()!=handler.getNumParams() || site->getNumArgs()!=fn->getNumParams() ||
                    !isa<DeclRefExpr>(site->getCallee()->IgnoreParenImpCasts()) ||
                    site->getBeginLoc().isMacroID() || site->getEndLoc().isMacroID())
                    return reject("MODIFY_ARGS needs direct free/static call with explicit arguments");
                std::string params, names;
                for (unsigned j=0;j<fn->getNumParams();++j) {
                    auto t=fn->getParamDecl(j)->getType().getUnqualifiedType();
                    auto h=handler.getParamDecl(j)->getType();
                    if (!t->isScalarType() || !h->isLValueReferenceType() ||
                        !ctx.hasSameType(t,h.getNonReferenceType()) || isa<CXXDefaultArgExpr>(site->getArg(j)))
                        return reject("MODIFY_ARGS needs exact mutable scalar references");
                    if (j) { params+=", ";names+=", "; }
                    auto name="arg"+std::to_string(j);
                    std::string decl;
                    llvm::raw_string_ostream os(decl);
                    TypeName::getFullyQualifiedType(t,ctx,true).print(os,ctx.getPrintingPolicy(),name);
                    params+=decl; names+=name;
                }
                auto text="([]("+params+") -> decltype(auto) { "+(gate.empty()?"":"if ("+gate+") ")+
                    "::"+id+"("+names+"); return ::"+fn->getQualifiedNameAsString()+"("+names+"); })";
                auto* ref=site->getCallee()->IgnoreParenImpCasts();
                w.add(id,makeRule(expr(equalsNode(ref)),changeTo(cat(text))));
                return true;
            }
            if (arg) {
                auto* index=dyn_cast<IntegerLiteral>(args[3]->IgnoreUnlessSpelledInSource());
                if (!index || index->getValue().getActiveBits()>31 || !handler.getNumParams())
                    return reject("expected argument index and transform");
                unsigned i=index->getValue().getZExtValue();
                if (i>=site->getNumArgs() || i>=fn->getNumParams() || isa<CXXDefaultArgExpr>(site->getArg(i)))
                    return reject("argument not present");
                auto type=fn->getParamDecl(i)->getType();
                if (!ctx.hasSameType(type,handler.getReturnType()) ||
                    !ctx.hasSameType(type,handler.getParamDecl(handler.getNumParams()-1)->getType()))
                    return reject("argument transform must preserve type");
                auto* original=site->getArg(i)->IgnoreUnlessSpelledInSource();
                // The capture verifier deliberately strips implicit casts. Spell out
                // the original literal's array decay without changing its pointee
                // type or allowing any other conversion through the verifier.
                auto* decay=dyn_cast<ImplicitCastExpr>(site->getArg(i)->IgnoreParens());
                const bool literal=decay && decay->getCastKind()==CK_ArrayToPointerDecay &&
                    isa<clang::StringLiteral>(decay->getSubExpr()->IgnoreParens());
                auto transform = literal ? cat(call,"&(",node(RootID),")[0])")
                                         : cat(call,node(RootID),")");
                if (!gate.empty())
                    transform = cat("(",gate," ? ",transform," : (",node(RootID),"))");
                w.add(id,makeRule(expr(equalsNode(original)),changeTo(transform)));
                return true;
            }
            statementSite=enclosingStatement(ctx,site);
            if (cancelAfter && (statementSite != site || site->getEndLoc().isMacroID()))
                return reject("CANCEL_AFTER_CALL needs a standalone call");
            if (receiver && statementSite!=site) return reject("guard needs a standalone call");
        }
        if (!statementSite || statementSite->getBeginLoc().isMacroID())
            return reject("ambiguous statement boundary");
        auto selector=stmt(equalsNode(statementSite));
        if (after) {
            const auto text = cancelAfter ? returnIfSet() : invoke;
            w.add(id,makeRule(selector,insertAfter(statement(RootID),cat("\n    "+text))));
        } else {
            std::string text=invoke+"\n    ";
            if (guard) {
                auto* branch=dyn_cast<IfStmt>(statementSite);
                if (!guardStore && !receiver && (!branch || branch->getElse() || enclosingStatement(ctx,branch)!=branch))
                    return reject("guard needs a standalone if without else");
                text="if ("+bypass+call+")) ";
            }
            if (require) text="if ("+active+"!"+call+")) return false;\n    ";
            w.add(id,makeRule(selector,insertBefore(node(RootID),cat(text))));
        }
    }
    return true;
}

bool weaveTyped(std::string source, const std::string& file, const std::vector<std::string>& args, const std::string& gate) {
    auto parse=[&](const std::string& code) {return tooling::buildASTFromCodeWithArgs(code,args,file);};
    auto ast=parse(source);
    if (!ast || ast->getDiagnostics().hasErrorOccurred()) return false;
    RewritePlan w;
    auto& ctx=ast->getASTContext();
    auto callback=functionDecl(hasAttr(attr::Annotate));
    auto handlers=match(callback.bind("fn"),ctx);
    if (handlers.empty()) { std::cerr<<"no callbacks for "<<file<<'\n'; return false; }
    std::map<std::string,unsigned> expected;
    for (auto& item:handlers) {
        const auto& fn=*item.getNodeAs<FunctionDecl>("fn");
        const auto* attr=fn.getAttr<AnnotateAttr>();
        if (attr && attr->getAnnotation()!="bind" && attr->getAnnotation()!="source_bind") continue;
        if (!bindCallback(w,ctx,fn,gate)) return false;
        auto point=RewritePlan::literal(attr->args_begin()[1]);
        unsigned count=1;
        if (point=="RETURN" || point=="MODIFY_RETURN" || point=="MODIFY_CONSTANT" ||
            point=="MODIFY_VARIABLE" || point=="MODIFY_ASSIGNMENT" || point=="REDIRECT_CALL")
            count=cast<IntegerLiteral>(attr->args_begin()[point=="RETURN" || point=="MODIFY_RETURN" ? 2 : 3]->IgnoreUnlessSpelledInSource())->getValue().getZExtValue();
        if (!expected.emplace(fn.getQualifiedNameAsString(),count).second) return false;
    }
    if (expected.empty()) {std::cerr<<"no annotated hooks in "<<file<<"\n";return false;}
    auto output=w.finish(source,ctx);
    if (!output) return false;
    ast.reset();
    auto verify=parse(*output);
    if (!verify || verify->getDiagnostics().hasErrorOccurred()) return false;
    auto& check=verify->getASTContext();
    auto calls=match(callExpr(isExpansionInMainFile(),callee(callback)).bind("use"),check);

    for (auto& item:calls) {
        auto* call=item.getNodeAs<CallExpr>("use");
        auto* fn=call->getDirectCallee();
        auto it=expected.find(fn->getQualifiedNameAsString());
        if (it==expected.end()) continue;
        if (!it->second) {std::cerr<<"duplicate callback\n";return false;}
        --it->second;
        for (unsigned i=0;i<call->getNumArgs();++i) {
            auto from=call->getArg(i)->IgnoreParenImpCasts()->getType().getUnqualifiedType();
            auto to=fn->getParamDecl(i)->getType().getNonReferenceType().getUnqualifiedType();
            if (!check.hasSameType(from,to)) {
                std::cerr<<fn->getNameAsString()<<": capture type mismatch at "<<i<<'\n';
                return false;
            }
        }
        std::cerr<<file<<" -> "<<fn->getQualifiedNameAsString()<<'\n';
    }
    for (const auto& entry:expected) if (entry.second) {std::cerr<<"missing callback\n";return false;}
    std::cout<<*output;
    return true;
}
}

// Insert inside the owning class, then type-check the complete header again.
bool weaveMembers(int argc, char** argv) {
    if (argc<6) return false;
    unsigned count;
    if (llvm::StringRef(argv[3]).getAsInteger(10,count) || !count || count>unsigned(argc-4)/2) return false;
    std::vector<std::string> args(argv+4+2*count,argv+argc);
    args.push_back("-Wno-pragma-once-outside-header");
    std::ifstream input(argv[2],std::ios::binary);
    if (!input) return false;
    std::string code="#include \"hooks.hpp\"\n";
    code.append(std::istreambuf_iterator<char>(input),{});
    auto parse=[&] { return tooling::buildASTFromCodeWithArgs(code,args,argv[2]); };
    auto ast=parse();
    if (!ast || ast->getDiagnostics().hasErrorOccurred()) return false;
    auto& ctx=ast->getASTContext();
    auto& sm=ctx.getSourceManager();
    std::map<unsigned,std::string,std::greater<unsigned>> edits;
    for (unsigned i=0;i<count;++i) {
        std::string name=argv[4+2*i];
        auto hits=match(cxxRecordDecl(isDefinition(),isExpansionInMainFile(),unless(isImplicit()),
                                      hasName("::"+name)).bind("class"),ctx);
        if (hits.size()!=1) { std::cerr<<name<<": expected one class definition\n";return false; }
        auto* record=hits[0].getNodeAs<CXXRecordDecl>("class");
        auto end=record->getBraceRange().getEnd();
        if (!end.isFileID() || !sm.isWrittenInMainFile(end) || record->isDependentType() || record->isUnion())
            return false;
        std::ifstream file(argv[5+2*i],std::ios::binary);
        std::string fragment((std::istreambuf_iterator<char>(file)),{});
        if (fragment.empty()) return false;
        edits[sm.getFileOffset(end)] += "\nprivate:\n"+fragment+"\n";
    }
    for (auto& [pos,text]:edits) code.insert(pos,text);
    auto checked=parse();
    if (!checked || checked->getDiagnostics().hasErrorOccurred()) return false;
    std::cout<<code;
    return true;
}

int main(int argc, char** argv) {
    if (argc < 4) return 1;
    const std::string mode = argv[1], unit = argv[2];
    if (mode=="members") return weaveMembers(argc,argv) ? 0 : 3;
    if (mode=="index" || mode=="definitions") return indexHooks(mode=="definitions",unit,{argv+3,argv+argc}) ? 0 : 3;
    if (mode == "typed" || mode == "typed-gated") {
        const bool gated = mode == "typed-gated";
        if (gated && (argc < 5 || !*argv[4])) return 1;
        std::ifstream input(argv[3], std::ios::binary);
        if (!input) return 1;
        std::string code((std::istreambuf_iterator<char>(input)), {});
        return weaveTyped(std::move(code), unit, {argv + (gated ? 5 : 4), argv + argc},
                          gated ? argv[4] : "") ? 0 : 3;
    }
    return 1;
}
