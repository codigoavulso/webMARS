#use <stdio>

int main(void) {
  //Lisez une ligne complète et analysez-en un entier.
  //C0 utilise un tableau int comme tampon d'entrée mutable attendu par la bibliothèque.
  int line[64];
  int value[1] = {0};

  puts("=== Analyse d'une ligne avec stdio ===");
  puts("Entrez une ligne commen\347ant par un entier (exemple : 42 pommes).");
  printf("> ");

  //fgets renvoie le nombre d'octets lus ou une valeur non positive à la fin de l'entrée.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Fin de saisie avant la lecture d'une ligne.");
    return 0;
  }

  //sscanf renvoie le nombre de champs convertis avec succès.
  if (sscanf(line, "%d", value) == 1) {
    printf("Entier lu : ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("Aucun entier au d\351but de la ligne.");
  }

  //Démontrez ungetc en lisant un caractère deux fois.
  puts("Entrez maintenant un caract\xE8re :");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc repousse un octet, donc le fgetc suivant observe le même octet.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Deux lectures (m\xEAme code attendu) : ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
