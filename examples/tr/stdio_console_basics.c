#use <stdio>

int main(void) {
  //Stdio sarmalayıcılarla temel konsol G/Ç'si.
  //Tek öğeli diziler, C0 alt kümesinde yazılabilir çıktı parametreleri olarak işlev görür.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== stdio konsoluna giris ===");
  printf("Bir tam sayi girip Enter tusuna basin: ");
  //Konsol scanf geçerli bir tamsayı bekler ve bu nedenle bir öğe döndürür.
  scanf("%d", number_box);
  printf("Girdiginiz deger: ");
  print_int(number_box[0]);
  print_char(10);

  printf("G\xF6r\xFCn\xFCr bir karakter girip Enter tusuna basin: ");
  //scanf_char, karakter kodunu char_box[0] içinde saklar.
  scanf_char(char_box);
  printf("Karakter kodu: ");
  print_int(char_box[0]);
  print_char(10);
  printf("putchar ile yanki: ");
  //putchar tamsayıyı ASCII karakteri olarak yorumlar.
  putchar(char_box[0]);
  print_char(10);

  puts("\xD6rnek bitti.");
  return 0;
}
