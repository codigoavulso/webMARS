#include <stdio.h>
#include <string.h>

//نیاز به C1-NATIVE: argc/argv بومی، آرایه‌های کاراکتر با آدرس‌دهی بایت
//و از طریق یک اشاره گر تابع فراخوانی می کند.
//آرگومان های برنامه را در تنظیمات فعال کنید و امتحان کنید: mul
//webMARS argv[0] اولین توکن ارائه شده است، نه یک نام اجرایی.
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
  char* operation_name = "jam";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "zarb";
  }

  char buffer[32] = "adresdehi";
  strcat(buffer, " bar hasb-e bayt");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("amaliyat=%s\n", operation_name);
  printf("natije=%d\n", apply(operation, 6, 7));
  printf("bafar=%s tool=%d\n", buffer, (int)strlen(buffer));
  printf("meghdare esharegare void=%d\n", *recovered);
  return 0;
}
