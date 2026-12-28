cmake_minimum_required(VERSION 3.22.1)
project(gharbprocess LANGUAGES CXX)

add_library(gharbprocess SHARED gharb_process.cpp)
target_compile_features(gharbprocess PRIVATE cxx_std_17)
