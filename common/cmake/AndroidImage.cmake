include_guard(GLOBAL)

# The portable renderers use IMG_Load_IO for JPEG/PNG and IMG_SavePNG for
# screenshots. Share the same pinned SDL_image as their Web submodules.
function(eagler_add_android_image)
    include(FetchContent)
    set(BUILD_SHARED_LIBS ON)
    foreach(format ANI AVIF BMP GIF JXL LBM PCX PNM QOI SVG TGA TIF WEBP XCF XPM XV)
        set(SDLIMAGE_${format} OFF)
    endforeach()
    set(SDLIMAGE_BACKEND_STB ON)
    set(SDLIMAGE_PNG_LIBPNG OFF)
    set(SDLIMAGE_JPG_SAVE OFF)
    set(SDLIMAGE_SAMPLES OFF)
    set(SDLIMAGE_TESTS OFF)
    set(SDLIMAGE_INSTALL OFF)
    FetchContent_Declare(SDL_image
        GIT_REPOSITORY https://github.com/libsdl-org/SDL_image.git
        GIT_TAG bec9134a26c7d0f31b36d6083c25296e04cabff5
        GIT_SUBMODULES ""
        BINARY_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL_image"
        SUBBUILD_DIR "${CMAKE_CURRENT_BINARY_DIR}/sdk/SDL_image-populate")
    FetchContent_MakeAvailable(SDL_image)
    set(sdl_image_SOURCE_DIR "${sdl_image_SOURCE_DIR}" PARENT_SCOPE)
endfunction()
