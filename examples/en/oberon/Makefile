# Oberon System MIPS32 Makefile (internal webMARS toolchain)
# Full tiled GUI OS with Mouse MMIO, Bitmap Framebuffer, RedSea-free Oberon FS,
# Mark-and-Sweep GC, Module Loader, Text Editor, Draw Frame, and M.P Click Execution
TARGET = oberon_mips32.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -Iinclude -DOBERON_ARCH_MIPS32=1
obj-y = boot.o display.o input.o files.o kernel.o texts.o viewers.o apps.o main.o
