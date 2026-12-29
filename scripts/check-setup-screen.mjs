// Waits for a running copy of the app (--remote-debugging-port=9333) to show the setup screen.
for (let i = 0; i < 45; i++) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const pages = await fetch("http://127.0.0.1:9333/json")
    .then((response) => response.json())
    .catch(() => []);
  for (const { webSocketDebuggerUrl } of pages) {
    if (!webSocketDebuggerUrl) continue;
    const text = await new Promise((resolve) => {
      const socket = new WebSocket(webSocketDebuggerUrl);
      setTimeout(() => resolve(""), 3000);
      socket.onerror = () => resolve("");
      socket.onopen = () =>
        socket.send(
          JSON.stringify({
            id: 1,
            method: "Runtime.evaluate",
            params: { expression: "document.body?.innerText ?? ''" },
          })
        );
      socket.onmessage = ({ data }) => {
        socket.close();
        resolve(JSON.parse(data).result?.result?.value ?? "");
      };
    });
    if (text.includes("Welcome to Mutrr")) {
      console.log(text);
      process.exit(0);
    }
  }
}
console.error("The setup screen did not appear.");
process.exit(1);
