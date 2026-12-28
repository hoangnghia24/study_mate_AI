/** Máy chủ SMTP giả: nhận thư và giữ lại nội dung để test đọc mã. Đổi `accept` thành false để giả lập lỗi gửi. */
import net from "node:net";
import type { AddressInfo } from "node:net";

export async function startSmtp() {
  const inbox: { to: string; text: string }[] = [];
  const state = { accept: true };
  const server = net.createServer((socket) => {
    let to = "";
    let data: string | null = null;
    let buffer = "";
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      let end: number;
      while ((end = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line === ".") {
            inbox.push({ to, text: decodeBody(data) });
            data = null;
            socket.write("250 ok\r\n");
          } else data += `${line}\r\n`;
        } else if (/^RCPT TO:/i.test(line)) {
          to = line.match(/<(.+)>/)![1];
          socket.write(state.accept ? "250 ok\r\n" : "550 no such user\r\n");
        } else if (/^DATA/i.test(line)) {
          data = "";
          socket.write("354 go\r\n");
        } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`, inbox, state, close: () => server.close() };
}

function decodeBody(message: string) {
  const split = message.indexOf("\r\n\r\n");
  const body = message.slice(split + 4);
  if (/content-transfer-encoding: base64/i.test(message.slice(0, split))) return Buffer.from(body, "base64").toString("utf8");
  const bytes = body.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return Buffer.from(bytes, "latin1").toString("utf8");
}
