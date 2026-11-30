#use <stdio>

int main(void) {
  //Bir satırın tamamını okuyun ve ondan bir tam sayı ayrıştırın.
  //C0, kitaplığın beklediği değişken giriş arabelleği olarak bir int dizisini kullanır.
  int line[64];
  int value[1] = {0};

  puts("=== stdio ile satir ayristirma ===");
  puts("Bir tam sayiyla baslayan satir yazin (\xF6rnek: 42 elma).");
  printf("> ");

  //fgets okunan bayt sayısını veya girişin sonunda pozitif olmayan bir değeri döndürür.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Satir okunmadan girdi sona erdi.");
    return 0;
  }

  //sscanf başarıyla dönüştürülen alanların sayısını döndürür.
  if (sscanf(line, "%d", value) == 1) {
    printf("Okunan tam sayi: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("Satir basinda tam sayi bulunamadi.");
  }

  //Bir karakteri iki kez okuyarak ungetc'yi gösterin.
  puts("Simdi bir karakter yazin:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc bir baytı geriye iter, böylece sonraki fgetc aynı baytı gözlemler.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Iki okuma (ayni kod beklenir): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
