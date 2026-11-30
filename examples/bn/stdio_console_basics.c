#use <stdio>

int main(void) {
  //stdio র‌্যাপার সহ বেসিক কনসোল I/O।
  //এক-উপাদান অ্যারেগুলি C0 উপসেটে লেখারযোগ্য আউটপুট পরামিতি হিসাবে কাজ করে।
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== stdio kanasolera prathamika patha ===");
  printf("ekati purnasankhya likhe Enter capuna: ");
  //কনসোল স্ক্যানফ একটি বৈধ পূর্ণসংখ্যার জন্য অপেক্ষা করে এবং তাই একটি আইটেম ফেরত দেয়।
  scanf("%d", number_box);
  printf("apani likhechena: ");
  print_int(number_box[0]);
  print_char(10);

  printf("ekati drsyamana aksara likhe Enter capuna: ");
  //scanf_char char_box[0]-এ অক্ষর কোড সংরক্ষণ করে।
  scanf_char(char_box);
  printf("aksarera koda: ");
  print_int(char_box[0]);
  print_char(10);
  printf("putchar diye pratidhbani: ");
  //putchar পূর্ণসংখ্যাকে একটি ASCII অক্ষর হিসাবে ব্যাখ্যা করে।
  putchar(char_box[0]);
  print_char(10);

  puts("udaharana sesa.");
  return 0;
}
