#include <stdio.h>
#include <string.h>

//Требуется C1-NATIVE: собственный argc/argv, массивы символов с байтовой адресацией.
//и вызывает через указатель на функцию.
//Включите аргументы программы в настройках и попробуйте: mul
//webMARS argv[0] — это первый предоставленный токен, а не имя исполняемого файла.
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
  char* operation_name = "slozenie";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "umnozenie";
  }

  char buffer[32] = "pobaytovaya";
  strcat(buffer, " adresatsiya");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("operacia=%s\n", operation_name);
  printf("rezul'tat=%d\n", apply(operation, 6, 7));
  printf("bufer=%s dlina=%d\n", buffer, (int)strlen(buffer));
  printf("znacenie cerez ukazatel' void=%d\n", *recovered);
  return 0;
}
