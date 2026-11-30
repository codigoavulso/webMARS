#include <stdio.h>
#include <string.h>

//C1-NATIVE की आवश्यकता है: मूल argc/argv, बाइट-संबोधित चार सरणियाँ
//और एक फ़ंक्शन पॉइंटर के माध्यम से कॉल करता है।
//सेटिंग्स में प्रोग्राम तर्क सक्षम करें और प्रयास करें: mul
//webMARS argv[0] पहला आपूर्ति किया गया टोकन है, निष्पादन योग्य नाम नहीं।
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
  char* operation_name = "jora";

  if (argc > 0 && strcmp(argv[0], "mul") == 0) {
    operation = multiply;
    operation_name = "guna";
  }

  char buffer[32] = "byte se";
  strcat(buffer, " pata nirdharit");
  int stored = 42;
  void* generic = (void*)&stored;
  int* recovered = (int*)generic;

  printf("argc=%d\n", argc);
  if (argc > 0) printf("argv[0]=%s\n", argv[0]);
  printf("sankriya=%s\n", operation_name);
  printf("parinama=%d\n", apply(operation, 6, 7));
  printf("bafara=%s lamba'i=%d\n", buffer, (int)strlen(buffer));
  printf("void po'intara se mana=%d\n", *recovered);
  return 0;
}
