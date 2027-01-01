#!/usr/bin/env bash
# Fetches the nodejs-mobile runtime that the app embeds (macOS / Linux; needs curl and unzip).
#
#   bash scripts/fetch-nodejs-mobile.sh
#
# Downloads the official nodejs-mobile v18.20.4 Android build and installs
#   bin/<abi>/libnode.so  -> app/src/main/jniLibs/<abi>/libnode.so   (arm64-v8a, armeabi-v7a, x86_64)
#   include/node          -> app/src/main/cpp/libnode/include/node   (headers used to compile native-lib.cpp)
# None of these files are committed to git (they are ~180 MB); run this once after cloning.
set -euo pipefail

VERSION="v18.20.4"
URL="https://github.com/nodejs-mobile/nodejs-mobile/releases/download/${VERSION}/nodejs-mobile-${VERSION}-android.zip"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JNI="$ROOT/app/src/main/jniLibs"
HEADERS="$ROOT/app/src/main/cpp/libnode"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading $URL"
curl -fL --retry 3 -o "$TMP/android.zip" "$URL"
unzip -q "$TMP/android.zip" -d "$TMP/x"

for abi in arm64-v8a armeabi-v7a x86_64; do
  src="$TMP/x/bin/$abi/libnode.so"
  if [ ! -f "$src" ]; then echo "Unexpected archive layout: missing bin/$abi/libnode.so" >&2; exit 1; fi
  mkdir -p "$JNI/$abi"
  cp -f "$src" "$JNI/$abi/libnode.so"
  echo "  installed app/src/main/jniLibs/$abi/libnode.so"
done

if [ ! -f "$TMP/x/include/node/node.h" ]; then echo "Unexpected archive layout: missing include/node/node.h" >&2; exit 1; fi
rm -rf "$HEADERS/include"
mkdir -p "$HEADERS/include"
cp -R "$TMP/x/include/node" "$HEADERS/include/node"
echo "  installed app/src/main/cpp/libnode/include/node (Node headers)"

echo "Done. You can now build with:  ./gradlew assembleRelease"
