#pragma once
#include "Platform.hpp"
#include <eagler/io/Tha1Archive.hpp>

namespace th12host {
using eagler::io::tha1::CryptParams;
using eagler::io::tha1::resource_decrypt;
using eagler::io::tha1::resource_encrypt;
using eagler::io::tha1::lzss_decode;
using eagler::io::tha1::lzss_literals;

class Archive : public eagler::io::tha1::Archive {
public:
    Archive() : eagler::io::tha1::Archive({host::open_file, host::exists, host::list_files, host::read_file}) {}
};
}
