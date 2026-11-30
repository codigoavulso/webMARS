#use <stdio>

int main(void) {
  // Lee una linea completa y parsea un entero.
  // C0 usa un array de int como buffer mutable para la biblioteca.
  int line[64];
  int value[1] = {0};

  puts("=== An\xE1lisis de una l\xEDnea con stdio ===");
  puts("Escribe una l\xEDnea que empiece por un entero (ejemplo: 42 manzanas).");
  printf("> ");

  // fgets devuelve los bytes leídos o un valor no positivo al terminar la entrada.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("La entrada termin\xF3 antes de leer una l\xEDnea.");
    return 0;
  }

  // sscanf devuelve el número de campos convertidos correctamente.
  if (sscanf(line, "%d", value) == 1) {
    printf("Entero obtenido: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("No se encontr\xF3 un entero al inicio.");
  }

  // Demuestra ungetc leyendo un caracter dos veces.
  puts("Ahora escribe un car\341cter:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    // ungetc devuelve un byte al stream; el siguiente fgetc observa el mismo byte.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Le\355do dos veces (mismo c\363digo esperado): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
