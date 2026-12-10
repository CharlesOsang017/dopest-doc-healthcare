import { io } from "socket.io-client";

const token = process.argv[2];
const conversationId = process.argv[3];

if (!token || !conversationId) {
  console.log('Usage: node test-socket-listener.js "JWT" "CONVERSATION_ID"');
  process.exit(1);
}

const socket = io("http://localhost:8000", {
  auth: { token },
  reconnection: false,
});

socket.on("connect", () => {
  console.log("DOCTOR CONNECTED:", socket.id);

  socket.emit("conversation:join", conversationId, (response) => {
    console.log("JOIN RESPONSE:", response);

    if (response.success) {
      console.log("Waiting for incoming messages...");
    } else {
      socket.disconnect();
      process.exitCode = 1;
    }
  });
});

socket.on("message:new", (message) => {
  console.log("\nNEW MESSAGE RECEIVED!");
  console.log("Sender:", message.sender.name);
  console.log("Content:", message.content);
  console.log("Created:", message.createdAt);
});

socket.on("connect_error", (error) => {
  console.log("CONNECTION REJECTED:", error.message);
  process.exitCode = 1;
});
