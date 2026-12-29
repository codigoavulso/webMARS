# xv6-MIPS32 Kernel Makefile (internal webMARS toolchain)
# Compiles multi-file Unix kernel with Block Disk DMA filesystem and TLB
TARGET = xv6_mips32.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -Ikernel -DXV6_ARCH_MIPS32=1
obj-y = entry.o uart.o bio.o fs.o proc.o main.o
