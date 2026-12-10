import { io } from "socket.io-client";

const token = process.argv[2];
const conversationId = process.argv[3];
const content = process.argv[4];

if (!token || !conversationId || !content) {
  console.log('Usage: node test-socket.js "JWT" "CONVERSATION_ID" "MESSAGE"');
  process.exit(1);
}

const socket = io("http://localhost:8000", {
  auth: { token },
  reconnection: false,
});

socket.on("connect", () => {
  console.log("SUCCESS: Socket connected.");

  socket.emit("conversation:join", conversationId, (joinResponse) => {
    console.log("JOIN RESPONSE:", joinResponse);

    if (!joinResponse.success) {
      socket.disconnect();
      return;
    }

    socket.emit(
      "message:send",
      { conversationId, content },
      (messageResponse) => {
        console.log("MESSAGE RESPONSE:", messageResponse);

        socket.emit("messages:read", conversationId, (readResponse) => {
          console.log("READ RECEIPT RESPONSE:", readResponse);
          socket.disconnect();
        });
      },
    );
  });
});

socket.on("message:new", (message) => {
  console.log("NEW MESSAGE EVENT:", message);
});

socket.on("messages:read", (receipt) => {
  console.log("READ RECEIPT EVENT:", receipt);
});

socket.on("connect_error", (error) => {
  console.log("CONNECTION REJECTED:", error.message);
  process.exitCode = 1;
});
