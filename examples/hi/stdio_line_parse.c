#use <stdio>

int main(void) {
  //एक पूरी पंक्ति पढ़ें और उसमें से एक पूर्णांक को पार्स करें।
  //C0 लाइब्रेरी द्वारा अपेक्षित परिवर्तनीय इनपुट बफर के रूप में एक int सरणी का उपयोग करता है।
  int line[64];
  int value[1] = {0};

  puts("=== stdio se pankti ka vislesana ===");
  puts("purnanka se suru hone vali pankti likhem (udaharana: 42 seba).");
  printf("> ");

  //fgets पढ़े गए बाइट्स की संख्या, या इनपुट के अंत में एक गैर-सकारात्मक मान लौटाता है।
  int len = fgets(line, 64, stdin_fd);
  if (len <= 0) {
    puts("pankti parhane se pahale inaputa samapta ho gaya.");
    return 0;
  }

  //sscanf सफलतापूर्वक परिवर्तित फ़ील्ड की संख्या लौटाता है।
  if (sscanf(line, "%d", value) == 1) {
    printf("parha gaya purnanka: ");
    print_int(value[0]);
    print_char(10);
  } else {
    puts("pankti ke arambha mem purnanka nahim mila.");
  }

  //एक अक्षर को दो बार पढ़कर ungetc प्रदर्शित करें।
  puts("aba eka aksara likhem:");
  int ch = fgetc(stdin_fd);
  if (ch != EOF) {
    //ungetc एक बाइट को पीछे धकेलता है, इसलिए अगला fgetc उसी बाइट को देखता है।
    ungetc(ch, stdin_fd);
    int again = fgetc(stdin_fd);
    printf("do bara parha (samana koda apeksita): ");
    print_int(ch);
    printf(" / ");
    print_int(again);
    print_char(10);
  }

  return 0;
}
