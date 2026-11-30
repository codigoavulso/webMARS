#use <stdio>

int main(void) {
  //Lesen Sie eine vollständige Zeile und analysieren Sie daraus eine Ganzzahl.
  //C0 verwendet ein int-Array als veränderbaren Eingabepuffer, den die Bibliothek erwartet.
  int line[64];
  int value[1] = {0};

  puts("=== Zeilenanalyse mit stdio ===");
  puts("Eine Zeile eingeben, die mit einer ganzen Zahl beginnt (Beispiel: 42 \xC4pfel).");
  printf("> ");

  //fgets gibt die Anzahl der gelesenen Bytes oder einen nicht positiven Wert am Ende der Eingabe zurück.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Eingabe endete vor dem Lesen einer Zeile.");
    return 0;
  }

  //sscanf gibt die Anzahl der erfolgreich konvertierten Felder zurück.
  if (sscanf(line, "%d", value) == 1) {
    printf("Gelesene Ganzzahl: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("Keine Ganzzahl am Zeilenanfang.");
  }

  //Demonstrieren Sie ungetc, indem Sie ein Zeichen zweimal lesen.
  puts("Nun ein Zeichen eingeben:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc schiebt ein Byte zurück, sodass das nächste fgetc dasselbe Byte beobachtet.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Zweimal gelesen (gleicher Code erwartet): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
