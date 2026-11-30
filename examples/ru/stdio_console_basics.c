#use <stdio>

int main(void) {
  //Базовый консольный ввод-вывод с обертками stdio.
  //Одноэлементные массивы действуют как записываемые выходные параметры в подмножестве C0.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Osnovy konsoli stdio ===");
  printf("Vvedite celoe cislo i nazmite Enter: ");
  //Консольное сканирование ожидает допустимого целого числа и поэтому возвращает один элемент.
  scanf("%d", number_box);
  printf("Vy vveli: ");
  print_int(number_box[0]);
  print_char(10);

  printf("Vvedite vidimyj simvol i nazmite Enter: ");
  //scanf_char сохраняет код символа в char_box[0].
  scanf_char(char_box);
  printf("Kod simvola: ");
  print_int(char_box[0]);
  print_char(10);
  printf("Vyvod cerez putchar: ");
  //putchar интерпретирует целое число как символ ASCII.
  putchar(char_box[0]);
  print_char(10);

  puts("Konec primera.");
  return 0;
}
