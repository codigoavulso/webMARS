# Fuzix MIPS32 Kernel Makefile (internal webMARS toolchain)
# Uses Kconfig + defconfig (no dotfiles) for HTTP/release compatibility
TARGET = fuzix_mips32.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -Iinclude -DFUZIX_MIPS32=1
obj-y = crt0.o blk.o filesys.o process.o main.o
