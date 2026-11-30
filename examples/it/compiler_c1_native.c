#include <stdio.h>
#include <string.h>

//Richiede C1-NATIVE: argc/argv nativo, array di caratteri con indirizzo a byte
//e chiama tramite un puntatore a funzione.
//Abilita gli argomenti del programma in Impostazioni e prova: mul
//webMARS argv[0] è il primo token fornito, non un nome eseguibile.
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
  char* operation_name = "somma";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "moltiplicazione";
  }

  char buffer[32] = "indirizzato";
  strcat(buffer, " per byte");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("operazione=%s\n", operation_name);
  printf("risultato=%d\n", apply(operation, 6, 7));
  printf("buffer=%s lunghezza=%d\n", buffer, (int)strlen(buffer));
  printf("valore tramite puntatore void=%d\n", *recovered);
  return 0;
}
