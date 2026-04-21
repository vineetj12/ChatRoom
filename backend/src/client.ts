import WebSocket from "ws";
import readline from "node:readline";

const URL = process.argv[2] ?? "ws://localhost:8080";

const socket = new WebSocket(URL);

socket.on("open", () => {
  console.log(`Connected to ${URL}`);
  console.log("Type messages and press Enter to chat.");
  console.log("Commands:");
  console.log("  /name yourName   change your display name");
  console.log("  /quit            exit");
});

socket.on("message", (data) => {
  process.stdout.write(`\n${data.toString()}\n> `);
});

socket.on("close", () => {
  console.log("Disconnected from server.");
  process.exit(0);
});

socket.on("error", (err) => {
  console.error(`Socket error: ${err.message}`);
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: "> "
});

rl.prompt();

rl.on("line", (line) => {
  const text = line.trim();

  if (text === "/quit") {
    rl.close();
    socket.close();
    return;
  }

  if (!text) {
    rl.prompt();
    return;
  }

  socket.send(text);
  rl.prompt();
});

rl.on("close", () => {
  socket.close();
});
