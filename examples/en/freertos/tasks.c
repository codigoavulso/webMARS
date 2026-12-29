// FreeRTOS preemptive priority-based task scheduler
// Maintains TCB array, ready selection, delays, and tick accounting
// Context switching delegates GPR/EPC save and restore to port.s
// Also provides a formatted task table for the ps shell command
#include "include/FreeRTOS.h"

static struct TCB tcbs[configMAX_TASKS];
static int current_task = -1;
static int tick_count = 0;
static int total_switches = 0;
static int scheduler_running = 0;

void vTaskInitSystem(void) {
  int i = 0;
  while (i < configMAX_TASKS) {
    tcbs[i].state = TASK_STATE_UNUSED;
    tcbs[i].id = i;
    tcbs[i].sp = 0;
    tcbs[i].priority = 0;
    tcbs[i].base_priority = 0;
    tcbs[i].wake_tick = 0;
    tcbs[i].switch_count = 0;
    tcbs[i].stack_base = 0;
    tcbs[i].stack_words = 0;
    tcbs[i].name[0] = 0;
    i = i + 1;
  }
  current_task = -1;
  tick_count = 0;
  total_switches = 0;
  scheduler_running = 0;
}

static void copy_name(char *dst, char *src) {
  int i = 0;
  while (i < 15 && src[i] != 0) {
    dst[i] = src[i];
    i = i + 1;
  }
  dst[i] = 0;
}

int xTaskCreate(int entry_fn, char *name, int stack_words, int param, int priority) {
  int i = 0;
  if (stack_words < 128) stack_words = 128;
  if (priority < 0) priority = 0;
  if (priority >= configMAX_PRIORITIES) priority = configMAX_PRIORITIES - 1;
  while (i < configMAX_TASKS) {
    if (tcbs[i].state == TASK_STATE_UNUSED) {
      int stack_mem = pvPortMalloc(stack_words * 4);
      if (stack_mem == 0) return -1;
      int stack_top = (stack_mem + stack_words * 4) & 0xfffffff8;
      tcbs[i].stack_base = stack_mem;
      tcbs[i].stack_words = stack_words;
      tcbs[i].sp = port_init_stack(stack_top, entry_fn, param);
      tcbs[i].priority = priority;
      tcbs[i].base_priority = priority;
      tcbs[i].state = TASK_STATE_READY;
      tcbs[i].wake_tick = 0;
      tcbs[i].switch_count = 0;
      copy_name(tcbs[i].name, name);
      return i;
    }
    i = i + 1;
  }
  return -1;
}

static int pick_next_task(void) {
  int best_prio = -1;
  int best_id = -1;
  int start = (current_task + 1) % configMAX_TASKS;
  int n = 0;
  // Round-robin within the highest ready priority
  while (n < configMAX_TASKS) {
    int idx = (start + n) % configMAX_TASKS;
    if (tcbs[idx].state == TASK_STATE_READY || tcbs[idx].state == TASK_STATE_RUNNING) {
      if (tcbs[idx].priority > best_prio) {
        best_prio = tcbs[idx].priority;
        best_id = idx;
      }
    }
    n = n + 1;
  }
  return best_id;
}

int xTaskIncrementTick(void) {
  tick_count = tick_count + 1;
  int i = 0;
  while (i < configMAX_TASKS) {
    if (tcbs[i].state == TASK_STATE_BLOCKED && tcbs[i].wake_tick <= tick_count) {
      tcbs[i].state = TASK_STATE_READY;
      tcbs[i].wake_tick = 0;
    }
    i = i + 1;
  }
  return tick_count;
}

int vTaskSwitchContext(int current_sp) {
  if (current_task >= 0 && current_task < configMAX_TASKS) {
    tcbs[current_task].sp = current_sp;
    if (tcbs[current_task].state == TASK_STATE_RUNNING) {
      tcbs[current_task].state = TASK_STATE_READY;
    }
  }
  int next = pick_next_task();
  if (next < 0) next = current_task;
  if (next != current_task) total_switches = total_switches + 1;
  current_task = next;
  tcbs[current_task].state = TASK_STATE_RUNNING;
  tcbs[current_task].switch_count = tcbs[current_task].switch_count + 1;
  return tcbs[current_task].sp;
}

void vTaskStartScheduler(void) {
  scheduler_running = 1;
  int first = pick_next_task();
  if (first < 0) return;
  current_task = first;
  tcbs[first].state = TASK_STATE_RUNNING;
  tcbs[first].switch_count = 1;
  port_start_first_task(tcbs[first].sp);
}

void vTaskDelay(int ticks) {
  if (ticks <= 0 || current_task < 0) {
    port_yield();
    return;
  }
  port_enter_critical();
  tcbs[current_task].wake_tick = tick_count + ticks;
  tcbs[current_task].state = TASK_STATE_BLOCKED;
  port_exit_critical();
  port_yield();
}

void vTaskSuspend(int task_id) {
  if (task_id < 0 || task_id >= configMAX_TASKS) return;
  port_enter_critical();
  tcbs[task_id].state = TASK_STATE_SUSPENDED;
  port_exit_critical();
  if (task_id == current_task) port_yield();
}

void vTaskResume(int task_id) {
  if (task_id < 0 || task_id >= configMAX_TASKS) return;
  port_enter_critical();
  if (tcbs[task_id].state == TASK_STATE_SUSPENDED) {
    tcbs[task_id].state = TASK_STATE_READY;
  }
  port_exit_critical();
}

int xTaskGetTickCount(void) {
  return tick_count;
}

int xTaskGetCurrentId(void) {
  return current_task;
}

int xTaskGetContextSwitchCount(void) {
  return total_switches;
}

void vTaskPrintList(void) {
  int i = 0;
  uart_puts("ID  NAME       PRIO  STATE     SWITCHES  STACK\r\n");
  while (i < configMAX_TASKS) {
    if (tcbs[i].state != TASK_STATE_UNUSED) {
      uart_putint(tcbs[i].id);
      uart_puts("   ");
      uart_puts(tcbs[i].name);
      int len = 0;
      while (tcbs[i].name[len] != 0) len = len + 1;
      while (len < 11) { uart_putc(32); len = len + 1; }
      uart_putint(tcbs[i].priority);
      uart_puts("     ");
      if (tcbs[i].state == TASK_STATE_RUNNING) uart_puts("RUNNING  ");
      else if (tcbs[i].state == TASK_STATE_READY) uart_puts("READY    ");
      else if (tcbs[i].state == TASK_STATE_BLOCKED) uart_puts("BLOCKED  ");
      else uart_puts("SUSPEND  ");
      uart_puts(" ");
      uart_putint(tcbs[i].switch_count);
      uart_puts("         ");
      uart_putint(tcbs[i].stack_words * 4);
      uart_puts("B\r\n");
    }
    i = i + 1;
  }
}
