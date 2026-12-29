# RT-Thread MIPS32 Kernel Makefile (internal webMARS toolchain)
# Uses Kconfig + defconfig (no dotfiles) for HTTP/release compatibility
TARGET = rtthread_mips32.elf
LDSCRIPT = kernel.ld
ENTRY = _start
CFLAGS = -Iinclude -DRT_USING_FINSH=1
obj-y = context_mips.o mem.o ipc.o thread.o finsh.o
