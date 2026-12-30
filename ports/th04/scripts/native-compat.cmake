# The js-dos OpenGL redirect only supports desktop GL, while its DOSBox-X
# upstream already provides a complete software-only path. PC-98 uses the
# SDL surface renderer on all hosts. Keep the upstream option switched off.
set_source_files_properties("${NATIVE_DIR}/jsdos/jsdos-voodoo.cpp"
    "${NATIVE_DIR}/jsdos/jsdos-voodoo-vogl.cpp" PROPERTIES HEADER_FILE_ONLY ON)
function(th04_replace relative from to)
    set(file "${NATIVE_DIR}/${relative}")
    file(READ "${file}" original)
    string(REPLACE "${from}" "${to}" contents "${original}")
    if(NOT original STREQUAL contents)
        file(WRITE "${file}" "${contents}")
    endif()
endfunction()
set(hardware dosbox-x/src/hardware)
foreach(file IN ITEMS voodoo.cpp voodoo_opengl.h)
    th04_replace("${hardware}/${file}" "defined(C_OPENGL) || defined(JSDOS)" "defined(C_OPENGL)")
endforeach()
th04_replace("${hardware}/voodoo_opengl.cpp" "#elifndef JSDOS" "#else")
if(WIN32 OR ANDROID)
    # getentropy is not available in the Windows CRT or on older Android.
    th04_replace(jsdos/jsdos-net.cpp "#include <unistd.h>" "#include <random>")
    th04_replace(jsdos/jsdos-net.cpp "getentropy(&peerId, sizeof(peerId));" "peerId = std::random_device{}();")
endif()
if(WIN32)
    # Case-sensitive Windows SDK on Linux, and the correct 64-bit WNDPROC.
    set(dbroot "dosbox-x/src")
    th04_replace("${dbroot}/dosbox.cpp" "std::round(GetMsPassedFromStart() - ticksNew)" "round(GetMsPassedFromStart() - ticksNew)")
    foreach(file IN ITEMS "${hardware}/glide.cpp" "${hardware}/serialport/serialfile.cpp"
            "${hardware}/parport/filelpt.cpp" "${dbroot}/dos/dos_programs.cpp" "${dbroot}/dos/drive_local.cpp"
            "${dbroot}/libs/fluidsynth/fluid_sys.c" "${dbroot}/gui/menu_callback.cpp" jsdos/dosbox-x/jsdos-x-main.cpp)
        foreach(header IN ITEMS Shellapi.h ShlObj.h Shlobj.h Shlwapi.h Winsock2.h Commdlg.h)
            string(TOLOWER "${header}" lowercase)
            th04_replace("${file}" "${header}" "${lowercase}")
        endforeach()
    endforeach()
    # Match dos_mscdex.cpp. js-dos omits the physical Windows CD drivers,
    # but GCC can devirtualize InitNewMedia to the missing IOCTL backend.
    th04_replace("${dbroot}/dos/cdrom.h" "#if defined (WIN32)" "#if defined(WIN32) && !defined(JSDOS)")
    # The PC-98 installation has neither a host microphone nor a physical
    # ISA OPL board. Use DOSBox-X's existing disabled paths for these.
    th04_replace("${hardware}/sblaster.cpp" "#if defined(_MSC_VER) || defined(__MINGW64__)" "#if 0 // no host microphone")
    th04_replace("${hardware}/hardopl.h" "defined _WIN32 || defined BSD" "defined BSD")
    # The js-dos tinyfd backend logs directly, without an external shell or
    # the GUI-only escape helpers that are absent in this pinned revision.
    th04_replace(jsdos/dosbox-x/jsdos-x-main.cpp "convert_escape_newlines(aMessage)" "_strdup(aMessage)")
    th04_replace(jsdos/dosbox-x/jsdos-x-main.cpp "revert_escape_newlines(lMessage)" "_strdup(lMessage)")
    set(dll "${dbroot}/libs/fluidsynth/fluid_dll.c")
    th04_replace("${dll}" "long FAR PASCAL fluid_win32_wndproc" "LRESULT CALLBACK fluid_win32_wndproc")
    th04_replace("${dll}" "(long)DefWindowProc" "DefWindowProc")
endif()

# DOSBox-X mutates the process environment with pointers into its own DSO.
# The SDL3 host owns all devices and does not need SDL 1.2 workarounds.
# Avoid leaving invalid putenv strings behind after a room restart.
set(runner "${NATIVE_DIR}/jsdos/dosbox-x/jsdos-x-main.cpp")
file(READ "${runner}" source)
string(FIND "${source}" "/* -- SDL init hackery */" begin)
if(begin GREATER_EQUAL 0)
    string(SUBSTRING "${source}" 0 ${begin} before)
    string(SUBSTRING "${source}" ${begin} -1 after)
    string(FIND "${after}" "sdl.init_ignore = true;" end)
    if(end LESS 0)
        message(FATAL_ERROR "TH04 js-dos SDL initialization changed")
    endif()
    string(SUBSTRING "${after}" ${end} -1 after)
    file(WRITE "${runner}" "${before}${after}")
endif()
