#use <stdio>

int main(void) {
  //I/O della console di base con wrapper stdio.
  //Gli array a un elemento fungono da parametri di output scrivibili nel sottoinsieme C0.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Basi della console stdio ===");
  printf("Inserisci un intero e premi Invio: ");
  //La scansione della console attende un numero intero valido e pertanto restituisce un elemento.
  scanf("%d", number_box);
  printf("Hai digitato: ");
  print_int(number_box[0]);
  print_char(10);

  printf("Inserisci un carattere visibile e premi Invio: ");
  //scanf_char memorizza il codice carattere in char_box[0].
  scanf_char(char_box);
  printf("Codice del carattere: ");
  print_int(char_box[0]);
  print_char(10);
  printf("Eco con putchar: ");
  //putchar interpreta il numero intero come un carattere ASCII.
  putchar(char_box[0]);
  print_char(10);

  puts("Fine dell'esempio.");
  return 0;
}
