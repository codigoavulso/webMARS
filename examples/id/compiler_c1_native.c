#include <stdio.h>
#include <string.h>

//Memerlukan C1-NATIVE: argc/argv asli, array char beralamat byte
//dan memanggil melalui penunjuk fungsi.
//Aktifkan argumen program di Pengaturan dan coba: mul
//webMARS argv[0] adalah token pertama yang diberikan, bukan nama yang dapat dieksekusi.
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
  char* operation_name = "tambah";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "kali";
  }

  char buffer[32] = "alamat";
  strcat(buffer, " per bita");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("operasi=%s\n", operation_name);
  printf("hasil=%d\n", apply(operation, 6, 7));
  printf("penyangga=%s panjang=%d\n", buffer, (int)strlen(buffer));
  printf("nilai melalui penunjuk void=%d\n", *recovered);
  return 0;
}
