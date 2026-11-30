#use <conio>

struct stats {   //结构体是内存中连续字的块
  int count;
  int total;
};

typedef struct stats* stats_t;   //程序传递地址，而不是整个块

//@requires box != NULL;
//@requires 0 <= n && n <= \length(values);
//@ensures \result == box->total;
int accumulate(stats_t box, int values[], int n) {   // 前提条件将 n 限制为数组边界；不变跟踪循环可以读取的索引。
  box->count = n;
  box->total = 0;

  int i = 0;
  //@loop_invariant 0 <= i && i <= n;
  //@loop_invariant box->count == n;
  while (i < n) {
    box->total += values[i];   //box-> 读取距地址固定偏移处的字段
    i++;
  }

  return box->total;
}

int main(void) {
  //完整的 C0 核心示例：合约、循环不变式、typedef、struct、alloc、alloc_array 和指针字段更新。
  int values[4] = {2, 4, 6, 8};
  int* heap_values = alloc_array(int, 2);
  heap_values[0] = 10;
  heap_values[1] = 20;
  assert(heap_values[1] == 20);

  stats_t box = alloc(struct stats);
  int total = accumulate(box, values, 4);
  assert(box->count == 4);

  print("zong he:  ");
  printint(total);
  printchar('\n');
  print("shu liang:  ");
  printint(box->count);
  printchar('\n');
  return 0;
}


