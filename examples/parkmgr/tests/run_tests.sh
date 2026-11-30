#!/bin/sh
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
if [ "$#" -eq 0 ]; then
    exec make -C "$root" test
fi
bin=$1
work=$(mktemp -d "${TMPDIR:-/tmp}/parkmgr-test.XXXXXXXX")
trap 'rm -f "$work/config.dat" "$work/state.dat" "$work/history.log" "$work/session.txt" "$work/input.txt"; rmdir "$work"' EXIT
cd "$work"

if command -v valgrind >/dev/null 2>&1; then
    valgrind --leak-check=full --errors-for-leak-kinds=all --error-exitcode=97 "$bin/parkmgr-checks"
else
    "$bin/parkmgr-checks"
fi

# Start from a real saved garage. Read the active list, route to an exit,
# recover from an overlong command and save the same vehicles and markings.
rm -f config.dat
cp "$root/tests/seed.dat" state.dat
{
    printf '4\n1\n\n3\n3 7\n\n'
    awk 'BEGIN { for (i=0; i<200; i++) printf "X"; printf "\n" }'
    # Reproducible malformed commands, including punctuation and long lines.
    awk 'BEGIN { srand(41); for (i=0; i<24; i++) {
        printf "?"; len=int(rand()*96);
        for (j=0; j<len; j++) printf "%c", 32+int(rand()*95);
        printf "\n"
    } }'
    printf '7\nquit\n'
} > input.txt
"$bin/parkmgr" < input.txt > session.txt
grep -q 'AB-1234' session.txt
grep -q 'XY-4321' session.txt
grep -q 'SAIDA L' session.txt
grep -q '50 m' session.txt
grep -q 'AB-1234' state.dat
grep -q 'XY-4321' state.dat

# End of input during a partially typed registration must unwind the form
# and return the native terminal to its caller without admitting a vehicle.
printf '1\nFIM-01' | "$bin/parkmgr" > session.txt
grep -q 'Portaria encerrada' session.txt
if grep -q 'FIM-01' state.dat history.log; then exit 1; fi

# The operator can use the default answers through the whole admission and
# the dirty-exit prompt. The last complete state includes the new ticket.
printf 'entrada\nNOVO-01\n\n\nquit\n\n' | "$bin/parkmgr" > session.txt
grep -q 'Guardar antes de sair' session.txt
grep -q 'V 0 0 0 [0-9]* NOVO-01' state.dat

# Tab to the map, move one bay to the right and click its route action. Leave
# the report with Escape and edit the first tariff using its on-screen button.
{
    printf '\t\033[C\n\033[<0;35;19M\033[<0;35;19m\0335\n'
    printf '\033[<0;10;19M\033[<0;10;19m375\n7\nquit\n'
} | "$bin/parkmgr" > session.txt
grep -q 'Origem: N0 / C1' session.txt
grep -q 'preco_1h 375' config.dat
printf 'Seed, console input, EOF, map navigation, default answers and persisted output passed.\n'
