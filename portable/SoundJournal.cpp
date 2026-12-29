#include <limits>

// Like the Web module's sound-identity-library.js, this lives outside the
// rewindable World. A pre-restore acknowledgement cannot own a new window.
extern "C" unsigned th128_host_capsule_next_serial() {
    static unsigned serial = 0;
    return serial == std::numeric_limits<int>::max() ? 0u : ++serial;
}
