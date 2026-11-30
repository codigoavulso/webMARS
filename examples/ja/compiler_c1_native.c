#include <stdio.h>
#include <string.h>

//C1-NATIVE が必要です: ネイティブ argc/argv、バイトアドレス指定された char 配列
//そして関数ポインタを介して呼び出します。
//設定でプログラム引数を有効にし、次を試してください: mul
//webMARS argv[0] は、実行可能ファイルの名前ではなく、最初に指定されたトークンです。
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
  char* operation_name = "kasan";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "jozan";
  }

  char buffer[32] = "baito tan-i";
  strcat(buffer, " no adoresu");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("enzan=%s\n", operation_name);
  printf("kekka=%d\n", apply(operation, 6, 7));
  printf("baffa=%s nagasa=%d\n", buffer, (int)strlen(buffer));
  printf("void pointa keiyu no atai=%d\n", *recovered);
  return 0;
}
