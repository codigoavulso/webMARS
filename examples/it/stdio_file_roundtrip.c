#use <stdio>

int main(void) {
  //Demo di andata e ritorno: scrivi byte in un file, quindi rileggili.
  //Ciascun numero intero riportato di seguito rappresenta un byte; lo zero finale è un comodo terminatore.
  int payload[18] = {
    104, 101, 108, 108, 111, 32, 115, 116, 100, 105, 111, 32, 102, 105, 108, 101, 10, 0
  };
  int read_back[32];

  puts("=== Scrittura e lettura con stdio ===");

  //Le funzioni di file restituiscono un descrittore >= 0 in caso di successo e un valore negativo in caso di fallimento.
  int writer = fopen_write("stdio_demo.txt");
  if (writer < 0) {
    puts("Impossibile aprire il file in scrittura.");
    return 0;
  }

  //Scrivi 17 elementi da un byte; il terminatore non è scritto intenzionalmente.
  int written = fwrite(payload, 1, 17, writer);
  fclose(writer);
  printf("Byte scritti: ");
  print_int(written);
  print_char(10);

  int reader = fopen_read("stdio_demo.txt");
  if (reader < 0) {
    puts("Impossibile aprire il file in lettura.");
    return 0;
  }

  //SEEK_SET crea un offset 6 relativo all'inizio del file.
  printf("Risultato di fseek al byte 6: ");
  print_int(fseek(reader, 6, SEEK_SET));
  print_char(10);
  printf("ftell dopo lo spostamento: ");
  print_int(ftell(reader));
  print_char(10);
  printf("Primo carattere dopo lo spostamento: ");
  putchar(fgetc(reader));
  print_char(10);
  fclose(reader);

  //Riaprire per reimpostare il cursore prima di leggere il payload completo.
  reader = fopen_read("stdio_demo.txt");
  int read_count = fread(read_back, 1, 31, reader);
  printf("Byte letti: ");
  print_int(read_count);
  print_char(10);

  printf("ftell dopo la lettura: ");
  print_int(ftell(reader));
  print_char(10);

  //I flag EOF/error appartengono allo stream e clearerr reimposta entrambi gli indicatori.
  printf("Indicatore feof: ");
  print_int(feof(reader));
  print_char(10);

  printf("Indicatore ferror: ");
  print_int(ferror(reader));
  print_char(10);

  clearerr(reader);
  printf("feof dopo clearerr: ");
  print_int(feof(reader));
  print_char(10);

  puts("Contenuto del file:");
  int i = 0;
  while (i < read_count) {
    //fread riporta il conteggio dei byte validi, quindi qui non è richiesto alcun terminatore di stringa.
    putchar(read_back[i]);
    i = i + 1;
  }

  fclose(reader);
  return 0;
}
