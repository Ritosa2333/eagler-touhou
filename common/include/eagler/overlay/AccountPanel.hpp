#pragma once

#include <array>
#include <string>

namespace eagler::overlay {

// Use this directly inside an existing ImGui frame. The caller owns input,
// the font atlas and composition when other ImGui panels share the renderer.
class AccountForm {
public:
    struct Credentials { std::string identity, password; };
    struct Result { Credentials credentials; bool close = false; };

    ~AccountForm();
    Result Draw(bool pending, const std::string& issue);

private:
    std::array<char, 255> identity{};
    std::array<char, 1025> password{};
    bool fresh = true;
    bool submitted = false;
};

}
