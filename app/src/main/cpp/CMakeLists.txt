cmake_minimum_required(VERSION 3.22.1)
project(t2d_native C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# libnode.so is shipped per ABI in app/src/main/jniLibs/<abi>/ (copied from nodejs-mobile v18.20.4)
# and packaged into the APK from there. For linking we point CMake at the same file.
set(LIBNODE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}")

add_library(libnode SHARED IMPORTED)
set_target_properties(libnode PROPERTIES
        IMPORTED_LOCATION "${LIBNODE_DIR}/libnode.so"
        IMPORTED_NO_SONAME TRUE)

add_library(native-lib SHARED native-lib.cpp)
target_include_directories(native-lib PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/libnode/include/node")
target_link_libraries(native-lib libnode log)
