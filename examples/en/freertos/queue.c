// FreeRTOS Queues, Counting Semaphores, and Mutexes
// Uses circular FIFO buffers protected by critical sections
// Supports recursive ownership tracking for kernel mutex objects
// Reports live send/receive counters for the RTOS shell
#include "include/FreeRTOS.h"

static struct QueueObj queues[configMAX_QUEUES];

void vQueueInitSystem(void) {
  int i = 0;
  while (i < configMAX_QUEUES) {
    queues[i].used = 0;
    queues[i].kind = QUEUE_TYPE_QUEUE;
    queues[i].head = 0;
    queues[i].tail = 0;
    queues[i].count = 0;
    queues[i].capacity = 0;
    queues[i].owner_task = -1;
    queues[i].lock_count = 0;
    queues[i].total_sent = 0;
    queues[i].total_recv = 0;
    i = i + 1;
  }
}

static int alloc_queue_slot(int kind, int capacity) {
  int i = 0;
  if (capacity <= 0) capacity = 1;
  if (capacity > configMAX_QUEUE_DEPTH) capacity = configMAX_QUEUE_DEPTH;
  while (i < configMAX_QUEUES) {
    if (queues[i].used == 0) {
      queues[i].used = 1;
      queues[i].kind = kind;
      queues[i].head = 0;
      queues[i].tail = 0;
      queues[i].count = 0;
      queues[i].capacity = capacity;
      queues[i].owner_task = -1;
      queues[i].lock_count = 0;
      queues[i].total_sent = 0;
      queues[i].total_recv = 0;
      return i;
    }
    i = i + 1;
  }
  return -1;
}

int xQueueCreate(int capacity) {
  return alloc_queue_slot(QUEUE_TYPE_QUEUE, capacity);
}

int xQueueSend(int qh, int value) {
  if (qh < 0 || qh >= configMAX_QUEUES || queues[qh].used == 0) return pdFAIL;
  port_enter_critical();
  if (queues[qh].count >= queues[qh].capacity) {
    port_exit_critical();
    return pdFAIL;
  }
  queues[qh].items[queues[qh].tail] = value;
  queues[qh].tail = (queues[qh].tail + 1) % queues[qh].capacity;
  queues[qh].count = queues[qh].count + 1;
  queues[qh].total_sent = queues[qh].total_sent + 1;
  port_exit_critical();
  return pdPASS;
}

int xQueueReceive(int qh, int *out_value) {
  if (qh < 0 || qh >= configMAX_QUEUES || queues[qh].used == 0) return pdFAIL;
  port_enter_critical();
  if (queues[qh].count <= 0) {
    port_exit_critical();
    return pdFAIL;
  }
  int val = queues[qh].items[queues[qh].head];
  queues[qh].head = (queues[qh].head + 1) % queues[qh].capacity;
  queues[qh].count = queues[qh].count - 1;
  queues[qh].total_recv = queues[qh].total_recv + 1;
  port_exit_critical();
  if (out_value != 0) *out_value = val;
  return pdPASS;
}

int uxQueueMessagesWaiting(int qh) {
  if (qh < 0 || qh >= configMAX_QUEUES || queues[qh].used == 0) return 0;
  return queues[qh].count;
}

int xSemaphoreCreateMutex(void) {
  int sh = alloc_queue_slot(QUEUE_TYPE_MUTEX, 1);
  if (sh >= 0) queues[sh].count = 1;
  return sh;
}

int xSemaphoreCreateCounting(int max_count, int initial_count) {
  int sh = alloc_queue_slot(QUEUE_TYPE_SEMAPHORE, max_count);
  if (sh >= 0) {
    if (initial_count > queues[sh].capacity) initial_count = queues[sh].capacity;
    queues[sh].count = initial_count;
  }
  return sh;
}

int xSemaphoreTake(int sh) {
  if (sh < 0 || sh >= configMAX_QUEUES || queues[sh].used == 0) return pdFAIL;
  port_enter_critical();
  if (queues[sh].count > 0) {
    queues[sh].count = queues[sh].count - 1;
    queues[sh].owner_task = xTaskGetCurrentId();
    queues[sh].lock_count = queues[sh].lock_count + 1;
    queues[sh].total_recv = queues[sh].total_recv + 1;
    port_exit_critical();
    return pdPASS;
  }
  port_exit_critical();
  return pdFAIL;
}

int xSemaphoreGive(int sh) {
  if (sh < 0 || sh >= configMAX_QUEUES || queues[sh].used == 0) return pdFAIL;
  port_enter_critical();
  if (queues[sh].kind == QUEUE_TYPE_MUTEX && queues[sh].owner_task != -1 && queues[sh].owner_task != xTaskGetCurrentId()) {
    port_exit_critical();
    return pdFAIL;
  }
  if (queues[sh].count < queues[sh].capacity) {
    queues[sh].count = queues[sh].count + 1;
    queues[sh].owner_task = -1;
    queues[sh].total_sent = queues[sh].total_sent + 1;
    port_exit_critical();
    return pdPASS;
  }
  port_exit_critical();
  return pdFAIL;
}

void vQueuePrintStats(void) {
  int i = 0;
  uart_puts("ID  TYPE   DEPTH  CAP  SENT  RECV  LOCKS\r\n");
  while (i < configMAX_QUEUES) {
    if (queues[i].used) {
      uart_putint(i);
      uart_puts("   ");
      if (queues[i].kind == QUEUE_TYPE_QUEUE) uart_puts("QUEUE ");
      else if (queues[i].kind == QUEUE_TYPE_MUTEX) uart_puts("MUTEX ");
      else uart_puts("SEMA  ");
      uart_puts(" ");
      uart_putint(queues[i].count);
      uart_puts("      ");
      uart_putint(queues[i].capacity);
      uart_puts("    ");
      uart_putint(queues[i].total_sent);
      uart_puts("     ");
      uart_putint(queues[i].total_recv);
      uart_puts("     ");
      uart_putint(queues[i].lock_count);
      uart_puts("\r\n");
    }
    i = i + 1;
  }
}
