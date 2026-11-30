#use <stdio>

int main(void) {
  //Przeczytaj jedną pełną linię i przeanalizuj z niej liczbę całkowitą.
  //C0 używa tablicy int jako modyfikowalnego bufora wejściowego oczekiwanego przez bibliotekę.
  int line[64];
  int value[1] = {0};

  puts("=== Analiza wiersza w stdio ===");
  puts("Wpisz wiersz zaczynajacy sie od liczby calkowitej (np. 42 jablka).");
  printf("> ");

  //fgets zwraca liczbę odczytanych bajtów lub wartość różną od dodatniej na końcu wejścia.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Koniec danych przed odczytem wiersza.");
    return 0;
  }

  //sscanf zwraca liczbę pomyślnie przekonwertowanych pól.
  if (sscanf(line, "%d", value) == 1) {
    printf("Odczytana liczba: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("Brak liczby na poczatku wiersza.");
  }

  //Zademonstruj ungetc, czytając jeden znak dwukrotnie.
  puts("Teraz wpisz jeden znak:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc przesuwa jeden bajt do tyłu, więc następny fgetc obserwuje ten sam bajt.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Dwa odczyty (oczekiwany ten sam kod): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
