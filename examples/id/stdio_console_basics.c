#use <stdio>

int main(void) {
  //I/O konsol dasar dengan pembungkus stdio.
  //Array satu elemen bertindak sebagai parameter keluaran yang dapat ditulis dalam subset C0.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Dasar konsol stdio ===");
  printf("Ketik satu bilangan bulat lalu tekan Enter: ");
  //Scanf konsol menunggu bilangan bulat yang valid dan karenanya mengembalikan satu item.
  scanf("%d", number_box);
  printf("Anda mengetik: ");
  print_int(number_box[0]);
  print_char(10);

  printf("Ketik satu karakter yang terlihat lalu tekan Enter: ");
  //scanf_char menyimpan kode karakter di char_box[0].
  scanf_char(char_box);
  printf("Kode karakter: ");
  print_int(char_box[0]);
  print_char(10);
  printf("Gema dengan putchar: ");
  //putchar mengartikan integer sebagai karakter ASCII.
  putchar(char_box[0]);
  print_char(10);

  puts("Contoh selesai.");
  return 0;
}
