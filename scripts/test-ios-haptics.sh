#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .test-build/native
xcrun swiftc \
  -module-cache-path .test-build/native/module-cache \
  modules/continuous-vibration/ios/ContinuousVibrationPlayer.swift \
  tests/native/ContinuousVibrationPatternTests.swift \
  -o .test-build/native/haptic-pattern-tests
.test-build/native/haptic-pattern-tests
