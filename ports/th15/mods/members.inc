// Session objects are already saved by value. PlayerLife contains references,
// so its rollback extension joins the existing tuple of selected fields.
static bool weaveMembers(std::string source, std::vector<std::string> args) {
    args.insert(args.end(), {"-include", "multiplayer-fields.hpp", "-Wno-pragma-once-outside-header"});
    auto ast = tooling::buildASTFromCodeWithArgs(source, args, "PlayerLife.hpp");
    if (!ast || ast->getDiagnostics().hasErrorOccurred()) return false;
    auto& ctx = ast->getASTContext();
    auto& sm = ctx.getSourceManager();
    auto ns = match(namespaceDecl(hasName("::th15::mod_fields")).bind("fields"), ctx);
    if (ns.size() != 1) return false;
    std::map<unsigned, std::string, std::greater<>> edits;
    unsigned owners = 0;
    for (auto* decl : ns[0].getNodeAs<NamespaceDecl>("fields")->decls()) {
        auto* ext = dyn_cast<CXXRecordDecl>(decl);
        if (!ext || !ext->isThisDeclarationADefinition() || ext->field_empty() ||
            ext->getNumBases() || ext->isUnion()) return false;
        const auto owner = ext->getNameAsString();
        const bool session = owner == "PlayerLifeSession";
        if (!session && owner != "PlayerLife") {
            std::cerr << "unsupported member owner " << owner << '\n';
            return false;
        }
        ++owners;
        auto records = match(cxxRecordDecl(isDefinition(), isExpansionInMainFile(),
            hasName("::th15::" + owner)).bind("owner"), ctx);
        if (records.size() != 1) return false;
        auto* dest = records[0].getNodeAs<CXXRecordDecl>("owner");
        auto close = dest->getBraceRange().getEnd();
        if (close.isMacroID()) return false;
        // Preserve the existing player layout: stock after state, seat at the end.
        auto slot = close;
        if (!session) {
            auto age = match(fieldDecl(hasParent(cxxRecordDecl(equalsNode(dest))),
                                       hasName("age"), isPublic()).bind("age"), ctx);
            if (age.size() != 1) return false;
            slot = age[0].getNodeAs<FieldDecl>("age")->getBeginLoc();
            if (slot.isMacroID()) return false;
        }
        std::string fields, display, rollback;
        for (auto* d : ext->decls()) {
            if (d->isImplicit()) continue;
            auto* f = dyn_cast<FieldDecl>(d);
            if (!f) return false;
            const auto name = f->getNameAsString();
            auto invalid = [&](const char* why) {
                std::cerr << owner << "::" << name << ": " << why << '\n';
                return false;
            };
            if (name.empty() || name == "rollback_fields" || !dest->lookup(f->getDeclName()).empty())
                return invalid("duplicate or reserved field");
            auto* a = f->getAttr<AnnotateAttr>();
            if (!a || !llvm::hasSingleElement(f->specific_attrs<AnnotateAttr>()) ||
                (a->getAnnotation() != "rollback" && a->getAnnotation() != "presentation"))
                return invalid("expected one field policy");
            const bool saved = a->getAnnotation() == "rollback";
            if (session && !saved) return invalid("session is copied in full");
            auto* init = f->getInClassInitializer();
            auto type = f->getType();
            if (f->isBitField() || f->isMutable() || type.hasQualifiers() || !type->isIntegerType() ||
                type->isEnumeralType() || !init || !f->getTypeSourceInfo() || f->getTypeSourceInfo()->getTypeLoc().getBeginLoc().isMacroID() || init->getEndLoc().isMacroID())
                return invalid("expected initialized scalar");
            auto text = [&](SourceRange r) {
                return Lexer::getSourceText(CharSourceRange::getTokenRange(r), sm, ctx.getLangOpts()).str();
            };
            auto spelling = text(f->getTypeSourceInfo()->getTypeLoc().getSourceRange());
            auto literal = text(init->getSourceRange());
            if (type->isBooleanType()) {
                if (spelling != "bool" || (literal != "true" && literal != "false"))
                    return invalid("expected boolean literal");
            } else {
                auto* val = dyn_cast<IntegerLiteral>(init->IgnoreParenImpCasts());
                if (!val || (spelling != "u32" && spelling != "i32" && spelling != "u8") ||
                    val->getValue().getActiveBits() > ctx.getTypeSize(type) - type->isSignedIntegerType())
                    return invalid("expected fixed-width field with in-range literal");
            }
            (saved ? fields : display) += "\n    " + spelling + " " + name + " = " + literal + ";";
            if (saved) rollback += (rollback.empty() ? "" : ", ") + name;
        }
        edits[sm.getFileOffset(slot)] += fields + "\n" + (session ? "" : "    ");
        if (!session)
            edits[sm.getFileOffset(close)] += display + "\n    auto rollback_fields() noexcept { return std::tie(" + rollback + "); }\n";
    }
    if (owners != 2) return false;
    for (auto& [offset, text] : edits) source.insert(offset, text);
    std::cout << "#include <tuple>\n" << source;
    return true;
}
