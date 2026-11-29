#pragma once
#ifdef __EXCEPTIONS
#define THKKD_THROW(ex) throw (ex)
#else
#include <cstdlib>
#define THKKD_THROW(ex) std::abort()
#endif
