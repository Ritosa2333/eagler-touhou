#pragma once
#include <cstddef>
#include <cstdlib>
#include <new>

// Include once per probe executable. Only count allocations during the measured frames.
namespace allocation_probe {
namespace {
bool counting = false;
std::size_t count = 0;

void begin() {
    count = 0;
    counting = true;
}

std::size_t end() {
    counting = false;
    return count;
}
}
}

void* operator new(std::size_t size) {
    if (allocation_probe::counting) ++allocation_probe::count;
    if (auto* p = std::malloc(size ? size : 1)) return p;
    throw std::bad_alloc();
}
void* operator new[](std::size_t size) { return ::operator new(size); }
void operator delete(void* p) noexcept { std::free(p); }
void operator delete[](void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }
void operator delete[](void* p, std::size_t) noexcept { std::free(p); }
