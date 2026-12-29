# Builds one self-contained library (opus_ct2.dll, libopus_ct2.dylib or
# libopus_ct2.so): CTranslate2 and SentencePiece, linked statically behind the
# small C interface in opus_ct2.h. See README.md.
cmake_minimum_required(VERSION 3.24)

# Policies the dependencies would otherwise reset to their old behavior.
set(CMAKE_POLICY_VERSION_MINIMUM 3.5)
set(CMAKE_POLICY_DEFAULT_CMP0077 NEW)
set(CMAKE_POLICY_DEFAULT_CMP0091 NEW)

set(CMAKE_OSX_DEPLOYMENT_TARGET 11.0 CACHE STRING "")
project(opus_ct2 C CXX)

if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_C_VISIBILITY_PRESET hidden)
set(CMAKE_CXX_VISIBILITY_PRESET hidden)
# Static C runtime: users do not need the Visual C++ redistributable.
set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded)

# CPU only. oneDNN runs the matrix math, picking the instructions of the processor
# when it runs. In sequence, so there is no OpenMP runtime to ship.
set(BUILD_SHARED_LIBS OFF)
set(WITH_MKL OFF)
set(WITH_DNNL ON)
set(OPENMP_RUNTIME NONE)
set(BUILD_CLI OFF)
set(SPM_ENABLE_SHARED OFF)
set(SPM_ENABLE_TCMALLOC OFF)

set(DNNL_LIBRARY_TYPE STATIC CACHE STRING "")
set(DNNL_CPU_RUNTIME SEQ CACHE STRING "")
set(DNNL_BUILD_TESTS OFF CACHE BOOL "")
set(DNNL_BUILD_EXAMPLES OFF CACHE BOOL "")
set(ONEDNN_BUILD_GRAPH OFF CACHE BOOL "")
# Only what CTranslate2 calls; the reorder does not build without the convolution.
set(DNNL_ENABLE_WORKLOAD INFERENCE CACHE STRING "")
set(DNNL_ENABLE_PRIMITIVE "MATMUL;REORDER;CONVOLUTION" CACHE STRING "")

# Pinned by commit; tags can move.
include(FetchContent)
FetchContent_Declare(onednn
  GIT_REPOSITORY https://github.com/uxlfoundation/oneDNN.git
  GIT_TAG 74d04752d9eaefff6a9ff62466c4d20b155e5bca) # v3.11.3
FetchContent_MakeAvailable(onednn)
# CTranslate2 looks for an installed oneDNN; these answer with the one built here.
set(DNNL_INCLUDE_DIR ${onednn_SOURCE_DIR}/include ${onednn_BINARY_DIR}/include)
set(DNNL_LIBRARY $<TARGET_FILE:dnnl>)
FetchContent_Declare(ctranslate2
  GIT_REPOSITORY https://github.com/OpenNMT/CTranslate2.git
  GIT_TAG 270f605ba80d3c4dc5a73e6a40351420b3deab25 # v4.9.2
  GIT_SUBMODULES third_party/cpu_features third_party/spdlog)
# 0.2.1 is the last version that bundles its own protobuf and Abseil.
FetchContent_Declare(sentencepiece
  GIT_REPOSITORY https://github.com/google/sentencepiece.git
  GIT_TAG 31646a467d2051eb904e0b45de3a73e91fe1c1e3) # v0.2.1
FetchContent_MakeAvailable(ctranslate2 sentencepiece)
add_dependencies(ctranslate2 dnnl)
# CTranslate2 unsets the global flag, but its code ends up in a shared library.
set_target_properties(ctranslate2 PROPERTIES POSITION_INDEPENDENT_CODE ON)
# Without this, SentencePiece cannot open a path with accents on Windows.
target_compile_definitions(sentencepiece-static PRIVATE UNICODE _UNICODE)

add_library(opus_ct2 SHARED opus_ct2.cpp)
target_include_directories(opus_ct2 PRIVATE ${sentencepiece_SOURCE_DIR}/src)
target_link_libraries(opus_ct2 PRIVATE ctranslate2 sentencepiece-static)

# Drop unused code and keep the dependencies' symbols private.
if(APPLE)
  target_link_options(opus_ct2 PRIVATE -Wl,-dead_strip -Wl,-x)
elseif(UNIX)
  target_link_options(opus_ct2 PRIVATE
    -Wl,--gc-sections -Wl,--exclude-libs,ALL -s -static-libstdc++ -static-libgcc)
endif()
