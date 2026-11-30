#use <stdio>

int main(void) {
  //Baca satu baris penuh dan parsing bilangan bulat darinya.
  //C0 menggunakan array int sebagai buffer input yang dapat diubah yang diharapkan oleh perpustakaan.
  int line[64];
  int value[1] = {0};

  puts("=== Mengurai baris dengan stdio ===");
  puts("Ketik baris yang dimulai dengan bilangan bulat (contoh: 42 apel).");
  printf("> ");

  //fgets mengembalikan jumlah byte yang dibaca, atau nilai non-positif di akhir input.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Masukan berakhir sebelum baris terbaca.");
    return 0;
  }

  //sscanf mengembalikan jumlah bidang yang berhasil dikonversi.
  if (sscanf(line, "%d", value) == 1) {
    printf("Bilangan bulat yang dibaca: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("Tidak ada bilangan bulat di awal baris.");
  }

  //Tunjukkan ungetc dengan membaca satu karakter dua kali.
  puts("Sekarang ketik satu karakter:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc mendorong satu byte ke belakang, sehingga fgetc berikutnya mengamati byte yang sama.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Dibaca dua kali (kode yang sama diharapkan): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
