// Fixed verbs only. No shell expansion, regex evaluation, redirects or real IO.
const encoder = new TextEncoder();
const commands = ["ls", "cd", "pwd", "cat", "find", "grep", "file", "stat", "strings", "diff", "base64", "open", "explorer"];
const mount = "~/.backup";

function diff(left, right) {
  const a = left.split("\n"), b = right.split("\n");
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  if (start === a.length && start === b.length) return "";
  while (a.length > start && b.length > start && a.at(-1) === b.at(-1)) {
    a.pop();
    b.pop();
  }
  return ["@@ line " + (start + 1) + " @@", ...a.slice(start).map(x => "- " + x),
    ...b.slice(start).map(x => "+ " + x)].join("\n");
}

function parse(raw) {
  const pipeline = [[]];
  for (const [part] of raw.matchAll(/"[^"]*"|'[^']*'|[^\s|'"\u0060]+|\||\S/g)) {
    if (part === "|") pipeline.push([]);
    else if (/^["']/.test(part)) {
      if (part.length < 2) throw Error("Unclosed quote");
      pipeline.at(-1).push(part.slice(1, -1));
    } else pipeline.at(-1).push(part);
  }
  return pipeline;
}

export function shell({ resolve, encode }, drive, launch) {
  function item(path) {
    const file = drive.get(path);
    if (!file) throw Error(path + ": no such file or directory");
    return file;
  }
  function readable(file) {
    if (file.locked) throw Error(file.path + ": password required (open)");
    return file;
  }
  function text(file) {
    if (typeof readable(file).body !== "string") throw Error(file.path + ": " + file.kind);
    return file.body;
  }
  function execute(folder, raw) {
    const cwd = folder.startsWith(mount) ? resolve("/", folder.slice(mount.length)) : "/";
    const path = name => resolve(cwd, name?.replace(/^(?:~\/|\/)?\.backup(?=\/|$)/, "/"));
    let output, next = folder;
    const steps = parse(raw);
    for (const [verb, ...args] of steps) {
      const cmd = verb === "dir" ? "ls" : verb === "type" ? "cat" : verb;
      if (!commands.includes(cmd) && cmd !== "echo") throw Error(verb + ": command not found");
      if (steps.length > 1 && ["cd", "open", "explorer"].includes(cmd)) throw Error(cmd + ": cannot pipe");
      const source = () => args.length ? text(item(path(args[0]))) : output;
      const need = (min, max = min) => {
        if (args.length < min || args.length > max) throw Error(cmd + ": invalid arguments (help)");
      };
      switch (cmd) {
        case "echo": output = args.join(" "); break;
        case "pwd": need(0); output = folder; break;
        case "cd": {
          need(1);
          if (["~", "~/"].includes(args[0]) || (cwd === "/" && /^\.\.\/?$/.test(args[0]))) next = "~/";
          else {
            const file = readable(item(path(args[0])));
            if (!file.directory) throw Error("Not a directory");
            next = mount + file.path + (file.path === "/" ? "" : "/");
          }
          output = next;
          break;
        }
        case "explorer":
        case "open": {
          need(0, 1);
          const file = item(path(args[0]));
          launch(file.path);
          output = file.path;
          break;
        }
        case "ls":
        case "find": {
          const find = cmd === "find";
          const flags = !find && /^-[al]+$/.test(args[0]) ? args.shift() : "";
          const target = readable(item(path(args[0] === "-name" ? "." : args.shift())));
          let entries = target.directory ? drive.list(target.path, { all: find || flags.includes("a"), recursive: find }) : [target];
          if (find && args[0] === "-name") args.shift();
          need(0, find ? 1 : 0);
          const needle = args[0]?.replace(/^\*|\*$/g, "").toLowerCase();
          if (needle) entries = entries.filter(f => f.name.toLowerCase().includes(needle));
          output = entries.map(f => {
            const info = flags.includes("l") ? (f.directory ? "d" : "-") + (f.locked ? "---" : "r--") +
              " " + String(f.size).padStart(6) + " " + f.modified + " " : "";
            return info + (find ? f.path : f.name) + (f.directory ? "/" : "");
          }).join("\n");
          break;
        }
        case "stat":
        case "file": {
          need(1);
          const f = item(path(args[0]));
          output = f.path + ": " + (f.locked ? "encrypted " : "") + f.kind;
          if (cmd === "stat") output += "\nSize: " + f.size + " bytes\nCreated: " + f.created + "\nModified: " + f.modified + "\nAccess: read-only";
          break;
        }
        case "cat": need(1); output = source(); break;
        case "diff": need(2); output = diff(source(), text(item(path(args[1])))); break;
        case "strings": {
          need(output == null ? 1 : 0, 1);
          const f = args.length && readable(item(path(args[0])));
          output = ((f?.description || source()).match(/[ -~]{4,}/g) || []).join("\n");
          break;
        }
        case "base64": {
          const decode = args[0] === "-d";
          if (decode) args.shift();
          need(output == null ? 1 : 0, 1);
          const body = source();
          if (!decode) output = encode(encoder.encode(body));
          else {
            try { output = new TextDecoder().decode(Uint8Array.from(atob(body), c => c.charCodeAt(0))); }
            catch { throw Error("base64: invalid input"); }
          }
          break;
        }
        case "grep": {
          const flags = /^-[ir]+$/.test(args[0]) ? args.shift() : "";
          need(1, 2);
          const normalize = s => flags.includes("i") ? s.toLowerCase() : s;
          const needle = normalize(args.shift());
          const lines = body => body.split("\n").filter(line => normalize(line).includes(needle));
          if (flags.includes("r")) {
            const root = readable(item(path(args[0])));
            output = drive.list(root.path, { all: true, recursive: true }).filter(f => f.body)
              .flatMap(f => lines(f.body).map(line => f.path + ": " + line)).join("\n");
          } else {
            need(output == null ? 1 : 0, 1);
            output = lines(source()).join("\n");
          }
          break;
        }
      }
      if (output.length > 64000) throw Error("Output too large");
    }
    return { reply: output, folder: next };
  }
  return {
    execute,
    help(de) {
      return [
        de ? "E:  Nur lesen" : "E:  Read only",
        "pwd   cd <dir>   cd ..   cd ~   ls [-la] [dir]",
        "find [dir] [-name text]    grep [-ir] text [file]",
        "file path    stat path    strings file    diff a b",
        "base64 [-d] [file]    cat file | grep text",
        "open [path]   " + (de ? "Anzeigen oder entsperren" : "View or unlock"),
        "explorer      " + (de ? "Ordner öffnen" : "Browse folder"),
        "history   clear   help   man nwebos   exit",
      ].join("\n");
    },
    complete(folder, part, directories) {
      const base = part.slice(0, part.lastIndexOf("/") + 1);
      const dir = resolve(folder.slice(mount.length), base);
      return drive.list(dir, { all: part.slice(base.length).startsWith(".") })
        .filter(f => !directories || f.directory)
        .map(f => base + f.name + (f.directory ? "/" : ""));
    }
  };
}
