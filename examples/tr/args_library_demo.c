#use <args>

//Ayarlar > MIPS programına sağlanan program bağımsız değişkenlerini etkinleştirin.
//Önerilen argümanlar: -verbose -repeat 3 -name Ada alpha beta
int main(void) {
  bool verbose = false;
  int repeat = 1;
  string name = "MARS";

  //Adlandırılmış seçenekleri ve ayrıştırılan değerlerin saklanması gereken adresleri kaydedin.
  args_flag("verbose", &verbose);
  args_int("repeat", &repeat);
  args_string("name", &name);
  //args_parse bilinen seçenekleri tüketir ve yalnızca konumsal bağımsız değişkenleri döndürür.
  args_t remaining = args_parse();

  if (remaining == NULL) {
    print_string("Ge\347ersiz bagimsiz degisken listesi.\n");
    return 0;
  }

  print_string("ad=");
  print_string(name);
  print_char(10);
  print_string("tekrar=");
  print_int(repeat);
  print_char(10);
  print_string("ayrintili=");
  if (verbose) print_string("true\n");
  else print_string("false\n");

  print_string("konumsal bagimsiz degiskenler=");
  print_int(remaining->argc);
  print_char(10);
  for (int i = 0; i < remaining->argc; i++) {
    //argv bir dizi dizedir; her endeks tüketilmemiş bir jetondur.
    print_string(remaining->argv[i]);
    print_char(10);
  }
  return 0;
}
