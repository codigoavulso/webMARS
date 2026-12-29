// FreeRTOS MIPS32 public kernel API and data structures
// Models authentic TCB, Queue, Mutex, and heap_4 contracts
// Keeps layouts compact and 4-byte aligned for O32 ABI
// All routines run natively in kseg0 kernel privilege
#include "FreeRTOSConfig.h"

#define TASK_STATE_UNUSED     0
#define TASK_STATE_READY      1
#define TASK_STATE_RUNNING    2
#define TASK_STATE_BLOCKED    3
#define TASK_STATE_SUSPENDED  4

#define pdFALSE               0
#define pdTRUE                1
#define pdPASS                1
#define pdFAIL                0

#define QUEUE_TYPE_QUEUE      0
#define QUEUE_TYPE_SEMAPHORE  1
#define QUEUE_TYPE_MUTEX      2

struct TCB {
  int sp;
  int id;
  int priority;
  int base_priority;
  int state;
  int wake_tick;
  int switch_count;
  int stack_base;
  int stack_words;
  char name[16];
};

struct QueueObj {
  int used;
  int kind;
  int head;
  int tail;
  int count;
  int capacity;
  int owner_task;
  int lock_count;
  int total_sent;
  int total_recv;
  int items[16];
};

// Hardware & port helpers implemented in port.s and main.c
void uart_putc(int c);
void uart_puts(char *s);
void uart_putint(int n);
void uart_puthex(int v);
int uart_getc_poll(void);
int uart_getc_blocking(void);
void port_yield(void);
void port_enter_critical(void);
void port_exit_critical(void);
void port_start_first_task(int first_sp);
int port_init_stack(int stack_top, int entry_fn, int param);
int port_read_count(void);
int port_read_prid(void);
void port_arm_timer(int delta);
void port_halt(void);

// heap_4 allocator
void vPortHeapInit(void);
int pvPortMalloc(int size);
void vPortFree(int ptr);
int xPortGetFreeHeapSize(void);
int xPortGetMinimumEverFreeHeapSize(void);
int xPortGetHeapAllocCount(void);

// Scheduler & task management
void vTaskInitSystem(void);
int xTaskCreate(int entry_fn, char *name, int stack_words, int param, int priority);
void vTaskStartScheduler(void);
int vTaskSwitchContext(int current_sp);
int xTaskIncrementTick(void);
void vTaskDelay(int ticks);
void vTaskSuspend(int task_id);
void vTaskResume(int task_id);
int xTaskGetTickCount(void);
int xTaskGetCurrentId(void);
int xTaskGetContextSwitchCount(void);
void vTaskPrintList(void);

// Queues, semaphores & mutexes
void vQueueInitSystem(void);
int xQueueCreate(int capacity);
int xQueueSend(int qh, int value);
int xQueueReceive(int qh, int *out_value);
int uxQueueMessagesWaiting(int qh);
int xSemaphoreCreateMutex(void);
int xSemaphoreCreateCounting(int max_count, int initial_count);
int xSemaphoreTake(int sh);
int xSemaphoreGive(int sh);
void vQueuePrintStats(void);
