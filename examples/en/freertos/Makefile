# FreeRTOS MIPS32 Kernel Makefile (internal webMARS toolchain)
# Uses Kconfig + .config to generate autoconf.h automatically
TARGET = freertos_mips32.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -Iinclude -DFREERTOS_PORT_MIPS32=1
obj-y = port.o heap_4.o queue.o tasks.o main.o
