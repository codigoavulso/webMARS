#include <stdio.h>
#include <string.h>

//Wymaga C1-NATIVE: natywne tablice znaków argc/argv, adresowane bajtowo
//i wywołuje poprzez wskaźnik funkcji.
//Włącz argumenty programu w Ustawieniach i spróbuj: mul
//webMARS argv[0] to pierwszy dostarczony token, a nie nazwa pliku wykonywalnego.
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
  char* operation_name = "dodawanie";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "mnozenie";
  }

  char buffer[32] = "adresowany";
  strcat(buffer, " bajtowo");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("dzialanie=%s\n", operation_name);
  printf("wynik=%d\n", apply(operation, 6, 7));
  printf("bufor=%s dlugosc=%d\n", buffer, (int)strlen(buffer));
  printf("wartosc przez wskaznik void=%d\n", *recovered);
  return 0;
}
