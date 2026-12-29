// FreeRTOS MIPS32 kernel entry, demo tasks, and interactive UART shell
// Drives the 16550 UART directly at mmioBase + 0x200 (0xffff0200)
// Spawns Producer, Consumer, Shell, and Idle real-time tasks
// Demonstrates preemptive COP0 timer IRQs, queues, mutexes, and heap_4
#include "include/FreeRTOS.h"

static int work_queue = -1;
static int print_mutex = -1;
static int produced_total = 0;
static int consumed_total = 0;
static int idle_loops = 0;
static int selftest_done = 0;

void uart_putc(int c) {
  int base = configUART_BASE;
  __asm__ volatile ("sb %0, 0(%1)" : : "r"(c), "r"(base));
}

void uart_puts(char *s) {
  int i = 0;
  while (s[i] != 0) {
    uart_putc(s[i]);
    i = i + 1;
  }
}

void uart_putint(int n) {
  char buf[16];
  int i = 0;
  if (n == 0) { uart_putc(48); return; }
  if (n < 0) { uart_putc(45); n = -n; }
  while (n > 0) {
    buf[i] = 48 + (n % 10);
    n = n / 10;
    i = i + 1;
  }
  while (i > 0) {
    i = i - 1;
    uart_putc(buf[i]);
  }
}

void uart_puthex(int v) {
  char hex[17];
  hex[0] = '0'; hex[1] = '1'; hex[2] = '2'; hex[3] = '3';
  hex[4] = '4'; hex[5] = '5'; hex[6] = '6'; hex[7] = '7';
  hex[8] = '8'; hex[9] = '9'; hex[10] = 'a'; hex[11] = 'b';
  hex[12] = 'c'; hex[13] = 'd'; hex[14] = 'e'; hex[15] = 'f';
  uart_puts("0x");
  int shift = 28;
  while (shift >= 0) {
    int nib = (v >> shift) & 15;
    uart_putc(hex[nib]);
    shift = shift - 4;
  }
}

int uart_getc_poll(void) {
  int base = configUART_BASE;
  int lsr = 0;
  __asm__ volatile ("lbu %0, 0x14(%1)" : "=r"(lsr) : "r"(base));
  if ((lsr & 1) == 0) return -1;
  int ch = 0;
  __asm__ volatile ("lbu %0, 0(%1)" : "=r"(ch) : "r"(base));
  return ch;
}

int uart_getc_blocking(void) {
  int ch = -1;
  while (ch < 0) {
    ch = uart_getc_poll();
    if (ch < 0) port_yield();
  }
  return ch;
}

static int str_eq(char *a, char *b) {
  int i = 0;
  while (a[i] != 0 && b[i] != 0) {
    if (a[i] != b[i]) return 0;
    i = i + 1;
  }
  return a[i] == b[i];
}

static int last_was_cr = 0;

static void read_line(char *buf, int max_len) {
  int len = 0;
  while (1) {
    int ch = uart_getc_blocking();
    if (ch == 10 && last_was_cr) { last_was_cr = 0; continue; }
    if (ch == 13 || ch == 10) {
      last_was_cr = (ch == 13);
      uart_puts("\r\n");
      buf[len] = 0;
      return;
    }
    last_was_cr = 0;
    if ((ch == 8 || ch == 127) && len > 0) {
      len = len - 1;
      uart_puts("\b \b");
      continue;
    }
    if (ch >= 32 && ch < 127 && len < max_len - 1) {
      buf[len] = ch;
      len = len + 1;
      uart_putc(ch);
    }
  }
}

static void task_idle(int param) {
  while (1) {
    idle_loops = idle_loops + 1;
    port_yield();
  }
}

static void task_producer(int param) {
  int seq = 1;
  while (1) {
    if (xQueueSend(work_queue, seq * 10) == pdPASS) {
      produced_total = produced_total + 1;
      seq = seq + 1;
    }
    if (produced_total >= 4) {
      vTaskDelay(3);
    } else {
      port_yield();
    }
  }
}

static void task_consumer(int param) {
  int item = 0;
  while (1) {
    if (xQueueReceive(work_queue, &item) == pdPASS) {
      if (xSemaphoreTake(print_mutex) == pdPASS) {
        consumed_total = consumed_total + 1;
        if (consumed_total == 4 && selftest_done == 0) {
          selftest_done = 1;
          uart_puts("[ok] Queue IPC verified (4 items sent/received, last=");
          uart_putint(item);
          uart_puts(")\r\n");
        }
        xSemaphoreGive(print_mutex);
      }
    }
    if (consumed_total >= 4) {
      vTaskDelay(4);
    } else {
      port_yield();
    }
  }
}

static void task_shell(int param) {
  // Wait briefly for initial producer/consumer IPC check
  while (selftest_done == 0) {
    port_yield();
  }
  while (xSemaphoreTake(print_mutex) != pdPASS) {
    port_yield();
  }
  uart_puts("[ok] Scheduler ready (ticks=");
  uart_putint(xTaskGetTickCount());
  uart_puts(", switches=");
  uart_putint(xTaskGetContextSwitchCount());
  uart_puts(")\r\n");
  uart_puts("Type 'help' for FreeRTOS commands.\r\n");
  xSemaphoreGive(print_mutex);

  char cmd[64];
  while (1) {
    uart_puts("rtos> ");
    read_line(cmd, 64);
    if (cmd[0] == 0) continue;
    if (str_eq(cmd, "help")) {
      uart_puts("Commands: help ps heap queue ticks mutex stress yield halt\r\n");
    } else if (str_eq(cmd, "ps")) {
      vTaskPrintList();
    } else if (str_eq(cmd, "heap")) {
      uart_puts("heap free: ");
      uart_putint(xPortGetFreeHeapSize());
      uart_puts(" B, min ever: ");
      uart_putint(xPortGetMinimumEverFreeHeapSize());
      uart_puts(" B, allocs: ");
      uart_putint(xPortGetHeapAllocCount());
      uart_puts("\r\n");
    } else if (str_eq(cmd, "queue")) {
      vQueuePrintStats();
      uart_puts("produced: ");
      uart_putint(produced_total);
      uart_puts(", consumed: ");
      uart_putint(consumed_total);
      uart_puts("\r\n");
    } else if (str_eq(cmd, "ticks")) {
      uart_puts("ticks: ");
      uart_putint(xTaskGetTickCount());
      uart_puts(", switches: ");
      uart_putint(xTaskGetContextSwitchCount());
      uart_puts(", count: ");
      uart_puthex(port_read_count());
      uart_puts("\r\n");
    } else if (str_eq(cmd, "mutex")) {
      if (xSemaphoreTake(print_mutex) == pdPASS) {
        uart_puts("mutex acquired by task ");
        uart_putint(xTaskGetCurrentId());
        uart_puts("\r\n");
        xSemaphoreGive(print_mutex);
      }
    } else if (str_eq(cmd, "stress")) {
      int a = pvPortMalloc(128);
      int b = pvPortMalloc(256);
      vPortFree(a);
      vPortFree(b);
      uart_puts("alloc/coalesce ok, free=");
      uart_putint(xPortGetFreeHeapSize());
      uart_puts(" B\r\n");
    } else if (str_eq(cmd, "yield")) {
      port_yield();
      uart_puts("yielded, switches=");
      uart_putint(xTaskGetContextSwitchCount());
      uart_puts("\r\n");
    } else if (str_eq(cmd, "halt")) {
      uart_puts("FreeRTOS halted.\r\n");
      port_halt();
    } else {
      uart_puts("unknown command: ");
      uart_puts(cmd);
      uart_puts("\r\n");
    }
  }
}

int kernel_main(void) {
  vPortHeapInit();
  vQueueInitSystem();
  vTaskInitSystem();

  uart_puts("\r\n=== FreeRTOS MIPS32 Kernel (webMARS) ===\r\n");
  uart_puts("[ok] COP0 PRId=");
  uart_puthex(port_read_prid());
  uart_puts(", tick=");
  uart_putint(configTICK_CYCLES);
  uart_puts(" inst\r\n");

  work_queue = xQueueCreate(8);
  print_mutex = xSemaphoreCreateMutex();
  port_arm_timer(configTICK_CYCLES);

  xTaskCreate((int)task_idle, "idle", 160, 0, 0);
  xTaskCreate((int)task_producer, "producer", 192, 0, 2);
  xTaskCreate((int)task_consumer, "consumer", 192, 0, 2);
  xTaskCreate((int)task_shell, "shell", 256, 0, 2);

  uart_puts("[ok] Heap initialized, free=");
  uart_putint(xPortGetFreeHeapSize());
  uart_puts(" B\r\n");

  vTaskStartScheduler();
  return 0;
}
