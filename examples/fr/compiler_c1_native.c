#include <stdio.h>
#include <string.h>

//Nécessite C1-NATIVE : argc/argv natif, tableaux de caractères adressés par octets
//et appelle via un pointeur de fonction.
//Activez les arguments du programme dans Paramètres et essayez : mul
//webMARS argv[0] est le premier jeton fourni, pas un nom d'exécutable.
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
  char* operation_name = "addition";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "multiplication";
  }

  char buffer[32] = "adressage";
  strcat(buffer, " par octet");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("op\xE9ration=%s\n", operation_name);
  printf("r\xE9sultat=%d\n", apply(operation, 6, 7));
  printf("tampon=%s longueur=%d\n", buffer, (int)strlen(buffer));
  printf("valeur point\351e via void*=%d\n", *recovered);
  return 0;
}
