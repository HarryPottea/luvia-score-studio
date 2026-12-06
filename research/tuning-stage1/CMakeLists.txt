cmake_minimum_required(VERSION 3.24)
project(jwoo_tuning_lab LANGUAGES CXX)
include(FetchContent)
FetchContent_Declare(signalsmith-linear
 GIT_REPOSITORY https://github.com/Signalsmith-Audio/linear.git
 GIT_TAG 7bb1c8f36794d6980080ce817c91f8da8fe56a66)
FetchContent_MakeAvailable(signalsmith-linear)
FetchContent_Declare(signalsmith-stretch
 GIT_REPOSITORY https://github.com/Signalsmith-Audio/signalsmith-stretch.git
 GIT_TAG 88061fd4eda56a2353c5d65c74aa3f4ccf76f9da)
FetchContent_MakeAvailable(signalsmith-stretch)
add_executable(jwoo_stretch_lab stretch.cpp)
target_compile_features(jwoo_stretch_lab PRIVATE cxx_std_17)
target_link_libraries(jwoo_stretch_lab PRIVATE signalsmith-stretch)
# The pinned Stretch header lives at repository root, not only include/.
target_include_directories(jwoo_stretch_lab PRIVATE "${signalsmith-stretch_SOURCE_DIR}")
if(MSVC)
 target_compile_options(jwoo_stretch_lab PRIVATE /bigobj)
endif()
if(NOT EXISTS "${signalsmith-stretch_SOURCE_DIR}/signalsmith-stretch.h")
 message(FATAL_ERROR "Pinned Signalsmith header missing")
endif()
