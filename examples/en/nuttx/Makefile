# Apache NuttX MIPS32 Makefile (internal webMARS toolchain)
# Builds POSIX-like RTOS with VFS, kmm heap, mq/sem IPC, and NuttShell (NSH)
TARGET = nuttx_mips32.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -Iinclude -DCONFIG_ARCH_MIPS=1
obj-y = arch_mips.o mm.o sched.o vfs.o nsh.o
