#use <stdio>

int main(void) {
  //E/S de console de base avec wrappers stdio.
  //Les tableaux à un élément agissent comme des paramètres de sortie inscriptibles dans le sous-ensemble C0.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Bases de la console stdio ===");
  printf("Entrez un entier puis appuyez sur Entr\351e : ");
  //Console scanf attend un entier valide et renvoie donc un élément.
  scanf("%d", number_box);
  printf("Vous avez saisi : ");
  print_int(number_box[0]);
  print_char(10);

  printf("Entrez un caract\xE8re visible puis appuyez sur Entr\351e : ");
  //scanf_char stocke le code du caractère dans char_box[0].
  scanf_char(char_box);
  printf("Code du caract\xE8re : ");
  print_int(char_box[0]);
  print_char(10);
  printf("\311cho avec putchar : ");
  //putchar interprète l'entier comme un caractère ASCII.
  putchar(char_box[0]);
  print_char(10);

  puts("Fin de l'exemple.");
  return 0;
}
