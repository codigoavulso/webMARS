#include <stdio.h>
#include <string.h>

//需要 C1-NATIVE：本机 argc/argv，字节寻址 char 数组
//并通过函数指针调用。
//在“设置”中启用程序参数并尝试： mul
//webMARS argv[0] 是第一个提供的令牌，而不是可执行文件名称。
typedef int (*binary_op)(int left, int right);

int add(int left, int right) {
  return left + right;
}

int multiply(int left, int right) {
  return left * right;
}

int apply(binary_op operation, int left, int right) {
  return operation(left, right);
}

int main(int argc, char** argv) {
  binary_op operation = add;
  char* operation_name = "jia fa";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "cheng fa";
  }

  char buffer[32] = "an zijie";
  strcat(buffer, " xunzhi");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("yun suan=%s\n", operation_name);
  printf("jie guo=%d\n", apply(operation, 6, 7));
  printf("huan chong qu=%s zhang du=%d\n", buffer, (int)strlen(buffer));
  printf("jing void zhi zhen du qu de zhi=%d\n", *recovered);
  return 0;
}
