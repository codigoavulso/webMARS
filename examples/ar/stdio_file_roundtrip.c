#use <stdio>

int main(void) {
  //عرض توضيحي لرحلة ذهابًا وإيابًا: اكتب بايتات إلى ملف، ثم قم بقراءتها مرة أخرى.
  //يمثل كل عدد صحيح أدناه بايت واحد؛ الصفر النهائي هو فاصل مناسب.
  int payload[18] = {
    104, 101, 108, 108, 111, 32, 115, 116, 100, 105, 111, 32, 102, 105, 108, 101, 10, 0
  };
  int read_back[32];

  puts("=== Kitabat milaff wa-qira'atuhu bi-stdio ===");

  //تُرجع وظائف الملف واصفًا >= 0 عند النجاح وقيمة سالبة عند الفشل.
  int writer = fopen_write("stdio_demo.txt");
  if (writer < 0) {
    puts("Ta'adhdhara fath al-milaff lil-kitaba.");
    return 0;
  }

  //اكتب 17 عنصرًا ذات بايت واحد؛ لم يتم كتابة الفاصل عمدا.
  int written = fwrite(payload, 1, 17, writer);
  fclose(writer);
  printf("Adad al-baytat al-maktuba: ");
  print_int(written);
  print_char(10);

  int reader = fopen_read("stdio_demo.txt");
  if (reader < 0) {
    puts("Ta'adhdhara fath al-milaff lil-qira'a.");
    return 0;
  }

  //SEEK_SET يجعل الإزاحة 6 نسبة إلى بداية الملف.
  printf("Natijat fseek ila al-bayt 6: ");
  print_int(fseek(reader, 6, SEEK_SET));
  print_char(10);
  printf("ftell ba'd al-intiqal: ");
  print_int(ftell(reader));
  print_char(10);
  printf("Awwal mahrif ba'd al-intiqal: ");
  putchar(fgetc(reader));
  print_char(10);
  fclose(reader);

  //أعد الفتح لإعادة ضبط المؤشر قبل قراءة الحمولة الكاملة.
  reader = fopen_read("stdio_demo.txt");
  int read_count = fread(read_back, 1, 31, reader);
  printf("Adad al-baytat al-maqru'a: ");
  print_int(read_count);
  print_char(10);

  printf("ftell ba'd al-qira'a: ");
  print_int(ftell(reader));
  print_char(10);

  //EOF/ تنتمي إشارات الخطأ إلى الدفق ويقوم Clearr بإعادة تعيين كلا المؤشرين.
  printf("Alam feof: ");
  print_int(feof(reader));
  print_char(10);

  printf("Alam ferror: ");
  print_int(ferror(reader));
  print_char(10);

  clearerr(reader);
  printf("feof ba'd clearerr: ");
  print_int(feof(reader));
  print_char(10);

  puts("Muhtawayat al-milaff:");
  int i = 0;
  while (i < read_count) {
    //يُبلغ fread عن عدد البايتات الصالح، لذلك لا يلزم وجود فاصل سلسلة هنا.
    putchar(read_back[i]);
    i = i + 1;
  }

  fclose(reader);
  return 0;
}
