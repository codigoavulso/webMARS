#use <stdio>

int main(void) {
  //রাউন্ডট্রিপ ডেমো: একটি ফাইলে বাইট লিখুন, তারপর সেগুলি আবার পড়ুন।
  //নীচের প্রতিটি পূর্ণসংখ্যা একটি বাইট প্রতিনিধিত্ব করে; চূড়ান্ত শূন্য একটি সুবিধাজনক টার্মিনেটর।
  int payload[18] = {
    104, 101, 108, 108, 111, 32, 115, 116, 100, 105, 111, 32, 102, 105, 108, 101, 10, 0
  };
  int read_back[32];

  puts("=== stdio diye pha'ila lekha o para ===");

  //ফাইল ফাংশন সাফল্যের উপর একটি বর্ণনাকারী >= 0 এবং ব্যর্থতার উপর একটি নেতিবাচক মান প্রদান করে।
  int writer = fopen_write("stdio_demo.txt");
  if (writer < 0) {
    puts("lekhara jan'ya pha'ila khola yayani.");
    return 0;
  }

  //17 এক-বাইট উপাদান লিখুন; টার্মিনেটর ইচ্ছাকৃতভাবে লেখা হয় না।
  int written = fwrite(payload, 1, 17, writer);
  fclose(writer);
  printf("lekha ba'ita: ");
  print_int(written);
  print_char(10);

  int reader = fopen_read("stdio_demo.txt");
  if (reader < 0) {
    puts("parara jan'ya pha'ila khola yayani.");
    return 0;
  }

  //SEEK_SET ফাইলের শুরুতে অফসেট 6 তৈরি করে।
  printf("ba'ita 6-e fseek-era phala: ");
  print_int(fseek(reader, 6, SEEK_SET));
  print_char(10);
  printf("sthana badalera para ftell: ");
  print_int(ftell(reader));
  print_char(10);
  printf("sthana badalera para prathama aksara: ");
  putchar(fgetc(reader));
  print_char(10);
  fclose(reader);

  //সম্পূর্ণ পেলোড পড়ার আগে কার্সার রিসেট করতে পুনরায় খুলুন।
  reader = fopen_read("stdio_demo.txt");
  int read_count = fread(read_back, 1, 31, reader);
  printf("para ba'ita: ");
  print_int(read_count);
  print_char(10);

  printf("parara para ftell: ");
  print_int(ftell(reader));
  print_char(10);

  //EOF/ত্রুটির ফ্ল্যাগ স্ট্রীমের অন্তর্গত এবং ক্লিয়ারার উভয় সূচক রিসেট করে।
  printf("feof sucaka: ");
  print_int(feof(reader));
  print_char(10);

  printf("ferror sucaka: ");
  print_int(ferror(reader));
  print_char(10);

  clearerr(reader);
  printf("clearerr-era para feof: ");
  print_int(feof(reader));
  print_char(10);

  puts("pha'ilera bisayabastu:");
  int i = 0;
  while (i < read_count) {
    //fread বৈধ বাইট গণনা রিপোর্ট করে, তাই এখানে কোন স্ট্রিং টার্মিনেটরের প্রয়োজন নেই।
    putchar(read_back[i]);
    i = i + 1;
  }

  fclose(reader);
  return 0;
}
