CC ?= cc
CPPFLAGS += -DPARK_NATIVE
CFLAGS ?= -O2
CFLAGS += -std=c99 -Wall -Wextra -Wpedantic -Werror
BUILD_DIR ?= ../../tmp/parkmgr-native
SOURCES := $(wildcard src/*.c src/*.h)

.PHONY: all test
all: $(BUILD_DIR)/parkmgr

$(BUILD_DIR):
	mkdir -p "$@"

$(BUILD_DIR)/parkmgr: $(SOURCES) | $(BUILD_DIR)
	$(CC) $(CPPFLAGS) $(CFLAGS) src/main.c $(LDFLAGS) $(LDLIBS) -o "$@"

$(BUILD_DIR)/parkmgr-checks: tests/checks.c $(SOURCES) | $(BUILD_DIR)
	$(CC) $(CPPFLAGS) $(CFLAGS) tests/checks.c $(LDFLAGS) $(LDLIBS) -o "$@"

test: all $(BUILD_DIR)/parkmgr-checks
	sh tests/run_tests.sh "$(abspath $(BUILD_DIR))"
