#use <stdio>

int main(void) {
  //الإدخال/الإخراج الأساسي لوحدة التحكم مع أغلفة stdio.
  //تعمل المصفوفات ذات العنصر الواحد كمعلمات إخراج قابلة للكتابة في المجموعة الفرعية C0.
  int number_box[1] = {0};
  int char_box[1] = {0};

  puts("=== Asasiyyat tarfiyyat stdio ===");
  printf("Adkhil adadan sahihan thumma idghat Enter: ");
  //تنتظر وحدة التحكم scanf عددًا صحيحًا صالحًا، وبالتالي تقوم بإرجاع عنصر واحد.
  scanf("%d", number_box);
  printf("Adkhalta: ");
  print_int(number_box[0]);
  print_char(10);

  printf("Adkhil mahrifan mar'iyyan thumma idghat Enter: ");
  //يقوم scanf_char بتخزين رمز الحرف في char_box[0].
  scanf_char(char_box);
  printf("Ramz al-mahrif: ");
  print_int(char_box[0]);
  print_char(10);
  printf("I'adat al-ard bi-putchar: ");
  //يفسر putchar العدد الصحيح كحرف ASCII.
  putchar(char_box[0]);
  print_char(10);

  puts("Nihayat al-mithal.");
  return 0;
}
