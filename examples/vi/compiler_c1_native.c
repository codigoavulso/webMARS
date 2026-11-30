#include <stdio.h>
#include <string.h>

//Yêu cầu C1-NATIVE: mảng argc/argv gốc, mảng char có địa chỉ byte
//và gọi thông qua một con trỏ hàm.
//Bật đối số chương trình trong Cài đặt và thử: mul
//webMARS argv[0] là mã thông báo được cung cấp đầu tiên, không phải là tên thực thi.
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
  char* operation_name = "cong";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "nh\xE2n";
  }

  char buffer[32] = "dinh dia chi";
  strcat(buffer, " theo byte");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("ph\xE9p to\xE1n=%s\n", operation_name);
  printf("ket qua=%d\n", apply(operation, 6, 7));
  printf("bo dem=%s do d\xE0i=%d\n", buffer, (int)strlen(buffer));
  printf("gi\xE1 tri qua con tro void=%d\n", *recovered);
  return 0;
}
