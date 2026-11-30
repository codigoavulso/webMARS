#use <args>

//Activez Paramètres > Arguments du programme fournis au programme MIPS.
//Arguments suggérés : -verbose -repeat 3 -name Ada alpha beta
int main(void) {
  bool verbose = false;
  int repeat = 1;
  string name = "MARS";

  //Enregistrez les options nommées et les adresses où les valeurs analysées doivent être stockées.
  args_flag("verbose", &verbose);
  args_int("repeat", &repeat);
  args_string("name", &name);
  //args_parse consomme les options connues et renvoie uniquement les arguments de position.
  args_t remaining = args_parse();

  if (remaining == NULL) {
    print_string("Liste d'arguments incorrecte.\n");
    return 0;
  }

  print_string("nom=");
  print_string(name);
  print_char(10);
  print_string("r\xE9p\xE9titions=");
  print_int(repeat);
  print_char(10);
  print_string("details=");
  if (verbose) print_string("true\n");
  else print_string("false\n");

  print_string("arguments positionnels=");
  print_int(remaining->argc);
  print_char(10);
  for (int i = 0; i < remaining->argc; i++) {
    //argv est un tableau de chaînes ; chaque index est un jeton non consommé.
    print_string(remaining->argv[i]);
    print_char(10);
  }
  return 0;
}
