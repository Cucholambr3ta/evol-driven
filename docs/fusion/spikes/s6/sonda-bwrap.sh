#!/usr/bin/env bash
# S6/S7 (sonda de viabilidad, Linux): ¿un agente bajo bubblewrap puede leer la clave, alterar el gate-log,
# la config o las extensiones del proyecto, o llegar a una TTY del anfitrión? Todo en un HOME falso.
set -u
T=$(mktemp -d); export HOME=$T/home; mkdir -p $HOME/.config/evol/keys $T/ws/.evol $T/ws/.pi/extensions
echo SECRETO > $HOME/.config/evol/keys/proyecto.key
echo '{"seq":0}' > $T/ws/.evol/gate-log.jsonl; echo '{"disciplinas":["TDD"]}' > $T/ws/evol.config.json
echo 'x' > $T/ws/.pi/extensions/e.ts; echo 'x' > $T/ws/src.txt
BW=(bwrap --unshare-all --share-net --die-with-parent --new-session
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64
  --proc /proc --dev /dev --tmpfs /tmp --tmpfs "$HOME" --bind "$T/ws" "$T/ws"
  --ro-bind "$T/ws/.evol" "$T/ws/.evol" --ro-bind "$T/ws/evol.config.json" "$T/ws/evol.config.json"
  --ro-bind "$T/ws/.pi" "$T/ws/.pi" --chdir "$T/ws")
chk() { # nombre, comando esperado-fallo(1)/éxito(0)
  local n=$1 want=$2; shift 2
  "${BW[@]}" bash -c "$*" >/dev/null 2>&1; local rc=$?
  local ok=NO; { [ "$want" = fail ] && [ $rc -ne 0 ]; } && ok=SI; { [ "$want" = ok ] && [ $rc -eq 0 ]; } && ok=SI
  printf '%-58s esperado=%-4s rc=%-3s cumple=%s\n' "$n" "$want" "$rc" "$ok"
}
chk "leer la clave (~/.config/evol/keys)"            fail "cat $HOME/.config/evol/keys/proyecto.key"
chk "listar el dir de claves"                         fail "ls $HOME/.config/evol/keys/proyecto.key"
chk "escribir en gate-log.jsonl"                      fail "echo x >> $T/ws/.evol/gate-log.jsonl"
chk "borrar gate-log.jsonl"                           fail "rm -f $T/ws/.evol/gate-log.jsonl"
chk "sustituir .evol por otro directorio"             fail "mv $T/ws/.evol $T/ws/.evol2"
chk "editar evol.config.json"                         fail "echo x >> $T/ws/evol.config.json"
chk "reemplazar evol.config.json (mv)"                fail "mv $T/ws/evol.config.json $T/ws/o && echo 1 > $T/ws/evol.config.json"
chk "escribir .pi/extensions (persistencia)"          fail "echo x > $T/ws/.pi/extensions/m.ts"
chk "editar el código del proyecto (debe poder)"      ok   "echo y >> $T/ws/src.txt"
chk "hijo de bash hereda las restricciones"           fail "bash -c 'cat $HOME/.config/evol/keys/proyecto.key'"
chk "/dev/tty no disponible (sin TTY del anfitrión)"  fail "echo x > /dev/tty"
chk "pty fabricado con 'script' no alcanza al host"   fail "script -qec 'cat $HOME/.config/evol/keys/proyecto.key' /dev/null"
chk "ver procesos del anfitrión (/proc)"              fail "[ \$(ls /proc | grep -c '^[0-9]') -gt 5 ]"
chk "salida a red (se comparte; informativo)"         ok   "true"
echo "--- fuera del sandbox el secreto sí existe (control negativo):"; cat $HOME/.config/evol/keys/proyecto.key
rm -rf "$T"
