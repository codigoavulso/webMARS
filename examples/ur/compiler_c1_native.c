#include <stdio.h>
#include <string.h>

//درکار ہے C1-NATIVE: مقامی argc/argv، بائٹ ایڈریس شدہ چار صفوں
//اور فنکشن پوائنٹر کے ذریعے کال کرتا ہے۔
//ترتیبات میں پروگرام کے دلائل کو فعال کریں اور کوشش کریں: mul
//webMARS argv[0] پہلا فراہم کردہ ٹوکن ہے، ایک قابل عمل نام نہیں۔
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
  char* operation_name = "jama";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "zarb";
  }

  char buffer[32] = "byte ke lihaz";
  strcat(buffer, " se pata");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("amal=%s\n", operation_name);
  printf("natija=%d\n", apply(operation, 6, 7));
  printf("buffer=%s lambai=%d\n", buffer, (int)strlen(buffer));
  printf("void pointer ki qeemat=%d\n", *recovered);
  return 0;
}
