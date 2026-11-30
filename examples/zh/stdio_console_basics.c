#use <stdio>

int main(void) {
  //带有 stdio 包装器的基本控制台 I/O。
  //单元素数组充当 C0 子集中的可写输出参数。
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== stdio kong zhi tai ji chu ===");
  printf("shu ru yi ge zheng shu bing an hui che:  ");
  //控制台 scanf 等待有效整数，因此返回一项。
  scanf("%d", number_box);
  printf("ni shu ru de shi:  ");
  print_int(number_box[0]);
  print_char(10);

  printf("shu ru yi ge ke jian zi fu bing an hui che:  ");
  //scanf_char将字符代码存储在char_box[0]中。
  scanf_char(char_box);
  printf("zi fu bian ma:  ");
  print_int(char_box[0]);
  print_char(10);
  printf("shi yong putchar hui xian:  ");
  //putchar 将整数解释为 ASCII 字符。
  putchar(char_box[0]);
  print_char(10);

  puts("shi li jie shu.");
  return 0;
}
