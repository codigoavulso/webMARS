// FreeRTOS MIPS32 configuration header
// Bridges Kconfig-generated autoconf.h into kernel macros
// Adjust task and heap limits here for larger workloads
// Every setting is compiled directly inside webMARS
#include "autoconf.h"

#define configMAX_PRIORITIES        4
#define configMAX_TASKS             8
#define configMINIMAL_STACK_SIZE    256
#define configTOTAL_HEAP_SIZE       16384
#define configMAX_QUEUES            4
#define configMAX_QUEUE_DEPTH       16
#define configUART_BASE             0xffff0200
#define configPIC_BASE              0xffff0100
#define configDISK_BASE             0xffff0300

#ifdef CONFIG_FREERTOS_TICK_CYCLES
#define configTICK_CYCLES           CONFIG_FREERTOS_TICK_CYCLES
#else
#define configTICK_CYCLES           400
#endif
