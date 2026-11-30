#use <stdio>

int main(void) {
  //Демонстрация обратного пути: запись байтов в файл, а затем чтение их обратно.
  //Каждое целое число ниже представляет один байт; последний ноль — удобный терминатор.
  int payload[18] = {
    104, 101, 108, 108, 111, 32, 115, 116, 100, 105, 111, 32, 102, 105, 108, 101, 10, 0
  };
  int read_back[32];

  puts("=== Zapis' i ctenie fajla v stdio ===");

  //Файловые функции возвращают дескриптор >= 0 в случае успеха и отрицательное значение в случае неудачи.
  int writer = fopen_write("stdio_demo.txt");
  if (writer < 0) {
    puts("Ne udalos' otkryt' fajl dla zapisi.");
    return 0;
  }

  //Запишите 17 однобайтовых элементов; терминатор намеренно не написан.
  int written = fwrite(payload, 1, 17, writer);
  fclose(writer);
  printf("Zapisano bajtov: ");
  print_int(written);
  print_char(10);

  int reader = fopen_read("stdio_demo.txt");
  if (reader < 0) {
    puts("Ne udalos' otkryt' fajl dla ctenia.");
    return 0;
  }

  //SEEK_SET создает смещение 6 относительно начала файла.
  printf("Rezul'tat fseek k bajtu 6: ");
  print_int(fseek(reader, 6, SEEK_SET));
  print_char(10);
  printf("ftell posle perehoda: ");
  print_int(ftell(reader));
  print_char(10);
  printf("Pervyj simvol posle perehoda: ");
  putchar(fgetc(reader));
  print_char(10);
  fclose(reader);

  //Откройте повторно, чтобы сбросить курсор перед чтением всей полезной нагрузки.
  reader = fopen_read("stdio_demo.txt");
  int read_count = fread(read_back, 1, 31, reader);
  printf("Procitano bajtov: ");
  print_int(read_count);
  print_char(10);

  printf("ftell posle ctenia: ");
  print_int(ftell(reader));
  print_char(10);

  //Флаги EOF/error принадлежат потоку, иcleerr сбрасывает оба индикатора.
  printf("Flag feof: ");
  print_int(feof(reader));
  print_char(10);

  printf("Flag ferror: ");
  print_int(ferror(reader));
  print_char(10);

  clearerr(reader);
  printf("feof posle clearerr: ");
  print_int(feof(reader));
  print_char(10);

  puts("Soderzimoe fajla:");
  int i = 0;
  while (i < read_count) {
    //fread сообщает о допустимом количестве байт, поэтому здесь не требуется терминатор строки.
    putchar(read_back[i]);
    i = i + 1;
  }

  fclose(reader);
  return 0;
}
