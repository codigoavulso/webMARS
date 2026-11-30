#use <stdio>

int main(void) {
  //Demo pulang pergi: tulis byte ke file, lalu baca kembali.
  //Setiap bilangan bulat di bawah mewakili satu byte; nol terakhir adalah terminator yang mudah digunakan.
  int payload[18] = {
    104, 101, 108, 108, 111, 32, 115, 116, 100, 105, 111, 32, 102, 105, 108, 101, 10, 0
  };
  int read_back[32];

  puts("=== Menulis dan membaca berkas dengan stdio ===");

  //Fungsi file mengembalikan deskriptor >= 0 jika berhasil dan nilai negatif jika gagal.
  int writer = fopen_write("stdio_demo.txt");
  if (writer < 0) {
    puts("Tidak dapat membuka berkas untuk ditulis.");
    return 0;
  }

  //Tulis 17 elemen satu byte; terminator sengaja tidak ditulis.
  int written = fwrite(payload, 1, 17, writer);
  fclose(writer);
  printf("Bita yang ditulis: ");
  print_int(written);
  print_char(10);

  int reader = fopen_read("stdio_demo.txt");
  if (reader < 0) {
    puts("Tidak dapat membuka berkas untuk dibaca.");
    return 0;
  }

  //SEEK_SET membuat offset 6 relatif terhadap awal file.
  printf("Hasil fseek ke bita 6: ");
  print_int(fseek(reader, 6, SEEK_SET));
  print_char(10);
  printf("ftell setelah pindah: ");
  print_int(ftell(reader));
  print_char(10);
  printf("Karakter pertama setelah pindah: ");
  putchar(fgetc(reader));
  print_char(10);
  fclose(reader);

  //Buka kembali untuk mengatur ulang kursor sebelum membaca muatan lengkap.
  reader = fopen_read("stdio_demo.txt");
  int read_count = fread(read_back, 1, 31, reader);
  printf("Bita yang dibaca: ");
  print_int(read_count);
  print_char(10);

  printf("ftell setelah membaca: ");
  print_int(ftell(reader));
  print_char(10);

  //EOF/bendera kesalahan milik aliran dan clearerr mengatur ulang kedua indikator.
  printf("Penanda feof: ");
  print_int(feof(reader));
  print_char(10);

  printf("Penanda ferror: ");
  print_int(ferror(reader));
  print_char(10);

  clearerr(reader);
  printf("feof setelah clearerr: ");
  print_int(feof(reader));
  print_char(10);

  puts("Isi berkas:");
  int i = 0;
  while (i < read_count) {
    //fread melaporkan jumlah byte yang valid, jadi tidak diperlukan terminator string di sini.
    putchar(read_back[i]);
    i = i + 1;
  }

  fclose(reader);
  return 0;
}
