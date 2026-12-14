#pragma once
#include "EclContext.hpp"
namespace th10 {
struct EclResourceEnvironment;
struct EclSubroutine {const char* name; const u8* header;};
struct EclProgram {
    void* original_virtual_table;
    i32 file_count;
    i32 subroutine_count;
    u8* loaded_files[32];
    EclSubroutine* sorted_subroutines;
    u32 loaded_sizes[32];
    void initialize(void* type_table) noexcept;
    // Takes ownership on success. References use load-order byte offsets,
    // reserving zero for null, independently of the host pointer width.
    i32 attach_file(u8* data,u32 size,EclResourceEnvironment& environment);
    i32 load(const char* name,EclResourceEnvironment& environment);
    void release_files(EclResourceEnvironment& environment);
    void release_lookup(EclResourceEnvironment& environment,void* type_table);
    EclInstruction* find(const char* name) const noexcept;
    u32 reference(const void* address) const noexcept;
    u8* resolve(u32 reference,u32 size=1) const noexcept;
};
#if UINTPTR_MAX == UINT32_MAX
static_assert(offsetof(EclProgram,sorted_subroutines)==0x8c);
#endif
struct EclServices : EclGlobals {
#ifdef TH_ENABLE_THPRAC
    // F4 time lock (thprac_th10.cpp:527-547, EHOOK 0x44fb9f): return true to hold
    // the ECL sub-time for this context instead of adding the frame elapsed.
    // Implementations may clamp context.time before the caller skips the add.
    virtual bool hold_time(EclContext& context,float& elapsed){return false;}
#endif
    virtual i32 command(EclContext& context)=0;
    virtual void* allocate(u32 bytes)=0;
    virtual void release(void* memory)=0;
};
// The first slot is the original owner's virtual table, retained only while
// testing against original objects. Game callbacks are explicit EclServices.
struct EclOwner {
    void* original_virtual_table;
    EclContext* active;
    EclContext root;
    EclProgram* program;
    ListNode<EclContext> threads;
    void construct(void* type_table) noexcept;
    ListNode<EclContext>* find_thread(i32 id) noexcept;
    void cancel_secondary_threads() noexcept;
    void spawn_thread(i32 id,u32 skipped_arguments,EclServices& services);
    i32 update_threads(float elapsed,EclServices& services);
    void reset_threads(EclServices& services);
    void initialize_context() noexcept;
    void release_threads(EclServices& services);
    void select_subroutine(const char* name) noexcept;
};
#if UINTPTR_MAX == UINT32_MAX
static_assert(offsetof(EclOwner,program)==0x102c);
static_assert(offsetof(EclOwner,threads)==0x1030);
#endif
i32 call_subroutine(EclContext& target,EclContext& source,u32 skipped_arguments,EclServices& services);
}
