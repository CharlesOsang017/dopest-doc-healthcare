import { io } from "socket.io-client";
import readline from "readline";

const SERVER_URL = "http://localhost:8000";
const ORDER_ID = "6b2cdc1125437b5e604b1e0c";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const ask = (question) =>
  new Promise((resolve) => rl.question(question, resolve));

const patientToken = await ask("Enter ORDER OWNER patient JWT: ");

const socket = io(SERVER_URL, {
  auth: { token: patientToken.trim() },
});

socket.on("connect", () => {
  console.log("Patient connected:", socket.id);

  socket.emit("delivery:join", { orderId: ORDER_ID }, (joinResponse) => {
    console.log("\nJOIN RESPONSE:");
    console.log(JSON.stringify(joinResponse, null, 2));

    if (!joinResponse?.success) {
      console.log("FAIL: Could not join delivery room.");
      socket.disconnect();
      rl.close();
      return;
    }

    socket.emit("delivery:leave", { orderId: ORDER_ID }, (leaveResponse) => {
      console.log("\nLEAVE RESPONSE:");
      console.log(JSON.stringify(leaveResponse, null, 2));

      if (leaveResponse?.success) {
        console.log("\nPASS: Patient successfully left delivery room.");
      } else {
        console.log("\nFAIL: Patient could not leave delivery room.");
      }

      socket.disconnect();
      rl.close();
    });
  });
});

socket.on("connect_error", (error) => {
  console.error("Socket connection rejected:", error.message);
  rl.close();
});

process.on("SIGINT", () => {
  socket.disconnect();
  rl.close();
  process.exit(0);
});
