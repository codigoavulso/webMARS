#use <stdio>

int main(void) {
  //Прочитайте одну полную строку и проанализируйте из нее целое число.
  //C0 использует массив int в качестве изменяемого входного буфера, ожидаемого библиотекой.
  int line[64];
  int value[1] = {0};

  puts("=== Razbor stroki v stdio ===");
  puts("Vvedite stroku, nacinausuusa s celogo cisla (primer: 42 abloka).");
  printf("> ");

  //fgets возвращает количество прочитанных байтов или неположительное значение в конце ввода.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Vvod zaversilsa do ctenia stroki.");
    return 0;
  }

  //sscanf возвращает количество успешно преобразованных полей.
  if (sscanf(line, "%d", value) == 1) {
    printf("Procitano celoe cislo: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("V nacale stroki net celogo cisla.");
  }

  //Продемонстрируйте работу ungetc, прочитав один символ дважды.
  puts("Teper' vvedite odin simvol:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc возвращает один байт назад, поэтому следующий fgetc обрабатывает тот же байт.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Dva ctenia (ozidaetsa odin i tot ze kod): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
