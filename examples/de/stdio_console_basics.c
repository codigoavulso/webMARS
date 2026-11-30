#use <stdio>

int main(void) {
  //Grundlegende Konsolen-E/A mit stdio-Wrappern.
  //Ein-Element-Arrays fungieren als beschreibbare Ausgabeparameter in der C0-Teilmenge.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Grundlagen der stdio-Konsole ===");
  printf("Ganze Zahl eingeben und Eingabetaste dr\374cken: ");
  //Console scanf wartet auf eine gültige Ganzzahl und gibt daher ein Element zurück.
  scanf("%d", number_box);
  printf("Eingabe: ");
  print_int(number_box[0]);
  print_char(10);

  printf("Sichtbares Zeichen eingeben und Eingabetaste dr\374cken: ");
  //scanf_char speichert den Zeichencode in char_box[0].
  scanf_char(char_box);
  printf("Zeichencode: ");
  print_int(char_box[0]);
  print_char(10);
  printf("Ausgabe mit putchar: ");
  //putchar interpretiert die Ganzzahl als ASCII-Zeichen.
  putchar(char_box[0]);
  print_char(10);

  puts("Ende des Beispiels.");
  return 0;
}
