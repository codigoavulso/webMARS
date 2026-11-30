#use <stdio>

int main(void) {
  //قراءة سطر كامل وتحليل عدد صحيح منه.
  //يستخدم C0 مصفوفة int كمخزن مؤقت للإدخال قابل للتغيير تتوقعه المكتبة.
  int line[64];
  int value[1] = {0};

  puts("=== Tahlil satr bi-stdio ===");
  puts("Uktub satran yabda'u bi-adad sahih (mithal: 42 tuffaha).");
  printf("> ");

  //تُرجع الدالة fgets عدد البايتات المقروءة، أو قيمة غير موجبة في نهاية الإدخال.
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("Intaha al-idkhal qabla qira'at satr.");
    return 0;
  }

  //تقوم sscanf بإرجاع عدد الحقول التي تم تحويلها بنجاح.
  if (sscanf(line, "%d", value) == 1) {
    printf("Al-adad al-sahih al-mustakhraj: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("La yujad adad sahih fi bidayat al-satr.");
  }

  //قم بإظهار ungetc من خلال قراءة حرف واحد مرتين.
  puts("Al-an adkhil mahrifan wahidan:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //يقوم ungetc بدفع بايت واحد للخلف، لذا فإن fgetc التالي يلاحظ نفس البايت.
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("Qira'atan (yutawaqqa' nafs al-ramz): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
