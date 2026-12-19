# Test helper (E7, T7): runs a command with a real pseudo-terminal on stdin and/or stdout and prints {"status","out"} as JSON.
# usage: pty_run.py <stdin_tty 1|0> <stdout_tty 1|0> <text typed after 1.5 s> -- command...
import os, pty, sys, select, time, json, tempfile
sin, sout, text = sys.argv[1]=="1", sys.argv[2]=="1", sys.argv[3]
cmd = sys.argv[sys.argv.index("--")+1:]
ip = pty.openpty() if sin else None
op = pty.openpty() if sout else None
outfile = tempfile.mktemp()
pid = os.fork()
if pid == 0:
    if ip: os.dup2(ip[1], 0)
    if op: os.dup2(op[1], 1)
    else: os.dup2(os.open(outfile, os.O_WRONLY|os.O_CREAT|os.O_TRUNC), 1)
    os.execvp(cmd[0], cmd)
out = b""
if ip: time.sleep(1.5); os.write(ip[0], text.encode())
while True:
    if op:
        r,_,_ = select.select([op[0]], [], [], 0.2)
        if r:
            try: d = os.read(op[0], 4096)
            except OSError: d = b""
            out += d
    else: time.sleep(0.2)
    done, status = os.waitpid(pid, os.WNOHANG)
    if done:
        print(json.dumps({"status": os.waitstatus_to_exitcode(status), "out": out.decode(errors="replace")})); break
