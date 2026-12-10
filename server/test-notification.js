import { io } from "socket.io-client";

const token = process.argv[2];

if (!token) {
  console.log('Usage: node test-notification.js "JWT"');
  process.exit(1);
}

const socket = io("http://localhost:8000", {
  auth: { token },
  reconnection: false,
});

socket.on("connect", () => {
  console.log("DOCTOR CONNECTED:", socket.id);
  console.log("Waiting for new-message notifications...");
});

socket.on("notification:new-message", (notification) => {
  console.log("\nNEW MESSAGE NOTIFICATION RECEIVED!");
  console.log("Type:", notification.type);
  console.log("Conversation:", notification.conversationId);
  console.log("Message ID:", notification.messageId);
  console.log("Sender:", notification.sender.name);
  console.log("Created:", notification.createdAt);
});

socket.on("connect_error", (error) => {
  console.log("CONNECTION REJECTED:", error.message);
  process.exitCode = 1;
});
