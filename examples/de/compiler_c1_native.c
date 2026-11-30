#include <stdio.h>
#include <string.h>

//Erfordert C1-NATIVE: native argc/argv, byteadressierte char-Arrays
//und Aufrufe über einen Funktionszeiger.
//Aktivieren Sie Programmargumente in den Einstellungen und versuchen Sie es mit: mul
//webMARS argv[0] ist das erste bereitgestellte Token, kein ausführbarer Name.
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
  char* operation_name = "Addition";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "Multiplikation";
  }

  char buffer[32] = "byte";
  strcat(buffer, "adressiert");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("Operation=%s\n", operation_name);
  printf("Ergebnis=%d\n", apply(operation, 6, 7));
  printf("Puffer=%s L\xE4nge=%d\n", buffer, (int)strlen(buffer));
  printf("Wert \374ber void-Zeiger=%d\n", *recovered);
  return 0;
}
